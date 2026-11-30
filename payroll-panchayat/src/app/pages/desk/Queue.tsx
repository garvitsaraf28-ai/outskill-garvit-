import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, Columns3, Download, Filter, List, Save, Search, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { PRIORITIES, STATUS_GROUP, STATUS_LABELS, STATUSES, type Status } from '@shared/constants';
import { PriorityBadge, SlaPill, StatusBadge } from '@/components/domain';
import {
  Badge, Button, Checkbox, Dialog, DialogContent, DialogFooter, EmptyState, ErrorState, Field, Input, PageHeader, Pagination, Select, Skeleton, Table, TableWrap, Td, Th,
} from '@/components/ui';
import { del, errorMessage, get, post, qs } from '@/lib/api';
import { downloadPagedCsv, todayIST } from '@/lib/download';
import { useSession } from '@/lib/session';
import { cn, timeAgo } from '@/lib/utils';
import { useMeta } from '../employee/Home';
import { headlineSla, useAssignees, type QueueRow } from './shared';

const VIEWS: [string, string][] = [
  ['open', 'All open'], ['all', 'All tickets (incl. closed)'], ['mine', 'Assigned to me'], ['unassigned', 'Unassigned'], ['critical', 'Critical (P1)'], ['breached', 'SLA overdue'],
  ['awaiting_employee', 'Awaiting employee'], ['awaiting_finance', 'Awaiting Finance'], ['adjustments', 'Corrections pending'], ['resolved', 'Resolved'], ['closed', 'Closed / cancelled'],
];
const FILTER_KEYS = ['q', 'view', 'status', 'priority', 'location', 'category', 'owner', 'month', 'sla', 'sort'] as const;
const GROUPS: [string, string][] = [['new', 'New'], ['active', 'In progress'], ['waiting', 'Waiting'], ['resolution', 'Resolution'], ['done', 'Done']];

