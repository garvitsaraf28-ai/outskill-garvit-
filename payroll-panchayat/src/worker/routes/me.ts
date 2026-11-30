// Employee-facing API: everything here is limited to the signed-in employee's own records.

import { Hono } from 'hono';
import { addMonths, isoDateIST, monthLabel, payrollCycleLabel, payrollMonthFor, salaryCreditDate } from '../../shared/dates';
import { isUuid } from '../../shared/ids';
import { bookingSchema, commentSchema, employeeActionSchema, feedbackSchema, ticketCreateSchema } from '../../shared/schemas';
import { STATUS_LABELS, type Status } from '../../shared/constants';
import { isWorkingDay } from '../../shared/sla';
import { loadCalendar, loadSettings } from '../config';
import { bad, conflict, intParam, notFound, now, parseBody, unprocessable, type AppEnv, type Ctx } from '../lib';
import { audit, hrRecipients, notify } from '../notify';
import { createTicket, employeeAction, employeeReply, employeeView, loadOwnTicket, submitFeedback } from '../tickets';

// Mounted under /api after requireUser (see index.ts).
export const me = new Hono<AppEnv>();

me.get('/session', async (c) => {
  const u = c.get('user');
  const s = await loadSettings(c.env.DB);
  return c.json({
    user: { id: u.id, name: u.name, email: u.email, kind: u.kind, roles: u.roles, isStaff: u.isStaff, isAdmin: u.isAdmin, isHr: u.isHr, isFinance: u.isFinance },
    csrfToken: u.csrfToken,
    branding: { brandPrimary: s.brandPrimary, logoUrl: s.logoUrl },
    features: { attachments: s.attachmentsEnabled },
    portal: u.portal,
    privacyContact: s.privacyContact,
  });
});

me.get('/meta', async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const s = await loadSettings(db);
  const fnfOnly = u.kind === 'former';
  const [locs, deps, cats, subs, camps, mine] = await db.batch([
    db.prepare('SELECT id, code, name FROM locations WHERE is_active = 1 ORDER BY sort_order, name'),
    db.prepare('SELECT id, name FROM departments WHERE is_active = 1 ORDER BY sort_order, name'),
    db.prepare(`SELECT id, code, name, description FROM ticket_categories WHERE is_active = 1 ${fnfOnly ? 'AND is_fnf = 1' : ''} ORDER BY sort_order, name`),
    db.prepare('SELECT id, category_id AS categoryId, name, asks_unpaid AS asksUnpaid FROM ticket_subcategories WHERE is_active = 1 ORDER BY sort_order, name'),
    db.prepare(`SELECT id, code, name, payroll_month AS payrollMonth, opens_on AS opensOn, closes_on AS closesOn, announcement, location_id AS locationId
                FROM campaigns WHERE status IN ('open','under_review','session_scheduled') ORDER BY payroll_month DESC LIMIT 5`),
    db.prepare(`SELECT id, ticket_code AS code, title, payroll_month AS payrollMonth FROM tickets WHERE employee_user_id = ? ORDER BY created_at DESC LIMIT 50`).bind(u.id),
  ]);
  const current = payrollMonthFor(now(), s.cycle);
  const months = Array.from({ length: 25 }, (_, i) => addMonths(current, -i)).map((m) => ({ value: m, label: monthLabel(m), cycle: payrollCycleLabel(m, s.cycle) }));
  const cal = await loadCalendar(db, s, u.profile?.locationId ?? null);
  return c.json({
    locations: locs.results, departments: deps.results, categories: cats.results,
    subcategories: subs.results, campaigns: camps.results, myTickets: mine.results,
    payrollMonths: months, currentPayrollMonth: current,
    salaryCreditDate: salaryCreditDate(current, (d) => isWorkingDay(d, cal)),
    profile: { name: u.name, email: u.email, ...(u.profile ?? {}) },
    reopenWindowDays: s.reopenWindowDays, attachmentsEnabled: s.attachmentsEnabled,
  });
});

