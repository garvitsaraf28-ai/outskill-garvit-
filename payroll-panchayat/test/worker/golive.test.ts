// Go-live gate, access list and records. A fresh installation is in setup mode:
// employees cannot sign in or submit anything until an admin records IT/security
// and privacy approval and completes the checklist.

import { env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, Client, ORIGIN, people, raise, seedPeople, ticketBody } from './helpers';

async function setPortal(status: 'setup' | 'live' | 'paused') {
  const t = Date.now();
  await env.DB.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('goLive', ?, ?)")
    .bind(JSON.stringify({ status, liveSince: status === 'live' ? t : null, changedAt: t, pausedReason: '', itSecurity: null, privacy: null }), t).run();
}
const devLogin = (email: string) => SELF.fetch(`${ORIGIN}/auth/dev-login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify({ email }) });

beforeAll(seedPeople);

describe('setup mode (before go-live)', () => {
  it('keeps employees out until the portal is opened, while staff can work', async () => {
    await setPortal('setup');
    const r = await devLogin(people.emp1.email);
    expect(r.status).toBe(403);
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe('portal_closed');
    const hr = await as(people.hrBlr);
    expect((await hr.get('/api/desk/summary')).status).toBe(200);
    const session = await hr.get('/api/session');
    expect(session.body.portal).toBe('setup');
    await setPortal('live');
  });

  it('blocks an existing employee session as soon as the portal is paused', async () => {
    await setPortal('live');
    const emp = await as(people.emp1);
    expect((await emp.get('/api/tickets')).status).toBe(200);
    await setPortal('paused');
    const blocked = await emp.get('/api/tickets');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('portal_closed');
    expect((await emp.post('/api/tickets', await ticketBody(people.emp1))).status).toBe(403);
    // The app can still explain why.
    const s = await emp.get('/api/session');
    expect(s.status).toBe(200);
    expect(s.body.portal).toBe('paused');
    await setPortal('live');
  });

  it('opens only when approvals and the checklist are complete', async () => {
    await setPortal('setup');
    const admin = await as(people.admin);
    const before = await admin.get('/api/admin/go-live');
    expect(before.status).toBe(200);
    expect(before.body.ready).toBe(false);
    const blocking = before.body.items.filter((i: { blocking: boolean; done: boolean }) => i.blocking && !i.done).map((i: { key: string }) => i.key);
    expect(blocking).toEqual(expect.arrayContaining(['itSecurity', 'privacy', 'sla', 'retention', 'kb', 'privacyContact']));
    expect((await admin.post('/api/admin/go-live/open', { confirm: 'OPEN' })).status).toBe(422);

    expect((await admin.put('/api/admin/go-live/approvals/it-security', { name: 'Test Approver', role: 'IT Security Lead', date: '2026-11-01', reference: 'TEST-1' })).status).toBe(200);
    expect((await admin.put('/api/admin/go-live/approvals/privacy', { name: 'Test Approver', role: 'Privacy Officer', date: '2099-01-01', reference: '' })).status).toBe(400); // future date
    expect((await admin.put('/api/admin/go-live/approvals/privacy', { name: 'Test Approver', role: 'Privacy Officer', date: '2026-11-02', reference: 'TEST-2' })).status).toBe(200);
    expect((await admin.put('/api/admin/settings', { slaReviewed: true, retentionConfirmed: true, kbReviewed: true, privacyContact: 'People & Culture desk (test)' })).status).toBe(200);
    expect((await admin.post('/api/admin/go-live/open', { confirm: 'nope' })).status).toBe(400);
    expect((await admin.post('/api/admin/go-live/open', { confirm: 'OPEN' })).status).toBe(200);
    expect((await devLogin(people.emp1.email)).status).toBe(200);
    // Approvals cannot be removed while the portal is open.
    expect((await admin.del('/api/admin/go-live/approvals/privacy')).status).toBe(422);
    const audit = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action IN ('go_live.open','go_live.approval_it_security','go_live.approval_privacy')").first<{ n: number }>();
    expect(audit!.n).toBe(3);
  });

  it('pausing ends employee sessions immediately and keeps staff working', async () => {
    await setPortal('live');
    const emp = await as(people.emp3);
    const admin = await as(people.admin);
    expect((await admin.post('/api/admin/go-live/pause', { reason: '' })).status).toBe(400);
    expect((await admin.post('/api/admin/go-live/pause', { reason: 'Test pause' })).status).toBe(200);
    expect((await emp.get('/api/tickets')).status).toBe(401); // session ended
    expect((await admin.get('/api/admin/go-live')).body.status).toBe('paused');
    await setPortal('live');
  });

  it('only admins see or change the go-live gate', async () => {
    const hr = await as(people.hrLead);
    expect((await hr.get('/api/admin/go-live')).status).toBe(403);
    expect((await hr.post('/api/admin/go-live/open', { confirm: 'OPEN' })).status).toBe(403);
  });

  it('publishes non-personal privacy information before sign-in', async () => {
    const r = await SELF.fetch(`${ORIGIN}/auth/privacy-info`);
    expect(r.status).toBe(200);
    const body = (await r.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['attachments', 'portal', 'privacyContact', 'retentionMonths']);
  });
});

describe('access list', () => {
  it('adds people by email only on the company domain, and is safe to repeat', async () => {
    const admin = await as(people.admin);
    const r = await admin.post('/api/admin/users/bulk-add', { entries: [
      { email: 'new.person@example.com', name: '' }, { email: 'Second.Person@example.com', name: 'Second Person' },
      { email: 'someone@personal.example', name: '' }, { email: 'not-an-email', name: '' },
    ] });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ added: 2, reactivated: 0, alreadyOnList: 0 });
    expect(r.body.errors.map((e: { email: string }) => e.email).sort()).toEqual(['not-an-email', 'someone@personal.example']);
    const u = await env.DB.prepare('SELECT name FROM users WHERE email = ?').bind('new.person@example.com').first<{ name: string }>();
    expect(u!.name).toBe('New Person');
    const again = await admin.post('/api/admin/users/bulk-add', { entries: [{ email: 'new.person@example.com', name: '' }] });
    expect(again.body).toMatchObject({ added: 0, alreadyOnList: 1 });
    // Removing access ends sessions; adding the email again reactivates the person.
    const id = (await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind('new.person@example.com').first<{ id: string }>())!.id;
    expect((await admin.patch(`/api/admin/users/${id}`, { status: 'revoked' })).status).toBe(200);
    expect((await admin.post('/api/admin/users/bulk-add', { entries: [{ email: 'new.person@example.com', name: '' }] })).body).toMatchObject({ reactivated: 1 });
  });

  it('revokes people missing from a complete roster, never admins', async () => {
    const admin = await as(people.admin);
    await admin.post('/api/admin/users/bulk-add', { entries: [{ email: 'leaver.one@example.com', name: '' }] });
    expect((await admin.post('/api/admin/roster/revoke-missing', { emails: ['x@example.com'] })).status).toBe(400); // needs confirmation
    const keep = (await env.DB.prepare("SELECT email FROM users WHERE status = 'active' AND email <> 'leaver.one@example.com'").all<{ email: string }>()).results.map((r) => r.email)
      .filter((e) => e !== people.admin.email); // the admin is deliberately left out of the list
    const r = await admin.post('/api/admin/roster/revoke-missing', { emails: keep, confirm: 'REVOKE' });
    expect(r.status).toBe(200);
    expect(r.body.revoked).toBe(1);
    const st = await env.DB.prepare('SELECT email, status FROM users WHERE email IN (?, ?)').bind('leaver.one@example.com', people.admin.email).all<{ email: string; status: string }>();
    expect(Object.fromEntries(st.results.map((x) => [x.email, x.status]))).toEqual({ 'leaver.one@example.com': 'revoked', [people.admin.email]: 'active' });
  });

  it('previews "remove access for people not in the list" without changing anything', async () => {
    const admin = await as(people.admin);
    await admin.post('/api/admin/users/bulk-add', { entries: [{ email: 'preview.only@example.com', name: '' }] });
    const active = (await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE status = 'active'").first<{ n: number }>())!.n;
    const r = await admin.post('/api/admin/roster/revoke-missing', { emails: [people.admin.email], dryRun: true });
    expect(r.status).toBe(200);
    expect(r.body.revoked).toBe(0);
    expect(r.body.wouldRevoke).toBe(active - 1); // everyone except the admin
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE status = 'active'").first<{ n: number }>())!.n).toBe(active);
  });

  it('a complete roster removes access only for the person missing from it and leaves everyone else unchanged', async () => {
    const admin = await as(people.admin);
    await admin.post('/api/admin/users/bulk-add', { entries: [{ email: 'roster.leaver@example.com', name: 'Roster Leaver' }] });
    // The roster as it stands (every active person with their current details), minus the leaver.
    const { results } = await env.DB.prepare(`SELECT u.email, u.name, p.employee_code, l.code AS location, d.name AS department, p.designation, p.employment_status, p.exit_date
        FROM users u LEFT JOIN employee_profiles p ON p.user_id = u.id LEFT JOIN locations l ON l.id = p.location_id LEFT JOIN departments d ON d.id = p.department_id
        WHERE u.status = 'active' AND u.email <> 'roster.leaver@example.com' ORDER BY u.email`).all<Record<string, string | null>>();
    const q = (v: string | null) => (v === null ? '' : /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const csv = ['email,name,employee_id,location,department,designation,employment_status,exit_date',
      ...results.map((r) => [r.email, r.name, r.employee_code, r.location, r.department, r.designation, r.employment_status, r.exit_date].map(q).join(','))].join('\n');
    const dry = await admin.post('/api/admin/roster/import', { csv, dryRun: true, revokeMissing: true });
    expect(dry.status).toBe(200);
    expect(dry.body).toMatchObject({ errors: [], create: 0, update: 0, revoke: 1 });
    const applied = await admin.post('/api/admin/roster/import', { csv, dryRun: false, revokeMissing: true });
    expect(applied.status).toBe(200);
    const after = await env.DB.prepare(`SELECT u.email, u.status, p.employee_code FROM users u JOIN employee_profiles p ON p.user_id = u.id WHERE u.email IN (?, ?)`)
      .bind('roster.leaver@example.com', people.emp1.email).all<{ email: string; status: string; employee_code: string | null }>();
    expect(Object.fromEntries(after.results.map((x) => [x.email, [x.status, x.employee_code]]))).toEqual({
      'roster.leaver@example.com': ['revoked', null], [people.emp1.email]: ['active', people.emp1.code],
    });
  });
});

describe('records', () => {
  it('register and message downloads are admin-only, paged, audited and never contain internal notes', async () => {
    const emp = await as(people.emp1);
    const t = await raise(emp, { description: 'REGISTER-DESC-5521 my salary differs from the payslip this month.' });
    const hr = await as(people.hrBlr);
    await hr.post(`/api/desk/tickets/${t.id}/comments`, { body: 'INTERNAL-NOTE-9911 checking with payroll', visibility: 'internal' });
    await hr.post(`/api/desk/tickets/${t.id}/comments`, { body: 'VISIBLE-REPLY-4410 we are checking', visibility: 'employee' });
    expect((await hr.get('/api/admin/records/register.csv')).status).toBe(403);
    const admin = await as(people.admin);
    const reg = await admin.get('/api/admin/records/register.csv?page=1&pageSize=50');
    expect(reg.status).toBe(200);
    expect(reg.text).toContain('REGISTER-DESC-5521');
    expect(reg.text).not.toContain('INTERNAL-NOTE-9911');
    expect(Number(reg.headers.get('x-total-count'))).toBeGreaterThan(0);
    const msgs = await admin.get('/api/admin/records/messages.csv?page=1');
    expect(msgs.text).toContain('VISIBLE-REPLY-4410');
    expect(msgs.text).not.toContain('INTERNAL-NOTE-9911');
    const summary = await admin.get('/api/admin/records/summary');
    expect(summary.body.counts.internalNotes).toBeGreaterThan(0);
    const audits = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action IN ('records.register_download','records.messages_download')").first<{ n: number }>();
    expect(audits!.n).toBe(2);
  });

  it('case records leave out internal notes; employees cannot open them', async () => {
    const emp = await as(people.emp1);
    const t = await raise(emp);
    const hr = await as(people.hrBlr);
    await hr.post(`/api/desk/tickets/${t.id}/comments`, { body: 'INTERNAL-ONLY-7001', visibility: 'internal' });
    const rec = await hr.get(`/api/desk/tickets/${t.id}/record`);
    expect(rec.status).toBe(200);
    expect(rec.text).not.toContain('INTERNAL-ONLY-7001');
    expect(rec.body.internalNotesExcluded).toBe(1);
    expect((await emp.get(`/api/desk/tickets/${t.id}/record`)).status).toBe(403);
  });

  it('the ticket export can be fetched page by page with one header', async () => {
    const admin = await as(people.admin);
    const url = '/api/desk/export.csv?view=all&pageSize=50&page=';
    let total = Number((await admin.get(`${url}1`)).headers.get('x-total-count'));
    const emp = await as(people.emp3);
    for (; total <= 55; total++) await raise(emp); // enough for a second page
    const p1 = await admin.get(`${url}1`);
    expect(Number(p1.headers.get('x-total-count'))).toBe(total);
    expect(p1.text.startsWith('Ticket ID,')).toBe(true); // text() drops the BOM; checked on the raw bytes below
    expect(p1.text.trim().split('\r\n')).toHaveLength(51);
    const raw = await SELF.fetch(`${ORIGIN}${url}1`, { headers: { Cookie: admin.cookie, Origin: ORIGIN } });
    expect([...new Uint8Array(await raw.arrayBuffer()).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const p2 = await admin.get(`${url}2`);
    expect(p2.text.includes('Ticket ID,')).toBe(false);
    expect(p2.text.trim().split('\r\n').length).toBe(Math.min(50, total - 50));
    const codes = new Set([...p1.text.matchAll(/^(PP-\d{6}-[A-Z]+-\d{4})/gm), ...p2.text.matchAll(/^(PP-\d{6}-[A-Z]+-\d{4})/gm)].map((m) => m[1]));
    expect(codes.size).toBe(50 + Math.min(50, total - 50)); // no row repeated across pages
  });

  it('notification tests explain what is missing instead of failing silently', async () => {
    const admin = await as(people.admin);
    const slack = await admin.post('/api/admin/notifications/test', { channel: 'slack' });
    expect(slack.body).toEqual({ ok: false, error: expect.stringMatching(/SLACK_WEBHOOK_URL/) });
    const email = await admin.post('/api/admin/notifications/test', { channel: 'email' });
    expect(email.body.ok).toBe(false);
    expect(email.body.error).toMatch(/EMAIL_PROVIDER/);
  });
});

void Client;
