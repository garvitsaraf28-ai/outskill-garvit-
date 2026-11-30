// CHRO / Admin configuration: people and roles, roster import, taxonomy, SLAs,
// holidays, routing, settings, knowledge base, audit log, former-employee access,
// payroll headcount and data retention. Every change is written to the audit log.

import { Hono } from 'hono';
import { z } from 'zod';
import { ROLES, type Role } from '../../shared/constants';
import { parseCsv } from '../../shared/csv';
import { isPayrollMonth, payrollCycle } from '../../shared/dates';
import { isUuid } from '../../shared/ids';
import {
  categorySchema, escalationRuleSchema, formerAccessSchema, holidaySchema, kbArticleSchema, payrollCycleSchema, rosterImportSchema,
  routingRuleSchema, settingsSchema, slaPolicySchema, subcategorySchema, userCreateSchema, userPatchSchema,
} from '../../shared/schemas';
import { requireAdmin, requireRole } from '../auth';
import { allowedDomains, loadSettings, type Settings } from '../config';
import { bad, conflict, forbidden, intParam, notFound, now, parseBody, unprocessable, uuid, type AppEnv, type AuthUser } from '../lib';
import { audit } from '../notify';

export const admin = new Hono<AppEnv>();
const hrOrAdmin = requireRole('hr', 'admin');

// ------------------------------------------------------------------ people