me.get('/me/summary', async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const [counts, upcoming, updates, unread] = await db.batch([
    db.prepare(`SELECT
        SUM(CASE WHEN status NOT IN ('resolved','closed','duplicate','cancelled') THEN 1 ELSE 0 END) AS open,
        SUM(CASE WHEN status = 'awaiting_employee' OR status = 'resolution_communicated' THEN 1 ELSE 0 END) AS awaitingYou,
        SUM(CASE WHEN status IN ('resolved','closed') THEN 1 ELSE 0 END) AS resolved,
        COUNT(*) AS total FROM tickets WHERE employee_user_id = ?`).bind(u.id),
    db.prepare(`SELECT b.id, s.starts_at AS startsAt, s.ends_at AS endsAt, se.mode, se.venue, se.meeting_link AS meetingLink, t.ticket_code AS ticketCode
        FROM appointment_bookings b JOIN appointment_slots s ON s.id = b.slot_id JOIN appointment_sessions se ON se.id = b.session_id
        LEFT JOIN tickets t ON t.id = b.ticket_id AND t.employee_user_id = b.employee_user_id
        WHERE b.employee_user_id = ? AND b.status = 'booked' AND s.ends_at > ? ORDER BY s.starts_at LIMIT 3`).bind(u.id, now()),
    db.prepare(`SELECT h.ticket_id AS ticketId, t.ticket_code AS code, t.title, h.to_status AS status, h.created_at AS at
        FROM ticket_status_history h JOIN tickets t ON t.id = h.ticket_id WHERE t.employee_user_id = ?
        ORDER BY h.created_at DESC, h.id DESC LIMIT 6`).bind(u.id),
    db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL').bind(u.id),
  ]);
  return c.json({
    counts: counts.results[0],
    upcoming: upcoming.results,
    updates: (updates.results as { status: Status }[]).map((r) => ({ ...r, statusLabel: STATUS_LABELS[r.status] })),
    unread: (unread.results[0] as { n: number }).n,
  });
});

// ------------------------------------------------------------------ tickets

me.post('/tickets', async (c) => {
  const input = await parseBody(c, ticketCreateSchema);
  const r = await createTicket(c.env, c.get('user'), input, (p) => c.executionCtx.waitUntil(p));
  return c.json(r, r.replayed ? 200 : 201);
});

me.get('/tickets', async (c) => {
  const u = c.get('user');
  const scope = c.req.query('scope') ?? 'all';
  const where = scope === 'open' ? "AND t.status NOT IN ('resolved','closed','duplicate','cancelled')" : scope === 'closed' ? "AND t.status IN ('resolved','closed','duplicate','cancelled')" : '';
  const fnf = u.kind === 'former' ? 'AND c.is_fnf = 1' : '';
  const { results } = await c.env.DB.prepare(
    `SELECT t.id, t.ticket_code AS code, t.title, t.status, t.payroll_month AS payrollMonth, c.name AS category, s.name AS subcategory,
            t.created_at AS createdAt, t.updated_at AS updatedAt
       FROM tickets t JOIN ticket_categories c ON c.id = t.category_id JOIN ticket_subcategories s ON s.id = t.subcategory_id
      WHERE t.employee_user_id = ? ${where} ${fnf} ORDER BY t.updated_at DESC LIMIT ? OFFSET ?`,
  ).bind(u.id, 50, (intParam(c.req.query('page'), 1, 1, 1000) - 1) * 50).all<{ status: Status }>();
  return c.json({ tickets: results.map((r) => ({ ...r, statusLabel: STATUS_LABELS[r.status] })) });
});

const ticketId = (id: string) => {
  if (!isUuid(id)) throw notFound('Ticket not found.');
  return id;
};

me.get('/tickets/:id', async (c) => {
  const u = c.get('user');
  const t = await loadOwnTicket(c.env.DB, u, ticketId(c.req.param('id')));
  return c.json(await employeeView(c.env, u, t));
});

