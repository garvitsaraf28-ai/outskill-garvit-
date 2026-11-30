// Money is stored and computed as integer paise. Never floating-point rupees.

export const MAX_PAISE = 100_000_000_000; // Rs 100 crore - far above any salary line

/** Parses "1,23,456.50" / "123456" / "123456.5" into paise. Returns null if invalid. */
export function rupeesToPaise(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  const s = String(input).replace(/[,\s₹]/g, '').replace(/^Rs\.?/i, '');
  if (s === '') return null;
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const paise = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0');
  return Number.isSafeInteger(paise) && paise <= MAX_PAISE ? paise : null;
}

function groupIndian(intStr: string): string {
  const last3 = intStr.slice(-3);
  const rest = intStr.slice(0, -3);
  return rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
}

/** "₹1,23,456.50" (paise shown only when non-zero). Signed values keep their sign. */
export function formatINR(paise: number | null | undefined, opts: { showSign?: boolean } = {}): string {
  if (paise === null || paise === undefined || !Number.isFinite(paise)) return '';
  const neg = paise < 0;
  const abs = Math.abs(Math.round(paise));
  const rupees = Math.floor(abs / 100);
  const p = abs % 100;
  const body = `₹${groupIndian(String(rupees))}${p ? '.' + String(p).padStart(2, '0') : ''}`;
  if (neg) return `-${body}`;
  return opts.showSign && abs > 0 ? `+${body}` : body;
}

/**
 * Actual minus expected, with a plain-language direction. A difference is not
 * assumed to be an underpayment - it can go either way.
 */
export function describeDifference(expectedPaise: number | null, actualPaise: number | null):
  { differencePaise: number; direction: 'higher' | 'lower' | 'equal'; text: string } | null {
  if (expectedPaise === null || actualPaise === null) return null;
  const differencePaise = actualPaise - expectedPaise;
  const direction = differencePaise > 0 ? 'higher' : differencePaise < 0 ? 'lower' : 'equal';
  const text = direction === 'equal'
    ? 'Actual amount equals the expected amount'
    : `Actual amount is ${formatINR(Math.abs(differencePaise))} ${direction} than expected`;
  return { differencePaise, direction, text };
}
