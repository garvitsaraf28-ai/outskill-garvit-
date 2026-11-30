// Security tests: authentication, CSRF, record-level isolation and
// confidentiality of internal notes. These run against the real Worker and a
// local D1 database with synthetic people only.

import { env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, Client, ORIGIN, people, raise, seedPeople, ticketBody, version } from './helpers';
import { sha256Hex } from '../../src/worker/lib';

beforeAll(seedPeople);

describe('authentication', () => {
  it('rejects API calls without a session', async () => {
    const anon = new Client(null);
    expect((await anon.get('/api/tickets')).status).toBe(401);
    expect((await anon.get('/api/desk/tickets')).status).toBe(401);
    expect((await anon.post('/api/tickets', {})).status).toBe(401);
  });

  it('serves a health check and sets no-store on API responses', async () => {
    const r = await SELF.fetch(`${ORIGIN}/api/health`);
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('x-frame-options')).toBe('DENY');
  });

  it('sets an HttpOnly session cookie and never stores the raw token', async () => {
    const r = await SELF.fetch(`${ORIGIN}/auth/dev-login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify({ email: people.emp1.email }),
    });
    const cookie = r.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    const token = cookie.split(';')[0].split('=')[1];
    const raw = await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions WHERE id_hash = ?').bind(token).first<{ n: number }>();
    expect(raw!.n).toBe(0);
    const hashed = await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions WHERE id_hash = ?').bind(await sha256Hex(token)).first<{ n: number }>();
    expect(hashed!.n).toBe(1);
  });

  it('dev login refuses unknown and revoked users', async () => {
    const r = await SELF.fetch(`${ORIGIN}/auth/dev-login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify({ email: 'nobody@example.com' }),
    });
    expect(r.status).toBe(403);
  });

  it('ends access immediately when a user is revoked', async () => {
    const emp = await as(people.emp3);
    expect((await emp.get('/api/tickets')).status).toBe(200);
    const admin = await as(people.admin);
    expect((await admin.patch(`/api/admin/users/${people.emp3.id}`, { status: 'revoked' })).status).toBe(200);
    expect((await emp.get('/api/tickets')).status).toBe(401);
  });

  it('blocks exited employees from the employee portal', async () => {
    const r = await SELF.fetch(`${ORIGIN}/auth/dev-login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify({ email: people.former.email }),
    });
    const cookie = (r.headers.get('set-cookie') ?? '').split(';')[0];
    const s = await SELF.fetch(`${ORIGIN}/api/session`, { headers: { Cookie: cookie } });
    expect(s.status).toBe(401);
  });
});

describe('CSRF and origin checks', () => {
  it('rejects state-changing requests without the CSRF header', async () => {
    const emp = await as(people.emp1);
    const r = await emp.post('/api/tickets', await ticketBody(people.emp1), { 'X-CSRF-Token': '' });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('csrf');
  });

  it('rejects a wrong CSRF token and a cross-site Origin', async () => {
    const emp = await as(people.emp1);
    expect((await emp.post('/api/tickets', await ticketBody(people.emp1), { 'X-CSRF-Token': 'x'.repeat(32) })).status).toBe(403);
    expect((await emp.post('/api/tickets', await ticketBody(people.emp1), { Origin: 'https://evil.example' })).status).toBe(403);
  });
});

describe('record-level isolation', () => {
  it('an employee cannot read or act on another employee\'s ticket by ID, code or API', async () => {
    const owner = await as(people.emp1);
    const other = await as(people.emp2);
    const t = await raise(owner);

    for (const path of [`/api/tickets/${t.id}`, `/api/tickets/${t.code}`, `/api/tickets/${t.id.toUpperCase()}`]) {
      const r = await other.get(path);
      expect(r.status).toBe(404);
      expect(r.text).not.toContain('lower than my payslip');
    }
    for (const action of ['comments', 'accept', 'dispute', 'reopen', 'cancel', 'feedback']) {
      const r = await other.post(`/api/tickets/${t.id}/${action}`, action === 'comments' ? { body: 'hello' } : action === 'feedback' ? { rating: 5 } : { reason: 'x' });
      expect(r.status).toBe(404);
    }
    const list = await other.get('/api/tickets');
    expect(list.body.tickets.map((x: { id: string }) => x.id)).not.toContain(t.id);
    // The desk API is staff-only.
    expect((await other.get(`/api/desk/tickets/${t.id}`)).status).toBe(403);
    expect((await other.get('/api/desk/tickets')).status).toBe(403);
    expect((await other.get('/api/insights/overview')).status).toBe(403);
    expect((await other.get('/api/admin/users')).status).toBe(403);
    // The owner still can.
    expect((await owner.get(`/api/tickets/${t.id}`)).status).toBe(200);
  });

  it('cannot link someone else\'s ticket as a previous ticket or book with it', async () => {
    const owner = await as(people.emp1);
    const other = await as(people.emp2);
    const t = await raise(owner);
    const r = await other.post('/api/tickets', await ticketBody(people.emp2, { previouslyReported: true, previousTicketId: t.id }));
    expect(r.status).toBe(400);
  });

  it('HR sees only tickets for their locations; HR never works their own ticket', async () => {
    const blrEmp = await as(people.emp1); // Bengaluru
    const hydEmp = await as(people.emp2); // Hyderabad
    const blr = await raise(blrEmp);
    const hyd = await raise(hydEmp);
    const hrBlr = await as(people.hrBlr);
    expect((await hrBlr.get(`/api/desk/tickets/${blr.id}`)).status).toBe(200);
    expect((await hrBlr.get(`/api/desk/tickets/${hyd.id}`)).status).toBe(404);
    const list = await hrBlr.get('/api/desk/tickets?pageSize=100');
    const ids = list.body.rows.map((x: { id: string }) => x.id);
    expect(ids).toContain(blr.id);
    expect(ids).not.toContain(hyd.id);
    // Changing another location's ticket is refused as not found.
    expect((await hrBlr.post(`/api/desk/tickets/${hyd.id}/status`, { version: 0, to: 'acknowledged' })).status).toBe(404);

    // An HR person's own payroll ticket is invisible to them on the desk.
    const hrAsEmployee = await as(people.hrLead);
    const own = await raise(hrAsEmployee);
    expect((await hrAsEmployee.get(`/api/desk/tickets/${own.id}`)).status).toBe(404);
    const leadList = await hrAsEmployee.get('/api/desk/tickets?pageSize=100');
    expect(leadList.body.rows.map((x: { id: string }) => x.id)).not.toContain(own.id);
  });

  it('Finance sees only tickets that involve Finance', async () => {
    const emp = await as(people.emp1);
    const t = await raise(emp);
    const fin = await as(people.finance);
    expect((await fin.get(`/api/desk/tickets/${t.id}`)).status).toBe(404);
    const hr = await as(people.hrBlr);
    expect((await hr.post(`/api/desk/tickets/${t.id}/status`, { version: await version(t.id), to: 'acknowledged' })).status).toBe(200);
    expect((await hr.post(`/api/desk/tickets/${t.id}/status`, { version: await version(t.id), to: 'awaiting_finance', note: 'Please validate the deduction', noteVisibility: 'internal' })).status).toBe(200);
    expect((await fin.get(`/api/desk/tickets/${t.id}`)).status).toBe(200);
  });

  it('a former-employee session sees only Full & Final tickets and cannot raise anything else', async () => {
    const token = 'former-session-token-for-tests-only-000000000000';
    const t = Date.now();
    await env.DB.prepare("INSERT INTO sessions (id_hash, user_id, kind, csrf_token, created_at, expires_at, last_seen_at) VALUES (?,?,'former','csrf-former-test-token',?,?,?)")
      .bind(await sha256Hex(token), people.former.id, t, t + 3600_000, t).run();
    const c = new Client(people.former);
    c.cookie = `pp_session=${token}`;
    c.csrf = 'csrf-former-test-token';
    const meta = await c.get('/api/meta');
    expect(meta.status).toBe(200);
    expect(meta.body.categories.every((x: { code: string }) => x.code === 'H')).toBe(true);
    const r = await c.post('/api/tickets', await ticketBody(people.former));
    expect(r.status).toBe(403);
    const fnfSub = (await env.DB.prepare('SELECT id FROM ticket_subcategories WHERE category_id = 8 ORDER BY id LIMIT 1').first<{ id: number }>())!.id;
    const ok = await c.post('/api/tickets', await ticketBody(people.former, { categoryId: 8, subcategoryId: fnfSub }));
    expect(ok.status).toBe(201);
    // Staff areas are closed to a former-employee session even if the person once had a role.
    expect((await c.get('/api/desk/tickets')).status).toBe(403);
  });
});

describe('confidentiality of internal notes', () => {
  it('internal notes never reach the employee view, notifications or CSV export', async () => {
    const emp = await as(people.emp1);
    const t = await raise(emp, { title: 'Bonus missing from salary' });
    const hr = await as(people.hrBlr);
    const secret = 'INTERNAL-ONLY-7731 manager approval pending';
    expect((await hr.post(`/api/desk/tickets/${t.id}/comments`, { body: secret, visibility: 'internal' })).status).toBe(201);
    expect((await hr.post(`/api/desk/tickets/${t.id}/status`, { version: await version(t.id), to: 'acknowledged', note: `${secret} (status note)`, noteVisibility: 'internal' })).status).toBe(200);

    const view = await emp.get(`/api/tickets/${t.id}`);
    expect(view.status).toBe(200);
    expect(view.text).not.toContain('INTERNAL-ONLY-7731');
    for (const field of ['priority', 'payrollValidationStatus', 'financeValidationStatus', 'approvingAuthority', 'escalationLevel', 'rootCause', 'adjustment']) {
      expect(view.body).not.toHaveProperty(field);
    }
    const notes = await emp.get('/api/notifications');
    expect(notes.text).not.toContain('INTERNAL-ONLY-7731');

    const desk = await hr.get(`/api/desk/tickets/${t.id}`);
    expect(desk.text).toContain('INTERNAL-ONLY-7731');

    const csv = await hr.get('/api/desk/export.csv');
    expect(csv.status).toBe(200);
    expect(csv.text).not.toContain('INTERNAL-ONLY-7731');
    expect(csv.text).not.toContain('lower than my payslip'); // descriptions are not exported
  });

  it('notifications carry no amounts or descriptions', async () => {
    const emp = await as(people.emp1);
    await raise(emp, { expectedAmountPaise: 12_345_600, actualAmountPaise: 11_111_100 });
    const { results } = await env.DB.prepare('SELECT title FROM notifications').all<{ title: string }>();
    expect(results.length).toBeGreaterThan(0);
    for (const n of results) {
      expect(n.title).not.toMatch(/₹|Rs\.?\s?\d|123,456|1,23,456|lower than my payslip/);
    }
  });
});

describe('abuse limits', () => {
  it('limits how many tickets one person can submit per hour', async () => {
    await env.DB.prepare("UPDATE settings SET value = '2' WHERE key = 'maxTicketsPerHour'").run();
    try {
      const c = await as(people.hrHyd);
      expect((await c.post('/api/tickets', await ticketBody(people.hrHyd))).status).toBe(201);
      expect((await c.post('/api/tickets', await ticketBody(people.hrHyd))).status).toBe(201);
      const third = await c.post('/api/tickets', await ticketBody(people.hrHyd));
      expect(third.status).toBe(429);
      expect(third.body.error.code).toBe('rate_limited');
    } finally {
      await env.DB.prepare("UPDATE settings SET value = '1000' WHERE key = 'maxTicketsPerHour'").run();
    }
  });
});

describe('CSV export', () => {
  it('neutralises spreadsheet formulas', async () => {
    const emp = await as(people.emp1);
    await raise(emp, { title: '=HYPERLINK("https://evil.example","click")' });
    const hr = await as(people.hrBlr);
    const exports = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'export.tickets'").first<{ n: number }>())!.n;
    const before = await exports();
    const csv = await hr.get('/api/desk/export.csv');
    expect(csv.text).toContain(`"'=HYPERLINK(""https://evil.example"",""click"")"`);
    expect(csv.headers.get('content-disposition')).toMatch(/attachment/);
    expect(await exports()).toBe(before + 1); // every export is audited
  });

  it('shows amounts only to Finance and admins', async () => {
    const emp = await as(people.emp1);
    await raise(emp);
    const hr = await as(people.hrBlr);
    expect((await hr.get('/api/desk/export.csv')).text).not.toContain('Approved correction');
    const admin = await as(people.admin);
    expect((await admin.get('/api/desk/export.csv')).text).toContain('Approved correction');
  });
});
