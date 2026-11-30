// The People & Culture / Finance service desk. Every query is limited to the
// user's scope (staffScopeSql) and every ticket action re-checks access.

import { Hono } from 'hono';
import {
  BLOCKED_BY_OPEN_ADJUSTMENT, OPEN_PAYMENT_STATUSES, OPEN_STATUSES, PAYMENT_STATUS_LABELS, PRIORITIES, STAFF_TRANSITIONS, STATUS_LABELS, STATUSES, type Status,
} from '../../shared/constants';
import { toCsv, toCsvRows } from '../../shared/csv';
import { addDays, formatDate, formatDateTime, isoDate, isoDateIST, monthLabel, parseIsoDate, istTime } from '../../shared/dates';
import { formatCampaignCode, isUuid } from '../../shared/ids';
import {
  adjustmentSchema, assignSchema, bulkSchema, campaignSchema, commentSchema, duplicateSchema, internalFieldsSchema, prioritySchema,
  rootCauseSchema, savedViewSchema, sessionSchema, slaPauseSchema, statusChangeSchema,
} from '../../shared/schemas';
import { requireAdmin, requireStaff } from '../auth';
import { loadCalendars, loadSettings } from '../config';
import { waitUntilOf, bad, conflict, enforceRate, forbidden, intParam, notFound, now, parseBody, placeholders, unprocessable, uuid, yes, type AppEnv, type AuthUser } from '../lib';
import { audit, notify, notifyManyStmt } from '../notify';
import {
  assignTicket, loadLookups, loadStaffTicket, markDuplicate, pauseSla, resumeSla, setPriority, slaView, staffChangeStatus, staffComment,
  staffScopeSql, staffView, updateInternal, upsertAdjustment, upsertRootCause, type TicketRow,
} from '../tickets';

export const desk = new Hono<AppEnv>();
desk.use('*', requireStaff);

