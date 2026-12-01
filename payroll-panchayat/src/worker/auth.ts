// Authentication: Google Workspace OpenID Connect (authorization code + PKCE),
// server-side sessions in D1, CSRF protection, and a development-only login.

import { Hono, type MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Role } from '../shared/constants';
import { devLoginSchema } from '../shared/schemas';
import { allowedDomains, loadSettings } from './config';
import {
  b64url, b64urlDecode, enforceRate, forbidden, HttpError, isProd, now, parseBody, randomToken, safeEqual,
  sha256Hex, uuid, type AppEnv, type AuthUser, type Env, type Profile,
} from './lib';
import { audit } from './notify';
import { loadGoLive, shouldSelfEnrol } from './portal';

const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_JWKS = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

export const cookieName = (env: Env) => (env.APP_ORIGIN.startsWith('https://') ? '__Host-pp_session' : 'pp_session');

function safeNext(next: string | undefined | null): string {
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next.slice(0, 300) : '/';
}

async function ipKey(req: Request): Promise<string> {
  return (await sha256Hex(req.headers.get('CF-Connecting-IP') ?? 'local')).slice(0, 24);
}

// ------------------------------------------------------------------ sessions

export async function createSession(env: Env, userId: string, kind: 'employee' | 'former'): Promise<{ token: string; csrf: string; maxAge: number }> {
  const token = randomToken(32);
  const csrf = randomToken(24);
  const ttlHours = kind === 'former' ? 2 : Number(env.SESSION_TTL_HOURS || 12);
  const t = now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO sessions (id_hash, user_id, kind, csrf_token, created_at, expires_at, last_seen_at) VALUES (?,?,?,?,?,?,?)')
      .bind(await sha256Hex(token), userId, kind, csrf, t, t + ttlHours * 3600_000, t),
    env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(t, userId),
  ]);
  return { token, csrf, maxAge: ttlHours * 3600 };
}

export function setSessionCookie(c: Parameters<MiddlewareHandler<AppEnv>>[0], token: string, maxAge: number) {
  const secure = c.env.APP_ORIGIN.startsWith('https://');
  setCookie(c, cookieName(c.env), token, { httpOnly: true, secure, sameSite: 'Lax', path: '/', maxAge });
}

interface SessionRow {
  user_id: string; kind: 'employee' | 'former'; csrf_token: string; expires_at: number; last_seen_at: number;
  email: string; name: string; status: string;
}

export async function loadUser(env: Env, token: string): Promise<AuthUser | null> {
  const hash = await sha256Hex(token);
  const t = now();
  const idleMs = Number(env.SESSION_IDLE_MINUTES || 120) * 60_000;
  const s = await env.DB.prepare(
    `SELECT s.user_id, s.kind, s.csrf_token, s.expires_at, s.last_seen_at, u.email, u.name, u.status
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?`,
  ).bind(hash).first<SessionRow>();
  if (!s || s.expires_at <= t || s.last_seen_at + idleMs <= t || s.status !== 'active') {
    if (s) await env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(hash).run();
    return null;
  }
  if (t - s.last_seen_at > 5 * 60_000) {
    await env.DB.prepare('UPDATE sessions SET last_seen_at = ? WHERE id_hash = ?').bind(t, hash).run();
  }
  const [roleRows, prof, goLive] = await Promise.all([
    env.DB.prepare('SELECT role_key, location_id FROM user_roles WHERE user_id = ?').bind(s.user_id).all<{ role_key: Role; location_id: number | null }>(),
    env.DB.prepare('SELECT employee_code, location_id, department_id, designation, employment_status FROM employee_profiles WHERE user_id = ?')
      .bind(s.user_id).first<{ employee_code: string | null; location_id: number | null; department_id: number | null; designation: string; employment_status: 'active' | 'exited' }>(),
    loadGoLive(env.DB),
  ]);
  const profile: Profile | null = prof
    ? { employeeCode: prof.employee_code, locationId: prof.location_id, departmentId: prof.department_id, designation: prof.designation, employmentStatus: prof.employment_status }
    : null;
  // A former employee session never carries staff roles.
  const rows = s.kind === 'former' ? [] : roleRows.results;
  const roles = new Set<Role>(['employee']);
  let hrAll = false;
  const hrLocs: number[] = [];
  for (const r of rows) {
    roles.add(r.role_key);
    if (r.role_key === 'hr') {
      if (r.location_id === null) hrAll = true;
      else hrLocs.push(r.location_id);
    }
  }
  if (s.kind === 'employee' && profile?.employmentStatus === 'exited' && !roles.has('admin')) return null;
  const isAdmin = roles.has('admin');
  const isHr = roles.has('hr');
  const isFinance = roles.has('finance');
  return {
    portal: goLive.status,
    id: s.user_id, email: s.email, name: s.name, kind: s.kind, roles: [...roles],
    hrLocations: hrAll ? 'all' : hrLocs, isHr, isFinance, isAdmin, isStaff: isAdmin || isHr || isFinance,
    profile, csrfToken: s.csrf_token, sessionHash: hash,
  };
}

