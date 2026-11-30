// Tickets: access control, creation (atomic IDs), lifecycle and the two views
// (employee-facing and desk). Every rule here is enforced on the server.

import {
  BLOCKED_BY_OPEN_ADJUSTMENT, NEEDS_RESOLUTION_NOTE, OPEN_PAYMENT_STATUSES, OPEN_STATUSES, PREFERRED_RESOLUTION_LABELS,
  PRIORITY_LABELS, STAFF_TRANSITIONS, STATUS_LABELS, type Priority, type Status,
} from '../shared/constants';
import { addMonths, monthLabel, payrollCycleLabel, payrollMonthFor } from '../shared/dates';
import { describeDifference } from '../shared/money';
import { businessMinutesBetween, computeDueDates, slaState, suggestPriority, type BusinessCalendar } from '../shared/sla';
import type { TicketCreateInput } from '../shared/schemas';
import { loadCalendar, loadSettings, loadSlaPolicies, type Settings } from './config';
import {
  bad, bool, conflict, enforceRate, forbidden, HttpError, notFound, now, placeholders, unprocessable, uuid, yes,
  type AuthUser, type Env,
} from './lib';
import { adminRecipients, audit, hrRecipients, notify, slackAlert } from './notify';

export interface TicketRow {
  id: string; ticket_code: string; idempotency_key: string; employee_user_id: string; created_by: string;
  employee_name: string; employee_email: string; employee_code: string; designation: string;
  location_id: number; location_code: string; department_id: number | null; payroll_month: string; campaign_id: number | null;
  category_id: number; subcategory_id: number; title: string; description: string;
  expected_amount_paise: number | null; actual_amount_paise: number | null; previously_reported: number; previous_ticket_id: string | null;
  salary_unpaid: number | null; preferred_resolution: string; preferred_contact_time: string;
  status: Status; priority: Priority; priority_suggested: Priority; priority_reason: string;
  assigned_owner_id: string | null; assigned_team: 'hr' | 'finance'; finance_involved: number;
  payroll_validation_status: string; finance_validation_status: string; expected_resolution_date: string | null; approving_authority: string;
  duplicate_of_ticket_id: string | null; escalation_level: number;
  sla_ack_due_at: number; sla_resolution_due_at: number; sla_paused_at: number | null; sla_paused_minutes: number;
  acknowledged_at: number | null; resolution_communicated_at: number | null; resolved_at: number | null; closed_at: number | null;
  reopened_count: number; employee_confirmation: 'accepted' | 'disputed' | null; first_response_at: number | null;
  version: number; created_at: number; updated_at: number;
}

export const empLink = (id: string) => `/tickets/${id}`;
export const deskLink = (id: string) => `/desk/tickets/${id}`;

// ------------------------------------------------------------------ access

export type Access = 'staff' | 'employee' | null;

export function staffCanSee(user: AuthUser, t: Pick<TicketRow, 'employee_user_id' | 'location_id' | 'assigned_owner_id' | 'finance_involved' | 'assigned_team'>): boolean {
  if (user.kind !== 'employee' || !user.isStaff) return false;
  if (user.isAdmin) return true;
  if (t.employee_user_id === user.id) return false; // nobody works their own payroll ticket
  if (t.assigned_owner_id === user.id) return true;
  if (user.isHr && (user.hrLocations === 'all' || user.hrLocations.includes(t.location_id))) return true;
  if (user.isFinance && (yes(t.finance_involved) || t.assigned_team === 'finance')) return true;
  return false;
}

/** SQL predicate on alias `t` matching staffCanSee. */
export function staffScopeSql(user: AuthUser): { sql: string; params: unknown[] } {
  if (user.isAdmin) return { sql: '1=1', params: [] };
  const ors: string[] = ['t.assigned_owner_id = ?'];
  const params: unknown[] = [user.id];
  if (user.isHr) {
    if (user.hrLocations === 'all') ors.push('1=1');
    else if (user.hrLocations.length) { ors.push(`t.location_id IN (${placeholders(user.hrLocations.length)})`); params.push(...user.hrLocations); }
  }
  if (user.isFinance) ors.push("(t.finance_involved = 1 OR t.assigned_team = 'finance')");
  return { sql: `((${ors.join(' OR ')}) AND t.employee_user_id <> ?)`, params: [...params, user.id] };
}

async function isFnfCategory(db: D1Database, categoryId: number): Promise<boolean> {
  return yes((await db.prepare('SELECT is_fnf FROM ticket_categories WHERE id = ?').bind(categoryId).first<{ is_fnf: number }>())?.is_fnf);
}

export async function loadTicket(db: D1Database, id: string): Promise<TicketRow> {
  const t = await db.prepare('SELECT * FROM tickets WHERE id = ?').bind(id).first<TicketRow>();
  if (!t) throw notFound('Ticket not found.');
  return t;
}

/** Employee access: own tickets only (former employees: own Full & Final tickets only). Same 404 either way. */
export async function loadOwnTicket(db: D1Database, user: AuthUser, id: string): Promise<TicketRow> {
  const t = await db.prepare('SELECT * FROM tickets WHERE id = ? AND employee_user_id = ?').bind(id, user.id).first<TicketRow>();
  if (!t) throw notFound('Ticket not found.');
  if (user.kind === 'former' && !(await isFnfCategory(db, t.category_id))) throw notFound('Ticket not found.');
  return t;
}
export async function loadStaffTicket(db: D1Database, user: AuthUser, id: string): Promise<TicketRow> {
  const t = await db.prepare('SELECT * FROM tickets WHERE id = ?').bind(id).first<TicketRow>();
  if (!t || !staffCanSee(user, t)) throw notFound('Ticket not found.');
  return t;
}

// ------------------------------------------------------------------ lookups

