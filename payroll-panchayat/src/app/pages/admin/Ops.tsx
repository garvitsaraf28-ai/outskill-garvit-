import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Eye, FilePlus2, KeyRound, Pencil, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { addDays, isoDateIST, monthLabel } from '@shared/dates';
import { Markdown } from '@/components/domain';
import { Badge, Button, Callout, Card, CardContent, CardHeader, CardTitle, Dialog, DialogContent, DialogFooter, EmptyState, ErrorState, Field, Input, Select, Skeleton, Table, TableWrap, Td, Textarea, Th } from '@/components/ui';
import { errorMessage, get, patch, post, put, qs } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDateTime, timeAgo } from '@/lib/utils';
import { useMeta } from '../employee/Home';

// ------------------------------------------------------------------ knowledge base

interface KbRow { id: number; slug: string; title: string; status: string; categoryId: number | null; updatedAt: number; approvedAt: number | null; updatedBy: string | null; approvedBy: string | null }

export function KbPage() {
  const q = useQuery({ queryKey: ['admin-kb'], queryFn: () => get<{ articles: KbRow[] }>('/api/admin/kb') });
  const meta = useMeta();
  const { user } = useSession();
  return (
    <div className="flex flex-col gap-4">
      <Callout tone="warning" title="Drafts are not policy">The starter articles describe how the portal works and what to check - they deliberately avoid stating Outskill payroll policies or statutory rates. People &amp; Culture must review each article; only an admin can publish.{!user.isAdmin && ' You can edit drafts.'}</Callout>
      <div className="flex justify-end"><Button asChild><Link to="/admin/kb/new"><FilePlus2 />New article</Link></Button></div>
      {q.error ? <ErrorState error={q.error} /> : !q.data ? <Skeleton className="h-96" /> : (
        <TableWrap><Table>
          <thead><tr><Th>Article</Th><Th>Category</Th><Th>Status</Th><Th className="text-right">Updated</Th></tr></thead>
          <tbody>{q.data.articles.map((a) => (
            <tr key={a.id} className="hover:bg-surface-2/50">
              <Td><Link to={`/admin/kb/${a.id}`} className="font-medium hover:underline">{a.title}</Link><span className="block font-mono text-xs text-muted">/help/{a.slug}</span></Td>
              <Td>{meta.data?.categories.find((c) => c.id === a.categoryId)?.name ?? 'General'}</Td>
              <Td>{a.status === 'published' ? <Badge tone="success">Published{a.approvedBy ? ` · ${a.approvedBy}` : ''}</Badge> : <Badge tone="warning">Draft</Badge>}</Td>
              <Td className="text-right text-xs text-muted">{timeAgo(a.updatedAt)}{a.updatedBy ? ` · ${a.updatedBy}` : ''}</Td>
            </tr>
          ))}</tbody>
        </Table></TableWrap>
      )}
    </div>
  );
}

