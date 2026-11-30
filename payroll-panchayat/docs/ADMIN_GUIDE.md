# Guide for People & Culture, Finance and admins

## Roles

| Role | Sees | Can do |
|---|---|---|
| Employee (everyone) | Their own tickets only | Raise, reply, accept, dispute, reopen (within the window), cancel (before a resolution), give feedback, book a slot |
| HR (People Partner / HR Executive) | Tickets for the locations in their scope, plus tickets assigned to them | Everything on the desk: workflow, internal notes, assignment, priority, SLA pause, corrections, root cause, duplicates, bulk actions, campaigns sessions, appointments, help-article drafts, former-employee access |
| Finance / Payroll administrator | Tickets that involve Finance, plus tickets assigned to them | Finance validation, corrections (amounts, dates, payment status), internal notes, workflow, export with amounts, headcount per payroll |
| CHRO / admin | Everything | All of the above plus the go-live checklist and pause switch, the access list and roles, roster import, records and downloads, settings, categories, SLAs, holidays, routing, publishing help articles, audit log, data retention |

Nobody sees their own payroll ticket on the desk - another person must handle it.

## Go-live checklist and the pause switch (Admin → Go-live checklist)

A new installation is in **set-up mode**: only HR, Finance and admins can sign in;
employees are told the portal is not open yet, and the server refuses their requests.
Use test content only while in set-up mode.

The checklist shows what is done and what is still required (company domain, access
list, roles, People & Culture confirmations, privacy contact, IT/security approval,
privacy approval, and the deployment items IT handles). To open:

1. Tick the People & Culture confirmations only after each review has actually happened.
2. Add the privacy contact shown on the public `/privacy` page.
3. Record the IT/security and the privacy approvals: approver name, role, date and a reference to the written approval (email subject, ticket or document). Keep the written approval in People & Culture's records.
4. **Open to employees** and type `OPEN`. The server checks everything again.

**Pause the portal** (with a reason) signs every employee out at once and shows them a
"paused" message; staff keep working and nothing is deleted. Reopen from the same page.
Every change here is in the audit log. Approvals cannot be removed while the portal is open.

## The access list (Admin → Access list & roles)

Only email addresses on this list can sign in - a company Google account alone is not
enough. The page shows how many people have access.

- **Add people by email:** paste a list - plain emails, `Name <email>`, `email, Name` or two columns copied from a spreadsheet. Only company-domain addresses are accepted; the result lists anything refused and why. People whose access was removed get it back; people already on the list are left as they are. If no name is given it is taken from the email and replaced by the Google account name at first sign-in.
- **Add one person** lets you enter the employee ID, location, department, designation and roles at the same time.
- **Remove access:** open the person → *Remove access* → *Confirm*. They are signed out everywhere at once; their tickets are kept. *Restore access* undoes it.
- Roles (HR with locations, Finance, Admin) are given by opening the person. At least one admin must always remain; keep two.

## Records & data (Admin → Records & data)