// IN (...) lets SQLite use ix_tickets_status, so open-ticket queries read only open rows.
const OPEN_SQL = `t.status IN (${OPEN_STATUSES.map((s) => `'${s}'`).join(',')})`;
const BREACH_SQL = `((t.acknowledged_at IS NULL AND t.sla_ack_due_at < ?) OR (t.resolution_communicated_at IS NULL AND t.resolved_at IS NULL AND t.sla_paused_at IS NULL AND t.sla_resolution_due_at < ?))`;
const likeEscape = (s: string) => `%${s.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

export function buildTicketQuery(u: AuthUser, q: Record<string, string>) {
  const scope = staffScopeSql(u);
  const where = [scope.sql];
  const p: unknown[] = [...scope.params];
  const t = now();
  switch (q.view) {
    case 'mine': where.push('t.assigned_owner_id = ?', OPEN_SQL); p.push(u.id); break;
    case 'unassigned': where.push('t.assigned_owner_id IS NULL', OPEN_SQL); break;
    case 'critical': where.push("t.priority = 'P1'", OPEN_SQL); break;
    case 'breached': where.push(OPEN_SQL, BREACH_SQL); p.push(t, t); break;
    case 'awaiting_employee': where.push("t.status = 'awaiting_employee'"); break;
    case 'awaiting_finance': where.push("t.status = 'awaiting_finance'"); break;
    case 'adjustments': where.push(`EXISTS (SELECT 1 FROM financial_adjustments a WHERE a.ticket_id = t.id AND a.payment_status IN ('pending_approval','approved','scheduled'))`); break;
    case 'resolved': where.push("t.status = 'resolved'"); break;
    case 'closed': where.push("t.status IN ('closed','duplicate','cancelled')"); break;
    case 'open': where.push(OPEN_SQL); break;
    case 'all': break;
  }
  const list = (v?: string) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);
  const statuses = list(q.status).filter((s) => (STATUSES as readonly string[]).includes(s));
  if (statuses.length) { where.push(`t.status IN (${placeholders(statuses.length)})`); p.push(...statuses); }
  const prios = list(q.priority).filter((s) => (PRIORITIES as readonly string[]).includes(s));
  if (prios.length) { where.push(`t.priority IN (${placeholders(prios.length)})`); p.push(...prios); }
  for (const [key, col] of [['location', 't.location_id'], ['department', 't.department_id'], ['category', 't.category_id'], ['campaign', 't.campaign_id']] as const) {
    const n = Number(q[key]);
    if (q[key] && Number.isInteger(n)) { where.push(`${col} = ?`); p.push(n); }
  }
  if (q.owner === 'me') { where.push('t.assigned_owner_id = ?'); p.push(u.id); }
  else if (q.owner === 'none') where.push('t.assigned_owner_id IS NULL');
  else if (q.owner && isUuid(q.owner)) { where.push('t.assigned_owner_id = ?'); p.push(q.owner); }
  if (q.month && /^\d{4}-\d{2}$/.test(q.month)) { where.push('t.payroll_month = ?'); p.push(q.month); }
  if (q.from && /^\d{4}-\d{2}-\d{2}$/.test(q.from)) { const d = parseIsoDate(q.from); where.push('t.created_at >= ?'); p.push(istTime(d.y, d.m, d.d)); }
  if (q.to && /^\d{4}-\d{2}-\d{2}$/.test(q.to)) { const d = parseIsoDate(addDays(q.to, 1)); where.push('t.created_at < ?'); p.push(istTime(d.y, d.m, d.d)); }
  if (q.q && q.q.trim()) {
    const like = likeEscape(q.q.trim().slice(0, 80));
    where.push(`(t.ticket_code LIKE ? ESCAPE '\\' OR t.title LIKE ? ESCAPE '\\' OR t.employee_name LIKE ? ESCAPE '\\' OR t.employee_email LIKE ? ESCAPE '\\' OR t.employee_code LIKE ? ESCAPE '\\')`);
    p.push(like, like, like, like, like);
  }
  const sorts: Record<string, string> = {
    created_desc: 't.created_at DESC', created_asc: 't.created_at ASC', updated_desc: 't.updated_at DESC',
    priority: "t.priority ASC, t.created_at ASC", due: 't.sla_resolution_due_at ASC',
  };
  return { where: where.join(' AND '), params: p, order: sorts[q.sort ?? ''] ?? sorts.created_desc };
}

desk.get('/tickets', async (c) => {
  const u = c.get('user');
  const q = c.req.query();
  const db = c.env.DB;
  const { where, params, order } = buildTicketQuery(u, q);
  const pageSize = intParam(q.pageSize, 25, 5, 100);
  const page = intParam(q.page, 1, 1, 10_000);
  const slaFilter = ['breached', 'at_risk', 'on_track', 'paused'].includes(q.sla ?? '') ? q.sla : null;
  const sql = `SELECT t.*, (SELECT payment_status FROM financial_adjustments a WHERE a.ticket_id = t.id) AS adj_status FROM tickets t WHERE ${where} ORDER BY ${order}`;
  let rows: (TicketRow & { adj_status: string | null })[];
  let total: number;
  const settings = await loadSettings(db);
  const calFor = await loadCalendars(db, settings);
  if (slaFilter) {
    const all = (await db.prepare(`${sql} LIMIT 2000`).bind(...params).all<TicketRow & { adj_status: string | null }>()).results;
    const filtered = all.filter((t) => {
      const s = slaView(t, calFor(t.location_id));
      return s.resolution === slaFilter || (slaFilter === 'breached' && s.ack === 'breached');
    });
    total = filtered.length;
    rows = filtered.slice((page - 1) * pageSize, page * pageSize);
  } else {
    const [list, count] = await db.batch([
      db.prepare(`${sql} LIMIT ? OFFSET ?`).bind(...params, pageSize, (page - 1) * pageSize),
      db.prepare(`SELECT COUNT(*) AS n FROM tickets t WHERE ${where}`).bind(...params),
    ]);
    rows = list.results as typeof rows;
    total = (count.results[0] as { n: number }).n;
  }
  const lk = await loadLookups(db, rows.map((r) => r.assigned_owner_id ?? ''));
  return c.json({
    total, page, pageSize,
    rows: rows.map((t) => ({
      id: t.id, code: t.ticket_code, title: t.title, status: t.status, statusLabel: STATUS_LABELS[t.status], priority: t.priority,
      payrollMonth: t.payroll_month, location: lk.locations.get(t.location_id)?.name ?? '', locationCode: t.location_code,
      department: t.department_id ? lk.departments.get(t.department_id) ?? '' : '', category: lk.categories.get(t.category_id)?.name ?? '',
      subcategory: lk.subcategories.get(t.subcategory_id)?.name ?? '', employeeName: t.employee_name, employeeCode: t.employee_code,
      owner: t.assigned_owner_id ? { id: t.assigned_owner_id, name: lk.users.get(t.assigned_owner_id)?.name ?? '' } : null,
      team: t.assigned_team, financeInvolved: yes(t.finance_involved), reopenedCount: t.reopened_count, escalationLevel: t.escalation_level,
      adjustmentStatus: t.adj_status, createdAt: t.created_at, updatedAt: t.updated_at, version: t.version, sla: slaView(t, calFor(t.location_id)),
    })),
  });
});

desk.get('/summary', async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const scope = staffScopeSql(u);
  const t = now();
  const since = t - 30 * 86_400_000; // recent window keeps this frequent query small
  const [k, adj, fb, done] = await db.batch([
    // Only open tickets are read (status index) - this runs on every dashboard refresh.
    db.prepare(`SELECT COUNT(*) AS open,
        SUM(t.status = 'submitted') AS new,
        SUM(t.assigned_owner_id IS NULL) AS unassigned,
        SUM(t.priority = 'P1') AS critical,
        SUM(${BREACH_SQL}) AS overdue,
        SUM(t.reopened_count > 0) AS reopened,
        SUM(t.assigned_owner_id = ?) AS mine
      FROM tickets t WHERE ${OPEN_SQL} AND ${scope.sql}`).bind(t, t, u.id, ...scope.params),
    db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(COALESCE(a.approved_correction_paise, a.discrepancy_paise, 0)), 0) AS outstanding
      FROM financial_adjustments a JOIN tickets t ON t.id = a.ticket_id WHERE a.payment_status IN ('pending_approval','approved','scheduled') AND ${scope.sql}`).bind(...scope.params),
    db.prepare(`SELECT COUNT(*) AS n, AVG(f.rating) AS avg, SUM(f.rating >= 4) AS satisfied FROM employee_feedback f JOIN tickets t ON t.id = f.ticket_id WHERE ${scope.sql} AND f.created_at >= ?`).bind(...scope.params, since),
    // resolution_communicated_at is set whenever a ticket is resolved, and it is indexed.
    db.prepare(`SELECT t.created_at, t.sla_resolution_due_at, t.resolution_communicated_at AS done_at FROM tickets t
      WHERE t.resolution_communicated_at >= ? AND ${scope.sql}`).bind(since, ...scope.params),
  ]);
  const doneRows = done.results as { created_at: number; sla_resolution_due_at: number; done_at: number }[];
  const met = doneRows.filter((r) => r.done_at <= r.sla_resolution_due_at).length;
  const hours = doneRows.map((r) => (r.done_at - r.created_at) / 3600_000);
  const f = fb.results[0] as { n: number; avg: number | null; satisfied: number | null };
  const a = adj.results[0] as { n: number; outstanding: number };
  return c.json({
    kpis: k.results[0],
    adjustmentsPending: a.n, outstandingPaise: a.outstanding,
    slaCompliance: doneRows.length ? met / doneRows.length : null, slaSample: doneRows.length,
    avgResolutionHours: hours.length ? hours.reduce((x, y) => x + y, 0) / hours.length : null,
    csat: f.n ? { avg: f.avg, satisfiedShare: (f.satisfied ?? 0) / f.n, responses: f.n } : null,
    window: '30 days',
  });
});

