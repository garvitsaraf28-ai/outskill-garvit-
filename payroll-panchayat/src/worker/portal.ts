// The go-live gate. A new installation starts in SETUP mode: only People &
// Culture, Finance and admins can sign in, and nothing from employees can be
// submitted. An admin opens the portal only after IT/security and privacy
// approvals are recorded and the go-live checklist is complete. Admins can
// pause it again at any time (for example during an incident).

import { parseJson, type Env } from './lib';
import { allowedDomains, type Settings } from './config';

export type PortalStatus = 'setup' | 'live' | 'paused';
export interface Approval { name: string; role: string; date: string; reference: string; recordedBy: string; recordedAt: number }
export interface GoLive { status: PortalStatus; liveSince: number | null; changedAt: number | null; pausedReason: string; itSecurity: Approval | null; privacy: Approval | null }

export const DEFAULT_GO_LIVE: GoLive = { status: 'setup', liveSince: null, changedAt: null, pausedReason: '', itSecurity: null, privacy: null };

export async function loadGoLive(db: D1Database): Promise<GoLive> {
  const r = await db.prepare("SELECT value FROM settings WHERE key = 'goLive'").first<{ value: string }>();
  return { ...DEFAULT_GO_LIVE, ...parseJson<Partial<GoLive>>(r?.value, {}) };
}

export function saveGoLiveStmt(db: D1Database, g: GoLive, by: string | null, at: number) {
  return db.prepare('INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
    .bind('goLive', JSON.stringify(g), at, by);
}

export const devLoginOn = (env: Env) => env.DEV_LOGIN === 'true' && env.ENVIRONMENT !== 'production';

/**
 * Whether a company account that is not yet on the access list is added as an
 * employee on sign-in. Only when an admin switched self-enrolment on, the portal
 * is already open to employees, and the account is on an allowed domain. The
 * caller has already verified the domain and the Workspace `hd` claim; a resolved
 * user id (an existing person or a bootstrap admin) means there is nothing to add.
 * Staff roles are never granted this way.
 */
export function shouldSelfEnrol(opts: { resolvedUserId: string | null; selfEnrollment: boolean; domainAllowed: boolean; gate: PortalStatus }): boolean {
  return !opts.resolvedUserId && opts.selfEnrollment && opts.domainAllowed && opts.gate === 'live';
}

export interface ChecklistItem { key: string; label: string; done: boolean; blocking: boolean; detail?: string; where?: string }

export async function goLiveChecklist(env: Env, settings: Settings, g: GoLive): Promise<ChecklistItem[]> {
  const db = env.DB;
  const counts = await db.prepare(`SELECT
      (SELECT COUNT(*) FROM users WHERE status = 'active') AS people,
      (SELECT COUNT(DISTINCT r.user_id) FROM user_roles r JOIN users u ON u.id = r.user_id WHERE r.role_key = 'hr' AND u.status = 'active') AS hr,
      (SELECT COUNT(DISTINCT r.user_id) FROM user_roles r JOIN users u ON u.id = r.user_id WHERE r.role_key = 'admin' AND u.status = 'active') AS admins,
      (SELECT COUNT(*) FROM kb_articles WHERE status = 'published') AS published`).first<{ people: number; hr: number; admins: number; published: number }>();
  const c = counts ?? { people: 0, hr: 0, admins: 0, published: 0 };
  const prod = env.ENVIRONMENT === 'production';
  const domains = allowedDomains(env, settings);
  return [
    { key: 'domains', label: 'Company email domain set', done: domains.length > 0, blocking: true, detail: domains.join(', ') || 'Not set', where: 'Settings' },
    { key: 'access', label: 'Access list contains the people who may sign in', done: c.people >= 2, blocking: true, detail: `${c.people} people`, where: 'Access list' },
    ...(settings.selfEnrollment ? [{ key: 'selfEnroll', label: 'Self-enrolment is ON: any company account is added on first sign-in', done: true, blocking: false, detail: 'Employees are not pre-listed; the company domain controls access. Needs privacy approval.', where: 'Settings' } as ChecklistItem] : []),
    { key: 'roles', label: 'At least one People & Culture (HR) person and one admin', done: c.hr >= 1 && c.admins >= 1, blocking: true, detail: `${c.hr} HR, ${c.admins} admin`, where: 'Access list' },
    { key: 'admins', label: 'At least two admins, so access can never be lost', done: c.admins >= 2, blocking: false, detail: `${c.admins} admin`, where: 'Access list' },
    { key: 'sla', label: 'Service levels, escalations and holidays reviewed', done: !!settings.slaReviewed, blocking: true, where: 'SLAs, holidays & routing' },
    { key: 'retention', label: 'Retention period agreed with People & Culture and legal', done: !!settings.retentionConfirmed, blocking: true, detail: `${settings.retentionMonths} months`, where: 'Settings' },
    { key: 'kb', label: 'Help articles reviewed - only approved ones published', done: !!settings.kbReviewed, blocking: true, detail: `${c.published} published`, where: 'Knowledge base' },
    { key: 'privacyContact', label: 'Privacy contact shown to employees', done: !!settings.privacyContact.trim(), blocking: true, where: 'Settings' },
    { key: 'itSecurity', label: 'IT/security approval recorded', done: !!g.itSecurity, blocking: true, detail: g.itSecurity ? `${g.itSecurity.name}, ${g.itSecurity.date}` : undefined },
    { key: 'privacy', label: 'Privacy approval recorded', done: !!g.privacy, blocking: true, detail: g.privacy ? `${g.privacy.name}, ${g.privacy.date}` : undefined },
    { key: 'google', label: 'Google sign-in configured', done: !!env.GOOGLE_CLIENT_ID && !!env.GOOGLE_CLIENT_SECRET, blocking: prod, where: 'Deployment (IT)' },
    { key: 'devLogin', label: 'Developer sign-in switched off', done: !devLoginOn(env), blocking: prod, where: 'Deployment (IT)' },
    { key: 'production', label: 'Running in production mode', done: prod, blocking: false, where: 'Deployment (IT)' },
    { key: 'bootstrap', label: 'First-admin setting cleared after setup', done: !(env.BOOTSTRAP_ADMIN_EMAILS || '').trim(), blocking: false, where: 'Deployment (IT)' },
  ];
}
