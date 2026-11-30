import { describe, expect, it } from 'vitest';
import { formatTicketCode, parseTicketCode, formatCampaignCode } from '@shared/ids';
import { payrollCycle, payrollCycleLabel, payrollMonthFor, salaryCreditDate, istTime, formatDate, formatDateTime, addMonths, isoDateIST } from '@shared/dates';
import { addBusinessMinutes, businessMinutesBetween, calendarFrom, computeDueDates, DEFAULT_SLA, isWorkingDay, slaState, suggestPriority } from '@shared/sla';
import { rupeesToPaise, formatINR, describeDifference } from '@shared/money';
import { csvCell, toCsv, parseCsv } from '@shared/csv';
import { STAFF_TRANSITIONS, STATUSES } from '@shared/constants';
import { ticketCreateSchema } from '@shared/schemas';

const cal = calendarFrom(null, ['2026-11-04']); // a Wednesday holiday (e.g. a festival) for the tests

describe('ticket and campaign IDs', () => {
  it('formats PP-YYYYMM-LOC-NNNN with at least four digits', () => {
    expect(formatTicketCode('2026-11', 'BLR', 1)).toBe('PP-202611-BLR-0001');
    expect(formatTicketCode('2026-11', 'BBSR', 42)).toBe('PP-202611-BBSR-0042');
    expect(formatTicketCode('2026-12', 'HYD', 12345)).toBe('PP-202612-HYD-12345');
  });
  it('parses codes back and rejects malformed ones', () => {
    expect(parseTicketCode('pp-202611-blr-0007')).toEqual({ payrollMonth: '2026-11', locationCode: 'BLR', seq: 7 });
    expect(parseTicketCode('PP-202613-BLR-0001')).toBeNull();
    expect(parseTicketCode('PP-202611-BLR-01')).toBeNull();
  });
  it('rejects bad input when formatting', () => {
    expect(() => formatTicketCode('2026-13', 'BLR', 1)).toThrow();
    expect(() => formatTicketCode('2026-11', 'blr', 1)).toThrow();
    expect(() => formatTicketCode('2026-11', 'BLR', 0)).toThrow();
  });
  it('formats campaign codes', () => {
    expect(formatCampaignCode('2027-01')).toBe('PPC-202701');
  });
});

describe('payroll calendar', () => {
  it('cycle runs from the 27th of the previous month to the 26th', () => {
    expect(payrollCycle('2026-11')).toEqual({ start: '2026-10-27', end: '2026-11-26' });
    expect(payrollCycle('2027-01')).toEqual({ start: '2026-12-27', end: '2027-01-26' });
    expect(payrollCycleLabel('2026-11')).toBe('27 Oct 2026 - 26 Nov 2026');
  });
  it('maps a moment to its payroll month (IST)', () => {
    expect(payrollMonthFor(istTime(2026, 11, 26, 23, 59))).toBe('2026-11');
    expect(payrollMonthFor(istTime(2026, 11, 27, 0, 1))).toBe('2026-12');
    expect(payrollMonthFor(istTime(2026, 12, 30, 10))).toBe('2027-01');
  });
  it('salary is credited on the last working day of the month', () => {
    expect(salaryCreditDate('2026-11', (d) => isWorkingDay(d, cal))).toBe('2026-11-30'); // Monday
    expect(salaryCreditDate('2026-08', (d) => isWorkingDay(d, cal))).toBe('2026-08-31'); // Monday
    expect(salaryCreditDate('2026-05', (d) => isWorkingDay(d, cal))).toBe('2026-05-29'); // 31st is a Sunday
  });
  it('formats DD MMM YYYY and IST date-times', () => {
    expect(formatDate('2026-11-05')).toBe('05 Nov 2026');
    expect(formatDateTime(istTime(2026, 11, 5, 14, 5))).toBe('05 Nov 2026, 14:05 IST');
    expect(isoDateIST(Date.UTC(2026, 10, 30, 20, 0))).toBe('2026-12-01'); // 01:30 IST next day
    expect(addMonths('2026-12', 1)).toBe('2027-01');
  });
});

