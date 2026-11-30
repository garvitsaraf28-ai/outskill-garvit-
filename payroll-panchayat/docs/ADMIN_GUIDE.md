# Guide for People & Culture, Finance and admins

## Roles

| Role | Sees | Can do |
|---|---|---|
| Employee (everyone) | Their own tickets only | Raise, reply, accept, dispute, reopen (within the window), cancel (before a resolution), give feedback, book a slot |
| HR (People Partner / HR Executive) | Tickets for the locations in their scope, plus tickets assigned to them | Everything on the desk: workflow, internal notes, assignment, priority, SLA pause, corrections, root cause, duplicates, bulk actions, campaigns sessions, appointments, help-article drafts, former-employee access |
| Finance / Payroll administrator | Tickets that involve Finance, plus tickets assigned to them | Finance validation, corrections (amounts, dates, payment status), internal notes, workflow, export with amounts, headcount per payroll |
| CHRO / admin | Everything | All of the above plus people and roles, roster import, settings, categories, SLAs, holidays, routing, publishing help articles, audit log, data retention |

Nobody sees their own payroll ticket on the desk - another person must handle it.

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

**Export CSV** downloads the filtered list. It never contains descriptions or comments;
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

- **Roster import** keeps the employee list current (only roster members can sign in). Always run the dry run first. *Revoke access for people not in this file* is for complete rosters only; admins are never revoked.
- Marking someone *Exited* ends their employee access. To let them follow a Full & Final query, use **Former employees → Grant access** with their exact personal Google email and an expiry (up to 180 days). They will see and raise Full & Final tickets only.
- Changing someone's roles or access signs them out immediately.

## Audit and retention

Admin → Audit log lists sign-ins, ticket changes, exports, role changes, settings changes
and maintenance runs (no payroll descriptions are written to the audit log). Admin → Data
retention shows closed tickets older than the retention period; deleting them is
permanent - take a backup first.
