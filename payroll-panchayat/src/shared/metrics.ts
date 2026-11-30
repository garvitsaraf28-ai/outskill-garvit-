// Metric definitions shown next to every number on the analytics pages and in
// the executive report, so leadership reads the same definition the code uses.

export interface MetricDefinition { label: string; definition: string; unavailableWhen?: string }

export const METRIC_DEFINITIONS: Record<string, MetricDefinition> = {
  tickets: {
    label: 'Tickets raised',
    definition: 'Tickets submitted for the selected payroll month(s), counted by the payroll month the employee chose. Includes tickets later marked duplicate or cancelled unless stated.',
  },
  ticketsPer100: {
    label: 'Tickets per 100 employees',
    definition: 'Tickets for the payroll month divided by the number of employees processed in that payroll run, multiplied by 100.',
    unavailableWhen: 'The headcount processed for that payroll month has not been entered under Admin > Payroll cycles.',
  },
  confirmedErrors: {
    label: 'Confirmed payroll errors',
    definition: 'Tickets whose root-cause record is marked "confirmed payroll error". Queries answered by explanation (no error) are not counted.',
  },
  errorRate: {
    label: 'Confirmed error rate',
    definition: 'Confirmed payroll errors for the payroll month divided by employees processed in that run, multiplied by 100.',
    unavailableWhen: 'The headcount processed for that payroll month has not been entered.',
  },
  ackCompliance: {
    label: 'Acknowledgement SLA met',
    definition: 'Share of tickets acknowledged on or before the acknowledgement due time, among tickets that have been acknowledged or are already past that due time. Due times use business hours, weekends and the holiday calendar.',
  },
  resolutionCompliance: {
    label: 'Resolution SLA met',
    definition: 'Share of tickets whose resolution was communicated on or before the resolution due time (extended by recorded SLA pauses), among tickets with a communicated resolution or already past due. Duplicate and cancelled tickets are excluded.',
  },
  medianAckHours: {
    label: 'Median time to acknowledge',
    definition: 'Median business hours between submission and acknowledgement, for tickets acknowledged in the period.',
  },
  medianResolutionDays: {
    label: 'Median time to resolution',
    definition: 'Median business days (of the configured working day) between submission and the resolution being communicated.',
  },
  reopenRate: {
    label: 'Reopen rate',
    definition: 'Tickets reopened at least once divided by tickets that reached Resolved or Closed.',
  },
  disputeRate: {
    label: 'Dispute rate',
    definition: 'Tickets where the employee disputed the communicated resolution divided by tickets with a communicated resolution.',
  },
  csat: {
    label: 'Employee satisfaction (CSAT)',
    definition: 'Average of the 1-5 ratings employees gave after resolution. "Satisfied" means a rating of 4 or 5. Response rate is ratings received divided by Resolved or Closed tickets.',
    unavailableWhen: 'No ratings were received in the period.',
  },
  outstandingCorrections: {
    label: 'Outstanding corrections',
    definition: 'Financial adjustments in Pending approval, Approved or Scheduled. The amount uses the approved correction where recorded, otherwise the recorded discrepancy. Signed: positive means amounts owed to employees.',
  },
  correctionTurnaround: {
    label: 'Correction turnaround',
    definition: 'Median calendar days from ticket submission to the date the correction was paid, for corrections marked Paid.',
  },
  backlogAge: {
    label: 'Open backlog by age',
    definition: 'Open tickets grouped by calendar days since submission.',
  },
  repeatRate: {
    label: 'Repeat queries',
    definition: 'Tickets where the employee said the issue was reported before, divided by all tickets.',
  },
  campaignAttendance: {
    label: 'Session attendance',
    definition: 'Appointments marked Completed divided by appointments that were booked and not cancelled (Completed + No-show + still Booked).',
  },
};
