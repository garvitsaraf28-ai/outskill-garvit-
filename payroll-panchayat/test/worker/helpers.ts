// Test helpers: synthetic people (example.com only), a signed-in HTTP client
// that goes through the real Worker (cookies, CSRF header, Origin), and a
// valid ticket body. No real employee data is used anywhere in the tests.

import { env, SELF } from 'cloudflare:test';
import { addMonths, payrollMonthFor } from '@shared/dates';

export const ORIGIN = 'http://app.test';
export const PREV_MONTH = addMonths(payrollMonthFor(Date.now()), -1);

type RoleSpec = [role: 'hr' | 'finance' | 'admin', locationId: number | null];
export interface Person { id: string; email: string; name: string; code: string; loc: number; roles: RoleSpec[]; exited?: boolean }

const p = (n: number, email: string, name: string, loc: number, roles: RoleSpec[] = [], exited = false): Person =>
  ({ id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, email, name, code: `TST${String(n).padStart(4, '0')}`, loc, roles, exited });

export const people = {
  emp1: p(1, 'asha.test@example.com', 'Asha Test', 1),
  emp2: p(2, 'ravi.test@example.com', 'Ravi Test', 2),
  emp3: p(3, 'neha.test@example.com', 'Neha Test', 1),
  hrBlr: p(10, 'hr.blr@example.com', 'HR Bengaluru', 1, [['hr', 1]]),
  hrHyd: p(11, 'hr.hyd@example.com', 'HR Hyderabad', 2, [['hr', 2]]),
  hrLead: p(12, 'hr.lead@example.com', 'HR Lead', 1, [['hr', null]]),
  finance: p(20, 'finance@example.com', 'Finance Analyst', 1, [['finance', null]]),
  admin: p(30, 'chro@example.com', 'CHRO Admin', 1, [['admin', null]]),
  former: p(40, 'former.test@example.com', 'Former Test', 1, [], true),
};

export async function seedPeople() {
  const t = Date.now();
  const stmts: D1PreparedStatement[] = [];
  for (const x of Object.values(people)) {
    stmts.push(env.DB.prepare("INSERT INTO users (id, email, name, status, created_at, updated_at) VALUES (?,?,?,'active',?,?)").bind(x.id, x.email, x.name, t, t));
    stmts.push(env.DB.prepare('INSERT INTO employee_profiles (user_id, employee_code, location_id, department_id, designation, employment_status, updated_at) VALUES (?,?,?,?,?,?,?)')
      .bind(x.id, x.code, x.loc, 1, 'Associate', x.exited ? 'exited' : 'active', t));
    for (const [role, loc] of x.roles) stmts.push(env.DB.prepare('INSERT INTO user_roles (user_id, role_key, location_id, created_at) VALUES (?,?,?,?)').bind(x.id, role, loc, t));
  }
  // Tests submit many tickets per person; the per-person hourly limit has its own test.
  stmts.push(env.DB.prepare("UPDATE settings SET value = '1000' WHERE key = 'maxTicketsPerHour'"));
  // Most tests run with the portal open; the go-live gate has its own test file.
  stmts.push(env.DB.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('goLive', ?, ?)").bind(JSON.stringify({ status: 'live', liveSince: t, changedAt: t, pausedReason: '', itSecurity: null, privacy: null }), t));
  await env.DB.batch(stmts);
}

export interface Res<T = any> { status: number; body: T; text: string; headers: Headers }

export class Client {
  cookie = '';
  csrf = '';
  constructor(public who: Person | null) {}

  async login() {
    const r = await SELF.fetch(`${ORIGIN}/auth/dev-login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify({ email: this.who!.email }),
    });
    if (r.status !== 200) throw new Error(`dev login failed: ${r.status} ${await r.text()}`);
    this.cookie = (r.headers.get('set-cookie') ?? '').split(';')[0];
    const s = await this.get('/api/session');
    this.csrf = s.body.csrfToken;
    return this;
  }

  async req<T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res<T>> {
    const h: Record<string, string> = { Origin: ORIGIN, ...headers };
    if (this.cookie) h.Cookie = this.cookie;
    if (method !== 'GET' && this.csrf && !('X-CSRF-Token' in headers)) h['X-CSRF-Token'] = this.csrf;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const r = await SELF.fetch(`${ORIGIN}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    let parsed: unknown = null;
    try { parsed = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, body: parsed as T, text, headers: r.headers };
  }
  get<T = any>(path: string) { return this.req<T>('GET', path); }
  post<T = any>(path: string, body: unknown = {}, headers?: Record<string, string>) { return this.req<T>('POST', path, body, headers); }
  put<T = any>(path: string, body: unknown = {}) { return this.req<T>('PUT', path, body); }
  patch<T = any>(path: string, body: unknown = {}) { return this.req<T>('PATCH', path, body); }
  del<T = any>(path: string) { return this.req<T>('DELETE', path); }
}

export const as = (who: Person) => new Client(who).login();

export async function subcategoryId(categoryId: number, name: string): Promise<number> {
  const r = await env.DB.prepare('SELECT id FROM ticket_subcategories WHERE category_id = ? AND name = ?').bind(categoryId, name).first<{ id: number }>();
  if (!r) throw new Error(`No subcategory ${name}`);
  return r.id;
}

export async function ticketBody(who: Person, over: Record<string, unknown> = {}) {
  return {
    idempotencyKey: crypto.randomUUID(),
    employeeCode: who.code, locationId: who.loc, departmentId: 1, designation: 'Associate', payrollMonth: PREV_MONTH,
    categoryId: 1, subcategoryId: await subcategoryId(1, 'Incorrect salary amount'),
    title: 'Salary credited is lower than expected',
    description: 'The net salary credited this month looks lower than my payslip estimate. Please check.',
    expectedAmountPaise: 5_000_000, actualAmountPaise: 4_800_000, previouslyReported: false, salaryUnpaid: null,
    preferredResolution: 'portal', preferredContactTime: '', declarationAccepted: true,
    ...over,
  };
}

/** Creates a ticket as `who` and returns { id, code }. */
export async function raise(client: Client, over: Record<string, unknown> = {}) {
  const r = await client.post('/api/tickets', await ticketBody(client.who!, over));
  if (r.status !== 201) throw new Error(`create failed ${r.status} ${r.text}`);
  return r.body as { id: string; code: string };
}

export async function version(id: string): Promise<number> {
  return (await env.DB.prepare('SELECT version FROM tickets WHERE id = ?').bind(id).first<{ version: number }>())!.version;
}
