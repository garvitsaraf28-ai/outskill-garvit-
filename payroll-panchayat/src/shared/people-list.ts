// Turns a pasted list of people into { email, name } entries for the access list.
// Accepts one person per line in any of these shapes (and a mix of them):
//   asha.rao@company.com
//   Asha Rao <asha.rao@company.com>
//   asha.rao@company.com, Asha Rao        (or "Asha Rao, asha.rao@company.com")
//   asha.rao@company.com<TAB>Asha Rao     (two columns copied from a spreadsheet)
// A line with several addresses (e.g. "a@x.com, b@x.com") gives one entry per address.

const EMAIL = /[^\s<>,;"'()[\]]+@[^\s<>,;"'()[\]]+\.[^\s<>,;"'()[\]]+/g;

export interface PeopleListEntry { email: string; name: string }
export interface PeopleList { entries: PeopleListEntry[]; duplicates: number; skipped: string[] }

export function parsePeopleList(text: string): PeopleList {
  const entries: PeopleListEntry[] = [];
  const seen = new Set<string>();
  const skipped: string[] = [];
  let duplicates = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const found = line.match(EMAIL) ?? [];
    if (!found.length) { skipped.push(line.slice(0, 120)); continue; }
    const name = found.length === 1
      ? line.replace(found[0], ' ').replace(/[<>"'()[\]]/g, ' ').replace(/[,;\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
      : '';
    for (const e of found) {
      const email = e.toLowerCase().replace(/^mailto:/, '').replace(/\.+$/, '');
      if (email.length > 254) { skipped.push(e.slice(0, 120)); continue; }
      if (seen.has(email)) { duplicates++; continue; }
      seen.add(email);
      entries.push({ email, name });
    }
  }
  return { entries, duplicates, skipped };
}
