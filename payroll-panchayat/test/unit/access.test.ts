import { describe, expect, it } from 'vitest';
import { parseCsv } from '@shared/csv';
import { parsePeopleList } from '@shared/people-list';
import { splitRoster, wholeFileLine } from '@shared/roster-split';

describe('pasted access list', () => {
  it('reads plain emails, "Name <email>", both CSV orders and spreadsheet columns', () => {
    const r = parsePeopleList([
      'asha.rao@example.com',
      'Ravi Kumar <Ravi.Kumar@Example.com>',
      'neha.s@example.com, Neha Sharma',
      'Arjun Mehta, arjun.m@example.com',
      'kiran.p@example.com\tKiran Patel',
      '"Das, Sasmita" <sasmita.das@example.com>',
    ].join('\n'));
    expect(r.entries).toEqual([
      { email: 'asha.rao@example.com', name: '' },
      { email: 'ravi.kumar@example.com', name: 'Ravi Kumar' },
      { email: 'neha.s@example.com', name: 'Neha Sharma' },
      { email: 'arjun.m@example.com', name: 'Arjun Mehta' },
      { email: 'kiran.p@example.com', name: 'Kiran Patel' },
      { email: 'sasmita.das@example.com', name: 'Das Sasmita' },
    ]);
    expect(r.skipped).toEqual([]);
  });

  it('splits lines with several addresses, drops duplicates and reports lines without an email', () => {
    const r = parsePeopleList('email,name\na@example.com; b@example.com\nA@example.com\n\nnot an address\nmailto:c@example.com.');
    expect(r.entries.map((e) => e.email)).toEqual(['a@example.com', 'b@example.com', 'c@example.com']);
    expect(r.entries.every((e) => e.name === '')).toBe(true);
    expect(r.duplicates).toBe(1);
    expect(r.skipped).toEqual(['email,name', 'not an address']);
  });
});

describe('roster split into parts', () => {
  const header = 'email,name,employee_id,location';
  const rows = Array.from({ length: 1203 }, (_, i) => `p${i}@example.com,"Person, ${i}",E${i},BLR`);

  it('keeps every row, repeats the header and maps line numbers back to the whole file', () => {
    const s = splitRoster(`﻿${header}\r\n${rows.join('\r\n')}\r\n\r\n`, 500);
    expect(s.missingColumns).toEqual([]);
    expect(s.rows).toBe(1203);
    expect(s.parts.map((p) => p.rows)).toEqual([500, 500, 203]);
    expect(s.parts.map((p) => p.firstLine)).toEqual([2, 502, 1002]);
    const third = parseCsv(s.parts[2].csv);
    expect(third[0]).toEqual(header.split(','));
    expect(third[1]).toEqual(['p1000@example.com', 'Person, 1000', 'E1000', 'BLR']); // quoting survives
    // The server calls the first data row of part 3 "line 2": that is line 1002 of the file.
    expect(wholeFileLine(s.parts[2], 2)).toBe(1002);
    expect(s.emails).toHaveLength(1203);
    expect(s.errors).toEqual([]);
  });

  it('finds duplicate emails and employee IDs even when they fall in different parts', () => {
    const dup = [...rows.slice(0, 600), 'P5@Example.com,Again,X1,BLR', 'new@example.com,New,e7,BLR'];
    const s = splitRoster(`${header}\n${dup.join('\n')}`, 500);
    expect(s.errors).toEqual([
      { line: 602, message: 'Email appears more than once in the file (first on line 7)' },
      { line: 603, message: 'Employee ID also used on line 9' },
    ]);
    expect(s.emails).toHaveLength(601);
  });

  it('reports missing columns', () => {
    expect(splitRoster('mail,full name\na@example.com,A').missingColumns).toEqual(['email', 'name']);
    expect(splitRoster('').parts).toEqual([]);
  });
});
