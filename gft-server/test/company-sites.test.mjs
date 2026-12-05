import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import express from "express";
import sharp from "sharp";
import { PGlite } from "@electric-sql/pglite";
import { installCompanySites } from "../src/company-sites.js";
import { installPitstopStore } from "../src/pitstop-store.js";

test("Company websites: scoped editing, shared features, real image uploads and preserved GPG operations", async (t) => {
  const db = new PGlite(),
    run = async (c, s, p = []) =>
      p.length ? c.query(s, p) : (await c.exec(s)).at(-1) || { rows: [] },
    query = (s, p) => run(db, s, p),
    withTransaction = (fn) =>
      db.transaction((c) => fn({ query: (s, p) => run(c, s, p) }));
  await db.exec(
    "CREATE TABLE configuration(config_key TEXT PRIMARY KEY,config_value JSONB,version INTEGER DEFAULT 1,updated_at TIMESTAMPTZ DEFAULT NOW());CREATE TABLE companies(company_id UUID PRIMARY KEY,name TEXT,details JSONB,status TEXT DEFAULT 'ACTIVE');CREATE TABLE gft_admin_accounts(admin_id TEXT PRIMARY KEY,email TEXT,name TEXT,active BOOLEAN,status TEXT);",
  );
  const companyId = randomUUID();
  await query(
    "INSERT INTO companies(company_id,name,details) VALUES($1,'Official Other Company',$2::jsonb)",
    [companyId, JSON.stringify({ publicCompanyId: "3" })],
  );
  await query(
    "INSERT INTO configuration(config_key,config_value) VALUES('public_site',$1::jsonb)",
    [
      JSON.stringify({
        contact: { email: "trust@isolated.test" },
        companies: [
          {
            id: 2,
            name: "Guvaza Pitstop Grill",
            info: "Restaurant & BnB",
            color: "#ff9900",
            logo: "assets/company2.png",
            banner: "assets/banner.jpg",
            description: "Existing description",
            profit: 123,
            gallery: [],
          },
          {
            id: 3,
            name: "Official Other Company",
            info: "Existing introduction",
            color: "#237766",
            logo: "assets/company3.png",
            description: "Existing other description",
            gallery: [
              {
                url: "assets/example.jpg",
                tag: "Team",
                caption: "Existing gallery caption",
                credit: "Preserve existing credit",
              },
            ],
          },
        ],
      }),
    ],
  );
  const admins = {
    F: { admin_id: "F", role: "FOUNDER" },
    E: {
      admin_id: "E",
      role: "Companies Admin",
      deployment: { permissions: ["companies:edit"] },
    },
    M: {
      admin_id: "M",
      role: "Companies Admin",
      deployment: { permissions: ["companies:manage"] },
    },
    N: {
      admin_id: "N",
      role: "Finance Admin",
      deployment: { permissions: ["finances:manage"] },
    },
  };
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  const getAdmin = async (req) => admins[req.get("x-admin")] || null;
  const store = installPitstopStore(app, {
    query,
    withTransaction,
    getAdmin,
    getCookie: () => null,
    key: randomBytes(32).toString("base64"),
    secure: false,
  });
  installCompanySites(app, {
    query,
    withTransaction,
    getAdmin,
    getStaff: async (req) =>
      req.get("x-staff") === "local"
        ? { id: "LOCAL", company_id: companyId, line: "MANAGEMENT" }
        : req.get("x-staff") === "accounting"
          ? { id: "ACCOUNTING", company_id: companyId, line: "ACCOUNTING" }
          : null,
    ensurePitstop: store.ensureSchema,
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const origin = "http://127.0.0.1:" + server.address().port;
  const req = (path, body, admin, local) =>
    fetch(origin + "/api/company-sites" + path, {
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
  let gpg, other, imageUrl;
  try {
    await t.test(
      "Only authorised site editors and assigned company Management can open website settings",
      async () => {
        assert.equal((await req("")).status, 401);
        assert.equal((await req("", null, "N")).status, 403);
        assert.equal((await req("", null, null, "accounting")).status, 401);
        assert.equal((await json("", null, "F")).companies.length, 2);
        assert.deepEqual(
          (await json("", null, null, "local")).companies.map((c) => c.id),
          ["3"],
        );
        assert.equal((await req("/2", null, null, "local")).status, 403);
        gpg = await json("/2", null, "E");
        other = await json("/3", null, null, "local");
        assert.equal(other.company.description, "Existing other description");
      },
    );
    await t.test("Independent contacts save publishes all fields, preserves website content and enforces scope", async () => {
      const contacts = {phone:"+263770000003",email:"gpg@example.test, bookings@example.test",whatsapp:"+263770000004",address:"Fixture address",hours:"Weekdays"};
      assert.equal((await req("/2/contacts",{version:gpg.version,contacts},null,"local")).status,403);
      assert.equal((await req("/2/contacts",{version:gpg.version,contacts},null,"accounting")).status,401);
      assert.equal((await req("/2/contacts",{version:gpg.version,contacts:{...contacts,email:"invalid"}},"E")).status,400);
      const invalidEmail = await (await req("/2/contacts", {version:gpg.version,contacts:{...contacts,email:"not-an-email"}}, "E")).json();
      assert.match(invalidEmail.error, /company email/);
      assert.equal(invalidEmail.error.includes("not-an-email"), false);
      assert.equal((await req("/2/contacts", {version:gpg.version,contacts:{...contacts,email:Array.from({length:11},(_,i)=>`email${i}@example.test`).join(", ")}}, "E")).status,400);
      const before = (await query("SELECT data FROM pitstop_settings WHERE id=1")).rows[0].data;
      await json("/2/contacts",{version:gpg.version,contacts},"E");
      assert.equal((await req("/2/contacts",{version:gpg.version,contacts},"E")).status,409);
      const published = await (await fetch(origin+"/api/public/company-sites/2")).json();
      for (const [key,value] of Object.entries(contacts)) assert.equal(published.settings[key],value);
      const after = (await query("SELECT data FROM pitstop_settings WHERE id=1")).rows[0].data;
      for (const key of Object.keys(before).filter(k=>!["phone","address","hours"].includes(k))) assert.deepEqual(after[key],before[key]);
      const refreshed = await json("/2",null,"E");
      assert.deepEqual(refreshed.company.gallery,gpg.company.gallery);
      gpg=refreshed;
      // Clearing a published contact must also clear the GPG storefront source.
      await json("/2/contacts",{version:gpg.version,contacts:{...contacts,phone:"",address:"",hours:""}},"E");
      const cleared=await (await fetch(origin+"/api/public/company-sites/2")).json();
      assert.equal(cleared.settings.phone,"");
      assert.equal(cleared.settings.address,"");
      gpg=await json("/2",null,"E");
    });
    await t.test(
      "Every company can edit common branding, welcome media, services and contacts",
      async () => {
        const company = structuredClone(other.company);
        company.siteSettings.welcomeTitle = "Our company welcome";
        company.siteSettings.welcomeText = "A genuine company introduction";
        company.siteSettings.offerIntro = "Services offered by the company";
        company.siteSettings.offerSections = [
          { title: "Services", text: "Published service information" },
        ];
        company.siteSettings.welcomeMedia = [
          {
            type: "image",
            src: "assets/example.jpg",
            caption: "Company image",
          },
          {
            type: "video",
            src: "https://media.example.test/company.mp4",
            caption: "Company video",
          },
        ];
        company.siteSettings.phone = "+263770000001";
        company.siteSettings.email = "company@isolated.test";
        await json("/3", { version: other.version, company }, null, "local");
        const data = await (
          await fetch(origin + "/api/public/company-sites/3")
        ).json();
        assert.equal(data.settings.welcomeTitle, "Our company welcome");
        assert.equal(data.settings.offerSections.length, 1);
        assert.equal(data.settings.welcomeMedia.length, 2);
        assert.equal(data.settings.open, undefined);
        const cfg = (await query("SELECT config_value FROM configuration"))
          .rows[0].config_value;
        assert.equal(cfg.contact.email, "trust@isolated.test");
        assert.equal(
          cfg.companies[1].gallery[0].credit,
          "Preserve existing credit",
        );
        assert.equal(cfg.companies[0].profit, 123);
      },
    );
    await t.test(
      "GPG website edits update existing public storefront sources without changing financial or delivery controls",
      async () => {
        const before = (
          await query("SELECT data FROM pitstop_settings WHERE id=1")
        ).rows[0].data;
        const company = structuredClone(gpg.company);
        company.siteSettings.offerIntro = "Updated GPG introduction";
        company.siteSettings.phone = "+263770000002";
        await json("/2", { version: gpg.version, company }, "E");
        const after = (
          await query("SELECT data FROM pitstop_settings WHERE id=1")
        ).rows[0].data;
        for (const key of ["open", "currency", "zones", "deliveryNote"])
          assert.deepEqual(after[key], before[key]);
        assert.equal(after.offerIntro, "Updated GPG introduction");
        assert.equal(after.phone, "+263770000002");
        assert.equal(
          (await (await fetch(origin + "/api/pitstop/public")).json()).settings
            .offerIntro,
          "Updated GPG introduction",
        );
        assert.equal(
          (await json("/3", null, "F")).company.siteSettings.welcomeTitle,
          "Our company welcome",
        );
      },
    );
    await t.test(
      "Stale saves, wrong-company writes and attempts to change trading switches are rejected",
      async () => {
        assert.equal(
          (await req("/2", { version: gpg.version, company: gpg.company }, "F"))
            .status,
          409,
        );
        assert.equal(
          (
            await req(
              "/2",
              { version: gpg.version, company: gpg.company },
              null,
              "local",
            )
          ).status,
          403,
        );
        const fresh = await json("/2", null, "F");
        const bad = structuredClone(fresh.company);
        bad.siteSettings.open = true;
        assert.equal(
          (await req("/2", { version: fresh.version, company: bad }, "F"))
            .status,
          400,
        );
        const blank = structuredClone(fresh.company);
        blank.siteSettings.featureImage = "";
        assert.equal(
          (await req("/2", { version: fresh.version, company: blank }, "F"))
            .status,
          400,
        );
      },
    );
    await t.test(
      "Uploads decode and re-encode real images, use durable server storage and render publicly",
      async () => {
        const png = await sharp({
          create: { width: 64, height: 64, channels: 3, background: "#f6a321" },
        })
          .png()
          .toBuffer();
        const body = new FormData();
        body.append(
          "image",
          new Blob([png], { type: "image/png" }),
          "company.png",
        );
        const r = await fetch(origin + "/api/company-sites/2/images", {
          method: "POST",
          headers: { "x-admin": "E" },
          body,
        });
        assert.equal(r.status, 200);
        imageUrl = (await r.json()).url;
        const image = await fetch(origin + imageUrl);
        assert.match(image.headers.get("content-type"), /image\/webp/);
        assert.equal(
          (await sharp(Buffer.from(await image.arrayBuffer())).metadata())
            .format,
          "webp",
        );
        const row = (await query("SELECT * FROM company_site_images")).rows[0];
        assert.equal(row.company_public_id, "2");
        assert.equal(row.created_by, "E");
        const invalid = new FormData();
        invalid.append(
          "image",
          new Blob(["<svg></svg>"], { type: "image/svg+xml" }),
          "invalid.svg",
        );
        assert.equal(
          (
            await fetch(origin + "/api/company-sites/2/images", {
              method: "POST",
              headers: { "x-admin": "E" },
              body: invalid,
            })
          ).status,
          400,
        );
      },
    );
    await t.test(
      "Uploaded images are compatible with existing GPG trading settings validation",
      async () => {
        const current = await json("/2", null, "F");
        const company = structuredClone(current.company);
        company.logo = imageUrl;
        company.siteSettings.featureImage = imageUrl;
        company.siteSettings.welcomeMedia = [
          { type: "image", src: imageUrl, caption: "Uploaded company photo" },
        ];
        await json("/2", { version: current.version, company }, "F");
        const response = await fetch(origin + "/api/pitstop/manage", {
          headers: { "x-admin": "F" },
        });
        const settings = await response.json();
        assert.equal(settings.settings.restaurantImage, imageUrl);
        const save = await fetch(origin + "/api/pitstop/manage/settings", {
          method: "POST",
          headers: { "x-admin": "F", "Content-Type": "application/json" },
          body: JSON.stringify({
            version: settings.version,
            settings: settings.settings,
          }),
        });
        assert.equal(save.status, 200);
      },
    );
    await t.test(
      "Audit failure rolls back both public configuration and GPG-specific site content",
      async () => {
        const fresh = await json("/2", null, "F"),
          company = structuredClone(fresh.company);
        company.description = "Must roll back";
        company.siteSettings.offerIntro = "Must roll back";
        await db.exec(
          "CREATE FUNCTION fail_company_site_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Isolated audit failure'; END $$;CREATE TRIGGER fail_company_site BEFORE INSERT ON company_site_audit FOR EACH ROW EXECUTE FUNCTION fail_company_site_audit();",
        );
        try {
          assert.equal(
            (await req("/2", { version: fresh.version, company }, "F")).status,
            503,
          );
        } finally {
          await db.exec(
            "DROP TRIGGER fail_company_site ON company_site_audit;",
          );
        }
        const after = await json("/2", null, "F");
        assert.notEqual(after.company.description, "Must roll back");
        assert.notEqual(
          after.company.siteSettings.offerIntro,
          "Must roll back",
        );
        assert.equal(after.version, fresh.version);
      },
    );
    await t.test(
      "Cross-origin saves and unsafe source strings are rejected",
      async () => {
        const fresh = await json("/3", null, "F"),
          company = structuredClone(fresh.company);
        company.banner = "javascript:alert(1)";
        assert.equal(
          (await req("/3", { version: fresh.version, company }, "F")).status,
          400,
        );
        const r = await fetch(origin + "/api/company-sites/3", {
          method: "POST",
          headers: {
            "x-admin": "F",
            "Content-Type": "application/json",
            origin: "https://untrusted.invalid",
          },
          body: JSON.stringify({
            version: fresh.version,
            company: fresh.company,
          }),
        });
        assert.equal(r.status, 403);
      },
    );
  } finally {
    await new Promise((r) => server.close(r));
    await db.close();
  }
});
