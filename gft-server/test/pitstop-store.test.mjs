import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import sharp from "sharp";
import { installPitstopStore } from "../src/pitstop-store.js";
import { installDepartmentApps } from "../src/department-apps.js";
import { fileURLToPath } from "node:url";

test("Pitstop store: PostgreSQL authority, exact quotes, orders, secure images, privacy and merchant settlement", async (t) => {
  const db = new PGlite(),
    run = async (c, s, a = []) =>
      a.length ? c.query(s, a) : (await c.exec(s)).at(-1) || { rows: [] };
  const query = (s, a) => run(db, s, a),
    withTransaction = (fn) =>
      db.transaction((c) => fn({ query: (s, a) => run(c, s, a) }));
  await db.exec(
    "CREATE TABLE gft_admin_accounts(admin_id TEXT PRIMARY KEY,email TEXT,name TEXT,active BOOLEAN,status TEXT);INSERT INTO gft_admin_accounts VALUES('F','founder@isolated.test','Founder',TRUE,'ACTIVE'),('M','manager@isolated.test','Manager',TRUE,'ACTIVE'),('OTHER','other@isolated.test','Other',TRUE,'ACTIVE');",
  );
  const providers = new Map(),
    app = express();
  app.use(
    express.json({
      limit: "1mb",
      verify: (req, res, bytes) => (req.pitstopRawBody = Buffer.from(bytes)),
    }),
  );
  const store = installPitstopStore(app, {
    query,
    withTransaction,
    key: randomBytes(32).toString("base64"),
    secure: false,
    providers,
    getCookie: (req, name) =>
      req
        .get("cookie")
        ?.split(";")
        .map((s) => s.trim())
        .find((s) => s.startsWith(name + "="))
        ?.slice(name.length + 1),
    getCompanyManager: async req => req.get('x-company-manager')==='assigned-company-2'?{admin_id:'SCOPED-MANAGER',role:'COMPANY_MANAGEMENT'}:null,
    getAdmin: async (req) => {
      const id = req.get("x-admin");
      if (!["F", "M", "OTHER", "CENTRAL"].includes(id)) return null;
      return {
        admin_id: id,
        role: id === "F" ? "FOUNDER" : "ADMIN",
        deployment: {
          permissions: id === "CENTRAL" ? ["companies:manage"] : [],
        },
      };
    },
  });
  const root = fileURLToPath(new URL("../../", import.meta.url));
  installDepartmentApps(app, root);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`,
    req = (route, body, admin, cookie) =>
      fetch(base + "/api/pitstop/" + route, {
        headers: {
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(admin ? { "x-admin": admin } : {}),
          ...(cookie ? { cookie } : {}),
        },
        ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
      });
  let cookie,
    zone = randomUUID(),
    productId,
    settings,
    quote,
    orderPayload,
    orderId;
  try {
    await t.test(
      "draft products, closed store and strict company-scoped permissions",
      async () => {
        const r = await req("public"),
          v = await r.json();
        cookie = r.headers.get("set-cookie").split(";")[0];
        assert.equal(v.settings.open, false);
        assert.equal(v.onlineAvailable, false);
        assert.equal(v.products.length, 0);
        assert.match(r.headers.get("set-cookie"), /HttpOnly/);
        assert.match(r.headers.get("set-cookie"), /SameSite=Strict/);
        assert.equal((await req("manage")).status, 401);
        assert.equal((await req("manage", null, "M")).status, 403);
        assert.equal((await req("manage", null, "CENTRAL")).status, 200);
        assert.equal(
          (
            await req(
              "manage/managers",
              { email: "manager@isolated.test", enabled: true },
              "F",
            )
          ).status,
          200,
        );
        assert.equal((await req("manage", null, "M")).status, 200);
        assert.equal(
          (
            await req(
              "manage/managers",
              { email: "other@isolated.test", enabled: true },
              "M",
            )
          ).status,
          403,
        );
        const m = await (await req("manage", null, "F")).json();
        assert.equal(m.products.length, 3);
        assert.ok(m.products.every((p) => p.price === null && !p.available));
        settings = {
          ...m.settings,
          open: true,
          phone: "+263 770 000000",
          address: "Isolated test kitchen address",
          zones: [
            {
              id: zone,
              name: "Isolated delivery zone",
              fee: "2.50",
              minimum: "0.00",
              active: true,
            },
          ],
        };
        assert.equal(
          (await req("manage/settings", { version: m.version, settings }, "M"))
            .status,
          200,
        );
        assert.equal(
          (await req("manage/settings", { version: m.version, settings }, "M"))
            .status,
          409,
        );
        const p = await (
          await req(
            "manage/products",
            {
              name: "Isolated fixture meal",
              description: "Test only",
              category: "MEALS",
              price: "10.25",
              image: "assets/pitstop-dining.svg",
              available: true,
            },
            "M",
          )
        ).json();
        productId = p.id;
        assert.ok(productId);
      },
    );
    await t.test(
      "server quotes reject tampering, duplicate lines, areas and missing customer cookie",
      async () => {
        const basket = {
          zoneId: zone,
          items: [{ id: productId, quantity: 2 }],
        };
        assert.equal(
          (
            await req("quote", {
              ...basket,
              items: [...basket.items, ...basket.items],
            })
          ).status,
          400,
        );
        assert.equal(
          (await req("quote", { ...basket, zoneId: randomUUID() })).status,
          400,
        );
        assert.equal(
          (await req("quote", { ...basket, total: "0.01" })).status,
          400,
        );
        const v = await (await req("quote", basket)).json();
        quote = v.quote;
        assert.equal(quote.total, "23.00");
        assert.equal(quote.subtotal, "20.50");
        orderPayload = {
          ...basket,
          requestId: randomUUID(),
          quoteHash: quote.quoteHash,
          paymentMethod: "PAY_ON_DELIVERY",
          contact: {
            name: "Isolated Customer",
            phone: "+263770123456",
            address: "Private isolated test street",
            notes: "Test-only note",
          },
          acknowledge: true,
        };
        assert.equal((await req("orders", orderPayload)).status, 401);
        assert.equal(
          (
            await req(
              "orders",
              { ...orderPayload, quoteHash: "0".repeat(64) },
              null,
              cookie,
            )
          ).status,
          409,
        );
        assert.equal(
          (
            await req(
              "orders",
              { ...orderPayload, paymentMethod: "ONLINE" },
              null,
              cookie,
            )
          ).status,
          409,
        );
      },
    );
    await t.test(
      "submission replay, encrypted contacts, owner isolation and transactional rollback",
      async () => {
        const first = await (
          await req("orders", orderPayload, null, cookie)
        ).json();
        assert.ok(first.id);
        orderId = first.id;
        const repeated = await (
          await req("orders", orderPayload, null, cookie)
        ).json();
        assert.equal(repeated.id, orderId);
        assert.equal(repeated.repeated, true);
        assert.equal(
          (
            await req(
              "orders",
              {
                ...orderPayload,
                contact: { ...orderPayload.contact, name: "Changed" },
              },
              null,
              cookie,
            )
          ).status,
          409,
        );
        const rows = (await query("SELECT * FROM pitstop_orders")).rows;
        assert.equal(rows.length, 1);
        assert.ok(
          !Buffer.from(rows[0].contact).toString().includes("Private isolated"),
        );
        assert.equal((await (await req("my-orders")).json()).orders.length, 0);
        const mine = (await (await req("my-orders", null, null, cookie)).json())
          .orders[0];
        assert.equal(mine.id, orderId);
        assert.equal(mine.contact, undefined);
        assert.equal(mine.payment_status, "COD_DUE");
        await db.exec(
          "CREATE FUNCTION pitstop_test_fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Isolated audit failure'; END $$;CREATE TRIGGER pitstop_test_fail BEFORE INSERT ON pitstop_audit FOR EACH ROW EXECUTE FUNCTION pitstop_test_fail_audit();",
        );
        assert.equal(
          (
            await req(
              "orders",
              { ...orderPayload, requestId: randomUUID() },
              null,
              cookie,
            )
          ).status,
          503,
        );
        assert.equal(
          (await query("SELECT id FROM pitstop_orders")).rows.length,
          1,
        );
        await db.exec("DROP TRIGGER pitstop_test_fail ON pitstop_audit;");
      },
    );
    await t.test(
      "fulfillment transitions, audit permanence and company-access revocation",
      async () => {
        const update = {
          kind: "ORDER",
          id: orderId,
          from: "RECEIVED",
          to: "DELIVERED",
          reason: "Test",
        };
        assert.equal((await req("manage/status", update, "M")).status, 400);
        assert.equal(
          (await req("manage/status", { ...update, to: "ACCEPTED" }, "M"))
            .status,
          200,
        );
        assert.equal(
          (await req("manage/status", { ...update, to: "ACCEPTED" }, "M"))
            .status,
          409,
        );
        const records = await (await req("manage/orders", null, "M")).json();
        assert.equal(
          records.orders[0].contact.address,
          "Private isolated test street",
        );
        await assert.rejects(query("DELETE FROM pitstop_audit"));
        assert.equal(
          (
            await req(
              "manage/managers",
              { email: "manager@isolated.test", enabled: false },
              "F",
            )
          ).status,
          200,
        );
        assert.equal((await req("manage/orders", null, "M")).status, 403);
      },
    );
    await t.test(
      "image uploads decode and re-encode safely; BnB enquiries are not reservations",
      async () => {
        assert.equal(
          (
            await req(
              "manage/images",
              { data: Buffer.from("<svg>untrusted</svg>").toString("base64") },
              "F",
            )
          ).status,
          400,
        );
        const bytes = await sharp({
          create: { width: 20, height: 15, channels: 3, background: "#f28a18" },
        })
          .png()
          .toBuffer();
        const saved = await (
          await req("manage/images", { data: bytes.toString("base64") }, "F")
        ).json();
        assert.ok(saved.image);
        const image = await fetch(base + saved.image);
        assert.equal(image.headers.get("content-type"), "image/jpeg");
        assert.equal(
          (await sharp(Buffer.from(await image.arrayBuffer())).metadata())
            .format,
          "jpeg",
        );
        const p = {
          requestId: randomUUID(),
          arrival: "2099-01-01",
          departure: "2099-01-03",
          guests: 2,
          name: "Test Guest",
          phone: "+263770123456",
          notes: "Fixture only",
        };
        assert.equal(
          (await req("stays", { ...p, departure: "2098-12-31" }, null, cookie))
            .status,
          400,
        );
        const first = await (await req("stays", p, null, cookie)).json(),
          again = await (await req("stays", p, null, cookie)).json();
        assert.equal(first.id, again.id);
        assert.equal(
          (await query("SELECT status FROM pitstop_stays")).rows[0].status,
          "ENQUIRY",
        );
      },
    );
    await t.test('Catering enquiries: validation, encrypted storage, duplicate prevention, ownership and authorised review',async()=>{
      const p={requestId:randomUUID(),eventDate:'2099-02-01',eventType:'Wedding',venue:'Isolated test venue',guests:120,name:'Test organiser',phone:'+263770123456',notes:'Vegetarian options'};
      assert.equal((await req('catering',{...p,eventDate:'2000-01-01'},null,cookie)).status,400);
      assert.equal((await req('catering',{...p,guests:5001},null,cookie)).status,400);
      assert.equal((await req('catering',p)).status,401);
      const first=await (await req('catering',p,null,cookie)).json();assert.ok(first.ok);assert.ok(first.id);
      assert.equal((await (await req('catering',p,null,cookie)).json()).id,first.id);
      assert.equal((await req('catering',{...p,guests:121},null,cookie)).status,409);
      await db.exec("CREATE TRIGGER pitstop_catering_test_fail BEFORE INSERT ON pitstop_audit FOR EACH ROW EXECUTE FUNCTION pitstop_test_fail_audit();");
      try { assert.equal((await req('catering',{...p,requestId:randomUUID()},null,cookie)).status,503); } finally { await db.exec('DROP TRIGGER pitstop_catering_test_fail ON pitstop_audit;'); }

      const rows=(await query('SELECT * FROM pitstop_catering')).rows;assert.equal(rows.length,1);assert.ok(!Buffer.from(rows[0].contact).toString().includes('Test organiser'));
      const mine=await (await req('my-orders',null,null,cookie)).json();assert.equal(mine.catering[0].id,first.id);assert.equal(mine.catering[0].contact,undefined);
      assert.equal((await (await req('my-orders')).json()).catering.length,0);
      assert.equal((await req('manage/orders')).status,401);
      const management=await (await req('manage/orders',null,'F')).json();assert.equal(management.catering[0].contact.venue,p.venue);
      assert.equal((await req('manage/status',{kind:'CATERING',id:first.id,from:'ENQUIRY',to:'CONTACTED',reason:'Called organiser'},'F')).status,200);
      assert.equal((await req('manage/status',{kind:'CATERING',id:first.id,from:'ENQUIRY',to:'CONTACTED',reason:'Repeat update'},'F')).status,409);
    });
    await t.test('Assigned company office managers enter store operations without central staff-grant authority',async()=>{
      const data=await fetch(base+'/api/pitstop/manage',{headers:{'x-company-manager':'assigned-company-2'}});assert.equal(data.status,200);assert.equal((await data.json()).central,false);
      assert.equal((await fetch(base+'/api/pitstop/manage',{headers:{'x-company-manager':'other-company'}})).status,401);
    });
    await t.test(
      "merchant adapter only: verified exact settlement, replay protection, refund and fulfillment separation",
      async () => {
        const fake = {
          id: "isolated",
          checkoutOrigins: ["https://merchant.invalid"],
          createCheckout: async ({ orderId }) => ({
            url: "https://merchant.invalid/" + orderId,
          }),
          verifyWebhook: async (req) => {
            if (req.get("x-verified") !== "isolated-test-signature")
              throw Object.assign(Error("Signature invalid"), { status: 401 });
            return req.body;
          },
        };
        providers.set(fake.id, fake);
        const payload = {
            ...orderPayload,
            requestId: randomUUID(),
            paymentMethod: "ONLINE",
          },
          created = await (await req("orders", payload, null, cookie)).json();
        assert.ok(created.checkoutUrl);
        const id = created.id;
        const status = {
          kind: "ORDER",
          id,
          from: "RECEIVED",
          to: "ACCEPTED",
          reason: "Test",
        };
        assert.equal((await req("manage/status", status, "F")).status, 409);
        const event = {
          eventId: "isolated-event",
          orderId: id,
          reference: "isolated-reference",
          type: "SETTLED",
          amount: "23.00",
          currency: "USD",
        };
        const confirm = (body, verified = true) =>
          fetch(base + "/api/pitstop/payments/isolated/webhook", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(verified ? { "x-verified": "isolated-test-signature" } : {}),
            },
            body: JSON.stringify(body),
          });
        assert.equal((await confirm(event, false)).status, 401);
        assert.equal((await confirm({ ...event, amount: "0.01" })).status, 409);
        assert.equal((await confirm(event)).status, 200);
        assert.equal((await confirm(event)).status, 200);
        assert.equal(
          (await query("SELECT id FROM pitstop_payment_events")).rows.length,
          1,
        );
        assert.equal((await req("manage/status", status, "F")).status, 200);
        assert.equal(
          (
            await req(
              "manage/status",
              { ...status, from: "ACCEPTED", to: "CANCELLED" },
              "F",
            )
          ).status,
          409,
        );
        assert.equal(
          (
            await confirm({
              ...event,
              eventId: "refund-event",
              reference: "refund-ref",
              type: "REFUNDED",
            })
          ).status,
          200,
        );
        assert.equal(
          (
            await req(
              "manage/status",
              { ...status, from: "ACCEPTED", to: "CANCELLED" },
              "F",
            )
          ).status,
          200,
        );
        await assert.rejects(query("DELETE FROM pitstop_payment_events"));
        providers.clear();
        assert.equal(
          (await (await req("public")).json()).onlineAvailable,
          false,
        );
      },
    );
    await t.test(
      "dedicated installable app identity and client store launch",
      async () => {
        const m = await (
          await fetch(base + "/apps/pitstop.webmanifest")
        ).json();
        assert.equal(m.id, "/apps/pitstop");
        assert.equal(m.start_url, "/pitstop-store.html");
        assert.equal(m.display, "standalone");
        for (const size of [192, 512]) {
          const meta = await sharp(
            root + `assets/pitstop-app-${size}.png`,
          ).metadata();
          assert.equal(meta.width, size);
          assert.equal(meta.height, size);
        }
      },
    );
  } finally {
    await new Promise((r) => server.close(r));
    await db.close();
  }
});

test("missing store-specific encryption key blocks customer collection and does not borrow GPTS key", async () => {
  const app = express(),
    db = new PGlite(),
    query = async (s, a = []) =>
      a.length ? db.query(s, a) : (await db.exec(s)).at(-1) || { rows: [] };
  const withTransaction = (fn) =>
    db.transaction((c) =>
      fn({
        query: async (s, a = []) =>
          a.length ? c.query(s, a) : (await c.exec(s)).at(-1) || { rows: [] },
      }),
    );
  const previous = process.env.GPTS_DATA_KEY;
  process.env.GPTS_DATA_KEY = randomBytes(32).toString("base64");
  try {
    const store = installPitstopStore(app, {
      query,
      withTransaction,
      getAdmin: async () => null,
      getCookie: () => null,
      key: "",
    });
    await store.ensureSchema();
    assert.equal(store.vault.configured(), false);
  } finally {
    if (previous === undefined) delete process.env.GPTS_DATA_KEY;
    else process.env.GPTS_DATA_KEY = previous;
    await db.close();
  }
});