const tid = (id: string) => { if (!isUuid(id)) throw notFound('Ticket not found.'); return id; };
const wu = waitUntilOf;

desk.get('/tickets/:id', async (c) => {
  const u = c.get('user');
  const t = await loadStaffTicket(c.env.DB, u, tid(c.req.param('id')));
  await audit(c.env.DB, u, 'ticket.view', 'ticket', t.id, {});
  return c.json(await staffView(c.env, u, t));
});

desk.patch('/tickets/:id', async (c) => {
  const u = c.get('user');
  const t = await loadStaffTicket(c.env.DB, u, tid(c.req.param('id')));
  await updateInternal(c.env, u, t, await parseBody(c, internalFieldsSchema));
  return c.json({ ok: true });
});
desk.post('/tickets/:id/status', async (c) => {
  const u = c.get('user');
  const t = await loadStaffTicket(c.env.DB, u, tid(c.req.param('id')));
  await staffChangeStatus(c.env, u, t, await parseBody(c, statusChangeSchema), wu(c));
  return c.json({ ok: true });
});
desk.post('/tickets/:id/comments', async (c) => {
  const u = c.get('user');
  const t = await loadStaffTicket(c.env.DB, u, tid(c.req.param('id')));
  const body = await parseBody(c, commentSchema);
  await staffComment(c.env, u, t, body, wu(c));
  return c.json({ ok: true }, 201);
});
desk.post('/tickets/:id/assign', async (c) => {
  const u = c.get('user');
  if (!u.isHr && !u.isAdmin) throw forbidden('Only People & Culture can assign tickets.');
  const t = await loadStaffTicket(c.env.DB, u, tid(c.req.param('id')));
  await assignTicket(c.env, u, t, await parseBody(c, assignSchema), wu(c));
  return c.json({ ok: true });
});
desk.post('/tickets/:id/priority', async (c) => {
  const u = c.get('user');
  if (!u.isHr && !u.isAdmin) throw forbidden('Only People & Culture can change priority.');
  const t = await loadStaffTicket(c.env.DB, u, tid(c.req.param('id')));
  await setPriority(c.env, u, t, await parseBody(c, prioritySchema));
  return c.json({ ok: true });
});
desk.post('/tickets/:id/sla/pause', async (c) => {
  const u = c.get('user');
  if (!u.isHr && !u.isAdmin) throw forbidden();
  const t = await loadStaffTicket(c.env.DB, u, tid(c.req.param('id')));
  await pauseSla(c.env, u, t, await parseBody(c, slaPauseSchema));
  return c.json({ ok: true });
});
desk.post('/tickets/:id/sla/resume', async (c) => {
  const u = c.get('user');
  if (!u.isHr && !u.isAdmin) throw forbidden();
  const t = await loadStaffTicket(c.env.DB, u, tid(c.req.param('id')));
  await resumeSla(c.env, u, t, await parseBody(c, slaPauseSchema));
  return c.json({ ok: true });
});
desk.put('/tickets/:id/adjustment', async (c) => {
  const u = c.get('user');
  const t = await loadStaffTicket(c.env.DB, u, tid(c.req.param('id')));
  await upsertAdjustment(c.env, u, t, await parseBody(c, adjustmentSchema), wu(c));
  return c.json({ ok: true });
});
desk.put('/tickets/:id/root-cause', async (c) => {
  const u = c.get('user');
  const t = await loadStaffTicket(c.env.DB, u, tid(c.req.param('id')));
  await upsertRootCause(c.env, u, t, await parseBody(c, rootCauseSchema));
  return c.json({ ok: true });
});
desk.post('/tickets/:id/duplicate', async (c) => {
  const u = c.get('user');
  if (!u.isHr && !u.isAdmin) throw forbidden();
  const t = await loadStaffTicket(c.env.DB, u, tid(c.req.param('id')));
  await markDuplicate(c.env, u, t, await parseBody(c, duplicateSchema), wu(c));
  return c.json({ ok: true });
});

