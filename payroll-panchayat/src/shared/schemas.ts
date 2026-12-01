// Input schemas shared by the React forms (instant feedback) and the Worker
// (the authority - every request is validated again on the server).

import { z } from 'zod';
import {
  CAMPAIGN_STATUSES, COMMENT_KINDS, PAYMENT_STATUSES, PREFERRED_RESOLUTION, PRIORITIES, ROLES,
  ROOT_CAUSE_CATEGORIES, SESSION_MODES, STATUSES, VALIDATION_STATUSES, VISIBILITIES,
} from './constants';
import { MAX_PAISE } from './money';

const text = (max: number) => z.string().trim().max(max);
const required = (max: number, label: string) => z.string().trim().min(1, `${label} is required`).max(max, `${label} is too long`);
const paise = z.number().int().min(0).max(MAX_PAISE).nullable().optional();
const payrollMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a payroll month');
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date');
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
const uuid = z.string().uuid();

export const ticketCreateSchema = z.object({
  idempotencyKey: z.string().uuid(),
  employeeCode: required(40, 'Employee ID'),
  locationId: z.number().int().positive({ message: 'Choose your office location' }),
  departmentId: z.number().int().positive({ message: 'Choose your department' }),
  designation: text(120).optional().default(''),
  payrollMonth,
  categoryId: z.number().int().positive({ message: 'Choose a category' }),
  subcategoryId: z.number().int().positive({ message: 'Choose a subcategory' }),
  title: required(140, 'Query title').min(5, 'Please describe the query in a few more words'),
  description: required(5000, 'Description').min(20, 'Please add a little more detail (at least 20 characters)'),
  expectedAmountPaise: paise,
  actualAmountPaise: paise,
  previouslyReported: z.boolean(),
  previousTicketId: uuid.nullable().optional(),
  salaryUnpaid: z.boolean().nullable().optional(),
  preferredResolution: z.enum(PREFERRED_RESOLUTION),
  preferredContactTime: text(120).optional().default(''),
  campaignId: z.number().int().positive().nullable().optional(),
  declarationAccepted: z.literal(true, { errorMap: () => ({ message: 'Please accept the declaration' }) }),
}).superRefine((v, ctx) => {
  if (v.previouslyReported && !v.previousTicketId) {
    // allowed: the earlier report may predate this portal - nothing to link
  }
  if (!v.previouslyReported && v.previousTicketId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['previousTicketId'], message: 'Only link a previous ticket if this was reported before' });
  }
});
export type TicketCreateInput = z.infer<typeof ticketCreateSchema>;

export const commentSchema = z.object({
  body: required(5000, 'Message'),
  visibility: z.enum(VISIBILITIES).default('employee'),
  kind: z.enum(COMMENT_KINDS).default('comment'),
});

export const statusChangeSchema = z.object({
  version: z.number().int().nonnegative(),
  to: z.enum(STATUSES),
  note: text(5000).optional().default(''),
  noteVisibility: z.enum(VISIBILITIES).optional().default('employee'),
});

export const assignSchema = z.object({
  version: z.number().int().nonnegative(),
  ownerId: uuid.nullable(),
  team: z.enum(['hr', 'finance']).optional(),
});

export const prioritySchema = z.object({
  version: z.number().int().nonnegative(),
  priority: z.enum(PRIORITIES),
  reason: required(500, 'Reason'),
});

export const slaPauseSchema = z.object({ version: z.number().int().nonnegative(), reason: required(500, 'Reason') });

export const internalFieldsSchema = z.object({
  version: z.number().int().nonnegative(),
  payrollValidationStatus: z.enum(VALIDATION_STATUSES).optional(),
  financeValidationStatus: z.enum(VALIDATION_STATUSES).optional(),
  expectedResolutionDate: isoDay.nullable().optional(),
  approvingAuthority: text(120).optional(),
  financeInvolved: z.boolean().optional(),
});

export const adjustmentSchema = z.object({
  version: z.number().int().nonnegative(),
  discrepancyPaise: z.number().int().min(-MAX_PAISE).max(MAX_PAISE).nullable().optional(),
  approvedCorrectionPaise: z.number().int().min(-MAX_PAISE).max(MAX_PAISE).nullable().optional(),
  adjustmentPayrollMonth: payrollMonth.nullable().optional(),
  paymentStatus: z.enum(PAYMENT_STATUSES),
  committedDate: isoDay.nullable().optional(),
  actualCorrectionDate: isoDay.nullable().optional(),
  notes: text(2000).optional().default(''),
});

