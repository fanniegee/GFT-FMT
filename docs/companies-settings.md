# Companies settings

Founder → Site Settings contains three adjacent cards: Trust contact details, Social platforms and Companies settings. The company editor is `companies-settings.html`; it selects from the real PostgreSQL public-site company catalogue.

All companies share branding, banner, welcome heading/text, feature image, rotating image/video list, service sections, public contacts and tagged gallery controls. GPG additionally exposes its delivery and BnB feature photographs. Saving GPG website content updates both the public card and the existing Pitstop website settings in one transaction. Operational switches, currency, delivery areas/fees, product prices, customer records and financial identities are preserved.

The GPG management entrance remains on its existing card and opens product/order/stay/catering management. Website editing has moved to Companies settings. The old Founder and Admin website editor controls are hidden, with their underlying code retained for compatibility. Company Management's profile section links to the same shared editor.

Founder and Trust Admin accounts deployed with `companies:edit` or `companies:manage` can edit the company catalogue's websites. Company Management staff can edit only the public company linked to their own company assignment. Site editing does not confer trading or financial authority. Public contact cards use each company's saved contacts; the shared GFT footer still reads the Trust's Contact & Social settings.

Uploaded JPEG/PNG/WebP images are decoded, rotated, resized and re-encoded as WebP, stored in PostgreSQL and served through immutable image IDs. Videos use public assets paths or HTTPS MP4/WebM links. GPG's existing GPG-Slides folder remains part of its welcome rotation. Saved gallery credit metadata is retained when the image is unchanged. Website updates require the current company version; stale saves are rejected. Audit failures roll back both configuration and GPG site updates.

Verification from `gft-server`:

```
node --test test/company-sites.test.mjs test/pitstop-store.test.mjs test/pitstop-showcase.test.mjs
```

The tests use isolated PostgreSQL-compatible fixtures and cover permissions, company scoping, shared website content, legacy gallery credits, protected operational settings, stale saves, image handling, compatibility with existing GPG controls and rollback. Layout fixtures are not deployed.