// Bulk actions are set-based (a handful of statements for any number of tickets)
// and re-check scope, transitions and open corrections inside the transaction.
desk.post('/tickets/bulk', async (c) => {
  const u = c.get('user');
  if (!u.isHr && !u.isAdmin) throw forbidden();
  const b = await parseBody(c, bulkSchema);
  const db = c.env.DB;
  const scope = staffScopeSql(u);
  const ids = JSON.stringify(b.ids);
  const at = now();
  const { results: rows } = await db.prepare(`SELECT t.id, t.ticket_code, t.status, t.employee_user_id,
        EXISTS (SELECT 1 FROM financial_adjustments a WHERE a.ticket_id = t.id AND a.payment_status IN ('pending_approval','approved','scheduled')) AS adj_open
      FROM tickets t WHERE t.id IN (SELECT value FROM json_each(?)) AND ${scope.sql}`).bind(ids, ...scope.params)
    .all<{ id: string; ticket_code: string; status: Status; employee_user_id: string; adj_open: number }>();
  const visible = new Map(rows.map((r) => [r.id, r]));
  let updated: { id: string; ticket_code: string; employee_user_id: string }[] = [];
  const reasons = new Map<string, string>();

  if (b.action === 'assign') {
    let team: 'hr' | 'finance' = 'hr';
    if (b.ownerId) {
      const { results: rr } = await db.prepare("SELECT r.role_key FROM user_roles r JOIN users x ON x.id = r.user_id WHERE r.user_id = ? AND x.status = 'active'").bind(b.ownerId).all<{ role_key: string }>();
      const roles = rr.map((r) => r.role_key);
      if (!roles.some((r) => ['hr', 'finance', 'admin'].includes(r))) throw bad('Assign to an HR, Finance or admin user.');
      team = roles.includes('hr') || roles.includes('admin') ? 'hr' : 'finance';
    }
    for (const r of rows) {
      if (['closed', 'duplicate', 'cancelled'].includes(r.status)) reasons.set(r.id, 'Ticket is closed.');
      else if (b.ownerId && r.employee_user_id === b.ownerId) reasons.set(r.id, 'Cannot assign a ticket to the employee who raised it.');
    }
    const eligible = JSON.stringify(rows.filter((r) => !reasons.has(r.id)).map((r) => r.id));
    const [, upd] = await db.batch([
      db.prepare(`INSERT INTO ticket_assignments (ticket_id, assigned_to, team, assigned_by, created_at)
          SELECT t.id, ?, ?, ?, ? FROM tickets t WHERE t.id IN (SELECT value FROM json_each(?)) AND t.status NOT IN ('closed','duplicate','cancelled')`)
        .bind(b.ownerId ?? null, team, u.id, at, eligible),
      db.prepare(`UPDATE tickets SET assigned_owner_id = ?, assigned_team = ?, finance_involved = CASE WHEN ? = 'finance' THEN 1 ELSE finance_involved END,
          version = version + 1, updated_at = ? WHERE id IN (SELECT value FROM json_each(?)) AND status NOT IN ('closed','duplicate','cancelled')
          RETURNING id, ticket_code, employee_user_id`).bind(b.ownerId ?? null, team, team, at, eligible),
    ]);
    updated = upd.results as typeof updated;
    if (b.ownerId && b.ownerId !== u.id && updated.length) {
      await notifyManyStmt(db, [{ userId: b.ownerId, kind: 'ticket_assigned', ticketId: updated.length === 1 ? updated[0].id : null,
        title: updated.length === 1 ? `${updated[0].ticket_code} was assigned to you` : `${updated.length} tickets were assigned to you`,
        link: updated.length === 1 ? `/desk/tickets/${updated[0].id}` : '/desk?view=mine' }])!.run();
    }
  } else {
    const to = b.to;
    if (!to || !['acknowledged', 'under_review', 'closed'].includes(to)) throw bad('Bulk status changes are limited to Acknowledged, Under Review and Closed.');
    const fromAllowed = STATUSES.filter((s) => STAFF_TRANSITIONS[s].includes(to));
    const checkAdj = BLOCKED_BY_OPEN_ADJUSTMENT.includes(to);
    for (const r of rows) {
      if (!fromAllowed.includes(r.status)) reasons.set(r.id, `A ticket that is ${STATUS_LABELS[r.status]} cannot move to ${STATUS_LABELS[to]}.`);
      else if (checkAdj && r.adj_open) reasons.set(r.id, 'A financial correction is still open.');
    }
    const eligible = JSON.stringify(rows.filter((r) => !reasons.has(r.id)).map((r) => r.id));
    const from = JSON.stringify(fromAllowed);
    const adjGuard = checkAdj ? `AND NOT EXISTS (SELECT 1 FROM financial_adjustments a WHERE a.ticket_id = t.id AND a.payment_status IN ('pending_approval','approved','scheduled'))` : '';
    const [, upd] = await db.batch([
      db.prepare(`INSERT INTO ticket_status_history (ticket_id, from_status, to_status, changed_by, reason, created_at)
          SELECT t.id, t.status, ?, ?, 'Bulk update', ? FROM tickets t WHERE t.id IN (SELECT value FROM json_each(?)) AND t.status IN (SELECT value FROM json_each(?)) ${adjGuard}`)
        .bind(to, u.id, at, eligible, from),
      db.prepare(`UPDATE tickets AS t SET status = ?,
          acknowledged_at = CASE WHEN t.status = 'submitted' AND t.acknowledged_at IS NULL THEN ? ELSE t.acknowledged_at END,
          closed_at = CASE WHEN ? = 'closed' THEN ? ELSE t.closed_at END,
          sla_paused_at = CASE WHEN ? = 'closed' THEN NULL ELSE t.sla_paused_at END,
          version = t.version + 1, updated_at = ?
        WHERE t.id IN (SELECT value FROM json_each(?)) AND t.status IN (SELECT value FROM json_each(?)) ${adjGuard}
        RETURNING id, ticket_code, employee_user_id`).bind(to, at, to, at, to, at, eligible, from),
    ]);
    updated = upd.results as typeof updated;
    const label = to === 'acknowledged' ? 'acknowledged' : to === 'closed' ? 'was closed' : 'is under review';
    const stmt = notifyManyStmt(db, updated.map((r) => ({ userId: r.employee_user_id, kind: `status_${to}`, ticketId: r.id, title: `${r.ticket_code} ${label}`, link: `/tickets/${r.id}` })));
    if (stmt) await stmt.run();
  }
  const done = new Set(updated.map((r) => r.id));
  const results = b.ids.map((id) => done.has(id) ? { id, ok: true } : { id, ok: false, error: !visible.has(id) ? 'Ticket not found.' : reasons.get(id) ?? 'The ticket changed meanwhile. Reload and try again.' });
  await audit(db, u, 'ticket.bulk', 'ticket', null, { action: b.action, to: b.to ?? null, ownerId: b.ownerId ?? null, requested: b.ids.length, updated: done.size });
  return c.json({ results });
});

