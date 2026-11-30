# Office suggestions and queries

Open **Office suggestions & queries** on Founder, Trust Admin, Company Offices, Clinic Staff or the TV/Spotlight/Library Admin platform. Existing office sessions are used. The communications page selects the account environment explicitly; it does not create another password or broaden existing department cookie paths.

## Who participates

- All direct Trust Admins except Employee submit to Founder. Trust Super Admin also receives the submissions from other Trust Admins. Trust Super Admin’s own submissions go only to Founder and remain private from other Super Admin accounts.
- Clinic Super Admin, TV Super Admin, Spotlight Super Admin and Library Super Admin submit to Main Admin & Founder.
- Company Management, Accounting and Finance office accounts submit to the Trust officer who invited their office account.
- Subordinate department and Clinic staff submit to their recorded inviting supervisor. The receiving office can escalate to its own supervisor, until the case reaches the central queue.
- Only Founder and active Trust Super Admin accounts receive central cases. A communications permission alone does not give another Trust role central case access. Founder reviews and addresses submissions; Founder does not originate office queries.
- Ordinary company employment records, beneficiary accounts, Library readers, Spotlight creators and patients do not acquire office access through this feature. The excluded Trust Employee role cannot read or post cases, even if it has unrelated permissions.

## Case workflow

Choose Platform development suggestion or Office query, enter a subject, priority, message and optional supporting reference. The destination is resolved by the server from the active office and its stored invitation record. Callers cannot choose another office's recipient in a request.

The same case is retained throughout submission, replies and escalation. The author and participating offices can follow the complete conversation. A recipient can mark work In progress or Answered, close a case with a reason, or escalate upward. Authors can close their own cases or reopen a closed case; follow-up on an Answered case reopens it. Historical participating offices can continue replying but cannot take over the current receiving office's status or escalation authority. Case closure does not delete messages, routes or audit records.

Read/unread state is stored per account. The inbox separates sent cases, cases awaiting the office, unread cases and closed cases. Older cases remain available through pagination. Portal cards refresh unread counts while visible and re-check access after sign-in.

## Founder oversight and continuity

Main Admin sees cases when they reach the central queue. Founder can additionally enable **Include un-escalated office cases** for oversight. If a recorded supervisor is missing, inactive or invalid at submission, the case goes to the central queue with an explicit routing exception. Reporting loops during escalation are also recorded and brought to central review.

If an existing case becomes stranded after a supervising account is suspended or removed, Founder can use **Bring to Main Admin & Founder** with a reason. This preserves the original conversation and adds an audited central routing intervention. Other accounts cannot use this override.

## Storage and boundaries

Tickets, messages, participants, routes, unread markers, idempotency references and audit history are stored in PostgreSQL. Mutations use transactions. Audit failures roll back case creation or escalation, including any new recipient access. Repeated submissions are idempotent; stale status and escalation versions are rejected. Source identities include the company and office where applicable, without copying passwords or session tokens.

References can point to controlled office records. Avoid placing credentials or private customer/patient records in shared case text. Replies are shared with case participants; there is no hidden internal-note audience. No email, WhatsApp or external messaging is automatically sent. Messaging status is separate from payment, employment and registration approval workflows.

## Verification

From `gft-server`:

```
node --test test/office-messages.test.mjs test/company-offices.test.mjs test/company-employment.test.mjs
```

Isolated tests cover every office hierarchy, Trust Employee exclusion, company/department boundaries, direct central access, replies and escalation, status transitions, unread tracking, pagination, duplicate requests, rollback, Founder recovery, expired/revoked sessions and cross-origin writes. Test fixtures and layout previews are not deployed.
