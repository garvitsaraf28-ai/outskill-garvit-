// Workflow tests: ticket IDs under concurrency, idempotency, lifecycle rules,
// financial corrections, SLA escalations, appointments, admin and analytics.

import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { TICKET_CODE_RE, parseTicketCode } from '@shared/ids';
import { addDays, isoDateIST } from '@shared/dates';
import { runMaintenance } from '../../src/worker/cron';
import { as, PREV_MONTH, people, raise, seedPeople, subcategoryId, ticketBody, version } from './helpers';

beforeAll(seedPeople);

const compact = PREV_MONTH.replace('-', '');

describe('ticket IDs', () => {
  it('follow PP-YYYYMM-LOC-NNNN and replay safely with the same idempotency key', async () => {
    const emp = await as(people.emp1);
    const body = await ticketBody(people.emp1);
    const first = await emp.post('/api/tickets', body);
    expect(first.status).toBe(201);
    expect(first.body.code).toMatch(TICKET_CODE_RE);
    expect(first.body.code.startsWith(`PP-${compact}-BLR-`)).toBe(true);
    const again = await emp.post('/api/tickets', body);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ id: first.body.id, code: first.body.code, replayed: true });
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM tickets WHERE idempotency_key = ?').bind(body.idempotencyKey).first<{ n: number }>();
    expect(n!.n).toBe(1);
  });

  it('stay unique and gap-free under 30 simultaneous submissions', async () => {
    const clients = await Promise.all([as(people.emp1), as(people.emp3), as(people.hrBlr)]);
    const bodies = await Promise.all(Array.from({ length: 30 }, (_, i) => ticketBody(clients[i % 3].who!)));
    const results = await Promise.all(bodies.map((b, i) => clients[i % 3].post('/api/tickets', b)));
    expect(results.map((r) => r.status)).toEqual(Array(30).fill(201));
    const codes = results.map((r) => r.body.code as string);
    expect(new Set(codes).size).toBe(30);
    const seqs = codes.map((c) => parseTicketCode(c)!.seq).sort((a, b) => a - b);
    expect(seqs[29] - seqs[0]).toBe(29); // consecutive numbers, none skipped or reused
    const seqRow = await env.DB.prepare('SELECT last_value FROM ticket_sequences WHERE payroll_month = ? AND location_code = ?').bind(PREV_MONTH, 'BLR').first<{ last_value: number }>();
    expect(seqRow!.last_value).toBe(seqs[29]);
  });

  it('create exactly one ticket when the same submission is sent five times at once', async () => {
    const emp = await as(people.emp1);
    const body = await ticketBody(people.emp1);
    const results = await Promise.all(Array.from({ length: 5 }, () => emp.post('/api/tickets', body)));
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(results.filter((r) => r.status === 201).length).toBe(1);
  });

  it('number each location separately', async () => {
    const hyd = await as(people.emp2);
    const t = await raise(hyd);
    expect(t.code.startsWith(`PP-${compact}-HYD-`)).toBe(true);
  });

  it('reject a payroll month in the future and a subcategory from another category', async () => {
    const emp = await as(people.emp1);
    expect((await emp.post('/api/tickets', await ticketBody(people.emp1, { payrollMonth: '2099-01' }))).status).toBe(400);
    const wrongSub = await subcategoryId(2, 'Loss of Pay (LOP)');
    expect((await emp.post('/api/tickets', await ticketBody(people.emp1, { subcategoryId: wrongSub }))).status).toBe(400);
  });

  it('never ask for or accept bank details, PAN, Aadhaar or passwords (unknown fields are dropped)', async () => {
    const emp = await as(people.emp1);
    const t = await emp.post('/api/tickets', { ...(await ticketBody(people.emp1)), pan: 'ABCDE1234F', bankAccount: '000111222333', password: 'x' });
    expect(t.status).toBe(201);
    const row = await env.DB.prepare('SELECT * FROM tickets WHERE id = ?').bind(t.body.id).first<Record<string, unknown>>();
    expect(JSON.stringify(row)).not.toMatch(/ABCDE1234F|000111222333/);
  });
});

