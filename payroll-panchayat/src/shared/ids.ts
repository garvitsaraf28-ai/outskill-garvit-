// Human-readable identifiers. Ticket IDs are generated only by the server
// (inside a D1 transaction); these helpers format and validate them.

import { compactMonth, isPayrollMonth } from './dates';

/** PP-YYYYMM-LOC-NNNN, sequence padded to at least four digits. */
export function formatTicketCode(payrollMonth: string, locationCode: string, seq: number): string {
  if (!isPayrollMonth(payrollMonth)) throw new Error('Invalid payroll month');
  if (!/^[A-Z]{2,5}$/.test(locationCode)) throw new Error('Invalid location code');
  if (!Number.isInteger(seq) || seq < 1) throw new Error('Invalid sequence');
  return `PP-${compactMonth(payrollMonth)}-${locationCode}-${String(seq).padStart(4, '0')}`;
}

export const TICKET_CODE_RE = /^PP-(\d{4})(0[1-9]|1[0-2])-([A-Z]{2,5})-(\d{4,})$/;

export function parseTicketCode(code: string): { payrollMonth: string; locationCode: string; seq: number } | null {
  const m = TICKET_CODE_RE.exec(code.trim().toUpperCase());
  if (!m) return null;
  return { payrollMonth: `${m[1]}-${m[2]}`, locationCode: m[3], seq: Number(m[4]) };
}

/** PPC-YYYYMM */
export function formatCampaignCode(payrollMonth: string): string {
  if (!isPayrollMonth(payrollMonth)) throw new Error('Invalid payroll month');
  return `PPC-${compactMonth(payrollMonth)}`;
}
export const CAMPAIGN_CODE_RE = /^PPC-(\d{4})(0[1-9]|1[0-2])$/;

export function isUuid(s: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}
