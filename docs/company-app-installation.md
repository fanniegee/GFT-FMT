# Independent GPTS and GPG apps

These apps need distinct website origins, because Android Chrome can associate pages under the main GFT origin with the existing root-scoped GFT app. Merely changing an icon or install-button label does not reliably isolate them. Main GFT remains unchanged.

Prepared addresses:

- GPTS: `https://gpts.guvazafamilytrust.com/gpts-customer-access.html`
- GPG store: `https://gpg.guvazafamilytrust.com/pitstop-store.html`

Both use the existing GFT-FMT Render service, database and company-specific records. No new server is required. Each origin has its own manifest, app identity, icons, service-worker registration and host-only customer session cookies. Existing main-domain customer sessions are not copied; customers sign in again on GPTS’s new address. Store history remains on its originating browser cookie; management retains all existing orders. Do not loosen cookie Domain settings to share authentication across subdomains.

## Activation order

1. Deploy the code with `COMPANY_APPS_ACTIVE` unset/false. Existing company pages remain reachable. The company installer prevents offering the main GFT installation as a company app.
2. Add both custom domains to the existing **GFT-FMT** Render service (`srv-das1hpp7lnhs73f8bjh0`). Current target: `gft-fmt.onrender.com`.
3. At Fasthosts, add CNAME `gpts` → `gft-fmt.onrender.com` and CNAME `gpg` → `gft-fmt.onrender.com`. Do not change existing GFT/TV/Library/Clinic records. Verify that neither new name has conflicting A/AAAA/CNAME records before editing.
4. Verify both domains and HTTPS certificates in Render. Check each address, manifest, 192/512 icons and worker over HTTPS. Confirm GPTS login and the store’s public menu without creating production payments or orders.
5. Set `COMPANY_APPS_ACTIVE=true` on the existing GFT-FMT service. Set `GPTS_PUBLIC_ORIGIN=https://gpts.guvazafamilytrust.com` for future customer verification/recovery links. Existing emailed main-domain links are redirected while preserving query strings.
6. Existing company-page links now lead to the dedicated company origin. Install from that address using the company button or Chrome’s installation UI. The confirmation must name **GPTS Clients** or **Pitstop Grill** and show its company icon. If it says **Guvaza Family Trust**, cancel: the visitor is still on the main GFT site.

Custom domains can incur Render’s additional-domain charge; confirm the workspace’s included allowance/current price before activation. No domains or DNS records are created merely by committing this code. Never set the activation flag before both names and certificates work.

## Existing installations

An installed GFT app cannot be renamed into a different company app. Keep the GFT installation and install the new company apps separately. Wrongly created company-looking shortcuts can be removed by the owner; they will not automatically convert into the new apps. Hosts remain separate even though the backend is shared. Founder and company management links return to the main GFT origin intentionally.
