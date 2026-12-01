# Approval pack: IT/security and privacy

_The Payroll Panchayat · prepared 30 Nov 2026 · for Outskill IT/security and the privacy owner_

This pack gives the reviewers what they need to decide whether real employee payroll
queries may be submitted to The Payroll Panchayat. It describes the system as built and
tested. **It is not a compliance certificate.** Nothing here claims compliance with any
law, regulation or standard; that assessment belongs to Outskill's privacy and legal
owners.

The portal enforces this decision itself. Until an admin records both approvals below in
**Admin → Go-live checklist**, the portal stays in set-up mode: employees cannot sign in
and the server refuses every employee request.

## 1. Purpose and scope

- **Purpose:** an internal help desk where employees raise payroll questions (for example a salary difference, loss of pay, reimbursements or Full & Final settlement), follow them to a written resolution and book a slot at the monthly Payroll Panchayat session.
- **Users:**
  - employees (about 350 to 2,000);
  - People & Culture (HR) staff, scoped to locations;
  - Finance / payroll administrators;
  - admins (the CHRO office);
  - optionally, former employees for Full & Final queries.
- **Out of scope:** running payroll, storing salary registers or payslips, payments, and documents or attachments.

## 2. Data inventory

| Data | Source | Purpose | Stored in | Who can see it | Kept for |
|---|---|---|---|---|---|
| Work email, name, employee ID, location, department, designation, employment status | Access list / roster import by admins | Identify the employee, route the ticket | `users`, `employee_profiles` | Admins; staff see it on tickets they may access | While on the list; access can be removed at any time |
| Ticket: payroll month, category, title, free-text description, optional expected and received amounts | The employee | Resolve the query | `tickets` | The employee; HR for the location; Finance when brought in; admins | Retention period (to be agreed) after closure |
| Messages, resolution notes | Employee and staff | Resolve the query | `ticket_comments` | As the ticket | As the ticket |
| Internal notes | Staff | Coordination | `ticket_comments` (internal) | Staff on the ticket and admins, never the employee | As the ticket |
| Corrections (amounts, payroll month, payment status, dates) | Finance / HR | Track salary corrections | `financial_adjustments` | Staff and admins; the employee sees status and dates | As the ticket |
| Root cause, feedback, appointments | Staff, employee | Improve payroll; book sessions | Respective tables | Staff and admins; the employee sees their own feedback and bookings | As the ticket |
| Former employee's personal Google email | HR, only on a Full & Final access grant | Let a leaver follow a Full & Final query | `external_access_grants` | HR and admins | Until the grant expires (max 180 days) or is revoked |
| Audit log | System | Accountability | `audit_logs` | Admins | Same database; export if independent retention is required |

**Deliberately not collected:** Aadhaar, PAN, bank account numbers, passwords, OTPs,
date of birth, home address, and files of any kind (attachments are disabled, and the
server refuses to enable them).

## 3. How data flows

1. **Sign-in.** The browser goes to Google (OpenID Connect with PKCE, `state` and `nonce`). The app receives the email, name and Workspace domain (`hd`). The server then checks all of the following:
   - the ID token's signature, issuer, audience, expiry and `email_verified`;
   - that `hd` matches an allowed company domain;
   - that the email is on the access list and active;
   - that the go-live status allows the person in.

   Google passwords never reach the portal.
2. **Submission and work.** The browser talks to the Worker over HTTPS. The Worker reads and writes D1 with bound parameters only. Every request is authorised on the server against the signed-in person's role and scope.
3. **Notifications.** In-app notifications always work. Email (Gmail API) and Slack are optional, off by default and untested against live accounts. They carry only a ticket ID and a status phrase, never amounts or descriptions.
4. **Exports and downloads.** These leave the system as files on a staff member's device.
   - Queue CSV: HR, Finance and admins; no descriptions or messages; amounts only for Finance and admins.
   - Ticket register and message log: admins only; never internal notes.

   Each is rate-limited and written to the audit log with the person and the row count.
5. **Backups.** IT exports the database to company storage (see BACKUP_RECOVERY.md).

## 4. Hosting and third parties

| Provider | Role | Data it handles |
|---|---|---|
| Cloudflare (Workers, Workers Static Assets, D1), on a company-owned account | Hosting and database | All portal data |
| Google (Workspace OpenID Connect) | Sign-in | The sign-in exchange (email, name, domain) |
| Google Gmail API (optional) | Email notifications | Recipient email, ticket ID, status phrase |
| Slack incoming webhook (optional) | Alerts to a private HR operations channel | Ticket IDs for P1 tickets and SLA escalations |

There are no AI services, analytics trackers, advertising or third-party scripts and
fonts. The browser loads code only from the portal's own address (Content Security
Policy).

**Decision for IT:** where the database lives. The deploy script asks Cloudflare to create
it in Asia-Pacific (`D1_LOCATION`, default `apac`), and the location is fixed once it is
created. Confirm whether Outskill has a data-residency requirement before the first deploy.

## 5. Security controls (built and tested)

**Access**

- Company Google accounts only. The domain comes from configuration and is never hard-coded. The `hd` claim must match.
- On top of the domain, the person must be on the access list, which admins manage.
- Removing access, changing roles or marking someone exited ends their sessions at once.
- The go-live gate (set-up, open, paused) is enforced by the server on every request, not just hidden in the interface. Pausing signs every employee out immediately.

