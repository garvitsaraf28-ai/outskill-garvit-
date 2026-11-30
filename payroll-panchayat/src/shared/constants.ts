// Domain vocabulary shared by the Worker (API) and the React app.
// Everything organisation-specific that HR may want to change lives in the
// database (categories, SLA policies, settings) - not here. These are the
// fixed parts of the product: statuses, the transitions between them, roles.

export const APP_NAME = 'The Payroll Panchayat';
export const APP_TAGLINE = 'Money matters. Clarity matters more.';
export const APP_DESCRIPTION = 'Your monthly payroll help desk.';

export const ROLES = ['employee', 'hr', 'finance', 'admin'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABELS: Record<Role | 'former', string> = {
  employee: 'Employee',
  hr: 'People Partner / HR Executive',
  finance: 'Finance / Payroll Administrator',
  admin: 'CHRO / Super Admin',
  former: 'Former employee (F&F only)',
};

export const STATUSES = [
  'submitted',
  'acknowledged',
  'under_review',
  'awaiting_employee',
  'awaiting_finance',
  'awaiting_business_approval',
  'discussion_scheduled',
  'resolution_communicated',
  'financial_adjustment_pending',
  'resolved',
  'closed',
  'reopened',
  'duplicate',
  'cancelled',
] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABELS: Record<Status, string> = {
  submitted: 'Submitted',
  acknowledged: 'Acknowledged',
  under_review: 'Under Review',
  awaiting_employee: 'Awaiting Employee Response',
  awaiting_finance: 'Awaiting Finance Response',
  awaiting_business_approval: 'Awaiting Business Approval',
  discussion_scheduled: 'Discussion Scheduled',
  resolution_communicated: 'Resolution Communicated',
  financial_adjustment_pending: 'Financial Adjustment Pending',
  resolved: 'Resolved',
  closed: 'Closed',
  reopened: 'Reopened',
  duplicate: 'Duplicate',
  cancelled: 'Cancelled',
};

/** Coarse grouping used for colours, filters and "open" counts. */
export type StatusGroup = 'new' | 'active' | 'waiting' | 'resolution' | 'done';
export const STATUS_GROUP: Record<Status, StatusGroup> = {
  submitted: 'new',
  acknowledged: 'active',
  under_review: 'active',
  reopened: 'active',
  awaiting_employee: 'waiting',
  awaiting_finance: 'waiting',
  awaiting_business_approval: 'waiting',
  discussion_scheduled: 'waiting',
  resolution_communicated: 'resolution',
  financial_adjustment_pending: 'resolution',
  resolved: 'done',
  closed: 'done',
  duplicate: 'done',
  cancelled: 'done',
};
export const OPEN_STATUSES: Status[] = STATUSES.filter((s) => !['resolved', 'closed', 'duplicate', 'cancelled'].includes(s));
export const TERMINAL_STATUSES: Status[] = ['closed', 'duplicate', 'cancelled'];

/**
 * Transitions People & Culture / Finance may make from the desk. Employee
 * actions (reply, accept, dispute, reopen, cancel) are separate endpoints
 * with their own rules. Duplicate is set through its own action because it
 * needs the original ticket.
 */
export const STAFF_TRANSITIONS: Record<Status, Status[]> = {
  submitted: ['acknowledged', 'under_review', 'awaiting_employee', 'cancelled'],
  acknowledged: ['under_review', 'awaiting_employee', 'awaiting_finance', 'awaiting_business_approval', 'discussion_scheduled', 'resolution_communicated', 'cancelled'],
  under_review: ['awaiting_employee', 'awaiting_finance', 'awaiting_business_approval', 'discussion_scheduled', 'resolution_communicated', 'financial_adjustment_pending', 'resolved', 'cancelled'],
  awaiting_employee: ['under_review', 'resolution_communicated', 'cancelled'],
  awaiting_finance: ['under_review', 'awaiting_business_approval', 'resolution_communicated', 'financial_adjustment_pending'],
  awaiting_business_approval: ['under_review', 'awaiting_finance', 'resolution_communicated', 'financial_adjustment_pending'],
  discussion_scheduled: ['under_review', 'awaiting_finance', 'resolution_communicated', 'financial_adjustment_pending'],
  resolution_communicated: ['under_review', 'financial_adjustment_pending', 'resolved'],
  financial_adjustment_pending: ['under_review', 'resolved'],
  resolved: ['closed', 'reopened'],
  closed: ['reopened'],
  reopened: ['acknowledged', 'under_review', 'awaiting_employee', 'awaiting_finance', 'resolution_communicated'],
  duplicate: [],
  cancelled: [],
};

/** Moving into these needs an employee-visible resolution note. */
export const NEEDS_RESOLUTION_NOTE: Status[] = ['resolution_communicated', 'resolved'];
/** Cannot be entered while a financial adjustment is still open. */
export const BLOCKED_BY_OPEN_ADJUSTMENT: Status[] = ['resolved', 'closed'];

export const PRIORITIES = ['P1', 'P2', 'P3', 'P4'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABELS: Record<Priority, string> = {
  P1: 'P1 - Critical',
  P2: 'P2 - High',
  P3: 'P3 - Medium',
  P4: 'P4 - Low',
};

export const PREFERRED_RESOLUTION = ['portal', 'email', 'panchayat_in_person', 'virtual_one_on_one'] as const;
export type PreferredResolution = (typeof PREFERRED_RESOLUTION)[number];
export const PREFERRED_RESOLUTION_LABELS: Record<PreferredResolution, string> = {
  portal: 'Resolution through the ticketing portal',
  email: 'Resolution over official email',
  panchayat_in_person: 'In-person discussion during The Payroll Panchayat',
  virtual_one_on_one: 'Virtual one-on-one discussion',
};

export const COMMENT_KINDS = ['comment', 'info_request', 'resolution', 'system'] as const;
export type CommentKind = (typeof COMMENT_KINDS)[number];
export const VISIBILITIES = ['employee', 'internal'] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export const VALIDATION_STATUSES = ['not_started', 'in_progress', 'validated', 'discrepancy_found', 'not_applicable'] as const;
export type ValidationStatus = (typeof VALIDATION_STATUSES)[number];
export const VALIDATION_LABELS: Record<ValidationStatus, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  validated: 'Validated - no discrepancy',
  discrepancy_found: 'Discrepancy found',
  not_applicable: 'Not applicable',
};

export const PAYMENT_STATUSES = ['pending_approval', 'approved', 'scheduled', 'paid', 'not_required', 'cancelled'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pending_approval: 'Pending approval',
  approved: 'Approved',
  scheduled: 'Scheduled in payroll',
  paid: 'Paid / corrected',
  not_required: 'Not required',
  cancelled: 'Cancelled',
};
/** An adjustment in one of these blocks Resolved / Closed. */
export const OPEN_PAYMENT_STATUSES: PaymentStatus[] = ['pending_approval', 'approved', 'scheduled'];

export const ROOT_CAUSE_CATEGORIES = [
  'attendance_data',
  'input_delay',
  'calculation_error',
  'policy_misinterpretation',
  'system_configuration',
  'statutory_change',
  'bank_or_transfer',
  'employee_data_change',
  'communication_gap',
  'no_error_clarification',
  'other',
] as const;
export type RootCauseCategory = (typeof ROOT_CAUSE_CATEGORIES)[number];
export const ROOT_CAUSE_LABELS: Record<RootCauseCategory, string> = {
  attendance_data: 'Attendance / leave data',
  input_delay: 'Late or missing payroll input',
  calculation_error: 'Calculation error',
  policy_misinterpretation: 'Policy applied incorrectly',
  system_configuration: 'System / configuration',
  statutory_change: 'Statutory or tax change',
  bank_or_transfer: 'Bank / transfer issue',
  employee_data_change: 'Employee data change not processed',
  communication_gap: 'Communication gap',
  no_error_clarification: 'No error - clarification only',
  other: 'Other',
};

export const CAMPAIGN_STATUSES = ['draft', 'open', 'under_review', 'session_scheduled', 'completed', 'archived'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];
export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  draft: 'Draft',
  open: 'Open for submissions',
  under_review: 'Under review',
  session_scheduled: 'Session scheduled',
  completed: 'Completed',
  archived: 'Archived',
};

export const SESSION_MODES = ['in_person', 'virtual'] as const;
export type SessionMode = (typeof SESSION_MODES)[number];

export const FEEDBACK_SCALE: Record<number, string> = {
  1: 'Very dissatisfied',
  2: 'Dissatisfied',
  3: 'Neutral',
  4: 'Satisfied',
  5: 'Very satisfied',
};

export const DECLARATION_TEXT =
  'I confirm that the information provided is accurate to the best of my knowledge. I understand that this information will be used by authorised People & Culture and Finance representatives for payroll query resolution.';

export const CONFIDENTIALITY_NOTICE =
  'Your query is visible only to you and to the People & Culture and Finance representatives authorised to resolve it. Please do not share Aadhaar, PAN, bank account numbers, passwords or OTPs here.';

/** Location codes used in ticket IDs. Locations themselves are configurable. */
export const DEFAULT_LOCATION_CODES = ['BLR', 'HYD', 'BBSR', 'OTH'] as const;