describe('priority suggestions', () => {
  it('unpaid salary is P1 and alerts admins; a repeat query is raised one level', async () => {
    const emp = await as(people.emp1);
    const unpaid = await raise(emp, { subcategoryId: await subcategoryId(1, 'Salary not credited'), salaryUnpaid: true });
    const row = await env.DB.prepare('SELECT priority FROM tickets WHERE id = ?').bind(unpaid.id).first<{ priority: string }>();
    expect(row!.priority).toBe('P1');
    const adminNote = await env.DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND kind = 'ticket_critical' AND ticket_id = ?").bind(people.admin.id, unpaid.id).first<{ n: number }>();
    expect(adminNote!.n).toBe(1);

    const lop = await subcategoryId(2, 'Loss of Pay (LOP)');
    const repeat = await raise(emp, { categoryId: 2, subcategoryId: lop, previouslyReported: true });
    const r2 = await env.DB.prepare('SELECT priority, priority_reason FROM tickets WHERE id = ?').bind(repeat.id).first<{ priority: string; priority_reason: string }>();
    expect(r2!.priority).toBe('P2');
  });
});

describe('lifecycle', () => {
  it('enforces valid transitions, optimistic locking and the resolution note', async () => {
    const emp = await as(people.emp1);
    const hr = await as(people.hrBlr);
    const t = await raise(emp);
    expect((await hr.post(`/api/desk/tickets/${t.id}/status`, { version: 0, to: 'resolved' })).status).toBe(422);
    expect((await hr.post(`/api/desk/tickets/${t.id}/status`, { version: 0, to: 'acknowledged' })).status).toBe(200);
    // The same stale version again is refused.
    const stale = await hr.post(`/api/desk/tickets/${t.id}/status`, { version: 0, to: 'under_review' });
    expect(stale.status).toBe(409);
    expect((await hr.post(`/api/desk/tickets/${t.id}/status`, { version: await version(t.id), to: 'under_review' })).status).toBe(200);
    const noNote = await hr.post(`/api/desk/tickets/${t.id}/status`, { version: await version(t.id), to: 'resolution_communicated' });
    expect(noNote.status).toBe(422);
    const internalNote = await hr.post(`/api/desk/tickets/${t.id}/status`, { version: await version(t.id), to: 'resolution_communicated', note: 'internal only', noteVisibility: 'internal' });
    expect(internalNote.status).toBe(422);
    expect((await hr.post(`/api/desk/tickets/${t.id}/status`, {
      version: await version(t.id), to: 'resolution_communicated', note: 'The difference is the LOP for two days. Details are on your payslip.', noteVisibility: 'employee',
    })).status).toBe(200);

    const view = await emp.get(`/api/tickets/${t.id}`);
    expect(view.text).toContain('LOP for two days');
    expect(view.body.actions.canAccept).toBe(true);
    expect((await emp.post(`/api/tickets/${t.id}/accept`, { reason: '' })).status).toBe(200);
    const after = await emp.get(`/api/tickets/${t.id}`);
    expect(after.body.status).toBe('resolved');
    expect(after.body.actions.canGiveFeedback).toBe(true);
    expect((await emp.post(`/api/tickets/${t.id}/feedback`, { rating: 5, resolvedSatisfactorily: true, timely: true, clearCommunication: true, comments: 'Thanks' })).status).toBe(201);
    expect((await emp.post(`/api/tickets/${t.id}/feedback`, { rating: 4 })).status).toBe(409);
    // Reopen within the window
    expect((await emp.post(`/api/tickets/${t.id}/reopen`, { reason: 'Still not clear why two days were LOP' })).status).toBe(200);
    const reopened = await env.DB.prepare('SELECT status, reopened_count, resolved_at, resolution_communicated_at, sla_resolution_due_at FROM tickets WHERE id = ?').bind(t.id)
      .first<{ status: string; reopened_count: number; resolved_at: number | null; resolution_communicated_at: number | null; sla_resolution_due_at: number }>();
    expect(reopened).toMatchObject({ status: 'reopened', reopened_count: 1, resolved_at: null, resolution_communicated_at: null });
    expect(reopened!.sla_resolution_due_at).toBeGreaterThan(Date.now()); // the resolution clock restarts
  });

  it('awaiting-employee tickets return to review when the employee replies', async () => {
    const emp = await as(people.emp1);
    const hr = await as(people.hrBlr);
    const t = await raise(emp);
    await hr.post(`/api/desk/tickets/${t.id}/status`, { version: 0, to: 'awaiting_employee', note: 'Please share your attendance dates.', noteVisibility: 'employee' });
    expect((await emp.post(`/api/tickets/${t.id}/comments`, { body: 'I was on approved leave on 3rd and 4th.' })).status).toBe(201);
    const row = await env.DB.prepare('SELECT status FROM tickets WHERE id = ?').bind(t.id).first<{ status: string }>();
    expect(row!.status).toBe('under_review');
  });

  it('lets employees cancel only before a resolution', async () => {
    const emp = await as(people.emp1);
    const hr = await as(people.hrBlr);
    const a = await raise(emp);
    expect((await emp.post(`/api/tickets/${a.id}/cancel`, { reason: 'Sorted after talking to my manager' })).status).toBe(200);
    const b = await raise(emp);
    await hr.post(`/api/desk/tickets/${b.id}/status`, { version: 0, to: 'acknowledged' });
    await hr.post(`/api/desk/tickets/${b.id}/status`, { version: await version(b.id), to: 'resolution_communicated', note: 'Explained', noteVisibility: 'employee' });
    expect((await emp.post(`/api/tickets/${b.id}/cancel`, { reason: '' })).status).toBe(422);
  });

  it('cannot resolve while a financial correction is open', async () => {
    const emp = await as(people.emp1);
    const hr = await as(people.hrBlr);
    const fin = await as(people.finance);
    const t = await raise(emp);
    await hr.post(`/api/desk/tickets/${t.id}/status`, { version: 0, to: 'acknowledged' });
    await hr.post(`/api/desk/tickets/${t.id}/status`, { version: await version(t.id), to: 'under_review' });
    expect((await hr.post(`/api/desk/tickets/${t.id}/status`, { version: await version(t.id), to: 'financial_adjustment_pending' })).status).toBe(422);
    expect((await hr.put(`/api/desk/tickets/${t.id}/adjustment`, { version: await version(t.id), discrepancyPaise: 200_000, approvedCorrectionPaise: 199_900, adjustmentPayrollMonth: PREV_MONTH, paymentStatus: 'approved', committedDate: isoDateIST(Date.now()) })).status).toBe(200);
    expect((await hr.post(`/api/desk/tickets/${t.id}/status`, { version: await version(t.id), to: 'financial_adjustment_pending' })).status).toBe(200);
    expect((await hr.post(`/api/desk/tickets/${t.id}/status`, { version: await version(t.id), to: 'resolved', note: 'Corrected', noteVisibility: 'employee' })).status).toBe(422);
    // Finance can now see it (finance involvement) and completes the payment.
    expect((await fin.put(`/api/desk/tickets/${t.id}/adjustment`, { version: await version(t.id), approvedCorrectionPaise: 199_900, paymentStatus: 'paid' })).status).toBe(400);
    const hrPaid = await hr.put(`/api/desk/tickets/${t.id}/adjustment`, { version: await version(t.id), approvedCorrectionPaise: 199_900, paymentStatus: 'paid', actualCorrectionDate: isoDateIST(Date.now()) });
    expect(hrPaid.status).toBe(200);
    expect((await hr.post(`/api/desk/tickets/${t.id}/status`, { version: await version(t.id), to: 'resolved', note: 'Rs 2,000 was paid in the off-cycle run.', noteVisibility: 'employee' })).status).toBe(200);
    const n = await env.DB.prepare("SELECT title FROM notifications WHERE user_id = ? AND kind = 'adjustment_completed'").bind(people.emp1.id).first<{ title: string }>();
    expect(n!.title).not.toMatch(/1,999|199900|2,000/);
    // The employee view shows the correction status, not the internal approved amount.
    const view = await emp.get(`/api/tickets/${t.id}`);
    expect(view.body.correction.status).toBe('paid');
    expect(view.text).not.toContain('199900');
  });

  it('pauses and resumes the SLA with reasons and extends the due time', async () => {
    const emp = await as(people.emp1);
    const hr = await as(people.hrBlr);
    const t = await raise(emp);
    const before = await env.DB.prepare('SELECT sla_resolution_due_at FROM tickets WHERE id = ?').bind(t.id).first<{ sla_resolution_due_at: number }>();
    expect((await hr.post(`/api/desk/tickets/${t.id}/sla/pause`, { version: 0, reason: 'Waiting for bank confirmation' })).status).toBe(200);
    expect((await hr.post(`/api/desk/tickets/${t.id}/sla/pause`, { version: await version(t.id), reason: 'again' })).status).toBe(422);
    // Pretend the pause started two business days ago.
    await env.DB.prepare('UPDATE tickets SET sla_paused_at = ? WHERE id = ?').bind(Date.now() - 4 * 86_400_000, t.id).run();
    expect((await hr.post(`/api/desk/tickets/${t.id}/sla/resume`, { version: await version(t.id), reason: 'Bank confirmed' })).status).toBe(200);
    const after = await env.DB.prepare('SELECT sla_resolution_due_at, sla_paused_minutes, sla_paused_at FROM tickets WHERE id = ?').bind(t.id).first<{ sla_resolution_due_at: number; sla_paused_minutes: number; sla_paused_at: number | null }>();
    expect(after!.sla_paused_at).toBeNull();
    expect(after!.sla_paused_minutes).toBeGreaterThan(0);
    expect(after!.sla_resolution_due_at).toBeGreaterThan(before!.sla_resolution_due_at);
    const events = await env.DB.prepare('SELECT kind FROM sla_events WHERE ticket_id = ? ORDER BY id').bind(t.id).all<{ kind: string }>();
    expect(events.results.map((e) => e.kind)).toEqual(['pause', 'resume']);
  });

  it('links duplicates only between tickets of the same employee', async () => {
    const emp = await as(people.emp1);
    const other = await as(people.emp3);
    const hr = await as(people.hrBlr);
    const a = await raise(emp), b = await raise(emp), c = await raise(other);
    expect((await hr.post(`/api/desk/tickets/${b.id}/duplicate`, { version: 0, originalCode: c.code })).status).toBe(422);
    expect((await hr.post(`/api/desk/tickets/${b.id}/duplicate`, { version: 0, originalCode: a.code })).status).toBe(200);
    const view = await emp.get(`/api/tickets/${b.id}`);
    expect(view.body.status).toBe('duplicate');
    expect(view.body.duplicateOf.ticket_code).toBe(a.code);
  });

  it('bulk acknowledges eligible tickets and explains the rest', async () => {
    const emp = await as(people.emp1);
    const hr = await as(people.hrBlr);
    const hydEmp = await as(people.emp2);
    const a = await raise(emp), b = await raise(emp), hyd = await raise(hydEmp);
    await hr.post(`/api/desk/tickets/${b.id}/status`, { version: 0, to: 'acknowledged' });
    await hr.post(`/api/desk/tickets/${b.id}/status`, { version: await version(b.id), to: 'resolution_communicated', note: 'Done', noteVisibility: 'employee' });
    const r = await hr.post('/api/desk/tickets/bulk', { ids: [a.id, b.id, hyd.id], action: 'status', to: 'acknowledged' });
    expect(r.status).toBe(200);
    const byId = Object.fromEntries(r.body.results.map((x: { id: string }) => [x.id, x]));
    expect(byId[a.id].ok).toBe(true);
    expect(byId[b.id].ok).toBe(false);
    expect(byId[hyd.id]).toMatchObject({ ok: false, error: 'Ticket not found.' });
    const row = await env.DB.prepare('SELECT status, acknowledged_at FROM tickets WHERE id = ?').bind(a.id).first<{ status: string; acknowledged_at: number | null }>();
    expect(row!.status).toBe('acknowledged');
    expect(row!.acknowledged_at).not.toBeNull();
    const hist = await env.DB.prepare("SELECT COUNT(*) AS n FROM ticket_status_history WHERE ticket_id = ? AND to_status = 'acknowledged'").bind(a.id).first<{ n: number }>();
    expect(hist!.n).toBe(1);
  });
});

