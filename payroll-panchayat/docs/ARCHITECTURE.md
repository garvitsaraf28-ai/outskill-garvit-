# Architecture

## Overview

```
 Browser (React app, served as static files)
   │  HTTPS, same origin; session cookie is HttpOnly; X-CSRF-Token header on writes
   ▼
 Cloudflare Worker "payroll-panchayat"
   ├─ Static assets (dist/client)  ← every path except /api/* and /auth/* (no Worker code runs)
   ├─ /auth/*   Google OIDC sign-in, sign-out, dev sign-in (non-production only)
   ├─ /api/*    requireUser → me (employee) · desk (HR/Finance) · admin · insights
   └─ scheduled() every 15 min: SLA escalations, auto-close, campaign deadlines, housekeeping
   │
   ├─ D1 (SQLite)  - all data; money in paise; times as epoch ms; dates as IST YYYY-MM-DD
   ├─ Google (accounts.google.com, oauth2.googleapis.com) - sign-in only
   ├─ Gmail API (optional, off by default) - notification emails without payroll details
   └─ Slack incoming webhook (optional, off by default) - P1 / SLA alerts with ticket IDs only
```

One deployable unit keeps the free-tier footprint small: static files are served by
Cloudflare without invoking the Worker, and the Worker handles only API calls.

## Code structure

| Path | Purpose |
|---|---|
| `src/shared/constants.ts` | Roles, the 14 statuses and allowed transitions, priorities, payment statuses, root causes, notices |
| `src/shared/dates.ts` | IST helpers, DD MMM YYYY formatting, payroll months and cycles, salary credit date |
| `src/shared/sla.ts` | Business-time arithmetic (hours, working days, holidays), due dates, SLA states, priority suggestion |
| `src/shared/ids.ts` | Ticket and campaign code formats |
| `src/shared/money.ts` | Paise parsing/formatting, signed differences |
| `src/shared/csv.ts` | Formula-safe CSV writer and RFC 4180 parser |
| `src/shared/schemas.ts` | Zod schemas for every request (used by forms and server) |
| `src/shared/metrics.ts` | Metric definitions shown in analytics and reports |
| `src/shared/people-list.ts`, `roster-split.ts` | Pasted access-list parsing; splitting a roster CSV of any size into 500-row parts with whole-file duplicate checks |
| `src/worker/auth.ts` | OIDC flow, sessions, CSRF, role middleware, go-live check on every request |
| `src/worker/portal.ts` | Go-live gate (set-up / open / paused), recorded approvals, the go-live checklist |
| `src/worker/tickets.ts` | Access rules, ticket creation, lifecycle actions, employee and staff views |
| `src/worker/routes/*.ts` | HTTP routes (employee, desk, admin, insights) |
| `src/worker/cron.ts` | Scheduled maintenance |
| `src/app/` | React app: `pages/employee`, `pages/desk`, `pages/insights`, `pages/admin` |

## Data model (D1)

Main tables (see `migrations/0001_schema.sql`):