export interface Lookups {
  categories: Map<number, { name: string; is_fnf: number }>;
  subcategories: Map<number, { name: string; category_id: number }>;
  locations: Map<number, { code: string; name: string }>;
  departments: Map<number, string>;
  users: Map<string, { name: string; email: string }>;
}
export async function loadLookups(db: D1Database, userIds: string[] = []): Promise<Lookups> {
  const ids = [...new Set(userIds.filter(Boolean))];
  const [c, s, l, d, u] = await db.batch([
    db.prepare('SELECT id, name, is_fnf FROM ticket_categories'),
    db.prepare('SELECT id, name, category_id FROM ticket_subcategories'),
    db.prepare('SELECT id, code, name FROM locations'),
    db.prepare('SELECT id, name FROM departments'),
    db.prepare('SELECT id, name, email FROM users WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)),
  ]);
  return {
    categories: new Map((c.results as { id: number; name: string; is_fnf: number }[]).map((r) => [r.id, r])),
    subcategories: new Map((s.results as { id: number; name: string; category_id: number }[]).map((r) => [r.id, r])),
    locations: new Map((l.results as { id: number; code: string; name: string }[]).map((r) => [r.id, r])),
    departments: new Map((d.results as { id: number; name: string }[]).map((r) => [r.id, r.name])),
    users: new Map((u.results as { id: string; name: string; email: string }[]).map((r) => [r.id, r])),
  };
}

// ------------------------------------------------------------------ SLA view

export function slaView(t: TicketRow, cal: BusinessCalendar, at = now()) {
  const done = ['duplicate', 'cancelled'].includes(t.status);
  const resolutionDoneAt = t.resolution_communicated_at ?? t.resolved_at;
  return {
    ackDueAt: t.sla_ack_due_at,
    resolutionDueAt: t.sla_resolution_due_at,
    paused: t.sla_paused_at !== null,
    pausedMinutes: t.sla_paused_minutes,
    ack: done ? 'not_applicable' : slaState({ startAt: t.created_at, dueAt: t.sla_ack_due_at, doneAt: t.acknowledged_at, now: at, cal }),
    resolution: done ? 'not_applicable' : slaState({ startAt: t.created_at, dueAt: t.sla_resolution_due_at, doneAt: resolutionDoneAt, now: at, paused: t.sla_paused_at !== null, cal }),
    ageMinutes: Math.max(0, Math.round((at - t.created_at) / 60_000)),
  };
}

// ------------------------------------------------------------------ views

interface CommentRow { id: number; author_id: string | null; author_role: string; visibility: string; kind: string; body: string; created_at: number }
interface HistoryRow { id: number; from_status: string | null; to_status: string; changed_by: string | null; reason: string; created_at: number }

async function timeline(db: D1Database, t: TicketRow, staff: boolean, lk: Lookups) {
  const [c, h, a, e] = await db.batch([
    db.prepare(`SELECT * FROM ticket_comments WHERE ticket_id = ? ${staff ? '' : "AND visibility = 'employee'"} ORDER BY created_at, id`).bind(t.id),
    db.prepare('SELECT * FROM ticket_status_history WHERE ticket_id = ? ORDER BY created_at, id').bind(t.id),
    db.prepare(staff ? 'SELECT * FROM ticket_assignments WHERE ticket_id = ? ORDER BY created_at, id' : 'SELECT * FROM ticket_assignments WHERE 0').bind(...(staff ? [t.id] : [])),
    db.prepare(staff ? 'SELECT * FROM sla_events WHERE ticket_id = ? ORDER BY created_at, id' : 'SELECT * FROM sla_events WHERE 0').bind(...(staff ? [t.id] : [])),
  ]);
  const name = (id: string | null) => (id ? lk.users.get(id)?.name ?? 'Someone' : 'System');
  const items: Record<string, unknown>[] = [];
  for (const r of c.results as unknown as CommentRow[]) {
    items.push({
      type: 'comment', id: `c${r.id}`, at: r.created_at, kind: r.kind, visibility: r.visibility, body: r.body,
      author: r.author_role === 'employee' ? (r.author_id === t.employee_user_id ? t.employee_name : name(r.author_id)) : staff ? name(r.author_id) : 'People & Culture',
      authorRole: r.author_role,
    });
  }
  for (const r of h.results as unknown as HistoryRow[]) {
    items.push({ type: 'status', id: `h${r.id}`, at: r.created_at, from: r.from_status, to: r.to_status, toLabel: STATUS_LABELS[r.to_status as Status] ?? r.to_status, by: staff ? name(r.changed_by) : undefined, reason: staff ? r.reason : undefined });
  }
  for (const r of a.results as { id: number; assigned_to: string | null; team: string; assigned_by: string | null; created_at: number }[]) {
    items.push({ type: 'assignment', id: `a${r.id}`, at: r.created_at, to: r.assigned_to ? name(r.assigned_to) : 'Unassigned', team: r.team, by: name(r.assigned_by) });
  }
  for (const r of e.results as { id: number; kind: string; reason: string; data: string; actor_id: string | null; created_at: number }[]) {
    items.push({ type: 'sla', id: `s${r.id}`, at: r.created_at, kind: r.kind, reason: r.reason, data: JSON.parse(r.data || '{}'), by: name(r.actor_id) });
  }
  return items.sort((x, y) => (x.at as number) - (y.at as number));
}

function base(t: TicketRow, lk: Lookups, settings: Settings) {
  return {
    id: t.id, code: t.ticket_code, status: t.status, statusLabel: STATUS_LABELS[t.status],
    payrollMonth: t.payroll_month, payrollMonthLabel: monthLabel(t.payroll_month), payrollCycle: payrollCycleLabel(t.payroll_month, settings.cycle),
    location: lk.locations.get(t.location_id)?.name ?? '', locationCode: t.location_code, locationId: t.location_id,
    department: t.department_id ? lk.departments.get(t.department_id) ?? '' : '', departmentId: t.department_id,
    category: lk.categories.get(t.category_id)?.name ?? '', categoryId: t.category_id,
    subcategory: lk.subcategories.get(t.subcategory_id)?.name ?? '', subcategoryId: t.subcategory_id,
    title: t.title, description: t.description,
    expectedAmountPaise: t.expected_amount_paise, actualAmountPaise: t.actual_amount_paise,
    difference: describeDifference(t.expected_amount_paise, t.actual_amount_paise),
    previouslyReported: yes(t.previously_reported), salaryUnpaid: bool(t.salary_unpaid),
    preferredResolution: t.preferred_resolution, preferredResolutionLabel: PREFERRED_RESOLUTION_LABELS[t.preferred_resolution as keyof typeof PREFERRED_RESOLUTION_LABELS] ?? t.preferred_resolution,
    preferredContactTime: t.preferred_contact_time,
    employee: { name: t.employee_name, email: t.employee_email, code: t.employee_code, designation: t.designation },
    owner: t.assigned_owner_id ? { id: t.assigned_owner_id, name: lk.users.get(t.assigned_owner_id)?.name ?? '' } : null,
    createdAt: t.created_at, updatedAt: t.updated_at, acknowledgedAt: t.acknowledged_at,
    resolutionCommunicatedAt: t.resolution_communicated_at, resolvedAt: t.resolved_at, closedAt: t.closed_at,
    employeeConfirmation: t.employee_confirmation, reopenedCount: t.reopened_count, version: t.version,
  };
}

export async function employeeView(env: Env, user: AuthUser, t: TicketRow) {
  const settings = await loadSettings(env.DB);
  const lk = await loadLookups(env.DB, [t.assigned_owner_id ?? '']);
  const [prev, dup, fb, booking, adj] = await env.DB.batch([
    env.DB.prepare('SELECT id, ticket_code FROM tickets WHERE id = ? AND employee_user_id = ?').bind(t.previous_ticket_id ?? '', user.id),
    env.DB.prepare('SELECT id, ticket_code FROM tickets WHERE id = ? AND employee_user_id = ?').bind(t.duplicate_of_ticket_id ?? '', user.id),
    env.DB.prepare('SELECT rating, resolved_satisfactorily, timely, clear_communication, comments, created_at FROM employee_feedback WHERE ticket_id = ?').bind(t.id),
    env.DB.prepare(`SELECT b.id, b.status, s.starts_at, s.ends_at, se.mode, se.meeting_link, se.venue FROM appointment_bookings b
       JOIN appointment_slots s ON s.id = b.slot_id JOIN appointment_sessions se ON se.id = b.session_id
       WHERE b.ticket_id = ? AND b.employee_user_id = ? AND b.status = 'booked'`).bind(t.id, user.id),
    env.DB.prepare('SELECT payment_status, actual_correction_date, committed_date FROM financial_adjustments WHERE ticket_id = ?').bind(t.id),
  ]);
  const windowOk = reopenAllowed(t, settings);
  const adjRow = adj.results[0] as { payment_status: string; actual_correction_date: string | null; committed_date: string | null } | undefined;
  return {
    ...base(t, lk, settings),
    owner: t.assigned_owner_id ? { name: lk.users.get(t.assigned_owner_id)?.name ?? 'People & Culture' } : null,
    previousTicket: prev.results[0] ?? null,
    duplicateOf: dup.results[0] ?? null,
    feedback: fb.results[0] ?? null,
    appointment: booking.results[0] ?? null,
    correction: adjRow ? { status: adjRow.payment_status, committedDate: adjRow.committed_date, completedOn: adjRow.actual_correction_date } : null,
    actions: {
      canReply: !['closed', 'duplicate', 'cancelled'].includes(t.status),
      canAccept: ['resolution_communicated', 'resolved'].includes(t.status) && t.employee_confirmation !== 'accepted',
      canDispute: ['resolution_communicated', 'financial_adjustment_pending'].includes(t.status) || (['resolved', 'closed'].includes(t.status) && windowOk),
      canReopen: ['resolved', 'closed'].includes(t.status) && windowOk,
      canCancel: ['submitted', 'acknowledged', 'under_review', 'awaiting_employee'].includes(t.status),
      canGiveFeedback: ['resolved', 'closed'].includes(t.status) && fb.results.length === 0,
      reopenUntil: t.resolved_at ? t.resolved_at + settings.reopenWindowDays * 86_400_000 : null,
    },
    timeline: await timeline(env.DB, t, false, lk),
  };
}

export async function staffView(env: Env, user: AuthUser, t: TicketRow) {
  const settings = await loadSettings(env.DB);
  const scope = staffScopeSql(user);
  const [adj, rca, fb, prev, dup, assignees, booking, others] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM financial_adjustments WHERE ticket_id = ?').bind(t.id),
    env.DB.prepare('SELECT * FROM root_cause_records WHERE ticket_id = ?').bind(t.id),
    env.DB.prepare('SELECT * FROM employee_feedback WHERE ticket_id = ?').bind(t.id),
    env.DB.prepare('SELECT id, ticket_code, status FROM tickets WHERE id = ?').bind(t.previous_ticket_id ?? ''),
    env.DB.prepare('SELECT id, ticket_code, status FROM tickets WHERE id = ?').bind(t.duplicate_of_ticket_id ?? ''),
    env.DB.prepare('SELECT DISTINCT author_id FROM ticket_comments WHERE ticket_id = ? UNION SELECT DISTINCT changed_by FROM ticket_status_history WHERE ticket_id = ? UNION SELECT assigned_to FROM ticket_assignments WHERE ticket_id = ? UNION SELECT assigned_by FROM ticket_assignments WHERE ticket_id = ? UNION SELECT actor_id FROM sla_events WHERE ticket_id = ?')
      .bind(t.id, t.id, t.id, t.id, t.id),
    env.DB.prepare(`SELECT b.status, s.starts_at, se.mode FROM appointment_bookings b JOIN appointment_slots s ON s.id = b.slot_id
       JOIN appointment_sessions se ON se.id = b.session_id WHERE b.ticket_id = ? ORDER BY b.created_at DESC LIMIT 1`).bind(t.id),
    // Other tickets from the same employee - only those this staff member may see.
    env.DB.prepare(`SELECT t.id, t.ticket_code, t.status, t.title, t.created_at FROM tickets t WHERE t.employee_user_id = ? AND t.id <> ? AND ${scope.sql}
       ORDER BY t.created_at DESC LIMIT 10`).bind(t.employee_user_id, t.id, ...scope.params),
  ]);
  const ids = (assignees.results as { author_id: string | null }[]).map((r) => r.author_id ?? '').concat(t.assigned_owner_id ?? '');
  const lk = await loadLookups(env.DB, ids);
  const cal = await loadCalendar(env.DB, settings, t.location_id);
  const adjRow = adj.results[0] as Record<string, unknown> | undefined;
  const rcaRow = rca.results[0] as Record<string, unknown> | undefined;
  return {
    ...base(t, lk, settings),
    priority: t.priority, priorityLabel: PRIORITY_LABELS[t.priority], prioritySuggested: t.priority_suggested, priorityReason: t.priority_reason,
    team: t.assigned_team, financeInvolved: yes(t.finance_involved),
    payrollValidationStatus: t.payroll_validation_status, financeValidationStatus: t.finance_validation_status,
    expectedResolutionDate: t.expected_resolution_date, approvingAuthority: t.approving_authority,
    escalationLevel: t.escalation_level, firstResponseAt: t.first_response_at,
    sla: slaView(t, cal),
    allowedTransitions: STAFF_TRANSITIONS[t.status],
    adjustment: adjRow ? {
      discrepancyPaise: adjRow.discrepancy_paise, approvedCorrectionPaise: adjRow.approved_correction_paise,
      adjustmentPayrollMonth: adjRow.adjustment_payroll_month, paymentStatus: adjRow.payment_status,
      committedDate: adjRow.committed_date, actualCorrectionDate: adjRow.actual_correction_date, notes: adjRow.notes, updatedAt: adjRow.updated_at,
    } : null,
    rootCause: rcaRow ? {
      category: rcaRow.category, description: rcaRow.description, confirmedError: yes(rcaRow.confirmed_error), preventable: bool(rcaRow.preventable),
      correctiveAction: rcaRow.corrective_action, preventiveAction: rcaRow.preventive_action, actionOwner: rcaRow.action_owner, targetDate: rcaRow.target_date,
    } : null,
    feedback: fb.results[0] ?? null,
    previousTicket: prev.results[0] ?? null,
    duplicateOf: dup.results[0] ?? null,
    appointment: booking.results[0] ?? null,
    otherTicketsFromEmployee: others.results,
    timeline: await timeline(env.DB, t, true, lk),
  };
}