describe('SLA escalations (scheduled job)', () => {
  it('fires each escalation once and notifies HR for the location', async () => {
    const emp = await as(people.emp1);
    const t = await raise(emp);
    const past = Date.now() - 3 * 86_400_000;
    await env.DB.prepare('UPDATE tickets SET created_at = ?, sla_ack_due_at = ?, sla_resolution_due_at = ? WHERE id = ?').bind(past - 86_400_000, past, past + 3600_000, t.id).run();
    const first = await runMaintenance(env);
    expect(first.escalations).toBeGreaterThan(0);
    const events = await env.DB.prepare("SELECT event_key FROM sla_events WHERE ticket_id = ? AND kind = 'escalation'").bind(t.id).all<{ event_key: string }>();
    expect(events.results.some((e) => e.event_key.startsWith('ack_breach'))).toBe(true);
    expect(events.results.some((e) => e.event_key.startsWith('resolution_breach'))).toBe(true);
    const hrNote = await env.DB.prepare("SELECT title FROM notifications WHERE user_id = ? AND kind = 'sla_escalation' AND ticket_id = ?").bind(people.hrBlr.id, t.id).first<{ title: string }>();
    expect(hrNote!.title).toContain(t.code);
    const hydNote = await env.DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND ticket_id = ?").bind(people.hrHyd.id, t.id).first<{ n: number }>();
    expect(hydNote!.n).toBe(0);
    const count = events.results.length;
    await runMaintenance(env);
    const again = await env.DB.prepare("SELECT COUNT(*) AS n FROM sla_events WHERE ticket_id = ? AND kind = 'escalation'").bind(t.id).first<{ n: number }>();
    expect(again!.n).toBe(count);
    const lvl = await env.DB.prepare('SELECT escalation_level FROM tickets WHERE id = ?').bind(t.id).first<{ escalation_level: number }>();
    expect(lvl!.escalation_level).toBeGreaterThanOrEqual(2);
  });

  it('closes resolved tickets after the reopen window, but not with an open correction', async () => {
    const emp = await as(people.emp1);
    const a = await raise(emp), b = await raise(emp);
    const old = Date.now() - 10 * 86_400_000;
    await env.DB.prepare("UPDATE tickets SET status = 'resolved', resolved_at = ? WHERE id IN (?, ?)").bind(old, a.id, b.id).run();
    await env.DB.prepare("INSERT INTO financial_adjustments (ticket_id, payment_status, created_at, updated_at) VALUES (?, 'scheduled', ?, ?)").bind(b.id, old, old).run();
    await runMaintenance(env);
    const rows = await env.DB.prepare('SELECT id, status FROM tickets WHERE id IN (?, ?)').bind(a.id, b.id).all<{ id: string; status: string }>();
    const st = Object.fromEntries(rows.results.map((r) => [r.id, r.status]));
    expect(st[a.id]).toBe('closed');
    expect(st[b.id]).toBe('resolved');
  });
});