desk.get('/export.csv', async (c) => {
  const u = c.get('user');
  if (!u.isHr && !u.isAdmin && !u.isFinance) throw forbidden();
  await enforceRate(c.env.DB, `export:${u.id}`, 120, 3600_000);
  const q = c.req.query();
  const { where, params, order } = buildTicketQuery(u, q);
  // With ?page=N the browser fetches the export in pages of up to 500 rows and joins
  // them, so a large export never becomes one heavy request. Without it: first 5,000 rows.
  const paged = q.page !== undefined;
  const page = intParam(q.page, 1, 1, 10_000);
  const pageSize = paged ? intParam(q.pageSize, 500, 50, 500) : 5000;
  const [list, count] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT t.*, a.payment_status, a.approved_correction_paise, a.discrepancy_paise, r.category AS rc_category, r.confirmed_error
      FROM tickets t LEFT JOIN financial_adjustments a ON a.ticket_id = t.id LEFT JOIN root_cause_records r ON r.ticket_id = t.id
      WHERE ${where} ORDER BY ${order}, t.id LIMIT ? OFFSET ?`).bind(...params, pageSize, (page - 1) * pageSize),
    c.env.DB.prepare(`SELECT COUNT(*) AS n FROM tickets t WHERE ${where}`).bind(...params),
  ]);
  const results = list.results as (TicketRow & Record<string, unknown>)[];
  const total = (count.results[0] as { n: number }).n;
  const lk = await loadLookups(c.env.DB, results.map((r) => r.assigned_owner_id ?? ''));
  const settings = await loadSettings(c.env.DB);
  const calFor = await loadCalendars(c.env.DB, settings);
  const money = u.isAdmin || u.isFinance;
  const headers = ['Ticket ID', 'Payroll month', 'Location', 'Department', 'Category', 'Subcategory', 'Title', 'Employee', 'Employee ID', 'Status', 'Priority',
    'Owner', 'Submitted', 'Acknowledged', 'Resolution communicated', 'Resolved', 'Closed', 'Resolution SLA', 'Reopened', 'Root cause', 'Confirmed error',
    ...(money ? ['Adjustment status', 'Discrepancy (Rs)', 'Approved correction (Rs)'] : [])];
  const rows = results.map((t) => [
    t.ticket_code, monthLabel(t.payroll_month), lk.locations.get(t.location_id)?.name, t.department_id ? lk.departments.get(t.department_id) : '',
    lk.categories.get(t.category_id)?.name, lk.subcategories.get(t.subcategory_id)?.name, t.title, t.employee_name, t.employee_code,
    STATUS_LABELS[t.status], t.priority, t.assigned_owner_id ? lk.users.get(t.assigned_owner_id)?.name : 'Unassigned',
    formatDateTime(t.created_at), formatDateTime(t.acknowledged_at), formatDateTime(t.resolution_communicated_at), formatDateTime(t.resolved_at), formatDateTime(t.closed_at),
    slaView(t, calFor(t.location_id)).resolution, t.reopened_count, t.rc_category ?? '', t.confirmed_error === null || t.confirmed_error === undefined ? '' : yes(t.confirmed_error) ? 'Yes' : 'No',
    ...(money ? [t.payment_status ? PAYMENT_STATUS_LABELS[t.payment_status as keyof typeof PAYMENT_STATUS_LABELS] : '',
      t.discrepancy_paise === null || t.discrepancy_paise === undefined ? '' : (Number(t.discrepancy_paise) / 100).toFixed(2),
      t.approved_correction_paise === null || t.approved_correction_paise === undefined ? '' : (Number(t.approved_correction_paise) / 100).toFixed(2)] : []),
  ]);
  await audit(c.env.DB, u, 'export.tickets', 'ticket', null, { rows: rows.length, page, total, filters: q, includesAmounts: money });
  return new Response(page === 1 ? toCsv(headers, rows) : toCsvRows(rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="payroll-panchayat-tickets-${isoDateIST(now())}.csv"`,
      'Cache-Control': 'no-store',
      'X-Total-Count': String(total),
    },
  });
});

