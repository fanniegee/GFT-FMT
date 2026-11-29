import { pitstopShowcaseDefaults } from "./pitstop-showcase-defaults.js";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import sharp from "sharp";
import { createPitstopOnlinePayments } from "./pitstop-online-payments.js";
import { createVault } from "./gpts-money-security.js";

const hash = (s) => createHash("sha256").update(s).digest("hex");
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const money = z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/);
export const minor = (s) => {
  const [a, b = ""] = money.parse(s).split(".");
  return BigInt(a) * 100n + BigInt(b.padEnd(2, "0"));
};
const decimal = (n) => `${n / 100n}.${String(n % 100n).padStart(2, "0")}`;
const image = z
  .string()
  .regex(
    /^(?:\/api\/(?:pitstop\/images|company-site-images)\/[a-f0-9-]{36}|assets\/[a-zA-Z0-9_./-]+\.(?:svg|png|jpg|jpeg|webp))$/,
  )
  .refine((s) => !s.includes(".."));
const productInput = z
  .object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(1000),
    category: z.enum(["MEALS", "DRINKS", "PANTRY"]),
    price: money.nullable(),
    image,
    available: z.boolean(),
  })
  .strict();
const settingsInput = z
  .object({
    offerIntro: z.string().trim().max(1500).optional(),
    offerSections: z
      .array(
        z
          .object({
            title: z.string().trim().min(2).max(100),
            text: z.string().trim().min(2).max(1000),
          })
          .strict(),
      )
      .max(12)
      .optional(),
    welcomeMedia: z
      .array(
        z
          .object({
            type: z.enum(["image", "video"]),
            src: z
              .string()
              .max(2000)
              .refine(
                (value) =>
                  (/^(?:assets\/[a-zA-Z0-9_./-]+\.(?:jpg|jpeg|png|webp|mp4|webm)|\/api\/(?:pitstop\/images|company-site-images)\/[a-f0-9-]{36})$/.test(
                    value,
                  ) &&
                    !value.includes("..")) ||
                  (/^https:\/\//.test(value) &&
                    z.string().url().safeParse(value).success),
              ),
            caption: z.string().trim().max(160),
          })
          .strict(),
      )
      .max(20)
      .optional(),
    open: z.boolean(),
    currency: z.enum(["USD", "ZWG", "ZAR"]),
    phone: z.string().trim().max(60),
    address: z.string().trim().max(300),
    hours: z.string().trim().max(200),
    deliveryNote: z.string().trim().max(500),
    restaurantImage: image,
    deliveryImage: image,
    stayImage: image,
    stayRoomImage: image,
    stayLoungeImage: image,
    zones: z
      .array(
        z
          .object({
            id: z.string().uuid(),
            name: z.string().trim().min(2).max(100),
            fee: money,
            minimum: money,
            active: z.boolean(),
          })
          .strict(),
      )
      .max(30),
  })
  .strict();
