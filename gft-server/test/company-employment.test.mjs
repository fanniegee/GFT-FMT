import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import {
  installCompanyEmployment,
  employmentAuthority,
} from "../src/company-employment.js";

test("Employment authority distinguishes central Companies Management, Trust review and Founder", () => {
  assert.equal(
    employmentAuthority({
      role: "Companies Admin",
      admin_id: "C",
      deployment: { permissions: ["companies:manage"] },
    }).stage,
    "CENTRAL",
  );
  assert.equal(
    employmentAuthority({
      role: "Super Admin",
      admin_id: "T",
      deployment: { permissions: ["employment:review"] },
    }).stage,
    "TRUST",
  );
  assert.equal(
    employmentAuthority({ role: "FOUNDER", admin_id: "F" }).stage,
    "FOUNDER",
  );
  assert.equal(
    employmentAuthority({
      role: "Finance Admin",
      deployment: { permissions: ["finances:manage"] },
    }),
    null,
  );
});
test("Employment: permanent records, scoped access, reporting hierarchy and lifecycle history", async (t) => {
  const db = new PGlite(),
    run = async (c, s, p = []) =>
      p.length ? c.query(s, p) : (await c.exec(s)).at(-1) || { rows: [] },
    query = (s, p) => run(db, s, p),
    withTransaction = (fn) =>
      db.transaction((c) => fn({ query: (s, p) => run(c, s, p) }));
  await db.exec(
    "CREATE TABLE companies(company_id UUID PRIMARY KEY,name TEXT,status TEXT DEFAULT 'ACTIVE');",
  );
  const A = randomUUID(),
    B = randomUUID();
  await query(
    "INSERT INTO companies(company_id,name) VALUES($1,'Company A'),($2,'Company B')",
    [A, B],
  );
  const admins = {
    C: {
      admin_id: "CENTRAL",
      name: "Central manager",
      role: "Companies Admin",
      deployment: { permissions: ["companies:manage"] },
    },
    T: {
      admin_id: "TRUST",
      name: "Trust Admin",
      role: "Super Admin",
      deployment: { permissions: ["employment:view", "employment:review"] },
    },
    F: { admin_id: "FOUNDER", name: "Founder", role: "FOUNDER" },
    V: {
      admin_id: "VIEWER",
      role: "Lawyer",
      deployment: { permissions: ["employment:view"] },
    },
    N: {
      admin_id: "FINANCE",
      role: "Finance Admin",
      deployment: { permissions: ["finances:manage"] },
    },
  };
  const staff = {
    M: {
      id: randomUUID(),
      name: "Company A manager",
      company_id: A,
      line: "MANAGEMENT",
    },
    B: {
      id: randomUUID(),
      name: "Company B manager",
      company_id: B,
      line: "MANAGEMENT",
    },
    A: { id: randomUUID(), company_id: A, line: "ACCOUNTING" },
  };
  const app = express();
  app.use(express.json());
  installCompanyEmployment(app, {
    query,
    withTransaction,
    getAdmin: async (req) => admins[req.get("x-admin")] || null,
    getStaff: async (req) => staff[req.get("x-staff")] || null,
    ensureOffices: async () => {},
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const root = "http://127.0.0.1:" + server.address().port;
  const req = (path, body, admin, local) =>
    fetch(root + "/api/company-employment" + path, {
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(admin ? { "x-admin": admin } : {}),
        ...(local ? { "x-staff": local } : {}),
      },
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    });
  const json = async (path, body, admin, local) => {
    const r = await req(path, body, admin, local),
      v = await r.json();
    assert.equal(r.status, 200, JSON.stringify(v));
    return v;
  };
  const company = (id, p) => "/companies/" + id + p;
  const date = new Date(Date.now() + 7200000).toISOString().slice(0, 10);
  const details = {
    fullName: "Recorded Employee",
    jobTitle: "Chef",
    department: "Kitchen",
    employmentType: "PERMANENT",
    startDate: "2020-01-01",
    supervisor: "Company manager",
    contractReference: "Contract-001",
    email: "employee@isolated.test",
  };
  const payload = {
    requestId: randomUUID(),
    employeeNumber: "EMP-001",
    details,
    reason: "Signed appointment recorded",
    evidence: "Controlled contract reference 001",
  };
  let employee, eventId;
  const register = (admin = "F", local) =>
    json(company(A, "/register"), null, admin, local);
  const ack = (
    notification,
    admin,
    note = "Reviewed source employment record",
  ) =>
    json(
      company(A, "/notifications/" + notification.id + "/acknowledge"),
      { note },
      admin,
    );
  const change = (action, version, extra = {}) => ({
    requestId: randomUUID(),
    version,
    action,
    effectiveDate: date,
    reason: "Supported employment change",
    evidence: "Controlled source document",
    ...extra,
  });
  try {
    await t.test(
      "Empty data is accurate and only company Management can record employment",
      async () => {
        assert.equal((await register()).employees.length, 0);
        assert.equal(
          (await req(company(A, "/employees"), payload, "F")).status,
          403,
        );
        assert.equal(
          (await req(company(A, "/employees"), payload, "C")).status,
          403,
        );
        assert.equal((await req("/me", null, "N")).status, 403);
        assert.equal((await req("/me", null, null, "A")).status, 401);
        assert.equal((await req("/me")).status, 401);
      },
    );
    await t.test(
      "Appointment and all three persistent reporting notifications commit together",
      async () => {
        const first = await json(company(A, "/employees"), payload, null, "M");
        employee = first.id;
        eventId = first.eventId;
        const data = await register();
        assert.equal(data.employees.length, 1);
        assert.equal(data.employees[0].status, "ACTIVE");
        assert.equal(data.events.length, 1);
        assert.equal(data.notifications.length, 3);
        assert.equal(
          data.notifications.find((n) => n.stage === "CENTRAL").status,
          "PENDING",
        );
        assert.equal(
          data.notifications.find((n) => n.stage === "TRUST").status,
          "WAITING",
        );
        assert.equal(
          data.notifications.find((n) => n.stage === "FOUNDER").status,
          "WAITING",
        );
        assert.equal((await json("/me", null, "C")).pending, 1);
        assert.equal((await json("/me", null, "F")).pending, 0);
      },
    );
    await t.test(
      "Repeat submissions do not create duplicate hires or notifications",
      async () => {
        assert.equal(
          (await json(company(A, "/employees"), payload, null, "M")).id,
          employee,
        );
        assert.equal(
          (
            await req(
              company(A, "/employees"),
              { ...payload, reason: "Different details" },
              null,
              "M",
            )
          ).status,
          409,
        );
        assert.equal(
          (
            await req(
              company(A, "/employees"),
              { ...payload, requestId: randomUUID() },
              null,
              "M",
            )
          ).status,
          409,
        );
        assert.equal((await register()).notifications.length, 3);
      },
    );
    await t.test(
      "Company boundaries and explicit oversight permissions protect employee data",
      async () => {
        assert.equal(
          (await req(company(B, "/register"), null, null, "M")).status,
          403,
        );
        assert.equal(
          (
            await req(
              company(B, "/employees"),
              { ...payload, requestId: randomUUID() },
              null,
              "M",
            )
          ).status,
          403,
        );
        assert.equal(
          (await json(company(B, "/register"), null, null, "B")).employees
            .length,
          0,
        );
        assert.equal(
          (
            await req(
              company(B, "/employees/" + employee + "/history"),
              null,
              null,
              "B",
            )
          ).status,
          404,
        );
        assert.equal((await json("/inbox", null, null, "B")).items.length, 0);
        assert.equal(
          (await json("/inbox", null, "C")).items[0].employee_name,
          details.fullName,
        );
      },
    );
    await t.test(
      "Neither Founder nor Trust Admin can skip central acknowledgement",
      async () => {
        const data = await register();
        const f = data.notifications.find((n) => n.stage === "FOUNDER"),
          tr = data.notifications.find((n) => n.stage === "TRUST");
        assert.equal(
          (
            await req(
              company(A, "/notifications/" + f.id + "/acknowledge"),
              { note: "Attempted early receipt" },
              "F",
            )
          ).status,
          409,
        );
        assert.equal(
          (
            await req(
              company(A, "/notifications/" + tr.id + "/acknowledge"),
              { note: "Attempted early receipt" },
              "T",
            )
          ).status,
          409,
        );
        assert.equal(
          (
            await req(
              company(A, "/notifications/" + tr.id + "/acknowledge"),
              { note: "Wrong review office" },
              "C",
            )
          ).status,
          403,
        );
      },
    );
    await t.test(
      "Independent offices acknowledge in order and record identities and notes",
      async () => {
        let data = await register();
        const central = data.notifications.find((n) => n.stage === "CENTRAL");
        assert.equal(
          (
            await req(
              company(A, "/notifications/" + central.id + "/acknowledge"),
              { note: "Self acknowledge" },
              null,
              "M",
            )
          ).status,
          403,
        );
        await ack(central, "C");
        await ack(central, "C");
        assert.equal((await json("/me", null, "T")).pending, 1);
        data = await register();
        const trust = data.notifications.find((n) => n.stage === "TRUST");
        admins.SAME = { ...admins.T, admin_id: "CENTRAL" };
        assert.equal(
          (
            await req(
              company(A, "/notifications/" + trust.id + "/acknowledge"),
              { note: "Same person at next office" },
              "SAME",
            )
          ).status,
          403,
        );
        await ack(trust, "T");
        assert.equal((await json("/me", null, "F")).pending, 1);
        data = await register();
        await ack(
          data.notifications.find((n) => n.stage === "FOUNDER"),
          "F",
        );
        assert.ok(
          (await register()).notifications.every(
            (n) => n.status === "ACKNOWLEDGED",
          ),
        );
        assert.equal((await json("/inbox", null, "F")).items.length, 0);
      },
    );
    await t.test(
      "Amendments preserve original snapshots and restart reporting without deleting past acknowledgements",
      async () => {
        const result = await json(
          company(A, "/employees/" + employee + "/events"),
          change("AMENDED", 1, {
            details: { ...details, jobTitle: "Head chef" },
          }),
          null,
          "M",
        );
        assert.equal(result.version, 2);
        const data = await register();
        assert.equal(data.employees[0].details.jobTitle, "Head chef");
        assert.equal(
          data.events.find((e) => e.version === 1).snapshot.details.jobTitle,
          "Chef",
        );
        assert.equal(
          data.notifications.filter(
            (n) => n.event_id === eventId && n.status === "ACKNOWLEDGED",
          ).length,
          3,
        );
        assert.equal(
          data.notifications.filter(
            (n) => n.event_id === result.eventId && n.status === "PENDING",
          ).length,
          1,
        );
        assert.equal(
          (
            await req(
              company(A, "/employees/" + employee + "/events"),
              change("SUSPENDED", 1),
              null,
              "M",
            )
          ).status,
          409,
        );
      },
    );
    await t.test(
      "Employment lifecycle transitions are versioned; incomplete older channels are superseded",
      async () => {
        assert.equal(
          (
            await req(
              company(A, "/employees/" + employee + "/events"),
              change("REINSTATED", 2),
              null,
              "M",
            )
          ).status,
          409,
        );
        await json(
          company(A, "/employees/" + employee + "/events"),
          change("ON_LEAVE", 2),
          null,
          "M",
        );
        let data = await register();
        assert.equal(data.employees[0].status, "ON_LEAVE");
        assert.equal(
          data.notifications.filter((n) => n.status === "SUPERSEDED").length,
          3,
        );
        await json(
          company(A, "/employees/" + employee + "/events"),
          change("RETURNED_TO_WORK", 3),
          null,
          "M",
        );
        await json(
          company(A, "/employees/" + employee + "/events"),
          change("SUSPENDED", 4),
          null,
          "M",
        );
        await json(
          company(A, "/employees/" + employee + "/events"),
          change("REINSTATED", 5),
          null,
          "M",
        );
        await json(
          company(A, "/employees/" + employee + "/events"),
          change("ENDED", 6),
          null,
          "M",
        );
        data = await register();
        assert.equal(data.employees[0].status, "ENDED");
        assert.equal(data.events.length, 7);
      },
    );
    await t.test(
      "Rehire retains the employee identity and complete previous employment history",
      async () => {
        await json(
          company(A, "/employees/" + employee + "/events"),
          change("REHIRED", 7, {
            details: {
              ...details,
              startDate: date,
              contractReference: "Rehire-contract-002",
            },
          }),
          null,
          "M",
        );
        const history = await json(
          company(A, "/employees/" + employee + "/history"),
          null,
          "F",
        );
        assert.equal(history.events.length, 8);
        assert.equal(
          history.events[0].snapshot.details.contractReference,
          "Rehire-contract-002",
        );
        assert.equal(
          history.events.at(-1).snapshot.details.contractReference,
          "Contract-001",
        );
        assert.equal(history.notifications.length, 24);
      },
    );
    await t.test(
      "Future appointments can be amended or cancelled without claiming work has started",
      async () => {
        const p = {
          ...payload,
          requestId: randomUUID(),
          employeeNumber: "EMP-FUTURE",
          details: { ...details, startDate: "2099-01-01" },
        };
        const record = await json(company(A, "/employees"), p, null, "M");
        let data = await register();
        assert.equal(
          data.employees.find((e) => e.id === record.id).status,
          "APPOINTED",
        );
        await json(
          company(A, "/employees/" + record.id + "/events"),
          change("AMENDED", 1, {
            details: { ...p.details, jobTitle: "Future chef" },
          }),
          null,
          "M",
        );
        assert.equal(
          (
            await req(
              company(A, "/employees/" + record.id + "/events"),
              change("STARTED", 2),
              null,
              "M",
            )
          ).status,
          400,
        );
        await json(
          company(A, "/employees/" + record.id + "/events"),
          change("CANCELLED", 2),
          null,
          "M",
        );
        data = await register();
        assert.equal(
          data.employees.find((e) => e.id === record.id).status,
          "CANCELLED",
        );
      },
    );
    await t.test(
      "Invalid dates, contract details and cross-company event amendments are rejected",
      async () => {
        assert.equal(
          (
            await req(
              company(A, "/employees"),
              {
                ...payload,
                requestId: randomUUID(),
                employeeNumber: "BAD-DATE",
                details: { ...details, startDate: "2026-02-31" },
              },
              null,
              "M",
            )
          ).status,
          400,
        );
        assert.equal(
          (
            await req(
              company(A, "/employees"),
              {
                ...payload,
                requestId: randomUUID(),
                employeeNumber: "BAD-CONTRACT",
                details: { ...details, employmentType: "FIXED_TERM" },
              },
              null,
              "M",
            )
          ).status,
          400,
        );
        assert.equal(
          (
            await req(
              company(B, "/employees/" + employee + "/events"),
              change("ENDED", 8),
              null,
              "B",
            )
          ).status,
          404,
        );
      },
    );
    await t.test(
      "Audit failures roll back the appointment and every reporting notification",
      async () => {
        await db.exec(
          "CREATE FUNCTION fail_employment_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Isolated audit failure'; END $$;CREATE TRIGGER fail_employment BEFORE INSERT ON company_employment_audit FOR EACH ROW EXECUTE FUNCTION fail_employment_audit();",
        );
        const p = {
          ...payload,
          requestId: randomUUID(),
          employeeNumber: "ROLLBACK",
        };
        try {
          assert.equal(
            (await req(company(A, "/employees"), p, null, "M")).status,
            503,
          );
        } finally {
          await db.exec(
            "DROP TRIGGER fail_employment ON company_employment_audit;",
          );
        }
        assert.equal(
          (
            await query(
              "SELECT * FROM company_employees WHERE employee_number='ROLLBACK'",
            )
          ).rows.length,
          0,
        );
        const result = await json(company(A, "/employees"), p, null, "M");
        assert.ok(result.id);
      },
    );
    await t.test(
      "Acknowledgement audit failure rolls back the stage and next-office activation",
      async () => {
        const data = await register();
        const item = data.notifications.find(
          (n) => n.stage === "CENTRAL" && n.status === "PENDING",
        );
        await db.exec(
          "CREATE TRIGGER fail_employment BEFORE INSERT ON company_employment_audit FOR EACH ROW EXECUTE FUNCTION fail_employment_audit();",
        );
        try {
          assert.equal(
            (
              await req(
                company(A, "/notifications/" + item.id + "/acknowledge"),
                { note: "Reviewed with source reference" },
                "C",
              )
            ).status,
            503,
          );
        } finally {
          await db.exec(
            "DROP TRIGGER fail_employment ON company_employment_audit;",
          );
        }
        const rows = (
          await query(
            "SELECT * FROM company_employment_notifications WHERE event_id=$1",
            [item.event_id],
          )
        ).rows;
        assert.equal(rows.find((n) => n.stage === "CENTRAL").status, "PENDING");
        assert.equal(rows.find((n) => n.stage === "TRUST").status, "WAITING");
      },
    );
    await t.test(
      "Cross-company inbox and read-only review access expose no write authority",
      async () => {
        await json(
          company(B, "/employees"),
          { ...payload, requestId: randomUUID() },
          null,
          "B",
        );
        const global = await json("/inbox", null, "C");
        assert.ok(global.items.some((n) => n.company_id === B));
        const local = await json("/inbox", null, null, "M");
        assert.ok(local.items.every((n) => n.company_id === A));
        const view = await register("V");
        assert.ok(view.employees.length);
        const notification = view.notifications.find(
          (n) => n.status === "PENDING",
        );
        assert.equal(
          (
            await req(
              company(A, "/notifications/" + notification.id + "/acknowledge"),
              { note: "Read-only account" },
              "V",
            )
          ).status,
          403,
        );
      },
    );
    await t.test(
      "Cross-origin writes and revoked company-manager access are rejected",
      async () => {
        const r = await fetch(
          root + "/api/company-employment" + company(A, "/employees"),
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              origin: "https://untrusted.invalid",
              "x-staff": "M",
            },
            body: JSON.stringify(payload),
          },
        );
        assert.equal(r.status, 403);
        const old = staff.M;
        delete staff.M;
        assert.equal(
          (await req(company(A, "/register"), null, null, "M")).status,
          401,
        );
        staff.M = old;
      },
    );
  } finally {
    await new Promise((r) => server.close(r));
    await db.close();
  }
});
