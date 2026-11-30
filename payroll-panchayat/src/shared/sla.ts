// Business-time arithmetic for SLAs: business hours, working days and
// per-location holidays, all in IST. Pure functions - the Worker loads the
// calendar from the database and passes it in.

import { addDays, dayOfWeek, isoDateIST, istParts, istTime, parseIsoDate } from './dates';
import type { Priority } from './constants';

export interface BusinessCalendar {
  /** 'HH:MM' IST */
  start: string;
  end: string;
  /** 0 = Sunday ... 6 = Saturday */
  workingDays: number[];
  /** ISO dates that are not working days (company-wide + this location's). */
  holidays: Set<string>;
}

export const DEFAULT_CALENDAR: Omit<BusinessCalendar, 'holidays'> = { start: '09:30', end: '18:30', workingDays: [1, 2, 3, 4, 5] };

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
export function minutesPerDay(cal: BusinessCalendar): number {
  return toMin(cal.end) - toMin(cal.start);
}
export function isWorkingDay(iso: string, cal: BusinessCalendar): boolean {
  return cal.workingDays.includes(dayOfWeek(iso)) && !cal.holidays.has(iso);
}
function dayWindow(iso: string, cal: BusinessCalendar): [number, number] {
  const { y, m, d } = parseIsoDate(iso);
  const s = toMin(cal.start), e = toMin(cal.end);
  return [istTime(y, m, d, Math.floor(s / 60), s % 60), istTime(y, m, d, Math.floor(e / 60), e % 60)];
}

/** Adds business minutes to a moment. Time outside business hours does not count. */
export function addBusinessMinutes(fromMs: number, minutes: number, cal: BusinessCalendar): number {
  if (minutesPerDay(cal) <= 0 || !cal.workingDays.length) throw new Error('Business calendar has no working time');
  let iso = isoDateIST(fromMs);
  let remaining = Math.max(0, Math.round(minutes));
  let cursor = fromMs;
  for (let guard = 0; guard < 3700; guard++) {
    if (isWorkingDay(iso, cal)) {
      const [ws, we] = dayWindow(iso, cal);
      const startAt = Math.max(cursor, ws);
      if (startAt < we) {
        const avail = Math.floor((we - startAt) / 60_000);
        if (remaining <= avail) return startAt + remaining * 60_000;
        remaining -= avail;
      } else if (remaining === 0 && startAt === we) {
        return we;
      }
    }
    iso = addDays(iso, 1);
    cursor = dayWindow(iso, cal)[0];
  }
  throw new Error('addBusinessMinutes: no working time found within 10 years');
}

/** Business minutes between two moments (0 if b <= a). */
export function businessMinutesBetween(aMs: number, bMs: number, cal: BusinessCalendar): number {
  if (bMs <= aMs) return 0;
  let total = 0;
  let iso = isoDateIST(aMs);
  const last = isoDateIST(bMs);
  for (let guard = 0; guard < 3700; guard++) {
    if (isWorkingDay(iso, cal)) {
      const [ws, we] = dayWindow(iso, cal);
      const s = Math.max(ws, aMs), e = Math.min(we, bMs);
      if (e > s) total += (e - s) / 60_000;
    }
    if (iso === last) break;
    iso = addDays(iso, 1);
  }
  return Math.floor(total);
}

export interface SlaPolicy {
  priority: Priority;
  ackValue: number;
  ackUnit: 'hours' | 'days';
  resolutionValue: number;
  resolutionUnit: 'hours' | 'days';
}
export const DEFAULT_SLA: SlaPolicy[] = [
  { priority: 'P1', ackValue: 2, ackUnit: 'hours', resolutionValue: 1, resolutionUnit: 'days' },
  { priority: 'P2', ackValue: 4, ackUnit: 'hours', resolutionValue: 2, resolutionUnit: 'days' },
  { priority: 'P3', ackValue: 1, ackUnit: 'days', resolutionValue: 5, resolutionUnit: 'days' },
  { priority: 'P4', ackValue: 1, ackUnit: 'days', resolutionValue: 5, resolutionUnit: 'days' },
];

export function policyMinutes(value: number, unit: 'hours' | 'days', cal: BusinessCalendar): number {
  return unit === 'hours' ? value * 60 : value * minutesPerDay(cal);
}

/** Due dates measured from submission; pauses only move the resolution clock. */
export function computeDueDates(createdAt: number, policy: SlaPolicy, cal: BusinessCalendar, pausedMinutes = 0) {
  return {
    ackDueAt: addBusinessMinutes(createdAt, policyMinutes(policy.ackValue, policy.ackUnit, cal), cal),
    resolutionDueAt: addBusinessMinutes(createdAt, policyMinutes(policy.resolutionValue, policy.resolutionUnit, cal) + pausedMinutes, cal),
  };
}

export type SlaState = 'met' | 'on_track' | 'at_risk' | 'breached' | 'breached_met' | 'paused' | 'not_applicable';

/**
 * State of one SLA clock. `doneAt` is when it was satisfied (acknowledged /
 * resolution communicated), null while running. "At risk" = less than a
 * quarter of the business time left.
 */
export function slaState(args: { startAt: number; dueAt: number | null; doneAt: number | null; now: number; paused?: boolean; cal: BusinessCalendar }): SlaState {
  const { startAt, dueAt, doneAt, now, paused, cal } = args;
  if (!dueAt) return 'not_applicable';
  if (doneAt) return doneAt <= dueAt ? 'met' : 'breached_met';
  if (paused) return 'paused';
  if (now > dueAt) return 'breached';
  const total = businessMinutesBetween(startAt, dueAt, cal);
  const left = businessMinutesBetween(now, dueAt, cal);
  return total > 0 && left / total < 0.25 ? 'at_risk' : 'on_track';
}

/** Suggested priority: the subcategory default, raised for unpaid salary and repeat issues. */
export function suggestPriority(input: { defaultPriority: Priority; salaryUnpaid: boolean; previouslyReported: boolean }): { priority: Priority; reason: string } {
  if (input.salaryUnpaid) return { priority: 'P1', reason: 'Salary reported as completely unpaid' };
  const order: Priority[] = ['P1', 'P2', 'P3', 'P4'];
  let i = order.indexOf(input.defaultPriority);
  let reason = 'Default for this query type';
  if (input.previouslyReported && i > 1) {
    i -= 1;
    reason = 'Default for this query type, raised one level because it was reported before';
  }
  return { priority: order[i], reason };
}

export function calendarFrom(cfg: Partial<Omit<BusinessCalendar, 'holidays'>> | null | undefined, holidays: Iterable<string>): BusinessCalendar {
  return {
    start: cfg?.start ?? DEFAULT_CALENDAR.start,
    end: cfg?.end ?? DEFAULT_CALENDAR.end,
    workingDays: cfg?.workingDays?.length ? cfg.workingDays : DEFAULT_CALENDAR.workingDays,
    holidays: new Set(holidays),
  };
}

/** Minutes of the business day elapsed at a moment (for UI countdowns). */
export function istClock(ms: number): string {
  const p = istParts(ms);
  return `${String(p.hh).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}`;
}
