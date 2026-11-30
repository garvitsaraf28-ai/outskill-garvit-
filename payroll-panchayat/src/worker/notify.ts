// In-app notifications (always on), optional email (Gmail API with a Workspace
// service account) and optional Slack alerts for HR operations. Notification
// text never carries salary amounts, descriptions or other confidential detail.

import { b64url, json, now, type Env } from './lib';
import type { Settings } from './config';

export async function audit(db: D1Database, actor: { id: string; email: string } | null, action: string, entityType: string, entityId: string | null, details: Record<string, unknown>) {
  await db.prepare('INSERT INTO audit_logs (actor_id, actor_email, action, entity_type, entity_id, details, created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(actor?.id ?? null, actor?.email ?? null, action, entityType, entityId, json(details), now()).run();
}

export interface NoteInput { userIds: string[]; kind: string; ticketId?: string | null; title: string; link: string; emailSubject?: string }

// One INSERT ... SELECT FROM json_each(?) per call, whatever the number of
// recipients: D1 caps bound parameters per query and queries per invocation.
export async function notify(env: Env, settings: Settings, n: NoteInput, waitUntil?: (p: Promise<unknown>) => void) {
  const ids = [...new Set(n.userIds.filter(Boolean))];
  if (!ids.length) return;
  await env.DB.prepare('INSERT INTO notifications (user_id, kind, ticket_id, title, link, created_at) SELECT value, ?, ?, ?, ?, ? FROM json_each(?)')
    .bind(n.kind, n.ticketId ?? null, n.title.slice(0, 200), n.link, now(), JSON.stringify(ids)).run();
  if (settings.emailNotifications && env.EMAIL_PROVIDER === 'gmail' && n.emailSubject) {
    const job = sendEmails(env, ids, n).catch(() => undefined);
    if (waitUntil) waitUntil(job); else await job;
  }
}

export interface NoteRow { userId: string; kind: string; ticketId: string | null; title: string; link: string }

/** Many different in-app notifications in one statement (bulk actions, SLA sweep). No email. */
export function notifyManyStmt(db: D1Database, rows: NoteRow[]): D1PreparedStatement | null {
  if (!rows.length) return null;
  const data = rows.map((r) => ({ u: r.userId, k: r.kind, t: r.ticketId, ti: r.title.slice(0, 200), l: r.link }));
  return db.prepare(`INSERT INTO notifications (user_id, kind, ticket_id, title, link, created_at)
      SELECT json_extract(value, '$.u'), json_extract(value, '$.k'), json_extract(value, '$.t'), json_extract(value, '$.ti'), json_extract(value, '$.l'), ?
        FROM json_each(?)`).bind(now(), JSON.stringify(data));
}

/** HR users whose scope covers a location (plus nobody else). */
export async function hrRecipients(db: D1Database, locationId: number): Promise<string[]> {
  const { results } = await db.prepare(
    `SELECT DISTINCT r.user_id FROM user_roles r JOIN users u ON u.id = r.user_id
      WHERE r.role_key = 'hr' AND u.status = 'active' AND (r.location_id IS NULL OR r.location_id = ?)`,
  ).bind(locationId).all<{ user_id: string }>();
  return results.map((r) => r.user_id);
}
export async function adminRecipients(db: D1Database): Promise<string[]> {
  const { results } = await db.prepare(
    "SELECT DISTINCT r.user_id FROM user_roles r JOIN users u ON u.id = r.user_id WHERE r.role_key = 'admin' AND u.status = 'active'",
  ).all<{ user_id: string }>();
  return results.map((r) => r.user_id);
}

export async function slackAlert(env: Env, settings: Settings, text: string) {
  if (!settings.slackNotifications || !env.SLACK_WEBHOOK_URL) return;
  try {
    await fetch(env.SLACK_WEBHOOK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
  } catch {
    /* alerts are best effort */
  }
}

/** Admin "send test" for Slack: reports success or the reason it failed. */
export async function slackTest(env: Env): Promise<{ ok: boolean; error?: string }> {
  if (!env.SLACK_WEBHOOK_URL) return { ok: false, error: 'SLACK_WEBHOOK_URL is not set as a secret on the Worker.' };
  try {
    const r = await fetch(env.SLACK_WEBHOOK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Test message from The Payroll Panchayat. No personal data is sent to this channel.' }) });
    return r.ok ? { ok: true } : { ok: false, error: `Slack answered ${r.status}.` };
  } catch {
    return { ok: false, error: 'Could not reach Slack.' };
  }
}

/** Admin "send test" for email: sends a short message to the admin who asked. */
export async function sendTestEmail(env: Env, to: string): Promise<{ ok: boolean; error?: string }> {
  if (env.EMAIL_PROVIDER !== 'gmail') return { ok: false, error: 'EMAIL_PROVIDER is not set to gmail on the Worker.' };
  if (!env.GMAIL_SERVICE_ACCOUNT_JSON || !env.GMAIL_SENDER) return { ok: false, error: 'GMAIL_SENDER or the GMAIL_SERVICE_ACCOUNT_JSON secret is missing.' };
  let token: string | null = null;
  try { token = await gmailAccessToken(env); } catch { token = null; }
  if (!token) return { ok: false, error: 'Google refused the service account. Check domain-wide delegation for the gmail.send scope and the sender mailbox.' };
  const raw = [`From: ${env.GMAIL_SENDER}`, `To: ${to}`, `Subject: =?UTF-8?B?${btoa('[The Payroll Panchayat] Test email')}?=`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', '',
    'This is a test from The Payroll Panchayat. Notification emails contain ticket IDs and status only - never amounts or query details.'].join('\r\n');
  try {
    const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ raw: b64url(new TextEncoder().encode(raw)) }),
    });
    return r.ok ? { ok: true } : { ok: false, error: `Gmail answered ${r.status}.` };
  } catch {
    return { ok: false, error: 'Could not reach Gmail.' };
  }
}