**Record-level isolation (automated tests)**

- An employee can reach only their own tickets: by ID, by ticket code and through every API route. Anything else returns "not found".
- Possession of a ticket ID is never treated as authorisation.
- HR is limited to their locations, and Finance to tickets they are brought into. Nobody works their own ticket.
- Internal notes and internal fields never reach the employee view, notifications, the register or the message log.

**Sessions and requests**

- A random 256-bit token in an HttpOnly, Secure, SameSite cookie (`__Host-` prefix on HTTPS); only a SHA-256 hash is stored.
- Sessions last 12 hours, end after 120 idle minutes, and last 2 hours for former employees.
- A CSRF token and a same-origin check apply to every change.
- All input is validated on the server.
- Rate limits cover sign-in, ticket creation, replies, exports, record downloads and notification tests.
- Optimistic locking, atomic ticket numbers, idempotent submission, and database constraints against double booking.

**Browser and transport**

- Strict Content Security Policy, HSTS, frame denial, `nosniff` and a restrictive permissions policy.
- API responses are `no-store`, so authenticated responses are never cached by shared caches.
- Nothing sensitive is kept in browser storage; only the light/dark theme choice is.

**Logging**

- Application logs record the route, method and error type only, never request bodies, ticket text or amounts.
- The audit log records sign-ins, changes, case-record views, exports and downloads, role and settings changes, approvals and go-live changes.

**Evidence**

- 85 automated tests (29 unit, 56 integration in the Workers runtime with a local database), including the isolation, concurrency and go-live gate cases.
- A browser walk-through of 32 screens with an automated accessibility scan (WCAG 2.0/2.1 A and AA rules), no violations.

Details are in [SECURITY.md](SECURITY.md) and [BUILD_STATUS.md](../BUILD_STATUS.md).

**Not done yet (needs people or real services):**

- Google sign-in end to end;
- Gmail and Slack sending;
- a deployment to Cloudflare;
- a manual penetration test;
- screen-reader testing.

## 6. Retention, deletion and backups

- Closed tickets are kept for the configured retention period. The default of 84 months is a placeholder, not a policy; People & Culture and legal must agree the real period.
- Deletion is a manual admin action. It is permanent and audited.
- Backups: Cloudflare D1 point-in-time restore for a short window, plus monthly full exports by IT ([BACKUP_RECOVERY.md](BACKUP_RECOVERY.md)). Test a restore before launch.

## 7. Risks and open decisions

| # | Topic | Current position | Decision needed from |
|---|---|---|---|
| 1 | Former employees signing in with a personal Gmail | Needs an *External* Google consent screen. The portal limits them to Full & Final tickets, by exact email, with an expiry. Alternative: keep *Internal* and HR handles their queries | IT/security |
| 2 | Multi-factor authentication | The portal relies on Google Workspace policy | IT: enforce 2-Step Verification, at least for staff and admins |
| 3 | Admin and staff access | Admins see all tickets; HR sees its locations. All views of records and downloads are audited | CHRO: who holds which role; review quarterly |
| 4 | Downloaded files | CSVs and printed records leave the portal's protections | IT/privacy: approve a restricted storage location |
| 5 | Retention period | Placeholder 84 months | People & Culture + legal |
| 6 | Hosting on Cloudflare's free plan | No paid plan or usage billing. Limits checked on 30 Nov 2026 (COST_AND_USAGE.md). Since 1 Sep 2026, Cloudflare stops database queries for the rest of the day (until 05:30 IST) once a daily free limit is passed; the estimated peak is about 28 % of the read limit | IT: confirm terms; watch D1 metrics in the first cycles; any paid plan needs spending approval |
| 7 | Database location | Not yet chosen | IT/privacy (section 4) |
| 8 | Optional email and Slack | Off; untested against live accounts. Test buttons exist | IT/security, if wanted (Gmail: `gmail.send` scope only) |
| 9 | Attachments | Disabled | Keep disabled unless a private store with malware scanning and access control is approved |
| 10 | Repository | Personal working repository | IT: move to an Outskill-owned private repository with branch protection |
| 11 | First-admin setting | `BOOTSTRAP_ADMIN_EMAILS` exists for first sign-in only | IT: clear it after setup (the checklist reminds) |
| 12 | Self-enrolment (how employees get on the list) | A setting, **off by default**. When an admin turns it on, any account on an allowed company domain is added as an **employee** on first sign-in - no pre-loaded roster. Staff roles are never granted this way, access can still be removed, and a leaver loses access when IT disables their Google account. The alternative is a roster import that an admin curates | IT/privacy: approve before it is switched on, since it makes the company domain (not a curated list) the gate |

## 8. Sign-off

Record each decision in writing (for example an email or a ticket). Then an admin enters
it in **Admin → Go-live checklist → Approvals**, with the reference. The portal stores who
recorded it and when, and writes it to the audit log.

| Review | Name | Role | Decision (approve / approve with conditions / do not approve) | Conditions | Date | Reference |
|---|---|---|---|---|---|---|
| IT/security | | | | | | |
| Privacy | | | | | | |