describe('appointments', () => {
  let campaignId = 0;
  beforeAll(async () => {
    const admin = await as(people.admin);
    const today = isoDateIST(Date.now());
    const camp = await admin.post('/api/desk/campaigns', { name: 'Test Panchayat', payrollMonth: PREV_MONTH, opensOn: addDays(today, -2), closesOn: addDays(today, 10), status: 'open', locationId: null, announcement: '', hrRepIds: [] });
    expect(camp.status).toBe(201);
    expect(camp.body.code).toBe(`PPC-${compact}`);
    campaignId = camp.body.id;
    const dup = await admin.post('/api/desk/campaigns', { name: 'Again', payrollMonth: PREV_MONTH, opensOn: today, closesOn: today, status: 'draft', locationId: null, announcement: '', hrRepIds: [] });
    expect(dup.status).toBe(409); // one campaign code per payroll month
  });

  /** A new session for each test; bookings from earlier tests are cleared. */
  async function campaignWithSession(maxAppointments: number | null = null) {
    await env.DB.prepare('DELETE FROM appointment_bookings').run();
    const hr = await as(people.hrLead);
    const ses = await hr.post(`/api/desk/campaigns/${campaignId}/sessions`, { mode: 'virtual', date: addDays(isoDateIST(Date.now()), 3), startTime: '10:00', endTime: '11:00', slotMinutes: 15, maxAppointments, meetingLink: '', venue: '' });
    expect(ses.status).toBe(201);
    expect(ses.body.slots).toBe(4);
    const slots = await env.DB.prepare('SELECT id FROM appointment_slots WHERE session_id = ? ORDER BY starts_at').bind(ses.body.id).all<{ id: number }>();
    return { campaignId, sessionId: ses.body.id as number, slots: slots.results.map((s) => s.id) };
  }

  it('allows only one booking per slot even when two people click at once', async () => {
    const { slots } = await campaignWithSession();
    const a = await as(people.emp1), b = await as(people.emp2);
    const [ra, rb] = await Promise.all([a.post('/api/appointments', { slotId: slots[0] }), b.post('/api/appointments', { slotId: slots[0] })]);
    expect([ra.status, rb.status].sort()).toEqual([201, 409]);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM appointment_bookings WHERE slot_id = ? AND status = 'booked'").bind(slots[0]).first<{ n: number }>();
    expect(n!.n).toBe(1);
  });

  it('allows one live booking per employee per campaign, and rebooking after cancelling', async () => {
    const { slots } = await campaignWithSession();
    const a = await as(people.emp1);
    expect((await a.post('/api/appointments', { slotId: slots[1] })).status).toBe(201);
    const second = await a.post('/api/appointments', { slotId: slots[2] });
    expect(second.status).toBe(409);
    const mine = await a.get('/api/appointments');
    const booking = mine.body.mine.find((x: { status: string }) => x.status === 'booked');
    expect((await a.post(`/api/appointments/${booking.id}/reschedule`, { slotId: slots[2] })).status).toBe(200);
    const live = await env.DB.prepare("SELECT slot_id FROM appointment_bookings WHERE employee_user_id = ? AND status = 'booked'").bind(people.emp1.id).all<{ slot_id: number }>();
    expect(live.results.map((r) => r.slot_id)).toEqual([slots[2]]);
  });

  it('respects the session maximum', async () => {
    const { slots } = await campaignWithSession(1);
    const a = await as(people.emp1), b = await as(people.emp3);
    expect((await a.post('/api/appointments', { slotId: slots[0] })).status).toBe(201);
    const r = await b.post('/api/appointments', { slotId: slots[1] });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('session_full');
  });

  it('will not link another employee\'s ticket to a booking', async () => {
    const { slots } = await campaignWithSession();
    const owner = await as(people.emp1);
    const t = await raise(owner);
    const other = await as(people.emp2);
    expect((await other.post('/api/appointments', { slotId: slots[3], ticketId: t.id })).status).toBe(400);
  });
});

