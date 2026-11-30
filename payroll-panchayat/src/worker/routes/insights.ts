// Analytics for the CHRO, People & Culture and Finance. Every figure follows a
// written definition (src/shared/metrics.ts). Rates that need headcount are
// shown as unavailable until the headcount for that payroll month is entered.

import { Hono } from 'hono';
import { OPEN_PAYMENT_STATUSES, PRIORITIES, ROOT_CAUSE_LABELS, STATUS_LABELS, type RootCauseCategory, type Status } from '../../shared/constants';
import { addMonths, isPayrollMonth, monthLabel, monthShortLabel, payrollMonthFor } from '../../shared/dates';
import { METRIC_DEFINITIONS } from '../../shared/metrics';
import { formatINR } from '../../shared/money';
import { businessMinutesBetween, minutesPerDay, type BusinessCalendar } from '../../shared/sla';
import { requireRole } from '../auth';
import { loadCalendars, loadSettings } from '../config';
import { bad, now, type AppEnv, type AuthUser, type Ctx } from '../lib';
import { loadLookups, staffScopeSql, type Lookups } from '../tickets';

export const insights = new Hono<AppEnv>();
insights.use('*', requireRole('admin', 'hr', 'finance'));

interface Row {
  id: string; ticket_code: string; payroll_month: string; location_id: number; department_id: number | null; category_id: number; subcategory_id: number;
  priority: string; status: Status; created_at: number; acknowledged_at: number | null; sla_ack_due_at: number; sla_resolution_due_at: number;
  resolution_communicated_at: number | null; resolved_at: number | null; closed_at: number | null; sla_paused_at: number | null;
  reopened_count: number; employee_confirmation: string | null; previously_reported: number; campaign_id: number | null;
  rc: string | null; confirmed_error: number | null; preventable: number | null;
  payment_status: string | null; approved_correction_paise: number | null; discrepancy_paise: number | null; actual_correction_date: string | null;
  rating: number | null;
}

const OPEN = (s: Status) => !['resolved', 'closed', 'duplicate', 'cancelled'].includes(s);
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const ratio = (n: number, d: number) => (d ? n / d : null);
const round = (v: number | null, dp = 1) => (v === null ? null : Math.round(v * 10 ** dp) / 10 ** dp);

interface Filters { from: string; to: string; locationId: number | null; departmentId: number | null; categoryId: number | null }

function readFilters(c: Ctx, defaultSpan = 6): Filters {
  const q = c.req.query();
  const settingsCurrent = payrollMonthFor(now());
  const to = q.to && isPayrollMonth(q.to) ? q.to : settingsCurrent;
  const from = q.from && isPayrollMonth(q.from) ? q.from : addMonths(to, -(defaultSpan - 1));
  if (from > to) throw bad('The start month must be before the end month.');
  if (from < addMonths(to, -35)) throw bad('Choose a range of at most 36 months.');
  const n = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : null);
  return { from, to, locationId: n(q.location), departmentId: n(q.department), categoryId: n(q.category) };
}

async function loadRows(db: D1Database, u: AuthUser, f: Filters): Promise<Row[]> {
  const scope = staffScopeSql(u);
  const where = [scope.sql, 't.payroll_month BETWEEN ? AND ?'];
  const p: unknown[] = [...scope.params, f.from, f.to];
  if (f.locationId) { where.push('t.location_id = ?'); p.push(f.locationId); }
  if (f.departmentId) { where.push('t.department_id = ?'); p.push(f.departmentId); }
  if (f.categoryId) { where.push('t.category_id = ?'); p.push(f.categoryId); }
  const { results } = await db.prepare(`SELECT t.id, t.ticket_code, t.payroll_month, t.location_id, t.department_id, t.category_id, t.subcategory_id, t.priority, t.status,
        t.created_at, t.acknowledged_at, t.sla_ack_due_at, t.sla_resolution_due_at, t.resolution_communicated_at, t.resolved_at, t.closed_at, t.sla_paused_at,
        t.reopened_count, t.employee_confirmation, t.previously_reported, t.campaign_id,
        r.category AS rc, r.confirmed_error, r.preventable,
        a.payment_status, a.approved_correction_paise, a.discrepancy_paise, a.actual_correction_date,
        fb.rating
      FROM tickets t LEFT JOIN root_cause_records r ON r.ticket_id = t.id LEFT JOIN financial_adjustments a ON a.ticket_id = t.id
      LEFT JOIN employee_feedback fb ON fb.ticket_id = t.id
      WHERE ${where.join(' AND ')} LIMIT 20000`).bind(...p).all<Row>();
  return results;
}

