# Company employment register

Open **Company Employment** from Founder or Trust Admin. A company manager opens it from **Company Offices → Management → employee register**.

## Authority

- Company Management staff use their existing company-office session. They can record employment only for the company assigned to that session.
- Central Companies Management uses the `Companies Admin` role with `companies:manage`. It receives the first reporting step across the companies.
- In Founder → Admin Control Centre, deploy the new **Company employment oversight** module to the designated Trust Admin. `employment:view` gives oversight; `employment:review` gives the middle acknowledgement step. This explicit assignment avoids giving employee details to every Trust Admin by default.
- The Founder sees every register and receives the final acknowledgement step. The same person cannot acknowledge more than one stage.

## Automatic reporting

An appointment creates the employee, its first permanent event and three reporting notifications in one PostgreSQL transaction:

Company Manager records → Central Companies Management acknowledges → designated Trust Admin acknowledges → Founder acknowledges.

All authorised oversight accounts can see the record immediately. The three notifications start Pending / Waiting / Waiting. A completed acknowledgement records its account ID, historical name, note and timestamp, then activates the next office's pending notification. The inbox persists even while the recipient is offline. Founder and Admin cards show their pending count when opened. This is an in-system reporting channel; no email or messaging service is silently enabled.

Acknowledgements confirm review and receipt of a recorded employment event. They are not invented hiring approval requirements and do not create payroll payments or replace the source employment documents.

## Permanent employee records

The register holds a unique company employee number, name, job, department, supervisor, contract type, start date, optional contract end date, contract reference and optional contact details. It also stores the recording manager, supporting evidence reference and reason. Future starts are Appointed until commencement is confirmed. Fixed-term contracts require a valid end date.

Managers can record commencement, amendments, leave, return, suspension, reinstatement, departure, cancellation of an appointment and rehire. Every event stores a full snapshot and starts a new reporting chain. The employee identity remains the same on rehire; the old contract history remains available. Stale versions and duplicate submissions are rejected or returned idempotently. Employee numbers are unique within a company. There is no employment deletion route.

If an event changes before its reporting chain is finished, the unfinished earlier notifications become Superseded. Earlier completed acknowledgements remain intact. The current event is re-reported in the correct order. **View complete history** exposes all versions and every stage's progress, rather than relying only on the recent activity list.

Store source contracts in the organisation's controlled document system and record their references here. National identity copies, banking credentials, medical details, salary calculations and payment execution are outside this register. A personnel record does not create a beneficiary, wallet, system login or office permission. On suspension or departure, review any separate office access with its central head.

## Verification

From `gft-server`:

```
node --test test/company-employment.test.mjs test/company-offices.test.mjs
```

Tests use isolated PGlite databases and cover role boundaries, cross-company privacy, complete notification creation, reporting order, independent stage acknowledgements, immutable snapshots, duplicate hires, employee lifecycle changes, rehire, future appointments, source validation, rollback on audit failure, read-only access and cross-origin requests. Layout previews use isolated fixtures and are not shipped.
