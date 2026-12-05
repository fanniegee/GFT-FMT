import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { installGpgEmailSetup } from "../src/gpg-email-setup.js";

test("GPG email setup restricts the two Trust offices and persists non-secret settings transactionally", async () => {
  const db = new PGlite();
  await db.exec(
    "CREATE TABLE configuration(config_key TEXT PRIMARY KEY,config_value JSONB,version INTEGER DEFAULT 1,updated_at TIMESTAMPTZ DEFAULT NOW());CREATE TABLE gft_admin_audit_events(event_id TEXT,admin_id TEXT,admin_email TEXT,action TEXT,details JSONB);",
  );
  const query = (sql, params) => db.query(sql, params);
  const admins = {
    super: {
      admin_id: "S",
      role: "Super Admin",
      email: "super@example.test",
      deployment: { permissions: ["companies:manage"] },
    },
    manager: {
      admin_id: "M",
      role: "Companies Admin",
      email: "manager@example.test",
      deployment: { permissions: ["companies:manage"] },
    },
    founder: {
      role: "FOUNDER",
      deployment: { permissions: ["companies:manage"] },
    },
    accountant: {
      role: "Accountant",
      deployment: { permissions: ["companies:manage"] },
    },
    company: {
      role: "Companies Admin",
      companyOffice: { companyId: "A" },
      deployment: { permissions: ["companies:manage"] },
    },
    noGrant: { role: "Super Admin", deployment: { permissions: [] } },
  };
  const app = express();
  app.use(express.json());
  installGpgEmailSetup(app, {
    query,
    withTransaction: (fn) =>
      db.transaction((c) => fn({ query: (s, p) => c.query(s, p) })),
    getAdmin: async (req) => admins[req.get("x-user")] || null,
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const base =
    "http://127.0.0.1:" + server.address().port + "/api/admin/gpg-email-setup";
  const req = (user, body, origin) =>
    fetch(base, {
      headers: {
        ...(user ? { "x-user": user } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(origin ? { origin } : {}),
      },
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    });
  try {
    assert.equal((await req()).status, 401);
    for (const user of ["founder", "accountant", "company", "noGrant"])
      assert.equal((await req(user)).status, 403);
    const initial = await (await req("super")).json();
    assert.equal(initial.version, 0);
    assert.deepEqual(Object.values(initial.data.mailboxes), ["PLANNED"]);
    const data = {
      ...initial.data,
      imapHost: "imap.example.test",
      imapPort: 993,
      smtpHost: "smtp.example.test",
      smtpPort: 465,
      smtpSecurity: "SSL_TLS",
      credentialLocation: "Approved vault / GPG",
    };
    assert.equal(
      (await req("manager", { version: 0, data }, "https://evil.example.test"))
        .status,
      403,
    );
    assert.equal(
      (
        await req("super", {
          version: 0,
          data: { ...data, password: "must-not-save" },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await req("super", {
          version: 0,
          data: { ...data, webmail: "javascript:alert(1)" },
        })
      ).status,
      400,
    );
    assert.equal((await req("manager", { version: 0, data })).status, 200);
    const saved = await (await req("super")).json();
    assert.equal(saved.version, 1);
    assert.deepEqual(saved.data, data);
    assert.equal((await req("super", { version: 0, data })).status, 409);
    assert.equal(
      (await query("SELECT * FROM gft_admin_audit_events")).rows.length,
      1,
    );
    await db.exec(
      "CREATE FUNCTION fail_mail_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture failure'; END $$;CREATE TRIGGER fail_mail_audit BEFORE INSERT ON gft_admin_audit_events FOR EACH ROW EXECUTE FUNCTION fail_mail_audit();",
    );
    assert.equal(
      (
        await req("super", {
          version: 1,
          data: { ...data, provider: "Changed" },
        })
      ).status,
      503,
    );
    assert.equal(
      (await (await req("manager")).json()).data.provider,
      data.provider,
    );
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await db.close();
  }
});