function reopenAllowed(t: TicketRow, settings: Settings): boolean {
  const since = t.resolved_at ?? t.closed_at;
  return !!since && now() - since <= settings.reopenWindowDays * 86_400_000;
}

// ------------------------------------------------------------------ create

export async function createTicket(env: Env, user: AuthUser, input: TicketCreateInput, waitUntil: (p: Promise<unknown>) => void) {
  const db = env.DB;
  const settings = await loadSettings(db);
  const existing = await db.prepare('SELECT id, ticket_code FROM tickets WHERE created_by = ? AND idempotency_key = ?').bind(user.id, input.idempotencyKey).first<{ id: string; ticket_code: string }>();
  if (existing) return { id: existing.id, code: existing.ticket_code, replayed: true };
  await enforceRate(db, `ticket:${user.id}`, settings.maxTicketsPerHour, 3600_000);

  const [loc, dep, cat, sub, prof] = await db.batch([
    db.prepare('SELECT id, code, name FROM locations WHERE id = ? AND is_active = 1').bind(input.locationId),
    db.prepare('SELECT id FROM departments WHERE id = ? AND is_active = 1').bind(input.departmentId),
    db.prepare('SELECT id, is_fnf FROM ticket_categories WHERE id = ? AND is_active = 1').bind(input.categoryId),
    db.prepare('SELECT id, category_id, default_priority, asks_unpaid, name FROM ticket_subcategories WHERE id = ? AND is_active = 1').bind(input.subcategoryId),
    db.prepare('SELECT employee_code FROM employee_profiles WHERE user_id = ?').bind(user.id),
  ]);
  const location = loc.results[0] as { id: number; code: string; name: string } | undefined;
  const category = cat.results[0] as { id: number; is_fnf: number } | undefined;
  const subcategory = sub.results[0] as { id: number; category_id: number; default_priority: Priority; asks_unpaid: number; name: string } | undefined;
  if (!location) throw bad('Choose a valid office location.');
  if (!dep.results.length) throw bad('Choose a valid department.');
  if (!category || !subcategory || subcategory.category_id !== category.id) throw bad('Choose a valid query category and subcategory.');
  if (user.kind === 'former' && !yes(category.is_fnf)) throw forbidden('Former employees can raise Full and Final Settlement queries only.');

  const current = payrollMonthFor(now(), settings.cycle);
  if (input.payrollMonth > current || input.payrollMonth < addMonths(current, -24)) throw bad('Choose a payroll month from the last two years.');

  if (input.previousTicketId) {
    const prev = await db.prepare('SELECT 1 FROM tickets WHERE id = ? AND employee_user_id = ?').bind(input.previousTicketId, user.id).first();
    if (!prev) throw bad('The linked previous ticket was not found among your tickets.');
  }

  // Employee ID comes from the roster when it has one; otherwise the form value is saved to the profile.
  const rosterCode = (prof.results[0] as { employee_code: string | null } | undefined)?.employee_code ?? null;
  const employeeCode = rosterCode ?? input.employeeCode.trim();
  if (!rosterCode) {
    const taken = await db.prepare('SELECT user_id FROM employee_profiles WHERE employee_code = ? AND user_id <> ?').bind(employeeCode, user.id).first();
    if (taken) throw conflict('This Employee ID is registered to someone else. Please contact People & Culture.', 'employee_code_taken');
  }

  const salaryUnpaid = yes(subcategory.asks_unpaid) ? !!input.salaryUnpaid : null;
  const suggestion = suggestPriority({ defaultPriority: subcategory.default_priority, salaryUnpaid: !!salaryUnpaid, previouslyReported: input.previouslyReported });
  const policies = await loadSlaPolicies(db);
  const cal = await loadCalendar(db, settings, location.id);
  const t = now();
  const due = computeDueDates(t, policies[suggestion.priority], cal);

  // Routing: the most specific matching rule wins; otherwise the unassigned queue.
  const rule = await db.prepare(
    `SELECT r.assignee_id, r.team FROM routing_rules r JOIN users u ON u.id = r.assignee_id AND u.status = 'active'
      WHERE (r.location_id IS NULL OR r.location_id = ?) AND (r.category_id IS NULL OR r.category_id = ?) AND (r.priority IS NULL OR r.priority = ?)
        AND r.assignee_id <> ?
      ORDER BY (r.location_id IS NOT NULL) + (r.category_id IS NOT NULL) + (r.priority IS NOT NULL) DESC, r.id LIMIT 1`,
  ).bind(location.id, category.id, suggestion.priority, user.id).first<{ assignee_id: string; team: 'hr' | 'finance' }>();

  // Campaign: the one given (if valid and open) or the open campaign for this payroll month.
  const today = new Date(t + 330 * 60_000).toISOString().slice(0, 10);
  const campaign = await db.prepare(
    `SELECT id FROM campaigns WHERE status = 'open' AND payroll_month = ? AND (location_id IS NULL OR location_id = ?)
       AND opens_on <= ? AND closes_on >= ? ${input.campaignId ? 'AND id = ?' : ''} ORDER BY location_id IS NULL, id LIMIT 1`,
  ).bind(input.payrollMonth, location.id, today, today, ...(input.campaignId ? [input.campaignId] : [])).first<{ id: number }>();

  const id = uuid();
  const statements = [
    db.prepare(`INSERT INTO ticket_sequences (payroll_month, location_code, last_value) VALUES (?1, ?2, 1)
                ON CONFLICT (payroll_month, location_code) DO UPDATE SET last_value = last_value + 1`).bind(input.payrollMonth, location.code),
    db.prepare(`INSERT INTO tickets (
        id, ticket_code, idempotency_key, employee_user_id, created_by, employee_name, employee_email, employee_code, designation,
        location_id, location_code, department_id, payroll_month, campaign_id, category_id, subcategory_id, title, description,
        expected_amount_paise, actual_amount_paise, previously_reported, previous_ticket_id, salary_unpaid, preferred_resolution,
        preferred_contact_time, status, priority, priority_suggested, priority_reason, assigned_owner_id, assigned_team, finance_involved,
        sla_ack_due_at, sla_resolution_due_at, created_at, updated_at)
      SELECT ?1, 'PP-' || replace(?2, '-', '') || '-' || ?3 || '-' || printf('%04d', last_value), ?4, ?5, ?5, ?6, ?7, ?8, ?9,
        ?10, ?3, ?11, ?2, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, 'submitted', ?24, ?24, ?25, ?26, ?27, ?28, ?29, ?30, ?31, ?31
      FROM ticket_sequences WHERE payroll_month = ?2 AND location_code = ?3`).bind(
      id, input.payrollMonth, location.code, input.idempotencyKey, user.id, user.name, user.email, employeeCode, input.designation ?? '',
      location.id, input.departmentId, campaign?.id ?? null, category.id, subcategory.id, input.title.trim(), input.description.trim(),
      input.expectedAmountPaise ?? null, input.actualAmountPaise ?? null, input.previouslyReported ? 1 : 0, input.previousTicketId ?? null,
      salaryUnpaid === null ? null : salaryUnpaid ? 1 : 0, input.preferredResolution, input.preferredContactTime ?? '',
      suggestion.priority, suggestion.reason, rule?.assignee_id ?? null, rule?.team ?? 'hr', rule?.team === 'finance' ? 1 : 0,
      due.ackDueAt, due.resolutionDueAt, t,
    ),
    db.prepare("INSERT INTO ticket_status_history (ticket_id, from_status, to_status, changed_by, reason, created_at) VALUES (?, NULL, 'submitted', ?, 'Ticket submitted', ?)").bind(id, user.id, t),
  ];
  if (rule) statements.push(db.prepare('INSERT INTO ticket_assignments (ticket_id, assigned_to, team, assigned_by, created_at) VALUES (?,?,?,NULL,?)').bind(id, rule.assignee_id, rule.team, t));
  if (!rosterCode) statements.push(db.prepare('UPDATE employee_profiles SET employee_code = ?, updated_at = ? WHERE user_id = ? AND employee_code IS NULL').bind(employeeCode, t, user.id));
  try {
    await db.batch(statements);
  } catch (e) {
    if (String(e).includes('UNIQUE') && String(e).includes('idempotency_key')) {
      const again = await db.prepare('SELECT id, ticket_code FROM tickets WHERE created_by = ? AND idempotency_key = ?').bind(user.id, input.idempotencyKey).first<{ id: string; ticket_code: string }>();
      if (again) return { id: again.id, code: again.ticket_code, replayed: true };
    }
    throw e;
  }
  const code = (await db.prepare('SELECT ticket_code FROM tickets WHERE id = ?').bind(id).first<{ ticket_code: string }>())!.ticket_code;

  await notify(env, settings, { userIds: [user.id], kind: 'ticket_submitted', ticketId: id, title: `Ticket ${code} registered`, link: empLink(id), emailSubject: `[The Payroll Panchayat] ${code} | Ticket Registered` }, waitUntil);
  const staff = rule ? [rule.assignee_id] : await hrRecipients(db, location.id);
  await notify(env, settings, { userIds: staff.filter((s) => s !== user.id), kind: rule ? 'ticket_assigned' : 'ticket_new', ticketId: id, title: `${rule ? 'Assigned to you' : 'New ticket'}: ${code} (${suggestion.priority})`, link: deskLink(id) }, waitUntil);
  if (suggestion.priority === 'P1') {
    await notify(env, settings, { userIds: (await adminRecipients(db)).filter((s) => s !== user.id), kind: 'ticket_critical', ticketId: id, title: `Critical ticket ${code} (${location.name})`, link: deskLink(id) }, waitUntil);
    waitUntil(slackAlert(env, settings, `New P1 payroll ticket ${code} (${location.name}). Open in the desk: ${env.APP_ORIGIN}${deskLink(id)}`));
  }
  await audit(db, user, 'ticket.create', 'ticket', id, { code, priority: suggestion.priority, payrollMonth: input.payrollMonth, location: location.code });
  return { id, code, replayed: false };
}