/** Printable case record for documentation: everything except internal notes. Audited. */
desk.get('/tickets/:id/record', async (c) => {
  const u = c.get('user');
  const t = await loadStaffTicket(c.env.DB, u, tid(c.req.param('id')));
  const view = await staffView(c.env, u, t);
  const timeline = (view.timeline as { type: string; visibility?: string }[]);
  const internal = timeline.filter((i) => i.type === 'comment' && i.visibility === 'internal').length;
  await audit(c.env.DB, u, 'ticket.record_view', 'ticket', t.id, {});
  return c.json({ ...view, timeline: timeline.filter((i) => !(i.type === 'comment' && i.visibility === 'internal')), internalNotesExcluded: internal, generatedAt: now(), generatedBy: u.name });
});

desk.get('/assignees', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.name, group_concat(DISTINCT r.role_key) AS roles FROM users u JOIN user_roles r ON r.user_id = u.id
      WHERE u.status = 'active' AND r.role_key IN ('hr','finance','admin') GROUP BY u.id ORDER BY u.name`,
  ).all();
  return c.json({ users: results });
});

// ------------------------------------------------------------------ saved views

desk.get('/views', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT id, name, query FROM saved_views WHERE user_id = ? ORDER BY name').bind(c.get('user').id).all<{ query: string }>();
  return c.json({ views: results.map((v) => ({ ...v, query: JSON.parse(v.query) })) });
});
desk.post('/views', async (c) => {
  const v = await parseBody(c, savedViewSchema);
  try {
    await c.env.DB.prepare('INSERT INTO saved_views (user_id, name, query, created_at) VALUES (?,?,?,?)').bind(c.get('user').id, v.name, JSON.stringify(v.query), now()).run();
  } catch (e) {
    if (String(e).includes('UNIQUE')) throw conflict('You already have a view with that name.');
    throw e;
  }
  return c.json({ ok: true }, 201);
});
desk.delete('/views/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM saved_views WHERE id = ? AND user_id = ?').bind(Number(c.req.param('id')), c.get('user').id).run();
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ campaigns & sessions

desk.get('/campaigns', async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT c.*, l.name AS location_name,
      (SELECT COUNT(*) FROM tickets t WHERE t.campaign_id = c.id) AS tickets,
      (SELECT COUNT(*) FROM tickets t WHERE t.campaign_id = c.id AND t.status NOT IN ('resolved','closed','duplicate','cancelled')) AS open_tickets,
      (SELECT COUNT(*) FROM appointment_bookings b WHERE b.campaign_id = c.id AND b.status = 'booked') AS bookings
      FROM campaigns c LEFT JOIN locations l ON l.id = c.location_id ORDER BY c.payroll_month DESC, c.id DESC LIMIT 60`).all();
  return c.json({ campaigns: results });
});

desk.get('/campaigns/:id', async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param('id'));
  const camp = await db.prepare('SELECT * FROM campaigns WHERE id = ?').bind(id).first();
  if (!camp) throw notFound('Campaign not found.');
  const [reps, sessions] = await db.batch([
    db.prepare('SELECT u.id, u.name FROM campaign_hr_reps r JOIN users u ON u.id = r.user_id WHERE r.campaign_id = ?').bind(id),
    db.prepare(`SELECT se.*, l.name AS location_name, u.name AS hr_rep_name,
        (SELECT COUNT(*) FROM appointment_slots s WHERE s.session_id = se.id) AS slots,
        (SELECT COUNT(*) FROM appointment_slots s WHERE s.session_id = se.id AND s.is_blocked = 1) AS blocked,
        (SELECT COUNT(*) FROM appointment_bookings b WHERE b.session_id = se.id AND b.status = 'booked') AS booked
        FROM appointment_sessions se LEFT JOIN locations l ON l.id = se.location_id LEFT JOIN users u ON u.id = se.hr_rep_id
       WHERE se.campaign_id = ? ORDER BY se.date, se.start_time`).bind(id),
  ]);
  return c.json({ campaign: camp, hrReps: reps.results, sessions: sessions.results, link: `${c.env.APP_ORIGIN}/tickets/new?campaign=${(camp as { code: string }).code}` });
});

desk.post('/campaigns', requireAdmin, async (c) => {
  const u = c.get('user');
  const v = await parseBody(c, campaignSchema);
  const db = c.env.DB;
  let code = formatCampaignCode(v.payrollMonth);
  if (v.locationId) {
    const loc = await db.prepare('SELECT code FROM locations WHERE id = ?').bind(v.locationId).first<{ code: string }>();
    if (!loc) throw bad('Unknown location.');
    code = `${code}-${loc.code}`;
  }
  const t = now();
  let id: number;
  try {
    const r = await db.prepare(`INSERT INTO campaigns (code, name, payroll_month, opens_on, closes_on, status, location_id, announcement, created_by, created_at, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id`).bind(code, v.name, v.payrollMonth, v.opensOn, v.closesOn, v.status, v.locationId ?? null, v.announcement, u.id, t, t).first<{ id: number }>();
    id = r!.id;
  } catch (e) {
    if (String(e).includes('UNIQUE')) throw conflict(`Campaign ${code} already exists.`);
    throw e;
  }
  if (v.hrRepIds?.length) await db.batch(v.hrRepIds.map((rid) => db.prepare('INSERT OR IGNORE INTO campaign_hr_reps (campaign_id, user_id) VALUES (?,?)').bind(id, rid)));
  await db.prepare('INSERT OR IGNORE INTO payroll_cycles (payroll_month, cycle_start, cycle_end, updated_at) VALUES (?,?,?,?)')
    .bind(v.payrollMonth, ...cycleOf(v.payrollMonth, await loadSettings(db)), t).run();
  await audit(db, u, 'campaign.create', 'campaign', String(id), { code });
  return c.json({ id, code }, 201);
});

