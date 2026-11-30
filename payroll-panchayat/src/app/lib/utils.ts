import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

export { formatDate, formatDateTime, formatTime, monthLabel, monthShortLabel, payrollCycleLabel } from '@shared/dates';
export { formatINR, rupeesToPaise, describeDifference } from '@shared/money';

/** "5 min ago", "3 h ago", "2 days ago" - falls back to the date after a week. */
export function timeAgo(ms: number | null | undefined, now = Date.now()): string {
  if (!ms) return '';
  const s = Math.round((now - ms) / 1000);
  if (s < 0) {
    const f = -s;
    if (f < 3600) return `in ${Math.max(1, Math.round(f / 60))} min`;
    if (f < 86_400) return `in ${Math.round(f / 3600)} h`;
    return `in ${Math.round(f / 86_400)} days`;
  }
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  if (s < 7 * 86_400) return `${Math.round(s / 86_400)} day${Math.round(s / 86_400) === 1 ? '' : 's'} ago`;
  return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(ms);
}

export const pct = (v: number | null | undefined, dp = 0) => (v === null || v === undefined ? '-' : `${(v * 100).toFixed(dp)}%`);
export const num = (v: number | null | undefined, dp = 0) => (v === null || v === undefined ? '-' : new Intl.NumberFormat('en-IN', { maximumFractionDigits: dp, minimumFractionDigits: dp }).format(v));
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Hours to a compact "3.5 h" / "2.1 days" label. */
export const hoursLabel = (h: number | null | undefined) => (h === null || h === undefined ? '-' : h < 24 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`);