describe('SLA business time', () => {
  it('counts only business hours on working days', () => {
    const mon10 = istTime(2026, 11, 2, 10, 0); // Monday
    expect(addBusinessMinutes(mon10, 120, cal)).toBe(istTime(2026, 11, 2, 12, 0));
    // 9h from Monday 10:00 -> Tuesday 10:00 (Mon has 8h30 left)
    expect(addBusinessMinutes(mon10, 540, cal)).toBe(istTime(2026, 11, 3, 10, 0));
  });
  it('skips weekends and holidays', () => {
    const tue17 = istTime(2026, 11, 3, 17, 30);
    // 2h: 1h on Tuesday, Wednesday is a holiday, 1h on Thursday
    expect(addBusinessMinutes(tue17, 120, cal)).toBe(istTime(2026, 11, 5, 10, 30));
    const fri18 = istTime(2026, 11, 6, 18, 0);
    expect(addBusinessMinutes(fri18, 60, cal)).toBe(istTime(2026, 11, 9, 10, 0));
  });
  it('starts the clock at the next opening when submitted after hours', () => {
    const sat = istTime(2026, 11, 7, 11, 0);
    expect(addBusinessMinutes(sat, 30, cal)).toBe(istTime(2026, 11, 9, 10, 0));
  });
  it('measures business minutes between moments', () => {
    expect(businessMinutesBetween(istTime(2026, 11, 6, 17, 30), istTime(2026, 11, 9, 10, 30), cal)).toBe(120);
    expect(businessMinutesBetween(istTime(2026, 11, 9, 10), istTime(2026, 11, 9, 9), cal)).toBe(0);
  });
  it('computes acknowledgement and resolution due dates per priority', () => {
    const created = istTime(2026, 11, 2, 10, 0);
    const p1 = computeDueDates(created, DEFAULT_SLA[0], cal);
    expect(p1.ackDueAt).toBe(istTime(2026, 11, 2, 12, 0));
    expect(p1.resolutionDueAt).toBe(istTime(2026, 11, 3, 10, 0));
    const p3 = computeDueDates(created, DEFAULT_SLA[2], cal);
    expect(p3.resolutionDueAt).toBe(istTime(2026, 11, 10, 10, 0)); // 5 working days, skipping the Wed holiday + weekend
    const paused = computeDueDates(created, DEFAULT_SLA[0], cal, 60);
    expect(paused.resolutionDueAt).toBe(istTime(2026, 11, 3, 11, 0));
  });
  it('reports SLA state', () => {
    const start = istTime(2026, 11, 2, 10, 0), due = istTime(2026, 11, 2, 12, 0);
    expect(slaState({ startAt: start, dueAt: due, doneAt: istTime(2026, 11, 2, 11, 0), now: due, cal })).toBe('met');
    expect(slaState({ startAt: start, dueAt: due, doneAt: istTime(2026, 11, 2, 13, 0), now: due, cal })).toBe('breached_met');
    expect(slaState({ startAt: start, dueAt: due, doneAt: null, now: istTime(2026, 11, 2, 11, 50), cal })).toBe('at_risk');
    expect(slaState({ startAt: start, dueAt: due, doneAt: null, now: istTime(2026, 11, 2, 10, 30), cal })).toBe('on_track');
    expect(slaState({ startAt: start, dueAt: due, doneAt: null, now: istTime(2026, 11, 2, 12, 1), cal })).toBe('breached');
    expect(slaState({ startAt: start, dueAt: due, doneAt: null, now: istTime(2026, 11, 2, 12, 1), paused: true, cal })).toBe('paused');
  });
  it('suggests priority from the query type and severity', () => {
    expect(suggestPriority({ defaultPriority: 'P3', salaryUnpaid: true, previouslyReported: false }).priority).toBe('P1');
    expect(suggestPriority({ defaultPriority: 'P3', salaryUnpaid: false, previouslyReported: true }).priority).toBe('P2');
    expect(suggestPriority({ defaultPriority: 'P2', salaryUnpaid: false, previouslyReported: true }).priority).toBe('P2');
    expect(suggestPriority({ defaultPriority: 'P4', salaryUnpaid: false, previouslyReported: false }).priority).toBe('P4');
  });
});