- **People:** `users`, `employee_profiles` (employee ID, location, department, designation, employment status), `user_roles` (role + optional HR location scope), `sessions` (hash of the token only), `oauth_states`, `external_access_grants` (former employees).
- **Reference:** `locations`, `departments`, `ticket_categories`, `ticket_subcategories`, `sla_policies`, `escalation_rules`, `routing_rules`, `holidays`, `settings`, `payroll_cycles` (headcount processed).
- **Tickets:** `tickets` (snapshot of the employee's details at submission, workflow and SLA fields, `version` for optimistic locking), `ticket_sequences`, `ticket_comments` (visibility `employee` / `internal`), `ticket_status_history`, `ticket_assignments`, `sla_events`, `financial_adjustments`, `root_cause_records`, `employee_feedback`, `attachments` (metadata only; feature off).
- **Campaigns and appointments:** `campaigns`, `campaign_hr_reps`, `appointment_sessions`, `appointment_slots`, `appointment_bookings`.
- **Other:** `notifications`, `kb_articles`, `saved_views`, `audit_logs`, `rate_limits`.

## Key mechanisms

### Sign-in and sessions
1. `/auth/login` stores `state`, `nonce` and a PKCE verifier in `oauth_states` and redirects to Google (with `hd` when a single domain is configured).
2. `/auth/callback` exchanges the code, verifies the ID token signature against Google's keys (RS256), issuer, audience, expiry, nonce and `email_verified`.
3. Employees: the email domain and the token's `hd` must be in the allowed domains (from the `ALLOWED_EMAIL_DOMAINS` variable or Settings - **never hard-coded**), and the person must be on the roster (`users`). `BOOTSTRAP_ADMIN_EMAILS` lets the first admin in.
4. Former employees: the exact personal email must have an active, unexpired grant; the session is limited to Full & Final tickets and lasts 2 hours.
5. A random 256-bit token goes into an HttpOnly, Secure, SameSite=Lax cookie (`__Host-` prefix on HTTPS); only its SHA-256 is stored. Sessions expire after 12 hours or 120 idle minutes; revoking a user or changing roles deletes their sessions.
6. Every state-changing request needs the per-session CSRF token in `X-CSRF-Token` and a same-origin `Origin`.

### Access control
- Employees reach tickets only through queries that include `employee_user_id = <their id>`; anything else returns 404 (the same answer as "does not exist"). Ticket codes are never used as authorisation.
- Staff scope (`staffScopeSql` / `staffCanSee`): admin - all; HR - tickets in their locations (or all); Finance - tickets that involve Finance; anyone - tickets assigned to them. Staff never see their own payroll ticket on the desk.
- Field-level: the employee view omits priority, internal notes, validation fields, approving authority, escalation level, root cause and correction amounts. Correction amounts in exports are limited to Finance and admins.

### Ticket IDs
`PP-YYYYMM-LOC-NNNN` - payroll month chosen by the employee and the location's code.
Generated inside one D1 batch (a transaction): an upsert increments
`ticket_sequences(payroll_month, location_code)` and the ticket row is inserted with
`INSERT … SELECT printf('%04d', last_value)`. `ticket_code` is UNIQUE. Sequences are never
decremented, so numbers are not reused even when a ticket is cancelled. The browser sends
an idempotency key; `UNIQUE(created_by, idempotency_key)` turns retries and double clicks
into the same ticket.

### Lifecycle
Fourteen statuses with an explicit transition table (`STAFF_TRANSITIONS`). Rules enforced
on the server: a resolution note visible to the employee before *Resolution
Communicated* / *Resolved*; no *Resolved* / *Closed* while a correction is pending,
approved or scheduled; *Financial Adjustment Pending* needs a recorded correction;
duplicates only between tickets of the same employee. Every change uses optimistic
locking (`version`) so two people cannot overwrite each other silently. Reopening restarts
the resolution clock.

### SLAs
Configurable per priority (default P1 2 h / 1 day, P2 4 h / 2 days, P3 and P4 1 day / 5
days). Time counts only within business hours (default 09:30-18:30 IST, Monday-Friday)
and excludes holidays (company-wide or per location). Pauses need a reason; resuming
moves the resolution due time by the paused business minutes. States: on track, at risk
(under 25 % of the time left), overdue, met, met late, paused.

### Escalations (cron)
Every 15 minutes the Worker reads open tickets (via the status index), evaluates the
escalation rules (acknowledgement overdue, resolution at risk, resolution overdue,
overdue by more than a business day) and inserts one `sla_events` row per ticket, rule
and due time - a unique index makes each escalation fire once. Notifications go to the
owner, the location's HR or admins. It also closes resolved tickets after the reopen
window (unless a correction is open), moves campaigns past their deadline to *Under
review*, and once an hour removes expired sessions and old read notifications.

### Appointments
Sessions generate fixed slots. Double booking is prevented by the database: partial
unique indexes allow one live booking per slot and one per employee per campaign; an
optional session maximum is checked inside the same statement.

### Notifications
In-app notifications always; email (Gmail API) and Slack only when configured and
switched on. Titles are generic ("PP-202611-BLR-0004 has a resolution ready") and never
include amounts or descriptions.

### Limits that shaped the design
D1 limits bound parameters per query and queries per invocation, and the free Workers
plan limits CPU time per request. Lists of IDs are therefore passed as one JSON
parameter (`json_each`), bulk actions are set-based, notifications for many people are
one statement, and frequent reads use indexes (`migrations/0003_read_efficiency.sql`).
See [COST_AND_USAGE.md](COST_AND_USAGE.md).
