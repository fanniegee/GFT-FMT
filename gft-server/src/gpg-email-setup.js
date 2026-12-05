import { randomUUID } from "node:crypto";
import { z } from "zod";
const text = z
  .string()
  .trim()
  .max(300)
  .refine((v) => !/[<>]/.test(v));
const host = z
  .string()
  .trim()
  .max(253)
  .refine(
    (v) => !v || /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(v),
  );
const port = z.number().int().min(1).max(65535).nullable();
const dataSchema = z
  .object({
    provider: text,
    webmail: z
      .string()
      .trim()
      .max(500)
      .refine(
        (v) => !v || (/^https:\/\//.test(v) && z.url().safeParse(v).success),
      ),
    imapHost: host,
    imapPort: port,
    smtpHost: host,
    smtpPort: port,
    smtpSecurity: z.enum(["UNCONFIRMED", "SSL_TLS", "STARTTLS"]),
    credentialLocation: text,
    mailboxes: z
      .object({ admin: z.enum(["PLANNED", "CREATED", "SEND_RECEIVE_CHECKED"]) })
      .strict(),
  })
  .strict();
const defaults = () => ({
  provider: "Fasthosts",
  webmail:
    "https://webmail.fasthosts.co.uk/?user=gpgadmin@guvazafamilytrust.com",
  imapHost: "mail.livemail.co.uk",
  imapPort: 993,
  smtpHost: "smtp.livemail.co.uk",
  smtpPort: 465,
  smtpSecurity: "SSL_TLS",
  credentialLocation: "",
  mailboxes: { admin: "PLANNED" },
});
export function installGpgEmailSetup(
  app,
  { query, withTransaction, getAdmin },
) {
  const base = "/api/admin/gpg-email-setup";
  const fail = (status, message) => {
    throw Object.assign(Error(message), { status });
  };
  const run = (fn) => async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
      const admin = await getAdmin(req);
      if (!admin) fail(401, "Sign in to the Trust Admin platform.");
      if (
        !["Super Admin", "Companies Admin"].includes(admin.role) ||
        !Array.isArray(admin.deployment?.permissions) ||
        !admin.deployment.permissions.includes("companies:manage") ||
        admin.companyOffice
      )
        fail(
          403,
          "Trust Super Admin or Trust Companies Manager authority is required.",
        );
      if (req.method === "POST") {
        if (!req.is("application/json")) fail(415, "Send JSON.");
        const origin = req.get("origin");
        if (origin && new URL(origin).host !== req.get("host"))
          fail(403, "Save from the Trust Admin website.");
      }
      res.json({ ok: true, ...(await fn(req, admin)) });
    } catch (e) {
      if (!e.status && !(e instanceof z.ZodError))
        console.error("GPG email setup failed", e.code || e.name);
      res.status(e instanceof z.ZodError ? 400 : e.status || 503).json({
        ok: false,
        error:
          e instanceof z.ZodError
            ? "Check the connection fields. Passwords and secret keys must not be entered here."
            : e.status
              ? e.message
              : "Email setup details are temporarily unavailable.",
      });
    }
  };
  app.get(
    base,
    run(async () => {
      const row = (
        await query(
          "SELECT config_value,version FROM configuration WHERE config_key='gpg_email_setup'",
        )
      ).rows[0];
      return {
        version: row?.version ?? 0,
        data: row ? dataSchema.parse(row.config_value) : defaults(),
        domain: "guvazafamilytrust.com",
        username: "gpgadmin",
      };
    }),
  );
  app.post(
    base,
    run(async (req, admin) => {
      const input = z
        .object({ version: z.number().int().nonnegative(), data: dataSchema })
        .strict()
        .parse(req.body);
      await withTransaction(async (c) => {
        await c.query(
          "INSERT INTO configuration(config_key,config_value,version) VALUES('gpg_email_setup',$1::jsonb,0) ON CONFLICT(config_key) DO NOTHING",
          [JSON.stringify(defaults())],
        );
        const row = (
          await c.query(
            "SELECT version FROM configuration WHERE config_key='gpg_email_setup' FOR UPDATE",
          )
        ).rows[0];
        if (row.version !== input.version)
          fail(409, "Another office updated this panel. Reload before saving.");
        await c.query(
          "UPDATE configuration SET config_value=$1::jsonb,version=version+1,updated_at=NOW() WHERE config_key='gpg_email_setup'",
          [JSON.stringify(input.data)],
        );
        await c.query(
          "INSERT INTO gft_admin_audit_events(event_id,admin_id,admin_email,action,details) VALUES($1,$2,$3,'GPG_EMAIL_SETUP_UPDATED',$4::jsonb)",
          [
            randomUUID(),
            admin.admin_id,
            admin.email,
            JSON.stringify({ mailboxes: Object.keys(input.data.mailboxes) }),
          ],
        );
      });
      return { version: input.version + 1 };
    }),
  );
}
