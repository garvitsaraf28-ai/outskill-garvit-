// Dates for an India-only operation. Asia/Kolkata has no daylight saving, so
// a fixed +05:30 offset is exact and avoids shipping a time-zone database.
// All timestamps are stored as epoch milliseconds (UTC); calendar dates
// (holidays, cycle dates, session days) as 'YYYY-MM-DD' strings in IST.

export const IST_OFFSET_MIN = 330;
const OFFSET_MS = IST_OFFSET_MIN * 60_000;
export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export interface IstParts { y: number; m: number; d: number; hh: number; mi: number; dow: number }

export function istParts(ms: number): IstParts {
  const t = new Date(ms + OFFSET_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), hh: t.getUTCHours(), mi: t.getUTCMinutes(), dow: t.getUTCDay() };
}

/** Epoch ms of hh:mm IST on the given calendar day (handles day overflow like DATE()). */
export function istTime(y: number, m: number, d: number, hh = 0, mi = 0): number {
  return Date.UTC(y, m - 1, d, hh, mi) - OFFSET_MS;
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function isoDate(y: number, m: number, d: number): string {
  const t = new Date(Date.UTC(y, m - 1, d));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
export function isoDateIST(ms: number): string {
  const p = istParts(ms);
  return isoDate(p.y, p.m, p.d);
}
export function parseIsoDate(s: string): { y: number; m: number; d: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) throw new Error(`Invalid date: ${s}`);
  return { y: +m[1], m: +m[2], d: +m[3] };
}
export function dayOfWeek(iso: string): number {
  const { y, m, d } = parseIsoDate(iso);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
export function addDays(iso: string, n: number): string {
  const { y, m, d } = parseIsoDate(iso);
  return isoDate(y, m, d + n);
}

/** DD MMM YYYY, e.g. "27 Oct 2026". Accepts epoch ms (shown in IST) or an ISO date. */
export function formatDate(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '';
  const p = typeof v === 'number' ? istParts(v) : parseIsoDate(v);
  return `${pad(p.d)} ${MONTHS_SHORT[p.m - 1]} ${p.y}`;
}
/** "27 Oct 2026, 14:05 IST" */
export function formatDateTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '';
  const p = istParts(ms);
  return `${pad(p.d)} ${MONTHS_SHORT[p.m - 1]} ${p.y}, ${pad(p.hh)}:${pad(p.mi)} IST`;
}
export function formatTime(ms: number): string {
  const p = istParts(ms);
  return `${pad(p.hh)}:${pad(p.mi)}`;
}

// ---------------------------------------------------------------- payroll months

/** A payroll month is written 'YYYY-MM' (the month in which salary is credited). */
export function isPayrollMonth(s: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}
export function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}`;
}
export function compactMonth(ym: string): string {
  return ym.replace('-', '');
}
export function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTHS_LONG[m - 1]} ${y}`;
}
export function monthShortLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTHS_SHORT[m - 1]} ${y}`;
}

export interface CycleConfig {
  /** Day of the previous month the cycle starts on (default 27). */
  startDay: number;
  /** Day of the payroll month the cycle ends on (default 26). */
  endDay: number;
}
export const DEFAULT_CYCLE: CycleConfig = { startDay: 27, endDay: 26 };

/** Payroll cycle for a payroll month: 27th of the previous month to the 26th of this month. */
export function payrollCycle(ym: string, cfg: CycleConfig = DEFAULT_CYCLE): { start: string; end: string } {
  const [y, m] = ym.split('-').map(Number);
  return { start: isoDate(y, m - 1, cfg.startDay), end: isoDate(y, m, cfg.endDay) };
}
export function payrollCycleLabel(ym: string, cfg: CycleConfig = DEFAULT_CYCLE): string {
  const c = payrollCycle(ym, cfg);
  return `${formatDate(c.start)} - ${formatDate(c.end)}`;
}

/** The payroll month whose cycle contains the given moment. */
export function payrollMonthFor(ms: number, cfg: CycleConfig = DEFAULT_CYCLE): string {
  const p = istParts(ms);
  const ym = `${p.y}-${pad(p.m)}`;
  return p.d >= cfg.startDay ? addMonths(ym, 1) : ym;
}

/** Last working day of the payroll month (salary credit date). */
export function salaryCreditDate(ym: string, isWorkingDay: (iso: string) => boolean): string {
  const [y, m] = ym.split('-').map(Number);
  let iso = isoDate(y, m + 1, 0);
  for (let i = 0; i < 15 && !isWorkingDay(iso); i++) iso = addDays(iso, -1);
  return iso;
}