/** Headcount rates are only meaningful company-wide: unfiltered, unscoped views only. */
function headcountApplies(u: AuthUser, f: Filters): { ok: boolean; reason: string } {
  if (f.locationId || f.departmentId || f.categoryId) return { ok: false, reason: 'Headcount is recorded company-wide, so rates are not shown for filtered views.' };
  if (!u.isAdmin && u.hrLocations !== 'all') return { ok: false, reason: 'Rates use company-wide headcount and are shown to company-wide roles only.' };
  return { ok: true, reason: '' };
}

function computeCore(rows: Row[], calFor: (loc: number | null) => BusinessCalendar, at: number) {
  const valid = rows.filter((r) => !['duplicate', 'cancelled'].includes(r.status));
  let ackElig = 0, ackMet = 0, resElig = 0, resMet = 0;
  const ackHours: number[] = [], resDays: number[] = [];
  for (const r of valid) {
    const cal = calFor(r.location_id);
    if (r.acknowledged_at !== null || at > r.sla_ack_due_at) {
      ackElig++;
      if (r.acknowledged_at !== null && r.acknowledged_at <= r.sla_ack_due_at) ackMet++;
    }
    if (r.acknowledged_at !== null) ackHours.push(businessMinutesBetween(r.created_at, r.acknowledged_at, cal) / 60);
    const done = r.resolution_communicated_at ?? r.resolved_at;
    if (done !== null || (r.sla_paused_at === null && at > r.sla_resolution_due_at)) {
      resElig++;
      if (done !== null && done <= r.sla_resolution_due_at) resMet++;
    }
    if (done !== null) resDays.push(businessMinutesBetween(r.created_at, done, cal) / Math.max(1, minutesPerDay(cal)));
  }
  const reached = rows.filter((r) => r.resolved_at !== null || r.closed_at !== null || r.reopened_count > 0);
  const communicated = rows.filter((r) => r.resolution_communicated_at !== null);
  const rated = rows.filter((r) => r.rating !== null);
  const resolvedOrClosed = rows.filter((r) => r.status === 'resolved' || r.status === 'closed');
  return {
    tickets: rows.length,
    open: rows.filter((r) => OPEN(r.status)).length,
    resolvedOrClosed: resolvedOrClosed.length,
    duplicates: rows.filter((r) => r.status === 'duplicate').length,
    cancelled: rows.filter((r) => r.status === 'cancelled').length,
    critical: rows.filter((r) => r.priority === 'P1').length,
    confirmedErrors: rows.filter((r) => r.confirmed_error === 1).length,
    ackCompliance: { value: round(ratio(ackMet, ackElig), 4), met: ackMet, eligible: ackElig },
    resolutionCompliance: { value: round(ratio(resMet, resElig), 4), met: resMet, eligible: resElig },
    medianAckHours: round(median(ackHours)),
    medianResolutionDays: round(median(resDays)),
    reopenRate: { value: round(ratio(reached.filter((r) => r.reopened_count > 0).length, reached.length), 4), reopened: reached.filter((r) => r.reopened_count > 0).length, base: reached.length },
    disputeRate: { value: round(ratio(communicated.filter((r) => r.employee_confirmation === 'disputed').length, communicated.length), 4), base: communicated.length },
    csat: rated.length
      ? { average: round(rated.reduce((s, r) => s + (r.rating ?? 0), 0) / rated.length, 2), satisfiedShare: round(rated.filter((r) => (r.rating ?? 0) >= 4).length / rated.length, 4), responses: rated.length, responseRate: round(ratio(rated.length, resolvedOrClosed.length), 4) }
      : null,
    repeatRate: { value: round(ratio(rows.filter((r) => r.previously_reported === 1).length, rows.length), 4), repeats: rows.filter((r) => r.previously_reported === 1).length },
  };
}

