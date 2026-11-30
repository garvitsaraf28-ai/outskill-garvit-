# Metric definitions

The same definitions are shown in the app next to each number (source:
`src/shared/metrics.ts`) and printed at the end of the monthly report. Figures are
management information about how payroll queries were handled - they are not statements
of compliance.

**Period.** Analytics group tickets by the *payroll month the employee chose* (the month
salary was credited), not by the date the ticket was raised.

**Scope.** Admins see all locations. HR users see the tickets they are allowed to see
(their locations and tickets assigned to them); Finance sees tickets that involve
Finance. Rates that need company-wide headcount are shown only in unfiltered,
company-wide views.

| Metric | Definition | Unavailable when |
|---|---|---|
| Tickets raised | Tickets for the selected payroll month(s), including ones later marked duplicate or cancelled | - |
| Tickets per 100 employees | Tickets for the payroll month ÷ employees processed in that payroll run × 100 | Headcount for that month not entered (Admin → Payroll cycles), or a filtered/scoped view |
| Confirmed payroll errors | Tickets whose root-cause record says a payroll error was confirmed; clarifications with no error are not counted | - |
| Confirmed error rate | Confirmed errors for the payroll month ÷ employees processed × 100 | Headcount missing |
| Acknowledgement SLA met | Tickets acknowledged on or before the acknowledgement due time ÷ tickets that were acknowledged or are already past that due time. Business hours, working days and holidays apply | No eligible tickets |
| Resolution SLA met | Tickets whose resolution was communicated on or before the resolution due time (extended by recorded pauses) ÷ tickets with a communicated resolution or already past due. Duplicates and cancelled tickets excluded. A reopened ticket restarts its resolution clock | No eligible tickets |
| Median time to acknowledge | Median business hours from submission to acknowledgement | No acknowledged tickets |
| Median time to resolution | Median business days (of the configured working day) from submission to the resolution being communicated | No resolved tickets |
| Reopen rate | Tickets reopened at least once ÷ tickets that reached Resolved or Closed | - |
| Dispute rate | Tickets where the employee disputed the resolution ÷ tickets with a communicated resolution | - |
| Employee rating (CSAT) | Average of 1-5 ratings after resolution; "satisfied" = 4 or 5; response rate = ratings ÷ Resolved or Closed tickets | No ratings |
| Repeat queries | Tickets the employee marked "reported before" ÷ all tickets | - |
| Outstanding corrections | Corrections in Pending approval, Approved or Scheduled. Amount = approved correction where recorded, otherwise the discrepancy. Signed: positive = owed to employees, negative = to recover | Shown to Finance and admins only |
| Correction turnaround | Median calendar days from submission to the date the correction was paid | No paid corrections |
| Open backlog by age | Open tickets by calendar days since submission (0-2, 3-5, 6-10, over 10) | - |
| Session attendance | Appointments marked Completed ÷ (Completed + No-show + still Booked) | No bookings |

**Desk dashboard** (service desk, not the analytics page): open counts are live; "Resolution
SLA met", "Avg time to resolution" (calendar hours) and "Employee rating" cover the last
30 days.

**Not estimated.** When an input is missing - for example headcount - the metric shows as
unavailable. The app never fills gaps with assumed numbers.
