import {periodSchema,lockPeriod} from './office-workbench-domain.js';
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import rateLimit from "express-rate-limit";

export const OFFICE_LINES = Object.freeze({
  MANAGEMENT: {
    head: "Companies Admin",
    grant: "companies:manage",
    title: "Company Management",
    kinds: [
      "OPERATIONAL_REPORT",
      "CUSTOMER",
      "SUPPLIER",
      "PURCHASE_ORDER",
      "ASSET",
      "STAFF_PLAN",
    ],
  },
  ACCOUNTING: {
    head: "Accountant",
    grant: "bookkeeping:manage",
    title: "Company Accounting",
    kinds: [
      "INVOICE",
      "EXPENSE",
      "RECEIPT",
      "JOURNAL",
      "RECONCILIATION",
      "MONTH_CLOSE",
    ],
  },
  FINANCE: {
    head: "Finance Admin",
    grant: "finances:manage",
    title: "Company Finance",
    kinds: ["BUDGET", "CASH_FORECAST", "PAYMENT_REQUEST", "FUNDING_REPORT"],
  },
});
const digest = (value) => createHash("sha256").update(value).digest("hex");
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const text = (min = 1, max = 500) => z.string().trim().min(min).max(max);
const lineSchema = z.enum(["MANAGEMENT", "ACCOUNTING", "FINANCE"]);
const money = z.string().regex(/^\d{1,14}(?:\.\d{1,2})?$/);
const cents = (value) => {
  const [a, b = ""] = value.split(".");
  return BigInt(a) * 100n + BigInt(b.padEnd(2, "0"));
};
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(s + "T00:00:00Z");
    return !isNaN(d) && d.toISOString().slice(0, 10) === s;
  });
export function centralLines(admin) {
  if (!admin) return [];
  if (String(admin.role).toUpperCase() === "FOUNDER")
    return Object.keys(OFFICE_LINES);
  return Object.entries(OFFICE_LINES)
    .filter(
      ([, v]) =>
        admin.role === v.head &&
        Array.isArray(admin.deployment?.permissions) && admin.deployment.permissions.includes(v.grant),
    )
    .map(([k]) => k);
}