export default function DeskQueue() {
  const { user } = useSession();
  const qc = useQueryClient();
  const meta = useMeta();
  const assignees = useAssignees();
  const [params, setParams] = useSearchParams();
  const [layout, setLayout] = useState<'table' | 'board'>('table');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [saveOpen, setSaveOpen] = useState(false);
  const [viewName, setViewName] = useState('');
  const [bulkOwner, setBulkOwner] = useState('');
  const page = Number(params.get('page') ?? 1);
  const filters = Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) ?? ''])) as Record<(typeof FILTER_KEYS)[number], string>;
  if (!filters.view) filters.view = 'open'; // open tickets by default (cheaper and what the team works on)
  const pageSize = layout === 'board' ? 100 : 25;
  const query = qs({ ...filters, page, pageSize });
  const list = useQuery({ queryKey: ['desk-list', query], queryFn: () => get<{ rows: QueueRow[]; total: number; page: number; pageSize: number }>(`/api/desk/tickets${query}`), placeholderData: (p) => p });
  const views = useQuery({ queryKey: ['saved-views'], queryFn: () => get<{ views: { id: number; name: string; query: Record<string, string> }[] }>('/api/desk/views') });
  const canBulk = user.isHr || user.isAdmin;

  const setFilter = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v); else n.delete(k);
    n.delete('page');
    setParams(n);
    setSelected(new Set());
  };
  const active = FILTER_KEYS.filter((k) => filters[k] && k !== 'sort' && k !== 'q' && !(k === 'view' && filters.view === 'open')).length + (filters.q ? 1 : 0);

  const bulk = useMutation({
    mutationFn: (body: { action: 'assign' | 'status'; to?: string; ownerId?: string | null }) => post<{ results: { id: string; ok: boolean; error?: string }[] }>('/api/desk/tickets/bulk', { ids: [...selected], ...body }),
    onSuccess: (r) => {
      const ok = r.results.filter((x) => x.ok).length;
      const failed = r.results.filter((x) => !x.ok);
      if (ok) toast.success(`${ok} ticket${ok === 1 ? '' : 's'} updated`);
      if (failed.length) toast.warning(`${failed.length} not updated: ${[...new Set(failed.map((f) => f.error))].join(' ')}`);
      setSelected(new Set());
      qc.invalidateQueries({ queryKey: ['desk-list'] });
      qc.invalidateQueries({ queryKey: ['desk-summary'] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const saveView = useMutation({
    mutationFn: () => post('/api/desk/views', { name: viewName, query: Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) }),
    onSuccess: () => { toast.success('View saved'); setSaveOpen(false); setViewName(''); qc.invalidateQueries({ queryKey: ['saved-views'] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const deleteView = useMutation({ mutationFn: (id: number) => del(`/api/desk/views/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ['saved-views'] }) });

  const rows = list.data?.rows ?? [];
  const allChecked = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  // Fetched 500 rows at a time and joined in the browser, so large exports never time out.
  const [exportProgress, setExportProgress] = useState<{ done: number; total: number } | null>(null);
  const exportCsv = useMutation({
    mutationFn: () => downloadPagedCsv(`/api/desk/export.csv${qs(filters)}`, `payroll-panchayat-tickets-${todayIST()}.csv`, (done, total) => setExportProgress({ done, total })),
    onSuccess: (n) => { toast.success(`Exported ${n} ticket${n === 1 ? '' : 's'}`); setExportProgress(null); },
    onError: (e) => { toast.error(errorMessage(e)); setExportProgress(null); },
  });
  const board = useMemo(() => GROUPS.map(([g, label]) => ({ g, label, rows: rows.filter((r) => STATUS_GROUP[r.status as Status] === g) })), [rows]);

  return (
    <div>
      <PageHeader eyebrow="Service desk" title="Ticket queue"
        actions={<>
          <div className="inline-flex rounded-lg border border-line bg-surface p-0.5" role="group" aria-label="Layout">
            <Button size="sm" variant={layout === 'table' ? 'secondary' : 'ghost'} onClick={() => setLayout('table')} aria-pressed={layout === 'table'}><List />Table</Button>
            <Button size="sm" variant={layout === 'board' ? 'secondary' : 'ghost'} onClick={() => setLayout('board')} aria-pressed={layout === 'board'}><Columns3 />Board</Button>
          </div>
          <Button variant="outline" size="sm" loading={exportCsv.isPending} onClick={() => exportCsv.mutate()}>{!exportCsv.isPending && <Download />}{exportProgress ? `Exporting ${exportProgress.done} of ${exportProgress.total}` : 'Export CSV'}</Button>
        </>}
      />

      <section aria-label="Filters" className="mb-4 flex flex-col gap-3 rounded-xl border border-line bg-surface p-3 shadow-card">
        <div className="flex flex-wrap items-center gap-2">
          <form className="relative min-w-56 flex-1" onSubmit={(e) => { e.preventDefault(); setFilter('q', search.trim()); }}>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <Input className="pl-9" placeholder="Search ticket ID, title, employee name or ID" aria-label="Search tickets" value={search} onChange={(e) => setSearch(e.target.value)} onBlur={() => search.trim() !== filters.q && setFilter('q', search.trim())} />
          </form>
          <Select className="w-auto" aria-label="View" value={filters.view} onChange={(e) => setFilter('view', e.target.value)}>
            {VIEWS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
          <Select className="w-auto" aria-label="Sort" value={filters.sort} onChange={(e) => setFilter('sort', e.target.value)}>
            <option value="">Newest first</option><option value="created_asc">Oldest first</option><option value="updated_desc">Recently updated</option><option value="priority">Priority</option><option value="due">Resolution due</option>
          </Select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Filter className="size-4 text-muted" aria-hidden />
          <Select className="h-9 w-auto text-[13px]" aria-label="Status" value={filters.status} onChange={(e) => setFilter('status', e.target.value)}>
            <option value="">Any status</option>{STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
          </Select>
          <Select className="h-9 w-auto text-[13px]" aria-label="Priority" value={filters.priority} onChange={(e) => setFilter('priority', e.target.value)}>
            <option value="">Any priority</option>{PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
          </Select>
          <Select className="h-9 w-auto text-[13px]" aria-label="SLA" value={filters.sla} onChange={(e) => setFilter('sla', e.target.value)}>
            <option value="">Any SLA state</option><option value="breached">Overdue</option><option value="at_risk">At risk</option><option value="on_track">On track</option><option value="paused">Paused</option>
          </Select>
          <Select className="h-9 w-auto text-[13px]" aria-label="Location" value={filters.location} onChange={(e) => setFilter('location', e.target.value)}>
            <option value="">All locations</option>{meta.data?.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </Select>
          <Select className="h-9 w-auto text-[13px]" aria-label="Category" value={filters.category} onChange={(e) => setFilter('category', e.target.value)}>
            <option value="">All categories</option>{meta.data?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select className="h-9 w-auto text-[13px]" aria-label="Owner" value={filters.owner} onChange={(e) => setFilter('owner', e.target.value)}>
            <option value="">Any owner</option><option value="me">Me</option><option value="none">Unassigned</option>{assignees.data?.users.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
          <Select className="h-9 w-auto text-[13px]" aria-label="Payroll month" value={filters.month} onChange={(e) => setFilter('month', e.target.value)}>
            <option value="">Any payroll month</option>{meta.data?.payrollMonths.slice(0, 13).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </Select>
          {active > 0 && <Button variant="ghost" size="sm" onClick={() => { setSearch(''); setParams({}); }}><X />Clear ({active})</Button>}
          <div className="ml-auto flex items-center gap-2">
            {views.data && views.data.views.length > 0 && (
              <Select className="h-9 w-auto text-[13px]" aria-label="Saved views" value="" onChange={(e) => { const v = views.data!.views.find((x) => String(x.id) === e.target.value); if (v) { setParams(new URLSearchParams(v.query)); setSearch(v.query.q ?? ''); } }}>
                <option value="">Saved views…</option>{views.data.views.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </Select>
            )}
            <Button variant="outline" size="sm" onClick={() => setSaveOpen(true)}><Save />Save view</Button>
          </div>
        </div>
      </section>

      {canBulk && selected.size > 0 && (
        <div className="sticky top-16 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-brand/30 bg-brand-soft p-2.5 text-sm shadow-card" role="region" aria-label="Bulk actions">
          <span className="px-2 font-medium">{selected.size} selected</span>
          <Button size="sm" variant="outline" onClick={() => bulk.mutate({ action: 'status', to: 'acknowledged' })} loading={bulk.isPending}>Acknowledge</Button>
          <Button size="sm" variant="outline" onClick={() => bulk.mutate({ action: 'status', to: 'under_review' })}>Move to Under Review</Button>
          <Button size="sm" variant="outline" onClick={() => bulk.mutate({ action: 'status', to: 'closed' })}>Close resolved</Button>
          <span className="mx-1 h-5 w-px bg-line" aria-hidden />
          <Select className="h-8 w-auto text-[13px]" aria-label="Assign to" value={bulkOwner} onChange={(e) => setBulkOwner(e.target.value)}>
            <option value="">Assign to…</option><option value="none">Unassign</option>{assignees.data?.users.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
          <Button size="sm" disabled={!bulkOwner} onClick={() => bulk.mutate({ action: 'assign', ownerId: bulkOwner === 'none' ? null : bulkOwner })}>Assign</Button>
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSelected(new Set())}>Clear selection</Button>
        </div>
      )}

      {list.error ? <ErrorState error={list.error} retry={() => list.refetch()} /> : !list.data ? <Skeleton className="h-96" /> : rows.length === 0 ? (
        <EmptyState title="No tickets match these filters">{active ? 'Try removing a filter.' : 'New tickets will appear here as employees raise them.'}</EmptyState>
      ) : layout === 'table' ? (
        <>
          <TableWrap>
            <Table>
              <thead>
                <tr>
                  {canBulk && <Th className="w-10"><Checkbox aria-label="Select all on this page" checked={allChecked} onCheckedChange={(v) => setSelected(v ? new Set(rows.map((r) => r.id)) : new Set())} /></Th>}
                  <Th>Ticket</Th><Th>Employee</Th><Th>Status</Th><Th>Priority</Th><Th>SLA</Th><Th>Owner</Th><Th className="text-right">Updated</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const s = headlineSla(r.sla);
                  return (
                    <tr key={r.id} className={cn('hover:bg-surface-2/50', selected.has(r.id) && 'bg-brand-soft/60')}>
                      {canBulk && <Td><Checkbox aria-label={`Select ${r.code}`} checked={selected.has(r.id)} onCheckedChange={() => toggle(r.id)} /></Td>}
                      <Td className="max-w-80">
                        <Link to={`/desk/tickets/${r.id}`} className="block font-medium hover:text-brand-text hover:underline">{r.title}</Link>
                        <span className="text-xs text-muted"><span className="font-mono">{r.code}</span> · {r.category}{r.adjustmentStatus ? ' · ' : ''}{r.adjustmentStatus && <Badge tone="warning" className="ml-0.5 py-0">Correction</Badge>}</span>
                      </Td>
                      <Td><span className="block">{r.employeeName}</span><span className="text-xs text-muted">{r.employeeCode} · {r.locationCode}</span></Td>
                      <Td><StatusBadge status={r.status} />{r.reopenedCount > 0 && <Badge tone="orange" className="ml-1">Reopened</Badge>}</Td>
                      <Td><PriorityBadge priority={r.priority} /></Td>
                      <Td><SlaPill state={s.state} dueAt={s.dueAt} label={s.label} /></Td>
                      <Td className="whitespace-nowrap">{r.owner?.name ?? <span className="text-muted">Unassigned</span>}</Td>
                      <Td className="whitespace-nowrap text-right text-xs text-muted">{timeAgo(r.updatedAt)}</Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </TableWrap>
          <div className="mt-3"><Pagination page={page} pageSize={pageSize} total={list.data.total} onPage={(p) => { const n = new URLSearchParams(params); n.set('page', String(p)); setParams(n); }} /></div>
        </>
      ) : (
        <div className="grid grid-cols-1 gap-3 overflow-x-auto pb-2 md:grid-cols-5">
          {board.map((col) => (
            <section key={col.g} aria-label={col.label} className="flex min-w-60 flex-col gap-2 rounded-xl bg-surface-2/70 p-2">
              <h2 className="flex items-center justify-between px-1.5 py-1 text-xs font-semibold uppercase tracking-wide text-muted">{col.label}<span>{col.rows.length}</span></h2>
              {col.rows.map((r) => {
                const s = headlineSla(r.sla);
                return (
                  <Link key={r.id} to={`/desk/tickets/${r.id}`} className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-3 text-sm shadow-card hover:border-brand/40">
                    <div className="flex items-center justify-between gap-2"><span className="font-mono text-[11px] text-muted">{r.code}</span><PriorityBadge priority={r.priority} /></div>
                    <p className="line-clamp-2 font-medium leading-snug">{r.title}</p>
                    <p className="text-xs text-muted">{r.employeeName} · {r.owner?.name ?? 'Unassigned'}</p>
                    <div className="flex flex-wrap gap-1"><StatusBadge status={r.status} /><SlaPill state={s.state} dueAt={s.dueAt} /></div>
                  </Link>
                );
              })}
            </section>
          ))}
          {list.data.total > rows.length && <p className="col-span-full text-xs text-muted">Showing the first {rows.length} of {list.data.total}. Narrow the filters to see the rest.</p>}
        </div>
      )}

      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent title="Save this view" description="Saves the current filters so you can return to them in one click. Only you can see your views.">
          <Field label="Name">{(a) => <Input {...a} value={viewName} onChange={(e) => setViewName(e.target.value)} maxLength={60} placeholder="e.g. Bengaluru P1-P2 open" />}</Field>
          {views.data && views.data.views.length > 0 && (
            <div className="mt-5">
              <p className="mb-2 text-sm font-medium">Your saved views</p>
              <ul className="flex flex-col gap-1">
                {views.data.views.map((v) => (
                  <li key={v.id} className="flex items-center justify-between rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2">
                    <span className="flex items-center gap-2"><Bookmark className="size-4 text-muted" aria-hidden />{v.name}</span>
                    <Button variant="ghost" size="icon" aria-label={`Delete ${v.name}`} onClick={() => deleteView.mutate(v.id)}><Trash2 /></Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSaveOpen(false)}>Close</Button>
            <Button disabled={!viewName.trim()} loading={saveView.isPending} onClick={() => saveView.mutate()}>Save view</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