function financial(rows: Row[]) {
  const withAdj = rows.filter((r) => r.payment_status !== null);
  const amount = (r: Row) => r.approved_correction_paise ?? r.discrepancy_paise ?? 0;
  const open = withAdj.filter((r) => (OPEN_PAYMENT_STATUSES as string[]).includes(r.payment_status!));
  const paid = withAdj.filter((r) => r.payment_status === 'paid');
  const turnaround = paid.filter((r) => r.actual_correction_date).map((r) => (Date.parse(`${r.actual_correction_date}T00:00:00+05:30`) - r.created_at) / 86_400_000);
  return {
    corrections: withAdj.length,
    outstanding: { count: open.length, paise: open.reduce((s, r) => s + amount(r), 0) },
    paid: { count: paid.length, paise: paid.reduce((s, r) => s + amount(r), 0) },
    notRequired: withAdj.filter((r) => r.payment_status === 'not_required').length,
    medianTurnaroundDays: round(median(turnaround.map((d) => Math.max(0, d)))),
  };
}

function breakdowns(rows: Row[], lk: Lookups) {
  const count = <K extends string | number>(key: (r: Row) => K | null, label: (k: K) => string) => {
    const m = new Map<K, number>();
    for (const r of rows) { const k = key(r); if (k !== null) m.set(k, (m.get(k) ?? 0) + 1); }
    return [...m.entries()].map(([k, n]) => ({ key: k, label: label(k), count: n, share: round(n / Math.max(1, rows.length), 4) })).sort((a, b) => b.count - a.count);
  };
  return {
    byCategory: count((r) => r.category_id, (k) => lk.categories.get(k)?.name ?? `#${k}`),
    bySubcategory: count((r) => r.subcategory_id, (k) => lk.subcategories.get(k)?.name ?? `#${k}`).slice(0, 12),
    byLocation: count((r) => r.location_id, (k) => lk.locations.get(k)?.name ?? `#${k}`),
    byDepartment: count((r) => r.department_id, (k) => lk.departments.get(k) ?? `#${k}`),
    byPriority: PRIORITIES.map((p) => ({ key: p, label: p, count: rows.filter((r) => r.priority === p).length })),
    byStatus: count((r) => r.status, (k) => STATUS_LABELS[k as Status] ?? String(k)),
  };
}

function rootCauses(rows: Row[]) {
  const m = new Map<string, { count: number; confirmed: number; preventable: number }>();
  for (const r of rows) {
    if (!r.rc) continue;
    const e = m.get(r.rc) ?? { count: 0, confirmed: 0, preventable: 0 };
    e.count++;
    if (r.confirmed_error === 1) e.confirmed++;
    if (r.preventable === 1) e.preventable++;
    m.set(r.rc, e);
  }
  return [...m.entries()].map(([k, v]) => ({ key: k, label: ROOT_CAUSE_LABELS[k as RootCauseCategory] ?? k, ...v })).sort((a, b) => b.count - a.count);
}

function backlog(rows: Row[], at: number) {
  const buckets = [{ label: '0-2 days', max: 2 }, { label: '3-5 days', max: 5 }, { label: '6-10 days', max: 10 }, { label: 'Over 10 days', max: Infinity }];
  const open = rows.filter((r) => OPEN(r.status));
  return buckets.map((b, i) => ({
    label: b.label,
    count: open.filter((r) => { const d = (at - r.created_at) / 86_400_000; return d <= b.max && (i === 0 || d > buckets[i - 1].max); }).length,
  }));
}

async function headcounts(db: D1Database, from: string, to: string) {
  const { results } = await db.prepare('SELECT payroll_month, employees_processed FROM payroll_cycles WHERE payroll_month BETWEEN ? AND ?').bind(from, to)
    .all<{ payroll_month: string; employees_processed: number | null }>();
  return new Map(results.map((r) => [r.payroll_month, r.employees_processed]));
}