export const rootCauseSchema = z.object({
  version: z.number().int().nonnegative(),
  category: z.enum(ROOT_CAUSE_CATEGORIES),
  description: text(2000).optional().default(''),
  confirmedError: z.boolean(),
  preventable: z.boolean().nullable().optional(),
  correctiveAction: text(2000).optional().default(''),
  preventiveAction: text(2000).optional().default(''),
  actionOwner: text(120).optional().default(''),
  targetDate: isoDay.nullable().optional(),
});

export const duplicateSchema = z.object({ version: z.number().int().nonnegative(), originalCode: required(40, 'Original ticket ID') });

export const employeeActionSchema = z.object({ reason: text(2000).optional().default('') });

export const feedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  resolvedSatisfactorily: z.boolean().nullable().optional(),
  timely: z.boolean().nullable().optional(),
  clearCommunication: z.boolean().nullable().optional(),
  comments: text(2000).optional().default(''),
});

export const bulkSchema = z.object({
  ids: z.array(uuid).min(1).max(100),
  action: z.enum(['assign', 'status']),
  ownerId: uuid.nullable().optional(),
  to: z.enum(STATUSES).optional(),
});

export const campaignSchema = z.object({
  name: required(120, 'Campaign name'),
  payrollMonth,
  opensOn: isoDay,
  closesOn: isoDay,
  status: z.enum(CAMPAIGN_STATUSES).default('draft'),
  locationId: z.number().int().positive().nullable().optional(),
  announcement: text(4000).optional().default(''),
  hrRepIds: z.array(uuid).max(50).optional().default([]),
}).refine((v) => v.closesOn >= v.opensOn, { path: ['closesOn'], message: 'Deadline must be on or after the opening date' });

export const sessionSchema = z.object({
  locationId: z.number().int().positive().nullable().optional(),
  mode: z.enum(SESSION_MODES),
  date: isoDay,
  startTime: hhmm,
  endTime: hhmm,
  slotMinutes: z.union([z.literal(10), z.literal(15), z.literal(20), z.literal(30)]),
  maxAppointments: z.number().int().min(1).max(200).nullable().optional(),
  hrRepId: uuid.nullable().optional(),
  meetingLink: z.string().trim().url().max(500).nullable().optional().or(z.literal('')),
  venue: text(200).optional().default(''),
}).refine((v) => v.endTime > v.startTime, { path: ['endTime'], message: 'End time must be after the start time' });

export const bookingSchema = z.object({ slotId: z.number().int().positive(), ticketId: uuid.nullable().optional() });

export const userPatchSchema = z.object({
  name: text(120).optional(),
  status: z.enum(['active', 'revoked']).optional(),
  roles: z.array(z.object({ role: z.enum(ROLES), locationId: z.number().int().positive().nullable().optional() })).optional(),
  employeeCode: text(40).optional(),
  locationId: z.number().int().positive().nullable().optional(),
  departmentId: z.number().int().positive().nullable().optional(),
  designation: text(120).optional(),
  employmentStatus: z.enum(['active', 'exited']).optional(),
});

export const userCreateSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  name: required(120, 'Name'),
  employeeCode: text(40).optional().default(''),
  locationId: z.number().int().positive().nullable().optional(),
  departmentId: z.number().int().positive().nullable().optional(),
  designation: text(120).optional().default(''),
  roles: z.array(z.object({ role: z.enum(ROLES), locationId: z.number().int().positive().nullable().optional() })).optional().default([]),
});

export const payrollCycleSchema = z.object({
  employeesProcessed: z.number().int().min(0).max(1_000_000).nullable(),
  salaryCreditDate: isoDay.nullable().optional(),
  notes: text(500).optional().default(''),
});

export const rosterImportSchema = z.object({ csv: z.string().min(1).max(2_000_000), dryRun: z.boolean().default(true), revokeMissing: z.boolean().default(false) });

export const categorySchema = z.object({
  name: required(120, 'Name'),
  description: text(500).optional().default(''),
  defaultPriority: z.enum(PRIORITIES),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(1000).default(100),
  isFnf: z.boolean().optional(),
});
export const subcategorySchema = z.object({
  categoryId: z.number().int().positive(),
  name: required(120, 'Name'),
  defaultPriority: z.enum(PRIORITIES),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(1000).default(100),
  asksUnpaid: z.boolean().default(false),
});