admin.get('/users', requireAdmin, async (c) => {
  const q = c.req.query();
  const where: string[] = ['1=1'];
  const p: unknown[] = [];
  if (q.q?.trim()) {
    const like = `%${q.q.trim().slice(0, 80).replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    where.push("(u.email LIKE ? ESCAPE '\\' OR u.name LIKE ? ESCAPE '\\' OR p.employee_code LIKE ? ESCAPE '\\')");
    p.push(like, like, like);
  }
  if (q.role && (ROLES as readonly string[]).includes(q.role)) { where.push('EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role_key = ?)'); p.push(q.role); }
  if (q.status === 'active' || q.status === 'revoked') { where.push('u.status = ?'); p.push(q.status); }
  if (q.employment === 'active' || q.employment === 'exited') { where.push('p.employment_status = ?'); p.push(q.employment); }
  const pageSize = intParam(q.pageSize, 50, 10, 200);
  const page = intParam(q.page, 1, 1, 1000);
  const db = c.env.DB;
  const [list, count] = await db.batch([
    db.prepare(`SELECT u.id, u.email, u.name, u.status, u.last_login_at AS lastLoginAt, p.employee_code AS employeeCode, p.location_id AS locationId,
        l.name AS location, p.department_id AS departmentId, d.name AS department, p.designation, p.employment_status AS employmentStatus,
        (SELECT group_concat(r.role_key || ':' || ifnull(r.location_id, ''), ',') FROM user_roles r WHERE r.user_id = u.id) AS roleList
      FROM users u LEFT JOIN employee_profiles p ON p.user_id = u.id LEFT JOIN locations l ON l.id = p.location_id LEFT JOIN departments d ON d.id = p.department_id
      WHERE ${where.join(' AND ')} ORDER BY u.name LIMIT ? OFFSET ?`).bind(...p, pageSize, (page - 1) * pageSize),
    db.prepare(`SELECT COUNT(*) AS n FROM users u LEFT JOIN employee_profiles p ON p.user_id = u.id WHERE ${where.join(' AND ')}`).bind(...p),
  ]);
  return c.json({
    total: (count.results[0] as { n: number }).n, page, pageSize,
    users: (list.results as Record<string, unknown>[]).map(({ roleList, ...u }) => ({
      ...u,
      roles: String(roleList ?? '').split(',').filter(Boolean).map((x) => { const [role, loc] = x.split(':'); return { role, locationId: loc ? Number(loc) : null }; }),
    })),
  });
});

async function adminCount(db: D1Database, exceptUserId?: string): Promise<number> {
  const r = await db.prepare("SELECT COUNT(DISTINCT r.user_id) AS n FROM user_roles r JOIN users u ON u.id = r.user_id WHERE r.role_key = 'admin' AND u.status = 'active' AND u.id <> ?")
    .bind(exceptUserId ?? '').first<{ n: number }>();
  return r?.n ?? 0;
}

function roleStatements(db: D1Database, userId: string, roles: { role: Role; locationId?: number | null }[], at: number) {
  const unique = new Map(roles.filter((r) => r.role !== 'employee').map((r) => [`${r.role}:${r.role === 'hr' ? r.locationId ?? '' : ''}`, r]));
  return [
    db.prepare('DELETE FROM user_roles WHERE user_id = ?').bind(userId),
    ...[...unique.values()].map((r) => db.prepare('INSERT INTO user_roles (user_id, role_key, location_id, created_at) VALUES (?,?,?,?)')
      .bind(userId, r.role, r.role === 'hr' ? r.locationId ?? null : null, at)),
  ];
}

function checkDomain(email: string, settings: Settings, env: AppEnv['Bindings']) {
  const domains = allowedDomains(env, settings);
  if (!domains.length) throw unprocessable('Set the allowed Google Workspace domain(s) first (Admin > Settings or the ALLOWED_EMAIL_DOMAINS variable).', 'no_domains');
  if (!domains.includes(email.split('@')[1] ?? '')) throw bad(`Only company accounts (${domains.join(', ')}) can be added. Former employees get access through a Full & Final access grant instead.`);
}

admin.post('/users', requireAdmin, async (c) => {
  const u = c.get('user');
  const v = await parseBody(c, userCreateSchema);
  const db = c.env.DB;
  checkDomain(v.email, await loadSettings(db), c.env);
  if (await db.prepare('SELECT 1 FROM users WHERE email = ?').bind(v.email).first()) throw conflict('A user with this email already exists.');
  if (v.employeeCode && (await db.prepare('SELECT 1 FROM employee_profiles WHERE employee_code = ?').bind(v.employeeCode).first())) throw conflict('That Employee ID is already in use.');
  const id = uuid();
  const at = now();
  await db.batch([
    db.prepare("INSERT INTO users (id, email, name, status, created_at, updated_at) VALUES (?,?,?,'active',?,?)").bind(id, v.email, v.name, at, at),
    db.prepare('INSERT INTO employee_profiles (user_id, employee_code, location_id, department_id, designation, updated_at) VALUES (?,?,?,?,?,?)')
      .bind(id, v.employeeCode || null, v.locationId ?? null, v.departmentId ?? null, v.designation, at),
    ...roleStatements(db, id, v.roles ?? [], at).slice(1),
  ]);
  await audit(db, u, 'user.create', 'user', id, { roles: (v.roles ?? []).map((r) => r.role) });
  return c.json({ id }, 201);
});

admin.patch('/users/:id', requireAdmin, async (c) => {
  const actor = c.get('user');
  const id = c.req.param('id');
  if (!isUuid(id)) throw notFound('User not found.');
  const v = await parseBody(c, userPatchSchema);
  const db = c.env.DB;
  const existing = await db.prepare('SELECT u.id, u.status FROM users u WHERE u.id = ?').bind(id).first();
  if (!existing) throw notFound('User not found.');
  const at = now();
  const stmts: D1PreparedStatement[] = [];
  const losingAdmin = (v.roles && !v.roles.some((r) => r.role === 'admin')) || v.status === 'revoked' || v.employmentStatus === 'exited';
  if (losingAdmin) {
    const isAdminNow = await db.prepare("SELECT 1 FROM user_roles WHERE user_id = ? AND role_key = 'admin'").bind(id).first();
    if (isAdminNow && (await adminCount(db, id)) === 0) throw unprocessable('At least one active admin must remain.');
  }
  if (v.name !== undefined || v.status !== undefined) {
    stmts.push(db.prepare('UPDATE users SET name = COALESCE(?, name), status = COALESCE(?, status), updated_at = ? WHERE id = ?').bind(v.name ?? null, v.status ?? null, at, id));
  }
  const prof: [string, unknown][] = [];
  if (v.employeeCode !== undefined) {
    if (v.employeeCode && (await db.prepare('SELECT 1 FROM employee_profiles WHERE employee_code = ? AND user_id <> ?').bind(v.employeeCode, id).first())) throw conflict('That Employee ID is already in use.');
    prof.push(['employee_code', v.employeeCode || null]);
  }
  if (v.locationId !== undefined) prof.push(['location_id', v.locationId]);
  if (v.departmentId !== undefined) prof.push(['department_id', v.departmentId]);
  if (v.designation !== undefined) prof.push(['designation', v.designation]);
  if (v.employmentStatus !== undefined) prof.push(['employment_status', v.employmentStatus]);
  if (prof.length) {
    stmts.push(db.prepare('INSERT OR IGNORE INTO employee_profiles (user_id, updated_at) VALUES (?, ?)').bind(id, at));
    stmts.push(db.prepare(`UPDATE employee_profiles SET ${prof.map(([k]) => `${k} = ?`).join(', ')}, updated_at = ? WHERE user_id = ?`).bind(...prof.map(([, val]) => val), at, id));
  }
  if (v.roles) stmts.push(...roleStatements(db, id, v.roles, at));
  // Access changes take effect at once: end the person's sessions.
  if (v.status === 'revoked' || v.employmentStatus === 'exited' || v.roles) stmts.push(db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id));
  if (!stmts.length) throw bad('Nothing to update.');
  await db.batch(stmts);
  await audit(db, actor, 'user.update', 'user', id, { fields: Object.keys(v), roles: v.roles?.map((r) => `${r.role}${r.locationId ? `@${r.locationId}` : ''}`) });
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ roster import (CSV)

const ROSTER_COLUMNS = ['email', 'name', 'employee_id', 'location', 'department', 'designation', 'employment_status', 'exit_date'];

interface RosterRow { line: number; email: string; name: string; code: string | null; loc: number | null; dept: string | null; designation: string; status: 'active' | 'exited'; exitDate: string | null }

admin.get('/roster/template.csv', requireAdmin, (c) =>
  new Response(`${ROSTER_COLUMNS.join(',')}\r\nasha.rao@example.com,Asha Rao,EMP0001,BLR,Engineering,Software Engineer,active,\r\n`, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="roster-template.csv"', 'Cache-Control': 'no-store' },
  }));

admin.post('/roster/import', requireAdmin, async (c) => {
  const actor = c.get('user');
  const v = await parseBody(c, rosterImportSchema);
  const db = c.env.DB;
  const settings = await loadSettings(db);
  const domains = allowedDomains(c.env, settings);
  if (!domains.length) throw unprocessable('Set the allowed Google Workspace domain(s) before importing a roster.', 'no_domains');
  const table = parseCsv(v.csv).filter((r) => r.some((x) => x.trim()));
  if (table.length < 2) throw bad('The file has no data rows.');
  if (table.length > 2501) throw bad('Import at most 2,500 people at a time.');
  const header = table[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const col = (name: string) => header.indexOf(name);
  for (const req of ['email', 'name']) if (col(req) < 0) throw bad(`Missing column "${req}". Expected: ${ROSTER_COLUMNS.join(', ')}.`);

  const [locs, users] = await db.batch([
    db.prepare('SELECT id, code, name FROM locations'),
    db.prepare(`SELECT u.id, u.email, u.name, u.status, p.employee_code, p.location_id, d.name AS dept, p.designation, p.employment_status, p.exit_date
                FROM users u LEFT JOIN employee_profiles p ON p.user_id = u.id LEFT JOIN departments d ON d.id = p.department_id`),
  ]);
  const locBy = new Map<string, number>();
  for (const l of locs.results as { id: number; code: string; name: string }[]) { locBy.set(l.code.toLowerCase(), l.id); locBy.set(l.name.toLowerCase(), l.id); }
  type Existing = { id: string; email: string; name: string; status: string; employee_code: string | null; location_id: number | null; dept: string | null; designation: string | null; employment_status: string | null; exit_date: string | null };
  const byEmail = new Map((users.results as Existing[]).map((u) => [u.email.toLowerCase(), u]));
  const codeOwner = new Map((users.results as Existing[]).filter((u) => u.employee_code).map((u) => [u.employee_code!.toLowerCase(), u.email.toLowerCase()]));

  const errors: { line: number; message: string }[] = [];
  const good: RosterRow[] = [];
  const seenEmail = new Set<string>();
  const seenCode = new Map<string, number>();
  for (let i = 1; i < table.length; i++) {
    const r = table[i];
    const get = (name: string) => (col(name) >= 0 ? (r[col(name)] ?? '').trim() : '');
    const line = i + 1;
    const email = get('email').toLowerCase();
    const fail = (message: string) => errors.push({ line, message });
    if (!z.string().email().safeParse(email).success) { fail('Invalid email'); continue; }
    if (!domains.includes(email.split('@')[1])) { fail(`Email is not on an allowed company domain (${domains.join(', ')})`); continue; }
    if (seenEmail.has(email)) { fail('Email appears more than once in the file'); continue; }
    const name = get('name');
    if (!name || name.length > 120) { fail('Name is required (max 120 characters)'); continue; }
    const code = get('employee_id') || null;
    if (code && code.length > 40) { fail('Employee ID is too long'); continue; }
    if (code) {
      const k = code.toLowerCase();
      if (seenCode.has(k)) { fail(`Employee ID also used on line ${seenCode.get(k)}`); continue; }
      const owner = codeOwner.get(k);
      if (owner && owner !== email) { fail('Employee ID belongs to another person already in the portal'); continue; }
    }
    const locRaw = get('location');
    const loc = locRaw ? locBy.get(locRaw.toLowerCase()) ?? null : null;
    if (locRaw && loc === null) { fail(`Unknown location "${locRaw}" (use a code such as BLR, HYD, BBSR, OTH or the location name)`); continue; }
    const status = (get('employment_status') || 'active').toLowerCase();
    if (status !== 'active' && status !== 'exited') { fail('employment_status must be active or exited'); continue; }
    const exitDate = get('exit_date') || null;
    if (exitDate && !/^\d{4}-\d{2}-\d{2}$/.test(exitDate)) { fail('exit_date must be YYYY-MM-DD'); continue; }
    const dept = get('department') || null;
    if (dept && dept.length > 80) { fail('Department name is too long'); continue; }
    seenEmail.add(email);
    if (code) seenCode.set(code.toLowerCase(), line);
    good.push({ line, email, name, code, loc, dept, designation: get('designation').slice(0, 120), status: status as 'active' | 'exited', exitDate });
  }

  const created = good.filter((g) => !byEmail.has(g.email));
  const changed = good.filter((g) => {
    const e = byEmail.get(g.email);
    return e && (e.name !== g.name || (e.employee_code ?? null) !== g.code || (e.location_id ?? null) !== g.loc || (e.dept ?? null)?.toLowerCase() !== g.dept?.toLowerCase()
      || (e.designation ?? '') !== g.designation || (e.employment_status ?? 'active') !== g.status || (e.exit_date ?? null) !== g.exitDate);
  });
  const knownDepts = new Set((users.results as Existing[]).map((u) => u.dept?.toLowerCase()).filter(Boolean));
  const allDepts = (await db.prepare('SELECT name FROM departments').all<{ name: string }>()).results.map((d) => d.name.toLowerCase());
  for (const d of allDepts) knownDepts.add(d);
  const newDepts = [...new Set(good.map((g) => g.dept).filter((d): d is string => !!d && !knownDepts.has(d.toLowerCase())))];
  const fileEmails = new Set(good.map((g) => g.email));
  const adminIds = new Set((await db.prepare("SELECT user_id FROM user_roles WHERE role_key = 'admin'").all<{ user_id: string }>()).results.map((r) => r.user_id));
  const toRevoke = v.revokeMissing && errors.length === 0
    ? (users.results as Existing[]).filter((u) => u.status === 'active' && !fileEmails.has(u.email.toLowerCase()) && !adminIds.has(u.id))
    : [];
  const summary = {
    rows: table.length - 1, valid: good.length, errors, create: created.length, update: changed.length, unchanged: good.length - created.length - changed.length,
    newDepartments: newDepts, revoke: toRevoke.length, revokeSkippedBecauseOfErrors: v.revokeMissing && errors.length > 0,
    preview: [...created.slice(0, 10).map((g) => ({ line: g.line, action: 'create', email: g.email })), ...changed.slice(0, 10).map((g) => ({ line: g.line, action: 'update', email: g.email }))],
  };
  if (v.dryRun) return c.json({ dryRun: true, ...summary });
  if (errors.length) throw unprocessable(`Fix the ${errors.length} row error(s) first (run a dry run to see them).`, 'roster_errors');

  const at = now();
  const payload = JSON.stringify(good.map((g) => ({ id: byEmail.get(g.email)?.id ?? uuid(), email: g.email, name: g.name, code: g.code, loc: g.loc, dept: g.dept, designation: g.designation, status: g.status, exitDate: g.exitDate })));
  const stmts: D1PreparedStatement[] = [
    db.prepare('INSERT OR IGNORE INTO departments (name) SELECT value FROM json_each(?)').bind(JSON.stringify(newDepts)),
    db.prepare(`INSERT INTO users (id, email, name, status, created_at, updated_at)
        SELECT json_extract(value, '$.id'), json_extract(value, '$.email'), json_extract(value, '$.name'), 'active', ?, ? FROM json_each(?) WHERE true
        ON CONFLICT(email) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at`).bind(at, at, payload),
    db.prepare(`INSERT INTO employee_profiles (user_id, employee_code, location_id, department_id, designation, employment_status, exit_date, updated_at)
        SELECT u.id, json_extract(j.value, '$.code'), json_extract(j.value, '$.loc'), d.id, json_extract(j.value, '$.designation'),
               json_extract(j.value, '$.status'), json_extract(j.value, '$.exitDate'), ?
          FROM json_each(?) j JOIN users u ON u.email = json_extract(j.value, '$.email') LEFT JOIN departments d ON d.name = json_extract(j.value, '$.dept') WHERE true
        ON CONFLICT(user_id) DO UPDATE SET employee_code = excluded.employee_code, location_id = excluded.location_id, department_id = excluded.department_id,
          designation = excluded.designation, employment_status = excluded.employment_status, exit_date = excluded.exit_date, updated_at = excluded.updated_at`).bind(at, payload),
    // Exited employees lose employee-portal sessions at once (admins keep access).
    db.prepare(`DELETE FROM sessions WHERE kind = 'employee' AND user_id IN (SELECT user_id FROM employee_profiles WHERE employment_status = 'exited')
        AND user_id NOT IN (SELECT user_id FROM user_roles WHERE role_key = 'admin')`),
  ];
  if (toRevoke.length) {
    const ids = JSON.stringify(toRevoke.map((u) => u.id));
    stmts.push(db.prepare("UPDATE users SET status = 'revoked', updated_at = ? WHERE id IN (SELECT value FROM json_each(?))").bind(at, ids));
    stmts.push(db.prepare('DELETE FROM sessions WHERE user_id IN (SELECT value FROM json_each(?))').bind(ids));
  }
  await db.batch(stmts);
  await audit(db, actor, 'roster.import', 'user', null, { rows: good.length, created: created.length, updated: changed.length, revoked: toRevoke.length, newDepartments: newDepts.length });
  return c.json({ dryRun: false, ...summary });
});

// ------------------------------------------------------------------ reference data

admin.get('/reference', hrOrAdmin, async (c) => {
  const db = c.env.DB;
  const [cats, subs, locs, deps, sla, esc, hol, routes] = await db.batch([
    db.prepare('SELECT * FROM ticket_categories ORDER BY sort_order, code'),
    db.prepare('SELECT * FROM ticket_subcategories ORDER BY category_id, sort_order, name'),
    db.prepare('SELECT * FROM locations ORDER BY sort_order, name'),
    db.prepare('SELECT * FROM departments ORDER BY sort_order, name'),
    db.prepare('SELECT * FROM sla_policies ORDER BY priority'),
    db.prepare('SELECT * FROM escalation_rules ORDER BY level, id'),
    db.prepare('SELECT h.*, l.name AS location_name FROM holidays h LEFT JOIN locations l ON l.id = h.location_id ORDER BY h.date'),
    db.prepare(`SELECT r.*, u.name AS assignee_name, l.name AS location_name, c.name AS category_name FROM routing_rules r
                JOIN users u ON u.id = r.assignee_id LEFT JOIN locations l ON l.id = r.location_id LEFT JOIN ticket_categories c ON c.id = r.category_id ORDER BY r.id`),
  ]);
  const s = await loadSettings(db);
  return c.json({
    categories: cats.results, subcategories: subs.results, locations: locs.results, departments: deps.results, slaPolicies: sla.results,
    escalationRules: esc.results, holidays: hol.results, routingRules: routes.results,
    settings: { ...s, envAllowedEmailDomains: (c.env.ALLOWED_EMAIL_DOMAINS || '').split(',').map((d) => d.trim()).filter(Boolean) },
  });
});

admin.post('/categories', requireAdmin, async (c) => {
  const v = await parseBody(c, categorySchema);
  const db = c.env.DB;
  const used = new Set((await db.prepare('SELECT code FROM ticket_categories').all<{ code: string }>()).results.map((r) => r.code));
  const code = 'JKLMNOPQRSTUVWXYZ'.split('').find((l) => !used.has(l)) ?? `X${used.size + 1}`;
  const r = await db.prepare('INSERT INTO ticket_categories (code, name, description, default_priority, is_fnf, is_active, sort_order) VALUES (?,?,?,?,?,?,?) RETURNING id')
    .bind(code, v.name, v.description, v.defaultPriority, v.isFnf ? 1 : 0, v.isActive ? 1 : 0, v.sortOrder).first<{ id: number }>();
  await audit(db, c.get('user'), 'category.create', 'category', String(r!.id), { code, name: v.name });
  return c.json({ id: r!.id, code }, 201);
});
admin.patch('/categories/:id', requireAdmin, async (c) => {
  const v = await parseBody(c, categorySchema);
  const id = Number(c.req.param('id'));
  const r = await c.env.DB.prepare('UPDATE ticket_categories SET name = ?, description = ?, default_priority = ?, is_active = ?, sort_order = ?, is_fnf = COALESCE(?, is_fnf) WHERE id = ?')
    .bind(v.name, v.description, v.defaultPriority, v.isActive ? 1 : 0, v.sortOrder, v.isFnf === undefined ? null : v.isFnf ? 1 : 0, id).run();
  if (!r.meta.changes) throw notFound('Category not found.');
  await audit(c.env.DB, c.get('user'), 'category.update', 'category', String(id), { isActive: v.isActive });
  return c.json({ ok: true });
});
admin.post('/subcategories', requireAdmin, async (c) => {
  const v = await parseBody(c, subcategorySchema);
  try {
    const r = await c.env.DB.prepare('INSERT INTO ticket_subcategories (category_id, name, default_priority, asks_unpaid, is_active, sort_order) VALUES (?,?,?,?,?,?) RETURNING id')
      .bind(v.categoryId, v.name, v.defaultPriority, v.asksUnpaid ? 1 : 0, v.isActive ? 1 : 0, v.sortOrder).first<{ id: number }>();
    await audit(c.env.DB, c.get('user'), 'subcategory.create', 'subcategory', String(r!.id), { categoryId: v.categoryId });
    return c.json({ id: r!.id }, 201);
  } catch (e) {
    if (String(e).includes('UNIQUE')) throw conflict('That subcategory already exists in this category.');
    if (String(e).includes('FOREIGN KEY')) throw bad('Unknown category.');
    throw e;
  }
});
admin.patch('/subcategories/:id', requireAdmin, async (c) => {
  const v = await parseBody(c, subcategorySchema);
  const id = Number(c.req.param('id'));
  const r = await c.env.DB.prepare('UPDATE ticket_subcategories SET category_id = ?, name = ?, default_priority = ?, asks_unpaid = ?, is_active = ?, sort_order = ? WHERE id = ?')
    .bind(v.categoryId, v.name, v.defaultPriority, v.asksUnpaid ? 1 : 0, v.isActive ? 1 : 0, v.sortOrder, id).run();
  if (!r.meta.changes) throw notFound('Subcategory not found.');
  await audit(c.env.DB, c.get('user'), 'subcategory.update', 'subcategory', String(id), { isActive: v.isActive });
  return c.json({ ok: true });
});

// New SLA targets apply to tickets created from now on; open tickets keep the due dates they were given.
admin.put('/sla-policies', requireAdmin, async (c) => {
  const v = await parseBody(c, slaPolicySchema);
  if (new Set(v.policies.map((p) => p.priority)).size !== 4) throw bad('Give exactly one policy for each of P1-P4.');
  const db = c.env.DB;
  const at = now();
  await db.batch(v.policies.map((p) => db.prepare('UPDATE sla_policies SET ack_value = ?, ack_unit = ?, resolution_value = ?, resolution_unit = ?, updated_at = ? WHERE priority = ?')
    .bind(p.ackValue, p.ackUnit, p.resolutionValue, p.resolutionUnit, at, p.priority)));
  await audit(db, c.get('user'), 'sla.update', 'settings', 'sla_policies', { policies: v.policies });
  return c.json({ ok: true });
});

admin.put('/escalation-rules', requireAdmin, async (c) => {
  const v = await parseBody(c, escalationRuleSchema);
  const db = c.env.DB;
  const level = { resolution_at_risk: 1, ack_breach: 1, resolution_breach: 2, resolution_breach_1d: 3 } as const;
  await db.batch([
    db.prepare('DELETE FROM escalation_rules'),
    ...v.rules.map((r) => db.prepare('INSERT INTO escalation_rules (trigger, priority, notify_role, level) VALUES (?,?,?,?)').bind(r.trigger, r.priority ?? null, r.notifyRole, level[r.trigger])),
  ]);
  await audit(db, c.get('user'), 'escalation.update', 'settings', 'escalation_rules', { count: v.rules.length });
  return c.json({ ok: true });
});

admin.post('/holidays', requireAdmin, async (c) => {
  const v = await parseBody(c, holidaySchema);
  try {
    const r = await c.env.DB.prepare('INSERT INTO holidays (date, name, location_id) VALUES (?,?,?) RETURNING id').bind(v.date, v.name, v.locationId ?? null).first<{ id: number }>();
    await audit(c.env.DB, c.get('user'), 'holiday.create', 'holiday', String(r!.id), { date: v.date, locationId: v.locationId ?? null });
    return c.json({ id: r!.id }, 201);
  } catch (e) {
    if (String(e).includes('UNIQUE')) throw conflict('That date is already a holiday for this location.');
    throw e;
  }
});
admin.delete('/holidays/:id', requireAdmin, async (c) => {
  const id = Number(c.req.param('id'));
  await c.env.DB.prepare('DELETE FROM holidays WHERE id = ?').bind(id).run();
  await audit(c.env.DB, c.get('user'), 'holiday.delete', 'holiday', String(id), {});
  return c.json({ ok: true });
});

admin.post('/routing-rules', requireAdmin, async (c) => {
  const v = await parseBody(c, routingRuleSchema);
  const db = c.env.DB;
  const staff = await db.prepare("SELECT 1 FROM user_roles r JOIN users u ON u.id = r.user_id WHERE r.user_id = ? AND r.role_key IN ('hr','finance','admin') AND u.status = 'active'").bind(v.assigneeId).first();
  if (!staff) throw bad('Route tickets to an active HR, Finance or admin user.');
  const r = await db.prepare('INSERT INTO routing_rules (location_id, category_id, priority, assignee_id, team, created_at) VALUES (?,?,?,?,?,?) RETURNING id')
    .bind(v.locationId ?? null, v.categoryId ?? null, v.priority ?? null, v.assigneeId, v.team, now()).first<{ id: number }>();
  await audit(db, c.get('user'), 'routing.create', 'routing_rule', String(r!.id), { ...v });
  return c.json({ id: r!.id }, 201);
});
admin.delete('/routing-rules/:id', requireAdmin, async (c) => {
  const id = Number(c.req.param('id'));
  await c.env.DB.prepare('DELETE FROM routing_rules WHERE id = ?').bind(id).run();
  await audit(c.env.DB, c.get('user'), 'routing.delete', 'routing_rule', String(id), {});
  return c.json({ ok: true });
});

admin.put('/settings', requireAdmin, async (c) => {
  const actor = c.get('user');
  const v = await parseBody(c, settingsSchema);
  const db = c.env.DB;
  const at = now();
  const { departments, ...rest } = v;
  if (rest.attachmentsEnabled) throw unprocessable('Attachments stay off until a private, approved file store with malware scanning is configured and IT/security has approved it. See docs/SECURITY.md.', 'attachments_blocked');
  if (rest.businessHours && rest.businessHours.end <= rest.businessHours.start) throw bad('Business hours must end after they start.');
  const stmts = Object.entries(rest).filter(([, val]) => val !== undefined).map(([k, val]) =>
    db.prepare('INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
      .bind(k, JSON.stringify(val), at, actor.id));
  if (departments) {
    for (const [i, d] of departments.entries()) {
      stmts.push(d.id
        ? db.prepare('UPDATE departments SET name = ?, is_active = ?, sort_order = ? WHERE id = ?').bind(d.name, d.isActive ? 1 : 0, i, d.id)
        : db.prepare('INSERT INTO departments (name, is_active, sort_order) VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET is_active = excluded.is_active').bind(d.name, d.isActive ? 1 : 0, i));
    }
  }
  if (!stmts.length) throw bad('Nothing to update.');
  try {
    await db.batch(stmts);
  } catch (e) {
    if (String(e).includes('UNIQUE')) throw conflict('Two departments have the same name.');
    throw e;
  }
  await audit(db, actor, 'settings.update', 'settings', null, { keys: Object.keys(v) });
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ knowledge base (drafts until People & Culture approves)

admin.get('/kb', hrOrAdmin, async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT k.id, k.slug, k.title, k.status, k.category_id AS categoryId, k.updated_at AS updatedAt, k.approved_at AS approvedAt,
      u.name AS updatedBy, a.name AS approvedBy FROM kb_articles k LEFT JOIN users u ON u.id = k.updated_by LEFT JOIN users a ON a.id = k.approved_by ORDER BY k.sort_order, k.title`).all();
  return c.json({ articles: results });
});
admin.get('/kb/:id', hrOrAdmin, async (c) => {
  const a = await c.env.DB.prepare('SELECT * FROM kb_articles WHERE id = ?').bind(Number(c.req.param('id'))).first();
  if (!a) throw notFound('Article not found.');
  return c.json({ article: a });
});
admin.post('/kb', hrOrAdmin, async (c) => {
  const u = c.get('user');
  const v = await parseBody(c, kbArticleSchema);
  if (v.status === 'published' && !u.isAdmin) throw forbidden('Only an admin (People & Culture approver) can publish.');
  const at = now();
  try {
    const r = await c.env.DB.prepare(`INSERT INTO kb_articles (slug, title, body, category_id, status, updated_by, updated_at, approved_by, approved_at) VALUES (?,?,?,?,?,?,?,?,?) RETURNING id`)
      .bind(v.slug, v.title, v.body, v.categoryId ?? null, v.status, u.id, at, v.status === 'published' ? u.id : null, v.status === 'published' ? at : null).first<{ id: number }>();
    await audit(c.env.DB, u, 'kb.create', 'kb_article', String(r!.id), { slug: v.slug, status: v.status });
    return c.json({ id: r!.id }, 201);
  } catch (e) {
    if (String(e).includes('UNIQUE')) throw conflict('An article with that link name already exists.');
    throw e;
  }
});
admin.patch('/kb/:id', hrOrAdmin, async (c) => {
  const u = c.get('user');
  const id = Number(c.req.param('id'));
  const v = await parseBody(c, kbArticleSchema);
  const before = await c.env.DB.prepare('SELECT status FROM kb_articles WHERE id = ?').bind(id).first<{ status: string }>();
  if (!before) throw notFound('Article not found.');
  if ((v.status === 'published' || before.status === 'published') && !u.isAdmin) throw forbidden('Only an admin (People & Culture approver) can change a published article or publish one.');
  const at = now();
  const publishing = v.status === 'published';
  // Any edit to a published article is re-approved by the admin making it.
  await c.env.DB.prepare(`UPDATE kb_articles SET slug = ?, title = ?, body = ?, category_id = ?, status = ?, updated_by = ?, updated_at = ?,
      approved_by = ?, approved_at = ? WHERE id = ?`).bind(v.slug, v.title, v.body, v.categoryId ?? null, v.status, u.id, at, publishing ? u.id : null, publishing ? at : null, id).run();
  await audit(c.env.DB, u, publishing ? 'kb.publish' : 'kb.update', 'kb_article', String(id), { status: v.status });
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ audit log

admin.get('/audit', requireAdmin, async (c) => {
  const q = c.req.query();
  const where = ['1=1'];
  const p: unknown[] = [];
  if (q.action) { where.push('action LIKE ?'); p.push(`${q.action.replace(/[%_]/g, '')}%`); }
  if (q.entity && q.entityId) { where.push('entity_type = ? AND entity_id = ?'); p.push(q.entity, q.entityId); }
  if (q.actor) { where.push('actor_email = ?'); p.push(q.actor.toLowerCase()); }
  const pageSize = intParam(q.pageSize, 50, 10, 200);
  const page = intParam(q.page, 1, 1, 10_000);
  const { results } = await c.env.DB.prepare(`SELECT id, actor_email AS actorEmail, action, entity_type AS entityType, entity_id AS entityId, details, created_at AS createdAt
      FROM audit_logs WHERE ${where.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`).bind(...p, pageSize + 1, (page - 1) * pageSize).all<{ details: string }>();
  return c.json({ page, pageSize, hasMore: results.length > pageSize, entries: results.slice(0, pageSize).map((r) => ({ ...r, details: JSON.parse(r.details || '{}') })) });
});

// ------------------------------------------------------------------ former employees (Full & Final access)

function canGrantFor(u: AuthUser, locationId: number | null): boolean {
  if (u.isAdmin) return true;
  if (!u.isHr) return false;
  return u.hrLocations === 'all' || (locationId !== null && u.hrLocations.includes(locationId));
}

admin.get('/former-access', hrOrAdmin, async (c) => {
  const u = c.get('user');
  const { results } = await c.env.DB.prepare(`SELECT g.id, g.personal_email AS personalEmail, g.expires_on AS expiresOn, g.created_at AS createdAt, g.revoked_at AS revokedAt,
      e.id AS employeeUserId, e.name AS employeeName, p.employee_code AS employeeCode, p.location_id AS locationId, cb.name AS grantedBy
      FROM external_access_grants g JOIN users e ON e.id = g.employee_user_id LEFT JOIN employee_profiles p ON p.user_id = e.id LEFT JOIN users cb ON cb.id = g.created_by
      ORDER BY g.created_at DESC LIMIT 300`).all<{ locationId: number | null }>();
  return c.json({ grants: results.filter((g) => canGrantFor(u, g.locationId)) });
});
admin.post('/former-access', hrOrAdmin, async (c) => {
  const u = c.get('user');
  const v = await parseBody(c, formerAccessSchema);
  const db = c.env.DB;
  const emp = await db.prepare('SELECT u.id, p.location_id, p.employment_status FROM users u LEFT JOIN employee_profiles p ON p.user_id = u.id WHERE u.id = ?')
    .bind(v.employeeUserId).first<{ id: string; location_id: number | null; employment_status: string | null }>();
  if (!emp || !canGrantFor(u, emp.location_id)) throw notFound('Employee not found.');
  if (emp.employment_status !== 'exited') throw unprocessable('Mark the employee as exited before granting Full & Final access.');
  const domains = allowedDomains(c.env, await loadSettings(db));
  if (domains.includes(v.personalEmail.split('@')[1])) throw bad('Use the person\'s personal email, not a company account.');
  const today = new Date(now() + 330 * 60_000).toISOString().slice(0, 10);
  const max = new Date(now() + 330 * 60_000 + 180 * 86_400_000).toISOString().slice(0, 10);
  if (v.expiresOn < today || v.expiresOn > max) throw bad('Choose an expiry date within the next 180 days.');
  const r = await db.prepare('INSERT INTO external_access_grants (employee_user_id, personal_email, expires_on, created_by, created_at) VALUES (?,?,?,?,?) RETURNING id')
    .bind(v.employeeUserId, v.personalEmail, v.expiresOn, u.id, now()).first<{ id: number }>();
  await audit(db, u, 'former_access.grant', 'user', v.employeeUserId, { grantId: r!.id, expiresOn: v.expiresOn });
  return c.json({ id: r!.id }, 201);
});
admin.post('/former-access/:id/revoke', hrOrAdmin, async (c) => {
  const u = c.get('user');
  const id = Number(c.req.param('id'));
  const db = c.env.DB;
  const g = await db.prepare('SELECT g.employee_user_id, p.location_id FROM external_access_grants g LEFT JOIN employee_profiles p ON p.user_id = g.employee_user_id WHERE g.id = ?')
    .bind(id).first<{ employee_user_id: string; location_id: number | null }>();
  if (!g || !canGrantFor(u, g.location_id)) throw notFound('Grant not found.');
  await db.batch([
    db.prepare('UPDATE external_access_grants SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').bind(now(), id),
    db.prepare("DELETE FROM sessions WHERE user_id = ? AND kind = 'former'").bind(g.employee_user_id),
  ]);
  await audit(db, u, 'former_access.revoke', 'user', g.employee_user_id, { grantId: id });
  return c.json({ ok: true });
});
admin.get('/exited-employees', hrOrAdmin, async (c) => {
  const u = c.get('user');
  const { results } = await c.env.DB.prepare(`SELECT u.id, u.name, p.employee_code AS employeeCode, p.location_id AS locationId, p.exit_date AS exitDate
      FROM users u JOIN employee_profiles p ON p.user_id = u.id WHERE p.employment_status = 'exited' ORDER BY p.exit_date DESC LIMIT 500`).all<{ locationId: number | null }>();
  return c.json({ employees: results.filter((e) => canGrantFor(u, e.locationId)) });
});

// ------------------------------------------------------------------ payroll cycles (headcount for rates)

admin.get('/payroll-cycles', requireRole('admin', 'finance', 'hr'), async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT pc.payroll_month AS payrollMonth, pc.cycle_start AS cycleStart, pc.cycle_end AS cycleEnd, pc.salary_credit_date AS salaryCreditDate,
      pc.employees_processed AS employeesProcessed, pc.notes, (SELECT COUNT(*) FROM tickets t WHERE t.payroll_month = pc.payroll_month) AS tickets
      FROM payroll_cycles pc ORDER BY pc.payroll_month DESC LIMIT 36`).all();
  return c.json({ cycles: results });
});
admin.put('/payroll-cycles/:month', requireRole('admin', 'finance'), async (c) => {
  const month = c.req.param('month');
  if (!isPayrollMonth(month)) throw bad('Use a payroll month like 2026-11.');
  const v = await parseBody(c, payrollCycleSchema);
  const db = c.env.DB;
  const s = await loadSettings(db);
  const cyc = payrollCycle(month, s.cycle);
  await db.prepare(`INSERT INTO payroll_cycles (payroll_month, cycle_start, cycle_end, salary_credit_date, employees_processed, notes, updated_at) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(payroll_month) DO UPDATE SET salary_credit_date = excluded.salary_credit_date, employees_processed = excluded.employees_processed, notes = excluded.notes, updated_at = excluded.updated_at`)
    .bind(month, cyc.start, cyc.end, v.salaryCreditDate ?? null, v.employeesProcessed, v.notes, now()).run();
  await audit(db, c.get('user'), 'payroll_cycle.update', 'payroll_cycle', month, { employeesProcessed: v.employeesProcessed });
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ retention

async function retentionCandidates(db: D1Database, months: number) {
  const cutoff = now() - months * 30.44 * 86_400_000;
  const r = await db.prepare(`SELECT COUNT(*) AS n, MIN(created_at) AS oldest FROM tickets
      WHERE status IN ('closed','duplicate','cancelled') AND COALESCE(closed_at, updated_at) < ?`).bind(cutoff).first<{ n: number; oldest: number | null }>();
  return { cutoff, count: r?.n ?? 0, oldest: r?.oldest ?? null };
}

admin.get('/retention', requireAdmin, async (c) => {
  const s = await loadSettings(c.env.DB);
  return c.json({ retentionMonths: s.retentionMonths, ...(await retentionCandidates(c.env.DB, s.retentionMonths)) });
});

// Irreversible: removes closed tickets (with their comments, history and adjustments) older than the retention period.
admin.post('/retention/purge', requireAdmin, async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { confirm?: string };
  if (body.confirm !== 'PURGE') throw bad('Type PURGE to confirm. This cannot be undone.');
  const db = c.env.DB;
  const s = await loadSettings(db);
  const { cutoff, count } = await retentionCandidates(db, s.retentionMonths);
  const ids = `SELECT id FROM tickets WHERE status IN ('closed','duplicate','cancelled') AND COALESCE(closed_at, updated_at) < ${Math.floor(cutoff)} ORDER BY id LIMIT 500`;
  // Child rows first (references without ON DELETE CASCADE), then the tickets.
  await db.batch([
    db.prepare(`UPDATE tickets SET previous_ticket_id = NULL WHERE previous_ticket_id IN (${ids})`),
    db.prepare(`UPDATE tickets SET duplicate_of_ticket_id = NULL WHERE duplicate_of_ticket_id IN (${ids})`),
    db.prepare(`UPDATE appointment_bookings SET ticket_id = NULL WHERE ticket_id IN (${ids})`),
    db.prepare(`DELETE FROM tickets WHERE id IN (${ids})`),
  ]);
  await audit(db, c.get('user'), 'retention.purge', 'ticket', null, { eligible: count, batchLimit: 500, retentionMonths: s.retentionMonths });
  return c.json({ ok: true, purged: Math.min(count, 500), remaining: Math.max(0, count - 500) });
});
