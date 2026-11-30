import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, ListPlus, Plus, Search, Upload, UserMinus, UserPlus, UserRoundCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ROLE_LABELS, type Role } from '@shared/constants';
import { parsePeopleList } from '@shared/people-list';
import { splitRoster, wholeFileLine } from '@shared/roster-split';
import {
  Badge, Button, Callout, Card, CardContent, CardHeader, CardTitle, Checkbox, Dialog, DialogContent, DialogFooter, ErrorState, Field, Input, Pagination, Select, Skeleton, Stat, Switch, Table, TableWrap, Td, Textarea, Th,
} from '@/components/ui';
import { errorMessage, get, patch, post, qs } from '@/lib/api';
import { num, timeAgo } from '@/lib/utils';
import { useMeta } from '../employee/Home';

interface UserRow {
  id: string; email: string; name: string; status: 'active' | 'revoked'; lastLoginAt: number | null; employeeCode: string | null; locationId: number | null; location: string | null;
  departmentId: number | null; department: string | null; designation: string | null; employmentStatus: 'active' | 'exited' | null; roles: { role: Role; locationId: number | null }[];
}

function RoleEditor({ value, onChange }: { value: { role: Role; locationId: number | null }[]; onChange: (v: { role: Role; locationId: number | null }[]) => void }) {
  const meta = useMeta();
  const has = (r: Role) => value.some((x) => x.role === r);
  const hrRows = value.filter((x) => x.role === 'hr');
  const hrAll = hrRows.some((x) => x.locationId === null);
  const toggle = (r: Role, on: boolean) => onChange(on ? [...value, { role: r, locationId: null }] : value.filter((x) => x.role !== r));
  return (
    <fieldset className="flex flex-col gap-3 rounded-xl border border-line p-4">
      <legend className="px-1 text-sm font-medium">Roles</legend>
      <p className="text-xs text-muted">Everyone can raise their own tickets. Staff roles add access to other people's tickets - grant them only with approval.</p>
      {(['hr', 'finance', 'admin'] as Role[]).map((r) => (
        <label key={r} className="flex items-center gap-3 text-sm"><Checkbox checked={has(r)} onCheckedChange={(v) => toggle(r, v === true)} />{ROLE_LABELS[r]}</label>
      ))}
      {has('hr') && (
        <div className="ml-7 flex flex-col gap-2">
          <p className="text-xs font-medium">HR location scope</p>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={hrAll} onCheckedChange={(v) => onChange([...value.filter((x) => x.role !== 'hr'), ...(v ? [{ role: 'hr' as Role, locationId: null }] : [])])} />All locations</label>
          {!hrAll && meta.data?.locations.map((l) => (
            <label key={l.id} className="flex items-center gap-2 text-sm">
              <Checkbox checked={hrRows.some((x) => x.locationId === l.id)} onCheckedChange={(v) => onChange(v ? [...value, { role: 'hr', locationId: l.id }] : value.filter((x) => !(x.role === 'hr' && x.locationId === l.id)))} />{l.name}
            </label>
          ))}
          {!hrAll && hrRows.every((x) => x.locationId === null) && hrRows.length === 0 && <p className="text-xs text-amber-700">Choose at least one location.</p>}
        </div>
      )}
    </fieldset>
  );
}