describe('administration', () => {
  it('imports a roster with a dry run, row errors and no hard-coded domain', async () => {
    const admin = await as(people.admin);
    const csv = [
      'email,name,employee_id,location,department,designation,employment_status',
      'new.one@example.com,New One,NEW0001,BLR,Technology,Engineer,active',
      'new.two@example.com,New Two,NEW0002,Hyderabad,New Team,Analyst,active',
      'outsider@personal.example,Out Sider,NEW0003,BLR,Sales,Exec,active',
      'new.one@example.com,Dup Row,NEW0004,BLR,Sales,Exec,active',
    ].join('\n');
    const dry = await admin.post('/api/admin/roster/import', { csv, dryRun: true });
    expect(dry.status).toBe(200);
    expect(dry.body.create).toBe(2);
    expect(dry.body.errors.map((e: { line: number }) => e.line)).toEqual([4, 5]);
    expect(dry.body.newDepartments).toEqual(['New Team']);
    expect((await admin.post('/api/admin/roster/import', { csv, dryRun: false })).status).toBe(422);
    const good = csv.split('\n').slice(0, 3).join('\n');
    const applied = await admin.post('/api/admin/roster/import', { csv: good, dryRun: false });
    expect(applied.status).toBe(200);
    const u = await env.DB.prepare('SELECT p.employee_code, d.name AS dept FROM users u JOIN employee_profiles p ON p.user_id = u.id JOIN departments d ON d.id = p.department_id WHERE u.email = ?')
      .bind('new.two@example.com').first<{ employee_code: string; dept: string }>();
    expect(u).toEqual({ employee_code: 'NEW0002', dept: 'New Team' });
    const rerun = await admin.post('/api/admin/roster/import', { csv: good, dryRun: true });
    expect(rerun.body).toMatchObject({ create: 0, update: 0, unchanged: 2 });
  });

  it('keeps attachments off and requires at least one admin', async () => {
    const admin = await as(people.admin);
    expect((await admin.put('/api/admin/settings', { attachmentsEnabled: true })).status).toBe(422);
    expect((await admin.patch(`/api/admin/users/${people.admin.id}`, { roles: [] })).status).toBe(422);
  });

  it('only admins publish knowledge-base articles; employees see published ones only', async () => {
    const hr = await as(people.hrLead);
    const admin = await as(people.admin);
    const emp = await as(people.emp1);
    const draft = { title: 'How LOP is shown', slug: 'how-lop-is-shown', body: 'Draft text pending approval.', categoryId: 2, status: 'draft' };
    expect((await hr.post('/api/admin/kb', { ...draft, status: 'published' })).status).toBe(403);
    const created = await hr.post('/api/admin/kb', draft);
    expect(created.status).toBe(201);
    expect((await emp.get('/api/kb/how-lop-is-shown')).status).toBe(404);
    expect((await admin.patch(`/api/admin/kb/${created.body.id}`, { ...draft, status: 'published' })).status).toBe(200);
    expect((await emp.get('/api/kb/how-lop-is-shown')).status).toBe(200);
  });
});