export function KbEditor() {
  const { id } = useParams();
  const isNew = id === 'new';
  const nav = useNavigate();
  const qc = useQueryClient();
  const { user } = useSession();
  const meta = useMeta();
  const q = useQuery({ queryKey: ['admin-kb', id], queryFn: () => get<{ article: { title: string; slug: string; body: string; category_id: number | null; status: string } }>(`/api/admin/kb/${id}`), enabled: !isNew });
  const [v, setV] = useState({ title: '', slug: '', body: '', categoryId: '', status: 'draft' });
  const [preview, setPreview] = useState(false);
  useEffect(() => { if (q.data) { const a = q.data.article; setV({ title: a.title, slug: a.slug, body: a.body, categoryId: a.category_id ? String(a.category_id) : '', status: a.status }); } }, [q.data]);
  const save = useMutation({
    mutationFn: (status: string) => {
      const body = { title: v.title, slug: v.slug, body: v.body, categoryId: v.categoryId ? Number(v.categoryId) : null, status };
      return isNew ? post<{ id: number }>('/api/admin/kb', body) : patch(`/api/admin/kb/${id}`, body);
    },
    onSuccess: (_r, status) => { toast.success(status === 'published' ? 'Published' : 'Saved as draft'); qc.invalidateQueries({ queryKey: ['admin-kb'] }); qc.invalidateQueries({ queryKey: ['kb'] }); nav('/admin/kb'); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!isNew && q.error) return <ErrorState error={q.error} />;
  if (!isNew && !q.data) return <Skeleton className="h-96" />;
  const lockedPublished = v.status === 'published' && !user.isAdmin;
  return (
    <div className="flex flex-col gap-4">
      <Link to="/admin/kb" className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" />Knowledge base</Link>
      {lockedPublished && <Callout tone="info">This article is published. Ask an admin to change it.</Callout>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Title" required>{(a) => <Input {...a} value={v.title} disabled={lockedPublished} onChange={(e) => setV({ ...v, title: e.target.value, slug: isNew ? e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) : v.slug })} maxLength={160} />}</Field>
        <Field label="Link name" required hint="Lowercase words joined by hyphens">{(a) => <Input {...a} className="font-mono" value={v.slug} disabled={lockedPublished} onChange={(e) => setV({ ...v, slug: e.target.value })} maxLength={80} />}</Field>
        <Field label="Category" optional>{(a) => <Select {...a} value={v.categoryId} disabled={lockedPublished} onChange={(e) => setV({ ...v, categoryId: e.target.value })}><option value="">General</option>{meta.data?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}</Field>
      </div>
      <div className="flex items-center justify-between"><span className="text-sm font-medium">Body (Markdown)</span><Button variant="ghost" size="sm" onClick={() => setPreview(!preview)}>{preview ? <><Pencil />Edit</> : <><Eye />Preview</>}</Button></div>
      {preview ? <Card><CardContent className="pt-5"><Markdown>{v.body}</Markdown></CardContent></Card>
        : <Textarea aria-label="Body" rows={18} className="font-mono text-[13px]" value={v.body} disabled={lockedPublished} onChange={(e) => setV({ ...v, body: e.target.value })} maxLength={30000} />}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={lockedPublished || !v.title || !v.slug || !v.body} loading={save.isPending && save.variables === 'draft'} onClick={() => save.mutate('draft')}>Save as draft{v.status === 'published' ? ' (unpublish)' : ''}</Button>
        {user.isAdmin && <Button disabled={!v.title || !v.slug || !v.body} loading={save.isPending && save.variables === 'published'} onClick={() => { if (window.confirm('Publish this article to all employees? Confirm that People & Culture has approved the content.')) save.mutate('published'); }}>Approve and publish</Button>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ former employees

interface Grant { id: number; personalEmail: string; expiresOn: string; createdAt: number; revokedAt: number | null; employeeUserId: string; employeeName: string; employeeCode: string | null; grantedBy: string | null }

export function FormerAccessPage() {
  const qc = useQueryClient();
  const grants = useQuery({ queryKey: ['grants'], queryFn: () => get<{ grants: Grant[] }>('/api/admin/former-access') });
  const exited = useQuery({ queryKey: ['exited'], queryFn: () => get<{ employees: { id: string; name: string; employeeCode: string | null; exitDate: string | null }[] }>('/api/admin/exited-employees') });
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ employeeUserId: '', personalEmail: '', expiresOn: addDays(isoDateIST(Date.now()), 60) });
  const create = useMutation({
    mutationFn: () => post('/api/admin/former-access', v),
    onSuccess: () => { toast.success('Access granted'); setOpen(false); setV({ ...v, employeeUserId: '', personalEmail: '' }); qc.invalidateQueries({ queryKey: ['grants'] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const revoke = useMutation({ mutationFn: (id: number) => post(`/api/admin/former-access/${id}/revoke`), onSuccess: () => { toast.success('Access revoked'); qc.invalidateQueries({ queryKey: ['grants'] }); }, onError: (e) => toast.error(errorMessage(e)) });
  const today = isoDateIST(Date.now());
  return (
    <div className="flex flex-col gap-4">
      <Callout tone="info" title="Full &amp; Final access for people who have left">
        A former employee signs in with the exact personal Google account you register here, for a limited time, and can only see and raise Full &amp; Final Settlement tickets. There is no anonymous or link-based access.
      </Callout>
      <div className="flex justify-end"><Button onClick={() => setOpen(true)}><KeyRound />Grant access</Button></div>
      {grants.error ? <ErrorState error={grants.error} /> : !grants.data ? <Skeleton className="h-64" /> : grants.data.grants.length === 0 ? <EmptyState title="No access grants yet" /> : (
        <TableWrap><Table>
          <thead><tr><Th>Former employee</Th><Th>Personal email</Th><Th>Expires</Th><Th>Status</Th><Th /></tr></thead>
          <tbody>{grants.data.grants.map((g) => {
            const active = !g.revokedAt && g.expiresOn >= today;
            return (
              <tr key={g.id}>
                <Td>{g.employeeName}<span className="block text-xs text-muted">{g.employeeCode ?? ''}{g.grantedBy ? ` · granted by ${g.grantedBy}` : ''}</span></Td>
                <Td className="font-mono text-xs">{g.personalEmail}</Td>
                <Td>{formatDate(g.expiresOn)}</Td>
                <Td>{g.revokedAt ? <Badge tone="danger">Revoked</Badge> : active ? <Badge tone="success">Active</Badge> : <Badge>Expired</Badge>}</Td>
                <Td className="text-right">{active && <Button variant="ghost" size="sm" onClick={() => revoke.mutate(g.id)} loading={revoke.isPending && revoke.variables === g.id}>Revoke</Button>}</Td>
              </tr>
            );
          })}</tbody>
        </Table></TableWrap>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Grant Full & Final access" description="Only people marked as exited on the roster can be chosen.">
          <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <Field label="Former employee" required>{(a) => <Select {...a} value={v.employeeUserId} onChange={(e) => setV({ ...v, employeeUserId: e.target.value })}><option value="">Choose…</option>{exited.data?.employees.map((x) => <option key={x.id} value={x.id}>{x.name}{x.employeeCode ? ` (${x.employeeCode})` : ''}{x.exitDate ? ` - exited ${formatDate(x.exitDate)}` : ''}</option>)}</Select>}</Field>
            <Field label="Personal Google email" required hint="Must be exactly the account they will sign in with. Not a company address.">{(a) => <Input {...a} type="email" value={v.personalEmail} onChange={(e) => setV({ ...v, personalEmail: e.target.value })} />}</Field>
            <Field label="Access until" required hint="Up to 180 days.">{(a) => <Input {...a} type="date" value={v.expiresOn} min={today} onChange={(e) => setV({ ...v, expiresOn: e.target.value })} />}</Field>
            <DialogFooter><Button type="submit" disabled={!v.employeeUserId || !v.personalEmail} loading={create.isPending}>Grant access</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ------------------------------------------------------------------ payroll cycles

interface Cycle { payrollMonth: string; cycleStart: string; cycleEnd: string; salaryCreditDate: string | null; employeesProcessed: number | null; notes: string; tickets: number }

export function CyclesPage() {
  const qc = useQueryClient();
  const { user } = useSession();
  const meta = useMeta();
  const q = useQuery({ queryKey: ['cycles'], queryFn: () => get<{ cycles: Cycle[] }>('/api/admin/payroll-cycles') });
  const [edit, setEdit] = useState<{ month: string; heads: string; credit: string; notes: string } | null>(null);
  const save = useMutation({
    mutationFn: () => put(`/api/admin/payroll-cycles/${edit!.month}`, { employeesProcessed: edit!.heads === '' ? null : Number(edit!.heads), salaryCreditDate: edit!.credit || null, notes: edit!.notes }),
    onSuccess: () => { toast.success('Saved'); setEdit(null); qc.invalidateQueries({ queryKey: ['cycles'] }); qc.invalidateQueries({ queryKey: ['insights'] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const canEdit = user.isAdmin || user.isFinance;
  const months = meta.data?.payrollMonths.slice(0, 13).map((m) => m.value) ?? [];
  const rows = [...new Set([...months, ...(q.data?.cycles.map((c) => c.payrollMonth) ?? [])])].sort().reverse();
  return (
    <div className="flex flex-col gap-4">
      <Callout tone="info" title="Why headcount matters">Tickets per 100 employees and the confirmed error rate need the number of employees processed in each payroll run. Until it is entered, those figures show as unavailable - they are never estimated.</Callout>
      {q.error ? <ErrorState error={q.error} /> : !q.data ? <Skeleton className="h-96" /> : (
        <TableWrap><Table>
          <thead><tr><Th>Payroll month</Th><Th>Cycle</Th><Th>Salary credited</Th><Th className="text-right">Employees processed</Th><Th className="text-right">Tickets</Th><Th /></tr></thead>
          <tbody>{rows.map((m) => {
            const c = q.data.cycles.find((x) => x.payrollMonth === m);
            return (
              <tr key={m}>
                <Td className="font-medium">{monthLabel(m)}</Td>
                <Td className="whitespace-nowrap text-muted">{meta.data?.payrollMonths.find((x) => x.value === m)?.cycle ?? (c ? `${formatDate(c.cycleStart)} - ${formatDate(c.cycleEnd)}` : '')}</Td>
                <Td>{c?.salaryCreditDate ? formatDate(c.salaryCreditDate) : <span className="text-muted">-</span>}</Td>
                <Td className="text-right tabular">{c?.employeesProcessed ?? <Badge tone="warning">Not entered</Badge>}</Td>
                <Td className="text-right tabular">{c?.tickets ?? 0}</Td>
                <Td className="text-right">{canEdit && <Button variant="ghost" size="sm" onClick={() => setEdit({ month: m, heads: c?.employeesProcessed?.toString() ?? '', credit: c?.salaryCreditDate ?? '', notes: c?.notes ?? '' })}><Pencil />Edit</Button>}</Td>
              </tr>
            );
          })}</tbody>
        </Table></TableWrap>
      )}
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        {edit && (
          <DialogContent title={`${monthLabel(edit.month)} payroll`} description="Enter the figures from the payroll register.">
            <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
              <Field label="Employees processed" hint="Leave empty if not known yet.">{(a) => <Input {...a} type="number" min={0} value={edit.heads} onChange={(e) => setEdit({ ...edit, heads: e.target.value })} />}</Field>
              <Field label="Salary credit date" optional>{(a) => <Input {...a} type="date" value={edit.credit} onChange={(e) => setEdit({ ...edit, credit: e.target.value })} />}</Field>
              <Field label="Notes" optional>{(a) => <Input {...a} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} maxLength={500} />}</Field>
              <DialogFooter><Button type="submit" loading={save.isPending}>Save</Button></DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

// ------------------------------------------------------------------ audit log

interface AuditEntry { id: number; actorEmail: string | null; action: string; entityType: string; entityId: string | null; details: Record<string, unknown>; createdAt: number }

export function AuditPage() {
  const [f, setF] = useState({ action: '', actor: '', page: 1 });
  const [draft, setDraft] = useState({ action: '', actor: '' });
  const q = useQuery({ queryKey: ['audit', f], queryFn: () => get<{ hasMore: boolean; entries: AuditEntry[] }>(`/api/admin/audit${qs(f)}`), placeholderData: (p) => p });
  return (
    <div className="flex flex-col gap-4">
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setF({ ...draft, page: 1 }); }}>
        <Input className="w-56" aria-label="Action starts with" placeholder="Action, e.g. ticket. or export." value={draft.action} onChange={(e) => setDraft({ ...draft, action: e.target.value })} />
        <Input className="w-64" aria-label="Actor email" placeholder="Actor email" value={draft.actor} onChange={(e) => setDraft({ ...draft, actor: e.target.value })} />
        <Button type="submit" variant="outline">Filter</Button>
      </form>
      {q.error ? <ErrorState error={q.error} /> : !q.data ? <Skeleton className="h-96" /> : (
        <>
          <TableWrap><Table>
            <thead><tr><Th>When</Th><Th>Who</Th><Th>Action</Th><Th>Record</Th><Th>Details</Th></tr></thead>
            <tbody>{q.data.entries.map((e) => (
              <tr key={e.id}>
                <Td className="whitespace-nowrap text-xs">{formatDateTime(e.createdAt)}</Td>
                <Td className="text-xs">{e.actorEmail ?? 'System'}</Td>
                <Td><Badge>{e.action}</Badge></Td>
                <Td className="font-mono text-[11px] text-muted">{e.entityType}{e.entityId ? ` · ${e.entityId.slice(0, 8)}` : ''}</Td>
                <Td className="max-w-80 truncate font-mono text-[11px] text-muted" title={JSON.stringify(e.details)}>{JSON.stringify(e.details)}</Td>
              </tr>
            ))}</tbody>
          </Table></TableWrap>
          <div className="flex justify-between">
            <Button variant="outline" size="sm" disabled={f.page <= 1} onClick={() => setF({ ...f, page: f.page - 1 })}>Newer</Button>
            <Button variant="outline" size="sm" disabled={!q.data.hasMore} onClick={() => setF({ ...f, page: f.page + 1 })}>Older</Button>
          </div>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ retention

export function RetentionPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['retention'], queryFn: () => get<{ retentionMonths: number; cutoff: number; count: number; oldest: number | null }>('/api/admin/retention') });
  const [confirm, setConfirm] = useState('');
  const [open, setOpen] = useState(false);
  const purge = useMutation({
    mutationFn: () => post<{ purged: number; remaining: number }>('/api/admin/retention/purge', { confirm }),
    onSuccess: (r) => { toast.success(`${r.purged} tickets deleted${r.remaining ? `, ${r.remaining} remaining - run again` : ''}`); setOpen(false); setConfirm(''); qc.invalidateQueries({ queryKey: ['retention'] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (q.error) return <ErrorState error={q.error} />;
  if (!q.data) return <Skeleton className="h-64" />;
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader><CardTitle>Retention</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <p>Closed, cancelled and duplicate tickets older than <strong>{q.data.retentionMonths} months</strong> (closed before {formatDate(q.data.cutoff)}) are eligible for deletion. Change the period in Settings after People &amp; Culture and legal agree on it.</p>
          <p className="text-lg font-semibold">{q.data.count} ticket{q.data.count === 1 ? '' : 's'} eligible</p>
          <Callout tone="warning" icon={<ShieldAlert />}>Deletion is permanent and removes the ticket's comments, history, corrections and feedback. Take a database backup first (see BACKUP_RECOVERY.md). Audit entries are kept.</Callout>
          <Button variant="danger" className="self-start" disabled={!q.data.count} onClick={() => setOpen(true)}>Delete eligible tickets…</Button>
        </CardContent>
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Permanently delete old tickets?" description={`Up to 500 of ${q.data.count} eligible tickets are deleted per run.`}>
          <Field label='Type PURGE to confirm'>{(a) => <Input {...a} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />}</Field>
          <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button variant="danger" disabled={confirm !== 'PURGE'} loading={purge.isPending} onClick={() => purge.mutate()}>Delete permanently</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