export const slaPolicySchema = z.object({
  policies: z.array(z.object({
    priority: z.enum(PRIORITIES),
    ackValue: z.number().int().min(1).max(1000),
    ackUnit: z.enum(['hours', 'days']),
    resolutionValue: z.number().int().min(1).max(1000),
    resolutionUnit: z.enum(['hours', 'days']),
  })).length(4),
});

export const holidaySchema = z.object({ date: isoDay, name: required(120, 'Name'), locationId: z.number().int().positive().nullable().optional() });

export const routingRuleSchema = z.object({
  locationId: z.number().int().positive().nullable().optional(),
  categoryId: z.number().int().positive().nullable().optional(),
  priority: z.enum(PRIORITIES).nullable().optional(),
  assigneeId: uuid,
  team: z.enum(['hr', 'finance']).default('hr'),
});

export const escalationRuleSchema = z.object({
  rules: z.array(z.object({
    trigger: z.enum(['ack_breach', 'resolution_at_risk', 'resolution_breach', 'resolution_breach_1d']),
    priority: z.enum(PRIORITIES).nullable().optional(),
    notifyRole: z.enum(['owner', 'hr', 'admin']),
  })).max(30),
});

export const settingsSchema = z.object({
  allowedEmailDomains: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/)).max(10).optional(),
  brandPrimary: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  logoUrl: z.string().trim().max(500).optional(),
  businessHours: z.object({ start: hhmm, end: hhmm, workingDays: z.array(z.number().int().min(0).max(6)).min(1).max(7) }).optional(),
  cycle: z.object({ startDay: z.number().int().min(1).max(28), endDay: z.number().int().min(1).max(28) }).optional(),
  reopenWindowDays: z.number().int().min(0).max(90).optional(),
  autoCloseResolved: z.boolean().optional(),
  bookingChangeCutoffHours: z.number().int().min(0).max(72).optional(),
  maxTicketsPerHour: z.number().int().min(1).max(100).optional(),
  attachmentsEnabled: z.boolean().optional(),
  emailNotifications: z.boolean().optional(),
  slackNotifications: z.boolean().optional(),
  retentionMonths: z.number().int().min(12).max(120).optional(),
  cadence: z.object({
    triageDays: z.number().int().min(0).max(30), validationDays: z.number().int().min(0).max(30),
    sessionDays: z.number().int().min(0).max(30), closureDays: z.number().int().min(0).max(30), reportingDays: z.number().int().min(0).max(30),
  }).optional(),
  departments: z.array(z.object({ id: z.number().int().positive().optional(), name: required(80, 'Department'), isActive: z.boolean() })).max(100).optional(),
  selfEnrollment: z.boolean().optional(),
  privacyContact: text(300).optional(),
  retentionConfirmed: z.boolean().optional(),
  slaReviewed: z.boolean().optional(),
  kbReviewed: z.boolean().optional(),
});

export const approvalSchema = z.object({
  name: required(120, 'Approver name'),
  role: required(120, 'Approver role'),
  date: isoDay,
  reference: text(300).optional().default(''),
});

export const bulkAddSchema = z.object({
  entries: z.array(z.object({ email: z.string().trim().toLowerCase().max(254), name: text(120).optional().default('') })).min(1).max(500),
});

// dryRun only counts; a real run must carry confirm: 'REVOKE'.
export const revokeMissingSchema = z.object({
  emails: z.array(z.string().trim().toLowerCase().max(254)).min(1).max(10000),
  confirm: z.literal('REVOKE').optional(),
  dryRun: z.boolean().default(false),
});

export const kbArticleSchema = z.object({
  title: required(160, 'Title'),
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase words separated by hyphens').max(80),
  body: required(30000, 'Body'),
  categoryId: z.number().int().positive().nullable().optional(),
  status: z.enum(['draft', 'published']),
});

export const formerAccessSchema = z.object({
  employeeUserId: uuid,
  personalEmail: z.string().trim().toLowerCase().email(),
  expiresOn: isoDay,
});

export const savedViewSchema = z.object({ name: required(60, 'Name'), query: z.record(z.string(), z.string()).default({}) });

export const devLoginSchema = z.object({ email: z.string().trim().toLowerCase().email() });

/** First message of a failed parse, for compact API errors. */
export function firstIssue(err: z.ZodError): string {
  const i = err.issues[0];
  return i ? (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message) : 'Invalid input';
}