function cycleOf(ym: string, s: { cycle: { startDay: number; endDay: number } }): [string, string] {
  const [y, m] = ym.split('-').map(Number);
  return [isoDate(y, m - 1, s.cycle.startDay), isoDate(y, m, s.cycle.endDay)];
}

desk.patch('/campaigns/:id', requireAdmin, async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const id = Number(c.req.param('id'));
  const v = await parseBody(c, campaignSchema);
  const r = await db.prepare(`UPDATE campaigns SET name = ?, opens_on = ?, closes_on = ?, status = ?, announcement = ?, updated_at = ? WHERE id = ?`)
    .bind(v.name, v.opensOn, v.closesOn, v.status, v.announcement, now(), id).run();
  if (!r.meta.changes) throw notFound('Campaign not found.');
  await db.batch([
    db.prepare('DELETE FROM campaign_hr_reps WHERE campaign_id = ?').bind(id),
    ...(v.hrRepIds ?? []).map((rid) => db.prepare('INSERT OR IGNORE INTO campaign_hr_reps (campaign_id, user_id) VALUES (?,?)').bind(id, rid)),
  ]);
  await audit(db, u, 'campaign.update', 'campaign', String(id), { status: v.status });
  return c.json({ ok: true });
});

desk.post('/campaigns/:id/sessions', async (c) => {
  const u = c.get('user');
  if (!u.isHr && !u.isAdmin) throw forbidden();
  const db = c.env.DB;
  const campaignId = Number(c.req.param('id'));
  const v = await parseBody(c, sessionSchema);
  if (!(await db.prepare('SELECT 1 FROM campaigns WHERE id = ?').bind(campaignId).first())) throw notFound('Campaign not found.');
  const t = now();
  const ses = await db.prepare(`INSERT INTO appointment_sessions (campaign_id, location_id, mode, date, start_time, end_time, slot_minutes, max_appointments, hr_rep_id, meeting_link, venue, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`).bind(campaignId, v.locationId ?? null, v.mode, v.date, v.startTime, v.endTime, v.slotMinutes,
    v.maxAppointments ?? null, v.hrRepId ?? null, v.meetingLink || '', v.venue ?? '', t).first<{ id: number }>();
  const { y, m, d } = parseIsoDate(v.date);
  const [sh, sm] = v.startTime.split(':').map(Number);
  const [eh, em] = v.endTime.split(':').map(Number);
  const start = istTime(y, m, d, sh, sm), end = istTime(y, m, d, eh, em);
  const stmts: D1PreparedStatement[] = [];
  for (let s = start; s + v.slotMinutes * 60_000 <= end; s += v.slotMinutes * 60_000) {
    stmts.push(db.prepare('INSERT INTO appointment_slots (session_id, starts_at, ends_at) VALUES (?,?,?)').bind(ses!.id, s, s + v.slotMinutes * 60_000));
  }
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  await audit(db, u, 'appointment.session_create', 'campaign', String(campaignId), { sessionId: ses!.id, slots: stmts.length });
  return c.json({ id: ses!.id, slots: stmts.length }, 201);
});

desk.post('/sessions/:id/cancel', async (c) => {
  const u = c.get('user');
  if (!u.isHr && !u.isAdmin) throw forbidden();
  const id = Number(c.req.param('id'));
  const db = c.env.DB;
  const { results } = await db.prepare("SELECT employee_user_id FROM appointment_bookings WHERE session_id = ? AND status = 'booked'").bind(id).all<{ employee_user_id: string }>();
  await db.batch([
    db.prepare("UPDATE appointment_sessions SET status = 'cancelled' WHERE id = ?").bind(id),
    db.prepare("UPDATE appointment_bookings SET status = 'cancelled', updated_at = ? WHERE session_id = ? AND status = 'booked'").bind(now(), id),
  ]);
  await notify(c.env, await loadSettings(db), { userIds: results.map((r) => r.employee_user_id), kind: 'appointment_cancelled', title: 'A Payroll Panchayat session you booked was cancelled. Please book another slot.', link: '/appointments' }, wu(c));
  await audit(db, u, 'appointment.session_cancel', 'session', String(id), { bookings: results.length });
  return c.json({ ok: true, cancelledBookings: results.length });
});

desk.post('/slots/:id/block', async (c) => {
  const u = c.get('user');
  if (!u.isHr && !u.isAdmin) throw forbidden();
  const body = (await c.req.json().catch(() => ({}))) as { blocked?: boolean };
  const id = Number(c.req.param('id'));
  const booked = await c.env.DB.prepare("SELECT 1 FROM appointment_bookings WHERE slot_id = ? AND status = 'booked'").bind(id).first();
  if (booked && body.blocked) throw unprocessable('Cancel or move the booking before blocking this slot.');
  await c.env.DB.prepare('UPDATE appointment_slots SET is_blocked = ? WHERE id = ?').bind(body.blocked ? 1 : 0, id).run();
  return c.json({ ok: true });
});

