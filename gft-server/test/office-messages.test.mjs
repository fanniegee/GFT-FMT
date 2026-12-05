import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { installOfficeMessages } from "../src/office-messages.js";

test("Office suggestions and queries: hierarchy, permissions, persistence and safe escalation", async (t) => {
  const db = new PGlite(),
    run = async (c, s, p = []) =>
      p.length ? c.query(s, p) : (await c.exec(s)).at(-1) || { rows: [] },
    query = (s, p) => run(db, s, p),
    withTransaction = (fn) =>
      db.transaction((c) => fn({ query: (s, p) => run(c, s, p) })),
    sha = (v) => createHash("sha256").update(v).digest("hex");
  await db.exec(`CREATE TABLE gft_admin_accounts(admin_id TEXT PRIMARY KEY,name TEXT,role TEXT,deployment JSONB DEFAULT '{}',active BOOLEAN DEFAULT TRUE,status TEXT DEFAULT 'ACTIVE');
    CREATE TABLE companies(company_id UUID PRIMARY KEY,name TEXT,status TEXT DEFAULT 'ACTIVE');
    CREATE TABLE company_office_staff(id UUID PRIMARY KEY,company_id UUID,line TEXT,name TEXT,invited_by TEXT,password_hash TEXT DEFAULT 'isolated-hash',active BOOLEAN DEFAULT TRUE);
    CREATE TABLE clinic_staff_users(staff_id TEXT PRIMARY KEY,full_name TEXT,role TEXT,invited_by TEXT,invited_by_role TEXT,status TEXT DEFAULT 'ACTIVE');
    CREATE TABLE gft_department_staff(id TEXT PRIMARY KEY,department TEXT,name TEXT,role TEXT,invited_by TEXT,password_hash TEXT);
    CREATE TABLE gft_department_sessions(token_hash TEXT PRIMARY KEY,staff_id TEXT,expires_at TIMESTAMPTZ);`);
  for (const [id, role] of [
    ["F", "FOUNDER"],
    ["MAIN", "Super Admin"],
    ["CM", "Companies Admin"],
    ["ACC", "Accountant"],
    ["FIN", "Finance Admin"],
    ["LAW", "Lawyer"],
    ["EMP", "Employee"],
    ["OTHER", "Support"],
  ])
    await query(
      "INSERT INTO gft_admin_accounts(admin_id,name,role) VALUES($1,$2,$3)",
      [id, "Name " + id, role],
    );
  for (const [id, grant] of [
    ["CM", "companies:manage"],
    ["ACC", "bookkeeping:manage"],
    ["FIN", "finances:manage"],
  ])
    await query(
      "UPDATE gft_admin_accounts SET deployment=$1::jsonb WHERE admin_id=$2",
      [JSON.stringify({ permissions: [grant] }), id],
    );
  const companyA = randomUUID(),
    companyB = randomUUID(),
    manager = randomUUID(),
    sibling = randomUUID(),
    accountant = randomUUID(),
    finance = randomUUID(),
    orphan = randomUUID();
  await query(
    "INSERT INTO companies(company_id,name) VALUES($1,'Company A'),($2,'Company B')",
    [companyA, companyB],
  );
  for (const [id, cid, line, parent] of [
    [manager, companyA, "MANAGEMENT", "CM"],
    [sibling, companyB, "MANAGEMENT", "CM"],
    [accountant, companyA, "ACCOUNTING", "ACC"],
    [finance, companyA, "FINANCE", "FIN"],
    [orphan, companyA, "MANAGEMENT", "MISSING"],
  ])
    await query(
      "INSERT INTO company_office_staff(id,company_id,line,name,invited_by) VALUES($1,$2,$3,$4,$5)",
      [id, cid, line, "Company " + line, parent],
    );
  for (const department of ["tv", "spotlight", "library"])
    for (const [suffix, role, parent] of [
      ["root", "SUPER_ADMIN", "F"],
      ["child", "ADMIN", department + "-root"],
    ]) {
      const id = department + "-" + suffix;
      await query(
        "INSERT INTO gft_department_staff VALUES($1,$2,$3,$4,$5,'isolated-hash')",
        [id, department, department + " " + suffix, role, parent],
      );
      await query(
        "INSERT INTO gft_department_sessions VALUES($1,$2,NOW()+INTERVAL '1 hour')",
        [sha(id + "-session"), id],
      );
    }
  for (const [id, role, parent, parentRole] of [
    ["GGC", "GGC_SUPER_ADMIN", "F", "FOUNDER"],
    ["CA", "CLINIC_ADMIN", "GGC", "GGC_SUPER_ADMIN"],
    ["CS", "DEPARTMENT_STAFF", "CA", "CLINIC_ADMIN"],
    ["CF", "CLINIC_ADMIN", "F", "FOUNDER"],
  ])
    await query(
      "INSERT INTO clinic_staff_users(staff_id,full_name,role,invited_by,invited_by_role) VALUES($1,$2,$3,$4,$5)",
      [id, "Clinic " + id, role, parent, parentRole],
    );
  const app = express();
  app.use(express.json());
  installOfficeMessages(app, {
    query,
    withTransaction,
    getAdmin: async (req) =>
      (
        await query(
          "SELECT * FROM gft_admin_accounts WHERE admin_id=$1 AND active AND status='ACTIVE'",
          [req.get("x-trust") || ""],
        )
      ).rows[0] || null,
    getCompanyStaff: async (req) =>
      (
        await query(
          "SELECT * FROM company_office_staff WHERE id=$1 AND active",
          [req.get("x-company") || "00000000-0000-4000-8000-000000000000"],
        )
      ).rows[0] || null,
    getClinicStaff: async (req) =>
      (
        await query(
          "SELECT * FROM clinic_staff_users WHERE staff_id=$1 AND status='ACTIVE'",
          [req.get("x-clinic") || ""],
        )
      ).rows[0] || null,
    getCookie: (req, name) =>
      req
        .get("cookie")
        ?.split(";")
        .map((v) => v.trim())
        .find((v) => v.startsWith(name + "="))
        ?.slice(name.length + 1),
    sha256: sha,
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const origin = "http://127.0.0.1:" + server.address().port;
  const prefix = (ctx) =>
    ["tv", "spotlight", "library"].includes(ctx)
      ? "/api/staff-admin/" + ctx + "/office-messages"
      : "/api/office-messages/" + ctx;
  const headers = (a) => ({
    ...(a?.trust ? { "x-trust": a.trust } : {}),
    ...(a?.company ? { "x-company": a.company } : {}),
    ...(a?.clinic ? { "x-clinic": a.clinic } : {}),
    ...(a?.department
      ? { cookie: "gft_department_session=" + a.department + "-session" }
      : {}),
  });
  const req = (ctx, path, body, a) =>
    fetch(origin + prefix(ctx) + path, {
      headers: {
        ...headers(a),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    });
  const json = async (ctx, path, body, a) => {
    const r = await req(ctx, path, body, a),
      v = await r.json();
    assert.equal(r.status, 200, JSON.stringify(v));
    return v;
  };
  const payload = (subject = "Source-backed office query") => ({
    requestId: randomUUID(),
    category: "OFFICE_QUERY",
    subject,
    priority: "NORMAL",
    body: "Please review this office workflow and advise on the next steps.",
    reference: "Controlled office reference",
  });
  const create = async (ctx, a, input = payload()) =>
      json(ctx, "/tickets", input, a),
    view = (ctx, id, a) => json(ctx, "/tickets/" + id, null, a),
    list = (ctx, a) => json(ctx, "/tickets", null, a);
  const escalate = async (ctx, id, a) => {
    const v = await view(ctx, id, a);
    return json(
      ctx,
      "/tickets/" + id + "/escalate",
      {
        requestId: randomUUID(),
        version: v.ticket.version,
        reason: "Supervising office intervention needed",
      },
      a,
    );
  };
  let companyCase, tvCase, clinicCase;
  try {
    await t.test(
      "Existing office sessions are required and Trust Employee is excluded",
      async () => {
        assert.equal((await req("trust", "/me")).status, 401);
        assert.equal(
          (await req("trust", "/me", null, { trust: "EMP" })).status,
          403,
        );
        assert.equal(
          (await req("trust", "/tickets", payload(), { trust: "EMP" })).status,
          403,
        );
        assert.equal(
          (await req("company", "/me", null, { trust: "F" })).status,
          401,
        );
        assert.equal(
          (await json("trust", "/me", null, { trust: "F" })).unread,
          0,
        );
      },
    );
    await t.test(
      "All eligible Trust Admin roles submit directly to Main Admin and Founder",
      async () => {
        for (const id of ["CM", "ACC", "FIN", "LAW", "OTHER"]) {
          const created = await create(
            "trust",
            { trust: id },
            payload("Query from " + id),
          );
          const founder = await view("trust", created.id, { trust: "F" }),
            main = await view("trust", created.id, { trust: "MAIN" });
          assert.equal(founder.ticket.current_target, "CENTRAL");
          assert.equal(main.posts.length, 1);
        }
        const rows = await list("trust", { trust: "LAW" });
        assert.equal(rows.tickets.length, 1);
      },
    );
    await t.test(
      "Clinic, TV, Spotlight and Library Super Admins have the direct central route",
      async () => {
        for (const ctx of ["tv", "spotlight", "library"]) {
          const created = await create(ctx, { department: ctx + "-root" });
          assert.equal(
            (await view("trust", created.id, { trust: "MAIN" })).ticket
              .current_target,
            "CENTRAL",
          );
        }
        const created = await create("clinic", { clinic: "GGC" });
        assert.equal(
          (await view("trust", created.id, { trust: "F" })).ticket
            .current_target,
          "CENTRAL",
        );
      },
    );
    await t.test(
      "Trust Super Admin submits only to Founder and receives other Trust Admin cases",
      async () => {
        await query(
          "INSERT INTO gft_admin_accounts(admin_id,name,role) VALUES('MAIN2','Second main office','Super Admin')",
        );
        const created = await create(
          "trust",
          { trust: "MAIN" },
          payload("Super Admin query to Founder"),
        );
        assert.equal(
          (await view("trust", created.id, { trust: "F" })).ticket
            .current_target,
          "FOUNDER",
        );
        assert.equal(
          (
            await req("trust", "/tickets/" + created.id, null, {
              trust: "MAIN2",
            })
          ).status,
          403,
        );
        assert.ok(
          !(await list("trust", { trust: "MAIN2" })).tickets.some(
            (t) => t.id === created.id,
          ),
        );
        assert.equal(
          (
            await req(
              "trust",
              "/tickets/" + created.id + "/recover",
              {
                requestId: randomUUID(),
                version: 1,
                reason: "Cannot broaden a private Super Admin submission",
              },
              { trust: "F" },
            )
          ).status,
          409,
        );
        await query(
          "UPDATE office_message_tickets SET current_target='CENTRAL' WHERE id=$1",
          [created.id],
        );
        await query(
          "INSERT INTO office_message_participants VALUES($1,'CENTRAL') ON CONFLICT DO NOTHING",
          [created.id],
        );
        assert.equal(
          (
            await req("trust", "/tickets/" + created.id, null, {
              trust: "MAIN2",
            })
          ).status,
          403,
        );
        assert.equal(
          (await view("trust", created.id, { trust: "F" })).ticket
            .current_target,
          "FOUNDER",
        );
        const ordinary = await create(
          "trust",
          { trust: "LAW" },
          payload("Trust Admin query"),
        );
        assert.equal(
          (await view("trust", ordinary.id, { trust: "MAIN" })).ticket
            .current_target,
          "CENTRAL",
        );
        assert.equal(
          (await view("trust", ordinary.id, { trust: "F" })).ticket
            .current_target,
          "CENTRAL",
        );
        assert.equal(
          (await req("trust", "/tickets", payload(), { trust: "F" })).status,
          403,
        );
        await query(
          "UPDATE gft_admin_accounts SET deployment='{\"permissions\":[\"communications:manage\"]}' WHERE admin_id='OTHER'",
        );
        assert.equal(
          (
            await req("trust", "/tickets/" + ordinary.id, null, {
              trust: "OTHER",
            })
          ).status,
          403,
        );
      },
    );
    await t.test(
      "Company submissions go only to their actual supervising head before escalation",
      async () => {
        companyCase = (await create("company", { company: manager })).id;
        const provenance = await view("company", companyCase, {
          company: manager,
        });
        assert.equal(
          provenance.ticket.creator.office,
          "Company A · management",
        );
        assert.equal(provenance.ticket.creator.companyId, companyA);
        assert.equal(
          (await view("trust", companyCase, { trust: "CM" })).ticket
            .current_target,
          "trust:CM",
        );
        assert.equal(
          (
            await req("trust", "/tickets/" + companyCase, null, {
              trust: "MAIN",
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await req("company", "/tickets/" + companyCase, null, {
              company: sibling,
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await req("trust", "/tickets/" + companyCase, null, {
              trust: "ACC",
            })
          ).status,
          403,
        );
        assert.ok(
          !(await list("trust", { trust: "F" })).tickets.some(
            (t) => t.id === companyCase,
          ),
        );
        assert.ok(
          (
            await json("trust", "/tickets?oversight=1", null, { trust: "F" })
          ).tickets.some((t) => t.id === companyCase),
        );
        assert.equal(
          (await req("trust", "/tickets?oversight=1", null, { trust: "MAIN" }))
            .status,
          403,
        );
      },
    );
    await t.test(
      "Replies and escalations retain the same conversation for the author and participating offices",
      async () => {
        assert.equal(
          (
            await req(
              "company",
              "/tickets/" + companyCase + "/escalate",
              {
                requestId: randomUUID(),
                version: 1,
                reason: "Attempt to bypass supervisor",
              },
              { company: manager },
            )
          ).status,
          403,
        );
        await json(
          "trust",
          "/tickets/" + companyCase + "/replies",
          {
            requestId: randomUUID(),
            body: "Central Companies Management has reviewed this query.",
            reference: "Review note",
          },
          { trust: "CM" },
        );
        assert.equal(
          (await view("company", companyCase, { company: manager })).posts
            .length,
          2,
        );
        await escalate("trust", companyCase, { trust: "CM" });
        const main = await view("trust", companyCase, { trust: "MAIN" });
        assert.equal(main.ticket.id, companyCase);
        assert.equal(main.ticket.current_target, "CENTRAL");
        assert.equal(main.routes.length, 2);
        await json(
          "trust",
          "/tickets/" + companyCase + "/replies",
          {
            requestId: randomUUID(),
            body: "Response from Main Admin.",
            reference: "",
          },
          { trust: "MAIN" },
        );
        assert.equal(
          (await view("company", companyCase, { company: manager })).posts
            .length,
          3,
        );
        assert.equal(
          (await view("trust", companyCase, { trust: "CM" })).posts.length,
          3,
        );
      },
    );
    await t.test(
      "Department subordinate sessions stay within their department and route through their Super Admin",
      async () => {
        tvCase = (await create("tv", { department: "tv-child" })).id;
        assert.equal(
          (await view("tv", tvCase, { department: "tv-root" })).ticket
            .current_target,
          "department:tv:tv-root",
        );
        assert.equal(
          (
            await req("library", "/tickets/" + tvCase, null, {
              department: "library-root",
            })
          ).status,
          403,
        );
        assert.equal(
          (await req("library", "/me", null, { department: "tv-child" }))
            .status,
          401,
        );
        assert.equal(
          (await req("trust", "/tickets/" + tvCase, null, { trust: "MAIN" }))
            .status,
          403,
        );
        await escalate("tv", tvCase, { department: "tv-root" });
        assert.equal(
          (await view("trust", tvCase, { trust: "F" })).ticket.current_target,
          "CENTRAL",
        );
      },
    );
    await t.test(
      "Clinic staff route through Clinic Admin, Clinic Super Admin, then Main Admin and Founder",
      async () => {
        clinicCase = (await create("clinic", { clinic: "CS" })).id;
        assert.equal(
          (await view("clinic", clinicCase, { clinic: "CA" })).ticket
            .current_target,
          "clinic:CA",
        );
        assert.equal(
          (
            await req("clinic", "/tickets/" + clinicCase, null, {
              clinic: "GGC",
            })
          ).status,
          403,
        );
        await escalate("clinic", clinicCase, { clinic: "CA" });
        assert.equal(
          (await view("clinic", clinicCase, { clinic: "GGC" })).ticket
            .current_target,
          "clinic:GGC",
        );
        assert.equal(
          (
            await req("trust", "/tickets/" + clinicCase, null, {
              trust: "MAIN",
            })
          ).status,
          403,
        );
        await escalate("clinic", clinicCase, { clinic: "GGC" });
        const result = await view("trust", clinicCase, { trust: "MAIN" });
        assert.equal(result.routes.length, 3);
        assert.equal(result.ticket.current_target, "CENTRAL");
      },
    );
    await t.test(
      "Accounting and Finance company offices use their own line heads; missing supervisors create visible routing exceptions",
      async () => {
        for (const [id, head] of [
          [accountant, "ACC"],
          [finance, "FIN"],
        ]) {
          const created = await create("company", { company: id });
          assert.equal(
            (await view("trust", created.id, { trust: head })).ticket
              .current_target,
            "trust:" + head,
          );
        }
        const missing = await create("company", { company: orphan });
        const data = await view("trust", missing.id, { trust: "F" });
        assert.equal(data.ticket.current_target, "CENTRAL");
        assert.match(data.routes[0].reason, /unavailable/);
        const directlyInvited = await create("clinic", { clinic: "CF" });
        assert.equal(
          (await view("trust", directlyInvited.id, { trust: "F" })).ticket
            .current_target,
          "CENTRAL",
        );
      },
    );
    await t.test(
      "Duplicate submissions and replies are idempotent, and callers cannot choose arbitrary recipients",
      async () => {
        const p = payload("Idempotent case"),
          first = await create("trust", { trust: "LAW" }, p);
        assert.equal((await create("trust", { trust: "LAW" }, p)).id, first.id);
        assert.equal(
          (
            await req(
              "trust",
              "/tickets",
              { ...p, subject: "Changed payload" },
              { trust: "LAW" },
            )
          ).status,
          409,
        );
        assert.equal(
          (
            await req(
              "trust",
              "/tickets",
              { ...payload(), current_target: "trust:OTHER" },
              { trust: "LAW" },
            )
          ).status,
          400,
        );
        const reply = {
          requestId: randomUUID(),
          body: "A persistent reply.",
          reference: "",
        };
        await json("trust", "/tickets/" + first.id + "/replies", reply, {
          trust: "MAIN",
        });
        await json("trust", "/tickets/" + first.id + "/replies", reply, {
          trust: "MAIN",
        });
        assert.equal(
          (await view("trust", first.id, { trust: "F" })).posts.length,
          2,
        );
      },
    );
    await t.test(
      "Statuses preserve separation between author and receiving office; closed cases remain and can reopen",
      async () => {
        let data = await view("trust", companyCase, { trust: "MAIN" });
        assert.equal(
          (
            await req(
              "trust",
              "/tickets/" + companyCase + "/status",
              {
                requestId: randomUUID(),
                version: data.ticket.version,
                status: "ANSWERED",
                reason: "Past office cannot answer",
              },
              { trust: "CM" },
            )
          ).status,
          403,
        );
        await json(
          "trust",
          "/tickets/" + companyCase + "/status",
          {
            requestId: randomUUID(),
            version: data.ticket.version,
            status: "ANSWERED",
            reason: "Response delivered to company",
          },
          { trust: "MAIN" },
        );
        await json(
          "company",
          "/tickets/" + companyCase + "/replies",
          {
            requestId: randomUUID(),
            body: "Follow-up from the company office.",
            reference: "",
          },
          { company: manager },
        );
        data = await view("company", companyCase, { company: manager });
        assert.equal(data.ticket.status, "OPEN");
        const close = {
          requestId: randomUUID(),
          version: data.ticket.version,
          status: "CLOSED",
          reason: "Office query resolved",
        };
        await json("company", "/tickets/" + companyCase + "/status", close, {
          company: manager,
        });
        await json("company", "/tickets/" + companyCase + "/status", close, {
          company: manager,
        });
        assert.equal(
          (
            await req(
              "trust",
              "/tickets/" + companyCase + "/replies",
              {
                requestId: randomUUID(),
                body: "Closed case reply",
                reference: "",
              },
              { trust: "MAIN" },
            )
          ).status,
          409,
        );
        data = await view("trust", companyCase, { trust: "MAIN" });
        await json(
          "trust",
          "/tickets/" + companyCase + "/status",
          {
            requestId: randomUUID(),
            version: data.ticket.version,
            status: "OPEN",
            reason: "Further office action required",
          },
          { trust: "MAIN" },
        );
        assert.equal(
          (
            await req(
              "trust",
              "/tickets/" + companyCase + "/status",
              {
                requestId: randomUUID(),
                version: data.ticket.version,
                status: "CLOSED",
                reason: "Stale status attempt",
              },
              { trust: "MAIN" },
            )
          ).status,
          409,
        );
      },
    );
    await t.test(
      "Read tracking is per account and older cases are paginated without deletion",
      async () => {
        const created = await create(
          "trust",
          { trust: "LAW" },
          payload("Unread per officer"),
        );
        const before = await list("trust", { trust: "MAIN" });
        assert.equal(
          before.tickets.find((t) => t.id === created.id).unread,
          true,
        );
        await view("trust", created.id, { trust: "F" });
        assert.equal(
          (await list("trust", { trust: "MAIN" })).tickets.find(
            (t) => t.id === created.id,
          ).unread,
          true,
        );
        await view("trust", created.id, { trust: "MAIN" });
        assert.equal(
          (await list("trust", { trust: "MAIN" })).tickets.find(
            (t) => t.id === created.id,
          ).unread,
          false,
        );
        const page = await json("trust", "/tickets?limit=1", null, {
          trust: "MAIN",
        });
        assert.equal(page.nextOffset, 1);
        const next = await json("trust", "/tickets?limit=1&offset=1", null, {
          trust: "MAIN",
        });
        assert.notEqual(page.tickets[0].id, next.tickets[0].id);
      },
    );
    await t.test(
      "Audit failures roll back case creation, all participants and the first message",
      async () => {
        await db.exec(
          "CREATE FUNCTION fail_office_message_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Isolated audit failure'; END $$;CREATE TRIGGER fail_message BEFORE INSERT ON office_message_audit FOR EACH ROW EXECUTE FUNCTION fail_office_message_audit();",
        );
        const p = payload("Must roll back");
        try {
          assert.equal(
            (await req("trust", "/tickets", p, { trust: "LAW" })).status,
            503,
          );
        } finally {
          await db.exec("DROP TRIGGER fail_message ON office_message_audit;");
        }
        assert.equal(
          (
            await query(
              "SELECT * FROM office_message_tickets WHERE subject='Must roll back'",
            )
          ).rows.length,
          0,
        );
        assert.equal(
          (
            await query(
              "SELECT * FROM office_message_requests WHERE request_id=$1",
              [p.requestId],
            )
          ).rows.length,
          0,
        );
      },
    );
    await t.test(
      "Failed escalation cannot expose an office case to the central group",
      async () => {
        const created = await create(
          "company",
          { company: manager },
          payload("Escalation rollback"),
        );
        const data = await view("trust", created.id, { trust: "CM" });
        await db.exec(
          "CREATE TRIGGER fail_message BEFORE INSERT ON office_message_audit FOR EACH ROW EXECUTE FUNCTION fail_office_message_audit();",
        );
        try {
          assert.equal(
            (
              await req(
                "trust",
                "/tickets/" + created.id + "/escalate",
                {
                  requestId: randomUUID(),
                  version: data.ticket.version,
                  reason: "Forward to central office",
                },
                { trust: "CM" },
              )
            ).status,
            503,
          );
        } finally {
          await db.exec("DROP TRIGGER fail_message ON office_message_audit;");
        }
        assert.equal(
          (
            await req("trust", "/tickets/" + created.id, null, {
              trust: "MAIN",
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await query(
              "SELECT current_target FROM office_message_tickets WHERE id=$1",
              [created.id],
            )
          ).rows[0].current_target,
          "trust:CM",
        );
      },
    );
    await t.test(
      "Founder can recover a stranded office case; other accounts cannot bypass the reporting line",
      async () => {
        const created = await create(
          "company",
          { company: manager },
          payload("Supervisor no longer available"),
        );
        const data = await view("trust", created.id, { trust: "F" });
        const body = {
          requestId: randomUUID(),
          version: data.ticket.version,
          reason: "Supervising account suspended; central follow-up required",
        };
        assert.equal(
          (
            await req("trust", "/tickets/" + created.id + "/recover", body, {
              trust: "MAIN",
            })
          ).status,
          403,
        );
        await query(
          "UPDATE gft_admin_accounts SET active=FALSE WHERE admin_id='CM'",
        );
        try {
          assert.equal(
            (
              await req("trust", "/tickets/" + created.id, null, {
                trust: "CM",
              })
            ).status,
            401,
          );
          await json("trust", "/tickets/" + created.id + "/recover", body, {
            trust: "F",
          });
          assert.equal(
            (await view("trust", created.id, { trust: "MAIN" })).ticket
              .current_target,
            "CENTRAL",
          );
        } finally {
          await query(
            "UPDATE gft_admin_accounts SET active=TRUE WHERE admin_id='CM'",
          );
        }
      },
    );
    await t.test(
      "Central heads initiate only accepted direct-company conversations in their own line",
      async () => {
        for (const [head, staff, line] of [
          ["CM", manager, "MANAGEMENT"],
          ["ACC", accountant, "ACCOUNTING"],
          ["FIN", finance, "FINANCE"],
        ]) {
          const recipients = await json("trust", "/company-recipients", null, {
            trust: head,
          });
          assert(recipients.recipients.some((r) => r.id === staff));
          assert(recipients.recipients.every((r) => r.line === line));
          const input = {
            ...payload("Company follow-up for " + line),
            recipientId: staff,
          };
          const created = await create("trust", { trust: head }, input);
          assert.equal(
            (await create("trust", { trust: head }, input)).id,
            created.id,
          );
          const received = await view("company", created.id, {
            company: staff,
          });
          assert.equal(received.ticket.current_target, "company:" + staff);
          assert.equal(received.ticket.creator.relatedCompanyId, companyA);
          await json(
            "company",
            "/tickets/" + created.id + "/replies",
            {
              requestId: randomUUID(),
              body: "The requested company office work is ready for your review.",
              reference: "Controlled record reference",
            },
            { company: staff },
          );
          assert.equal(
            (await view("trust", created.id, { trust: head })).posts.length,
            2,
          );
          assert.equal(
            (
              await req("company", "/tickets/" + created.id, null, {
                company: sibling,
              })
            ).status,
            403,
          );
          const filtered = await json(
            "trust",
            "/tickets?company=" + companyA + "&line=" + line,
            null,
            { trust: head },
          );
          assert(filtered.tickets.some((t) => t.id === created.id));
          assert(
            filtered.tickets.every(
              (t) =>
                (t.creator.companyId || t.creator.relatedCompanyId) ===
                companyA,
            ),
          );
          assert(
            !(
              await json("trust", "/tickets?company=" + companyB, null, {
                trust: head,
              })
            ).tickets.some((t) => t.id === created.id),
          );
          await escalate("company", created.id, { company: staff });
          assert.equal(
            (await view("trust", created.id, { trust: head })).ticket
              .current_target,
            "trust:" + head,
          );
          await escalate("trust", created.id, { trust: head });
          assert.equal(
            (await view("trust", created.id, { trust: "F" })).ticket
              .current_target,
            "CENTRAL",
          );
        }
        assert.equal(
          (
            await req(
              "trust",
              "/tickets",
              { ...payload(), recipientId: accountant },
              { trust: "CM" },
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await req(
              "trust",
              "/tickets",
              { ...payload(), recipientId: orphan },
              { trust: "CM" },
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await req(
              "company",
              "/tickets",
              { ...payload(), recipientId: manager },
              { company: accountant },
            )
          ).status,
          403,
        );
        assert.equal(
          (await req("trust", "/company-recipients", null, { trust: "MAIN" }))
            .status,
          403,
        );
        await query(
          "UPDATE company_office_staff SET password_hash=NULL WHERE id=$1",
          [sibling],
        );
        assert(
          !(
            await json("trust", "/company-recipients", null, { trust: "CM" })
          ).recipients.some((r) => r.id === sibling),
        );
        assert.equal(
          (
            await req(
              "trust",
              "/tickets",
              { ...payload(), recipientId: sibling },
              { trust: "CM" },
            )
          ).status,
          403,
        );
        await query(
          "UPDATE company_office_staff SET password_hash='isolated-hash' WHERE id=$1",
          [sibling],
        );
        await query(
          "UPDATE gft_admin_accounts SET deployment='{}'::jsonb WHERE admin_id='FIN'",
        );
        assert.equal(
          (await req("trust", "/company-recipients", null, { trust: "FIN" }))
            .status,
          403,
        );
        await query(
          "UPDATE gft_admin_accounts SET deployment=$1::jsonb WHERE admin_id='FIN'",
          [JSON.stringify({ permissions: ["finances:manage"] })],
        );
      },
    );
    await t.test(
      "Revoked or expired sessions, cross-origin writes and unsupported content are rejected",
      async () => {
        await query(
          "UPDATE gft_department_sessions SET expires_at=NOW()-INTERVAL '1 hour' WHERE staff_id='library-child'",
        );
        assert.equal(
          (await req("library", "/me", null, { department: "library-child" }))
            .status,
          401,
        );
        await query(
          "UPDATE company_office_staff SET active=FALSE WHERE id=$1",
          [sibling],
        );
        assert.equal(
          (await req("company", "/me", null, { company: sibling })).status,
          401,
        );
        const response = await fetch(origin + prefix("trust") + "/tickets", {
          method: "POST",
          headers: {
            "x-trust": "LAW",
            "Content-Type": "application/json",
            origin: "https://untrusted.invalid",
          },
          body: JSON.stringify(payload()),
        });
        assert.equal(response.status, 403);
        assert.equal(
          (
            await fetch(origin + prefix("trust") + "/tickets", {
              method: "POST",
              headers: { "x-trust": "LAW", "Content-Type": "text/plain" },
              body: "text",
            })
          ).status,
          415,
        );
      },
    );
  } finally {
    await new Promise((r) => server.close(r));
    await db.close();
  }
});