export function installCompanyOffices(
  app,
  {
    query,
    withTransaction,
    getAdmin,
    getCookie,
    createPasswordHash,
    verifyPassword,
    deliverInvitation,
    secure = process.env.NODE_ENV === "production",
  },
) {
  const base = "/api/company-offices",
    cookie = "gft_company_office",
    cookieOptions = {
      httpOnly: true,
      sameSite: "strict",
      secure,
      path: "/api/",
    };
  let ready;
  const ensure = () =>
    (ready ??= withTransaction(async (c) => {
      await c.query(periodSchema);
      await c.query("CREATE TABLE IF NOT EXISTS office_work_chart(company_id UUID NOT NULL,code TEXT NOT NULL,name TEXT NOT NULL,category TEXT NOT NULL,active BOOLEAN NOT NULL DEFAULT TRUE,PRIMARY KEY(company_id,code))");
      await c.query(`CREATE TABLE IF NOT EXISTS company_offices(company_id UUID NOT NULL REFERENCES companies(company_id),line TEXT NOT NULL CHECK(line IN('MANAGEMENT','ACCOUNTING','FINANCE')),PRIMARY KEY(company_id,line));
      CREATE TABLE IF NOT EXISTS company_office_staff(id UUID PRIMARY KEY,company_id UUID NOT NULL,line TEXT NOT NULL,name TEXT NOT NULL,email TEXT NOT NULL,password_hash TEXT,invite_hash TEXT UNIQUE,invite_expires TIMESTAMPTZ,active BOOLEAN NOT NULL DEFAULT TRUE,invited_by TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),FOREIGN KEY(company_id,line) REFERENCES company_offices(company_id,line),UNIQUE(company_id,line,email));
      ALTER TABLE company_office_staff ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS invitation_delivery JSONB NOT NULL DEFAULT '{}'::jsonb;
      CREATE TABLE IF NOT EXISTS company_office_sessions(token_hash TEXT PRIMARY KEY,staff_id UUID NOT NULL REFERENCES company_office_staff(id),expires_at TIMESTAMPTZ NOT NULL);
      CREATE TABLE IF NOT EXISTS company_office_tasks(id UUID PRIMARY KEY,company_id UUID NOT NULL,line TEXT NOT NULL,assignee UUID NOT NULL REFERENCES company_office_staff(id),title TEXT NOT NULL,instructions TEXT NOT NULL,due_date DATE NOT NULL,status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN('OPEN','IN_PROGRESS','SUBMITTED','COMPLETED','RETURNED')),response TEXT NOT NULL DEFAULT '',assigned_by TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),FOREIGN KEY(company_id,line) REFERENCES company_offices(company_id,line));
      CREATE TABLE IF NOT EXISTS company_office_records(id UUID PRIMARY KEY,company_id UUID NOT NULL,line TEXT NOT NULL,request_id UUID NOT NULL,payload_hash TEXT NOT NULL,kind TEXT NOT NULL,title TEXT NOT NULL,currency TEXT,amount NUMERIC(16,2),details JSONB NOT NULL,status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK(status IN('SUBMITTED','REVIEWED','RETURNED','AUTHORISED','REJECTED')),created_by TEXT NOT NULL,reviewed_by TEXT,review_note TEXT,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),FOREIGN KEY(company_id,line) REFERENCES company_offices(company_id,line),UNIQUE(company_id,created_by,request_id));
      CREATE TABLE IF NOT EXISTS company_office_audit(id UUID PRIMARY KEY,company_id UUID REFERENCES companies(company_id),line TEXT,actor TEXT NOT NULL,action TEXT NOT NULL,details JSONB NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
      CREATE INDEX IF NOT EXISTS company_office_record_scope ON company_office_records(company_id,line,created_at);
      CREATE UNIQUE INDEX IF NOT EXISTS company_office_document_reference ON company_office_records(company_id,kind,(details->>'reference')) WHERE status<>'RETURNED';
      CREATE INDEX IF NOT EXISTS company_office_task_scope ON company_office_tasks(company_id,line,created_at);`);
    }).catch((e) => {
      ready = undefined;
      throw e;
    }));
  const audit = (c, a, id, line, action, details = {}) =>
    c.query(
      "INSERT INTO company_office_audit VALUES($1,$2,$3,$4,$5,$6::jsonb,NOW())",
      [randomUUID(), id, line, a, action, JSON.stringify(details)],
    );
  async function staff(req) {
    await ensure();
    const token = getCookie(req, cookie);
    if (!token) return null;
    return (
      (
        await query(
          "SELECT a.id,a.company_id,a.line,a.name,a.email FROM company_office_sessions s JOIN company_office_staff a ON a.id=s.staff_id JOIN companies c ON c.company_id=a.company_id WHERE s.token_hash=$1 AND s.expires_at>NOW() AND a.active AND a.password_hash IS NOT NULL AND UPPER(c.status)='ACTIVE'",
          [digest(token)],
        )
      ).rows[0] || null
    );
  }
  async function actor(req) {
    const admin = await getAdmin(req);
    if (admin) {
      const lines = centralLines(admin);
      if (!lines.length)
        fail(
          403,
          "The corresponding central office role and management permission are required.",
        );
      return {
        id: admin.admin_id,
        name: admin.name,
        central: true,
        founder: String(admin.role).toUpperCase() === "FOUNDER",
        lines,
        admin,
      };
    }
    const s = await staff(req);
    if (!s) fail(401, "Sign in to your company office.");
    return {
      ...s,
      id: String(s.id),
      lines: [s.line],
      central: false,
      founder: false,
    };
  }
  async function scope(req, line) {
    const a = await actor(req),
      id = z.string().uuid().parse(req.params.companyId);
    if (!a.central && a.company_id !== id)
      fail(403, "This company is outside your assignment.");
    if (line && !a.lines.includes(line))
      fail(403, "This office is outside your assigned line.");
    if (
      !(
        await query(
          "SELECT 1 FROM companies WHERE company_id=$1 AND UPPER(status)='ACTIVE'",
          [id],
        )
      ).rows.length
    )
      fail(404, "Active company not found.");
    return { a, id };
  }
  const authLimiter = rateLimit({
    windowMs: 900000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
  });
  function route(method, path, fn, limited = false) {
    app[method](
      base + path,
      ...(limited ? [authLimiter] : []),
      async (req, res) => {
        res.set("Cache-Control", "no-store");
        try {
          if (method !== "get") {
            if (!req.is("application/json")) fail(415, "Send JSON.");
            const origin = req.get("origin");
            if (origin && new URL(origin).host !== req.get("host"))
              fail(403, "Use the company office website.");
          }
          await ensure();
          res.json({ ok: true, ...(await fn(req, res)) });
        } catch (e) {
          if (!e.status && !(e instanceof z.ZodError))
            console.error("Company office request failed", e.code || e.name);
          res
            .status(
              e instanceof z.ZodError
                ? 400
                : e.status || (e.code === "23505" ? 409 : 503),
            )
            .json({
              ok: false,
              error:
                e instanceof z.ZodError
                  ? "Check the entered fields."
                  : e.status
                    ? e.message
                    : e.code === "23505"
                      ? "An invitation or document reference already exists."
                      : "The company office is temporarily unavailable.",
            });
        }
      },
    );
  }
  async function provision(c) {
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      "company-office-catalogue",
    ]);
    const cfg = (
      await c.query(
        "SELECT config_value FROM configuration WHERE config_key='public_site'",
      )
    ).rows[0]?.config_value;
    for (const item of cfg?.companies || []) {
      const publicId = String(item.id ?? "");
      if (
        !/^[A-Za-z0-9-]{1,60}$/.test(publicId) ||
        typeof item.name !== "string" ||
        !item.name.trim()
      )
        continue;
      if (
        (
          await c.query(
            "SELECT 1 FROM companies WHERE details->>'publicCompanyId'=$1",
            [publicId],
          )
        ).rows.length
      )
        continue;
      const systemId = "GFT-CO-" + publicId.toUpperCase();
      const matches = (
        await c.query(
          "SELECT company_id,name,details,system_id FROM companies WHERE system_id=$1 OR LOWER(TRIM(name))=LOWER(TRIM($2)) FOR UPDATE",
          [systemId, item.name],
        )
      ).rows;
      if (
        matches.length === 1 &&
        !matches[0].details?.publicCompanyId &&
        matches[0].name.trim().toLowerCase() === item.name.trim().toLowerCase()
      ) {
        await c.query(
          "UPDATE companies SET details=details||$1::jsonb WHERE company_id=$2",
          [
            JSON.stringify({ publicCompanyId: publicId }),
            matches[0].company_id,
          ],
        );
        await audit(
          c,
          "SYSTEM",
          matches[0].company_id,
          "MANAGEMENT",
          "CATALOGUE_MATCHED",
          { publicId },
        );
      } else if (!matches.length) {
        const id = randomUUID();
        await c.query(
          "INSERT INTO companies(company_id,system_id,name,details) VALUES($1,$2,$3,$4::jsonb)",
          [
            id,
            systemId,
            item.name.trim(),
            JSON.stringify({ publicCompanyId: publicId }),
          ],
        );
        await audit(
          c,
          "SYSTEM",
          id,
          "MANAGEMENT",
          "CATALOGUE_COMPANY_PROVISIONED",
          { publicId },
        );
      }
      // Ambiguous existing identities require the explicit catalogue linking workflow.
    }
    await c.query(
      "INSERT INTO company_offices SELECT company_id,line FROM companies CROSS JOIN (VALUES('MANAGEMENT'),('ACCOUNTING'),('FINANCE')) AS offices(line) WHERE UPPER(status)='ACTIVE' ON CONFLICT DO NOTHING",
    );
  }
  route("get", "/me", async (req) => {
    const a = await actor(req);
    await withTransaction(provision);
    const companies = (
      await query(
        "SELECT company_id,name,system_id,details->>'publicCompanyId' AS public_id FROM companies WHERE UPPER(status)='ACTIVE' AND ($1::boolean OR company_id=$2::uuid) ORDER BY name",
        [a.central, a.central ? null : a.company_id],
      )
    ).rows;
    return {
      actor: {
        id: a.id,
        name: a.name,
        central: a.central,
        founder: a.founder,
        lines: a.lines,
      },
      lines: OFFICE_LINES,
      companies,
    };
  });
  route("get", "/invitation-delivery", async req => {
    const a=await actor(req);if(!a.central)fail(403,"Central Trust office authority required.");
    return {readiness:deliverInvitation?.readiness?.()||null};
  });
  // Explicit catalogue linking avoids silently merging similarly named financial companies.
  route("get", "/catalogue", async (req) => {
    const a = await actor(req);
    if (!a.founder && !a.lines.includes("MANAGEMENT"))
      fail(403, "Company management required.");
    const cfg = (
      await query(
        "SELECT config_value FROM configuration WHERE config_key='public_site'",
      )
    ).rows[0]?.config_value;
    return {
      companies: (cfg?.companies || []).map((c) => ({
        id: String(c.id),
        name: c.name,
      })),
    };
  });
  route("post", "/catalogue", async (req) => {
    const a = await actor(req);
    if (!a.central || !a.lines.includes("MANAGEMENT"))
      fail(403, "Central Companies Management required.");
    const input = z
      .object({
        publicId: text(1, 60),
        companyId: z.string().uuid().optional(),
      })
      .strict()
      .parse(req.body);
    return withTransaction(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        "company-office-catalogue",
      ]);
      const cfg = (
        await c.query(
          "SELECT config_value FROM configuration WHERE config_key='public_site'",
        )
      ).rows[0]?.config_value;
      const item = cfg?.companies?.find((v) => String(v.id) === input.publicId);
      if (!item) fail(404, "Choose a company from the official catalogue.");
      const linked = (
        await c.query(
          "SELECT company_id FROM companies WHERE details->>'publicCompanyId'=$1",
          [input.publicId],
        )
      ).rows;
      if (linked.length) fail(409, "This public company is already linked.");
      let id = input.companyId;
      if (id) {
        const row = (
          await c.query(
            "SELECT details FROM companies WHERE company_id=$1 FOR UPDATE",
            [id],
          )
        ).rows[0];
        if (!row || row.details?.publicCompanyId)
          fail(409, "Choose an unlinked company.");
        await c.query(
          "UPDATE companies SET details=details||$1::jsonb WHERE company_id=$2",
          [JSON.stringify({ publicCompanyId: input.publicId }), id],
        );
      } else {
        id = randomUUID();
        await c.query(
          "INSERT INTO companies(company_id,system_id,name,details) VALUES($1,$2,$3,$4::jsonb)",
          [
            id,
            "GFT-CO-" +
              input.publicId.replace(/[^a-zA-Z0-9-]/g, "-").toUpperCase(),
            item.name,
            JSON.stringify({ publicCompanyId: input.publicId }),
          ],
        );
      }
      await provision(c);
      await audit(c, a.id, id, "MANAGEMENT", "CATALOGUE_LINKED", {
        publicId: input.publicId,
      });
      return { id };
    });
  });
  async function sendStaffInvitation(companyId, line, staffId, token) {
    const {rows:[recipient]} = await query('SELECT s.name,s.email,s.phone,c.name AS company_name FROM company_office_staff s JOIN companies c ON c.company_id=s.company_id WHERE s.id=$1 AND s.company_id=$2 AND s.line=$3 AND s.invite_hash=$4', [staffId,companyId,line,digest(token)]);
    const acceptPath='/company-office.html?company='+companyId+'&line='+line+'#invite='+token;
    if(!recipient) return {acceptPath,delivery:{email:{status:'FAILED'},whatsapp:{status:'FAILED'}}};
    let delivery;
    try {
      delivery=deliverInvitation ? await deliverInvitation({...recipient,role:OFFICE_LINES[line].title+' · '+recipient.company_name,notes:'',path:acceptPath})
        : {email:{status:'NOT_CONFIGURED'},whatsapp:{status:recipient.phone?'NOT_CONFIGURED':'NOT_REQUESTED'}};
    } catch { delivery={email:{status:'FAILED'},whatsapp:{status:'FAILED'}}; }
    await query('UPDATE company_office_staff SET invitation_delivery=$1::jsonb WHERE id=$2 AND invite_hash=$3', [JSON.stringify(delivery),staffId,digest(token)]);
    return {acceptPath,delivery,recipient:{name:recipient.name,email:recipient.email,phone:recipient.phone}};
  }
  route("post", "/companies/:companyId/invites", async (req) => {
    const input = z
        .object({
          line: lineSchema,
          name: text(2, 120),
          email: z.string().trim().email().max(254),
          phone: z.string().trim().regex(/^\+[1-9]\d{7,14}$/).optional(),
        })
        .strict()
        .parse(req.body),
      { a, id } = await scope(req, input.line);
    if (!a.central || a.founder)
      fail(
        403,
        "The corresponding central office must invite company staff. The Founder appoints the central offices.",
      );
    const token = randomBytes(32).toString("base64url");
    const saved = await withTransaction(async (c) => {
      await provision(c);
      const sid = randomUUID();
      await c.query(
        "INSERT INTO company_office_staff(id,company_id,line,name,email,invite_hash,invite_expires,invited_by,phone) VALUES($1,$2,$3,$4,$5,$6,NOW()+INTERVAL '48 hours',$7,$8)",
        [
          sid,
          id,
          input.line,
          input.name,
          input.email.toLowerCase(),
          digest(token),
          a.id,
          input.phone || "",
        ],
      );
      await audit(c, a.id, id, input.line, "STAFF_INVITED", {
        staffId: sid,
        email: input.email.toLowerCase(),
      });
      return sid;
    });
    return {id:saved,...await sendStaffInvitation(id,input.line,saved,token)};
  });
  route(
    "post",
    "/accept",
    async (req) => {
      const input = z
        .object({ token: text(32, 100), password: z.string().min(12).max(128) })
        .strict()
        .parse(req.body);
      const passwordHash = await createPasswordHash(input.password);
      const accepted=await withTransaction(async (c) => {
        const row = (
          await c.query(
            "SELECT s.* FROM company_office_staff s JOIN companies c ON c.company_id=s.company_id WHERE invite_hash=$1 AND invite_expires>NOW() AND password_hash IS NULL AND s.active AND UPPER(c.status)='ACTIVE' FOR UPDATE OF s",
            [digest(input.token)],
          )
        ).rows[0];
        if (!row)
          fail(400, "Invitation expired, cancelled or already accepted.");
        await c.query(
          "UPDATE company_office_staff SET password_hash=$1,invite_hash=NULL,invite_expires=NULL WHERE id=$2",
          [passwordHash, row.id],
        );
        await audit(c, row.id, row.company_id, row.line, "INVITE_ACCEPTED");
        return {companyId:row.company_id,line:row.line,email:row.email};
      });
      return {office:accepted};
    },
    true,
  );
  route(
    "post",
    "/login",
    async (req, res) => {
      const input = z
        .object({
          email: z.string().trim().email(),
          password: z.string().min(1).max(128),
          companyId: z.string().uuid(),
          line: lineSchema,
        })
        .strict()
        .parse(req.body);
      if(await getAdmin(req))fail(409,"Sign out of Trust Admin or Founder, or use a private browser window, before signing in to a company office.");
      const row = (
        await query(
          "SELECT s.* FROM company_office_staff s JOIN companies c ON c.company_id=s.company_id WHERE LOWER(email)=$1 AND s.company_id=$2 AND line=$3 AND active AND UPPER(c.status)='ACTIVE'",
          [input.email.toLowerCase(), input.companyId, input.line],
        )
      ).rows[0];
      if (
        !row?.password_hash ||
        !(await verifyPassword(input.password, row.password_hash))
      )
        fail(401, "Company, office, email or password is incorrect.");
      const token = randomBytes(32).toString("base64url");
      await withTransaction(async (c) => {
        const current=(await c.query("SELECT password_hash,active FROM company_office_staff WHERE id=$1 FOR UPDATE",[row.id])).rows[0];
        if(!current?.active||current.password_hash!==row.password_hash)fail(401,"Company office credentials changed. Sign in again with the current password.");
        const previous=getCookie(req,cookie);if(previous)await c.query("DELETE FROM company_office_sessions WHERE token_hash=$1",[digest(previous)]);
        await c.query(
          "INSERT INTO company_office_sessions VALUES($1,$2,NOW()+INTERVAL '8 hours')",
          [digest(token), row.id],
        );
        await audit(c, row.id, row.company_id, row.line, "LOGIN");
      });
      res.cookie(cookie, token, { ...cookieOptions, maxAge: 28800000 });
      return {office:{companyId:row.company_id,line:row.line,email:row.email}};
    },
    true,
  );
  route("get", "/directory", async () => ({
    companies: (
      await query(
        "SELECT company_id,name FROM companies WHERE UPPER(status)='ACTIVE' ORDER BY name",
      )
    ).rows,
  }));
  route("post", "/logout", async (req, res) => {
    const token = getCookie(req, cookie);
    if (token)
      await query("DELETE FROM company_office_sessions WHERE token_hash=$1", [
        digest(token),
      ]);
    res.clearCookie(cookie, cookieOptions);
    return {};
  });
  route("get", "/companies/:companyId/workspace", async (req) => {
    const { a, id } = await scope(req);
    const line = z
      .enum(["MANAGEMENT", "ACCOUNTING", "FINANCE"])
      .parse(req.query.line);
    if (!a.lines.includes(line)) fail(403, "Office access denied.");
    return withTransaction(async (c) => {
      const staff = (
        await c.query(
          "SELECT id,name,email,line,active,password_hash IS NOT NULL AS accepted,CASE WHEN $3::boolean THEN phone END AS phone,CASE WHEN $3::boolean THEN invitation_delivery END AS invitation_delivery,invite_expires,invite_expires<=NOW() AS invite_expired FROM company_office_staff WHERE company_id=$1 AND line=$2 ORDER BY name",
          [id, line, a.central],
        )
      ).rows;
      const tasks = (
        await c.query(
          "SELECT * FROM company_office_tasks WHERE company_id=$1 AND line=$2 ORDER BY created_at DESC LIMIT 200",
          [id, line],
        )
      ).rows;
      const records = (
        await c.query(
          "SELECT * FROM company_office_records WHERE company_id=$1 AND line=$2 ORDER BY created_at DESC LIMIT 200",
          [id, line],
        )
      ).rows;
      const events = (
        await c.query(
          "SELECT actor,action,details,created_at FROM company_office_audit WHERE company_id=$1 AND line=$2 ORDER BY created_at DESC LIMIT 100",
          [id, line],
        )
      ).rows;
      await audit(c, a.id, id, line, "WORKSPACE_VIEWED");
      return { staff, tasks, records, events };
    });
  });
  route("get", "/companies/:companyId/profile", async (req) => {
    const { id } = await scope(req, "MANAGEMENT");
    const row = (
      await query("SELECT details FROM companies WHERE company_id=$1", [id])
    ).rows[0];
    const config = (
      await query(
        "SELECT config_value FROM configuration WHERE config_key='public_site'",
      )
    ).rows[0]?.config_value;
    const profile = config?.companies?.find(
      (v) => String(v.id) === row.details?.publicCompanyId,
    );
    return {
      profile: profile
        ? {
            name: profile.name,
            info: profile.info || "",
            description: profile.description || "",
            color: profile.color || "#ad681b",
            logo: profile.logo || "",
          }
        : null,
    };
  });
  route("post", "/companies/:companyId/profile", async (req) => {
    const input = z
        .object({
          info: text(0, 300).refine((v) => !/[<>]/.test(v)),
          description: text(0, 4000).refine((v) => !/[<>]/.test(v)),
          color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
          logo: z
            .string()
            .max(2000)
            .refine(
              (v) =>
                v === "" ||
                (/^assets\/[a-zA-Z0-9_./ -]+\.(?:png|jpe?g|webp)$/i.test(v) &&
                  !v.includes("..")) ||
                (/^https:\/\//.test(v) && !/[<>"']/.test(v)),
            ),
        })
        .strict()
        .parse(req.body),
      { a, id } = await scope(req, "MANAGEMENT");
    await withTransaction(async (c) => {
      const company = (
        await c.query(
          "SELECT details FROM companies WHERE company_id=$1 FOR UPDATE",
          [id],
        )
      ).rows[0];
      const cfg = (
        await c.query(
          "SELECT config_value FROM configuration WHERE config_key='public_site' FOR UPDATE",
        )
      ).rows[0]?.config_value;
      const card = cfg?.companies?.find(
        (v) => String(v.id) === company.details?.publicCompanyId,
      );
      if (!card)
        fail(409, "Link this company to its official public card first.");
      Object.assign(card, input);
      await c.query(
        "UPDATE configuration SET config_value=$1::jsonb,version=version+1,updated_at=NOW() WHERE config_key='public_site'",
        [JSON.stringify(cfg)],
      );
      await audit(c, a.id, id, "MANAGEMENT", "PUBLIC_COMPANY_PROFILE_UPDATED");
    });
    return {};
  });
  route("get", "/companies/:companyId/ledger", async (req) => {
    const line = z.enum(["ACCOUNTING", "FINANCE"]).parse(req.query.line),
      { a, id } = await scope(req, line);
    return withTransaction(async (c) => {
      const wallets = (
        await c.query(
          "SELECT w.wallet_id,TRIM(w.currency) AS currency,SUM(CASE WHEN UPPER(TRIM(le.entry_type)) IN('CREDIT','DEPOSIT') THEN le.amount WHEN UPPER(TRIM(le.entry_type)) IN('DEBIT','WITHDRAWAL') THEN -le.amount END) AS balance FROM companies c JOIN wallets w ON w.owner_system_id=c.system_id LEFT JOIN ledger_entries le ON le.wallet_id=w.wallet_id AND le.currency=w.currency WHERE c.company_id=$1 AND UPPER(w.status)='ACTIVE' AND NOT EXISTS(SELECT 1 FROM beneficiaries b WHERE b.system_id=w.owner_system_id) GROUP BY w.wallet_id,w.currency ORDER BY w.wallet_id",
          [id],
        )
      ).rows;
      const entries = wallets.length
        ? (
            await c.query(
              "SELECT entry_id,wallet_id,entry_type,amount,TRIM(currency) AS currency,reference,created_at FROM ledger_entries WHERE wallet_id=ANY($1::uuid[]) ORDER BY created_at DESC LIMIT 200",
              [wallets.map((w) => w.wallet_id)],
            )
          ).rows
        : [];
      await audit(c, a.id, id, line, "LEDGER_VIEWED");
      return { wallets, entries };
    });
  });
  route("get", "/companies/:companyId/trial-balance", async (req) => {
    const { a, id } = await scope(req, "ACCOUNTING");
    return withTransaction(async (c) => {
      const rows = (
        await c.query(
          "SELECT currency,l->>'account' AS account,SUM((l->>'debit')::numeric) AS debit,SUM((l->>'credit')::numeric) AS credit,SUM((l->>'debit')::numeric-(l->>'credit')::numeric) AS net FROM company_office_records CROSS JOIN LATERAL jsonb_array_elements(details->'lines') AS l WHERE company_id=$1 AND line='ACCOUNTING' AND kind='JOURNAL' AND status='REVIEWED' GROUP BY currency,l->>'account' ORDER BY currency,account",
          [id],
        )
      ).rows;
      await audit(c, a.id, id, "ACCOUNTING", "TRIAL_BALANCE_VIEWED");
      return { rows };
    });
  });
  route("get", "/companies/:companyId/contribution-settings", async (req) => {
    const { id } = await scope(req, "ACCOUNTING");
    return {
      rate:
        (await query("SELECT details FROM companies WHERE company_id=$1", [id]))
          .rows[0].details?.trustContributionPercent ?? null,
    };
  });
  route("post", "/companies/:companyId/contribution-settings", async (req) => {
    const input = z
        .object({ rate: money, reason: text(5, 500) })
        .strict()
        .parse(req.body),
      { a, id } = await scope(req, "ACCOUNTING");
    if (!a.founder)
      fail(403, "The Founder assigns the designated contribution percentage.");
    if (cents(input.rate) > 10000n)
      fail(400, "Enter a percentage between 0 and 100.");
    await withTransaction(async (c) => {
      const row = (
        await c.query(
          "SELECT details FROM companies WHERE company_id=$1 FOR UPDATE",
          [id],
        )
      ).rows[0];
      const details = { ...row.details, trustContributionPercent: input.rate };
      await c.query(
        "UPDATE companies SET details=$1::jsonb WHERE company_id=$2",
        [JSON.stringify(details), id],
      );
      await audit(c, a.id, id, "ACCOUNTING", "CONTRIBUTION_PERCENTAGE_SET", {
        rate: input.rate,
        reason: input.reason,
      });
    });
    return {};
  });
  route("post", "/companies/:companyId/staff/:staffId", async (req) => {
    const input = z
        .object({ line: lineSchema, active: z.boolean() })
        .strict()
        .parse(req.body),
      { a, id } = await scope(req, input.line);
    if (!a.central) fail(403, "Central office authority required.");
    await withTransaction(async (c) => {
      const result = await c.query(
        "UPDATE company_office_staff SET active=$1,invite_hash=CASE WHEN $1 THEN invite_hash ELSE NULL END WHERE id=$2 AND company_id=$3 AND line=$4 RETURNING id",
        [
          input.active,
          z.string().uuid().parse(req.params.staffId),
          id,
          input.line,
        ],
      );
      if (!result.rows.length) fail(404, "Assigned staff member not found.");
      await c.query("DELETE FROM company_office_sessions WHERE staff_id=$1", [
        req.params.staffId,
      ]);
      await audit(c, a.id, id, input.line, "STAFF_ACCESS_CHANGED", {
        staffId: req.params.staffId,
        active: input.active,
      });
    });
    return {};
  });
  route(
    "post",
    "/companies/:companyId/staff/:staffId/reinvite",
    async (req) => {
      const input = z.object({line:lineSchema,email:z.string().trim().email().max(254).optional(),phone:z.union([z.literal(''),z.string().trim().regex(/^\+[1-9]\d{7,14}$/)]).optional()}).strict().parse(req.body),
        { a, id } = await scope(req, input.line);
      if (!a.central || a.founder)
        fail(403, "The corresponding central office reissues invitations.");
      const token = randomBytes(32).toString("base64url");
      await withTransaction(async (c) => {
        const row = (
          await c.query(
            "UPDATE company_office_staff SET invitation_delivery='{}'::jsonb,invite_hash=$1,invite_expires=NOW()+INTERVAL '48 hours',email=COALESCE($5,email),phone=COALESCE($6,phone) WHERE id=$2 AND company_id=$3 AND line=$4 AND active AND password_hash IS NULL RETURNING id",
            [
              digest(token),
              z.string().uuid().parse(req.params.staffId),
              id,
              input.line,
              input.email?.toLowerCase()??null,
              input.phone??null,
            ],
          )
        ).rows[0];
        if (!row)
          fail(409, "Only active, unaccepted invitations can be reissued.");
        await audit(c, a.id, id, input.line, "INVITE_REISSUED", {
          staffId: row.id,
          contactUpdated:input.email!==undefined||input.phone!==undefined,
        });
      });
      return await sendStaffInvitation(id,input.line,req.params.staffId,token);
    },
  );
  route(
    "post",
    "/companies/:companyId/staff/:staffId/reset-password",
    async (req) => {
      const input = z.object({ line: lineSchema }).strict().parse(req.body),
        { a, id } = await scope(req, input.line);
      if (!a.central || a.founder)
        fail(
          403,
          "The corresponding central office resets company staff access.",
        );
      const token = randomBytes(32).toString("base64url");
      await withTransaction(async (c) => {
        const row = (
          await c.query(
            "UPDATE company_office_staff SET invitation_delivery='{}'::jsonb,password_hash=NULL,invite_hash=$1,invite_expires=NOW()+INTERVAL '48 hours' WHERE id=$2 AND company_id=$3 AND line=$4 AND active RETURNING id",
            [
              digest(token),
              z.string().uuid().parse(req.params.staffId),
              id,
              input.line,
            ],
          )
        ).rows[0];
        if (!row) fail(404, "Active assigned staff member not found.");
        await c.query("DELETE FROM company_office_sessions WHERE staff_id=$1", [
          row.id,
        ]);
        await audit(c, a.id, id, input.line, "STAFF_PASSWORD_RESET", {
          staffId: row.id,
        });
      });
      return await sendStaffInvitation(id,input.line,req.params.staffId,token);
    },
  );
  route("post", "/companies/:companyId/tasks", async (req) => {
    const input = z
        .object({
          line: lineSchema,
          assignee: z.string().uuid(),
          title: text(2, 160),
          instructions: text(2, 3000),
          dueDate: day,
        })
        .strict()
        .parse(req.body),
      { a, id } = await scope(req, input.line);
    if (!a.central || a.founder)
      fail(403, "The corresponding central office assigns company tasks.");
    await withTransaction(async (c) => {
      if (
        !(
          await c.query(
            "SELECT 1 FROM company_office_staff WHERE id=$1 AND company_id=$2 AND line=$3 AND active",
            [input.assignee, id, input.line],
          )
        ).rows.length
      )
        fail(400, "Choose active staff in this company office.");
      const tid = randomUUID();
      await c.query(
        "INSERT INTO company_office_tasks(id,company_id,line,assignee,title,instructions,due_date,assigned_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
        [
          tid,
          id,
          input.line,
          input.assignee,
          input.title,
          input.instructions,
          input.dueDate,
          a.id,
        ],
      );
      await audit(c, a.id, id, input.line, "TASK_ASSIGNED", { taskId: tid });
    });
    return {};
  });
  route("post", "/companies/:companyId/tasks/:taskId", async (req) => {
    const input = z
        .object({
          line: lineSchema,
          from: text(),
          to: z.enum(["IN_PROGRESS", "SUBMITTED", "COMPLETED", "RETURNED"]),
          response: text(2, 3000),
        })
        .strict()
        .parse(req.body),
      { a, id } = await scope(req, input.line);
    await withTransaction(async (c) => {
      const row = (
        await c.query(
          "SELECT * FROM company_office_tasks WHERE id=$1 AND company_id=$2 AND line=$3 FOR UPDATE",
          [z.string().uuid().parse(req.params.taskId), id, input.line],
        )
      ).rows[0];
      if (!row) fail(404, "Task not found.");
      if (row.status !== input.from) fail(409, "Task changed; reload.");
      const allowed = a.central
        ? { SUBMITTED: ["COMPLETED", "RETURNED"] }
        : {
            OPEN: ["IN_PROGRESS", "SUBMITTED"],
            RETURNED: ["IN_PROGRESS", "SUBMITTED"],
            IN_PROGRESS: ["SUBMITTED"],
          };
      if (
        !allowed[row.status]?.includes(input.to) ||
        (!a.central && row.assignee !== a.id) ||
        a.founder
      )
        fail(403, "This task transition is not permitted.");
      await c.query(
        "UPDATE company_office_tasks SET status=$1,response=$2 WHERE id=$3",
        [input.to, input.response, row.id],
      );
      await audit(c, a.id, id, input.line, "TASK_" + input.to, {
        taskId: row.id,
        response: input.response,
      });
    });
    return {};
  });
  route("post", "/companies/:companyId/records", async (req) => {
    const input = z
        .object({
          line: lineSchema,
          requestId: z.string().uuid(),
          kind: text(2, 40),
          title: text(2, 180),
          currency: z
            .string()
            .regex(/^[A-Z]{3}$/)
            .optional(),
          amount: money.optional(),
          details: z
            .object({
              date: day,
              reference: text(2, 160),
              evidence: text(5, 1000),
              notes: text(2, 4000),
              counterparty: text(1, 160).optional(),
              relatedRecordId: z.string().uuid().optional(),
              lines: z
                .array(
                  z
                    .object({
                      account: text(2, 100),
                      debit: money,
                      credit: money,
                    })
                    .strict(),
                )
                .min(2)
                .max(100)
                .optional(),
            })
            .strict(),
        })
        .strict()
        .parse(req.body),
      { a, id } = await scope(req, input.line);
    if (a.central)
      fail(
        403,
        "Company office staff prepare company records; central offices review them.",
      );
    if (!OFFICE_LINES[input.line].kinds.includes(input.kind))
      fail(400, "Record type does not belong to this office.");
    if (input.amount !== undefined && !input.currency)
      fail(400, "Choose the currency.");
    if (
      [
        "INVOICE",
        "EXPENSE",
        "RECEIPT",
        "PAYMENT_REQUEST",
        "BUDGET",
        "JOURNAL",
      ].includes(input.kind) &&
      (!input.currency ||
        input.amount === undefined ||
        cents(input.amount) <= 0n)
    )
      fail(400, "Enter a positive amount and currency.");
    if (input.kind === "PAYMENT_REQUEST" && !input.details.counterparty)
      fail(
        400,
        "Record the payee reference. Do not enter passwords or card credentials.",
      );
    if (input.kind === "JOURNAL") {
      const lines = input.details.lines;
      if (!lines) fail(400, "Provide balanced journal lines.");
      let debit = 0n,
        credit = 0n;
      for (const row of lines) {
        const d = cents(row.debit),
          cr = cents(row.credit);
        if ((d === 0n) === (cr === 0n))
          fail(400, "Each journal line needs one debit or credit.");
        debit += d;
        credit += cr;
      }
      if (debit !== credit || debit !== cents(input.amount))
        fail(400, "Journal debits, credits and amount must agree.");
    }
    return withTransaction(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        id + a.id + input.requestId,
      ]);
      const hash = digest(JSON.stringify(input)),
        old = (
          await c.query(
            "SELECT id,payload_hash FROM company_office_records WHERE company_id=$1 AND created_by=$2 AND request_id=$3",
            [id, a.id, input.requestId],
          )
        ).rows[0];
      if (old) {
        if (old.payload_hash !== hash)
          fail(
            409,
            "Submission reference already used for different information.",
          );
        return { id: old.id };
      }
      if (
        input.details.relatedRecordId &&
        !(
          await c.query(
            "SELECT 1 FROM company_office_records WHERE id=$1 AND company_id=$2",
            [input.details.relatedRecordId, id],
          )
        ).rows.length
      )
        fail(400, "Related record must belong to this company.");
      await lockPeriod(c,id,input.details.date.slice(0,7));
      if(input.kind==='JOURNAL'){const {rows:chart}=await c.query('SELECT code FROM office_work_chart WHERE company_id=$1 AND active',[id]);if(chart.length&&input.details.lines.some(line=>!chart.some(account=>account.code===line.account)))fail(400,'Use active chart-of-accounts codes in each journal line.');}
      const rid = randomUUID();
      await c.query(
        "INSERT INTO company_office_records(id,company_id,line,request_id,payload_hash,kind,title,currency,amount,details,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11)",
        [
          rid,
          id,
          input.line,
          input.requestId,
          hash,
          input.kind,
          input.title,
          input.currency || null,
          input.amount || null,
          JSON.stringify(input.details),
          a.id,
        ],
      );
      await audit(c, a.id, id, input.line, "RECORD_SUBMITTED", {
        recordId: rid,
        kind: input.kind,
      });
      return { id: rid };
    });
  });
  route(
    "post",
    "/companies/:companyId/records/:recordId/review",
    async (req) => {
      const input = z
          .object({
            line: lineSchema,
            from: text(),
            to: z.enum(["REVIEWED", "RETURNED", "AUTHORISED", "REJECTED"]),
            reason: text(5, 1000),
          })
          .strict()
          .parse(req.body),
        { a, id } = await scope(req, input.line);
      if (!a.central) fail(403, "Central office review required.");
      await withTransaction(async (c) => {
        const row = (
          await c.query(
            "SELECT * FROM company_office_records WHERE id=$1 AND company_id=$2 AND line=$3 FOR UPDATE",
            [z.string().uuid().parse(req.params.recordId), id, input.line],
          )
        ).rows[0];
        if (!row) fail(404, "Record not found.");
        if (row.status !== input.from) fail(409, "Record changed; reload.");
        if (row.created_by === a.id) fail(403, "Independent review required.");
        const payment = row.kind === "PAYMENT_REQUEST";
        if (payment) {
          if (input.to === "AUTHORISED" || input.to === "REJECTED") {
            if (!a.founder || row.status !== "REVIEWED")
              fail(
                403,
                "Founder authorisation follows central Finance review.",
              );
          } else if (
            a.founder ||
            row.status !== "SUBMITTED" ||
            !["REVIEWED", "RETURNED"].includes(input.to)
          )
            fail(
              403,
              "Central Finance reviews submitted payment requests first.",
            );
        } else if (
          row.status !== "SUBMITTED" ||
          !["REVIEWED", "RETURNED"].includes(input.to)
        )
          fail(400, "Invalid record transition.");
        await c.query(
          "UPDATE company_office_records SET status=$1,reviewed_by=$2,review_note=$3 WHERE id=$4",
          [input.to, a.id, input.reason, row.id],
        );
        await audit(c, a.id, id, input.line, "RECORD_" + input.to, {
          recordId: row.id,
          reason: input.reason,
        });
      });
      return {};
    },
  );
  // Company staff may use the established contribution workflow without acquiring Trust Admin access.
  async function contributionAuth(req, res, next) {
    try {
      await ensure();
      const admin = await getAdmin(req);
      if (admin) {
        req.admin = admin;
        return next();
      }
      const s = await staff(req);
      if (!s || s.line !== "ACCOUNTING") return res.sendStatus(403);
      req.admin = {
        admin_id: String(s.id),
        email: s.email,
        name: s.name,
        role: "COMPANY_ACCOUNTING",
        deployment: { permissions: [] },
        companyOffice: { companyId: s.company_id, line: s.line },
      };
      next();
    } catch (e) {
      next(e);
    }
  }
  async function getCompanyManager(req, publicId) {
    const s = await staff(req);
    if (!s || s.line !== "MANAGEMENT") return null;
    const company = (
      await query(
        "SELECT 1 FROM companies WHERE company_id=$1 AND details->>'publicCompanyId'=$2 AND UPPER(status)='ACTIVE'",
        [s.company_id, String(publicId)],
      )
    ).rows[0];
    return company
      ? {
          admin_id: String(s.id),
          name: s.name,
          email: s.email,
          role: "COMPANY_MANAGEMENT",
        }
      : null;
  }
  return {
    ensureSchema: ensure,
    getStaff: staff,
    getCompanyManager,
    contributionAuth,
  };
}
