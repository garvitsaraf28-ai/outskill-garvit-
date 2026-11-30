import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, Search, Upload, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ROLE_LABELS, type Role } from '@shared/constants';
import {
  Badge, Button, Callout, Card, CardContent, CardHeader, CardTitle, Checkbox, Dialog, DialogContent, DialogFooter, ErrorState, Field, Input, Pagination, Select, Skeleton, Switch, Table, TableWrap, Td, Textarea, Th,
} from '@/components/ui';
import { errorMessage, get, patch, post, qs } from '@/lib/api';
import { timeAgo } from '@/lib/utils';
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
          <DialogFooter><Button variant="outline" type="button" onClick={onClose}>Cancel</Button><Button type="submit" loading={m.isPending}>{isNew ? 'Add person' : 'Save changes'}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function PeoplePage() {
  const [f, setF] = useState({ q: '', role: '', status: '', employment: '', page: 1 });
  const [term, setTerm] = useState('');
  const [edit, setEdit] = useState<UserRow | 'new' | null>(null);
  const q = useQuery({ queryKey: ['admin-users', f], queryFn: () => get<{ total: number; page: number; pageSize: number; users: UserRow[] }>(`/api/admin/users${qs({ ...f, pageSize: 50 })}`), placeholderData: (p) => p });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <form className="relative min-w-60 flex-1" onSubmit={(e) => { e.preventDefault(); setF({ ...f, q: term, page: 1 }); }}>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <Input className="pl-9" placeholder="Search name, email or employee ID" aria-label="Search people" value={term} onChange={(e) => setTerm(e.target.value)} />
        </form>
        <Select className="w-auto" aria-label="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value, page: 1 })}><option value="">All roles</option><option value="hr">HR</option><option value="finance">Finance</option><option value="admin">Admin</option></Select>
        <Select className="w-auto" aria-label="Access" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value, page: 1 })}><option value="">Any access</option><option value="active">Active</option><option value="revoked">Revoked</option></Select>
        <Select className="w-auto" aria-label="Employment" value={f.employment} onChange={(e) => setF({ ...f, employment: e.target.value, page: 1 })}><option value="">Any employment</option><option value="active">Employed</option><option value="exited">Exited</option></Select>
        <Button onClick={() => setEdit('new')}><UserPlus />Add person</Button>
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
    </div>
  );
}

interface ImportResult { dryRun: boolean; rows: number; valid: number; errors: { line: number; message: string }[]; create: number; update: number; unchanged: number; newDepartments: string[]; revoke: number; revokeSkippedBecauseOfErrors: boolean; preview: { line: number; action: string; email: string }[] }

export function RosterPage() {
  const qc = useQueryClient();
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [revoke, setRevoke] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const run = useMutation({
    mutationFn: (dryRun: boolean) => post<ImportResult>('/api/admin/roster/import', { csv, dryRun, revokeMissing: revoke }),
    onSuccess: (r) => { setResult(r); if (!r.dryRun) { toast.success(`Roster imported: ${r.create} added, ${r.update} updated${r.revoke ? `, ${r.revoke} revoked` : ''}`); qc.invalidateQueries({ queryKey: ['admin-users'] }); } },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div className="flex flex-col gap-5">
      <Callout tone="info" title="How the roster works">
        Only people on the roster (with an allowed company email domain) can sign in. Columns: <code>email, name, employee_id, location, department, designation, employment_status, exit_date</code>. Location accepts a code (BLR, HYD, BBSR, OTH) or a name. The file is read in your browser and sent once for processing - it is not stored.
      </Callout>
      <Card>
        <CardHeader className="flex-row items-center justify-between"><CardTitle>Upload a CSV</CardTitle><Button asChild variant="outline" size="sm"><a href="/api/admin/roster/template.csv" download><Download />Template</a></Button></CardHeader>
        <CardContent className="flex flex-col gap-4">
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-line px-6 py-8 text-center text-sm hover:border-brand/50">
            <Upload className="size-6 text-muted" aria-hidden />
            <span>{fileName || 'Choose a .csv file'}</span>
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; if (file.size > 2_000_000) { toast.error('File is larger than 2 MB'); return; } setFileName(file.name); setCsv(await file.text()); setResult(null); }} />
          </label>
          <details className="text-sm"><summary className="cursor-pointer text-muted">…or paste CSV text</summary><Textarea className="mt-2 font-mono text-xs" rows={6} value={csv} onChange={(e) => { setCsv(e.target.value); setResult(null); }} aria-label="CSV text" /></details>
          <label className="flex items-start gap-3 text-sm"><Checkbox checked={revoke} onCheckedChange={(v) => setRevoke(v === true)} className="mt-0.5" /><span>Revoke access for active people <strong>not</strong> in this file (admins are never revoked). Use only with a complete roster.</span></label>
          <div className="flex gap-2">
            <Button variant="outline" disabled={!csv.trim()} loading={run.isPending && run.variables === true} onClick={() => run.mutate(true)}>Check file (dry run)</Button>
            <Button disabled={!result?.dryRun || result.errors.length > 0} loading={run.isPending && run.variables === false} onClick={() => run.mutate(false)}><Plus />Import</Button>
          </div>
        </CardContent>
      </Card>
      {result && (
        <Card>
          <CardHeader><CardTitle>{result.dryRun ? 'Dry run result' : 'Import complete'}</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {[['Rows', result.rows], ['To add', result.create], ['To update', result.update], ['Unchanged', result.unchanged], ['To revoke', result.revoke]].map(([l, n]) => (
                <div key={l as string} className="rounded-lg bg-surface-2 p-3"><p className="text-xs text-muted">{l}</p><p className="text-lg font-semibold tabular">{n}</p></div>
              ))}
            </div>
            {result.newDepartments.length > 0 && <p>New departments will be created: {result.newDepartments.join(', ')}</p>}
            {result.revokeSkippedBecauseOfErrors && <Callout tone="warning">Revocation was skipped because the file has errors.</Callout>}
            {result.errors.length > 0 ? (
              <>
                <Callout tone="danger" title={`${result.errors.length} row(s) need fixing before import`} />
                <TableWrap><Table><thead><tr><Th>Line</Th><Th>Problem</Th></tr></thead><tbody>{result.errors.slice(0, 200).map((e) => <tr key={e.line}><Td className="tabular">{e.line}</Td><Td>{e.message}</Td></tr>)}</tbody></Table></TableWrap>
              </>
            ) : result.dryRun && <Callout tone="success">No problems found. Select Import to apply.</Callout>}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