// ------------------------------------------------------------------ updates

/** Applies an update guarded by the version the client last saw (optimistic locking). */
async function guardedUpdate(db: D1Database, t: TicketRow, version: number, set: string, params: unknown[], extra: D1PreparedStatement[] = []) {
  if (version !== t.version) throw conflict('This ticket changed while you were working on it. Reload to see the latest version.', 'stale');
  const stmt = db.prepare(`UPDATE tickets SET ${set}, version = version + 1, updated_at = ? WHERE id = ? AND version = ?`).bind(...params, now(), t.id, version);
  const res = await db.batch([stmt, ...extra]);
  if ((res[0].meta?.changes ?? 0) !== 1) throw conflict('This ticket changed while you were working on it. Reload to see the latest version.', 'stale');
}

async function openAdjustment(db: D1Database, ticketId: string): Promise<boolean> {
  const r = await db.prepare(`SELECT payment_status FROM financial_adjustments WHERE ticket_id = ?`).bind(ticketId).first<{ payment_status: string }>();
  return !!r && (OPEN_PAYMENT_STATUSES as string[]).includes(r.payment_status);
}

function historyStmt(db: D1Database, ticketId: string, from: string | null, to: string, by: string | null, reason: string, at = now()) {
  return db.prepare('INSERT INTO ticket_status_history (ticket_id, from_status, to_status, changed_by, reason, created_at) VALUES (?,?,?,?,?,?)').bind(ticketId, from, to, by, reason, at);
}
function commentStmt(db: D1Database, ticketId: string, authorId: string | null, role: string, visibility: 'employee' | 'internal', kind: string, body: string, at = now()) {
  return db.prepare('INSERT INTO ticket_comments (ticket_id, author_id, author_role, visibility, kind, body, created_at) VALUES (?,?,?,?,?,?,?)').bind(ticketId, authorId, role, visibility, kind, body, at);
}
const staffRole = (u: AuthUser) => (u.isAdmin ? 'admin' : u.isHr ? 'hr' : 'finance');