function UserDialog({ user, onClose }: { user: UserRow | 'new'; onClose: () => void }) {
  const qc = useQueryClient();
  const meta = useMeta();
  const isNew = user === 'new';
  const u = isNew ? null : user;
  const [v, setV] = useState({
    email: u?.email ?? '', name: u?.name ?? '', employeeCode: u?.employeeCode ?? '', locationId: u?.locationId ? String(u.locationId) : '', departmentId: u?.departmentId ? String(u.departmentId) : '',
    designation: u?.designation ?? '', employmentStatus: u?.employmentStatus ?? 'active', active: (u?.status ?? 'active') === 'active',
    roles: (u?.roles ?? []).filter((r) => r.role !== 'employee') as { role: Role; locationId: number | null }[],
  });
  const m = useMutation({
    mutationFn: () => {
      const profile = { employeeCode: v.employeeCode.trim(), locationId: v.locationId ? Number(v.locationId) : null, departmentId: v.departmentId ? Number(v.departmentId) : null, designation: v.designation, roles: v.roles };
      return isNew ? post('/api/admin/users', { email: v.email, name: v.name, ...profile })
        : patch(`/api/admin/users/${u!.id}`, { name: v.name, status: v.active ? 'active' : 'revoked', employmentStatus: v.employmentStatus, ...profile });
    },
    onSuccess: () => { toast.success(isNew ? 'Person added' : 'Saved. Their open sessions were signed out where access changed.'); qc.invalidateQueries({ queryKey: ['admin-users'] }); onClose(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const [confirmRemove, setConfirmRemove] = useState(false);
  const access = useMutation({
    mutationFn: (status: 'active' | 'revoked') => patch(`/api/admin/users/${u!.id}`, { status }),
    onSuccess: (_r, status) => {
      toast.success(status === 'revoked' ? `${u!.name} can no longer sign in. They were signed out everywhere.` : `${u!.name} can sign in again.`);
      ['admin-users', 'records-summary', 'go-live'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={isNew ? 'Add a person' : u!.name} description={isNew ? 'Use their company Google Workspace email.' : u!.email} wide>
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {isNew && <Field label="Work email" required>{(a) => <Input {...a} type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />}</Field>}
            <Field label="Name" required>{(a) => <Input {...a} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={120} />}</Field>
            <Field label="Employee ID" optional>{(a) => <Input {...a} value={v.employeeCode} onChange={(e) => setV({ ...v, employeeCode: e.target.value })} maxLength={40} />}</Field>
            <Field label="Location">{(a) => <Select {...a} value={v.locationId} onChange={(e) => setV({ ...v, locationId: e.target.value })}><option value="">-</option>{meta.data?.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>}</Field>
            <Field label="Department">{(a) => <Select {...a} value={v.departmentId} onChange={(e) => setV({ ...v, departmentId: e.target.value })}><option value="">-</option>{meta.data?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}</Field>
            <Field label="Designation" optional>{(a) => <Input {...a} value={v.designation} onChange={(e) => setV({ ...v, designation: e.target.value })} maxLength={120} />}</Field>
          </div>
          {!isNew && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Employment">{(a) => <Select {...a} value={v.employmentStatus} onChange={(e) => setV({ ...v, employmentStatus: e.target.value as 'active' | 'exited' })}><option value="active">Active</option><option value="exited">Exited (Full &amp; Final only)</option></Select>}</Field>
              <label className="flex items-center justify-between gap-3 self-end rounded-lg border border-line px-3 py-2 text-sm">Portal access<Switch checked={v.active} onCheckedChange={(x) => setV({ ...v, active: x })} /></label>
            </div>
          )}
          <RoleEditor value={v.roles} onChange={(roles) => setV({ ...v, roles })} />
          {!isNew && (
            <div className="flex flex-col gap-2 rounded-xl border border-line p-4 sm:flex-row sm:items-center">
              <p className="flex-1 text-sm">
                {u!.status === 'active'
                  ? <>Removing access signs {u!.name} out everywhere at once. Their tickets and history are kept.</>
                  : <>{u!.name} cannot sign in. Restoring access lets them sign in again with their company Google account.</>}
              </p>
              {u!.status === 'active'
                ? (confirmRemove
                  ? <Button type="button" variant="danger" size="sm" loading={access.isPending} onClick={() => access.mutate('revoked')}><UserMinus />Confirm: remove access</Button>
                  : <Button type="button" variant="outline" size="sm" onClick={() => setConfirmRemove(true)}><UserMinus />Remove access</Button>)
                : <Button type="button" variant="outline" size="sm" loading={access.isPending} onClick={() => access.mutate('active')}><UserRoundCheck />Restore access</Button>}
            </div>
          )}
          <DialogFooter><Button variant="outline" type="button" onClick={onClose}>Cancel</Button><Button type="submit" loading={m.isPending}>{isNew ? 'Add person' : 'Save changes'}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface BulkResult { added: number; reactivated: number; alreadyOnList: number; errors: { email: string; message: string }[] }

/** Paste a list of emails (from email, a spreadsheet or a document); only these people can sign in. */
function AddPeopleDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [result, setResult] = useState<BulkResult | null>(null);
  const parsed = useMemo(() => parsePeopleList(text), [text]);
  const m = useMutation({
    mutationFn: async () => {
      const total: BulkResult = { added: 0, reactivated: 0, alreadyOnList: 0, errors: [] };
      for (let i = 0; i < parsed.entries.length; i += 500) {
        const r = await post<BulkResult>('/api/admin/users/bulk-add', { entries: parsed.entries.slice(i, i + 500) });
        total.added += r.added; total.reactivated += r.reactivated; total.alreadyOnList += r.alreadyOnList; total.errors.push(...r.errors);
      }
      return total;
    },
    onSuccess: (r) => {
      setResult(r);
      ['admin-users', 'records-summary', 'go-live'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      if (r.added + r.reactivated > 0) toast.success(`${num(r.added + r.reactivated)} ${r.added + r.reactivated === 1 ? 'person' : 'people'} can now sign in`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent wide title="Add people to the access list" description="Only people on this list can sign in. Paste one person per line.">
        {result ? (
          <div className="flex flex-col gap-4 text-sm">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[['Added', result.added], ['Given access again', result.reactivated], ['Already on the list', result.alreadyOnList]].map(([l, n]) => (
                <div key={l as string} className="rounded-lg bg-surface-2 p-3"><p className="text-xs text-muted">{l}</p><p className="text-lg font-semibold tabular">{num(n as number)}</p></div>
              ))}
            </div>
            {result.errors.length > 0 && (
              <>
                <Callout tone="warning" title={`${result.errors.length} not added`}>Fix these and paste them again.</Callout>
                <TableWrap className="max-h-64 overflow-y-auto" tabIndex={0} role="region" aria-label="Emails not added"><Table><thead><tr><Th>Email</Th><Th>Reason</Th></tr></thead>
                  <tbody>{result.errors.slice(0, 300).map((e) => <tr key={e.email}><Td className="break-all">{e.email}</Td><Td>{e.message}</Td></tr>)}</tbody></Table></TableWrap>
              </>
            )}
            <p className="text-muted">New people get the Employee role. Give HR, Finance or admin roles by opening the person in the list.</p>
            <DialogFooter><Button variant="outline" onClick={() => { setResult(null); setText(''); }}>Add more</Button><Button onClick={onClose}>Done</Button></DialogFooter>
          </div>
        ) : (
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (parsed.entries.length) m.mutate(); }}>
            <Field label="Emails" hint="Any of: asha.rao@company.com · Asha Rao <asha.rao@company.com> · asha.rao@company.com, Asha Rao · two columns copied from a spreadsheet.">
              {(a) => <Textarea {...a} rows={9} className="font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} placeholder={'asha.rao@company.com\nRavi Kumar <ravi.kumar@company.com>'} />}
            </Field>
            <p role="status" className="text-sm text-muted">
              {parsed.entries.length ? `${num(parsed.entries.length)} ${parsed.entries.length === 1 ? 'person' : 'people'} found` : 'No email addresses yet'}
              {parsed.duplicates ? ` · ${parsed.duplicates} repeated ${parsed.duplicates === 1 ? 'address' : 'addresses'} ignored` : ''}
              {parsed.skipped.length ? ` · ${parsed.skipped.length} ${parsed.skipped.length === 1 ? 'line' : 'lines'} without an email skipped` : ''}
            </p>
            <p className="text-xs text-muted">Only company email addresses are accepted. If a name is not given, it is taken from the email and replaced by the Google account name at first sign-in. Every addition is recorded in the audit log.</p>
            <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={m.isPending} disabled={!parsed.entries.length}><ListPlus />Add {parsed.entries.length ? num(parsed.entries.length) : ''} to the access list</Button></DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AccessSummary() {
  const q = useQuery({ queryKey: ['records-summary'], queryFn: () => get<{ counts: { people: number; activePeople: number } }>('/api/admin/records/summary') });
  const c = q.data?.counts;
  return (
    <div className="flex flex-col gap-3">
      <Callout tone="brand" title="Only people on this list can sign in">
        A company Google account alone is not enough: the email must be on this list with access. Removing someone&apos;s access signs them out everywhere at once; their tickets and history are kept.
      </Callout>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="With access" value={c ? num(c.activePeople) : '-'} />
        <Stat label="Access removed" value={c ? num(c.people - c.activePeople) : '-'} />
        <Stat label="Total on the list" value={c ? num(c.people) : '-'} />
      </div>
    </div>
  );
}

export function PeoplePage() {
  const [f, setF] = useState({ q: '', role: '', status: '', employment: '', page: 1 });
  const [term, setTerm] = useState('');
  const [edit, setEdit] = useState<UserRow | 'new' | null>(null);
  const [adding, setAdding] = useState(false);
  const q = useQuery({ queryKey: ['admin-users', f], queryFn: () => get<{ total: number; page: number; pageSize: number; users: UserRow[] }>(`/api/admin/users${qs({ ...f, pageSize: 50 })}`), placeholderData: (p) => p });
  return (
    <div className="flex flex-col gap-4">
      <AccessSummary />
      <div className="flex flex-wrap items-center gap-2">
        <form className="relative min-w-60 flex-1" onSubmit={(e) => { e.preventDefault(); setF({ ...f, q: term, page: 1 }); }}>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <Input className="pl-9" placeholder="Search name, email or employee ID" aria-label="Search people" value={term} onChange={(e) => setTerm(e.target.value)} />
        </form>
        <Select className="w-auto" aria-label="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value, page: 1 })}><option value="">All roles</option><option value="hr">HR</option><option value="finance">Finance</option><option value="admin">Admin</option></Select>
        <Select className="w-auto" aria-label="Access" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value, page: 1 })}><option value="">Any access</option><option value="active">Active</option><option value="revoked">Revoked</option></Select>
        <Select className="w-auto" aria-label="Employment" value={f.employment} onChange={(e) => setF({ ...f, employment: e.target.value, page: 1 })}><option value="">Any employment</option><option value="active">Employed</option><option value="exited">Exited</option></Select>
        <Button variant="outline" onClick={() => setEdit('new')}><UserPlus />Add one person</Button>
        <Button onClick={() => setAdding(true)}><ListPlus />Add people by email</Button>
      </div>
      {q.error ? <ErrorState error={q.error} /> : !q.data ? <Skeleton className="h-96" /> : (
        <>
          <TableWrap>
            <Table>
              <thead><tr><Th>Person</Th><Th>Employee ID</Th><Th>Location</Th><Th>Roles</Th><Th>Access</Th><Th className="text-right">Last sign-in</Th></tr></thead>
              <tbody>
                {q.data.users.map((u) => (
                  <tr key={u.id} className="cursor-pointer hover:bg-surface-2/50" onClick={() => setEdit(u)}>
                    <Td><button type="button" className="text-left font-medium hover:underline" onClick={(e) => { e.stopPropagation(); setEdit(u); }}>{u.name}</button><span className="block text-xs text-muted">{u.email}</span></Td>
                    <Td className="font-mono text-xs">{u.employeeCode ?? '-'}</Td>
                    <Td>{u.location ?? '-'}</Td>
                    <Td><div className="flex flex-wrap gap-1">{u.roles.filter((r) => r.role !== 'employee').map((r, i) => <Badge key={i} tone={r.role === 'admin' ? 'violet' : r.role === 'hr' ? 'brand' : 'info'}>{r.role === 'hr' ? `HR${r.locationId ? ` · ${r.locationId}` : ' · all'}` : r.role === 'admin' ? 'Admin' : 'Finance'}</Badge>)}{u.roles.length === 0 && <span className="text-xs text-muted">Employee</span>}</div></Td>
                    <Td>{u.status === 'revoked' ? <Badge tone="danger">Revoked</Badge> : u.employmentStatus === 'exited' ? <Badge tone="warning">Exited</Badge> : <Badge tone="success">Active</Badge>}</Td>
                    <Td className="text-right text-xs text-muted">{u.lastLoginAt ? timeAgo(u.lastLoginAt) : 'Never'}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableWrap>
          <Pagination page={f.page} pageSize={50} total={q.data.total} onPage={(p) => setF({ ...f, page: p })} />
        </>
      )}
      {edit && <UserDialog user={edit} onClose={() => setEdit(null)} />}
      {adding && <AddPeopleDialog onClose={() => setAdding(false)} />}
    </div>
  );
}

interface ImportResult { dryRun: boolean; rows: number; valid: number; errors: { line: number; message: string }[]; create: number; update: number; unchanged: number; newDepartments: string[]; revoke: number; revokeSkippedBecauseOfErrors: boolean }
interface Combined extends ImportResult { parts: number; fileKey: string }

const emptyResult = (dryRun: boolean): ImportResult => ({ dryRun, rows: 0, valid: 0, errors: [], create: 0, update: 0, unchanged: 0, newDepartments: [], revoke: 0, revokeSkippedBecauseOfErrors: false });

export function RosterPage() {
  const qc = useQueryClient();
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [revoke, setRevoke] = useState(false);
  const [result, setResult] = useState<Combined | null>(null);
  const [progress, setProgress] = useState('');
  const [problem, setProblem] = useState('');
  const fileKey = `${csv.length}:${revoke}:${csv.slice(0, 200)}:${csv.slice(-200)}`;
  const reset = () => { setResult(null); setProblem(''); };

  // Any size of file: it is sent in parts of 500 rows. Every part is checked first;
  // nothing is imported unless the whole file is clean.
  const run = useMutation({
    mutationFn: async (dryRun: boolean): Promise<Combined> => {
      setProblem('');
      const split = splitRoster(csv, 500);
      if (split.missingColumns.length) throw new Error(`Missing column${split.missingColumns.length > 1 ? 's' : ''} ${split.missingColumns.map((c) => `"${c}"`).join(' and ')}. Download the template to see the expected columns.`);
      if (!split.rows) throw new Error('The file has no data rows.');
      if (split.rows > 10_000) throw new Error('A roster can have at most 10,000 people. Split the file by location and import each part.');
      const total = { ...emptyResult(dryRun), rows: split.rows };
      const flagged = new Set(split.errors.map((e) => e.line));
      const depts = new Set<string>();
      for (const [i, part] of split.parts.entries()) {
        setProgress(split.parts.length > 1 ? `${dryRun ? 'Checking' : 'Importing'} part ${i + 1} of ${split.parts.length}…` : dryRun ? 'Checking…' : 'Importing…');
        let r: ImportResult;
        try {
          r = await post<ImportResult>('/api/admin/roster/import', { csv: part.csv, dryRun, revokeMissing: false });
        } catch (e) {
          if (!dryRun && i > 0) setProblem(`Parts 1 to ${i} were imported; part ${i + 1} stopped with: ${errorMessage(e)} It is safe to run the import again - people already imported are simply updated.`);
          throw e;
        }
        total.valid += r.valid; total.create += r.create; total.update += r.update; total.unchanged += r.unchanged;
        r.newDepartments.forEach((d) => depts.add(d));
        total.errors.push(...r.errors.map((e) => ({ line: wholeFileLine(part, e.line), message: e.message })).filter((e) => !flagged.has(e.line)));
      }
      total.errors.push(...split.errors);
      total.errors.sort((a, b) => a.line - b.line);
      total.newDepartments = [...depts];
      if (revoke) {
        if (total.errors.length) total.revokeSkippedBecauseOfErrors = true;
        else if (dryRun) total.revoke = (await post<{ wouldRevoke: number }>('/api/admin/roster/revoke-missing', { emails: split.emails, dryRun: true })).wouldRevoke;
        else {
          setProgress('Removing access for people not in the file…');
          total.revoke = (await post<{ revoked: number }>('/api/admin/roster/revoke-missing', { emails: split.emails, confirm: 'REVOKE' })).revoked;
        }
      }
      return { ...total, parts: split.parts.length, fileKey };
    },
    onSuccess: (r) => {
      setResult(r);
      if (!r.dryRun) {
        toast.success(`Roster imported: ${num(r.create)} added, ${num(r.update)} updated${r.revoke ? `, ${num(r.revoke)} lost access` : ''}`);
        ['admin-users', 'records-summary', 'go-live'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      }
    },
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => setProgress(''),
  });
  const checked = result?.dryRun && result.fileKey === fileKey;
  return (
    <div className="flex flex-col gap-5">
      <Callout tone="info" title="How the roster works">
        The roster adds and updates people on the access list in bulk. Columns: <code>email, name, employee_id, location, department, designation, employment_status, exit_date</code>.
        Location accepts a code (BLR, HYD, BBSR, OTH) or a name. Files of any size are fine: large files are checked and imported in parts of 500 rows automatically.
        The file is read in your browser and only its rows are sent; the file itself is not stored.
      </Callout>
      <Card>
        <CardHeader className="flex-row items-center justify-between"><CardTitle>Upload a CSV</CardTitle><Button asChild variant="outline" size="sm"><a href="/api/admin/roster/template.csv" download><Download />Template</a></Button></CardHeader>
        <CardContent className="flex flex-col gap-4">
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-line px-6 py-8 text-center text-sm hover:border-brand/50">
            <Upload className="size-6 text-muted" aria-hidden />
            <span>{fileName || 'Choose a .csv file'}</span>
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; if (file.size > 10_000_000) { toast.error('File is larger than 10 MB'); return; } setFileName(file.name); setCsv(await file.text()); reset(); }} />
          </label>
          <details className="text-sm"><summary className="cursor-pointer text-muted">…or paste CSV text</summary><Textarea className="mt-2 font-mono text-xs" rows={6} value={csv} onChange={(e) => { setCsv(e.target.value); reset(); }} aria-label="CSV text" /></details>
          <label className="flex items-start gap-3 text-sm"><Checkbox checked={revoke} onCheckedChange={(v) => { setRevoke(v === true); reset(); }} className="mt-0.5" /><span>Remove access for people with access who are <strong>not</strong> in this file (admins are never removed). Use only with a complete roster of everyone who should have access.</span></label>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" disabled={!csv.trim() || run.isPending} loading={run.isPending && run.variables === true} onClick={() => run.mutate(true)}>Check file (dry run)</Button>
            <Button disabled={!checked || result!.errors.length > 0 || run.isPending} loading={run.isPending && run.variables === false} onClick={() => run.mutate(false)}><Plus />Import</Button>
            {progress && <span role="status" className="text-sm text-muted">{progress}</span>}
          </div>
          {problem && <Callout tone="danger">{problem}</Callout>}
        </CardContent>
      </Card>
      {result && (
        <Card>
          <CardHeader><CardTitle>{result.dryRun ? 'Dry run result' : 'Import complete'}{result.parts > 1 ? ` (${result.parts} parts)` : ''}</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {[['Rows', result.rows], [result.dryRun ? 'To add' : 'Added', result.create], [result.dryRun ? 'To update' : 'Updated', result.update], ['Unchanged', result.unchanged], [result.dryRun ? 'Would lose access' : 'Lost access', result.revoke]].map(([l, n]) => (
                <div key={l as string} className="rounded-lg bg-surface-2 p-3"><p className="text-xs text-muted">{l}</p><p className="text-lg font-semibold tabular">{num(n as number)}</p></div>
              ))}
            </div>
            {result.newDepartments.length > 0 && <p>New departments will be created: {result.newDepartments.join(', ')}</p>}
            {result.revokeSkippedBecauseOfErrors && <Callout tone="warning">Removing access was skipped because the file has errors.</Callout>}
            {result.errors.length > 0 ? (
              <>
                <Callout tone="danger" title={`${num(result.errors.length)} row(s) need fixing before import`} />
                <TableWrap tabIndex={0} role="region" aria-label="Rows that need fixing"><Table><thead><tr><Th>Line</Th><Th>Problem</Th></tr></thead><tbody>{result.errors.slice(0, 300).map((e, i) => <tr key={`${e.line}-${i}`}><Td className="tabular">{e.line}</Td><Td>{e.message}</Td></tr>)}</tbody></Table></TableWrap>
                {result.errors.length > 300 && <p className="text-xs text-muted">Showing the first 300.</p>}
              </>
            ) : result.dryRun && <Callout tone="success">No problems found. Select Import to apply.</Callout>}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