desk.get('/appointments', async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(c.req.query('date') ?? '') ? c.req.query('date')! : isoDateIST(now());
  const locFilter = u.isAdmin || u.hrLocations === 'all' ? '' : `AND (se.location_id IS NULL OR se.location_id IN (${(u.hrLocations as number[]).length ? placeholders((u.hrLocations as number[]).length) : 'NULL'}))`;
  const { results: sessions } = await db.prepare(`SELECT se.*, l.name AS location_name, c.code AS campaign_code, u.name AS hr_rep_name FROM appointment_sessions se
      JOIN campaigns c ON c.id = se.campaign_id LEFT JOIN locations l ON l.id = se.location_id LEFT JOIN users u ON u.id = se.hr_rep_id
      WHERE se.date = ? ${locFilter} ORDER BY se.start_time`).bind(date, ...(u.isAdmin || u.hrLocations === 'all' ? [] : (u.hrLocations as number[]))).all<{ id: number }>();
  const ids = sessions.map((s) => s.id);
  let slots: Record<string, unknown>[] = [];
  if (ids.length) {
    slots = (await db.prepare(`SELECT s.id, s.session_id, s.starts_at, s.ends_at, s.is_blocked, b.id AS booking_id, b.status AS booking_status,
          us.name AS employee_name, t.id AS ticket_id, t.ticket_code
        FROM appointment_slots s LEFT JOIN appointment_bookings b ON b.slot_id = s.id AND b.status IN ('booked','completed','no_show')
        LEFT JOIN users us ON us.id = b.employee_user_id LEFT JOIN tickets t ON t.id = b.ticket_id
        WHERE s.session_id IN (SELECT value FROM json_each(?)) ORDER BY s.starts_at`).bind(JSON.stringify(ids)).all()).results;
  }
  return c.json({ date, sessions: sessions.map((s) => ({ ...s, slots: slots.filter((x) => x.session_id === s.id) })) });
});

desk.post('/bookings/:id/status', async (c) => {
  const u = c.get('user');
  if (!u.isHr && !u.isAdmin) throw forbidden();
  const body = (await c.req.json().catch(() => ({}))) as { status?: string };
  if (!['cancelled', 'completed', 'no_show'].includes(body.status ?? '')) throw bad('Choose cancelled, completed or no_show.');
  const id = Number(c.req.param('id'));
  const b = await c.env.DB.prepare('SELECT employee_user_id FROM appointment_bookings WHERE id = ?').bind(id).first<{ employee_user_id: string }>();
  if (!b) throw notFound('Booking not found.');
  await c.env.DB.prepare('UPDATE appointment_bookings SET status = ?, updated_at = ? WHERE id = ?').bind(body.status, now(), id).run();
  if (body.status === 'cancelled') {
    await notify(c.env, await loadSettings(c.env.DB), { userIds: [b.employee_user_id], kind: 'appointment_cancelled', title: 'Your Payroll Panchayat appointment was cancelled by People & Culture. Please book another slot.', link: '/appointments' }, wu(c));
  }
  await audit(c.env.DB, u, `appointment.${body.status}`, 'appointment', String(id), {});
  return c.json({ ok: true });
});

desk.get('/campaigns/:id/report', async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param('id'));
  const camp = await db.prepare('SELECT * FROM campaigns WHERE id = ?').bind(id).first<{ code: string; name: string; payroll_month: string }>();
  if (!camp) throw notFound('Campaign not found.');
  const u = c.get('user');
  const scope = staffScopeSql(u);
  const { results } = await db.prepare(`SELECT t.id, t.ticket_code, t.title, t.status, t.priority, t.assigned_owner_id, t.expected_resolution_date, t.created_at,
        a.payment_status, a.committed_date FROM tickets t LEFT JOIN financial_adjustments a ON a.ticket_id = t.id
      WHERE t.campaign_id = ? AND ${scope.sql} ORDER BY t.priority, t.created_at`).bind(id, ...scope.params).all<{ id: string; ticket_code: string; title: string; status: Status; priority: string; assigned_owner_id: string | null; expected_resolution_date: string | null; payment_status: string | null; committed_date: string | null }>();
  const lk = await loadLookups(db, results.map((r) => r.assigned_owner_id ?? ''));
  const unresolved = results.filter((r) => !['resolved', 'closed', 'duplicate', 'cancelled'].includes(r.status) || (r.payment_status && (OPEN_PAYMENT_STATUSES as string[]).includes(r.payment_status)));
  return c.json({
    campaign: camp, total: results.length,
    resolved: results.filter((r) => ['resolved', 'closed'].includes(r.status)).length,
    unresolved: unresolved.map((r) => ({
      id: r.id, code: r.ticket_code, title: r.title, status: STATUS_LABELS[r.status], priority: r.priority,
      owner: r.assigned_owner_id ? lk.users.get(r.assigned_owner_id)?.name ?? '' : 'Unassigned',
      committedDate: r.committed_date ?? r.expected_resolution_date, committedDateLabel: formatDate(r.committed_date ?? r.expected_resolution_date),
      correction: r.payment_status ? PAYMENT_STATUS_LABELS[r.payment_status as keyof typeof PAYMENT_STATUS_LABELS] : null,
    })),
  });
});

export const _uuidForTests = uuid;
