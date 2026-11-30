// Go-live checklist: the portal stays in set-up mode (staff only) until an admin
// records IT/security and privacy approval, completes the checklist and opens it.
// An admin can pause it again at any time; employees are signed out at once.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Circle, PauseCircle, PlayCircle, ShieldCheck, Trash2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import {
  Badge, Button, Callout, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, Dialog, DialogContent, DialogFooter, ErrorState, Field, Input, Skeleton, Textarea,
} from '@/components/ui';
import { del, errorMessage, get, post, put } from '@/lib/api';
import { cn, formatDate, formatDateTime } from '@/lib/utils';
import { todayIST } from '@/lib/download';
import { useReference } from './Config';

interface Approval { name: string; role: string; date: string; reference: string; recordedBy: string; recordedAt: number }
interface Item { key: string; label: string; done: boolean; blocking: boolean; detail?: string; where?: string }
interface GoLiveState {
  status: 'setup' | 'live' | 'paused'; liveSince: number | null; changedAt: number | null; pausedReason: string;
  itSecurity: Approval | null; privacy: Approval | null; items: Item[]; ready: boolean;
}

const useGoLive = () => useQuery({ queryKey: ['go-live'], queryFn: () => get<GoLiveState>('/api/admin/go-live') });

/** Where each checklist item is completed. */
const WHERE: Record<string, { to?: string; hash?: string; text?: string }> = {
  domains: { to: '/admin/settings', text: 'Settings' },
  access: { to: '/admin/people', text: 'Access list' },
  roles: { to: '/admin/people', text: 'Access list' },
  admins: { to: '/admin/people', text: 'Access list' },
  sla: { hash: 'confirmations', text: 'Confirm below' },
  retention: { hash: 'confirmations', text: 'Confirm below' },
  kb: { hash: 'confirmations', text: 'Confirm below' },
  privacyContact: { hash: 'confirmations', text: 'Add below' },
  itSecurity: { hash: 'approvals', text: 'Record below' },
  privacy: { hash: 'approvals', text: 'Record below' },
};

function StatusCard({ g }: { g: GoLiveState }) {
  const tone = g.status === 'live' ? 'success' : g.status === 'paused' ? 'danger' : 'warning';
  const title = g.status === 'live' ? 'Open to employees' : g.status === 'paused' ? 'Paused' : 'Set-up mode';
  return (
    <Callout tone={tone} title={title}>
      {g.status === 'live' && <p>Open since {g.liveSince ? formatDateTime(g.liveSince) : '-'}. Everyone on the access list can sign in and raise payroll queries.</p>}
      {g.status === 'paused' && <p>Paused {g.changedAt ? formatDateTime(g.changedAt) : ''}. Reason: {g.pausedReason || '-'}. Employees see a &ldquo;paused&rdquo; page; staff can keep working.</p>}
      {g.status === 'setup' && <p>Only People &amp; Culture, Finance and admins can sign in. Employees see a &ldquo;not open yet&rdquo; page. Use test content only until the approvals below are recorded.</p>}
    </Callout>
  );
}

