import type { Context } from 'hono';
import type { z, ZodTypeAny } from 'zod';
import { firstIssue } from '../shared/schemas';
import type { Role } from '../shared/constants';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  ENVIRONMENT: string;
  APP_ORIGIN: string;
  ALLOWED_EMAIL_DOMAINS: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET?: string;
  BOOTSTRAP_ADMIN_EMAILS: string;
  SESSION_TTL_HOURS: string;
  SESSION_IDLE_MINUTES: string;
  EMAIL_PROVIDER: string;
  GMAIL_SENDER?: string;
  GMAIL_SERVICE_ACCOUNT_JSON?: string;
  SLACK_WEBHOOK_URL?: string;
  DEV_LOGIN: string;
  TEST_MIGRATIONS?: unknown;
}

export interface Profile {
  employeeCode: string | null;
  locationId: number | null;
  departmentId: number | null;
  designation: string;
  employmentStatus: 'active' | 'exited';
}

export interface AuthUser {
  /** Go-live state of the portal (setup / live / paused). Non-staff can only use a live portal. */
  portal: 'setup' | 'live' | 'paused';
  id: string;
  email: string;
  name: string;
  kind: 'employee' | 'former';
  roles: Role[];
  /** Locations an HR user covers; 'all' when unrestricted. */
  hrLocations: number[] | 'all';
  isHr: boolean;
  isFinance: boolean;
  isAdmin: boolean;
  isStaff: boolean;
  profile: Profile | null;
  csrfToken: string;
  sessionHash: string;
}

export type AppEnv = { Bindings: Env; Variables: { user: AuthUser } };
export type Ctx = Context<AppEnv>;

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public extra?: Record<string, unknown>) {
    super(message);
  }
}
export const bad = (msg: string, code = 'invalid') => new HttpError(400, code, msg);
export const forbidden = (msg = 'You do not have access to this.') => new HttpError(403, 'forbidden', msg);
export const notFound = (msg = 'Not found.') => new HttpError(404, 'not_found', msg);
export const conflict = (msg: string, code = 'conflict') => new HttpError(409, code, msg);
export const unprocessable = (msg: string, code = 'rule') => new HttpError(422, code, msg);

export const now = () => Date.now();
export const uuid = () => crypto.randomUUID();
export const isProd = (env: Env) => env.ENVIRONMENT === 'production';

export async function parseBody<S extends ZodTypeAny>(c: Ctx, schema: S): Promise<z.output<S>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw bad('Request body must be JSON.');
  }
  const r = schema.safeParse(raw);
  if (!r.success) throw new HttpError(400, 'validation', firstIssue(r.error), { issues: r.error.issues.slice(0, 10).map((i) => ({ path: i.path.join('.'), message: i.message })) });
  return r.data as z.output<S>;
}

/** waitUntil from any Hono context (keeps the work alive after the response). */
export const waitUntilOf = (c: { executionCtx: { waitUntil(p: Promise<unknown>): void } }) => (p: Promise<unknown>) => c.executionCtx.waitUntil(p);

export function intParam(v: string | undefined, def: number, min: number, max: number): number {
  const n = Number(v);
  return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : def;
}

export const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(',');

export function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const b of u8) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64urlDecode(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (ch) => ch.charCodeAt(0));
}
export function randomToken(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}
export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export function safeEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export const json = (v: unknown) => JSON.stringify(v);
export function parseJson<T>(s: string | null | undefined, def: T): T {
  if (!s) return def;
  try {
    return JSON.parse(s) as T;
  } catch {
    return def;
  }
}

/** Fixed-window counter in D1. Returns false when the limit is exceeded. */
export async function rateLimit(db: D1Database, key: string, limit: number, windowMs: number): Promise<boolean> {
  const t = now();
  const windowStart = t - (t % windowMs);
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
       ON CONFLICT(key) DO UPDATE SET count = CASE WHEN window_start = ?2 THEN count + 1 ELSE 1 END, window_start = ?2
       RETURNING count`,
    )
    .bind(key, windowStart)
    .first<{ count: number }>();
  return (row?.count ?? 0) <= limit;
}
export async function enforceRate(db: D1Database, key: string, limit: number, windowMs: number) {
  if (!(await rateLimit(db, key, limit, windowMs))) throw new HttpError(429, 'rate_limited', 'Too many requests. Please wait a little and try again.');
}

export const yes = (v: unknown) => v === 1 || v === true || v === '1';
export const bool = (v: unknown): boolean | null => (v === null || v === undefined ? null : yes(v));