Shows where everything is saved (one database in the company's Cloudflare account), live
counts of each kind of record, and the documentation tools: the printable **case
record** of a ticket (ticket → *Case record*), the **ticket register** (one row per ticket,
every detail) and the **message log** (every message the employee could see). Internal
notes are never included. Downloads are built 500 rows at a time, ask you to confirm how
you will store the file, and are recorded in the audit log. See
[DATA_AND_RECORDS.md](DATA_AND_RECORDS.md).

## The monthly rhythm

The defaults below are configurable (Admin → Settings → Monthly cadence).

1. **Salary credit day** - create the campaign `PPC-YYYYMM` (Service desk → Campaigns), set the submission window, write the announcement and open it. Add in-person sessions per office and/or a virtual session.
2. **Triage (day 1)** - acknowledge new tickets, assign owners, correct priorities if needed. The *Unassigned* and *Overdue* lists on the dashboard are the starting point.
3. **Validation (days 2-3)** - check against payroll records; send to Finance (*Awaiting Finance Response*) where needed; ask employees for details (*Request information*).
4. **Panchayat sessions (day 3)** - see the day view under Service desk → Appointments; mark attendance.
5. **Resolution (by day 5)** - write a clear resolution note to the employee, record the root cause and any correction.
6. **Reporting (by day 7)** - Insights → Monthly report; print or save as PDF for leadership.

## Working a ticket

Open it from the queue. The left side shows the employee's details, the description
and the activity; the right side holds the controls.

- **Reply to employee** - visible to the employee. **Internal note** - staff only (shown with an amber *Internal* badge; never visible to the employee or in exports). **Request information** - asks the employee and moves the ticket to *Awaiting Employee Response*; their reply moves it back to *Under Review*.
- **Workflow** - only valid next statuses are offered. *Resolution Communicated* and *Resolved* need an employee-facing resolution note.
- **Owner and priority** - changing priority needs a reason and recalculates the SLA due times.
- **SLA** - pause only for reasons outside the team's control (for example waiting for a bank); the reason is recorded and the due time moves out when you resume.
- **Internal fields** - payroll validation, finance validation (Finance only), expected resolution date, approving authority (a role, not a person's private details), finance involvement.
- **Financial correction** - discrepancy and approved correction with direction (owed to the employee / to recover), the payroll month it goes into, status and dates. While it is pending, approved or scheduled the ticket cannot be resolved or closed; marking it *Paid* needs the paid date and notifies the employee.
- **Root cause** - category, whether a payroll error was confirmed, whether it was preventable, corrective and preventive actions with owner and target date. These feed the analytics and the monthly report.
- **Duplicate** - link to the original ticket of the same employee; the employee is told where their query is handled.

If someone else changed the ticket while you were working, you will see "changed meanwhile" - the latest version loads and nothing is overwritten.

### The 14 statuses

Submitted · Acknowledged · Under Review · Awaiting Employee Response · Awaiting Finance
Response · Awaiting Business Approval · Discussion Scheduled · Resolution Communicated ·
Financial Adjustment Pending · Resolved · Closed · Reopened · Duplicate · Cancelled.

Employees can accept a resolution (→ Resolved, or straight to Closed if already resolved),
dispute it or reopen within the reopen window (default 7 days), and cancel before a
resolution is shared. Resolved tickets close automatically after the reopen window
unless a correction is still open.

### Priorities and SLAs (defaults - change in Admin → SLAs)

| Priority | Example | Acknowledge | Resolve |
|---|---|---|---|
| P1 Critical | Salary not credited at all | 2 business hours | 1 business day |
| P2 High | Incorrect salary, material deduction | 4 business hours | 2 business days |
| P3 Medium | Attendance, incentives, reimbursements | 1 business day | 5 business days |
| P4 Low | General clarification | 1 business day | 5 business days |

The suggested priority comes from the subcategory; "salary completely unpaid" makes it P1;
"reported before" raises it one level (not above P2). Escalations notify the owner, the
location's HR and admins as configured.

## The queue

Filters: search (ticket ID, title, employee name or ID), view (open, mine, unassigned,
critical, overdue, awaiting employee/Finance, corrections pending, resolved, closed),
status, priority, SLA state, location, category, owner, payroll month, sort.
**Save view** keeps a filter set for one-click reuse. **Board** groups the current
results by stage. **Bulk actions** (HR/admin): acknowledge, move to Under Review, close
resolved tickets, assign or unassign - each ticket is checked again and the result tells
you which ones could not change and why.

**Export CSV** downloads the filtered list (fetched 500 rows at a time, so large exports work). It never contains descriptions or comments;
amounts are included only for Finance and admins; spreadsheet formulas are neutralised;
every export is audited. Store exports only in approved locations and delete them when
done.

## Appointments

Service desk → Campaigns → a campaign → **Add session** creates slots (10/15/20/30 minutes).
Employees book one slot per campaign (they can reschedule until the cut-off). The
database refuses double bookings. Service desk → Appointments shows a day view: mark
*Attended* or *No-show*, cancel a booking (the employee is notified) or block a free slot.
Cancelling a session notifies everyone booked on it.

## Analytics and the monthly report

Insights → Analytics shows counts, rates and charts for a range of payroll months, with
an info tip on every metric (see [METRICS.md](METRICS.md)). Tickets per 100 employees and
the error rate need the headcount processed per payroll (Admin → Payroll cycles); until
it is entered they show as *unavailable*. HR users see their own scope and no
company-wide rates. Every chart has a *Table* view.

Insights → Monthly report produces the executive summary for one payroll month: highlights,
comparison with the previous month, categories, root causes, actions, P1 tickets,
sessions and corrections. It contains ticket IDs and counts only - no names or
descriptions. Use **Print / save as PDF**.

## Help articles

Admin → Knowledge base. The starter articles are drafts describing how the portal works
and what to check; they avoid stating Outskill policies or statutory rates. HR can edit
drafts; only an admin can publish, and should publish only content People & Culture has
approved. Editing a published article requires an admin.

## People, roster and former employees

- **Roster import** keeps the access list current in bulk. Files of any size (up to 10,000 people) are checked and sent in parts of 500 rows automatically; duplicate emails and employee IDs are found across the whole file. Always run the dry run first - nothing is imported unless the whole file is clean. *Remove access for people not in this file* is for complete rosters only; the dry run shows how many would lose access, and admins are never removed. If an import stops part-way, it is safe to run it again.
- Marking someone *Exited* ends their employee access. To let them follow a Full & Final query, use **Former employees → Grant access** with their exact personal Google email and an expiry (up to 180 days). They will see and raise Full & Final tickets only.
- Changing someone's roles or access signs them out immediately.

## Audit and retention

Admin → Audit log lists sign-ins, ticket changes, case-record views, exports and record
downloads, access-list and role changes, settings changes, approvals, go-live changes and
maintenance runs (no payroll descriptions are written to the audit log). Admin → Data
retention shows closed tickets older than the retention period; deleting them is
permanent - take a backup first.
