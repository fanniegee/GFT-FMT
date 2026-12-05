import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";

const text = (min, max) => z.string().trim().min(min).max(max);
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const digest = (value) => createHash("sha256").update(value).digest("hex");
const departments = ["tv", "spotlight", "library"];
const companyOfficeLines = {
  "Companies Admin": { line: "MANAGEMENT", grant: "companies:manage" },
  Accountant: { line: "ACCOUNTING", grant: "bookkeeping:manage" },
  "Finance Admin": { line: "FINANCE", grant: "finances:manage" },
};
const snapshot = (a) => ({
  key: a.key,
  name: a.name,
  office: a.office,
  ...(a.companyId ? { companyId: a.companyId, line: a.line } : {}),
  ...(a.department ? { department: a.department } : {}),
});

export function installOfficeMessages(
  app,
  {
    query,
    withTransaction,
    getAdmin,
    getCompanyStaff,
    getClinicStaff,
    getCookie,
    sha256 = digest,
  },
) {
  let ready;
  const ensure = () =>
    (ready ??= withTransaction((c) =>
      c.query(`
    CREATE TABLE IF NOT EXISTS office_message_tickets(id UUID PRIMARY KEY,category TEXT NOT NULL CHECK(category IN('DEVELOPMENT_SUGGESTION','OFFICE_QUERY')),subject TEXT NOT NULL,priority TEXT NOT NULL CHECK(priority IN('NORMAL','IMPORTANT','URGENT')),creator_key TEXT NOT NULL,creator JSONB NOT NULL,current_target TEXT NOT NULL,target_label TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN('OPEN','IN_PROGRESS','ANSWERED','CLOSED')),version INTEGER NOT NULL DEFAULT 1,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS office_message_participants(ticket_id UUID NOT NULL REFERENCES office_message_tickets(id),actor_key TEXT NOT NULL,PRIMARY KEY(ticket_id,actor_key));
    CREATE TABLE IF NOT EXISTS office_message_posts(id UUID PRIMARY KEY,ticket_id UUID NOT NULL REFERENCES office_message_tickets(id),actor_key TEXT NOT NULL,actor JSONB NOT NULL,body TEXT NOT NULL,reference TEXT NOT NULL DEFAULT '',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS office_message_routes(ticket_id UUID NOT NULL REFERENCES office_message_tickets(id),step INTEGER NOT NULL,from_key TEXT NOT NULL,to_key TEXT NOT NULL,to_label TEXT NOT NULL,reason TEXT NOT NULL,actor JSONB NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(ticket_id,step));
    CREATE TABLE IF NOT EXISTS office_message_reads(ticket_id UUID NOT NULL REFERENCES office_message_tickets(id),actor_key TEXT NOT NULL,version INTEGER NOT NULL,PRIMARY KEY(ticket_id,actor_key));
    CREATE TABLE IF NOT EXISTS office_message_requests(actor_key TEXT NOT NULL,request_id UUID NOT NULL,payload_hash TEXT NOT NULL,result JSONB NOT NULL,PRIMARY KEY(actor_key,request_id));
    CREATE TABLE IF NOT EXISTS office_message_audit(id UUID PRIMARY KEY,ticket_id UUID NOT NULL REFERENCES office_message_tickets(id),actor JSONB NOT NULL,action TEXT NOT NULL,details JSONB NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
    CREATE INDEX IF NOT EXISTS office_message_queue ON office_message_tickets(current_target,status,updated_at);
    CREATE INDEX IF NOT EXISTS office_message_creator ON office_message_tickets(creator_key,updated_at);
    CREATE INDEX IF NOT EXISTS office_message_posts_ticket ON office_message_posts(ticket_id,created_at);
  `),
    ).catch((e) => {
      ready = undefined;
      throw e;
    }));
  function trust(row) {
    if (!row || String(row.role).toUpperCase() === "EMPLOYEE") return null;
    const founder = String(row.role).toUpperCase() === "FOUNDER";
    return {
      key: "trust:" + row.admin_id,
      id: row.admin_id,
      kind: "trust",
      name: row.name || row.role,
      office: founder ? "Founder" : row.role,
      top: true,
      founder,
      central: founder || row.role === "Super Admin",
      companyLine:
        companyOfficeLines[row.role] &&
        Array.isArray(row.deployment?.permissions) &&
        row.deployment.permissions.includes(companyOfficeLines[row.role].grant)
          ? companyOfficeLines[row.role].line
          : null,
    };
  }
  function departmental(row) {
    return {
      key: "department:" + row.department + ":" + row.id,
      id: row.id,
      kind: "department",
      department: row.department,
      name: row.name,
      office:
        ({
          tv: "GFT-TV",
          spotlight: "Spotlight Studio",
          library: "GFT-Library",
        }[row.department] || row.department) +
        " · " +
        row.role.replaceAll("_", " "),
      invitedBy: row.invited_by,
      top: row.role === "SUPER_ADMIN",
      founder: false,
      central: false,
    };
  }
  function clinic(row) {
    return {
      key: "clinic:" + row.staff_id,
      id: row.staff_id,
      kind: "clinic",
      name: row.full_name || row.fullName || row.name,
      office: "Clinic · " + row.role.replaceAll("_", " "),
      invitedBy: row.invited_by,
      invitedByRole: row.invited_by_role,
      top: row.role === "GGC_SUPER_ADMIN",
      founder: false,
      central: false,
    };
  }
  async function actor(req, context) {
    if (context === "trust") {
      const row = await getAdmin(req);
      if (!row) fail(401, "Sign in to the Trust platform.");
      const a = trust(row);
      if (!a)
        fail(
          403,
          "The Employee role is excluded from office suggestions and queries.",
        );
      return a;
    }
    if (context === "company") {
      const row = await getCompanyStaff(req);
      if (!row) fail(401, "Sign in to your assigned company office.");
      const assignment = (
        await query(
          "SELECT s.invited_by,c.name AS company_name FROM company_office_staff s JOIN companies c ON c.company_id=s.company_id WHERE s.id=$1 AND s.company_id=$2 AND s.line=$3 AND s.active AND UPPER(c.status)='ACTIVE'",
          [row.id, row.company_id, row.line],
        )
      ).rows[0];
      if (!assignment) fail(403, "Active company office assignment required.");
      return {
        key: "company:" + row.id,
        id: String(row.id),
        kind: "company",
        name: row.name,
        office: assignment.company_name + " · " + row.line.toLowerCase(),
        companyId: row.company_id,
        line: row.line,
        invitedBy: assignment.invited_by,
        top: false,
        founder: false,
        central: false,
      };
    }
    if (context === "clinic") {
      const row = await getClinicStaff(req);
      if (!row) fail(401, "Sign in to Clinic staff.");
      const own = (
        await query(
          "SELECT * FROM clinic_staff_users WHERE staff_id=$1 AND status='ACTIVE'",
          [row.staff_id],
        )
      ).rows[0];
      if (!own) fail(403, "Active Clinic office required.");
      return clinic(own);
    }
    if (departments.includes(context)) {
      const token = getCookie(req, "gft_department_session");
      if (!token) fail(401, "Sign in to this department office.");
      const row = (
        await query(
          "SELECT a.id,a.department,a.name,a.role,a.invited_by FROM gft_department_sessions s JOIN gft_department_staff a ON a.id=s.staff_id WHERE s.token_hash=$1 AND s.expires_at>NOW() AND a.department=$2 AND a.password_hash IS NOT NULL",
          [sha256(token), context],
        )
      ).rows[0];
      if (!row) fail(401, "This department session has expired.");
      return departmental(row);
    }
    fail(404, "Unknown office.");
  }
  async function trustParent(id, run = query) {
    if (!id) return null;
    const row = (
      await run(
        "SELECT admin_id,name,role,deployment FROM gft_admin_accounts WHERE admin_id=$1 AND active AND UPPER(status)='ACTIVE'",
        [id],
      )
    ).rows[0];
    return trust(row);
  }
  async function parent(a, run = query) {
    if (a.kind === "trust" && a.office === "Super Admin")
      return { key: "FOUNDER", label: "Founder", issue: "" };
    if (a.top)
      return {
        key: "CENTRAL",
        label: "Founder & Trust Super Admin",
        issue: "",
      };
    let p;
    if (a.kind === "company") p = await trustParent(a.invitedBy, run);
    if (a.kind === "department") {
      const row = (
        await run(
          "SELECT id,department,name,role,invited_by FROM gft_department_staff WHERE id=$1 AND department=$2 AND password_hash IS NOT NULL",
          [a.invitedBy, a.department],
        )
      ).rows[0];
      p = row ? departmental(row) : await trustParent(a.invitedBy, run);
    }
    if (a.kind === "clinic") {
      if (
        ["FOUNDER", "TRUST_ADMIN"].includes(
          String(a.invitedByRole).toUpperCase(),
        )
      )
        p = await trustParent(a.invitedBy, run);
      else {
        const row = (
          await run(
            "SELECT staff_id,full_name,role,invited_by,invited_by_role FROM clinic_staff_users WHERE staff_id=$1 AND status='ACTIVE'",
            [a.invitedBy],
          )
        ).rows[0];
        p = row ? clinic(row) : await trustParent(a.invitedBy, run);
      }
    }
    if (!p || p.key === a.key)
      return {
        key: "CENTRAL",
        label: "Founder & Trust Super Admin",
        issue:
          "Recorded supervising office is unavailable or invalid; central routing review required.",
      };
    if (p.founder)
      return {
        key: "CENTRAL",
        label: "Founder & Trust Super Admin",
        issue: "",
      };
    return { key: p.key, label: p.name + " · " + p.office, issue: "" };
  }
  const audit = (c, a, id, action, details = {}) =>
    c.query(
      "INSERT INTO office_message_audit VALUES($1,$2,$3::jsonb,$4,$5::jsonb,NOW())",
      [
        randomUUID(),
        id,
        JSON.stringify(snapshot(a)),
        action,
        JSON.stringify(details),
      ],
    );
  const join = (c, id, key) =>
    c.query(
      "INSERT INTO office_message_participants VALUES($1,$2) ON CONFLICT DO NOTHING",
      [id, key],
    );
  const present = (t) =>
    t.current_target === "CENTRAL" && t.creator.office === "Super Admin"
      ? { ...t, current_target: "FOUNDER", target_label: "Founder" }
      : t;
  const groups = (a) =>
    a.founder ? ["CENTRAL", "FOUNDER"] : a.central ? ["CENTRAL"] : [];
  const recipient = (a, t) =>
    t.current_target === a.key ||
    (t.current_target === "FOUNDER" && a.founder) ||
    (t.current_target === "CENTRAL" &&
      (a.founder || (a.central && t.creator.office !== "Super Admin")));
  async function ticket(c, a, id, lock = false) {
    const row = (
      await c.query(
        "SELECT * FROM office_message_tickets WHERE id=$1" +
          (lock ? " FOR UPDATE" : ""),
        [z.string().uuid().parse(id)],
      )
    ).rows[0];
    if (!row) fail(404, "Case not found.");
    const visible =
      a.founder ||
      (
        await c.query(
          "SELECT 1 FROM office_message_participants WHERE ticket_id=$1 AND (actor_key=$2 OR actor_key=ANY($3::text[]))",
          [
            id,
            a.key,
            row.creator.office === "Super Admin" && !a.founder ? [] : groups(a),
          ],
        )
      ).rows.length;
    if (!visible) fail(403, "This case belongs to another office.");
    return present(row);
  }
  async function mutate(a, input, action, fn) {
    return withTransaction(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        a.key + input.requestId,
      ]);
      const hash = digest(JSON.stringify({ action, input })),
        old = (
          await c.query(
            "SELECT payload_hash,result FROM office_message_requests WHERE actor_key=$1 AND request_id=$2",
            [a.key, input.requestId],
          )
        ).rows[0];
      if (old) {
        if (old.payload_hash !== hash)
          fail(
            409,
            "Submission reference already used for different information.",
          );
        return old.result;
      }
      const result = await fn(c);
      await c.query(
        "INSERT INTO office_message_requests VALUES($1,$2,$3,$4::jsonb)",
        [a.key, input.requestId, hash, JSON.stringify(result)],
      );
      return result;
    });
  }
  function route(method, suffix, fn) {
    const handler = async (req, res) => {
      res.set("Cache-Control", "no-store");
      try {
        if (method !== "get") {
          if (!req.is("application/json")) fail(415, "Send JSON.");
          const origin = req.get("origin");
          if (origin && new URL(origin).host !== req.get("host"))
            fail(403, "Use your office website.");
        }
        await ensure();
        const context = req.params.context || req.params.department;
        if (!["trust", "company", "clinic", ...departments].includes(context))
          fail(404, "Unknown office.");
        const a = await actor(req, context);
        res.json({ ok: true, ...(await fn(req, a)) });
      } catch (e) {
        if (!e.status && !(e instanceof z.ZodError))
          console.error("Office message request failed", e.code || e.name);
        res.status(e instanceof z.ZodError ? 400 : e.status || 503).json({
          ok: false,
          error:
            e instanceof z.ZodError
              ? "Check the case details."
              : e.status
                ? e.message
                : "Office communications are temporarily unavailable.",
        });
      }
    };
    app[method]("/api/office-messages/:context" + suffix, handler);
    // Department cookies retain their existing narrow path; no session cookie is widened.
    app[method](
      "/api/staff-admin/:department/office-messages" + suffix,
      handler,
    );
  }
  async function companyRecipients(a, run = query, id = null) {
    if (a.kind !== "trust" || !a.companyLine)
      fail(
        403,
        "The matching central Trust office role and management permission are required.",
      );
    return (
      await run(
        "SELECT s.id,s.name,s.company_id,s.line,c.name AS company_name FROM company_office_staff s JOIN companies c ON c.company_id=s.company_id WHERE s.invited_by=$1 AND s.line=$2 AND s.active AND s.password_hash IS NOT NULL AND UPPER(c.status)='ACTIVE' AND ($3::uuid IS NULL OR s.id=$3::uuid) ORDER BY c.name,s.name" +
          (id ? " FOR SHARE OF s,c" : ""),
        [a.id, a.companyLine, id],
      )
    ).rows;
  }
  route("get", "/company-recipients", async (req, a) => ({
    recipients: await companyRecipients(a),
  }));
  route("get", "/me", async (req, a) => {
    const unread = (
      await query(
        "SELECT COUNT(*)::int AS count FROM office_message_tickets t LEFT JOIN office_message_reads r ON r.ticket_id=t.id AND r.actor_key=$1 WHERE COALESCE(r.version,0)<t.version AND EXISTS(SELECT 1 FROM office_message_participants p WHERE p.ticket_id=t.id AND (p.actor_key=$1 OR (p.actor_key=ANY($2::text[]) AND (t.creator->>'office'<>'Super Admin' OR 'FOUNDER'=ANY($2::text[])))))",
        [a.key, groups(a)],
      )
    ).rows[0].count;
    return {
      actor: { ...snapshot(a), founder: a.founder, central: a.central },
      destination: await parent(a),
      canContactCompanies: Boolean(a.companyLine),
      unread,
    };
  });
  route("get", "/tickets", async (req, a) => {
    const oversight = req.query.oversight === "1";
    if (oversight && !a.founder) fail(403, "Founder oversight required.");
    const offset = z.coerce
        .number()
        .int()
        .min(0)
        .max(1000000)
        .parse(req.query.offset || 0),
      limit = z.coerce
        .number()
        .int()
        .min(1)
        .max(100)
        .parse(req.query.limit || 100);
    const companyFilter = req.query.company
      ? z.string().uuid().parse(req.query.company)
      : null;
    const lineFilter = req.query.line
      ? z.enum(["MANAGEMENT", "ACCOUNTING", "FINANCE"]).parse(req.query.line)
      : null;
    const rows = (
      await query(
        "SELECT t.*,COALESCE(r.version,0)<t.version AS unread FROM office_message_tickets t LEFT JOIN office_message_reads r ON r.ticket_id=t.id AND r.actor_key=$1 WHERE ($2::boolean OR EXISTS(SELECT 1 FROM office_message_participants p WHERE p.ticket_id=t.id AND (p.actor_key=$1 OR (p.actor_key=ANY($3::text[]) AND (t.creator->>'office'<>'Super Admin' OR 'FOUNDER'=ANY($3::text[])))))) AND ($6::text IS NULL OR COALESCE(t.creator->>'companyId',t.creator->>'relatedCompanyId')=$6::text) AND ($7::text IS NULL OR COALESCE(t.creator->>'line',t.creator->>'relatedLine')=$7::text) ORDER BY t.updated_at DESC,t.id DESC LIMIT $4 OFFSET $5",
        [a.key, oversight, groups(a), limit, offset, companyFilter, lineFilter],
      )
    ).rows;
    return {
      tickets: rows.map((t) => ({
        ...present(t),
        canManage: recipient(a, t),
        canEscalate:
          recipient(a, t) && !["CENTRAL", "FOUNDER"].includes(t.current_target),
        mine: t.creator_key === a.key,
      })),
      nextOffset: rows.length === limit ? offset + limit : null,
    };
  });
  route("post", "/tickets", async (req, a) => {
    if (a.founder)
      fail(
        403,
        "Founder reviews and addresses submitted cases; the Founder does not submit office queries.",
      );
    const input = z
      .object({
        requestId: z.string().uuid(),
        category: z.enum(["DEVELOPMENT_SUGGESTION", "OFFICE_QUERY"]),
        subject: text(3, 180),
        priority: z.enum(["NORMAL", "IMPORTANT", "URGENT"]),
        body: text(10, 10000),
        reference: text(0, 1000),
        recipientId: z.string().uuid().optional(),
      })
      .strict()
      .parse(req.body);
    return mutate(a, input, "CREATE", async (c) => {
      let target;
      if (input.recipientId) {
        const selected = (
          await companyRecipients(
            a,
            (sql, params) => c.query(sql, params),
            input.recipientId,
          )
        )[0];
        if (!selected)
          fail(
            403,
            "Choose an active, accepted company officer in your own reporting line.",
          );
        target = {
          key: "company:" + selected.id,
          label:
            selected.company_name +
            " · " +
            selected.line +
            " · " +
            selected.name,
          issue: "",
          companyId: selected.company_id,
          line: selected.line,
        };
      } else target = await parent(a, (sql, params) => c.query(sql, params));
      const id = randomUUID();
      const creator = {
        ...snapshot(a),
        ...(target.companyId
          ? { relatedCompanyId: target.companyId, relatedLine: target.line }
          : {}),
      };
      await c.query(
        "INSERT INTO office_message_tickets(id,category,subject,priority,creator_key,creator,current_target,target_label) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8)",
        [
          id,
          input.category,
          input.subject,
          input.priority,
          a.key,
          JSON.stringify(creator),
          target.key,
          target.label,
        ],
      );
      await join(c, id, a.key);
      await join(c, id, target.key);
      await c.query(
        "INSERT INTO office_message_posts(id,ticket_id,actor_key,actor,body,reference) VALUES($1,$2,$3,$4::jsonb,$5,$6)",
        [
          randomUUID(),
          id,
          a.key,
          JSON.stringify(snapshot(a)),
          input.body,
          input.reference,
        ],
      );
      await c.query(
        "INSERT INTO office_message_routes(ticket_id,step,from_key,to_key,to_label,reason,actor) VALUES($1,0,$2,$3,$4,$5,$6::jsonb)",
        [
          id,
          a.key,
          target.key,
          target.label,
          target.issue ||
            (input.recipientId
              ? "Sent to the assigned company office."
              : "Submitted to the supervising office."),
          JSON.stringify(snapshot(a)),
        ],
      );
      await audit(c, a, id, "CREATED", {
        destination: target.label,
        routingIssue: target.issue,
      });
      return { id, version: 1 };
    });
  });
  route("get", "/tickets/:id", async (req, a) =>
    withTransaction(async (c) => {
      const row = await ticket(c, a, req.params.id);
      const posts = (
          await c.query(
            "SELECT id,actor,body,reference,created_at FROM office_message_posts WHERE ticket_id=$1 ORDER BY created_at,id",
            [row.id],
          )
        ).rows,
        routes = (
          await c.query(
            "SELECT step,from_key,to_key,to_label,reason,actor,created_at FROM office_message_routes WHERE ticket_id=$1 ORDER BY step",
            [row.id],
          )
        ).rows,
        events = (
          await c.query(
            "SELECT actor,action,details,created_at FROM office_message_audit WHERE ticket_id=$1 ORDER BY created_at,id",
            [row.id],
          )
        ).rows;
      await c.query(
        "INSERT INTO office_message_reads VALUES($1,$2,$3) ON CONFLICT(ticket_id,actor_key) DO UPDATE SET version=GREATEST(office_message_reads.version,EXCLUDED.version)",
        [row.id, a.key, row.version],
      );
      return {
        ticket: row,
        posts,
        routes,
        events,
        canManage: recipient(a, row),
        canEscalate:
          recipient(a, row) &&
          !["CENTRAL", "FOUNDER"].includes(row.current_target),
        mine: row.creator_key === a.key,
      };
    }),
  );
  route("post", "/tickets/:id/replies", async (req, a) => {
    const input = z
        .object({
          requestId: z.string().uuid(),
          body: text(2, 10000),
          reference: text(0, 1000),
        })
        .strict()
        .parse(req.body),
      id = z.string().uuid().parse(req.params.id);
    return mutate(a, { ...input, ticketId: id }, "REPLY", async (c) => {
      const row = await ticket(c, a, id, true);
      if (row.status === "CLOSED")
        fail(409, "Reopen this case before replying.");
      if (a.founder) await join(c, id, a.key);
      await c.query(
        "INSERT INTO office_message_posts(id,ticket_id,actor_key,actor,body,reference) VALUES($1,$2,$3,$4::jsonb,$5,$6)",
        [
          randomUUID(),
          id,
          a.key,
          JSON.stringify(snapshot(a)),
          input.body,
          input.reference,
        ],
      );
      await c.query(
        "UPDATE office_message_tickets SET status=CASE WHEN status='ANSWERED' AND creator_key=$1 THEN 'OPEN' ELSE status END,version=version+1,updated_at=NOW() WHERE id=$2",
        [a.key, id],
      );
      await audit(c, a, id, "REPLIED");
      return { id };
    });
  });
  route("post", "/tickets/:id/escalate", async (req, a) => {
    const input = z
        .object({
          requestId: z.string().uuid(),
          version: z.number().int().positive(),
          reason: text(5, 1000),
        })
        .strict()
        .parse(req.body),
      id = z.string().uuid().parse(req.params.id);
    return mutate(a, { ...input, ticketId: id }, "ESCALATE", async (c) => {
      const row = await ticket(c, a, id, true);
      if (
        !recipient(a, row) ||
        ["CENTRAL", "FOUNDER"].includes(row.current_target)
      )
        fail(
          403,
          "Only the receiving office can escalate to its supervising office.",
        );
      if (row.version !== input.version || row.status === "CLOSED")
        fail(409, "Case changed or closed. Reload before escalating.");
      let target = await parent(a, (s, p) => c.query(s, p));
      const previous = (
        await c.query(
          "SELECT to_key FROM office_message_routes WHERE ticket_id=$1",
          [id],
        )
      ).rows;
      if (previous.some((r) => r.to_key === target.key)) {
        target = {
          key: "CENTRAL",
          label: "Founder & Trust Super Admin",
          issue: "Reporting loop detected; central routing review required.",
        };
      }
      await join(c, id, target.key);
      const step = (
        await c.query(
          "SELECT MAX(step)+1 AS step FROM office_message_routes WHERE ticket_id=$1",
          [id],
        )
      ).rows[0].step;
      await c.query(
        "INSERT INTO office_message_routes(ticket_id,step,from_key,to_key,to_label,reason,actor) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)",
        [
          id,
          step,
          a.key,
          target.key,
          target.label,
          input.reason + (target.issue ? " · " + target.issue : ""),
          JSON.stringify(snapshot(a)),
        ],
      );
      await c.query(
        "UPDATE office_message_tickets SET current_target=$1,target_label=$2,status='OPEN',version=version+1,updated_at=NOW() WHERE id=$3",
        [target.key, target.label, id],
      );
      await audit(c, a, id, "ESCALATED", {
        to: target.label,
        reason: input.reason,
        routingIssue: target.issue,
      });
      return { id };
    });
  });
  route("post", "/tickets/:id/status", async (req, a) => {
    const input = z
        .object({
          requestId: z.string().uuid(),
          version: z.number().int().positive(),
          status: z.enum(["OPEN", "IN_PROGRESS", "ANSWERED", "CLOSED"]),
          reason: text(5, 1000),
        })
        .strict()
        .parse(req.body),
      id = z.string().uuid().parse(req.params.id);
    return mutate(a, { ...input, ticketId: id }, "STATUS", async (c) => {
      const row = await ticket(c, a, id, true);
      if (row.version !== input.version)
        fail(409, "Case changed. Reload before updating.");
      const own = row.creator_key === a.key,
        receives = recipient(a, row);
      if (!receives && !own)
        fail(
          403,
          "Only the current receiving office or case author can update its status.",
        );
      const allowed =
        row.status === "CLOSED"
          ? input.status === "OPEN"
          : input.status === "CLOSED" ||
            (receives &&
              !own &&
              ["IN_PROGRESS", "ANSWERED"].includes(input.status));
      if (!allowed || input.status === row.status)
        fail(400, "This status transition is not permitted.");
      await c.query(
        "UPDATE office_message_tickets SET status=$1,version=version+1,updated_at=NOW() WHERE id=$2",
        [input.status, id],
      );
      await audit(c, a, id, "STATUS_CHANGED", {
        from: row.status,
        to: input.status,
        reason: input.reason,
      });
      return { id };
    });
  });
  route("post", "/tickets/:id/recover", async (req, a) => {
    if (!a.founder)
      fail(
        403,
        "Founder oversight is required for central routing intervention.",
      );
    const input = z
        .object({
          requestId: z.string().uuid(),
          version: z.number().int().positive(),
          reason: text(5, 1000),
        })
        .strict()
        .parse(req.body),
      id = z.string().uuid().parse(req.params.id);
    return mutate(a, { ...input, ticketId: id }, "RECOVER", async (c) => {
      const row = await ticket(c, a, id, true);
      if (
        row.version !== input.version ||
        row.status === "CLOSED" ||
        ["CENTRAL", "FOUNDER"].includes(row.current_target)
      )
        fail(
          409,
          "Reload an open office-level case before central routing intervention.",
        );
      await join(c, id, "CENTRAL");
      const step = (
        await c.query(
          "SELECT MAX(step)+1 AS step FROM office_message_routes WHERE ticket_id=$1",
          [id],
        )
      ).rows[0].step;
      await c.query(
        "INSERT INTO office_message_routes(ticket_id,step,from_key,to_key,to_label,reason,actor) VALUES($1,$2,$3,'CENTRAL','Founder & Trust Super Admin',$4,$5::jsonb)",
        [
          id,
          step,
          row.current_target,
          input.reason,
          JSON.stringify(snapshot(a)),
        ],
      );
      await c.query(
        "UPDATE office_message_tickets SET current_target='CENTRAL',target_label='Founder & Trust Super Admin',status='OPEN',version=version+1,updated_at=NOW() WHERE id=$1",
        [id],
      );
      await audit(c, a, id, "RECOVERED_TO_CENTRAL", {
        from: row.current_target,
        reason: input.reason,
      });
      return { id };
    });
  });
  return { ensureSchema: ensure };
}