me.post('/tickets/:id/comments', async (c) => {
  const u = c.get('user');
  const t = await loadOwnTicket(c.env.DB, u, ticketId(c.req.param('id')));
  const { body } = await parseBody(c, commentSchema);
  await employeeReply(c.env, u, t, body, (p) => c.executionCtx.waitUntil(p));
  return c.json({ ok: true }, 201);
});

for (const action of ['accept', 'dispute', 'reopen', 'cancel'] as const) {
  me.post(`/tickets/:id/${action}`, async (c) => {
    const u = c.get('user');
    const t = await loadOwnTicket(c.env.DB, u, ticketId(c.req.param('id')));
    const { reason } = await parseBody(c, employeeActionSchema);
    await employeeAction(c.env, u, t, action, reason, (p) => c.executionCtx.waitUntil(p));
    return c.json({ ok: true });
  });
}

me.post('/tickets/:id/feedback', async (c) => {
  const u = c.get('user');
  const t = await loadOwnTicket(c.env.DB, u, ticketId(c.req.param('id')));
  await submitFeedback(c.env, u, t, await parseBody(c, feedbackSchema));
  return c.json({ ok: true }, 201);
});

// ------------------------------------------------------------------ notifications

me.get('/notifications', async (c) => {
  const u = c.get('user');
  const { results } = await c.env.DB.prepare('SELECT id, kind, ticket_id AS ticketId, title, link, read_at AS readAt, created_at AS createdAt FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 50')
    .bind(u.id).all();
  return c.json({ notifications: results });
});
me.post('/notifications/read', async (c) => {
  const u = c.get('user');
  const body = (await c.req.json().catch(() => ({}))) as { ids?: number[] };
  const ids = Array.isArray(body.ids) ? body.ids.filter((n) => Number.isInteger(n)).slice(0, 100) : null;
  if (ids && ids.length) {
    await c.env.DB.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND id IN (SELECT value FROM json_each(?))').bind(now(), u.id, JSON.stringify(ids)).run();
  } else {
    await c.env.DB.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').bind(now(), u.id).run();
  }
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ knowledge base

me.get('/kb', async (c) => {
  const u = c.get('user');
  const drafts = u.kind === 'employee' && (u.isHr || u.isAdmin);
  const cat = Number(c.req.query('categoryId'));
  const { results } = await c.env.DB.prepare(
    `SELECT id, slug, title, category_id AS categoryId, status, updated_at AS updatedAt FROM kb_articles
      WHERE ${drafts ? '1=1' : "status = 'published'"} ${Number.isInteger(cat) && cat > 0 ? 'AND category_id = ?' : ''} ORDER BY sort_order, title`,
  ).bind(...(Number.isInteger(cat) && cat > 0 ? [cat] : [])).all();
  return c.json({ articles: results });
});
me.get('/kb/:slug', async (c) => {
  const u = c.get('user');
  const drafts = u.kind === 'employee' && (u.isHr || u.isAdmin);
  const a = await c.env.DB.prepare(`SELECT id, slug, title, body, category_id AS categoryId, status, updated_at AS updatedAt, approved_at AS approvedAt FROM kb_articles WHERE slug = ? ${drafts ? '' : "AND status = 'published'"}`)
    .bind(c.req.param('slug')).first();
  if (!a) throw notFound('Article not found.');
  return c.json(a);
});

// ------------------------------------------------------------------ appointments

me.get('/appointments', async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const t = now();
  const loc = u.profile?.locationId ?? null;
  const [mine, sessions] = await db.batch([
    db.prepare(`SELECT b.id, b.status, b.session_id AS sessionId, b.campaign_id AS campaignId, s.id AS slotId, s.starts_at AS startsAt, s.ends_at AS endsAt,
          se.mode, se.venue, se.meeting_link AS meetingLink, c.code AS campaignCode, t.id AS ticketId, t.ticket_code AS ticketCode
        FROM appointment_bookings b JOIN appointment_slots s ON s.id = b.slot_id JOIN appointment_sessions se ON se.id = b.session_id
        JOIN campaigns c ON c.id = b.campaign_id LEFT JOIN tickets t ON t.id = b.ticket_id AND t.employee_user_id = b.employee_user_id
       WHERE b.employee_user_id = ? ORDER BY s.starts_at DESC LIMIT 20`).bind(u.id),
    db.prepare(`SELECT se.id, se.campaign_id AS campaignId, c.code AS campaignCode, c.name AS campaignName, se.mode, se.date, se.start_time AS startTime,
          se.end_time AS endTime, se.slot_minutes AS slotMinutes, se.max_appointments AS maxAppointments, se.venue, l.name AS location
        FROM appointment_sessions se JOIN campaigns c ON c.id = se.campaign_id LEFT JOIN locations l ON l.id = se.location_id
       WHERE se.status = 'active' AND c.status IN ('open','under_review','session_scheduled') AND se.date >= ?
         AND (se.location_id IS NULL OR se.location_id = ? OR se.mode = 'virtual') ORDER BY se.date, se.start_time LIMIT 30`).bind(isoDateIST(t), loc ?? 0),
  ]);
  const sessionRows = sessions.results as { id: number; maxAppointments: number | null }[];
  const sessionIds = sessionRows.map((s) => s.id);
  let slots: { id: number; session_id: number; starts_at: number; ends_at: number }[] = [];
  const full = new Set<number>();
  if (sessionIds.length) {
    const ids = JSON.stringify(sessionIds);
    const [free, counts] = await db.batch([
      db.prepare(`SELECT s.id, s.session_id, s.starts_at, s.ends_at FROM appointment_slots s
          WHERE s.session_id IN (SELECT value FROM json_each(?)) AND s.is_blocked = 0 AND s.starts_at > ?
            AND NOT EXISTS (SELECT 1 FROM appointment_bookings b WHERE b.slot_id = s.id AND b.status = 'booked')
          ORDER BY s.starts_at`).bind(ids, t),
      db.prepare(`SELECT session_id, COUNT(*) AS n FROM appointment_bookings WHERE status = 'booked' AND session_id IN (SELECT value FROM json_each(?)) GROUP BY session_id`).bind(ids),
    ]);
    slots = free.results as typeof slots;
    for (const r of counts.results as { session_id: number; n: number }[]) {
      const max = sessionRows.find((x) => x.id === r.session_id)?.maxAppointments;
      if (max !== null && max !== undefined && r.n >= max) full.add(r.session_id);
    }
  }
  return c.json({
    mine: mine.results,
    sessions: sessionRows.map((s) => ({ ...s, slots: full.has(s.id) ? [] : slots.filter((x) => x.session_id === s.id).map((x) => ({ id: x.id, startsAt: x.starts_at, endsAt: x.ends_at })) })),
  });
});

async function bookSlot(c: Ctx, slotId: number, ticketId: string | null | undefined, replaceBookingId?: number) {
  const u = c.get('user');
  const db = c.env.DB;
  const slot = await db.prepare(`SELECT s.id, s.session_id, s.starts_at, s.is_blocked, se.campaign_id, se.max_appointments, se.status AS session_status, se.location_id, se.mode, c.status AS campaign_status
      FROM appointment_slots s JOIN appointment_sessions se ON se.id = s.session_id JOIN campaigns c ON c.id = se.campaign_id WHERE s.id = ?`)
    .bind(slotId).first<{ id: number; session_id: number; starts_at: number; is_blocked: number; campaign_id: number; max_appointments: number | null; session_status: string; location_id: number | null; mode: string; campaign_status: string }>();
  if (!slot || slot.is_blocked || slot.session_status !== 'active' || !['open', 'under_review', 'session_scheduled'].includes(slot.campaign_status) || slot.starts_at <= now()) throw unprocessable('This slot is not available.');
  if (slot.mode === 'in_person' && slot.location_id && u.profile?.locationId && slot.location_id !== u.profile.locationId) throw unprocessable('This in-person session is for another office.');
  if (ticketId) {
    const own = await db.prepare('SELECT 1 FROM tickets WHERE id = ? AND employee_user_id = ?').bind(ticketId, u.id).first();
    if (!own) throw bad('Link one of your own tickets.');
  }
  const t = now();
  const stmts: D1PreparedStatement[] = [];
  if (replaceBookingId) stmts.push(db.prepare("UPDATE appointment_bookings SET status = 'cancelled', updated_at = ? WHERE id = ? AND employee_user_id = ? AND status = 'booked'").bind(t, replaceBookingId, u.id));
  stmts.push(db.prepare(`INSERT INTO appointment_bookings (slot_id, session_id, campaign_id, employee_user_id, ticket_id, status, created_at, updated_at)
      SELECT ?, ?, ?, ?, ?, 'booked', ?, ? WHERE ? IS NULL OR (SELECT COUNT(*) FROM appointment_bookings WHERE session_id = ? AND status = 'booked') < ?`)
    .bind(slot.id, slot.session_id, slot.campaign_id, u.id, ticketId ?? null, t, t, slot.max_appointments, slot.session_id, slot.max_appointments));
  let res;
  try {
    res = await db.batch(stmts);
  } catch (e) {
    if (String(e).includes('UNIQUE')) {
      throw conflict(String(e).includes('employee_user_id') ? 'You already have a booking for this Payroll Panchayat. Reschedule it instead.' : 'Someone just booked this slot. Please pick another.', 'slot_taken');
    }
    throw e;
  }
  if ((res[res.length - 1].meta?.changes ?? 0) !== 1) throw conflict('This session is fully booked.', 'session_full');
  const s = await loadSettings(db);
  const hr = await hrRecipients(db, slot.location_id ?? u.profile?.locationId ?? 0);
  await notify(c.env, s, { userIds: [u.id], kind: 'appointment_booked', title: 'Your Payroll Panchayat slot is booked', link: '/appointments', emailSubject: '[The Payroll Panchayat] Appointment Confirmed' }, (p) => c.executionCtx.waitUntil(p));
  await notify(c.env, s, { userIds: hr.filter((x) => x !== u.id), kind: 'appointment_new', title: 'A Payroll Panchayat slot was booked', link: '/desk/appointments' }, (p) => c.executionCtx.waitUntil(p));
  await audit(db, u, replaceBookingId ? 'appointment.reschedule' : 'appointment.book', 'appointment', String(slot.id), {});
}

me.post('/appointments', async (c) => {
  const { slotId, ticketId: tid } = await parseBody(c, bookingSchema);
  await bookSlot(c, slotId, tid);
  return c.json({ ok: true }, 201);
});

async function ownBooking(c: Ctx) {
  const u = c.get('user');
  const id = Number(c.req.param('id'));
  const b = await c.env.DB.prepare(`SELECT b.id, b.status, b.ticket_id, s.starts_at FROM appointment_bookings b JOIN appointment_slots s ON s.id = b.slot_id
      WHERE b.id = ? AND b.employee_user_id = ?`).bind(Number.isInteger(id) ? id : -1, u.id).first<{ id: number; status: string; ticket_id: string | null; starts_at: number }>();
  if (!b || b.status !== 'booked') throw notFound('Booking not found.');
  const settings = await loadSettings(c.env.DB);
  if (b.starts_at - now() < settings.bookingChangeCutoffHours * 3600_000) throw unprocessable(`Bookings can be changed up to ${settings.bookingChangeCutoffHours} hours before the slot.`);
  return b;
}

me.post('/appointments/:id/cancel', async (c) => {
  const b = await ownBooking(c);
  await c.env.DB.prepare("UPDATE appointment_bookings SET status = 'cancelled', updated_at = ? WHERE id = ?").bind(now(), b.id).run();
  await audit(c.env.DB, c.get('user'), 'appointment.cancel', 'appointment', String(b.id), {});
  return c.json({ ok: true });
});

me.post('/appointments/:id/reschedule', async (c) => {
  const b = await ownBooking(c);
  const { slotId } = await parseBody(c, bookingSchema);
  await bookSlot(c, slotId, b.ticket_id, b.id);
  return c.json({ ok: true });
});
