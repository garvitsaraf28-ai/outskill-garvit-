// Splits a roster CSV of any size into parts of up to 500 rows, so the browser can
// send a 5,000-person file as ten small requests. Duplicate emails and employee IDs
// are checked across the WHOLE file here (each part is checked again on the server).

import { parseCsv } from './csv';

export interface RosterPart { csv: string; firstLine: number; rows: number }
export interface RosterSplit {
  parts: RosterPart[];
  rows: number;
  /** Every distinct email in the file (lower case) - the list kept when revoking people not in it. */
  emails: string[];
  errors: { line: number; message: string }[];
  missingColumns: string[];
}

// Plain RFC 4180 quoting. (No spreadsheet-formula escaping: this text goes to the
// server's parser, not to a spreadsheet.)
const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function splitRoster(text: string, size = 500): RosterSplit {
  const table = parseCsv(text); // drops a BOM and blank rows, like the server
  if (!table.length) return { parts: [], rows: 0, emails: [], errors: [], missingColumns: ['email', 'name'] };
  const header = table[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const missingColumns = ['email', 'name'].filter((c) => !header.includes(c));
  const ei = header.indexOf('email');
  const ci = header.indexOf('employee_id');
  const errors: RosterSplit['errors'] = [];
  const firstEmail = new Map<string, number>();
  const firstCode = new Map<string, number>();
  for (let i = 1; i < table.length; i++) {
    const line = i + 1; // the header is line 1, as in the server's messages
    const email = ei >= 0 ? (table[i][ei] ?? '').trim().toLowerCase() : '';
    const code = ci >= 0 ? (table[i][ci] ?? '').trim().toLowerCase() : '';
    if (email) {
      if (firstEmail.has(email)) errors.push({ line, message: `Email appears more than once in the file (first on line ${firstEmail.get(email)})` });
      else firstEmail.set(email, line);
    }
    if (code) {
      if (firstCode.has(code)) errors.push({ line, message: `Employee ID also used on line ${firstCode.get(code)}` });
      else firstCode.set(code, line);
    }
  }
  const head = table[0].map(cell).join(',');
  const parts: RosterPart[] = [];
  for (let i = 1; i < table.length; i += size) {
    const rows = table.slice(i, i + size);
    parts.push({ csv: [head, ...rows.map((r) => r.map(cell).join(','))].join('\r\n'), firstLine: i + 1, rows: rows.length });
  }
  return { parts, rows: table.length - 1, emails: [...firstEmail.keys()], errors, missingColumns };
}

/** A line number the server reports for one part, as a line number in the whole file. */
export const wholeFileLine = (part: RosterPart, partLine: number) => part.firstLine + partLine - 2;
