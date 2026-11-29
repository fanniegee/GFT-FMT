import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";

const text = (min = 1, max = 500) => z.string().trim().min(min).max(max);
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(s + "T00:00:00Z");
    return !isNaN(d) && d.toISOString().slice(0, 10) === s;
  });
const hash = (v) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const today = () => new Date(Date.now() + 7200000).toISOString().slice(0, 10);
const detailsSchema = z
  .object({
    fullName: text(2, 160),
    jobTitle: text(2, 160),
    department: text(2, 120),
    employmentType: z.enum([
      "PERMANENT",
      "FIXED_TERM",
      "PART_TIME",
      "CASUAL",
      "CONTRACTOR",
    ]),
    startDate: day,
    contractEndDate: day.optional(),
    supervisor: text(2, 160),
    contractReference: text(2, 180),
    email: z.string().trim().email().max(254).optional(),
    phone: text(5, 40).optional(),
  })
  .strict()
  .refine((v) => !v.contractEndDate || v.contractEndDate >= v.startDate, {
    message: "Contract end precedes start.",
  })
  .refine(
    (v) => v.employmentType !== "FIXED_TERM" || Boolean(v.contractEndDate),
    { message: "Fixed-term contract needs an end date." },
  );

export function employmentAuthority(admin) {
  if (!admin) return null;
  const permissions = admin.deployment?.permissions || [],
    founder = String(admin.role).toUpperCase() === "FOUNDER";
  const central =
    admin.role === "Companies Admin" &&
    permissions.includes("companies:manage");
  const review =
    !founder && !central && permissions.includes("employment:review");
  if (
    !founder &&
    !central &&
    !review &&
    !permissions.includes("employment:view")
  )
    return null;
  return {
    id: admin.admin_id,
    name: admin.name,
    local: false,
    founder,
    central,
    review,
    stage: founder ? "FOUNDER" : central ? "CENTRAL" : review ? "TRUST" : null,
  };
}