describe('money in paise', () => {
  it('parses rupee input without floating point', () => {
    expect(rupeesToPaise('1,23,456.50')).toBe(12345650);
    expect(rupeesToPaise('₹45000')).toBe(4500000);
    expect(rupeesToPaise('0.1')).toBe(10);
    expect(rupeesToPaise('12.345')).toBeNull();
    expect(rupeesToPaise('-5')).toBeNull();
    expect(rupeesToPaise('')).toBeNull();
  });
  it('formats Indian grouping', () => {
    expect(formatINR(12345650)).toBe('₹1,23,456.50');
    expect(formatINR(1000000000)).toBe('₹1,00,00,000');
    expect(formatINR(-250000)).toBe('-₹2,500');
    expect(formatINR(250000, { showSign: true })).toBe('+₹2,500');
  });
  it('describes a difference in both directions', () => {
    expect(describeDifference(5000000, 4500000)).toMatchObject({ differencePaise: -500000, direction: 'lower' });
    expect(describeDifference(4500000, 5000000)?.text).toBe('Actual amount is ₹5,000 higher than expected');
    expect(describeDifference(null, 5)).toBeNull();
  });
});

describe('CSV safety', () => {
  it('neutralises spreadsheet formulas', () => {
    expect(csvCell('=HYPERLINK("http://evil")')).toBe(`"'=HYPERLINK(""http://evil"")"`);
    expect(csvCell('+91 98')).toBe(`'+91 98`);
    expect(csvCell('-2')).toBe(`'-2`);
    expect(csvCell('@SUM(A1)')).toBe(`'@SUM(A1)`);
    expect(csvCell('plain, text')).toBe('"plain, text"');
  });
  it('round-trips through the parser', () => {
    const csv = toCsv(['a', 'b'], [['x, y', 'he said "hi"'], ['line\nbreak', '']]);
    expect(parseCsv(csv)).toEqual([['a', 'b'], ['x, y', 'he said "hi"'], ['line\nbreak', '']]);
  });
});

describe('status machine', () => {
  it('only points at real statuses and never leaves terminal states', () => {
    for (const [from, tos] of Object.entries(STAFF_TRANSITIONS)) {
      for (const to of tos) expect(STATUSES).toContain(to);
      expect(tos).not.toContain(from);
    }
    expect(STAFF_TRANSITIONS.duplicate).toEqual([]);
    expect(STAFF_TRANSITIONS.cancelled).toEqual([]);
    expect(STAFF_TRANSITIONS.closed).toEqual(['reopened']);
  });
});

describe('ticket form validation', () => {
  const base = {
    idempotencyKey: '7f1d6f1e-5c58-4d4e-9b7a-2b1f8a7c1d11', employeeCode: 'OS-1001', locationId: 1, departmentId: 1,
    payrollMonth: '2026-11', categoryId: 1, subcategoryId: 1, title: 'Salary short this month',
    description: 'My November salary is lower than my payslip shows.', previouslyReported: false,
    preferredResolution: 'portal', declarationAccepted: true,
  };
  it('accepts a complete submission', () => {
    expect(ticketCreateSchema.safeParse(base).success).toBe(true);
  });
  it('requires the declaration and a real description', () => {
    expect(ticketCreateSchema.safeParse({ ...base, declarationAccepted: false }).success).toBe(false);
    expect(ticketCreateSchema.safeParse({ ...base, description: 'short' }).success).toBe(false);
  });
  it('rejects fractional paise and a linked ticket that was not reported before', () => {
    expect(ticketCreateSchema.safeParse({ ...base, actualAmountPaise: 10.5 }).success).toBe(false);
    expect(ticketCreateSchema.safeParse({ ...base, previousTicketId: '7f1d6f1e-5c58-4d4e-9b7a-2b1f8a7c1d12' }).success).toBe(false);
  });
});