/** Timestamp columns that move with a status change. */
function statusStamps(t: TicketRow, to: Status, at: number): { set: string[]; params: unknown[] } {
  const set: string[] = ['status = ?'];
  const params: unknown[] = [to];
  if (t.status === 'submitted' && !t.acknowledged_at && to !== 'cancelled') { set.push('acknowledged_at = ?'); params.push(at); }
  if ((to === 'resolution_communicated' || to === 'resolved') && !t.resolution_communicated_at) { set.push('resolution_communicated_at = ?'); params.push(at); }
  if (to === 'resolved') { set.push('resolved_at = ?'); params.push(at); }
  if (to === 'closed') { set.push('closed_at = ?'); params.push(at); }
  if (to === 'reopened') { set.push('reopened_count = reopened_count + 1', 'resolved_at = NULL', 'closed_at = NULL'); }
  if (['resolved', 'closed', 'cancelled'].includes(to) && t.sla_paused_at) { set.push('sla_paused_at = NULL'); }
  return { set, params };
}

/** Reopening restarts the resolution clock from now (the first resolution stays in the history). */
async function reopenClock(env: Env, t: TicketRow, at: number): Promise<{ set: string[]; params: unknown[] }> {
  const settings = await loadSettings(env.DB);
  const [policies, cal] = await Promise.all([loadSlaPolicies(env.DB), loadCalendar(env.DB, settings, t.location_id)]);
  const due = computeDueDates(at, policies[t.priority], cal);
  return { set: ['resolution_communicated_at = NULL', 'sla_resolution_due_at = ?', 'sla_paused_minutes = 0', 'sla_paused_at = NULL'], params: [due.resolutionDueAt] };
}

export async function staffChangeStatus(env: Env, user: AuthUser, t: TicketRow, input: { version: number; to: Status; note: string; noteVisibility: 'employee' | 'internal' }, waitUntil: (p: Promise<unknown>) => void) {
  const db = env.DB;
  if (!STAFF_TRANSITIONS[t.status].includes(input.to)) throw unprocessable(`A ticket that is ${STATUS_LABELS[t.status]} cannot move to ${STATUS_LABELS[input.to]}.`, 'transition');
  const note = input.note.trim();
  if (NEEDS_RESOLUTION_NOTE.includes(input.to)) {
    const hasResolution = await db.prepare("SELECT 1 FROM ticket_comments WHERE ticket_id = ? AND kind = 'resolution' AND visibility = 'employee'").bind(t.id).first();
    if (!hasResolution && (!note || input.noteVisibility !== 'employee')) throw unprocessable('Add an employee-facing resolution note before communicating or resolving.', 'resolution_note');
  }
  if (BLOCKED_BY_OPEN_ADJUSTMENT.includes(input.to) && (await openAdjustment(db, t.id))) throw unprocessable('A financial correction is still open on this ticket. Complete it (Paid / Not required) before resolving or closing.', 'adjustment_open');
  if (input.to === 'financial_adjustment_pending') {
    const adj = await db.prepare('SELECT 1 FROM financial_adjustments WHERE ticket_id = ?').bind(t.id).first();
    if (!adj) throw unprocessable('Record the financial adjustment first.', 'adjustment_missing');
  }
  const at = now();
  const { set, params } = statusStamps(t, input.to, at);
  if (input.to === 'reopened') { const r = await reopenClock(env, t, at); set.push(...r.set); params.push(...r.params); }
  const extra = [historyStmt(db, t.id, t.status, input.to, user.id, note && input.noteVisibility === 'internal' ? note : '', at)];
  if (note) {
    const kind = NEEDS_RESOLUTION_NOTE.includes(input.to) && input.noteVisibility === 'employee' ? 'resolution' : input.to === 'awaiting_employee' ? 'info_request' : 'comment';
    extra.push(commentStmt(db, t.id, user.id, staffRole(user), input.noteVisibility, kind, note, at));
    if (input.noteVisibility === 'employee' && !t.first_response_at) { set.push('first_response_at = ?'); params.push(at); }
  }
  if (input.to === 'awaiting_finance') { set.push('finance_involved = 1'); }
  await guardedUpdate(db, t, input.version, set.join(', '), params, extra);

  const settings = await loadSettings(db);
  const messages: Partial<Record<Status, [string, string]>> = {
    acknowledged: ['acknowledged', 'Ticket Acknowledged'], awaiting_employee: ['needs more information from you', 'Additional Information Requested'],
    discussion_scheduled: ['has a discussion scheduled', 'Discussion Scheduled'], resolution_communicated: ['has a resolution ready', 'Resolution Communicated'],
    resolved: ['is resolved - tell us how we did', 'Ticket Resolved'], closed: ['was closed', 'Ticket Closed'], reopened: ['was reopened', 'Ticket Reopened'],
    cancelled: ['was cancelled', 'Ticket Cancelled'],
  };
  const m = messages[input.to];
  await notify(env, settings, {
    userIds: [t.employee_user_id], kind: `status_${input.to}`, ticketId: t.id,
    title: m ? `${t.ticket_code} ${m[0]}` : `${t.ticket_code} is now ${STATUS_LABELS[input.to]}`, link: empLink(t.id),
    emailSubject: `[The Payroll Panchayat] ${t.ticket_code} | ${m ? m[1] : 'Status Updated'}`,
  }, waitUntil);
  if (input.to === 'awaiting_finance') {
    const { results } = await db.prepare("SELECT DISTINCT r.user_id FROM user_roles r JOIN users u ON u.id = r.user_id WHERE r.role_key = 'finance' AND u.status = 'active'").all<{ user_id: string }>();
    await notify(env, settings, { userIds: results.map((r) => r.user_id).filter((x) => x !== user.id), kind: 'finance_requested', ticketId: t.id, title: `Finance input needed on ${t.ticket_code}`, link: deskLink(t.id) }, waitUntil);
  }
  await audit(db, user, 'ticket.status', 'ticket', t.id, { from: t.status, to: input.to });
}

