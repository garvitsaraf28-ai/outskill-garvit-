// Scheduled maintenance (Cron Trigger, every 15 minutes):
//  1. SLA sweep - escalation rules fire once per ticket, rule and due time.
//  2. Auto-close resolved tickets after the reopen window.
//  3. Campaigns past their deadline move from Open to Under review.
//  4. Housekeeping - expired sessions, OAuth states, rate-limit windows, old read notifications.
// Set-based SQL keeps the number of D1 queries per run small and constant.

import { OPEN_STATUSES } from '../shared/constants';
import { addBusinessMinutes, minutesPerDay, slaState } from '../shared/sla';
import { loadCalendars, loadSettings } from './config';
import { now, type Env } from './lib';
import { audit, notifyManyStmt, slackAlert, type NoteRow } from './notify';

interface Candidate {
  id: string; ticket_code: string; location_id: number; priority: string; status: string; assigned_owner_id: string | null;
  created_at: number; sla_ack_due_at: number; sla_resolution_due_at: number; acknowledged_at: number | null;
  resolution_communicated_at: number | null; resolved_at: number | null; sla_paused_at: number | null;
}
interface Rule { trigger: 'ack_breach' | 'resolution_at_risk' | 'resolution_breach' | 'resolution_breach_1d'; priority: string | null; notify_role: 'owner' | 'hr' | 'admin'; level: number }

const TRIGGER_TEXT: Record<Rule['trigger'], string> = {
  ack_breach: 'acknowledgement overdue',
  resolution_at_risk: 'resolution due soon',
  resolution_breach: 'resolution overdue',
  resolution_breach_1d: 'resolution overdue by more than a business day',
};

