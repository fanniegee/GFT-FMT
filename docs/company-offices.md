# Company offices

Open `company-office.html` from the Company Offices card on Founder or Trust Admin.

## Office hierarchy

| Central Trust role | Required deployed permission | Company office invited and supervised |
| --- | --- | --- |
| Companies Admin | `companies:manage` | MANAGEMENT |
| Accountant | `bookkeeping:manage` | ACCOUNTING |
| Finance Admin | `finances:manage` | FINANCE |

The Founder retains oversight, suspension and payment authorisation. The existing Founder invitation/deployment flow appoints the central heads. The central heads invite company staff, assign tasks, review submissions and reset their own line's staff passwords. A role label without its required deployed permission does not grant invitation authority.

## Companies and identities

On opening the office dashboard, the official PostgreSQL public-site company catalogue provisions three empty offices for each active company. Existing financial identities are linked automatically only when an exact name match is unambiguous. New catalogue companies receive company records and offices, not wallets, money or staff accounts. Ambiguous identities stay available for explicit linking in the central Management/Founder dashboard; do not create a second financial company for the same business. Public description, colour and logo edits affect only the linked company card and preserve its financial identifier.

## Staff and access

Each staff login is company-specific and office-specific. Invite links expire in 48 hours, are hashed in PostgreSQL, and are consumed in the same transaction as account activation. Passwords use the existing server password service. Sessions are HTTP-only, expire after eight hours and are revoked on suspension or reset. Staff cannot invite themselves into other offices, read another company's records, or become Trust Admins. No operational data is kept in browser storage. Send the generated invitation privately to its named recipient; invitation creation does not send email automatically.

## Office workflows

- Management: company counterparties, purchase orders, assets, staffing plans and operational reports; assigned Pitstop managers can also use the existing restaurant/store/catering management tools for the linked company.
- Accounting: invoices, expenses, receipts, balanced journal submissions, reconciliation evidence and monthly close reports. Central review admits journals into the office trial balance. Corrections use new source-backed records with the previous record ID; the original and its review remain in history. A reconciliation or close report is a reviewed document, not automatic bank matching or an irreversible accounting-period lock.
- Finance: budgets, cash forecasts, funding reports and payment requests. Central Finance reviews a payment request; only then can the Founder authorise or reject it. An authorisation is not execution or settlement. Wallet balances and ledger history are read-only and show missing wallets/entries explicitly. These forms do not create balances or mark payments settled. Existing Founder/payment-provider controls remain responsible for actual payment execution and settlement.
- Tasks: OPEN/RETURNED to IN_PROGRESS/SUBMITTED by the assignee, then COMPLETED/RETURNED by the central line head. Founder oversight does not bypass the company line head's task review.
- Monthly contributions: the Founder sets the designated percentage; local Accounting submits the completed month's net profit report. Independent Trust Audit verifies it, company Accounts approves it, and the existing Founder workflow posts the contribution. Company staff cannot verify their own reports or post transfers. Central heads have read-only contribution oversight unless separately assigned an existing approval function.

Office records require a document reference, date, supporting evidence reference and notes. Journal debit and credit totals must agree with the journal amount. Repeated record submissions are idempotent, and duplicate active document references are rejected. Returned submissions can be corrected through a new linked submission. CSV export covers the visible office records. Source documents remain in the organisation's controlled document system; the dashboard records their references, not uploaded binaries or banking passwords.

## Verification

Run from `gft-server`:

```
node --test test/company-offices.test.mjs test/pitstop-store.test.mjs test/pitstop-photos.test.mjs test/pitstop-showcase.test.mjs
```

The tests use isolated PGlite databases. They cover central role gates, automatic office provisioning, company boundaries, account activation, expired/reissued invitations, password reset and suspension, task transitions, public-profile scope, journal validation/trial balances, duplicate submissions, rollback on audit failure, real ledger scoping and empty wallets, contribution separation, Founder authorisation, CSRF origin checks and the Pitstop management bridge. Layout previews use isolated fixtures and are not deployed.