export async function staffComment(env: Env, user: AuthUser, t: TicketRow, input: { body: string; visibility: 'employee' | 'internal'; kind: string }, waitUntil: (p: Promise<unknown>) => void) {
  const db = env.DB;
  if (['duplicate', 'cancelled'].includes(t.status) && input.visibility === 'employee') throw unprocessable('This ticket is closed for replies.');
  const kind = input.kind === 'system' ? 'comment' : input.visibility === 'internal' ? 'comment' : input.kind;
  const at = now();
  const stmts = [commentStmt(db, t.id, user.id, staffRole(user), input.visibility, kind, input.body.trim(), at)];
  if (input.visibility === 'employee' && !t.first_response_at) stmts.push(db.prepare('UPDATE tickets SET first_response_at = ? WHERE id = ? AND first_response_at IS NULL').bind(at, t.id));
  stmts.push(db.prepare('UPDATE tickets SET updated_at = ? WHERE id = ?').bind(at, t.id));
  await db.batch(stmts);
  if (input.visibility === 'employee') {
    const settings = await loadSettings(db);
    await notify(env, settings, {
      userIds: [t.employee_user_id], kind: kind === 'info_request' ? 'info_requested' : 'staff_reply', ticketId: t.id,
      title: kind === 'info_request' ? `People & Culture needs more information on ${t.ticket_code}` : `New reply on ${t.ticket_code}`,
      link: empLink(t.id), emailSubject: `[The Payroll Panchayat] ${t.ticket_code} | ${kind === 'info_request' ? 'Additional Information Requested' : 'New Response'}`,
    }, waitUntil);
  }
  await audit(db, user, input.visibility === 'internal' ? 'ticket.internal_note' : 'ticket.reply', 'ticket', t.id, { kind });
}

export async function employeeReply(env: Env, user: AuthUser, t: TicketRow, body: string, waitUntil: (p: Promise<unknown>) => void) {
  const db = env.DB;
  if (['closed', 'duplicate', 'cancelled'].includes(t.status)) throw unprocessable('This ticket is closed. Reopen it or raise a new ticket.');
  await enforceRate(db, `comment:${user.id}`, 60, 3600_000);
  const at = now();
  const stmts = [commentStmt(db, t.id, user.id, 'employee', 'employee', 'comment', body.trim(), at), db.prepare('UPDATE tickets SET updated_at = ?, version = version + 1 WHERE id = ?').bind(at, t.id)];
  if (t.status === 'awaiting_employee') {
    stmts.push(db.prepare("UPDATE tickets SET status = 'under_review' WHERE id = ? AND status = 'awaiting_employee'").bind(t.id));
    stmts.push(historyStmt(db, t.id, 'awaiting_employee', 'under_review', null, 'Employee responded', at));
  }
  await db.batch(stmts);
  const settings = await loadSettings(db);
  const to = t.assigned_owner_id ? [t.assigned_owner_id] : await hrRecipients(db, t.location_id);
  await notify(env, settings, { userIds: to.filter((x) => x !== user.id), kind: 'employee_reply', ticketId: t.id, title: `New response from the employee on ${t.ticket_code}`, link: deskLink(t.id) }, waitUntil);
}

export async function employeeAction(env: Env, user: AuthUser, t: TicketRow, action: 'accept' | 'dispute' | 'reopen' | 'cancel', reason: string, waitUntil: (p: Promise<unknown>) => void) {
  const db = env.DB;
  const settings = await loadSettings(db);
  const at = now();
  let to: Status | null = null;
  const set: string[] = [];
  const params: unknown[] = [];
  const stmts: D1PreparedStatement[] = [];
  if (action === 'accept') {
    if (!['resolution_communicated', 'resolved'].includes(t.status)) throw unprocessable('There is no resolution to accept yet.');
    set.push("employee_confirmation = 'accepted'");
    if (t.status === 'resolved') to = 'closed';
    else if (!(await openAdjustment(db, t.id))) to = 'resolved';
  } else if (action === 'cancel') {
    if (!['submitted', 'acknowledged', 'under_review', 'awaiting_employee'].includes(t.status)) throw unprocessable('This ticket can no longer be cancelled.');
    to = 'cancelled';
  } else {
    const inWindow = reopenAllowed(t, settings);
    const okStatus = action === 'dispute'
      ? ['resolution_communicated', 'financial_adjustment_pending'].includes(t.status) || (['resolved', 'closed'].includes(t.status) && inWindow)
      : ['resolved', 'closed'].includes(t.status) && inWindow;
    if (!okStatus) throw unprocessable(action === 'reopen' ? `Tickets can be reopened within ${settings.reopenWindowDays} days of resolution.` : 'This resolution can no longer be disputed here. Please raise a new ticket and link this one.');
    if (!reason.trim()) throw bad('Please tell us why.');
    to = 'reopened';
    set.push("employee_confirmation = 'disputed'");
  }
  if (to) {
    const st = statusStamps(t, to, at);
    if (to === 'reopened') { const r = await reopenClock(env, t, at); st.set.push(...r.set); st.params.push(...r.params); }
    set.unshift(...st.set);
    params.unshift(...st.params);
    stmts.push(historyStmt(db, t.id, t.status, to, user.id, action === 'accept' ? 'Employee accepted the resolution' : action === 'cancel' ? 'Cancelled by employee' : 'Employee disputed / reopened', at));
  }
  if (reason.trim()) stmts.push(commentStmt(db, t.id, user.id, 'employee', 'employee', 'comment', `${action === 'cancel' ? 'Cancelled' : action === 'accept' ? 'Accepted' : 'Reopened'}: ${reason.trim()}`, at));
  await guardedUpdate(db, t, t.version, set.join(', '), params, stmts);
  const owner = t.assigned_owner_id ? [t.assigned_owner_id] : await hrRecipients(db, t.location_id);
  if (action !== 'accept' || to) {
    await notify(env, settings, {
      userIds: owner.filter((x) => x !== user.id), kind: `employee_${action}`, ticketId: t.id,
      title: action === 'accept' ? `Employee accepted the resolution on ${t.ticket_code}` : action === 'cancel' ? `${t.ticket_code} was cancelled by the employee` : `${t.ticket_code} was reopened by the employee`,
      link: deskLink(t.id),
    }, waitUntil);
  }
  await audit(db, user, `ticket.employee_${action}`, 'ticket', t.id, { from: t.status, to });
}