const basketInput = z
  .object({
    zoneId: z.string().uuid(),
    items: z
      .array(
        z
          .object({
            id: z.string().uuid(),
            quantity: z.number().int().min(1).max(20),
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict();
const contact = z
  .object({
    name: z.string().trim().min(2).max(120),
    phone: z
      .string()
      .trim()
      .min(7)
      .max(40)
      .regex(/^[+\d ()-]+$/),
    address: z.string().trim().min(8).max(500),
    notes: z.string().trim().max(500),
  })
  .strict();
const orderInput = basketInput
  .extend({
    requestId: z.string().uuid(),
    quoteHash: z.string().regex(/^[a-f0-9]{64}$/),
    contact,
    paymentMethod: z.enum(["PAY_ON_DELIVERY", "ONLINE"]),
    acknowledge: z.literal(true),
  })
  .strict();
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(s + "T00:00:00Z");
    return !isNaN(d) && d.toISOString().slice(0, 10) === s;
  });

export function installPitstopStore(
  app,
  {
    query,
    withTransaction,
    getAdmin,
    getCompanyManager,
    getCookie,
    key = process.env.PITSTOP_DATA_KEY,
    providers,
    secure = process.env.NODE_ENV === "production",
  },
) {
  const vault = createVault({
    key: key || "",
    keyId: process.env.PITSTOP_ACTIVE_KEY_ID || "v1",
    oldKeys: process.env.PITSTOP_RETIRED_DATA_KEYS || "{}",
  });
  let ready;
  const cookie = "pitstop_customer";
  function ensureSchema() {
    return (ready ??= withTransaction(async (c) => {
      await c.query(
        "SELECT pg_advisory_xact_lock(hashtext('pitstop-store-v1'))",
      );
      await c.query(`CREATE TABLE IF NOT EXISTS pitstop_settings(id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL DEFAULT 1, data JSONB NOT NULL);
  CREATE TABLE IF NOT EXISTS pitstop_products(id UUID PRIMARY KEY,name TEXT NOT NULL,description TEXT NOT NULL,category TEXT NOT NULL CHECK(category IN('MEALS','DRINKS','PANTRY')),price NUMERIC(12,2) CHECK(price>0),image TEXT NOT NULL,available BOOLEAN NOT NULL DEFAULT FALSE,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
  CREATE TABLE IF NOT EXISTS pitstop_managers(admin_id TEXT PRIMARY KEY,granted_by TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
  CREATE TABLE IF NOT EXISTS pitstop_images(id UUID PRIMARY KEY,data BYTEA NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
  CREATE TABLE IF NOT EXISTS pitstop_orders(id UUID PRIMARY KEY,owner_hash TEXT NOT NULL,request_id UUID NOT NULL,payload_hash TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN('RECEIVED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED')),currency CHAR(3) NOT NULL,subtotal NUMERIC(12,2) NOT NULL,delivery NUMERIC(12,2) NOT NULL,total NUMERIC(12,2) NOT NULL,items JSONB NOT NULL,zone JSONB NOT NULL,contact BYTEA NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(owner_hash,request_id));
  ALTER TABLE pitstop_orders ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT 'PAY_ON_DELIVERY' CHECK(payment_method IN('PAY_ON_DELIVERY','ONLINE'));
  ALTER TABLE pitstop_orders ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'COD_DUE' CHECK(payment_status IN('COD_DUE','PENDING','PAID','FAILED','REFUNDED'));
  ALTER TABLE pitstop_orders ADD COLUMN IF NOT EXISTS provider TEXT;
  CREATE TABLE IF NOT EXISTS pitstop_payment_events(id UUID PRIMARY KEY,provider TEXT NOT NULL,event_id TEXT NOT NULL,order_id UUID NOT NULL REFERENCES pitstop_orders,reference TEXT NOT NULL,event_type TEXT NOT NULL,amount NUMERIC(12,2) NOT NULL,currency CHAR(3) NOT NULL,payload_hash TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(provider,event_id),UNIQUE(provider,reference,event_type));
  CREATE TABLE IF NOT EXISTS pitstop_stays(id UUID PRIMARY KEY,owner_hash TEXT NOT NULL,request_id UUID NOT NULL,payload_hash TEXT NOT NULL,arrival DATE NOT NULL,departure DATE NOT NULL,guests INTEGER NOT NULL CHECK(guests BETWEEN 1 AND 20),status TEXT NOT NULL CHECK(status IN('ENQUIRY','CONTACTED','CLOSED')),contact BYTEA NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(owner_hash,request_id));
  CREATE TABLE IF NOT EXISTS pitstop_audit(id UUID PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,subject TEXT NOT NULL,details JSONB NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
  CREATE OR REPLACE FUNCTION pitstop_audit_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Pitstop audit history is permanent'; END $$;
  DROP TRIGGER IF EXISTS pitstop_audit_guard ON pitstop_audit;
  CREATE TRIGGER pitstop_audit_guard BEFORE UPDATE OR DELETE OR TRUNCATE ON pitstop_audit FOR EACH STATEMENT EXECUTE FUNCTION pitstop_audit_immutable();
  DROP TRIGGER IF EXISTS pitstop_payment_history_guard ON pitstop_payment_events;
  CREATE TRIGGER pitstop_payment_history_guard BEFORE UPDATE OR DELETE OR TRUNCATE ON pitstop_payment_events FOR EACH STATEMENT EXECUTE FUNCTION pitstop_audit_immutable();
  CREATE INDEX IF NOT EXISTS pitstop_orders_owner ON pitstop_orders(owner_hash,created_at DESC);
  CREATE TABLE IF NOT EXISTS pitstop_catering(id UUID PRIMARY KEY,owner_hash TEXT NOT NULL,request_id UUID NOT NULL,payload_hash TEXT NOT NULL,event_date DATE NOT NULL,guests INTEGER NOT NULL CHECK(guests BETWEEN 1 AND 5000),status TEXT NOT NULL CHECK(status IN('ENQUIRY','CONTACTED','CLOSED')),contact BYTEA NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(owner_hash,request_id));
  CREATE INDEX IF NOT EXISTS pitstop_catering_owner ON pitstop_catering(owner_hash,created_at DESC);
  CREATE INDEX IF NOT EXISTS pitstop_stays_owner ON pitstop_stays(owner_hash,created_at DESC);`);
      await c.query(
        "INSERT INTO pitstop_settings(id,data) VALUES(1,$1::jsonb) ON CONFLICT DO NOTHING",
        [
          JSON.stringify({
            ...pitstopShowcaseDefaults,
            open: false,
            currency: "USD",
            phone: "",
            address: "",
            hours: "",
            deliveryNote: "",
            restaurantImage: "assets/GPG-Slides/pitstop-dining.jpg",
            deliveryImage: "assets/pitstop-pantry.jpg",
            stayImage: "assets/pitstop-stay.jpg",
            stayRoomImage: "assets/pitstop-bedroom.jpg",
            stayLoungeImage: "assets/pitstop-lounge.jpg",
            zones: [],
          }),
        ],
      );
      for (const [field, value] of Object.entries(pitstopShowcaseDefaults))
        await c.query(
          "UPDATE pitstop_settings SET data=jsonb_set(data,ARRAY[$1],$2::jsonb),version=version+1 WHERE id=1 AND NOT data ? $1",
          [field, JSON.stringify(value)],
        );
      // Replace only shipped illustrations. Uploaded company photography is preserved.
      for (const [field, oldImage, newImage] of [
        [
          "restaurantImage",
          "assets/pitstop-dining.svg",
          "assets/GPG-Slides/pitstop-dining.jpg",
        ],
        [
          "deliveryImage",
          "assets/pitstop-pantry.svg",
          "assets/pitstop-pantry.jpg",
        ],
        ["stayImage", "assets/pitstop-stay.svg", "assets/pitstop-stay.jpg"],
        ["stayRoomImage", "", "assets/pitstop-bedroom.jpg"],
        ["stayLoungeImage", "", "assets/pitstop-lounge.jpg"],
      ])
        await c.query(
          "UPDATE pitstop_settings SET data=jsonb_set(data,ARRAY[$1],to_jsonb($2::text)),version=version+1 WHERE id=1 AND (NOT data ? $1 OR data->>$1=$3)",
          [field, newImage, oldImage],
        );
      for (const name of ["dining", "drinks", "pantry", "stay"])
        await c.query(
          "UPDATE pitstop_products SET image=$1,updated_at=NOW() WHERE image=$2",
          [
            (["dining","drinks"].includes(name)?"assets/GPG-Slides/":"assets/")+"pitstop-"+name+".jpg",
            "assets/pitstop-" + name + ".svg",
          ],
        );
      for (const [name, description, category, img] of [
        [
          "Kitchen favourites",
          "Add your restaurant’s dishes and portion details.",
          "MEALS",
          "assets/GPG-Slides/pitstop-dining.jpg",
        ],
        [
          "Drinks & refreshments",
          "Add the drinks available for delivery.",
          "DRINKS",
          "assets/GPG-Slides/pitstop-drinks.jpg",
        ],
        [
          "From our pastures",
          "Add the products your company offers.",
          "PANTRY",
          "assets/pitstop-pantry.jpg",
        ],
      ]) {
        const h = hash("pitstop-template:" + category).slice(0, 32),
          id = (
            h.slice(0, 12) +
            "4" +
            h.slice(13, 16) +
            "8" +
            h.slice(17)
          ).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5");
        await c.query(
          "INSERT INTO pitstop_products(id,name,description,category,price,image,available) VALUES($1,$2,$3,$4,NULL,$5,FALSE) ON CONFLICT DO NOTHING",
          [id, name, description, category, img],
        );
      }
    }).catch((e) => {
      ready = undefined;
      throw e;
    }));
  }
  const online = createPitstopOnlinePayments({
    app,
    query,
    withTransaction,
    ensureSchema,
    providers,
  });
  const audit = (c, actor, action, subject, details = {}) =>
    c.query(
      "INSERT INTO pitstop_audit(id,actor,action,subject,details) VALUES($1,$2,$3,$4,$5::jsonb)",
      [randomUUID(), actor, action, subject, JSON.stringify(details)],
    );
  const root = (a) =>
    String(a?.role).toUpperCase() === "FOUNDER" ||
    a?.deployment?.permissions?.includes("companies:manage");
  async function authority(req) {
    const a = await getAdmin(req);
    if (!a) {const companyManager=await getCompanyManager?.(req);if(companyManager)return {...companyManager,central:false};fail(401, "Sign in to your Trust Admin or assigned company Management account.");}
    if (root(a)) return { ...a, central: true };
    const result = await query(
      "SELECT admin_id FROM pitstop_managers WHERE admin_id=$1",
      [a.admin_id],
    );
    if (!result.rows.length)
      fail(403, "Pitstop management permission is required.");
    return { ...a, central: false };
  }
  const endpoint = (fn) => async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      if (req.method !== "GET") {
        if (!req.is("application/json")) fail(415, "Send JSON.");
        const origin = req.get("origin");
        if (origin && new URL(origin).host !== req.get("host"))
          fail(403, "Open this action on the company website.");
      }
      await ensureSchema();
      res.json({ ok: true, ...(await fn(req, res)) });
    } catch (e) {
      if (!e.status && !(e instanceof z.ZodError))
        console.error("Pitstop request failed", e.code || e.name);
      res.status(e instanceof z.ZodError ? 400 : e.status || 503).json({
        ok: false,
        error:
          e instanceof z.ZodError
            ? "Check the entered details."
            : e.status
              ? e.message
              : "The store is temporarily unavailable.",
      });
    }
  };
  const owner = (req) => {
    const raw = getCookie(req, cookie);
    return typeof raw === "string" && /^[a-f0-9]{64}$/.test(raw) ? raw : null;
  };
  const setOwner = (res, raw) =>
    res.cookie(cookie, raw, {
      httpOnly: true,
      secure,
      sameSite: "strict",
      path: "/",
      maxAge: 30 * 86400000,
    });
  const limiter = rateLimit({
    windowMs: 15 * 60000,
    limit: 30,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  });
  const settings = async (c = query) => {
    const r = await c("SELECT data,version FROM pitstop_settings WHERE id=1");
    return r.rows[0];
  };
  async function quote(c, input) {
    if (new Set(input.items.map((i) => i.id)).size !== input.items.length)
      fail(400, "Each product must appear once.");
    const s = (
      await c.query(
        "SELECT data,version FROM pitstop_settings WHERE id=1 FOR SHARE",
      )
    ).rows[0];
    if (!s.data.open) fail(409, "Ordering is currently closed.");
    if (!vault.configured())
      fail(503, "Secure customer storage must be configured before ordering.");
    const zone = s.data.zones.find((z) => z.id === input.zoneId && z.active);
    if (!zone) fail(400, "Choose an available delivery area.");
    const products = (
      await c.query(
        "SELECT * FROM pitstop_products WHERE id=ANY($1::uuid[]) ORDER BY id FOR SHARE",
        [input.items.map((i) => i.id)],
      )
    ).rows;
    const items = input.items
      .map((i) => {
        const p = products.find((p) => p.id === i.id);
        if (!p || !p.available || p.price === null)
          fail(409, "A selected product is unavailable.");
        return {
          id: p.id,
          name: p.name,
          quantity: i.quantity,
          price: decimal(minor(String(p.price))),
          lineTotal: decimal(minor(String(p.price)) * BigInt(i.quantity)),
        };
      })
      .sort((a, b) => a.id.localeCompare(b.id));
    const subtotal = items.reduce((v, i) => v + minor(i.lineTotal), 0n);
    if (subtotal < minor(zone.minimum))
      fail(
        400,
        `Minimum order for this area: ${zone.minimum} ${s.data.currency}.`,
      );
    const result = {
      currency: s.data.currency,
      items,
      zone,
      subtotal: decimal(subtotal),
      delivery: decimal(minor(zone.fee)),
      total: decimal(subtotal + minor(zone.fee)),
      paymentMethod: "PAY_ON_DELIVERY",
      settingsVersion: s.version,
    };
    if (minor(result.total) > 999999999999n)
      fail(400, "Order total exceeds the store limit.");
    return { ...result, quoteHash: hash(JSON.stringify(result)) };
  }
  app.get(
    "/api/pitstop/public",
    endpoint(async (req, res) => {
      if (!owner(req)) setOwner(res, randomBytes(32).toString("hex"));
      const s = await settings();
      return {
        onlineAvailable: online.available(),
        settings: { ...s.data, open: s.data.open && vault.configured() },
        products: (
          await query("SELECT * FROM pitstop_products ORDER BY category,name")
        ).rows.filter((p) => p.available && p.price !== null),
      };
    }),
  );
  app.get("/api/pitstop/images/:id", async (req, res) => {
    try {
      await ensureSchema();
      if (!z.string().uuid().safeParse(req.params.id).success)
        return res.sendStatus(404);
      const { rows } = await query(
        "SELECT data FROM pitstop_images WHERE id=$1",
        [req.params.id],
      );
      if (!rows.length) return res.sendStatus(404);
      res
        .set({
          "Cache-Control": "public,max-age=31536000,immutable",
          "X-Content-Type-Options": "nosniff",
        })
        .type("image/jpeg")
        .send(Buffer.from(rows[0].data));
    } catch {
      res.sendStatus(503);
    }
  });
  app.post(
    "/api/pitstop/quote",
    limiter,
    endpoint(async (req) => ({
      quote: await withTransaction((c) =>
        quote(c, basketInput.parse(req.body)),
      ),
    })),
  );
  app.post(
    "/api/pitstop/orders",
    limiter,
    endpoint(async (req, res) => {
      const input = orderInput.parse(req.body),
        raw = owner(req),
        ownerHash = raw
          ? hash(raw)
          : fail(
              401,
              "Allow essential cookies and reload the store before submitting.",
            ),
        payloadHash = hash(JSON.stringify(input));
      const result = await withTransaction(async (c) => {
        await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
          ownerHash + input.requestId,
        ]);
        const existing = (
          await c.query(
            "SELECT id,payload_hash FROM pitstop_orders WHERE owner_hash=$1 AND request_id=$2",
            [ownerHash, input.requestId],
          )
        ).rows[0];
        if (existing) {
          if (existing.payload_hash !== payloadHash)
            fail(409, "This submission reference has different details.");
          return { id: existing.id, repeated: true };
        }
        if (input.paymentMethod === "ONLINE" && !online.available())
          fail(409, "Online payment is not connected. Choose Pay on delivery.");
        const priced = await quote(c, input);
        if (priced.quoteHash !== input.quoteHash)
          fail(409, "Prices or delivery terms changed. Review a new quote.");
        const id = randomUUID();
        await c.query(
          "INSERT INTO pitstop_orders(id,owner_hash,request_id,payload_hash,status,currency,subtotal,delivery,total,items,zone,contact) VALUES($1,$2,$3,$4,'RECEIVED',$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11)",
          [
            id,
            ownerHash,
            input.requestId,
            payloadHash,
            priced.currency,
            priced.subtotal,
            priced.delivery,
            priced.total,
            JSON.stringify(priced.items),
            JSON.stringify(priced.zone),
            vault.seal(input.contact, "pitstop-order:" + id),
          ],
        );
        await c.query(
          "UPDATE pitstop_orders SET payment_method=$1,payment_status=$2,provider=$3 WHERE id=$4",
          [
            input.paymentMethod,
            input.paymentMethod === "ONLINE" ? "PENDING" : "COD_DUE",
            input.paymentMethod === "ONLINE" ? online.provider().id : null,
            id,
          ],
        );
        await audit(c, "CUSTOMER", "ORDER_RECEIVED", id, {
          total: priced.total,
          currency: priced.currency,
          paymentMethod: input.paymentMethod,
        });
        return { id, repeated: false };
      });
      setOwner(res, raw);
      const order = (
        await query("SELECT * FROM pitstop_orders WHERE id=$1", [result.id])
      ).rows[0];
      return { ...result, ...(await online.checkout(order)) };
    }),
  );
  app.get(
    "/api/pitstop/my-orders",
    endpoint(async (req) => {
      const raw = owner(req);
      if (!raw) return { orders: [], stays: [], catering: [] };
      return {
        orders: (
          await query(
            "SELECT id,status,payment_method,payment_status,currency,subtotal,delivery,total,items,zone,created_at FROM pitstop_orders WHERE owner_hash=$1 ORDER BY created_at DESC LIMIT 100",
            [hash(raw)],
          )
        ).rows,
        catering: (await query("SELECT id,event_date,guests,status,created_at FROM pitstop_catering WHERE owner_hash=$1 ORDER BY created_at DESC LIMIT 100",[hash(raw)])).rows,
        stays: (
          await query(
            "SELECT id,arrival,departure,guests,status,created_at FROM pitstop_stays WHERE owner_hash=$1 ORDER BY created_at DESC LIMIT 100",
            [hash(raw)],
          )
        ).rows,
      };
    }),
  );
  app.post(
    "/api/pitstop/stays",
    limiter,
    endpoint(async (req, res) => {
      const input = z
        .object({
          requestId: z.string().uuid(),
          arrival: date,
          departure: date,
          guests: z.number().int().min(1).max(20),
          name: contact.shape.name,
          phone: contact.shape.phone,
          notes: contact.shape.notes,
        })
        .strict()
        .parse(req.body);
      const today = new Date(Date.now() + 2 * 3600000)
        .toISOString()
        .slice(0, 10);
      if (input.arrival < today || input.departure <= input.arrival)
        fail(400, "Choose a valid future stay and departure after arrival.");
      if (!vault.configured())
        fail(
          503,
          "Stay enquiries will open after secure customer storage is configured.",
        );
      const raw = owner(req),
        ownerHash = raw
          ? hash(raw)
          : fail(401, "Allow essential cookies and reload before submitting."),
        payloadHash = hash(JSON.stringify(input));
      const result = await withTransaction(async (c) => {
        await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
          ownerHash + input.requestId,
        ]);
        const existing = (
          await c.query(
            "SELECT id,payload_hash FROM pitstop_stays WHERE owner_hash=$1 AND request_id=$2",
            [ownerHash, input.requestId],
          )
        ).rows[0];
        if (existing) {
          if (existing.payload_hash !== payloadHash)
            fail(409, "Enquiry reference already used.");
          return { id: existing.id };
        }
        const id = randomUUID();
        await c.query(
          "INSERT INTO pitstop_stays(id,owner_hash,request_id,payload_hash,arrival,departure,guests,status,contact) VALUES($1,$2,$3,$4,$5,$6,$7,'ENQUIRY',$8)",
          [
            id,
            ownerHash,
            input.requestId,
            payloadHash,
            input.arrival,
            input.departure,
            input.guests,
            vault.seal(
              { name: input.name, phone: input.phone, notes: input.notes },
              "pitstop-stay:" + id,
            ),
          ],
        );
        await audit(c, "CUSTOMER", "STAY_ENQUIRY", id);
        return { id };
      });
      setOwner(res, raw);
      return result;
    }),
  );
  app.post(
    "/api/pitstop/catering",
    limiter,
    endpoint(async (req, res) => {
      const input = z
        .object({
          requestId: z.string().uuid(),
          eventDate: date,
          venue: z.string().trim().min(5).max(500),
          eventType: z.string().trim().min(2).max(80),
          guests: z.number().int().min(1).max(5000),
          name: contact.shape.name,
          phone: contact.shape.phone,
          notes: contact.shape.notes,
        })
        .strict()
        .parse(req.body);
      const today = new Date(Date.now() + 2 * 3600000)
        .toISOString()
        .slice(0, 10);
      if (input.eventDate < today)
        fail(400, "Choose today or a future event date.");
      if (!vault.configured())
        fail(
          503,
          "Catering enquiries will open after secure customer storage is configured.",
        );
      const raw = owner(req),
        ownerHash = raw
          ? hash(raw)
          : fail(401, "Allow essential cookies and reload before submitting."),
        payloadHash = hash(JSON.stringify(input));
      const result = await withTransaction(async (c) => {
        await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
          ownerHash + input.requestId,
        ]);
        const existing = (
          await c.query(
            "SELECT id,payload_hash FROM pitstop_catering WHERE owner_hash=$1 AND request_id=$2",
            [ownerHash, input.requestId],
          )
        ).rows[0];
        if (existing) {
          if (existing.payload_hash !== payloadHash)
            fail(409, "Enquiry reference already used.");
          return { id: existing.id };
        }
        const id = randomUUID();
        await c.query(
          "INSERT INTO pitstop_catering(id,owner_hash,request_id,payload_hash,event_date,guests,status,contact) VALUES($1,$2,$3,$4,$5,$6,'ENQUIRY',$7)",
          [
            id,
            ownerHash,
            input.requestId,
            payloadHash,
            input.eventDate,
            input.guests,
            vault.seal(
              { name: input.name, phone: input.phone, notes: input.notes, venue: input.venue, eventType: input.eventType },
              "pitstop-catering:" + id,
            ),
          ],
        );
        await audit(c, "CUSTOMER", "CATERING_ENQUIRY", id);
        return { id };
      });
      setOwner(res, raw);
      return result;
    }),
  );
  app.get(
    "/api/pitstop/manage",
    endpoint(async (req) => {
      const actor = await authority(req),
        s = await settings();
      return {
        central: actor.central,
        storageReady: vault.configured(),
        settings: s.data,
        version: s.version,
        products: (
          await query("SELECT * FROM pitstop_products ORDER BY category,name")
        ).rows,
        managers: actor.central
          ? (
              await query(
                "SELECT m.admin_id,a.email,a.name FROM pitstop_managers m LEFT JOIN gft_admin_accounts a ON a.admin_id=m.admin_id ORDER BY m.created_at",
              )
            ).rows
          : [],
      };
    }),
  );
  app.post(
    "/api/pitstop/manage/settings",
    endpoint(async (req) => {
      const a = await authority(req),
        input = z
          .object({ version: z.number().int(), settings: settingsInput })
          .strict()
          .parse(req.body);
      input.settings = { ...(await settings()).data, ...input.settings };
      if (
        input.settings.open &&
        (!vault.configured() ||
          !input.settings.phone ||
          !input.settings.address ||
          !input.settings.zones.some((z) => z.active))
      )
        fail(
          400,
          "Set secure storage, company phone, address and an active delivery area before opening.",
        );
      if (
        new Set(input.settings.zones.map((z) => z.id)).size !==
        input.settings.zones.length
      )
        fail(400, "Delivery area IDs must be unique.");
      await withTransaction(async (c) => {
        const r = await c.query(
          "UPDATE pitstop_settings SET data=$1::jsonb,version=version+1 WHERE id=1 AND version=$2 RETURNING version",
          [JSON.stringify(input.settings), input.version],
        );
        if (!r.rows.length)
          fail(409, "Settings changed. Reload before saving.");
        await audit(c, a.admin_id, "SETTINGS_UPDATED", "2", {
          version: r.rows[0].version,
        });
      });
      return {};
    }),
  );
  app.post(
    "/api/pitstop/manage/products",
    endpoint(async (req) => {
      const a = await authority(req),
        p = productInput.parse(req.body);
      if (p.price !== null && minor(p.price) === 0n)
        fail(400, "Product price must be positive.");
      if (p.available && p.price === null)
        fail(400, "Set a price before publishing.");
      const id = p.id || randomUUID();
      await withTransaction(async (c) => {
        await c.query(
          "INSERT INTO pitstop_products(id,name,description,category,price,image,available) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,description=EXCLUDED.description,category=EXCLUDED.category,price=EXCLUDED.price,image=EXCLUDED.image,available=EXCLUDED.available,updated_at=NOW()",
          [
            id,
            p.name,
            p.description,
            p.category,
            p.price,
            p.image,
            p.available,
          ],
        );
        await audit(c, a.admin_id, "PRODUCT_SAVED", id);
      });
      return { id };
    }),
  );
  app.post(
    "/api/pitstop/manage/managers",
    endpoint(async (req) => {
      const a = await authority(req);
      if (!a.central)
        fail(403, "Central company-management authority is required.");
      const input = z
        .object({ email: z.string().email(), enabled: z.boolean() })
        .strict()
        .parse(req.body);
      await withTransaction(async (c) => {
        const target = (
          await c.query(
            "SELECT admin_id FROM gft_admin_accounts WHERE LOWER(email)=LOWER($1) AND active=TRUE AND UPPER(status)='ACTIVE' FOR SHARE",
            [input.email],
          )
        ).rows[0];
        if (!target)
          fail(
            404,
            "Use an existing active Trust Admin account; invite the manager through Admin invitations first.",
          );
        if (input.enabled)
          await c.query(
            "INSERT INTO pitstop_managers(admin_id,granted_by) VALUES($1,$2) ON CONFLICT DO NOTHING",
            [target.admin_id, a.admin_id],
          );
        else
          await c.query("DELETE FROM pitstop_managers WHERE admin_id=$1", [
            target.admin_id,
          ]);
        await audit(
          c,
          a.admin_id,
          input.enabled ? "MANAGER_GRANTED" : "MANAGER_REVOKED",
          target.admin_id,
        );
      });
      return {};
    }),
  );
  app.post(
    "/api/pitstop/manage/images",
    endpoint(async (req) => {
      const a = await authority(req),
        input = z
          .object({
            data: z
              .string()
              .max(900000)
              .regex(/^[A-Za-z0-9+/=]+$/),
          })
          .strict()
          .parse(req.body);
      const bytes = Buffer.from(input.data, "base64");
      if (bytes.length > 650000) fail(400, "Choose a smaller image.");
      let data;
      try {
        const meta = await sharp(bytes, {
          limitInputPixels: 16000000,
          animated: false,
        }).metadata();
        if (!["jpeg", "png", "webp"].includes(meta.format))
          fail(400, "Choose a JPG, PNG or WebP image.");
        data = await sharp(bytes, {
          limitInputPixels: 16000000,
          animated: false,
        })
          .rotate()
          .resize({
            width: 1600,
            height: 1200,
            fit: "inside",
            withoutEnlargement: true,
          })
          .jpeg({ quality: 85 })
          .toBuffer();
      } catch {
        fail(400, "Choose a valid image.");
      }
      const id = randomUUID();
      await withTransaction(async (c) => {
        await c.query("INSERT INTO pitstop_images(id,data) VALUES($1,$2)", [
          id,
          data,
        ]);
        await audit(c, a.admin_id, "IMAGE_UPLOADED", id);
      });
      return { image: "/api/pitstop/images/" + id };
    }),
  );
  app.get(
    "/api/pitstop/manage/orders",
    endpoint(async (req) => {
      const a = await authority(req);
      return withTransaction(async (c) => {
        const orders = (
            await c.query(
              "SELECT * FROM pitstop_orders ORDER BY created_at DESC LIMIT 200",
            )
          ).rows.map((r) => {
            const { contact, ...rest } = r;
            return {
              ...rest,
              contact: vault.open(contact, "pitstop-order:" + r.id),
            };
          }),
          stays = (
            await c.query(
              "SELECT * FROM pitstop_stays ORDER BY created_at DESC LIMIT 100",
            )
          ).rows.map((r) => {
            const { contact, ...rest } = r;
            return {
              ...rest,
              contact: vault.open(contact, "pitstop-stay:" + r.id),
            };
          });
        await audit(c, a.admin_id, "CUSTOMER_RECORDS_VIEWED", "2", {
          orders: orders.length,
          stays: stays.length,
        });
        const catering=(await c.query("SELECT * FROM pitstop_catering ORDER BY created_at DESC LIMIT 100")).rows.map(({contact,...row})=>({...row,contact:vault.open(contact,'pitstop-catering:'+row.id)}));
        await audit(c,a.admin_id,'CATERING_RECORDS_VIEWED','2',{count:catering.length});
        return { orders, stays, catering };
      });
    }),
  );
  app.post(
    "/api/pitstop/manage/status",
    endpoint(async (req) => {
      const a = await authority(req),
        input = z
          .object({
            kind: z.enum(["ORDER", "STAY", "CATERING"]),
            id: z.string().uuid(),
            from: z.string(),
            to: z.string(),
            reason: z.string().trim().min(2).max(300),
          })
          .strict()
          .parse(req.body);
      const transitions =
        input.kind === "ORDER"
          ? {
              RECEIVED: ["ACCEPTED", "CANCELLED"],
              ACCEPTED: ["PREPARING", "CANCELLED"],
              PREPARING: ["OUT_FOR_DELIVERY", "CANCELLED"],
              OUT_FOR_DELIVERY: ["DELIVERED"],
              DELIVERED: [],
              CANCELLED: [],
            }
          : {
              ENQUIRY: ["CONTACTED", "CLOSED"],
              CONTACTED: ["CLOSED"],
              CLOSED: [],
            };
      if (!transitions[input.from]?.includes(input.to))
        fail(400, "Invalid status transition.");
      await withTransaction(async (c) => {
        const table =
          input.kind === "ORDER" ? "pitstop_orders" : input.kind === "CATERING" ? "pitstop_catering" : "pitstop_stays";
        if (input.kind === "ORDER") {
          const row = (
            await c.query(
              "SELECT payment_method,payment_status FROM pitstop_orders WHERE id=$1 FOR UPDATE",
              [input.id],
            )
          ).rows[0];
          if (
            row?.payment_method === "ONLINE" &&
            ((input.to !== "CANCELLED" && row.payment_status !== "PAID") ||
              (input.to === "CANCELLED" && row.payment_status === "PAID"))
          )
            fail(
              409,
              "Confirm online settlement before fulfillment, or a provider-confirmed refund before cancelling a paid order.",
            );
        }
        const r = await c.query(
          `UPDATE ${table} SET status=$1 WHERE id=$2 AND status=$3 RETURNING id`,
          [input.to, input.id, input.from],
        );
        if (!r.rows.length)
          fail(409, "Status changed. Reload before updating.");
        await audit(c, a.admin_id, "STATUS_CHANGED", input.id, {
          kind: input.kind,
          from: input.from,
          to: input.to,
          reason: input.reason,
        });
      });
      return {};
    }),
  );
  app.get(
    "/api/pitstop/manage/audit",
    endpoint(async (req) => {
      await authority(req);
      return {
        events: (
          await query(
            "SELECT * FROM pitstop_audit ORDER BY created_at DESC LIMIT 200",
          )
        ).rows,
      };
    }),
  );
  return { ensureSchema, vault };
}
