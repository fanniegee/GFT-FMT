import { randomUUID, createHash } from "node:crypto";
import multer from "multer";
import sharp from "sharp";
import { z } from "zod";

const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const plain = (min = 0, max = 1500) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((v) => !/[<>]/.test(v));
const safeSource = (v) =>
  !/[<>"'\r\n]/.test(v) &&
  !v.includes("..") &&
  (/^(?:\.?\/)?assets\/[a-zA-Z0-9_./ %()-]+$/i.test(v) ||
    (/^https:\/\//.test(v) && z.string().url().safeParse(v).success) ||
    /^\/api\/(?:company-site-images|pitstop\/images)\/[a-f0-9-]{36}$/i.test(v));
const image = z
  .string()
  .max(750000)
  .refine(
    (v) =>
      !v ||
      safeSource(v) ||
      /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v),
  );
const media = z
  .object({
    type: z.enum(["image", "video"]),
    src: z.string().max(2000).refine(safeSource),
    caption: plain(0, 160),
  })
  .strict();
const website = z
  .object({
    welcomeTitle: plain(0, 200),
    welcomeText: plain(0, 2000),
    offerIntro: plain(0, 1500),
    offerSections: z
      .array(z.object({ title: plain(2, 100), text: plain(2, 1000) }).strict())
      .max(12),
    welcomeMedia: z.array(media).max(20),
    phone: plain(0, 60),
    email: z
      .string()
      .trim()
      .max(2600)
      .refine((v) => {
        if (!v) return true;
        const emails = v.split(",").map(value => value.trim());
        return emails.length <= 10 && emails.every(value => value.length <= 254 && z.string().email().safeParse(value).success);
      }),
    whatsapp: z
      .string()
      .trim()
      .max(40)
      .regex(/^[+\d ()-]*$/),
    address: plain(0, 300),
    hours: plain(0, 200),
    featureImage: image,
    deliveryImage: image,
    stayImage: image,
    stayRoomImage: image,
    stayLoungeImage: image,
  })
  .strict();
const cardInput = z
  .object({
    name: plain(2, 180),
    info: plain(0, 300),
    description: plain(0, 4000),
    color: z.string().regex(/^#[a-fA-F0-9]{6}$/),
    logo: image,
    banner: image,
    gallery: z
      .array(
        z
          .object({
            url: image.refine(Boolean),
            tag: plain(0, 100),
            caption: plain(0, 300),
          })
          .strict(),
      )
      .max(100),
    siteSettings: website,
  })
  .strict();
const pitstopKeys = [
  "offerIntro",
  "offerSections",
  "welcomeMedia",
  "phone",
  "address",
  "hours",
  "deliveryImage",
  "stayImage",
  "stayRoomImage",
  "stayLoungeImage",
];
const token = (card, version) =>
  createHash("sha256")
    .update(JSON.stringify(card) + ":" + (version ?? ""))
    .digest("hex");

export function installCompanySites(
  app,
  { query, withTransaction, getAdmin, getStaff, ensurePitstop },
) {
  const base = "/api/company-sites",
    upload = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 0 },
    });
  let ready;
  const audit = (c, id, actor, action, details = {}) =>
    c.query(
      "INSERT INTO company_site_audit VALUES($1,$2,$3,$4,$5::jsonb,NOW())",
      [randomUUID(), id, actor, action, JSON.stringify(details)],
    );
  const ensure = () =>
    (ready ??= withTransaction((c) =>
      c.query(
        `CREATE TABLE IF NOT EXISTS company_site_images(id UUID PRIMARY KEY,company_public_id TEXT NOT NULL,mime TEXT NOT NULL,data BYTEA NOT NULL,created_by TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());CREATE TABLE IF NOT EXISTS company_site_audit(id UUID PRIMARY KEY,company_public_id TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,details JSONB NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());`,
      ),
    ).catch((e) => {
      ready = undefined;
      throw e;
    }));
  const idSchema = z.string().regex(/^[A-Za-z0-9-]{1,60}$/);
  async function authority(req, id) {
    const admin = await getAdmin(req);
    if (admin) {
      if (
        String(admin.role).toUpperCase() !== "FOUNDER" &&
        !admin.deployment?.permissions?.some((p) =>
          ["companies:manage", "companies:edit"].includes(p),
        )
      )
        fail(403, "Company website editing permission required.");
      return {
        actor: admin.admin_id,
        central: true,
        founder: String(admin.role).toUpperCase() === "FOUNDER",
      };
    }
    const staff = await getStaff(req);
    if (!staff || staff.line !== "MANAGEMENT")
      fail(401, "Sign in as an authorised company website editor.");
    const row = (
      await query(
        "SELECT details->>'publicCompanyId' AS public_id FROM companies WHERE company_id=$1 AND UPPER(status)='ACTIVE'",
        [staff.company_id],
      )
    ).rows[0];
    if (!row?.public_id || (id && row.public_id !== id))
      fail(403, "This website belongs to another company or is not linked.");
    return { actor: String(staff.id), central: false, id: row.public_id };
  }
  async function config(c = query) {
    const result = await c(
      "SELECT config_value FROM configuration WHERE config_key='public_site'",
    );
    const cfg = result.rows[0]?.config_value;
    if (!cfg || !Array.isArray(cfg.companies))
      fail(404, "Official company catalogue unavailable.");
    return cfg;
  }
  function find(cfg, id) {
    const card = cfg.companies.find((v) => String(v.id) === id);
    if (!card) fail(404, "Company not found in the official catalogue.");
    return card;
  }
  async function publicData(card) {
    const id = String(card.id);
    let p = null;
    if (id === "2") {
      await ensurePitstop();
      p = (await query("SELECT data,version FROM pitstop_settings WHERE id=1"))
        .rows[0];
    }
    const s = card.siteSettings || {},
      source = p?.data || s;
    const settings = {
      welcomeTitle: s.welcomeTitle || "",
      welcomeText: s.welcomeText || "",
      offerIntro: source.offerIntro ?? card.description ?? card.info ?? "",
      offerSections: source.offerSections || [],
      welcomeMedia: source.welcomeMedia || [],
      phone: source.phone || s.phone || "",
      email: s.email || "",
      whatsapp: s.whatsapp || "",
      address: source.address || s.address || "",
      hours: source.hours || s.hours || "",
      featureImage: p?.data.restaurantImage || s.featureImage || "",
      deliveryImage: source.deliveryImage || "",
      stayImage: source.stayImage || "",
      stayRoomImage: source.stayRoomImage || "",
      stayLoungeImage: source.stayLoungeImage || "",
    };
    return {
      settings,
      pitstopVersion: p?.version,
      version: token(card, p?.version),
      configured: id === "2" || Boolean(card.siteSettings),
    };
  }
  function route(method, path, fn, multipart = false) {
    app[method](base + path, async (req, res) => {
      res.set("Cache-Control", "no-store");
      try {
        if (method !== "get") {
          const origin = req.get("origin");
          if (origin && new URL(origin).host !== req.get("host"))
            fail(403, "Use the company settings website.");
          if (!multipart && !req.is("application/json"))
            fail(415, "Send JSON.");
        }
        await ensure();
        res.json({ ok: true, ...(await fn(req, res)) });
      } catch (e) {
        if (!e.status && !(e instanceof z.ZodError))
          console.error("Company website settings failed", e.code || e.name);
        res
          .status(
            e instanceof z.ZodError
              ? 400
              : e.status || (e.code === "LIMIT_FILE_SIZE" && 413) || 503,
          )
          .json({
            ok: false,
            error:
              e instanceof z.ZodError
                ? "Not saved. Check " + e.issues.map((issue) => {
                    const labels = {phone:"company phone",email:"company emails (use valid addresses separated by commas, up to 10)",whatsapp:"company WhatsApp (use a phone number, not a web link)",address:"company address",hours:"opening hours",name:"company name",info:"short introduction",description:"company description",color:"brand colour",logo:"logo image address",banner:"banner image address",gallery:"gallery",welcomeMedia:"welcome media",offerSections:"service sections",version:"saved version (reload settings before trying again)"};
                    return issue.path.filter(k => !["company","siteSettings","contacts"].includes(k)).map(k => labels[k] || (typeof k === "number" ? "item " + (k + 1) : k)).join(" → ") || "the submitted fields";
                  }).filter((value,index,all) => all.indexOf(value) === index).slice(0,4).join("; ") + "."
                : e.status
                  ? e.message
                  : e.code === "LIMIT_FILE_SIZE"
                    ? "Use an image smaller than 10 MB."
                    : "Company website settings are temporarily unavailable.",
          });
      }
    });
  }
  route("get", "", async (req) => {
    const a = await authority(req);
    const cfg = await config();
    return {
      central: a.central,
      founder: Boolean(a.founder),
      companies: cfg.companies
        .filter((c) => a.central || String(c.id) === a.id)
        .map((c) => ({ id: String(c.id), name: c.name })),
    };
  });
  route("get", "/:id", async (req) => {
    const id = idSchema.parse(req.params.id);
    await authority(req, id);
    const card = find(await config(), id),
      data = await publicData(card);
    return {
      company: {
        name: card.name,
        info: card.info || "",
        description: card.description || "",
        color: card.color || "#ad681b",
        logo: card.logo || "",
        banner: card.banner || "",
        gallery: (card.gallery || []).map((g) => ({
          url: g.url,
          tag: g.tag || "",
          caption: g.caption || "",
        })),
        siteSettings: data.settings,
      },
      version: data.version,
    };
  });
  route("post", "/:id/contacts", async (req) => {
    const id = idSchema.parse(req.params.id), a = await authority(req, id);
    const input = z.object({
      version: z.string().length(64),
      contacts: website.pick({phone:true,email:true,whatsapp:true,address:true,hours:true}),
    }).strict().parse(req.body);
    if (id === "2") await ensurePitstop();
    await withTransaction(async (c) => {
      const cfg = (await c.query("SELECT config_value FROM configuration WHERE config_key='public_site' FOR UPDATE")).rows[0]?.config_value;
      const card = find(cfg || {companies:[]}, id);
      const p = id === "2" ? (await c.query("SELECT data,version FROM pitstop_settings WHERE id=1 FOR UPDATE")).rows[0] : null;
      if (token(card, p?.version) !== input.version) fail(409, "This company changed. Reload before saving.");
      card.siteSettings = {...card.siteSettings, ...input.contacts};
      if (p) {
        const data = {...p.data};
        for (const key of ["phone","address","hours"]) data[key] = input.contacts[key];
        await c.query("UPDATE pitstop_settings SET data=$1::jsonb,version=version+1 WHERE id=1", [JSON.stringify(data)]);
      }
      await c.query("UPDATE configuration SET config_value=$1::jsonb,version=version+1,updated_at=NOW() WHERE config_key='public_site'", [JSON.stringify(cfg)]);
      await audit(c, id, a.actor, "COMPANY_CONTACTS_UPDATED");
    });
    return {};
  });
  route("post", "/:id", async (req) => {
    const id = idSchema.parse(req.params.id),
      a = await authority(req, id),
      input = z
        .object({ version: z.string().length(64), company: cardInput })
        .strict()
        .parse(req.body);
    if (id === "2") {
      if (
        [
          "featureImage",
          "deliveryImage",
          "stayImage",
          "stayRoomImage",
          "stayLoungeImage",
        ].some((k) => !input.company.siteSettings[k])
      )
        fail(400, "Keep GPG feature, delivery and BnB images assigned.");
      await ensurePitstop();
    }
    await withTransaction(async (c) => {
      const cfg = (
        await c.query(
          "SELECT config_value FROM configuration WHERE config_key='public_site' FOR UPDATE",
        )
      ).rows[0]?.config_value;
      const card = find(cfg || { companies: [] }, id);
      const p =
        id === "2"
          ? (
              await c.query(
                "SELECT data,version FROM pitstop_settings WHERE id=1 FOR UPDATE",
              )
            ).rows[0]
          : null;
      if (token(card, p?.version) !== input.version)
        fail(409, "This company changed. Reload before saving.");
      input.company.gallery = input.company.gallery.map((g) => ({
        ...card.gallery?.find((old) => old.url === g.url),
        ...g,
      }));
      input.company.siteSettings = {
        ...card.siteSettings,
        ...input.company.siteSettings,
      };
      Object.assign(card, input.company);
      if (p) {
        const data = { ...p.data };
        for (const key of pitstopKeys)
          data[key] = input.company.siteSettings[key];
        data.restaurantImage = input.company.siteSettings.featureImage;
        await c.query(
          "UPDATE pitstop_settings SET data=$1::jsonb,version=version+1 WHERE id=1",
          [JSON.stringify(data)],
        );
      }
      await c.query(
        "UPDATE configuration SET config_value=$1::jsonb,version=version+1,updated_at=NOW() WHERE config_key='public_site'",
        [JSON.stringify(cfg)],
      );
      await audit(c, id, a.actor, "COMPANY_WEBSITE_UPDATED");
    });
    return {};
  });
  route(
    "post",
    "/:id/images",
    async (req) => {
      const id = idSchema.parse(req.params.id),
        a = await authority(req, id);
      find(await config(), id);
      await new Promise((resolve, reject) =>
        upload.single("image")(req, {}, (e) => (e ? reject(e) : resolve())),
      );
      if (!req.file) fail(400, "Choose a JPEG, PNG or WebP image.");
      let bytes;
      try {
        const source = sharp(req.file.buffer, { limitInputPixels: 24000000 });
        const metadata = await source.metadata();
        if (!["jpeg", "png", "webp"].includes(metadata.format))
          fail(400, "Choose a JPEG, PNG or WebP image.");
        bytes = await source
          .rotate()
          .resize({
            width: 1920,
            height: 1920,
            fit: "inside",
            withoutEnlargement: true,
          })
          .webp({ quality: 88 })
          .toBuffer();
      } catch (e) {
        if (e.status) throw e;
        fail(400, "This image could not be decoded safely.");
      }
      if (bytes.length > 2 * 1024 * 1024) fail(413, "Choose a smaller image.");
      const imageId = randomUUID();
      await withTransaction(async (c) => {
        await c.query(
          "INSERT INTO company_site_images(id,company_public_id,mime,data,created_by) VALUES($1,$2,'image/webp',$3,$4)",
          [imageId, id, bytes, a.actor],
        );
        await audit(c, id, a.actor, "COMPANY_WEBSITE_IMAGE_UPLOADED", {
          imageId,
        });
      });
      return { url: "/api/company-site-images/" + imageId };
    },
    true,
  );
  app.get("/api/company-site-images/:imageId", async (req, res) => {
    try {
      await ensure();
      const id = z.string().uuid().parse(req.params.imageId);
      const row = (
        await query(
          "SELECT company_public_id,mime,data FROM company_site_images WHERE id=$1",
          [id],
        )
      ).rows[0];
      if (!row) return res.sendStatus(404);
      find(await config(), row.company_public_id);
      res
        .set("Cache-Control", "public,max-age=86400")
        .type(row.mime)
        .send(Buffer.from(row.data));
    } catch {
      return res.sendStatus(404);
    }
  });
  app.get("/api/public/company-sites/:id", async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const id = idSchema.parse(req.params.id),
        card = find(await config(), id);
      const data = await publicData(card);
      res.json({
        ok: true,
        configured: data.configured,
        settings: data.settings,
        identity:{name:card.name,logo:card.logo||"",banner:card.banner||"",color:card.color||""}
      });
    } catch (e) {
      res
        .status(e.status || 503)
        .json({ ok: false, error: "Company website information unavailable." });
    }
  });
  return { ensureSchema: ensure };
}