/** Requires a signed-in user and, for state-changing requests, a valid CSRF token and same-origin. */
export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getCookie(c, cookieName(c.env));
  const user = token ? await loadUser(c.env, token) : null;
  if (!user) throw new HttpError(401, 'unauthenticated', 'Please sign in again.');
  // Go-live gate: until the portal is open, only staff can use the API. /api/session
  // still answers so the app can explain that the portal is not open.
  if (!user.isStaff && user.portal !== 'live' && !(c.req.method === 'GET' && new URL(c.req.url).pathname === '/api/session')) {
    throw new HttpError(403, 'portal_closed', user.portal === 'paused' ? 'The Payroll Panchayat is temporarily paused by People & Culture.' : 'The Payroll Panchayat is not open yet.');
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    checkOrigin(c.env, c.req.raw);
    const header = c.req.header('X-CSRF-Token') ?? '';
    if (!safeEqual(header, user.csrfToken)) throw new HttpError(403, 'csrf', 'Your session check failed. Refresh the page and try again.');
  }
  c.set('user', user);
  await next();
};

function checkOrigin(env: Env, req: Request) {
  const origin = req.headers.get('Origin');
  if (origin && origin !== env.APP_ORIGIN) throw forbidden('Cross-site request blocked.');
}

export function requireRole(...roles: Role[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const u = c.get('user');
    if (u.kind !== 'employee' || !roles.some((r) => u.roles.includes(r))) throw forbidden();
    await next();
  };
}
export const requireStaff = requireRole('hr', 'finance', 'admin');
export const requireAdmin = requireRole('admin');

// ------------------------------------------------------------------ Google OIDC

let jwksCache: { at: number; keys: JsonWebKey[] } | null = null;
async function googleKeys(force = false): Promise<JsonWebKey[]> {
  if (!force && jwksCache && now() - jwksCache.at < 3600_000) return jwksCache.keys;
  const r = await fetch(GOOGLE_JWKS);
  if (!r.ok) throw new Error('Could not fetch Google signing keys');
  const body = (await r.json()) as { keys: JsonWebKey[] };
  jwksCache = { at: now(), keys: body.keys };
  return body.keys;
}

interface IdClaims { iss: string; aud: string; exp: number; iat: number; nonce?: string; email?: string; email_verified?: boolean; hd?: string; name?: string; sub: string }