describe('analytics', () => {
  it('shows headcount rates only when headcount exists, and only company-wide', async () => {
    const emp = await as(people.emp1);
    await raise(emp);
    const admin = await as(people.admin);
    const before = await admin.get(`/api/insights/overview?from=${PREV_MONTH}&to=${PREV_MONTH}`);
    expect(before.status).toBe(200);
    expect(before.body.series[0].ticketsPer100).toBeNull();
    expect(before.body.headcount.missingMonths).toEqual([PREV_MONTH]);
    expect((await admin.put(`/api/admin/payroll-cycles/${PREV_MONTH}`, { employeesProcessed: 400, salaryCreditDate: null })).status).toBe(200);
    const after = await admin.get(`/api/insights/overview?from=${PREV_MONTH}&to=${PREV_MONTH}`);
    const s = after.body.series[0];
    expect(s.employeesProcessed).toBe(400);
    expect(s.ticketsPer100).toBeCloseTo((s.tickets / 400) * 100, 2);
    expect(after.body.definitions.ticketsPer100.definition).toMatch(/employees processed/);

    const hr = await as(people.hrBlr);
    const scoped = await hr.get(`/api/insights/overview?from=${PREV_MONTH}&to=${PREV_MONTH}`);
    expect(scoped.body.headcount.applies).toBe(false);
    expect(scoped.body.series[0].ticketsPer100).toBeNull();
    expect(scoped.body.financial).toBeNull();

    const report = await admin.get(`/api/insights/report?month=${PREV_MONTH}`);
    expect(report.status).toBe(200);
    expect(report.body.highlights.length).toBeGreaterThan(2);
    expect(JSON.stringify(report.body)).not.toContain('lower than my payslip');
  });
});