function months(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}

insights.get('/overview', async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const f = readFilters(c);
  const settings = await loadSettings(db);
  const [rows, calFor, hc, lk] = await Promise.all([loadRows(db, u, f), loadCalendars(db, settings), headcounts(db, f.from, f.to), loadLookups(db)]);
  const at = now();
  const hcRule = headcountApplies(u, f);
  const series = months(f.from, f.to).map((m) => {
    const mr = rows.filter((r) => r.payroll_month === m);
    const core = computeCore(mr, calFor, at);
    const heads = hcRule.ok ? hc.get(m) ?? null : null;
    return {
      month: m, label: monthShortLabel(m), tickets: core.tickets, confirmedErrors: core.confirmedErrors, employeesProcessed: heads,
      ticketsPer100: heads ? round((core.tickets / heads) * 100, 2) : null, errorRate: heads ? round((core.confirmedErrors / heads) * 100, 2) : null,
      ackCompliance: core.ackCompliance.value, resolutionCompliance: core.resolutionCompliance.value, csat: core.csat?.average ?? null,
    };
  });
  const money = u.isAdmin || u.isFinance;
  return c.json({
    filters: f, definitions: METRIC_DEFINITIONS,
    headcount: { applies: hcRule.ok, reason: hcRule.reason, missingMonths: hcRule.ok ? series.filter((s) => s.employeesProcessed === null).map((s) => s.month) : [] },
    summary: computeCore(rows, calFor, at),
    series,
    ...breakdowns(rows, lk),
    rootCauses: rootCauses(rows),
    backlog: backlog(rows, at),
    financial: money ? financial(rows) : null,
    truncated: rows.length >= 20000,
  });
});

// ------------------------------------------------------------------ executive monthly report

