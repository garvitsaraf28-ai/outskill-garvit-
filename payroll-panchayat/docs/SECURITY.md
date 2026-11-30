# Security

This document lists the controls that are built in and the decisions and approvals that
are still needed. **Technical controls are not a compliance certification**: nothing
here claims compliance with any law, regulation or standard (for example India's Digital
Personal Data Protection Act). Outskill's privacy and legal owners should make that
assessment.

> **Real employee payroll submissions must not be enabled until Outskill IT/security and
> privacy have approved the deployment** (see [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md)
> and [APPROVAL_PACK.md](APPROVAL_PACK.md)). The app enforces this with a go-live gate:
> a new installation stays in set-up mode (staff only) until an admin records both
> approvals and completes the checklist.

## Data handled

| Data | Where | Notes |
|---|---|---|
| Work email, name, employee ID, location, department, designation, employment status | `users`, `employee_profiles` (from the roster) | Needed to identify the employee and route the ticket |
| Ticket content: payroll month, category, title, description, optional expected/received amounts | `tickets` | Snapshot at submission; amounts in paise |
| Conversation, internal notes, status history | `ticket_comments`, `ticket_status_history` | Internal notes are staff-only |
| Corrections, root cause, feedback | `financial_adjustments`, `root_cause_records`, `employee_feedback` | Amounts visible to staff on the ticket; in exports only for Finance and admins |
| Former employees' personal Google email | `external_access_grants` | Only when HR grants Full & Final access; expires |
| Audit log | `audit_logs` | Actions, IDs and field names - not descriptions or amounts (except the approved correction amount on correction changes) |
| Go-live status and recorded approvals | `settings` (`goLive`) | Approver name, role, date and reference; who recorded it and when |

**Not collected:** Aadhaar, PAN, bank account numbers, passwords, OTPs, date of birth,
addresses, or files. The form says so and the API ignores unknown fields; employees are
asked not to paste such data. **Attachments are disabled** and the server refuses to
switch them on until a private, scanned file store is approved.

## Controls

### Identity and sessions
- Google Workspace OpenID Connect (authorization code + PKCE, `state`, `nonce`), ID-token signature, issuer, audience, expiry and `email_verified` checked on the server.
- Allowed email domains come from configuration (environment variable or Settings) - not hard-coded. The `hd` claim must also match.
- Only people on the access list can sign in; people whose access was removed, or who are exited, are refused (exited people can only use an approved Full & Final grant, limited in scope and time). Non-admin sign-in also requires the email itself to be on an allowed domain.
- **Go-live gate.** Until an admin opens the portal (after recording IT/security and privacy approval and completing the checklist), and whenever it is paused, only HR, Finance and admins can sign in, and the server refuses every request from anyone else - including people who already had a session. Pausing deletes all employee and former-employee sessions at once.
- Server-side sessions: random 256-bit token in an HttpOnly, Secure, SameSite=Lax cookie (`__Host-` on HTTPS); only a SHA-256 hash is stored; 12-hour lifetime, 120-minute idle timeout, 2 hours for former employees; sign-out deletes the session; role or access changes delete all of the person's sessions.
- Developer sign-in exists only when `DEV_LOGIN=true` **and** `ENVIRONMENT` is not `production`.

### Authorisation (tested)
- Employees can reach only their own tickets; every lookup includes the owner, and anything else returns 404. A ticket ID is never treated as proof of authorisation.
- HR is limited to their locations; Finance to tickets involving Finance; admins see all; nobody works their own ticket.
- Field-level separation: the employee view excludes internal notes and internal fields; queue exports exclude descriptions and comments; amounts in exports only for Finance/admin.
- Records for documentation: the ticket register and message log are admin-only and never include internal notes; case records (staff) leave internal notes out and say how many were left out. Every page of every download and every case-record view is audited; downloads are rate-limited.
- Admin-only configuration; at least one active admin must remain.

### Request integrity
- CSRF token per session required on every state-changing request, plus a same-origin `Origin` check.
- All input validated on the server with Zod; SQL uses bound parameters only.
- Optimistic locking prevents silent overwrites; ticket IDs are atomic and unique; idempotency keys prevent duplicates; database constraints prevent double bookings.
- Rate limits: sign-in starts (per hashed IP), tickets per person per hour (configurable), replies per hour, exports and record downloads per hour, notification tests per hour.

### Browser and transport
- Content Security Policy: scripts only from the app's origin, no inline scripts, no framing, no plugins; `X-Frame-Options: DENY`; `X-Content-Type-Options: nosniff`; strict referrer policy; HSTS on HTTPS; restrictive Permissions-Policy.
- API responses are `Cache-Control: no-store`; nothing from the API is cached by shared caches.
- Nothing sensitive is stored in browser storage. Only the light/dark theme choice is kept in `localStorage`; query results live in memory.
- CSV exports neutralise spreadsheet formulas (`=`, `+`, `-`, `@`, tab, carriage return).

### Logging and audit
- Application logs record the route, method and error type only - never request bodies, ticket text or amounts. Database errors keep only the constraint name.
- The audit log records sign-ins, ticket views and changes, case-record views, exports and record downloads, access-list additions and removals, role and settings changes, roster imports, access grants, approvals, go-live changes and maintenance runs.

### Notifications
- In-app titles, emails and Slack messages contain ticket IDs and generic status phrases only - no amounts, descriptions or personal details. Email and Slack are off by default.

## Decisions and approvals needed

| Item | Owner | Notes |
|---|---|---|
| Go-live approval for real payroll data | IT/security + privacy | Review this document, the code and a test deployment |
| Google OAuth consent screen type | IT/security | *Internal* (employees only) recommended; *External* only if former-employee sign-in is approved |
| Gmail domain-wide delegation (optional email) | IT/security + Workspace admin | Scope limited to `gmail.send`; dedicated sender mailbox |
| Slack webhook (optional) | IT/security | Private HR operations channel only |
| Retention period | People & Culture + legal | Default setting is a placeholder (84 months) |
| Who holds admin / HR / Finance roles | CHRO | Review quarterly |
| Help-article content | People & Culture | Drafts must not be published until approved |
| Repository location | IT | Move to an Outskill-owned private repository |
| Attachments | IT/security | Keep disabled unless a private store with malware scanning and access control is built and approved |

## Known limitations

- No multi-factor enforcement in the app itself - it relies on Google Workspace sign-in policies (enforce 2-step verification in Workspace).
- No field-level encryption inside D1 beyond Cloudflare's encryption at rest.
- Automated accessibility and security checks are not a substitute for a manual penetration test and screen-reader testing.
- The audit log is in the same database as the data; export it periodically if independent retention is required.

## Reporting a problem

If you suspect a data exposure: **pause the portal** (Admin → Go-live checklist - all
employee sessions end at once), remove access for affected users or roles in Admin →
Access list & roles (this ends their sessions immediately), rotate
`GOOGLE_CLIENT_SECRET` and other secrets (Cloudflare → Settings → Variables and Secrets), check the audit log,
and inform IT/security and privacy.
