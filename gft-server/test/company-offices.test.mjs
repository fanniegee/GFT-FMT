import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { installCompanyOffices, centralLines } from "../src/company-offices.js";
import { installCompanyContributions } from "../src/company-contributions.js";

test("Central office authority requires the matching role and explicit deployed permission", () => {
  assert.deepEqual(
    centralLines({
      role: "Companies Admin",
      deployment: { permissions: ["companies:manage"] },
    }),
    ["MANAGEMENT"],
  );
  assert.deepEqual(
    centralLines({
      role: "Accountant",
      deployment: { permissions: ["companies:manage"] },
    }),
    [],
  );
  assert.deepEqual(
    centralLines({
      role: "Finance Admin",
      deployment: { permissions: ["finances:manage"] },
    }),
    ["FINANCE"],
  );
  assert.deepEqual(centralLines({ role: "FOUNDER" }), [
    "MANAGEMENT",
    "ACCOUNTING",
    "FINANCE",
  ]);
});

test("Company offices: scoped invitations, operations, accounts, finance, tasks and independent authorisation", async (t) => {
  const db = new PGlite();
  const run = async (c, s, p = []) =>
    p.length ? c.query(s, p) : (await c.exec(s)).at(-1) || { rows: [] };
  const query = (s, p) => run(db, s, p),
    withTransaction = (fn) =>
      db.transaction((c) => fn({ query: (s, p) => run(c, s, p) }));
  const A = randomUUID(),
    B = randomUUID(),
    wallet = randomUUID(),
    otherWallet = randomUUID();
  await db.exec(`CREATE TABLE companies(company_id UUID PRIMARY KEY,system_id TEXT UNIQUE,name TEXT NOT NULL,details JSONB DEFAULT '{}',status TEXT DEFAULT 'ACTIVE');
    CREATE TABLE configuration(config_key TEXT PRIMARY KEY,config_value JSONB,version INTEGER DEFAULT 1,updated_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE gft_admin_accounts(admin_id TEXT PRIMARY KEY,active BOOLEAN,status TEXT,role TEXT);
    CREATE TABLE gft_admin_audit_events(event_id TEXT PRIMARY KEY,admin_id TEXT,admin_email TEXT,action TEXT,details JSONB);
    CREATE TABLE workflows(workflow_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),workflow_type TEXT,subject JSONB,status TEXT DEFAULT 'OPEN',created_at TIMESTAMPTZ DEFAULT NOW(),updated_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE wallets(wallet_id UUID PRIMARY KEY,owner_system_id TEXT,currency TEXT,status TEXT DEFAULT 'ACTIVE');
    CREATE TABLE beneficiaries(system_id TEXT);CREATE TABLE ledger_entries(entry_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),wallet_id UUID,entry_type TEXT,amount NUMERIC,currency TEXT,reference TEXT,created_at TIMESTAMPTZ DEFAULT NOW());`);
  await query(
    "INSERT INTO companies VALUES($1,$2,$3,$4::jsonb,'ACTIVE'),($5,$6,$7,$8::jsonb,'ACTIVE')",
    [
      A,
      "GFT-CO-A",
      "Company A",
      JSON.stringify({
        publicCompanyId: "2",
        trustContributionPercent: "10.00",
      }),
      B,
      "GFT-CO-B",
      "Company B",
      JSON.stringify({ publicCompanyId: "3" }),
    ],
  );
  await query(
    "INSERT INTO wallets(wallet_id,owner_system_id,currency) VALUES($1,'GFT-CO-A','USD'),($2,'GFT-CO-B','USD')",
    [wallet, otherWallet],
  );
  await query(
    "INSERT INTO ledger_entries(wallet_id,entry_type,amount,currency,reference) VALUES($1,'CREDIT',100,'USD','source-a'),($2,'CREDIT',900,'USD','source-b')",
    [wallet, otherWallet],
  );
  await query(
    "INSERT INTO configuration(config_key,config_value) VALUES('public_site',$1::jsonb)",
    [
      JSON.stringify({
        companies: [
          { id: 2, name: "Company A" },
          { id: 3, name: "Company B" },
          { id: 4, name: "Official Company C" },
        ],
      }),
    ],
  );
  const admins = {
    F: { admin_id: "F", role: "FOUNDER", name: "Founder" },
    M: {
      admin_id: "M",
      role: "Companies Admin",
      name: "Head Manager",
      deployment: { permissions: ["companies:manage"] },
    },
    A: {
      admin_id: "A",
      role: "Accountant",
      name: "Head Accountant",
      deployment: { permissions: ["bookkeeping:manage"] },
    },
    N: {
      admin_id: "N",
      role: "Finance Admin",
      name: "Head Finance",
      deployment: { permissions: ["finances:manage"] },
    },
    U: { admin_id: "U", role: "Accountant", deployment: { permissions: [] } },
    AUD: {
      admin_id: "AUD",
      role: "Trustees",
      deployment: { permissions: ["audit:verify"] },
    },
  };
  const getAdmin = async (req) => admins[req.get("x-admin")] || null;
  const app = express();
  app.use(express.json());
  const deliveries=[];
  const service = installCompanyOffices(app, {
    deliverInvitation:async value=>{deliveries.push(value);return {email:{status:'ACCEPTED',providerId:'fixture'},whatsapp:{status:value.phone?'ACCEPTED':'NOT_REQUESTED'}};},
    query,
    withTransaction,
    getAdmin,
    getCookie: (req, name) =>
      req
        .get("cookie")
        ?.split(";")
        .map((v) => v.trim())
        .find((v) => v.startsWith(name + "="))
        ?.slice(name.length + 1),
    createPasswordHash: async (p) =>
      "isolated:" + createHash("sha256").update(p).digest("hex"),
    verifyPassword: async (p, h) =>
      h === "isolated:" + createHash("sha256").update(p).digest("hex"),
    secure: false,
  });
  installCompanyContributions(app, {
    query,
    withTransaction,
    requireAdmin: service.contributionAuth,
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const base = "http://127.0.0.1:" + server.address().port;
  const req = (path, body, admin, cookie) =>
    fetch(base + "/api/company-offices" + path, {
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(admin ? { "x-admin": admin } : {}),
        ...(cookie ? { cookie } : {}),
      },
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    });
  const json = async (path, body, admin, cookie) => {
    const r = await req(path, body, admin, cookie),
      v = await r.json();
    assert.equal(r.status, 200, JSON.stringify(v));
    return v;
  };
  const scoped = (id, path) => "/companies/" + id + path;
  let mc, ac, fc, manager, accountant, finance;
  async function invite(line, admin, email) {
    return json(
      scoped(A, "/invites"),
      { line, name: line + " Officer", email, phone:"+263771234567" },
      admin,
    );
  }
  async function acceptLogin(inv, line, email) {
    const token = new URLSearchParams(inv.acceptPath.split("#")[1]).get(
      "invite",
    );
    assert.equal(
      (await req("/accept", { token, password: "Company-Test-Password-2026" }))
        .status,
      200,
    );
    assert.equal(
      (await req("/accept", { token, password: "Company-Test-Password-2026" }))
        .status,
      400,
    );
    const response = await req("/login", {
      companyId: A,
      line,
      email,
      password: "Company-Test-Password-2026",
    });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie").split(";")[0];
  }
  try {
    await t.test(
      "Provision three empty offices per company without creating accounts or balances",
      async () => {
        const me = await json("/me", null, "F");
        assert.equal(me.companies.length, 3);
        assert.equal(
          (await query("SELECT * FROM company_offices")).rows.length,
          9,
        );
        assert.equal(
          (await query("SELECT * FROM company_office_staff")).rows.length,
          0,
        );
        assert.equal(
          (await query("SELECT COUNT(*)::int AS n FROM ledger_entries")).rows[0]
            .n,
          2,
        );
        assert.equal((await req("/me")).status, 401);
        assert.equal((await req("/me", null, "U")).status, 403);
      },
    );
    await t.test(
      "Invites stay within central role lines; Founder oversees rather than inviting company staff",
      async () => {
        const body = {
          line: "FINANCE",
          name: "Wrong head",
          email: "wrong@isolated.test",
        };
        assert.equal((await req(scoped(A, "/invites"), body, "M")).status, 403);
        assert.equal((await req(scoped(A, "/invites"), body, "F")).status, 403);
        assert.equal(deliveries.length,0);
        assert.equal((await req(scoped(A,"/invites"),{line:"MANAGEMENT",name:"Bad number",email:"bad@isolated.test",phone:"077123"},"M")).status,400);
        assert.equal(deliveries.length,0);
        manager = await invite("MANAGEMENT", "M", "manager@isolated.test");
        accountant = await invite(
          "ACCOUNTING",
          "A",
          "accountant@isolated.test",
        );
        finance = await invite("FINANCE", "N", "finance@isolated.test");
        assert.equal(deliveries.length,3);
        for(const invitation of [manager,accountant,finance]){
          assert.equal(invitation.delivery.email.status,'ACCEPTED');
          assert.equal(invitation.delivery.whatsapp.status,'ACCEPTED');
          const saved=(await query('SELECT phone,invitation_delivery FROM company_office_staff WHERE id=$1',[invitation.id])).rows[0];
          assert.equal(saved.phone,'+263771234567');assert.equal(saved.invitation_delivery.email.status,'ACCEPTED');
        }
        assert.equal(deliveries[0].email,'manager@isolated.test');
        assert.match(deliveries[0].role,/Company Management.*Company A/);
        assert.equal(deliveries[0].path,manager.acceptPath);
        mc = await acceptLogin(manager, "MANAGEMENT", "manager@isolated.test");
        ac = await acceptLogin(
          accountant,
          "ACCOUNTING",
          "accountant@isolated.test",
        );
        fc = await acceptLogin(finance, "FINANCE", "finance@isolated.test");
        assert.ok(
          !(await query("SELECT * FROM company_office_staff")).rows.some(
            (s) => s.invite_hash,
          ),
        );
      },
    );
    await t.test(
      "Company and office boundaries apply to every workspace, task and staff mutation",
      async () => {
        assert.equal(
          (await req(scoped(B, "/workspace?line=MANAGEMENT"), null, null, mc))
            .status,
          403,
        );
        assert.equal(
          (await req(scoped(A, "/workspace?line=FINANCE"), null, null, mc))
            .status,
          403,
        );
        assert.equal(
          (
            await req(
              scoped(A, "/invites"),
              {
                line: "MANAGEMENT",
                name: "Escalation",
                email: "e@isolated.test",
              },
              null,
              mc,
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await req(
              scoped(B, "/staff/" + manager.id),
              { line: "MANAGEMENT", active: false },
              "M",
            )
          ).status,
          404,
        );
        const companyMe = await json("/me", null, null, mc);
        assert.deepEqual(
          companyMe.companies.map((c) => c.company_id),
          [A],
        );
      },
    );
    await t.test(
      "Company-scoped public profile editing preserves other companies and site settings",
      async () => {
        await json(
          scoped(A, "/profile"),
          {
            info: "Restaurant",
            description: "Source-backed company description",
            color: "#ff9900",
            logo: "assets/company2.png",
          },
          null,
          mc,
        );
        assert.equal(
          (
            await req(
              scoped(B, "/profile"),
              {
                info: "Attack",
                description: "Attack",
                color: "#ff9900",
                logo: "",
              },
              null,
              mc,
            )
          ).status,
          403,
        );
        const cfg = (await query("SELECT config_value FROM configuration"))
          .rows[0].config_value;
        assert.equal(cfg.companies[0].info, "Restaurant");
        assert.equal(cfg.companies[1].name, "Company B");
      },
    );
    await t.test(
      "Tasks follow assignment, submission and independent central completion",
      async () => {
        assert.equal(
          (
            await req(
              scoped(A, "/tasks"),
              {
                line: "MANAGEMENT",
                assignee: finance.id,
                title: "Wrong line",
                instructions: "Not permitted",
                dueDate: "2099-01-01",
              },
              "M",
            )
          ).status,
          400,
        );
        await json(
          scoped(A, "/tasks"),
          {
            line: "MANAGEMENT",
            assignee: manager.id,
            title: "Operations report",
            instructions: "Prepare source-backed report",
            dueDate: "2099-01-01",
          },
          "M",
        );
        const task = (
          await json(scoped(A, "/workspace?line=MANAGEMENT"), null, null, mc)
        ).tasks[0];
        assert.equal(
          (
            await req(
              scoped(A, "/tasks/" + task.id),
              {
                line: "MANAGEMENT",
                from: "OPEN",
                to: "COMPLETED",
                response: "Self approval",
              },
              null,
              mc,
            )
          ).status,
          403,
        );
        await json(
          scoped(A, "/tasks/" + task.id),
          {
            line: "MANAGEMENT",
            from: "OPEN",
            to: "SUBMITTED",
            response: "Report prepared",
          },
          null,
          mc,
        );
        await json(
          scoped(A, "/tasks/" + task.id),
          {
            line: "MANAGEMENT",
            from: "SUBMITTED",
            to: "COMPLETED",
            response: "Source reviewed",
          },
          "M",
        );
        assert.equal(
          (
            await req(
              scoped(A, "/tasks/" + task.id),
              {
                line: "MANAGEMENT",
                from: "SUBMITTED",
                to: "COMPLETED",
                response: "Repeat action",
              },
              "M",
            )
          ).status,
          409,
        );
      },
    );
    await t.test('Returned records can be corrected with their history linked and independently reviewed',async()=>{
      const original={line:'MANAGEMENT',requestId:randomUUID(),kind:'OPERATIONAL_REPORT',title:'Company operating report',details:{date:'2099-01-01',reference:'RETURNED-REPORT-01',evidence:'Source report reference',notes:'Initial operating report'}};
      const saved=await json(scoped(A,'/records'),original,null,mc);
      await json(scoped(A,'/records/'+saved.id+'/review'),{line:'MANAGEMENT',from:'SUBMITTED',to:'RETURNED',reason:'Please correct supporting details'},'M');
      const corrected={...original,requestId:randomUUID(),details:{...original.details,relatedRecordId:saved.id,notes:'Corrected operating report'}};
      const next=await json(scoped(A,'/records'),corrected,null,mc);
      assert.notEqual(next.id,saved.id);
      assert.equal((await json(scoped(A,'/records'),corrected,null,mc)).id,next.id);
      assert.equal((await req(scoped(A,'/records/'+next.id+'/review'),{line:'MANAGEMENT',from:'SUBMITTED',to:'REVIEWED',reason:'Self review blocked'},null,mc)).status,403);
      await json(scoped(A,'/records/'+next.id+'/review'),{line:'MANAGEMENT',from:'SUBMITTED',to:'REVIEWED',reason:'Corrected evidence checked'},'M');
      const records=(await json(scoped(A,'/workspace?line=MANAGEMENT'),null,'M')).records;
      assert.equal(records.find(v=>v.id===saved.id).status,'RETURNED');
      assert.equal(records.find(v=>v.id===next.id).details.relatedRecordId,saved.id);
      assert.equal(records.find(v=>v.id===next.id).status,'REVIEWED');
    });
    await t.test(
      "Balanced journals, idempotency, document duplicates and transaction rollback",
      async () => {
        const body = {
          line: "ACCOUNTING",
          requestId: randomUUID(),
          kind: "JOURNAL",
          title: "Source journal",
          currency: "USD",
          amount: "100.00",
          details: {
            date: "2099-01-01",
            reference: "J-001",
            evidence: "Statement ref 001",
            notes: "Isolated test",
            lines: [
              { account: "Bank", debit: "100.00", credit: "0.00" },
              { account: "Revenue", debit: "0.00", credit: "100.00" },
            ],
          },
        };
        assert.equal(
          (
            await req(
              scoped(A, "/records"),
              { ...body, amount: "99.00" },
              null,
              ac,
            )
          ).status,
          400,
        );
        const first = await json(scoped(A, "/records"), body, null, ac);
        assert.equal(
          (await json(scoped(A, "/records"), body, null, ac)).id,
          first.id,
        );
        assert.equal(
          (
            await req(
              scoped(A, "/records"),
              { ...body, title: "Changed" },
              null,
              ac,
            )
          ).status,
          409,
        );
        assert.equal(
          (
            await req(
              scoped(A, "/records"),
              { ...body, requestId: randomUUID() },
              null,
              ac,
            )
          ).status,
          409,
        );
        await db.exec(
          "CREATE FUNCTION fail_office_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Isolated audit failure'; END $$;CREATE TRIGGER fail_office BEFORE INSERT ON company_office_audit FOR EACH ROW EXECUTE FUNCTION fail_office_audit();",
        );
        try {
          assert.equal(
            (
              await req(
                scoped(A, "/records"),
                {
                  ...body,
                  requestId: randomUUID(),
                  details: { ...body.details, reference: "J-ROLLBACK" },
                },
                null,
                ac,
              )
            ).status,
            503,
          );
        } finally {
          await db.exec("DROP TRIGGER fail_office ON company_office_audit;");
        }
        assert.equal(
          (
            await query(
              "SELECT * FROM company_office_records WHERE details->>'reference'='J-ROLLBACK'",
            )
          ).rows.length,
          0,
        );
      },
    );
    await t.test(
      "Finance review and Founder authorisation are distinct and create no settlement or ledger entries",
      async () => {
        const body = {
          line: "FINANCE",
          requestId: randomUUID(),
          kind: "PAYMENT_REQUEST",
          title: "Supplier payment",
          currency: "USD",
          amount: "30.00",
          details: {
            date: "2099-01-01",
            reference: "PAY-001",
            evidence: "Invoice ref 001",
            notes: "Prepared payment request",
            counterparty: "Approved supplier reference",
          },
        };
        const record = await json(scoped(A, "/records"), body, null, fc),
          url = scoped(A, "/records/" + record.id + "/review");
        assert.equal(
          (
            await req(
              url,
              {
                line: "FINANCE",
                from: "SUBMITTED",
                to: "AUTHORISED",
                reason: "Bypass central review",
              },
              "F",
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await req(
              url,
              {
                line: "FINANCE",
                from: "SUBMITTED",
                to: "REVIEWED",
                reason: "Self approval",
              },
              null,
              fc,
            )
          ).status,
          403,
        );
        await json(
          url,
          {
            line: "FINANCE",
            from: "SUBMITTED",
            to: "REVIEWED",
            reason: "Invoice and budget checked",
          },
          "N",
        );
        assert.equal(
          (
            await req(
              url,
              {
                line: "FINANCE",
                from: "REVIEWED",
                to: "AUTHORISED",
                reason: "Not Founder",
              },
              "N",
            )
          ).status,
          403,
        );
        await json(
          url,
          {
            line: "FINANCE",
            from: "REVIEWED",
            to: "AUTHORISED",
            reason: "Founder approval reference",
          },
          "F",
        );
        assert.equal(
          (await query("SELECT COUNT(*)::int AS n FROM ledger_entries")).rows[0]
            .n,
          2,
        );
      },
    );
    await t.test(
      "Ledger data is real and limited to the company; missing wallets remain empty",
      async () => {
        const data = await json(
          scoped(A, "/ledger?line=ACCOUNTING"),
          null,
          null,
          ac,
        );
        assert.equal(data.wallets[0].balance, "100");
        assert.equal(data.entries.length, 1);
        assert.equal(data.entries[0].reference, "source-a");
        assert.equal(
          (await req(scoped(B, "/ledger?line=ACCOUNTING"), null, null, ac))
            .status,
          403,
        );
        assert.equal(
          (await req(scoped(A, "/ledger?line=FINANCE"), null, null, mc)).status,
          403,
        );
      },
    );
    await t.test(
      "Company Accounts uses existing contribution workflow without gaining other-company or auditor rights",
      async () => {
        const call = (path, body, admin, cookie) =>
          fetch(base + "/api/admin/company-contributions" + path, {
            headers: {
              ...(body ? { "Content-Type": "application/json" } : {}),
              ...(admin ? { "x-admin": admin } : {}),
              ...(cookie ? { cookie } : {}),
            },
            ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
          });
        await query("UPDATE configuration SET config_value=jsonb_set(jsonb_set(config_value,'{companies,0,logo}',$1::jsonb),'{companies,0,color}',$2::jsonb) WHERE config_key='public_site'",[JSON.stringify("assets/company2.png"),JSON.stringify("#237766")]);
        const v = await (await call("", null, null, ac)).json();
        assert.equal(v.companies[0].logo,"assets/company2.png");
        assert.equal(v.companies[0].color,"#237766");
        assert.deepEqual(
          v.companies.map((c) => c.id),
          [A],
        );
        assert.equal(
          (
            await call(
              "/companies/" + B + "/reports",
              {
                month: "2020-01",
                profit: "100.00",
                evidence: "Profit statement",
              },
              null,
              ac,
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await call(
              "/companies/" + A + "/reports",
              {
                month: "2020-01",
                profit: "100.00",
                evidence: "Profit statement",
              },
              null,
              ac,
            )
          ).status,
          200,
        );
        const report = (await (await call("", null, null, ac)).json())
          .reports[0];
        assert.equal(
          (
            await call(
              "/reports/" + report.id + "/verify",
              { reason: "Self-verification" },
              null,
              ac,
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await call(
              "/reports/" + report.id + "/verify",
              { reason: "Audit source checked" },
              "AUD",
            )
          ).status,
          200,
        );
        assert.equal(
          (
            await call(
              "/reports/" + report.id + "/approve",
              { reason: "Company accounts approved" },
              null,
              ac,
            )
          ).status,
          200,
        );
        assert.equal(
          (
            await call(
              "/reports/" + report.id + "/post",
              { reason: "Local account attempt" },
              null,
              ac,
            )
          ).status,
          403,
        );
      },
    );
    await t.test(
      "Official catalogue linking creates three offices without duplicate companies",
      async () => {
        await query(
          "UPDATE configuration SET config_value=jsonb_set(config_value,'{companies}',(config_value->'companies')||$1::jsonb) WHERE config_key='public_site'",
          [JSON.stringify([{ id: 5, name: "Official Company D" }])],
        );
        const v = await json("/catalogue", { publicId: "5" }, "M");
        const offices = (
          await query("SELECT * FROM company_offices WHERE company_id=$1", [
            v.id,
          ])
        ).rows;
        assert.equal(offices.length, 3);
        assert.equal(
          (await req("/catalogue", { publicId: "5" }, "M")).status,
          409,
        );
        assert.equal(
          (await req("/catalogue", { publicId: "99" }, "M")).status,
          404,
        );
      },
    );
    await t.test(
      "Reviewed journals produce a trial balance without changing wallet funds",
      async () => {
        const record = (
          await query(
            "SELECT id FROM company_office_records WHERE kind='JOURNAL'",
          )
        ).rows[0];
        await json(
          scoped(A, "/records/" + record.id + "/review"),
          {
            line: "ACCOUNTING",
            from: "SUBMITTED",
            to: "REVIEWED",
            reason: "Source journal checked",
          },
          "A",
        );
        const trial = await json(scoped(A, "/trial-balance"), null, null, ac);
        assert.equal(trial.rows.length, 2);
        assert.equal(
          trial.rows.reduce((sum, row) => sum + Number(row.net), 0),
          0,
        );
        assert.equal(
          (await query("SELECT COUNT(*)::int AS n FROM ledger_entries")).rows[0]
            .n,
          2,
        );
      },
    );
    await t.test(
      "Contribution percentages remain Founder-controlled and preserve company linkage",
      async () => {
        assert.equal(
          (
            await req(
              scoped(A, "/contribution-settings"),
              { rate: "20.00", reason: "Not Founder" },
              "A",
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await req(
              scoped(A, "/contribution-settings"),
              { rate: "101.00", reason: "Out of range" },
              "F",
            )
          ).status,
          400,
        );
        await json(
          scoped(A, "/contribution-settings"),
          { rate: "15.00", reason: "Isolated Founder rule" },
          "F",
        );
        assert.equal(
          (await json(scoped(A, "/contribution-settings"), null, null, ac))
            .rate,
          "15.00",
        );
        assert.equal(
          (
            await query("SELECT details FROM companies WHERE company_id=$1", [
              A,
            ])
          ).rows[0].details.publicCompanyId,
          "2",
        );
      },
    );
    await t.test(
      "Expired invitations, reissue and password reset do not preserve earlier tokens or sessions",
      async () => {
        const invited = await invite(
          "MANAGEMENT",
          "M",
          "expired@isolated.test",
        );
        const oldToken = new URLSearchParams(
          invited.acceptPath.split("#")[1],
        ).get("invite");
        await query(
          "UPDATE company_office_staff SET invite_expires=NOW()-INTERVAL '1 hour' WHERE id=$1",
          [invited.id],
        );
        assert.equal(
          (
            await req("/accept", {
              token: oldToken,
              password: "Company-Test-Password-2026",
            })
          ).status,
          400,
        );
        const replacement = await json(
          scoped(A, "/staff/" + invited.id + "/reinvite"),
          { line: "MANAGEMENT" },
          "M",
        );
        assert.equal(
          (
            await req("/accept", {
              token: oldToken,
              password: "Company-Test-Password-2026",
            })
          ).status,
          400,
        );
        assert.equal(replacement.delivery.email.status,'ACCEPTED');
        assert.equal(deliveries.at(-1).email,'expired@isolated.test');
        assert.equal(deliveries.at(-1).path,replacement.acceptPath);
        await acceptLogin(replacement, "MANAGEMENT", "expired@isolated.test");
        const reset = await json(
          scoped(A, "/staff/" + finance.id + "/reset-password"),
          { line: "FINANCE" },
          "N",
        );
        assert.equal(reset.delivery.whatsapp.status,'ACCEPTED');
        assert.equal(deliveries.at(-1).email,'finance@isolated.test');
        assert.equal(deliveries.at(-1).phone,'+263771234567');
        assert.equal((await req("/me", null, null, fc)).status, 401);
        fc = await acceptLogin(reset, "FINANCE", "finance@isolated.test");
      },
    );
    await t.test(
      "Pitstop operations authority is limited to the linked company Management office",
      async () => {
        const fake = (cookie) => ({
          get: (key) => (key === "cookie" ? cookie : undefined),
        });
        assert.equal(
          (await service.getCompanyManager(fake(mc), "2")).admin_id,
          manager.id,
        );
        assert.equal(await service.getCompanyManager(fake(mc), "3"), null);
        assert.equal(await service.getCompanyManager(fake(ac), "2"), null);
        const company = (
          await query(
            "SELECT company_id FROM companies WHERE details->>'publicCompanyId'='4'",
          )
        ).rows[0];
        const empty = await json(
          scoped(company.company_id, "/ledger?line=FINANCE"),
          null,
          "F",
        );
        assert.deepEqual(empty.wallets, []);
        assert.deepEqual(empty.entries, []);
      },
    );
    await t.test('Failed invitation status survives reload; contact correction is scoped and consumes only the new token',async()=>{
      assert.equal((await req('/invitation-delivery',null,null,mc)).status,403);
      assert.equal((await req('/invitation-delivery',null,'M')).status,200);
      const pending=await json(scoped(B,'/invites'),{line:'MANAGEMENT',name:'Pending Test Manager',email:'typo@isolated.test',phone:'+263771234567'},'M');
      await query("UPDATE company_office_staff SET invitation_delivery=$1::jsonb WHERE id=$2",[JSON.stringify({email:{status:'FAILED',reason:'SENDER_DOMAIN_UNVERIFIED'},whatsapp:{status:'NOT_CONFIGURED'},attemptedAt:'2026-01-01T00:00:00Z'}),pending.id]);
      const workspace=await json(scoped(B,'/workspace?line=MANAGEMENT'),null,'M');const row=workspace.staff.find(x=>x.id===pending.id);assert.equal(row.invitation_delivery.email.reason,'SENDER_DOMAIN_UNVERIFIED');assert.equal(row.phone,'+263771234567');assert.ok(row.invite_expires);assert.equal(row.invite_hash,undefined);
      const team=await json(scoped(A,'/workspace?line=MANAGEMENT'),null,null,mc);assert.equal(team.staff[0].invitation_delivery,null);assert.equal(team.staff[0].phone,null);
      const before=deliveries.length;
      assert.equal((await req(scoped(B,'/staff/'+pending.id+'/reinvite'),{line:'MANAGEMENT',email:'fixed@isolated.test'},'A')).status,403);
      assert.equal((await req(scoped(A,'/staff/'+pending.id+'/reinvite'),{line:'MANAGEMENT'},'M')).status,409);
      assert.equal((await req(scoped(B,'/staff/'+pending.id+'/reinvite'),{line:'MANAGEMENT',phone:'0771234567'},'M')).status,400);
      assert.equal(deliveries.length,before);
      const renewed=await json(scoped(B,'/staff/'+pending.id+'/reinvite'),{line:'MANAGEMENT',email:'Corrected@isolated.test',phone:'+27821234567'},'M');assert.equal(deliveries.at(-1).email,'corrected@isolated.test');assert.equal(deliveries.at(-1).phone,'+27821234567');
      const password='Company-Test-Password-2026';const oldToken=pending.acceptPath.split('#invite=')[1],token=renewed.acceptPath.split('#invite=')[1];assert.notEqual(oldToken,token);
      assert.equal((await req('/accept',{token:oldToken,password})).status,400);assert.equal((await req('/accept',{token,password})).status,200);assert.equal((await req('/accept',{token,password})).status,400);
      assert.equal((await req(scoped(B,'/staff/'+pending.id+'/reinvite'),{line:'MANAGEMENT',email:'overwrite@isolated.test'},'M')).status,409);
      assert.equal((await query('SELECT email FROM company_office_staff WHERE id=$1',[pending.id])).rows[0].email,'corrected@isolated.test');
    });
    await t.test(
      "Suspension revokes sessions and old invitations cannot restore access",
      async () => {
        await json(
          scoped(A, "/staff/" + manager.id),
          { line: "MANAGEMENT", active: false },
          "M",
        );
        assert.equal((await req("/me", null, null, mc)).status, 401);
        assert.equal(
          (
            await req("/login", {
              companyId: A,
              line: "MANAGEMENT",
              email: "manager@isolated.test",
              password: "Company-Test-Password-2026",
            })
          ).status,
          401,
        );
      },
    );
    await t.test("Cross-origin writes are rejected", async () => {
      const response = await fetch(base + "/api/company-offices/logout", {
        method: "POST",
        headers: {
          origin: "https://untrusted.invalid",
          "Content-Type": "application/json",
        },
        body: "{}",
      });
      assert.equal(response.status, 403);
    });
  } finally {
    await new Promise((r) => server.close(r));
    await db.close();
  }
});
