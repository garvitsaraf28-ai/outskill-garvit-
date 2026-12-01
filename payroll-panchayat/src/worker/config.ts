// Settings, calendars and SLA policies loaded from D1 (with sane defaults).

import { calendarFrom, DEFAULT_CALENDAR, DEFAULT_SLA, type BusinessCalendar, type SlaPolicy } from '../shared/sla';
import { DEFAULT_CYCLE, type CycleConfig } from '../shared/dates';
import type { Priority } from '../shared/constants';
import { parseJson, type Env } from './lib';

export interface Settings {
  allowedEmailDomains: string[];
  brandPrimary: string;
  logoUrl: string;
  businessHours: { start: string; end: string; workingDays: number[] };
  cycle: CycleConfig;
  reopenWindowDays: number;
  autoCloseResolved: boolean;
  bookingChangeCutoffHours: number;
  maxTicketsPerHour: number;
  attachmentsEnabled: boolean;
  emailNotifications: boolean;
  slackNotifications: boolean;
  retentionMonths: number;
  cadence: { triageDays: number; validationDays: number; sessionDays: number; closureDays: number; reportingDays: number };
  /** When on, a company-domain Google account that is not yet on the access list is
   *  added as an employee on first sign-in (no roster needed). Staff roles are never
   *  granted this way. Off by default; turning it on is a privacy decision. */
  selfEnrollment: boolean;
  /** Shown to employees on the Privacy page (for example the People & Culture privacy mailbox). */
  privacyContact: string;
  /** Go-live checklist confirmations recorded by an admin. */
  retentionConfirmed: boolean;
  slaReviewed: boolean;
  kbReviewed: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  allowedEmailDomains: [],
  brandPrimary: '#0F766E',
  logoUrl: '',
  businessHours: { ...DEFAULT_CALENDAR },
  cycle: DEFAULT_CYCLE,
  reopenWindowDays: 7,
  autoCloseResolved: true,
  bookingChangeCutoffHours: 2,
  maxTicketsPerHour: 10,
  attachmentsEnabled: false,
  emailNotifications: false,
  slackNotifications: false,
  retentionMonths: 84,
  cadence: { triageDays: 1, validationDays: 2, sessionDays: 3, closureDays: 5, reportingDays: 7 },
  selfEnrollment: false,
  privacyContact: '',
  retentionConfirmed: false,
  slaReviewed: false,
  kbReviewed: false,
};

export async function loadSettings(db: D1Database): Promise<Settings> {
  const { results } = await db.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>();
  const s: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of results) if (r.key in DEFAULT_SETTINGS) s[r.key] = parseJson(r.value, (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[r.key]);
  return s as unknown as Settings;
}

/** Allowed Google Workspace domains: the deployment's env list plus any added in settings. */
export function allowedDomains(env: Env, settings: Settings): string[] {
  const fromEnv = (env.ALLOWED_EMAIL_DOMAINS || '').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
  return [...new Set([...fromEnv, ...settings.allowedEmailDomains.map((d) => d.toLowerCase())])];
}

export async function loadCalendar(db: D1Database, settings: Settings, locationId: number | null): Promise<BusinessCalendar> {
  const { results } = await db
    .prepare('SELECT date FROM holidays WHERE location_id IS NULL OR location_id = ?')
    .bind(locationId ?? 0)
    .all<{ date: string }>();
  return calendarFrom(settings.businessHours, results.map((r) => r.date));
}

/** All calendars at once (for the SLA sweep and analytics). */
export async function loadCalendars(db: D1Database, settings: Settings): Promise<(locationId: number | null) => BusinessCalendar> {
  const { results } = await db.prepare('SELECT date, location_id FROM holidays').all<{ date: string; location_id: number | null }>();
  const cache = new Map<number, BusinessCalendar>();
  return (locationId) => {
    const key = locationId ?? 0;
    let cal = cache.get(key);
    if (!cal) {
      cal = calendarFrom(settings.businessHours, results.filter((h) => h.location_id === null || h.location_id === locationId).map((h) => h.date));
      cache.set(key, cal);
    }
    return cal;
  };
}

export async function loadSlaPolicies(db: D1Database): Promise<Record<Priority, SlaPolicy>> {
  const { results } = await db.prepare('SELECT * FROM sla_policies').all<Record<string, unknown>>();
  const out = Object.fromEntries(DEFAULT_SLA.map((p) => [p.priority, p])) as Record<Priority, SlaPolicy>;
  for (const r of results) {
    out[r.priority as Priority] = {
      priority: r.priority as Priority,
      ackValue: Number(r.ack_value), ackUnit: r.ack_unit as 'hours' | 'days',
      resolutionValue: Number(r.resolution_value), resolutionUnit: r.resolution_unit as 'hours' | 'days',
    };
  }
  return out;
}