export function installCompanyEmployment(
  app,
  { query, withTransaction, getAdmin, getStaff, ensureOffices },
) {
  const base = "/api/company-employment";
  let ready;
  const audit = (c, companyId, actor, action, details) =>
    c.query(
      "INSERT INTO company_employment_audit VALUES($1,$2,$3,$4,$5::jsonb,NOW())",
      [randomUUID(), companyId, actor, action, JSON.stringify(details)],
    );
  const ensure = () =>
    (ready ??= (async () => {
      await ensureOffices();
      await withTransaction(async (c) => {
        await c.query(`
    CREATE TABLE IF NOT EXISTS company_employees(
      id UUID PRIMARY KEY,company_id UUID NOT NULL REFERENCES companies(company_id),employee_number TEXT NOT NULL,
      details JSONB NOT NULL,status TEXT NOT NULL CHECK(status IN('APPOINTED','ACTIVE','ON_LEAVE','SUSPENDED','ENDED','CANCELLED')),
      version INTEGER NOT NULL DEFAULT 1,created_by TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(company_id,employee_number));
    CREATE TABLE IF NOT EXISTS company_employment_events(
      id UUID PRIMARY KEY,company_id UUID NOT NULL REFERENCES companies(company_id),employee_id UUID NOT NULL REFERENCES company_employees(id),
      version INTEGER NOT NULL,request_id UUID NOT NULL,payload_hash TEXT NOT NULL,action TEXT NOT NULL,effective_date DATE NOT NULL,
      reason TEXT NOT NULL,evidence TEXT NOT NULL,snapshot JSONB NOT NULL,created_by TEXT NOT NULL,created_name TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(employee_id,version),UNIQUE(company_id,created_by,request_id));
    CREATE TABLE IF NOT EXISTS company_employment_notifications(
      id UUID PRIMARY KEY,event_id UUID NOT NULL REFERENCES company_employment_events(id),company_id UUID NOT NULL REFERENCES companies(company_id),
      stage TEXT NOT NULL CHECK(stage IN('CENTRAL','TRUST','FOUNDER')),
      status TEXT NOT NULL CHECK(status IN('WAITING','PENDING','ACKNOWLEDGED','SUPERSEDED')),
      acknowledged_by TEXT,acknowledged_name TEXT,acknowledgement TEXT,acknowledged_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(event_id,stage));
    CREATE TABLE IF NOT EXISTS company_employment_audit(id UUID PRIMARY KEY,company_id UUID NOT NULL REFERENCES companies(company_id),actor TEXT NOT NULL,action TEXT NOT NULL,details JSONB NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
    CREATE INDEX IF NOT EXISTS company_employees_scope ON company_employees(company_id,status);
    CREATE INDEX IF NOT EXISTS company_employment_event_scope ON company_employment_events(company_id,created_at);
    CREATE INDEX IF NOT EXISTS company_employment_queue ON company_employment_notifications(stage,status,company_id);
  `);
      });
    })().catch((e) => {
      ready = undefined;
      throw e;
    }));
  async function actor(req) {
    const admin = await getAdmin(req);
    if (admin) {
      const a = employmentAuthority(admin);
      if (!a) fail(403, "Employment oversight permission is required.");
      return a;
    }
    const staff = await getStaff(req);
    if (!staff || staff.line !== "MANAGEMENT")
      fail(
        401,
        "Sign in as the assigned company manager or an authorised Trust officer.",
      );
    return {
      id: String(staff.id),
      name: staff.name,
      local: true,
      companyId: staff.company_id,
      founder: false,
      central: false,
      review: false,
      stage: null,
    };
  }
  async function scope(req) {
    const a = await actor(req),
      id = z.string().uuid().parse(req.params.companyId);
    if (a.local && a.companyId !== id)
      fail(403, "This employment register belongs to another company.");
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
  function route(method, path, fn) {
    app[method](base + path, async (req, res) => {
      res.set("Cache-Control", "no-store");
      try {
        if (method !== "get") {
          if (!req.is("application/json")) fail(415, "Send JSON.");
          const origin = req.get("origin");
          if (origin && new URL(origin).host !== req.get("host"))
            fail(403, "Use the employment register website.");
        }
        await ensure();
        res.json({ ok: true, ...(await fn(req)) });
      } catch (e) {
        if (!e.status && !(e instanceof z.ZodError))
          console.error("Company employment request failed", e.code || e.name);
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
                ? "Check the entered employment details."
                : e.status
                  ? e.message
                  : e.code === "23505"
                    ? "The employee number or submission reference already exists."
                    : "The employment register is temporarily unavailable.",
          });
      }
    });
  }
  async function repeated(c, id, a, input) {
    const old = (
      await c.query(
        "SELECT id,employee_id,payload_hash FROM company_employment_events WHERE company_id=$1 AND created_by=$2 AND request_id=$3",
        [id, a.id, input.requestId],
      )
    ).rows[0];
    if (old) {
      if (old.payload_hash !== hash(input))
        fail(
          409,
          "Submission reference already used for different information.",
        );
      return { id: old.employee_id, eventId: old.id, repeated: true };
    }
    return null;
  }
  async function event(c, a, id, employeeId, version, input, snapshot) {
    const eid = randomUUID();
    await c.query(
      "INSERT INTO company_employment_events(id,company_id,employee_id,version,request_id,payload_hash,action,effective_date,reason,evidence,snapshot,created_by,created_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13)",
      [
        eid,
        id,
        employeeId,
        version,
        input.requestId,
        hash(input),
        input.action,
        input.effectiveDate,
        input.reason,
        input.evidence,
        JSON.stringify(snapshot),
        a.id,
        a.name || a.id,
      ],
    );
    await c.query(
      "UPDATE company_employment_notifications SET status='SUPERSEDED' WHERE event_id IN(SELECT id FROM company_employment_events WHERE employee_id=$1 AND version<$2) AND status IN('PENDING','WAITING')",
      [employeeId, version],
    );
    for (const stage of ["CENTRAL", "TRUST", "FOUNDER"])
      await c.query(
        "INSERT INTO company_employment_notifications(id,event_id,company_id,stage,status) VALUES($1,$2,$3,$4,$5)",
        [
          randomUUID(),
          eid,
          id,
          stage,
          stage === "CENTRAL" ? "PENDING" : "WAITING",
        ],
      );
    await audit(c, id, a.id, "EMPLOYMENT_" + input.action, {
      employeeId,
      eventId: eid,
      version,
    });
    return { id: employeeId, eventId: eid, version };
  }
  route("get", "/me", async (req) => {
    const a = await actor(req);
    const companies = (
      await query(
        "SELECT company_id,name FROM companies WHERE UPPER(status)='ACTIVE' AND ($1::boolean OR company_id=$2::uuid) ORDER BY name",
        [!a.local, a.local ? a.companyId : null],
      )
    ).rows;
    const pending = a.stage
      ? (
          await query(
            "SELECT COUNT(*)::int AS count FROM company_employment_notifications n JOIN company_employees e ON e.company_id=n.company_id JOIN companies c ON c.company_id=n.company_id WHERE n.stage=$1 AND n.status='PENDING' AND UPPER(c.status)='ACTIVE' AND e.id=(SELECT employee_id FROM company_employment_events WHERE id=n.event_id)",
            [a.stage],
          )
        ).rows[0].count
      : 0;
    return { actor: a, companies, pending };
  });
  route("get", "/inbox", async (req) => {
    const a = await actor(req);
    const items = (
      await query(
        "SELECT n.id,n.company_id,c.name AS company_name,n.stage,n.status,e.action,e.effective_date,e.snapshot->'details'->>'fullName' AS employee_name FROM company_employment_notifications n JOIN company_employment_events e ON e.id=n.event_id JOIN company_employees p ON p.id=e.employee_id AND p.version=e.version JOIN companies c ON c.company_id=n.company_id WHERE n.status='PENDING' AND UPPER(c.status)='ACTIVE' AND ($1::boolean OR n.company_id=$2::uuid) AND ($3::text IS NULL OR n.stage=$3) ORDER BY n.created_at,n.id LIMIT 500",
        [!a.local, a.local ? a.companyId : null, a.stage],
      )
    ).rows;
    return { items };
  });
  route("get", "/companies/:companyId/register", async (req) => {
    const { a, id } = await scope(req);
    return withTransaction(async (c) => {
      const employees = (
        await c.query(
          "SELECT * FROM company_employees WHERE company_id=$1 ORDER BY details->>'fullName',employee_number",
          [id],
        )
      ).rows;
      const events = (
        await c.query(
          "SELECT * FROM company_employment_events WHERE company_id=$1 ORDER BY created_at DESC LIMIT 500",
          [id],
        )
      ).rows;
      const currentEvents = (
        await c.query(
          "SELECT e.* FROM company_employment_events e JOIN company_employees p ON p.id=e.employee_id AND p.version=e.version WHERE e.company_id=$1 ORDER BY e.created_at DESC",
          [id],
        )
      ).rows;
      const notifications = (
        await c.query(
          "SELECT * FROM company_employment_notifications WHERE company_id=$1 ORDER BY created_at DESC",
          [id],
        )
      ).rows;
      const history = (
        await c.query(
          "SELECT actor,action,details,created_at FROM company_employment_audit WHERE company_id=$1 ORDER BY created_at DESC LIMIT 200",
          [id],
        )
      ).rows;
      await audit(c, id, a.id, "EMPLOYMENT_REGISTER_VIEWED", {});
      return { employees, events, currentEvents, notifications, history };
    });
  });
  route(
    "get",
    "/companies/:companyId/employees/:employeeId/history",
    async (req) => {
      const { a, id } = await scope(req),
        eid = z.string().uuid().parse(req.params.employeeId);
      return withTransaction(async (c) => {
        if (
          !(
            await c.query(
              "SELECT 1 FROM company_employees WHERE id=$1 AND company_id=$2",
              [eid, id],
            )
          ).rows.length
        )
          fail(404, "Employee not found in this company.");
        const events = (
          await c.query(
            "SELECT * FROM company_employment_events WHERE employee_id=$1 AND company_id=$2 ORDER BY version DESC",
            [eid, id],
          )
        ).rows;
        const notifications = (
          await c.query(
            "SELECT n.* FROM company_employment_notifications n JOIN company_employment_events e ON e.id=n.event_id WHERE e.employee_id=$1 AND n.company_id=$2 ORDER BY e.version DESC,n.created_at",
            [eid, id],
          )
        ).rows;
        await audit(c, id, a.id, "EMPLOYEE_HISTORY_VIEWED", {
          employeeId: eid,
        });
        return { events, notifications };
      });
    },
  );
  route("post", "/companies/:companyId/employees", async (req) => {
    const input = z
        .object({
          requestId: z.string().uuid(),
          employeeNumber: text(2, 60).transform((v) => v.toUpperCase()),
          details: detailsSchema,
          reason: text(5, 1000),
          evidence: text(5, 1000),
        })
        .strict()
        .parse(req.body),
      { a, id } = await scope(req);
    if (!a.local)
      fail(
        403,
        "The assigned company manager records employment. Central offices review and acknowledge.",
      );
    return withTransaction(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        id + a.id + input.requestId,
      ]);
      const old = await repeated(c, id, a, input);
      if (old) return old;
      const eid = randomUUID(),
        status = input.details.startDate > today() ? "APPOINTED" : "ACTIVE";
      await c.query(
        "INSERT INTO company_employees(id,company_id,employee_number,details,status,created_by) VALUES($1,$2,$3,$4::jsonb,$5,$6)",
        [
          eid,
          id,
          input.employeeNumber,
          JSON.stringify(input.details),
          status,
          a.id,
        ],
      );
      const data = {
        ...input,
        action: "HIRED",
        effectiveDate: input.details.startDate,
      };
      // Idempotency hashes the original request, not server-added event attributes.
      const result = await event(c, a, id, eid, 1, data, {
        employeeNumber: input.employeeNumber,
        details: input.details,
        status,
      });
      await c.query(
        "UPDATE company_employment_events SET payload_hash=$1 WHERE id=$2",
        [hash(input), result.eventId],
      );
      return result;
    });
  });
  route(
    "post",
    "/companies/:companyId/employees/:employeeId/events",
    async (req) => {
      const input = z
          .object({
            requestId: z.string().uuid(),
            version: z.number().int().positive(),
            action: z.enum([
              "AMENDED",
              "STARTED",
              "ON_LEAVE",
              "RETURNED_TO_WORK",
              "SUSPENDED",
              "REINSTATED",
              "ENDED",
              "CANCELLED",
              "REHIRED",
            ]),
            effectiveDate: day,
            reason: text(5, 1000),
            evidence: text(5, 1000),
            details: detailsSchema.optional(),
          })
          .strict()
          .parse(req.body),
        { a, id } = await scope(req);
      if (!a.local)
        fail(
          403,
          "Only the assigned company manager records employment changes.",
        );
      const eid = z.string().uuid().parse(req.params.employeeId);
      return withTransaction(async (c) => {
        await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
          id + a.id + input.requestId,
        ]);
        const old = await repeated(c, id, a, input);
        if (old) {
          if (old.id !== eid)
            fail(409, "Submission reference belongs to another employee.");
          return old;
        }
        const row = (
          await c.query(
            "SELECT * FROM company_employees WHERE id=$1 AND company_id=$2 FOR UPDATE",
            [eid, id],
          )
        ).rows[0];
        if (!row) fail(404, "Employee not found in this company.");
        if (row.version !== input.version)
          fail(409, "This employment record changed. Reload before editing.");
        const particulars = ["AMENDED", "REHIRED"].includes(input.action);
        if (!particulars && input.details)
          fail(400, "Use an amendment for changes to employment particulars.");
        if (particulars && !input.details)
          fail(400, "Provide the employment particulars.");
        const transitions = {
          APPOINTED: { STARTED: "ACTIVE", CANCELLED: "CANCELLED" },
          ACTIVE: {
            ON_LEAVE: "ON_LEAVE",
            SUSPENDED: "SUSPENDED",
            ENDED: "ENDED",
          },
          ON_LEAVE: {
            RETURNED_TO_WORK: "ACTIVE",
            SUSPENDED: "SUSPENDED",
            ENDED: "ENDED",
          },
          SUSPENDED: { REINSTATED: "ACTIVE", ENDED: "ENDED" },
          ENDED: {},
          CANCELLED: {},
        };
        const rehire = input.action === "REHIRED";
        if (rehire && !["ENDED", "CANCELLED"].includes(row.status))
          fail(409, "Only ended or cancelled employment can be rehired.");
        const status =
          input.action === "AMENDED"
            ? row.status
            : rehire
              ? input.details.startDate > today()
                ? "APPOINTED"
                : "ACTIVE"
              : transitions[row.status]?.[input.action];
        if (!status)
          fail(
            409,
            "This change does not apply to the current employment status.",
          );
        if (
          !["AMENDED", "CANCELLED", "REHIRED"].includes(input.action) &&
          input.effectiveDate < row.details.startDate
        )
          fail(
            400,
            "The effective date cannot precede the employment start date.",
          );
        if (!particulars && input.effectiveDate > today())
          fail(
            400,
            "Record status changes when they take effect. Future employment starts remain appointed.",
          );
        const last = (
          await c.query(
            "SELECT effective_date::text AS effective_date FROM company_employment_events WHERE employee_id=$1 AND action<>'AMENDED' ORDER BY version DESC LIMIT 1",
            [eid],
          )
        ).rows[0];
        const previousDay = last
          ? String(last.effective_date).slice(0, 10)
          : row.details.startDate;
        if (
          !["AMENDED", "CANCELLED"].includes(input.action) &&
          input.effectiveDate < previousDay
        )
          fail(
            400,
            "The effective date cannot precede the previous employment event.",
          );
        const details = input.details || row.details;
        if (
          rehire &&
          (input.effectiveDate !== details.startDate ||
            details.startDate < previousDay)
        )
          fail(
            400,
            "Use the new contract start date, on or after the earlier employment ended.",
          );
        if (
          input.action === "AMENDED" &&
          details.startDate !== row.details.startDate &&
          row.status !== "APPOINTED"
        )
          fail(
            400,
            "Preserve the recorded start date after employment has started.",
          );
        if (
          row.status === "APPOINTED" &&
          input.action === "AMENDED" &&
          details.startDate <= today()
        )
          fail(
            400,
            "Record commencement before amending an appointment to a past start date.",
          );
        const version = row.version + 1;
        await c.query(
          "UPDATE company_employees SET details=$1::jsonb,status=$2,version=$3,updated_at=NOW() WHERE id=$4",
          [JSON.stringify(details), status, version, eid],
        );
        return event(c, a, id, eid, version, input, {
          employeeNumber: row.employee_number,
          details,
          status,
        });
      });
    },
  );
  route(
    "post",
    "/companies/:companyId/notifications/:notificationId/acknowledge",
    async (req) => {
      const input = z
          .object({ note: text(5, 1000) })
          .strict()
          .parse(req.body),
        { a, id } = await scope(req);
      if (!a.stage)
        fail(403, "This account cannot acknowledge an oversight stage.");
      const nid = z.string().uuid().parse(req.params.notificationId);
      return withTransaction(async (c) => {
        const target = (
          await c.query(
            "SELECT * FROM company_employment_notifications WHERE id=$1 AND company_id=$2",
            [nid, id],
          )
        ).rows[0];
        if (!target) fail(404, "Notification not found in this company.");
        const ev = (
          await c.query("SELECT * FROM company_employment_events WHERE id=$1", [
            target.event_id,
          ])
        ).rows[0];
        const employee = (
          await c.query(
            "SELECT version FROM company_employees WHERE id=$1 FOR UPDATE",
            [ev.employee_id],
          )
        ).rows[0];
        const notification = (
          await c.query(
            "SELECT * FROM company_employment_notifications WHERE id=$1 AND company_id=$2 FOR UPDATE",
            [nid, id],
          )
        ).rows[0];
        if (notification.stage !== a.stage)
          fail(403, "Acknowledge only your own office stage.");
        if (notification.status === "ACKNOWLEDGED") {
          if (
            notification.acknowledged_by === a.id &&
            notification.acknowledgement === input.note
          )
            return { repeated: true };
          fail(409, "This stage has already been acknowledged.");
        }
        if (notification.status !== "PENDING")
          fail(
            409,
            "This stage is waiting for the preceding office or has been superseded.",
          );
        if (employee.version !== ev.version)
          fail(409, "A newer employment event must be reviewed.");
        if (ev.created_by === a.id)
          fail(403, "An independent office must acknowledge this event.");
        const previous = (
          await c.query(
            "SELECT acknowledged_by FROM company_employment_notifications WHERE event_id=$1 AND status='ACKNOWLEDGED'",
            [ev.id],
          )
        ).rows;
        if (previous.some((p) => p.acknowledged_by === a.id))
          fail(403, "Different people must acknowledge each office stage.");
        await c.query(
          "UPDATE company_employment_notifications SET status='ACKNOWLEDGED',acknowledged_by=$1,acknowledged_name=$2,acknowledgement=$3,acknowledged_at=NOW() WHERE id=$4",
          [a.id, a.name || a.id, input.note, nid],
        );
        const next = { CENTRAL: "TRUST", TRUST: "FOUNDER" }[a.stage];
        if (next)
          await c.query(
            "UPDATE company_employment_notifications SET status='PENDING' WHERE event_id=$1 AND stage=$2 AND status='WAITING'",
            [ev.id, next],
          );
        await audit(c, id, a.id, "EMPLOYMENT_ACKNOWLEDGED", {
          eventId: ev.id,
          employeeId: ev.employee_id,
          stage: a.stage,
          note: input.note,
        });
        return {};
      });
    },
  );
  return { ensureSchema: ensure };
}