export async function verifyGoogleIdToken(idToken: string, clientId: string, nonce: string): Promise<IdClaims> {
  const [h, p, sig] = idToken.split('.');
  if (!h || !p || !sig) throw new Error('Malformed ID token');
  const header = JSON.parse(new TextDecoder().decode(b64urlDecode(h))) as { alg: string; kid: string };
  if (header.alg !== 'RS256') throw new Error('Unexpected token algorithm');
  let jwk = (await googleKeys()).find((k) => (k as { kid?: string }).kid === header.kid);
  if (!jwk) jwk = (await googleKeys(true)).find((k) => (k as { kid?: string }).kid === header.kid);
  if (!jwk) throw new Error('Unknown signing key');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlDecode(sig), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) throw new Error('Bad token signature');
  const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(p))) as IdClaims;
  const t = Math.floor(now() / 1000);
  if (!GOOGLE_ISSUERS.includes(claims.iss)) throw new Error('Wrong issuer');
  if (claims.aud !== clientId) throw new Error('Wrong audience');
  if (claims.exp < t - 60 || claims.iat > t + 300) throw new Error('Token expired');
  if (!claims.nonce || !safeEqual(claims.nonce, nonce)) throw new Error('Nonce mismatch');
  if (!claims.email || claims.email_verified !== true) throw new Error('Email not verified');
  return claims;
}

// ------------------------------------------------------------------ routes

export const authRoutes = new Hono<AppEnv>();

authRoutes.get('/login', async (c) => {
  const env = c.env;
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return c.redirect('/login?error=sso_not_configured');
  await enforceRate(env.DB, `login:${await ipKey(c.req.raw)}`, 30, 600_000);
  const mode = c.req.query('mode') === 'former' ? 'former' : 'employee';
  const state = randomToken(24), nonce = randomToken(24), verifier = randomToken(48);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  await env.DB.prepare('INSERT INTO oauth_states (state, nonce, code_verifier, next_path, mode, created_at) VALUES (?,?,?,?,?,?)')
    .bind(state, nonce, verifier, safeNext(c.req.query('next')), mode, now()).run();
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: `${env.APP_ORIGIN}/auth/callback`, response_type: 'code',
    scope: 'openid email profile', state, nonce, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account',
  });
  const domains = allowedDomains(env, await loadSettings(env.DB));
  if (mode === 'employee' && domains.length === 1) params.set('hd', domains[0]);
  return c.redirect(`${GOOGLE_AUTH}?${params}`);
});