export async function runMaintenance(env: Env, at = now()) {
  const db = env.DB;
  const settings = await loadSettings(db);
  const calFor = await loadCalendars(db, settings);
  const horizon = at + 4 * 86_400_000; // at-risk candidates: due within the next few days

  const [cand, rules, hr, admins] = await db.batch([
    db.prepare(`SELECT id, ticket_code, location_id, priority, status, assigned_owner_id, created_at, sla_ack_due_at, sla_resolution_due_at,
          acknowledged_at, resolution_communicated_at, resolved_at, sla_paused_at
        FROM tickets WHERE status IN (${OPEN_STATUSES.map((s) => `'${s}'`).join(',')})
          AND ((acknowledged_at IS NULL AND sla_ack_due_at < ?) OR (resolution_communicated_at IS NULL AND sla_paused_at IS NULL AND sla_resolution_due_at < ?))
        ORDER BY sla_resolution_due_at LIMIT 1000`).bind(at, horizon),
    db.prepare('SELECT trigger, priority, notify_role, level FROM escalation_rules'),
    db.prepare("SELECT r.user_id, r.location_id FROM user_roles r JOIN users u ON u.id = r.user_id WHERE r.role_key = 'hr' AND u.status = 'active'"),
    db.prepare("SELECT DISTINCT r.user_id FROM user_roles r JOIN users u ON u.id = r.user_id WHERE r.role_key = 'admin' AND u.status = 'active'"),
  ]);
  const hrRows = hr.results as { user_id: string; location_id: number | null }[];
  const hrFor = (loc: number) => [...new Set(hrRows.filter((h) => h.location_id === null || h.location_id === loc).map((h) => h.user_id))];
  const adminIds = (admins.results as { user_id: string }[]).map((r) => r.user_id);

  // ---- 1. SLA sweep
  const events: { t: string; k: string; r: string; d: string; l: number }[] = [];
  const meta = new Map<string, { ticket: Candidate; rule: Rule }>();
  for (const t of cand.results as unknown as Candidate[]) {
    const cal = calFor(t.location_id);
    const done = t.resolution_communicated_at ?? t.resolved_at;
    const resState = done === null ? slaState({ startAt: t.created_at, dueAt: t.sla_resolution_due_at, doneAt: null, now: at, paused: t.sla_paused_at !== null, cal }) : 'met';
    for (const rule of rules.results as unknown as Rule[]) {
      if (rule.priority && rule.priority !== t.priority) continue;
      let due: number | null = null;
      if (rule.trigger === 'ack_breach' && t.acknowledged_at === null && at > t.sla_ack_due_at) due = t.sla_ack_due_at;
      if (rule.trigger === 'resolution_at_risk' && resState === 'at_risk') due = t.sla_resolution_due_at;
      if (rule.trigger === 'resolution_breach' && done === null && t.sla_paused_at === null && at > t.sla_resolution_due_at) due = t.sla_resolution_due_at;
      if (rule.trigger === 'resolution_breach_1d' && done === null && t.sla_paused_at === null
        && at > addBusinessMinutes(t.sla_resolution_due_at, minutesPerDay(cal), cal)) due = t.sla_resolution_due_at;
      if (due === null) continue;
      const key = `${rule.trigger}:${rule.notify_role}:${due}`;
      events.push({ t: t.id, k: key, r: TRIGGER_TEXT[rule.trigger], d: JSON.stringify({ trigger: rule.trigger, notify: rule.notify_role, dueAt: due }), l: rule.level });
      meta.set(`${t.id}|${key}`, { ticket: t, rule });
    }
  }
  let fired: { ticket_id: string; event_key: string }[] = [];
  if (events.length) {
    const payload = JSON.stringify(events.slice(0, 2000));
    const [ins] = await db.batch([
      // The unique index on (ticket_id, event_key) makes each escalation fire once.
      db.prepare(`INSERT OR IGNORE INTO sla_events (ticket_id, kind, event_key, reason, data, actor_id, created_at)
          SELECT json_extract(value, '$.t'), 'escalation', json_extract(value, '$.k'), json_extract(value, '$.r'), json_extract(value, '$.d'), NULL, ?
            FROM json_each(?) RETURNING ticket_id, event_key`).bind(at, payload),
    ]);
    fired = ins.results as typeof fired;
  }
  const notes: NoteRow[] = [];
  const levels = new Map<string, number>();
  const p1Breaches: string[] = [];
  for (const f of fired) {
    const m = meta.get(`${f.ticket_id}|${f.event_key}`);
    if (!m) continue;
    const { ticket: t, rule } = m;
    levels.set(t.id, Math.max(levels.get(t.id) ?? 0, rule.level));
    const to = rule.notify_role === 'owner' ? (t.assigned_owner_id ? [t.assigned_owner_id] : hrFor(t.location_id)) : rule.notify_role === 'hr' ? hrFor(t.location_id) : adminIds;
    for (const userId of new Set(to)) {
      notes.push({ userId, kind: 'sla_escalation', ticketId: t.id, title: `SLA: ${t.ticket_code} (${t.priority}) - ${TRIGGER_TEXT[rule.trigger]}`, link: `/desk/tickets/${t.id}` });
    }
    if (t.priority === 'P1' && rule.trigger !== 'resolution_at_risk') p1Breaches.push(t.ticket_code);
  }
  const followUps: D1PreparedStatement[] = [];
  const noteStmt = notifyManyStmt(db, notes.slice(0, 1500));
  if (noteStmt) followUps.push(noteStmt);
  if (levels.size) {
    followUps.push(db.prepare(`UPDATE tickets SET escalation_level = j.lvl
        FROM (SELECT json_extract(value, '$.t') AS tid, json_extract(value, '$.l') AS lvl FROM json_each(?)) AS j
        WHERE tickets.id = j.tid AND tickets.escalation_level < j.lvl`).bind(JSON.stringify([...levels].map(([t, l]) => ({ t, l })))));
  }

  // ---- 2. Auto-close after the reopen window
  let autoClosed: { id: string; ticket_code: string; employee_user_id: string }[] = [];
  if (settings.autoCloseResolved) {
    const cutoff = at - settings.reopenWindowDays * 86_400_000;
    const pick = `SELECT id FROM tickets WHERE status = 'resolved' AND resolved_at < ?
        AND NOT EXISTS (SELECT 1 FROM financial_adjustments a WHERE a.ticket_id = tickets.id AND a.payment_status IN ('pending_approval','approved','scheduled')) ORDER BY id LIMIT 200`;
    const res = await db.batch([
      db.prepare(`INSERT INTO ticket_status_history (ticket_id, from_status, to_status, changed_by, reason, created_at)
          SELECT id, 'resolved', 'closed', NULL, 'Closed automatically after the reopen window', ? FROM tickets WHERE id IN (${pick})`).bind(at, cutoff),
      db.prepare(`UPDATE tickets SET status = 'closed', closed_at = ?, version = version + 1, updated_at = ? WHERE id IN (${pick}) RETURNING id, ticket_code, employee_user_id`).bind(at, at, cutoff),
    ]);
    autoClosed = res[1].results as typeof autoClosed;
    const closeNotes = notifyManyStmt(db, autoClosed.map((t) => ({ userId: t.employee_user_id, kind: 'status_closed', ticketId: t.id, title: `${t.ticket_code} was closed`, link: `/tickets/${t.id}` })));
    if (closeNotes) followUps.push(closeNotes);
  }

  // ---- 3. Campaign deadlines and 4. housekeeping
  const today = new Date(at + 330 * 60_000).toISOString().slice(0, 10);
  const idleMs = Number(env.SESSION_IDLE_MINUTES || 120) * 60_000;
  const campaignIdx = followUps.length;
  followUps.push(db.prepare("UPDATE campaigns SET status = 'under_review', updated_at = ? WHERE status = 'open' AND closes_on < ?").bind(at, today));
  // Housekeeping once an hour (the first run after the hour), using indexed columns only.
  if (new Date(at).getUTCMinutes() < 15) {
    followUps.push(
      db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(at),
      db.prepare('DELETE FROM sessions WHERE last_seen_at < ?').bind(at - idleMs),
      db.prepare('DELETE FROM oauth_states WHERE created_at < ?').bind(at - 3600_000),
      db.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(at - 86_400_000),
      db.prepare('DELETE FROM notifications WHERE created_at < ? AND read_at IS NOT NULL').bind(at - 180 * 86_400_000),
    );
  }
  const out = await db.batch(followUps);
  const campaignsMoved = out[campaignIdx].meta?.changes ?? 0;

  if (p1Breaches.length) await slackAlert(env, settings, `Payroll Panchayat: SLA escalation on ${p1Breaches.length} P1 ticket(s): ${p1Breaches.slice(0, 10).join(', ')}. Open the desk to review.`);
  const summary = { candidates: cand.results.length, escalations: fired.length, notifications: notes.length, autoClosed: autoClosed.length, campaignsMoved };
  if (fired.length || autoClosed.length || campaignsMoved) await audit(db, null, 'system.maintenance', 'system', null, summary);
  return summary;
}

export async function scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
  ctx.waitUntil(runMaintenance(env));
}