// ------------------------------------------------------------------ Gmail (optional)

let gmailToken: { token: string; exp: number } | null = null;

async function gmailAccessToken(env: Env): Promise<string | null> {
  if (!env.GMAIL_SERVICE_ACCOUNT_JSON || !env.GMAIL_SENDER) return null;
  if (gmailToken && gmailToken.exp > now() + 60_000) return gmailToken.token;
  const sa = JSON.parse(env.GMAIL_SERVICE_ACCOUNT_JSON) as { client_email: string; private_key: string };
  const iat = Math.floor(now() / 1000);
  const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({
    iss: sa.client_email, sub: env.GMAIL_SENDER, scope: 'https://www.googleapis.com/auth/gmail.send',
    aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600,
  })}`;
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (ch) => ch.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(sig)}` }),
  });
  if (!r.ok) return null;
  const body = (await r.json()) as { access_token: string; expires_in: number };
  gmailToken = { token: body.access_token, exp: now() + body.expires_in * 1000 };
  return gmailToken.token;
}

async function sendEmails(env: Env, userIds: string[], n: NoteInput) {
  const token = await gmailAccessToken(env);
  if (!token) return;
  const { results } = await env.DB.prepare(`SELECT email FROM users WHERE status = 'active' AND id IN (SELECT value FROM json_each(?)) LIMIT 40`)
    .bind(JSON.stringify(userIds)).all<{ email: string }>();
  for (const { email } of results) {
    const body = [
      'Hello,', '',
      `${n.title}.`, '',
      `Open it securely here (sign-in required): ${env.APP_ORIGIN}${n.link}`, '',
      'For your privacy this email does not include amounts or details of your query.', '',
      'The Payroll Panchayat - People & Culture, Outskill',
    ].join('\r\n');
    const subject = `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(n.emailSubject!)))}?=`;
    const raw = [`From: ${env.GMAIL_SENDER}`, `To: ${email}`, `Subject: ${subject}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', '', body].join('\r\n');
    await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw: b64url(new TextEncoder().encode(raw)) }),
    });
  }
}