authRoutes.get('/callback', async (c) => {
  const env = c.env;
  const fail = (code: string) => c.redirect(`/login?error=${code}`);
  const state = c.req.query('state'), code = c.req.query('code');
  if (!state || !code) return fail('google_cancelled');
  const st = await env.DB.prepare('DELETE FROM oauth_states WHERE state = ? RETURNING nonce, code_verifier, next_path, mode, created_at')
    .bind(state).first<{ nonce: string; code_verifier: string; next_path: string; mode: string; created_at: number }>();
  if (!st || now() - st.created_at > 10 * 60_000) return fail('state_expired');

  let claims: IdClaims;
  try {
    const tok = await fetch(GOOGLE_TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET ?? '',
        redirect_uri: `${env.APP_ORIGIN}/auth/callback`, grant_type: 'authorization_code', code_verifier: st.code_verifier,
      }),
    });
    if (!tok.ok) return fail('google_error');
    const body = (await tok.json()) as { id_token?: string };
    if (!body.id_token) return fail('google_error');
    claims = await verifyGoogleIdToken(body.id_token, env.GOOGLE_CLIENT_ID, st.nonce);
  } catch {
    return fail('google_error');
  }
  const email = claims.email!.toLowerCase();
  const settings = await loadSettings(env.DB);

  if (st.mode === 'former') {
    const grant = await env.DB.prepare(
      `SELECT g.employee_user_id FROM external_access_grants g JOIN users u ON u.id = g.employee_user_id
        WHERE g.personal_email = ? AND g.revoked_at IS NULL AND g.expires_on >= date('now', '+330 minutes') AND u.status = 'active'
        ORDER BY g.created_at DESC LIMIT 1`,
    ).bind(email).first<{ employee_user_id: string }>();
    if (!grant) return fail('no_grant');
    const gate = (await loadGoLive(env.DB)).status;
    if (gate !== 'live') return fail(gate === 'paused' ? 'paused' : 'not_open');
    const s = await createSession(env, grant.employee_user_id, 'former');
    setSessionCookie(c, s.token, s.maxAge);
    await audit(env.DB, { id: grant.employee_user_id, email }, 'auth.login_former', 'user', grant.employee_user_id, {});
    return c.redirect('/');
  }

  const domain = email.split('@')[1] ?? '';
  const domains = allowedDomains(env, settings);
  const hd = claims.hd?.toLowerCase() ?? '';
  // Only accounts managed by the company's Google Workspace (hd claim), and only on
  // an allowed domain. The first admin named at deployment may sign in before the
  // domain is configured, but still only with a managed Workspace account.
  if (!hd || !(hd === domain || domains.includes(hd))) return fail('domain_not_allowed');
  if (!isBootstrap(env, email) && !domains.includes(domain)) return fail('domain_not_allowed');
  const domainAllowed = domains.includes(domain);
  const gate = (await loadGoLive(env.DB)).status;
  let userId = await findOrBootstrapUser(env, email, claims.name ?? email);
  // Self-enrolment: when an admin has switched it on, a company account that is not
  // yet on the access list is added as an employee on first sign-in - but only once
  // the portal is open to employees, and only with the employee role (never staff).
  if (shouldSelfEnrol({ resolvedUserId: userId, selfEnrollment: settings.selfEnrollment, domainAllowed, gate })) {
    userId = await enrolEmployee(env, email, claims.name ?? email);
  }
  if (!userId) {
    // With self-enrolment on, a company account that arrives before the portal is
    // open (or while it is paused) sees the portal's own message, not "not on the list".
    if (settings.selfEnrollment && domainAllowed && !isBootstrap(env, email)) return fail(gate === 'paused' ? 'paused' : 'not_open');
    return fail('not_in_roster');
  }
  const u = await env.DB.prepare(
    `SELECT u.status, p.employment_status FROM users u LEFT JOIN employee_profiles p ON p.user_id = u.id WHERE u.id = ?`,
  ).bind(userId).first<{ status: string; employment_status: string | null }>();
  if (!u || u.status !== 'active') return fail('access_revoked');
  const isAdmin = await env.DB.prepare("SELECT 1 FROM user_roles WHERE user_id = ? AND role_key = 'admin'").bind(userId).first();
  if (u.employment_status === 'exited' && !isAdmin) return fail('access_revoked');
  if (gate !== 'live') {
    const staff = await env.DB.prepare("SELECT 1 FROM user_roles WHERE user_id = ? AND role_key IN ('hr','finance','admin')").bind(userId).first();
    if (!staff) return fail(gate === 'paused' ? 'paused' : 'not_open');
  }
  // Replace a placeholder name (made from the email address) with the Google profile name on first sign-in.
  if (claims.name) await env.DB.prepare('UPDATE users SET name = ?, updated_at = ? WHERE id = ? AND last_login_at IS NULL AND name = ?').bind(claims.name.slice(0, 120), now(), userId, nameFromEmail(email)).run();
  const s = await createSession(env, userId, 'employee');
  setSessionCookie(c, s.token, s.maxAge);
  await audit(env.DB, { id: userId, email }, 'auth.login', 'user', userId, {});
  return c.redirect(safeNext(st.next_path));
});

const isBootstrap = (env: Env, email: string) => (env.BOOTSTRAP_ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean).includes(email);

/** "asha.rao@company.com" -> "Asha Rao" (placeholder until the person signs in). */
export function nameFromEmail(email: string): string {
  return (email.split('@')[0] ?? '').split(/[._-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') || email;
}

/** Roster users only - except the bootstrap admins named in the deployment's environment. */
async function findOrBootstrapUser(env: Env, email: string, name: string): Promise<string | null> {
  const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: string }>();
  if (existing) return existing.id;
  if (!isBootstrap(env, email)) return null;
  const id = uuid();
  const t = now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id, email, name, status, created_at, updated_at) VALUES (?,?,?,?,?,?)').bind(id, email, name, 'active', t, t),
    env.DB.prepare('INSERT INTO employee_profiles (user_id, updated_at) VALUES (?, ?)').bind(id, t),
    env.DB.prepare("INSERT INTO user_roles (user_id, role_key, created_at) VALUES (?, 'admin', ?)").bind(id, t),
  ]);
  await audit(env.DB, { id, email }, 'auth.bootstrap_admin', 'user', id, {});
  return id;
}

