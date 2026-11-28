# Guvaza Pitstop Grill: Restaurant, BnB and delivery store

Company 2 keeps its existing shared company header, configuration, gallery and footer. An additional Restaurant/BnB face appears only on `company.html?id=2`. It links to the delivery store and stay enquiry form. Other company pages retain their layout.

## Entrances

- Company page → **Order for delivery** → `pitstop-store.html`.
- Founder / Trust Admin → **Guvaza Pitstop Grill** management card → `pitstop-manage.html`.
- Install **Pitstop Grill** from its store page in supported Chrome/Edge. Its manifest has its own app ID and opens the store; existing app installations remain separate. Installation always requires the visitor’s consent.

## Before opening

1. Configure `PITSTOP_DATA_KEY` in Render: a persistent, securely generated 32-byte base64 secret. Keep a protected recovery copy. Do not commit or enter it into any website form. Generate locally with `node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64'))"`. This key is separate from GPTS. Without it orders and stay enquiries cannot collect customer details. Rotation uses `PITSTOP_ACTIVE_KEY_ID` and `PITSTOP_RETIRED_DATA_KEYS` with the same key-ring format as the existing encryption utility; retain old keys and backup access until an audited migration/retention process completes.
2. Founder, or an active Trust Admin explicitly deployed with `companies:manage`, can manage the store and grant/revoke company access for other active Trust Admin accounts. Invite managers through the existing Trust invitation system first, then grant their email access here. Company-only managers cannot delegate access. Every API rechecks current active sessions and grants.
3. Replace the illustrative images with actual company images through the upload controls. Uploads are decoded, resized, recoded as JPEG and stored in PostgreSQL, surviving Render restarts. Public image URLs are immutable; saving a new image changes the product/settings reference. Do not upload private documents or identifiable customer information as marketing images. Reusable Pexels reference photos are the current placeholders; their original sources and licence are recorded in `docs/pitstop-photo-sources.md`. They are not claims about actual premises or food. Management can replace the exterior, bedroom, lounge, dining and delivery images independently.
4. Supply real product names, descriptions, category, prices and availability. Starting product templates have no prices and are unpublished. Do not publish allergy, health, provenance or dietary claims without appropriate company verification; provide accurate ingredients and allergen information in the descriptions and operating procedures.
5. Set the operating currency, actual company phone/address/hours, delivery terms, named delivery areas, fees and minimum orders. Do not change currencies while outstanding orders require conflicting pricing; old orders retain their own currency and prices. Saving settings uses a version check to avoid overwriting another manager’s changes.
6. Open ordering only when the kitchen, drivers and management are operational. Checkout requires an active delivery area, positive published prices and secure storage. No stock count, real-time driver GPS, automatic dispatch or guaranteed delivery time is implied: managers confirm acceptance and actual delivery arrangements. Enforce product availability and close ordering when capacity is exhausted.

## Customer orders

The customer chooses published products and quantities, reviews a server-calculated quote, supplies their name, phone, address and optional notes, and explicitly confirms the order. All totals are recalculated from database prices and delivery settings under transaction locks. Changes to price/terms invalidate the accepted quote. Requests have stable submission IDs; repeat submissions return the original order. A first-party HttpOnly, SameSite=Strict cookie identifies the guest before submission, so a lost response can be retried without changing ownership. Order/contact data is never kept in browser storage.

Pay on delivery is supported. Online payment is displayed but unavailable until an actual merchant provider is contracted and integrated. No card number collection or fake success screen exists. A delivery status is not a bank settlement record.

Customer tracking uses the same browser cookie and shows status and the order reference, not decrypted address records. There is no public lookup by sequential order number or email. Customers should keep their reference for support. Device change/cookie deletion does not automatically restore history; management can assist through the verified customer contact process. This release does not add a new customer-password system or promise automated SMS/email delivery.

Orders progress RECEIVED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED. Permitted early cancellations require an explicit manager reason; old orders are never deleted. Managers see the delivery contact details under authenticated authority. Access and changes are audited. Set company retention/privacy policies and production backup/access controls before processing real customer information. The audit trail is immutable at database level and records neither encryption keys nor card details.

Stay forms create ENQUIRY records with dates, guest count and encrypted contact details; management can mark CONTACTED then CLOSED. This is not an instant booking engine, availability inventory or booking payment. Staff must agree rates, availability and terms directly. Invalid/past dates are rejected. Guest counts and stay dates do not reserve a room automatically.

## Online merchant integration

`pitstop-payment-providers.js` deliberately ships with an empty registry. Select an actual merchant provider, complete its onboarding, agree currencies/fees/refunds, configure server secrets and implement a reviewed adapter. Do not place provider credentials in browser configuration. This is merchant checkout for company sales, separate from GPTS remittance authorisation and Trust wallets.

The registry supports one selected adapter with:

- `id`: registered provider ID; `checkoutOrigins`: an explicit HTTPS origin allowlist.
- `createCheckout({orderId,amount,currency,idempotencyKey})`: uses the provider’s authenticated API and returns `{url}` for its hosted checkout. Use the same provider operation/reference on every retry, including after timeout. The adapter must look up an existing checkout before creating another when the provider outcome is unknown.
- `verifyWebhook(req)`: verify original `req.pitstopRawBody`, provider signature, timestamp, replay and actual provider confirmation. Return `{eventId,orderId,reference,type,amount,currency}` only after verification. Money amounts use canonical two-decimal strings. Types: SETTLED, REFUNDED, FAILED. Mere browser redirects, authorisation, pending/acknowledgement events and browser-supplied amounts do not qualify.

Webhook route: `/api/pitstop/payments/:provider/webhook`. The server checks the bound provider, exact order/currency/amount, durable event IDs and references, and changes payment state and audit inside one transaction. It prohibits dispatch of unpaid online orders and cancellation of a paid online order before a provider-confirmed refund. Keep fulfilment distinct from payment. Partial refunds, multiple partial captures, other decimal precision and chargeback/dispute processing require explicit implementation for the selected provider before enabling that payment model. Reconcile merchant settlements with actual provider/bank statements; this release supplies order/payment-event records, not a full statutory general ledger or automatic transfer of sales income to Trust funds. Cash-on-delivery collection, banking and reconciliation remain company accounting responsibilities; DELIVERED does not fabricate a cash receipt.

Add authenticated status/statement recovery, customer checkout resumption, refund operations, incident procedures and provider-specific contract/security tests during the real provider integration. No provider is connected merely by this build.

## Hosting and verification

A dedicated server is not required for this build. It uses the existing Express server and PostgreSQL pool, with separate `pitstop_*` tables, explicit permissions, rate limits, encrypted delivery contacts and independent app identity. Marketing images are database-backed, not mutable files on Render’s ephemeral filesystem. Scale or separate the service when measured load, staff operations or availability requirements justify it; free hosting is not a guarantee of continuous business availability.

Run `node --test test/pitstop-store.test.mjs` from `gft-server`. Tests use isolated PostgreSQL and injected provider fixtures only, with no production orders or payments. Existing GPTS tests remain separate.