insights.get('/report', async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const month = c.req.query('month') && isPayrollMonth(c.req.query('month')!) ? c.req.query('month')! : addMonths(payrollMonthFor(now()), -1);
  const prev = addMonths(month, -1);
  const f: Filters = { from: prev, to: month, locationId: null, departmentId: null, categoryId: null };
  const settings = await loadSettings(db);
  const [rows, calFor, hc, lk] = await Promise.all([loadRows(db, u, f), loadCalendars(db, settings), headcounts(db, prev, month), loadLookups(db)]);
  const at = now();
  const cur = rows.filter((r) => r.payroll_month === month);
  const before = rows.filter((r) => r.payroll_month === prev);
  const a = computeCore(cur, calFor, at), b = computeCore(before, calFor, at);
  const hcRule = headcountApplies(u, f);
  const heads = hcRule.ok ? hc.get(month) ?? null : null;
  const headsPrev = hcRule.ok ? hc.get(prev) ?? null : null;
  const money = u.isAdmin || u.isFinance;
  const fin = money ? financial(cur) : null;
  const scope = staffScopeSql(u);

  const [actions, camp] = await db.batch([
    db.prepare(`SELECT r.category, r.preventive_action AS preventiveAction, r.corrective_action AS correctiveAction, r.action_owner AS actionOwner, r.target_date AS targetDate,
        t.ticket_code AS code FROM root_cause_records r JOIN tickets t ON t.id = r.ticket_id
       WHERE t.payroll_month = ? AND ${scope.sql} AND (r.preventive_action <> '' OR r.corrective_action <> '') ORDER BY r.target_date IS NULL, r.target_date LIMIT 50`).bind(month, ...scope.params),
    db.prepare(`SELECT c.code, c.name, c.status,
        (SELECT COUNT(*) FROM appointment_sessions s WHERE s.campaign_id = c.id AND s.status = 'active') AS sessions,
        (SELECT COUNT(*) FROM appointment_bookings b WHERE b.campaign_id = c.id AND b.status = 'completed') AS completed,
        (SELECT COUNT(*) FROM appointment_bookings b WHERE b.campaign_id = c.id AND b.status = 'no_show') AS no_show,
        (SELECT COUNT(*) FROM appointment_bookings b WHERE b.campaign_id = c.id AND b.status = 'booked') AS booked
       FROM campaigns c WHERE c.payroll_month = ? ORDER BY c.id`).bind(month),
  ]);
  const cats = breakdowns(cur, lk).byCategory.slice(0, 5);
  const pct = (v: number | null) => (v === null ? 'n/a' : `${Math.round(v * 1000) / 10}%`);
  const change = (x: number, y: number) => (y ? `${x >= y ? 'up' : 'down'} ${Math.abs(Math.round(((x - y) / y) * 100))}% from ${monthLabel(prev)}` : `no tickets in ${monthLabel(prev)} to compare`);

  const highlights: string[] = [];
  highlights.push(`${a.tickets} ticket${a.tickets === 1 ? '' : 's'} raised for ${monthLabel(month)} payroll (${change(a.tickets, b.tickets)}).`);
  if (heads) highlights.push(`${round((a.tickets / heads) * 100, 2)} tickets per 100 employees processed (${heads} employees).`);
  else highlights.push(`Tickets per 100 employees is unavailable: ${hcRule.ok ? 'headcount for this payroll month has not been entered' : hcRule.reason.toLowerCase()}`);
  highlights.push(`${a.confirmedErrors} confirmed payroll error${a.confirmedErrors === 1 ? '' : 's'}${heads ? ` (${round((a.confirmedErrors / heads) * 100, 2)}% of employees processed)` : ''}.`);
  if (a.resolutionCompliance.eligible) highlights.push(`Resolution SLA met for ${pct(a.resolutionCompliance.value)} of tickets due so far (${a.resolutionCompliance.met} of ${a.resolutionCompliance.eligible}).`);
  if (cats[0]) highlights.push(`Most common category: ${cats[0].label} (${cats[0].count}, ${pct(cats[0].share)}).`);
  if (fin && fin.outstanding.count) highlights.push(`${fin.outstanding.count} financial correction${fin.outstanding.count === 1 ? '' : 's'} outstanding, ${formatINR(fin.outstanding.paise, { showSign: true })} net.`);
  highlights.push(a.csat ? `Average employee rating ${a.csat.average}/5 from ${a.csat.responses} response${a.csat.responses === 1 ? '' : 's'}.` : 'No employee ratings received yet for this month.');
  if (a.open) highlights.push(`${a.open} ticket${a.open === 1 ? ' is' : 's are'} still open.`);

  return c.json({
    month, monthLabel: monthLabel(month), previousMonth: prev, previousMonthLabel: monthLabel(prev), generatedAt: at, definitions: METRIC_DEFINITIONS,
    scopeNote: u.isAdmin ? 'All locations.' : 'Limited to the tickets you are allowed to see.',
    headcount: { current: heads, previous: headsPrev, applies: hcRule.ok, reason: hcRule.reason },
    current: { ...a, ticketsPer100: heads ? round((a.tickets / heads) * 100, 2) : null, errorRate: heads ? round((a.confirmedErrors / heads) * 100, 2) : null },
    previous: { ...b, ticketsPer100: headsPrev ? round((b.tickets / headsPrev) * 100, 2) : null, errorRate: headsPrev ? round((b.confirmedErrors / headsPrev) * 100, 2) : null },
    highlights,
    topCategories: cats,
    rootCauses: rootCauses(cur),
    actions: (actions.results as { category: string }[]).map((r) => ({ ...r, categoryLabel: ROOT_CAUSE_LABELS[r.category as RootCauseCategory] ?? r.category })),
    critical: cur.filter((r) => r.priority === 'P1').map((r) => ({
      code: r.ticket_code, category: lk.categories.get(r.category_id)?.name ?? '', status: STATUS_LABELS[r.status], ageDays: Math.floor((at - r.created_at) / 86_400_000),
    })),
    campaigns: (camp.results as { completed: number; no_show: number; booked: number }[]).map((x) => ({ ...x, attendance: round(ratio(x.completed, x.completed + x.no_show + x.booked), 4) })),
    financial: fin,
    backlog: backlog(cur, at),
  });
});