/**
 * Adds a company account as an employee (no staff role) on first sign-in, used only
 * when self-enrolment is on and the caller has confirmed the domain and that the
 * portal is open. Audited, and safe if the same person's first sign-in races itself.
 */
export async function enrolEmployee(env: Env, email: string, name: string): Promise<string> {
  const id = uuid();
  const t = now();
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO users (id, email, name, status, created_at, updated_at) VALUES (?,?,?,?,?,?)').bind(id, email, name.slice(0, 120), 'active', t, t),
      env.DB.prepare('INSERT INTO employee_profiles (user_id, updated_at) VALUES (?, ?)').bind(id, t),
    ]);
  } catch (e) {
    if (String(e).includes('UNIQUE')) {
      const again = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: string }>();
      if (again) return again.id;
    }
    throw e;
  }
  await audit(env.DB, { id, email }, 'auth.self_enroll', 'user', id, {});
  return id;
}

authRoutes.post('/logout', async (c) => {
  const token = getCookie(c, cookieName(c.env));
  if (token) {
    const user = await loadUser(c.env, token);
    if (user) {
      checkOrigin(c.env, c.req.raw);
      if (!safeEqual(c.req.header('X-CSRF-Token') ?? '', user.csrfToken)) throw new HttpError(403, 'csrf', 'Session check failed.');
      await audit(c.env.DB, user, 'auth.logout', 'user', user.id, {});
    }
    await c.env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(await sha256Hex(token)).run();
  }
  deleteCookie(c, cookieName(c.env), { path: '/', secure: c.env.APP_ORIGIN.startsWith('https://') });
  return c.json({ ok: true });
});

/** Development and automated tests only. Refuses to work in production. */
export const devLoginEnabled = (env: Env) => env.DEV_LOGIN === 'true' && !isProd(env);

authRoutes.post('/dev-login', async (c) => {
  if (!devLoginEnabled(c.env)) throw forbidden('Developer sign-in is disabled.');
  checkOrigin(c.env, c.req.raw);
  const { email } = await parseBody(c, devLoginSchema);
  const u = await c.env.DB.prepare('SELECT id, status FROM users WHERE email = ?').bind(email).first<{ id: string; status: string }>();
  if (!u || u.status !== 'active') throw forbidden('No active user with that email.');
  const gate = (await loadGoLive(c.env.DB)).status;
  if (gate !== 'live') {
    const staff = await c.env.DB.prepare("SELECT 1 FROM user_roles WHERE user_id = ? AND role_key IN ('hr','finance','admin')").bind(u.id).first();
    if (!staff) throw new HttpError(403, 'portal_closed', gate === 'paused'
      ? 'The Payroll Panchayat is paused by People & Culture. Only People & Culture, Finance and admins can sign in.'
      : 'The Payroll Panchayat is not open yet. Only People & Culture, Finance and admins can sign in.');
  }
  const s = await createSession(c.env, u.id, 'employee');
  setSessionCookie(c, s.token, s.maxAge);
  return c.json({ ok: true });
});

authRoutes.get('/dev-users', async (c) => {
  if (!devLoginEnabled(c.env)) throw forbidden('Developer sign-in is disabled.');
  const { results } = await c.env.DB.prepare(
    `SELECT u.email, u.name, group_concat(r.role_key) AS roles FROM users u LEFT JOIN user_roles r ON r.user_id = u.id
      WHERE u.status = 'active' GROUP BY u.id ORDER BY (roles IS NULL), u.name LIMIT 40`,
  ).all();
  return c.json({ users: results });
});

/** What the Privacy page shows before sign-in: retention, contact and portal state. Nothing personal. */
authRoutes.get('/privacy-info', async (c) => {
  const [s, g] = await Promise.all([loadSettings(c.env.DB), loadGoLive(c.env.DB)]);
  return c.json({ retentionMonths: s.retentionMonths, privacyContact: s.privacyContact, attachments: false, portal: g.status });
});