export async function submitFeedback(env: Env, user: AuthUser, t: TicketRow, f: { rating: number; resolvedSatisfactorily?: boolean | null; timely?: boolean | null; clearCommunication?: boolean | null; comments: string }) {
  if (!['resolved', 'closed'].includes(t.status)) throw unprocessable('Feedback opens once the ticket is resolved.');
  const b = (v: boolean | null | undefined) => (v === null || v === undefined ? null : v ? 1 : 0);
  try {
    await env.DB.prepare('INSERT INTO employee_feedback (ticket_id, employee_user_id, rating, resolved_satisfactorily, timely, clear_communication, comments, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind(t.id, user.id, f.rating, b(f.resolvedSatisfactorily), b(f.timely), b(f.clearCommunication), f.comments.trim(), now()).run();
  } catch (e) {
    if (String(e).includes('UNIQUE')) throw conflict('Feedback was already submitted for this ticket.');
    throw e;
  }
}

export async function assignTicket(env: Env, user: AuthUser, t: TicketRow, input: { version: number; ownerId: string | null; team?: 'hr' | 'finance' }, waitUntil: (p: Promise<unknown>) => void) {
  const db = env.DB;
  let team: 'hr' | 'finance' = input.team ?? t.assigned_team;
  if (input.ownerId) {
    if (input.ownerId === t.employee_user_id) throw unprocessable('A ticket cannot be assigned to the employee who raised it.');
    const { results } = await db.prepare("SELECT r.role_key, r.location_id FROM user_roles r JOIN users u ON u.id = r.user_id WHERE r.user_id = ? AND u.status = 'active'").bind(input.ownerId).all<{ role_key: string; location_id: number | null }>();
    const roles = results.map((r) => r.role_key);
    if (!roles.some((r) => ['hr', 'finance', 'admin'].includes(r))) throw bad('Assign to an HR, Finance or admin user.');
    if (!input.team) team = roles.includes('hr') || roles.includes('admin') ? 'hr' : 'finance';
  }
  const at = now();
  await guardedUpdate(db, t, input.version, 'assigned_owner_id = ?, assigned_team = ?, finance_involved = CASE WHEN ? = \'finance\' THEN 1 ELSE finance_involved END',
    [input.ownerId, team, team], [db.prepare('INSERT INTO ticket_assignments (ticket_id, assigned_to, team, assigned_by, created_at) VALUES (?,?,?,?,?)').bind(t.id, input.ownerId, team, user.id, at)]);
  if (input.ownerId && input.ownerId !== user.id) {
    await notify(env, await loadSettings(db), { userIds: [input.ownerId], kind: 'ticket_assigned', ticketId: t.id, title: `${t.ticket_code} was assigned to you`, link: deskLink(t.id), emailSubject: `[The Payroll Panchayat] ${t.ticket_code} | Ticket Assigned` }, waitUntil);
  }
  await audit(db, user, 'ticket.assign', 'ticket', t.id, { from: t.assigned_owner_id, to: input.ownerId, team });
}

async function recomputeResolutionDue(env: Env, t: TicketRow, priority: Priority, pausedMinutes: number) {
  const settings = await loadSettings(env.DB);
  const [policies, cal] = await Promise.all([loadSlaPolicies(env.DB), loadCalendar(env.DB, settings, t.location_id)]);
  return { due: computeDueDates(t.created_at, policies[priority], cal, pausedMinutes), cal };
}

export async function setPriority(env: Env, user: AuthUser, t: TicketRow, input: { version: number; priority: Priority; reason: string }) {
  if (input.priority === t.priority) throw unprocessable('That is already the priority.');
  const { due } = await recomputeResolutionDue(env, t, input.priority, t.sla_paused_minutes);
  await guardedUpdate(env.DB, t, input.version, 'priority = ?, priority_reason = ?, sla_ack_due_at = ?, sla_resolution_due_at = ?',
    [input.priority, input.reason, due.ackDueAt, due.resolutionDueAt],
    [env.DB.prepare("INSERT INTO sla_events (ticket_id, kind, reason, data, actor_id, created_at) VALUES (?, 'priority_override', ?, ?, ?, ?)").bind(t.id, input.reason, JSON.stringify({ from: t.priority, to: input.priority }), user.id, now())]);
  await audit(env.DB, user, 'ticket.priority_override', 'ticket', t.id, { from: t.priority, to: input.priority });
}

export async function pauseSla(env: Env, user: AuthUser, t: TicketRow, input: { version: number; reason: string }) {
  if (t.sla_paused_at) throw unprocessable('The SLA is already paused.');
  if (!(OPEN_STATUSES as string[]).includes(t.status) || t.resolution_communicated_at) throw unprocessable('Only an open ticket without a communicated resolution can be paused.');
  const at = now();
  await guardedUpdate(env.DB, t, input.version, 'sla_paused_at = ?', [at],
    [env.DB.prepare("INSERT INTO sla_events (ticket_id, kind, reason, actor_id, created_at) VALUES (?, 'pause', ?, ?, ?)").bind(t.id, input.reason, user.id, at)]);
  await audit(env.DB, user, 'ticket.sla_pause', 'ticket', t.id, {});
}

export async function resumeSla(env: Env, user: AuthUser, t: TicketRow, input: { version: number; reason: string }) {
  if (!t.sla_paused_at) throw unprocessable('The SLA is not paused.');
  const settings = await loadSettings(env.DB);
  const cal = await loadCalendar(env.DB, settings, t.location_id);
  const add = businessMinutesBetween(t.sla_paused_at, now(), cal);
  const total = t.sla_paused_minutes + add;
  const { due } = await recomputeResolutionDue(env, t, t.priority, total);
  await guardedUpdate(env.DB, t, input.version, 'sla_paused_at = NULL, sla_paused_minutes = ?, sla_resolution_due_at = ?', [total, due.resolutionDueAt],
    [env.DB.prepare("INSERT INTO sla_events (ticket_id, kind, reason, data, actor_id, created_at) VALUES (?, 'resume', ?, ?, ?, ?)").bind(t.id, input.reason, JSON.stringify({ pausedBusinessMinutes: add }), user.id, now())]);
  await audit(env.DB, user, 'ticket.sla_resume', 'ticket', t.id, { pausedBusinessMinutes: add });
}

export async function updateInternal(env: Env, user: AuthUser, t: TicketRow, input: { version: number; payrollValidationStatus?: string; financeValidationStatus?: string; expectedResolutionDate?: string | null; approvingAuthority?: string; financeInvolved?: boolean }) {
  const set: string[] = [];
  const params: unknown[] = [];
  const changed: string[] = [];
  const map: [keyof typeof input, string][] = [['payrollValidationStatus', 'payroll_validation_status'], ['financeValidationStatus', 'finance_validation_status'], ['expectedResolutionDate', 'expected_resolution_date'], ['approvingAuthority', 'approving_authority']];
  for (const [k, col] of map) if (input[k] !== undefined) { set.push(`${col} = ?`); params.push(input[k]); changed.push(col); }
  if (input.financeInvolved !== undefined) { set.push('finance_involved = ?'); params.push(input.financeInvolved ? 1 : 0); changed.push('finance_involved'); }
  if (!set.length) throw bad('Nothing to update.');
  if (input.financeValidationStatus !== undefined && !user.isFinance && !user.isAdmin) throw forbidden('Only Finance records the finance validation.');
  await guardedUpdate(env.DB, t, input.version, set.join(', '), params);
  await audit(env.DB, user, 'ticket.update', 'ticket', t.id, { fields: changed });
}

export async function upsertAdjustment(env: Env, user: AuthUser, t: TicketRow, a: {
  version: number; discrepancyPaise?: number | null; approvedCorrectionPaise?: number | null; adjustmentPayrollMonth?: string | null;
  paymentStatus: string; committedDate?: string | null; actualCorrectionDate?: string | null; notes: string;
}, waitUntil: (p: Promise<unknown>) => void) {
  const db = env.DB;
  if (a.paymentStatus === 'paid' && !a.actualCorrectionDate) throw bad('Enter the date the correction was paid.');
  const before = await db.prepare('SELECT payment_status FROM financial_adjustments WHERE ticket_id = ?').bind(t.id).first<{ payment_status: string }>();
  const at = now();
  const upsert = db.prepare(`INSERT INTO financial_adjustments (ticket_id, discrepancy_paise, approved_correction_paise, adjustment_payroll_month, payment_status,
      committed_date, actual_correction_date, notes, created_by, created_at, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(ticket_id) DO UPDATE SET discrepancy_paise = excluded.discrepancy_paise, approved_correction_paise = excluded.approved_correction_paise,
      adjustment_payroll_month = excluded.adjustment_payroll_month, payment_status = excluded.payment_status, committed_date = excluded.committed_date,
      actual_correction_date = excluded.actual_correction_date, notes = excluded.notes, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .bind(t.id, a.discrepancyPaise ?? null, a.approvedCorrectionPaise ?? null, a.adjustmentPayrollMonth ?? null, a.paymentStatus, a.committedDate ?? null,
      a.actualCorrectionDate ?? null, a.notes ?? '', user.id, at, user.id, at);
  // A financial correction always involves Finance, who then see the ticket on their desk.
  await guardedUpdate(db, t, a.version, 'finance_involved = 1', [], [upsert]);
  if (a.paymentStatus === 'paid' && before?.payment_status !== 'paid') {
    await notify(env, await loadSettings(db), { userIds: [t.employee_user_id], kind: 'adjustment_completed', ticketId: t.id, title: `The payment correction for ${t.ticket_code} is complete`, link: empLink(t.id), emailSubject: `[The Payroll Panchayat] ${t.ticket_code} | Financial Adjustment Completed` }, waitUntil);
  }
  await audit(db, user, 'ticket.adjustment', 'ticket', t.id, { from: before?.payment_status ?? null, to: a.paymentStatus, approvedCorrectionPaise: a.approvedCorrectionPaise ?? null });
}

export async function upsertRootCause(env: Env, user: AuthUser, t: TicketRow, r: {
  version: number; category: string; description: string; confirmedError: boolean; preventable?: boolean | null;
  correctiveAction: string; preventiveAction: string; actionOwner: string; targetDate?: string | null;
}) {
  const db = env.DB;
  const stmt = db.prepare(`INSERT INTO root_cause_records (ticket_id, category, description, confirmed_error, preventable, corrective_action, preventive_action, action_owner, target_date, created_by, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(ticket_id) DO UPDATE SET category = excluded.category, description = excluded.description, confirmed_error = excluded.confirmed_error,
        preventable = excluded.preventable, corrective_action = excluded.corrective_action, preventive_action = excluded.preventive_action,
        action_owner = excluded.action_owner, target_date = excluded.target_date, updated_at = excluded.updated_at`)
    .bind(t.id, r.category, r.description, r.confirmedError ? 1 : 0, r.preventable === null || r.preventable === undefined ? null : r.preventable ? 1 : 0,
      r.correctiveAction, r.preventiveAction, r.actionOwner, r.targetDate ?? null, user.id, now());
  await guardedUpdate(db, t, r.version, 'escalation_level = escalation_level', [], [stmt]);
  await audit(db, user, 'ticket.root_cause', 'ticket', t.id, { category: r.category, confirmedError: r.confirmedError });
}

export async function markDuplicate(env: Env, user: AuthUser, t: TicketRow, input: { version: number; originalCode: string }, waitUntil: (p: Promise<unknown>) => void) {
  const db = env.DB;
  const orig = await db.prepare('SELECT * FROM tickets WHERE ticket_code = ?').bind(input.originalCode.trim().toUpperCase()).first<TicketRow>();
  if (!orig || !staffCanSee(user, orig)) throw notFound('Original ticket not found.');
  if (orig.id === t.id) throw bad('A ticket cannot duplicate itself.');
  if (orig.employee_user_id !== t.employee_user_id) throw unprocessable('Only tickets from the same employee can be linked as duplicates.');
  if (['duplicate', 'closed', 'cancelled'].includes(t.status)) throw unprocessable('This ticket is already closed.');
  const at = now();
  await guardedUpdate(db, t, input.version, "status = 'duplicate', duplicate_of_ticket_id = ?", [orig.id], [
    historyStmt(db, t.id, t.status, 'duplicate', user.id, `Duplicate of ${orig.ticket_code}`, at),
    commentStmt(db, t.id, user.id, staffRole(user), 'employee', 'system', `This ticket has been linked to ${orig.ticket_code}, where your query is being handled.`, at),
  ]);
  await notify(env, await loadSettings(db), { userIds: [t.employee_user_id], kind: 'status_duplicate', ticketId: t.id, title: `${t.ticket_code} was linked to ${orig.ticket_code}`, link: empLink(orig.id) }, waitUntil);
  await audit(db, user, 'ticket.duplicate', 'ticket', t.id, { original: orig.ticket_code });
}

export function assertStaffWork(user: AuthUser, t: TicketRow) {
  if (!staffCanSee(user, t)) throw notFound('Ticket not found.');
  if (!user.isAdmin && !user.isHr && !user.isFinance) throw forbidden();
}

export const isHttpError = (e: unknown): e is HttpError => e instanceof HttpError;