function Checklist({ items }: { items: Item[] }) {
  return (
    <Card>
      <CardHeader><CardTitle>Checklist</CardTitle><CardDescription>Items marked Required must be done before the portal can open. The server checks them again when you open it.</CardDescription></CardHeader>
      <CardContent>
        <ul className="divide-y divide-line">
          {items.map((i) => {
            const w = WHERE[i.key];
            return (
              <li key={i.key} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:gap-3">
                <span className="flex min-w-0 flex-1 items-start gap-2.5">
                  {i.done
                    ? <CheckCircle2 className="mt-0.5 size-[18px] shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden />
                    : <Circle className={cn('mt-0.5 size-[18px] shrink-0', i.blocking ? 'text-red-700 dark:text-red-400' : 'text-muted')} aria-hidden />}
                  <span className="min-w-0">
                    <span className="text-sm">{i.label}</span>
                    <span className="sr-only">{i.done ? ' - done' : ' - not done'}</span>
                    {i.detail && <span className="block text-xs text-muted">{i.detail}</span>}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2 pl-7 sm:pl-0">
                  <Badge tone={i.blocking ? (i.done ? 'success' : 'danger') : 'neutral'}>{i.blocking ? 'Required' : 'Recommended'}</Badge>
                  {w?.to && <Link to={w.to} className="text-xs font-medium text-brand-text hover:underline">{w.text}</Link>}
                  {w?.hash && <a href={`#${w.hash}`} className="text-xs font-medium text-brand-text hover:underline">{w.text}</a>}
                  {!w && i.where && <span className="text-xs text-muted">{i.where}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

function Confirmations({ disabled }: { disabled?: boolean }) {
  const qc = useQueryClient();
  const ref = useReference();
  const [contact, setContact] = useState('');
  useEffect(() => { if (ref.data) setContact(ref.data.settings.privacyContact); }, [ref.data]);
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => put('/api/admin/settings', body),
    onSuccess: () => { toast.success('Saved'); ['go-live', 'admin-reference', 'session'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (ref.error) return <ErrorState error={ref.error} />;
  if (!ref.data) return <Skeleton className="h-72" />;
  const s = ref.data.settings;
  const box = (key: 'slaReviewed' | 'retentionConfirmed' | 'kbReviewed', label: ReactNode) => (
    <label className="flex items-start gap-3 text-sm">
      <Checkbox className="mt-0.5" checked={!!s[key]} disabled={disabled || save.isPending} onCheckedChange={(v) => save.mutate({ [key]: v === true })} />
      <span>{label}</span>
    </label>
  );
  return (
    <Card id="confirmations" className="scroll-mt-24">
      <CardHeader><CardTitle>People &amp; Culture confirmations</CardTitle><CardDescription>Tick each one only after the review has actually happened. Every change is recorded in the audit log.</CardDescription></CardHeader>
      <CardContent className="flex flex-col gap-4">
        {box('slaReviewed', <>Service levels, escalations, holidays and routing are reviewed and approved. <Link to="/admin/sla" className="text-brand-text underline underline-offset-2">Review them</Link></>)}
        {box('retentionConfirmed', <>The retention period of <strong>{s.retentionMonths} months</strong> for closed tickets is agreed with People &amp; Culture and legal. <Link to="/admin/settings" className="text-brand-text underline underline-offset-2">Change it</Link></>)}
        {box('kbReviewed', <>Help articles are reviewed; only approved ones are published. Drafts never appear to employees. <Link to="/admin/kb" className="text-brand-text underline underline-offset-2">Review articles</Link></>)}
        <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={(e) => { e.preventDefault(); save.mutate({ privacyContact: contact.trim() }); }}>
          <Field className="flex-1" label="Privacy contact shown to employees" hint="A team or role and how to reach it, e.g. a People & Culture mailbox. Shown on the public privacy page.">
            {(a) => <Input {...a} value={contact} maxLength={300} onChange={(e) => setContact(e.target.value)} disabled={disabled} />}
          </Field>
          <Button type="submit" variant="outline" loading={save.isPending} disabled={disabled || contact.trim() === s.privacyContact} className="sm:mb-[22px]">Save contact</Button>
        </form>
      </CardContent>
    </Card>
  );
}

function ApprovalCard({ kind, title, who, value, live }: { kind: 'it-security' | 'privacy'; title: string; who: string; value: Approval | null; live: boolean }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ name: '', role: '', date: '', reference: '' });
  const done = () => ['go-live'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const record = useMutation({
    mutationFn: () => put(`/api/admin/go-live/approvals/${kind}`, v),
    onSuccess: () => { toast.success(`${title} recorded`); setV({ name: '', role: '', date: '', reference: '' }); done(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: () => del(`/api/admin/go-live/approvals/${kind}`),
    onSuccess: () => { toast.success('Approval removed'); done(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div><CardTitle as="h3">{title}</CardTitle><CardDescription>{who}</CardDescription></div>
        {value ? <Badge tone="success"><ShieldCheck className="size-3.5" aria-hidden />Recorded</Badge> : <Badge tone="danger">Not recorded</Badge>}
      </CardHeader>
      <CardContent>
        {value ? (
          <div className="flex flex-col gap-3 text-sm">
            <dl className="grid grid-cols-[minmax(90px,auto)_1fr] gap-x-4 gap-y-1.5">
              <dt className="text-muted">Approved by</dt><dd>{value.name}, {value.role}</dd>
              <dt className="text-muted">Date</dt><dd>{formatDate(value.date)}</dd>
              <dt className="text-muted">Reference</dt><dd className="break-words">{value.reference || '-'}</dd>
              <dt className="text-muted">Recorded</dt><dd>{value.recordedBy}, {formatDateTime(value.recordedAt)}</dd>
            </dl>
            {!live && <Button variant="ghost" size="sm" className="self-start" loading={remove.isPending} onClick={() => remove.mutate()}><Trash2 />Remove</Button>}
          </div>
        ) : (
          <form className="grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); record.mutate(); }}>
            <Field label="Approver name" required>{(a) => <Input {...a} value={v.name} maxLength={120} onChange={(e) => setV({ ...v, name: e.target.value })} />}</Field>
            <Field label="Approver role" required>{(a) => <Input {...a} value={v.role} maxLength={120} onChange={(e) => setV({ ...v, role: e.target.value })} />}</Field>
            <Field label="Date approved" required>{(a) => <Input {...a} type="date" max={todayIST()} value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} />}</Field>
            <Field label="Reference" optional hint="Email subject, ticket or document where the approval is written.">{(a) => <Input {...a} value={v.reference} maxLength={300} onChange={(e) => setV({ ...v, reference: e.target.value })} />}</Field>
            <div className="sm:col-span-2"><Button type="submit" loading={record.isPending} disabled={!v.name.trim() || !v.role.trim() || !v.date}>Record approval</Button></div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

function OpenOrPause({ g }: { g: GoLiveState }) {
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<null | 'open' | 'pause'>(null);
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const close = () => { setDialog(null); setTyped(''); setReason(''); };
  const m = useMutation({
    mutationFn: () => (dialog === 'open' ? post('/api/admin/go-live/open', { confirm: typed }) : post('/api/admin/go-live/pause', { reason })),
    onSuccess: () => {
      toast.success(dialog === 'open' ? 'The Payroll Panchayat is now open to employees' : 'Paused. Employees have been signed out.');
      close();
      ['go-live', 'session'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const live = g.status === 'live';
  return (
    <Card>
      <CardHeader><CardTitle>{live ? 'Pause the portal' : 'Open the portal to employees'}</CardTitle>
        <CardDescription>{live ? 'Use this during an incident or if approval is withdrawn. Employees are signed out at once; nothing is deleted.' : 'Employees on the access list will be able to sign in and submit real payroll queries.'}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {!live && !g.ready && <p className="text-sm text-muted">Complete every Required item in the checklist first.</p>}
        {live
          ? <Button variant="danger" className="self-start" onClick={() => setDialog('pause')}><PauseCircle />Pause the portal</Button>
          : <Button className="self-start" disabled={!g.ready} onClick={() => setDialog('open')}><PlayCircle />Open to employees</Button>}
      </CardContent>
      {dialog && (
        <Dialog open onOpenChange={(o) => !o && close()}>
          <DialogContent title={dialog === 'open' ? 'Open The Payroll Panchayat to employees?' : 'Pause The Payroll Panchayat?'}
            description={dialog === 'open' ? 'From now on, real employee payroll queries will be stored. Approvals and the checklist are checked again by the server.' : 'Employees are signed out immediately and see a "paused" page. Staff keep working.'}>
            <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
              {dialog === 'open'
                ? <Field label={<>Type <strong>OPEN</strong> to confirm</>}>{(a) => <Input {...a} value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} />}</Field>
                : <Field label="Reason (kept in the audit log)" required>{(a) => <Textarea {...a} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />}</Field>}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={close}>Cancel</Button>
                {dialog === 'open'
                  ? <Button type="submit" loading={m.isPending} disabled={typed !== 'OPEN'}>Open to employees</Button>
                  : <Button type="submit" variant="danger" loading={m.isPending} disabled={!reason.trim()}>Pause now</Button>}
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}

export function GoLivePage() {
  const q = useGoLive();
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Skeleton className="h-[600px]" />;
  const g = q.data;
  const live = g.status === 'live';
  return (
    <div className="flex flex-col gap-5">
      <StatusCard g={g} />
      <Checklist items={g.items} />
      <section id="approvals" aria-labelledby="approvals-h" className="flex scroll-mt-24 flex-col gap-3">
        <div>
          <h2 id="approvals-h" className="text-[15px] font-semibold">Approvals</h2>
          <p className="text-sm text-muted">Record an approval only after it has been given in writing, and keep that written approval in People &amp; Culture&apos;s records. Approvals cannot be removed while the portal is open.</p>
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <ApprovalCard kind="it-security" title="IT/security approval" who="From Outskill's IT or information-security owner." value={g.itSecurity} live={live} />
          <ApprovalCard kind="privacy" title="Privacy approval" who="From the person responsible for privacy and data protection." value={g.privacy} live={live} />
        </div>
      </section>
      <Confirmations />
      <OpenOrPause g={g} />
    </div>
  );
}
