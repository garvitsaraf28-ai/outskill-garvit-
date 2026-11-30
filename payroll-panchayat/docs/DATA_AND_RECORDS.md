# Data and records

Where everything in The Payroll Panchayat is saved, and how to keep documentation
alongside it. Admins can see the live version of this page in the app under
**Admin → Records & data**.

## One place

Everything is saved in a single Cloudflare D1 database named `payroll_panchayat`, inside
the company's own Cloudflare account. The portal keeps no data in spreadsheets, email,
chat, browser storage or any other service. Connections to the portal are encrypted (HTTPS).

| What | Stored in | What it contains | Who can see it |
|---|---|---|---|
| People (the access list) | `users`, `employee_profiles`, `user_roles` | Work email, name, employee ID, location, department, designation, employment status, roles | Admins |
| Tickets | `tickets` | What the employee submitted: payroll month, category, title, description and any amounts they entered (stored in paise) | The employee, People & Culture for that location, Finance when brought in, admins |
| Messages | `ticket_comments` (visibility `employee`) | The conversation, information requests, resolution notes | Same as the ticket |
| Internal notes | `ticket_comments` (visibility `internal`) | Notes staff write to each other | Staff on the ticket and admins - never the employee |
| Status history | `ticket_status_history` | Every status change, who made it, when, and the reason | Same as the ticket |
| Assignments and SLA events | `ticket_assignments`, `sla_events` | Owner changes, SLA pauses and escalations | Staff and admins |
| Salary corrections | `financial_adjustments` | Discrepancy, approved correction, payroll month, payment status, dates | Finance, People & Culture, admins; the employee sees the status and dates |
| Root causes | `root_cause_records` | Why it happened; corrective and preventive action | Staff and admins |
| Feedback | `employee_feedback` | Rating and comments after resolution | The employee and the staff who can see the ticket |
| Appointments | `appointment_sessions`, `appointment_slots`, `appointment_bookings` | Panchayat sessions and bookings | The employee, People & Culture, admins |
| Full & Final access | `external_access_grants` | A former employee's personal Google email, with an expiry | People & Culture and admins |
| Notifications | `notifications` | Ticket ID and a status phrase - never amounts or what was written | The recipient |
| Audit log | `audit_logs` | Sign-ins, changes, case-record views, exports and downloads, settings, approvals, go-live changes - IDs and field names, not ticket text | Admins |
| Settings | `settings` | Configuration, the go-live status and the recorded approvals | Admins |

**Never stored:** Aadhaar, PAN, bank account numbers, passwords, OTPs or files. The
form does not ask for them and attachments are switched off.

## Documentation side by side

| Need | Use | Contains | Notes |
|---|---|---|---|
| A formal record of one case | **Case record** (ticket → *Case record* → print or save as PDF) | Details, what the employee wrote, key dates, correction, root cause, feedback, full history with dates | Internal notes are left out, and the record says how many were left out. Opening one is written to the audit log |
| A register of all cases | **Ticket register** (Records & data → *Download register*) | One row per ticket, every field including description, resolution notes, correction, root cause and feedback | Admin only. Internal notes are never included. Fetched 500 rows at a time and joined in the browser, so it works for any size |
| The conversations | **Message log** (Records & data → *Download messages*) | Every employee-visible message, ticket by ticket, in order | Admin only. Internal notes are never included |
| A filtered list for daily work | **Queue export** (Ticket queue → *Export CSV*) | The tickets in the current filter, without descriptions or messages | Amounts only for Finance and admins |
| Who did what | **Audit log** (Admin → Audit log) | Actions with actor and time | Kept in the same database; export it for independent retention if required |
| Leadership summary | **Monthly report** (Insights → Monthly report → Print) | Counts, rates, categories, root causes, actions | No names or descriptions |

Every download is written to the audit log with the person, the time and the number of
rows. Spreadsheet formulas in the files are neutralised, so a cell can never run as a
formula.

**Where copies go.** A downloaded or printed record leaves the portal's protections. Keep
copies only in a location IT has approved for confidential HR records, with access limited
to the people who need it. Never use a public link, a personal drive or an open shared
folder, and delete working copies when you are done.

## How long records are kept

- Closed, duplicate and cancelled tickets are kept for the **retention period** in Admin → Settings. The default of 84 months is a placeholder; People & Culture and legal must agree the real period, and the go-live checklist asks for that confirmation.
- Nothing is deleted automatically. After the period, an admin removes old closed tickets in **Admin → Data retention**. That deletion is permanent and is recorded in the audit log, so take an export first.
- Removing someone's access keeps their tickets.

## Backups

- **Short term:** Cloudflare D1 keeps a point-in-time history of the database (Time Travel) that IT can restore from. How far back depends on the plan; IT should confirm the current limit.
- **Long term:** IT exports the whole database each month (`wrangler d1 export`) and keeps the file in company storage approved for confidential HR data.

The steps are in [BACKUP_RECOVERY.md](BACKUP_RECOVERY.md). Test a restore once before launch.

## Requests about personal data

If an employee asks what the portal holds about them, an admin can print the case records
of that employee's tickets. Every request about personal data goes to the privacy contact
shown on the `/privacy` page, who decides under Outskill's own policy. The portal records
facts; it does not set that policy.
