import { createHash, randomUUID } from "node:crypto";
import { pitstopPaymentProviders } from "./pitstop-payment-providers.js";

export function createPitstopOnlinePayments({
  app,
  query,
  withTransaction,
  ensureSchema,
  providers = pitstopPaymentProviders,
}) {
  const provider = () =>
    providers.size === 1 ? [...providers.values()][0] : null;
  const available = () => Boolean(provider());
  const fail = (status, message) => {
    throw Object.assign(new Error(message), { status });
  };
  async function checkout(order) {
    if (order.payment_method !== "ONLINE" || order.payment_status !== "PENDING")
      return {};
    const p = provider();
    if (!p || p.id !== order.provider)
      fail(
        503,
        "The payment provider is unavailable. Your order reference is retained.",
      );
    const result = await p.createCheckout({
      orderId: order.id,
      amount: String(order.total),
      currency: order.currency.trim(),
      idempotencyKey: "pitstop:" + order.id,
    });
    const target = new URL(result.url);
    if (
      target.protocol !== "https:" ||
      !p.checkoutOrigins.includes(target.origin)
    )
      fail(
        503,
        "The payment provider returned an unapproved payment destination.",
      );
    return { checkoutUrl: target.href };
  }
  app.post("/api/pitstop/payments/:provider/webhook", async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      await ensureSchema();
      const p = providers.get(req.params.provider);
      if (!p) return res.sendStatus(404);
      // The real adapter verifies the original bytes, signature, timestamp and
      // provider-specific replay rules before returning a normalized money event.
      const event = await p.verifyWebhook(req);
      if (
        !event ||
        !["SETTLED", "REFUNDED", "FAILED"].includes(event.type) ||
        !event.eventId ||
        !event.orderId ||
        !event.reference
      )
        fail(400, "Invalid payment confirmation.");
      const payloadHash = createHash("sha256")
        .update(JSON.stringify(event))
        .digest("hex");
      await withTransaction(async (c) => {
        const order = (
          await c.query("SELECT * FROM pitstop_orders WHERE id=$1 FOR UPDATE", [
            event.orderId,
          ])
        ).rows[0];
        if (
          !order ||
          order.provider !== p.id ||
          order.payment_method !== "ONLINE"
        )
          fail(409, "Payment order does not match this provider.");
        const previous = (
          await c.query(
            "SELECT payload_hash FROM pitstop_payment_events WHERE provider=$1 AND event_id=$2",
            [p.id, event.eventId],
          )
        ).rows[0];
        if (previous) {
          if (previous.payload_hash !== payloadHash)
            fail(
              409,
              "Payment confirmation conflicts with its recorded event.",
            );
          return;
        }
        if (
          event.amount !== String(order.total) ||
          event.currency !== order.currency.trim()
        )
          fail(409, "Payment amount or currency mismatch.");
        const next =
          event.type === "SETTLED"
            ? "PAID"
            : event.type === "REFUNDED"
              ? "REFUNDED"
              : "FAILED";
        if (
          event.type === "SETTLED" &&
          (order.status === "CANCELLED" || order.payment_status === "REFUNDED")
        )
          fail(409, "Unexpected payment requires provider investigation.");
        if (event.type === "SETTLED" && order.payment_status === "PAID")
          fail(409, "Additional settlement requires provider investigation.");
        if (event.type === "REFUNDED" && order.payment_status !== "PAID")
          fail(409, "Refund requires a recorded payment.");
        if (order.payment_status === "PAID" && next === "FAILED")
          fail(409, "A failure cannot reverse confirmed payment.");
        await c.query(
          "INSERT INTO pitstop_payment_events(id,provider,event_id,order_id,reference,event_type,amount,currency,payload_hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
          [
            randomUUID(),
            p.id,
            event.eventId,
            order.id,
            event.reference,
            event.type,
            event.amount,
            event.currency,
            payloadHash,
          ],
        );
        await c.query(
          "UPDATE pitstop_orders SET payment_status=$1 WHERE id=$2",
          [next, order.id],
        );
        await c.query(
          "INSERT INTO pitstop_audit(id,actor,action,subject,details) VALUES($1,$2,$3,$4,$5::jsonb)",
          [
            randomUUID(),
            "PROVIDER:" + p.id,
            "PAYMENT_" + next,
            order.id,
            JSON.stringify({
              eventId: event.eventId,
              reference: event.reference,
            }),
          ],
        );
      });
      res.json({ ok: true });
    } catch (e) {
      if (!e.status)
        console.error("Pitstop payment confirmation failed", e.code || e.name);
      res
        .status(e.status || 503)
        .json({
          ok: false,
          error: e.status ? e.message : "Unable to verify payment.",
        });
    }
  });
  return { available, provider, checkout };
}
