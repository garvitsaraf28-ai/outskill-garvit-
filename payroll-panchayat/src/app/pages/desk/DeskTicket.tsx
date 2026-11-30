// Ticket workspace for People & Culture and Finance: conversation, internal
// notes, workflow, ownership, SLA, internal fields, correction and root cause.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Lock, MessageSquareReply, PauseCircle, PlayCircle, Printer, Send } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import {
  PAYMENT_STATUSES, PAYMENT_STATUS_LABELS, PRIORITIES, PRIORITY_LABELS, ROOT_CAUSE_CATEGORIES, ROOT_CAUSE_LABELS, STATUS_LABELS, VALIDATION_LABELS, VALIDATION_STATUSES, type Status,
} from '@shared/constants';
import { rupeesToPaise } from '@shared/money';
import { Money, PaymentBadge, PriorityBadge, ReasonDialog, SlaPill, StatusBadge, Timeline, type TimelineItem } from '@/components/domain';
import {
  Badge, Button, Callout, Card, CardContent, CardHeader, CardTitle, DefinitionList, ErrorState, Field, Input, PageHeader, Segmented, Select, Skeleton, Switch, Textarea, YesNo,
} from '@/components/ui';
import { ApiError, errorMessage, get, patch, post, put } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDateTime, formatINR, monthLabel, timeAgo } from '@/lib/utils';
import { addMonths } from '@shared/dates';
import { useMeta } from '../employee/Home';
import { useAssignees, type SlaInfo } from './shared';

interface StaffTicket {
  id: string; code: string; status: Status; payrollMonth: string; payrollMonthLabel: string; payrollCycle: string; location: string; locationCode: string; department: string;
  category: string; subcategory: string; title: string; description: string; expectedAmountPaise: number | null; actualAmountPaise: number | null; difference: { text: string } | null;
  previouslyReported: boolean; salaryUnpaid: boolean | null; preferredResolutionLabel: string; preferredContactTime: string;
  employee: { name: string; email: string; code: string; designation: string }; owner: { id: string; name: string } | null;
  createdAt: number; acknowledgedAt: number | null; resolutionCommunicatedAt: number | null; resolvedAt: number | null; closedAt: number | null;
  employeeConfirmation: string | null; reopenedCount: number; version: number;
  priority: string; prioritySuggested: string; priorityReason: string; team: string; financeInvolved: boolean;
  payrollValidationStatus: string; financeValidationStatus: string; expectedResolutionDate: string | null; approvingAuthority: string; escalationLevel: number; firstResponseAt: number | null;
  sla: SlaInfo; allowedTransitions: Status[];
  adjustment: { discrepancyPaise: number | null; approvedCorrectionPaise: number | null; adjustmentPayrollMonth: string | null; paymentStatus: string; committedDate: string | null; actualCorrectionDate: string | null; notes: string; updatedAt: number } | null;
  rootCause: { category: string; description: string; confirmedError: boolean; preventable: boolean | null; correctiveAction: string; preventiveAction: string; actionOwner: string; targetDate: string | null } | null;
  feedback: { rating: number; comments: string; resolved_satisfactorily: number | null; timely: number | null; clear_communication: number | null } | null;
  previousTicket: { id: string; ticket_code: string; status: string } | null; duplicateOf: { id: string; ticket_code: string; status: string } | null;
  appointment: { status: string; starts_at: number; mode: string } | null;
  otherTicketsFromEmployee: { id: string; ticket_code: string; status: string; title: string; created_at: number }[];
  timeline: TimelineItem[];
}

function Section({ title, children, aside }: { title: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-2"><CardTitle as="h3">{title}</CardTitle>{aside}</CardHeader>
      <CardContent className="flex flex-col gap-3">{children}</CardContent>
    </Card>
  );
}

/** Money with a direction: positive = owed to the employee, negative = to be recovered. */
function SignedMoney({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const neg = value.startsWith('-');
  const abs = neg ? value.slice(1) : value;
  const invalid = abs.trim() !== '' && rupeesToPaise(abs) === null;
  return (
    <Field label={label} error={invalid ? 'Enter an amount like 2500 or 2,500.50' : null} hint={!invalid && abs.trim() ? formatINR(rupeesToPaise(abs)) : undefined}>
      {(a) => (
        <div className="flex gap-2">
          <Select aria-label={`${label} direction`} className="w-auto shrink-0" value={neg ? 'recover' : 'owe'} onChange={(e) => onChange(e.target.value === 'recover' ? `-${abs}` : abs)}>
            <option value="owe">Owed to employee</option><option value="recover">To recover</option>
          </Select>
          <Input {...a} inputMode="decimal" value={abs} onChange={(e) => onChange(neg ? `-${e.target.value}` : e.target.value)} placeholder="0" className="min-w-0 tabular" />
        </div>
      )}
    </Field>
  );
}
/** Corrections go into the current or a coming payroll run (plus whatever was saved before). */
const correctionMonths = (current: string | undefined, saved: string) => {
  if (!current) return saved ? [saved] : [];
  const list = [addMonths(current, -1), current, addMonths(current, 1), addMonths(current, 2)];
  return saved && !list.includes(saved) ? [saved, ...list] : list;
};
const signedPaise = (v: string) => { const neg = v.startsWith('-'); const p = rupeesToPaise(neg ? v.slice(1) : v); return p === null ? null : neg ? -p : p; };
const paiseToInput = (p: number | null | undefined) => (p === null || p === undefined ? '' : `${p < 0 ? '-' : ''}${(Math.abs(p) / 100).toFixed(Math.abs(p) % 100 ? 2 : 0)}`);

export default function DeskTicket() {
  const { id } = useParams();
  const { user } = useSession();
  const qc = useQueryClient();
  const meta = useMeta();
  const assignees = useAssignees();
  const q = useQuery({ queryKey: ['desk-ticket', id], queryFn: () => get<StaffTicket>(`/api/desk/tickets/${id}`) });
  const t = q.data;
  const canManage = user.isHr || user.isAdmin;

  const [composerMode, setComposerMode] = useState<'reply' | 'internal' | 'info'>('reply');
  const [body, setBody] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [noteVis, setNoteVis] = useState<'employee' | 'internal'>('employee');
  const [owner, setOwner] = useState('');
  const [prio, setPrio] = useState('');
  const [prioReason, setPrioReason] = useState('');
  const [slaDialog, setSlaDialog] = useState<null | 'pause' | 'resume'>(null);
  const [dupCode, setDupCode] = useState('');
  const [internal, setInternal] = useState({ payrollValidationStatus: '', financeValidationStatus: '', expectedResolutionDate: '', approvingAuthority: '', financeInvolved: false });
  const [adj, setAdj] = useState({ discrepancy: '', approved: '', month: '', paymentStatus: 'pending_approval', committedDate: '', actualCorrectionDate: '', notes: '' });
  const [rca, setRca] = useState({ category: '', description: '', confirmedError: null as boolean | null, preventable: null as boolean | null, correctiveAction: '', preventiveAction: '', actionOwner: '', targetDate: '' });

  useEffect(() => {
    if (!t) return;
    setOwner(t.owner?.id ?? '');
    setPrio(t.priority);
    setInternal({ payrollValidationStatus: t.payrollValidationStatus, financeValidationStatus: t.financeValidationStatus, expectedResolutionDate: t.expectedResolutionDate ?? '', approvingAuthority: t.approvingAuthority, financeInvolved: t.financeInvolved });
    setAdj(t.adjustment ? {
      discrepancy: paiseToInput(t.adjustment.discrepancyPaise), approved: paiseToInput(t.adjustment.approvedCorrectionPaise), month: t.adjustment.adjustmentPayrollMonth ?? '',
      paymentStatus: t.adjustment.paymentStatus, committedDate: t.adjustment.committedDate ?? '', actualCorrectionDate: t.adjustment.actualCorrectionDate ?? '', notes: t.adjustment.notes,
    } : { discrepancy: t.difference && t.expectedAmountPaise !== null && t.actualAmountPaise !== null ? paiseToInput(t.expectedAmountPaise - t.actualAmountPaise) : '', approved: '', month: '', paymentStatus: 'pending_approval', committedDate: '', actualCorrectionDate: '', notes: '' });
    setRca(t.rootCause ? { ...t.rootCause, confirmedError: t.rootCause.confirmedError, preventable: t.rootCause.preventable, targetDate: t.rootCause.targetDate ?? '' }
      : { category: '', description: '', confirmedError: null, preventable: null, correctiveAction: '', preventiveAction: '', actionOwner: '', targetDate: '' });
  }, [t]);

  const refresh = () => { qc.invalidateQueries({ queryKey: ['desk-ticket', id] }); qc.invalidateQueries({ queryKey: ['desk-list'] }); qc.invalidateQueries({ queryKey: ['desk-summary'] }); };
  const onError = (e: unknown) => {
    if (e instanceof ApiError && e.code === 'stale') { toast.warning('Someone else updated this ticket. The latest version is now loaded - please check and try again.'); refresh(); }
    else toast.error(errorMessage(e));
  };
  const act = <A,>(fn: (a: A) => Promise<unknown>, ok: string, after?: () => void) => ({ mutationFn: fn, onSuccess: () => { toast.success(ok); refresh(); after?.(); }, onError });

  const comment = useMutation(act(async () => {
    if (composerMode === 'info' && t!.allowedTransitions.includes('awaiting_employee')) return post(`/api/desk/tickets/${id}/status`, { version: t!.version, to: 'awaiting_employee', note: body, noteVisibility: 'employee' });
    return post(`/api/desk/tickets/${id}/comments`, { body, visibility: composerMode === 'internal' ? 'internal' : 'employee', kind: composerMode === 'info' ? 'info_request' : 'comment' });
  }, 'Saved', () => setBody('')));
  const status = useMutation(act(() => post(`/api/desk/tickets/${id}/status`, { version: t!.version, to, note, noteVisibility: noteVis }), 'Status updated', () => { setTo(''); setNote(''); }));
  const assign = useMutation(act(() => post(`/api/desk/tickets/${id}/assign`, { version: t!.version, ownerId: owner || null }), 'Owner updated'));
  const priority = useMutation(act(() => post(`/api/desk/tickets/${id}/priority`, { version: t!.version, priority: prio, reason: prioReason }), 'Priority updated - SLA due times recalculated', () => setPrioReason('')));
  const saveInternal = useMutation(act(() => patch(`/api/desk/tickets/${id}`, {
    version: t!.version, payrollValidationStatus: internal.payrollValidationStatus,
    ...(user.isFinance || user.isAdmin ? { financeValidationStatus: internal.financeValidationStatus } : {}),
    expectedResolutionDate: internal.expectedResolutionDate || null, approvingAuthority: internal.approvingAuthority, financeInvolved: internal.financeInvolved,
  }), 'Saved'));
  const saveAdj = useMutation(act(() => put(`/api/desk/tickets/${id}/adjustment`, {
    version: t!.version, discrepancyPaise: signedPaise(adj.discrepancy), approvedCorrectionPaise: signedPaise(adj.approved), adjustmentPayrollMonth: adj.month || null,
    paymentStatus: adj.paymentStatus, committedDate: adj.committedDate || null, actualCorrectionDate: adj.actualCorrectionDate || null, notes: adj.notes,
  }), 'Correction saved'));
  const saveRca = useMutation(act(() => put(`/api/desk/tickets/${id}/root-cause`, {
    version: t!.version, category: rca.category, description: rca.description, confirmedError: !!rca.confirmedError, preventable: rca.preventable,
    correctiveAction: rca.correctiveAction, preventiveAction: rca.preventiveAction, actionOwner: rca.actionOwner, targetDate: rca.targetDate || null,
  }), 'Root cause saved'));
  const duplicate = useMutation(act(() => post(`/api/desk/tickets/${id}/duplicate`, { version: t!.version, originalCode: dupCode }), 'Marked as duplicate', () => setDupCode('')));

  if (q.error) return <><Back /><ErrorState error={q.error} retry={() => q.refetch()} /></>;
  if (!t) return <div className="flex flex-col gap-4"><Skeleton className="h-10 w-80" /><Skeleton className="h-[480px]" /></div>;
  const closed = ['closed', 'duplicate', 'cancelled'].includes(t.status);
  const needsNote = to === 'resolution_communicated' || to === 'resolved';

  return (
    <div>
      <Back />
      <PageHeader
        eyebrow={<span className="font-mono normal-case tracking-normal">{t.code}</span>}
        title={t.title}
        description={`${t.category} › ${t.subcategory} · ${t.payrollMonthLabel} payroll · ${t.location}`}
        actions={<div className="flex flex-wrap items-center gap-2"><StatusBadge status={t.status} /><PriorityBadge priority={t.priority} /><SlaPill state={t.sla.ack} dueAt={t.sla.ackDueAt} label="Ack" /><SlaPill state={t.sla.paused ? 'paused' : t.sla.resolution} dueAt={t.sla.resolutionDueAt} label="Resolve" />
          <Button asChild variant="outline" size="sm"><Link to={`/desk/tickets/${t.id}/record`}><Printer />Case record</Link></Button></div>}
      />
      {t.escalationLevel > 0 && !closed && <Callout tone="danger" className="mb-5" title={`Escalated (level ${t.escalationLevel})`}>This ticket triggered an SLA escalation. Please prioritise it.</Callout>}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Section title="Employee and query">
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <DefinitionList items={[
                ['Employee', <span><span className="font-medium">{t.employee.name}</span><br /><span className="text-xs text-muted">{t.employee.email}</span></span>],
                ['Employee ID', t.employee.code], ['Designation', t.employee.designation], ['Department', t.department], ['Location', t.location],
              ]} />
              <DefinitionList items={[
                ['Payroll cycle', t.payrollCycle], ['Submitted', formatDateTime(t.createdAt)],
                ...(t.salaryUnpaid !== null ? [['Salary unpaid', t.salaryUnpaid ? <Badge tone="danger">Yes - fully unpaid</Badge> : 'No']] as [string, ReactNode][] : []),
                ['Expected', <Money paise={t.expectedAmountPaise} />], ['Received', <Money paise={t.actualAmountPaise} />],
                ...(t.difference ? [['Difference', t.difference.text]] as [string, ReactNode][] : []),
                ['Reported before', t.previouslyReported ? (t.previousTicket ? <Link className="font-mono text-brand-text underline" to={`/desk/tickets/${t.previousTicket.id}`}>{t.previousTicket.ticket_code}</Link> : 'Yes (outside the portal)') : 'No'],
                ['Preference', t.preferredResolutionLabel], ...(t.preferredContactTime ? [['Contact time', t.preferredContactTime]] as [string, ReactNode][] : []),
              ]} />
            </div>
            <div className="mt-2 rounded-xl border border-line bg-surface-2/50 p-4">
              <p className="mb-1 text-xs font-medium text-muted">Description</p>
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{t.description}</p>
            </div>
          </Section>

          <Section title="Activity">
            <Timeline items={t.timeline} staff />
            {!['duplicate', 'cancelled'].includes(t.status) && (
              <form className="mt-2 flex flex-col gap-3 rounded-xl border border-line p-3" onSubmit={(e) => { e.preventDefault(); if (body.trim()) comment.mutate(undefined); }}>
                <Segmented label="Message type" value={composerMode} onChange={setComposerMode} options={[
                  { value: 'reply', label: <><MessageSquareReply />Reply to employee</> },
                  { value: 'internal', label: <><Lock />Internal note</> },
                  { value: 'info', label: 'Request information' },
                ]} />
                {composerMode === 'internal' && <p className="text-xs text-amber-800 dark:text-amber-300">Internal notes are visible to People &amp; Culture, Finance and admins only - never to the employee or in exports.</p>}
                {composerMode === 'info' && <p className="text-xs text-muted">{t.allowedTransitions.includes('awaiting_employee') ? 'Sends your question and moves the ticket to Awaiting Employee Response (the employee\'s reply moves it back).' : 'Sends your question to the employee.'}</p>}
                <Textarea aria-label="Message" rows={4} value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} className={composerMode === 'internal' ? 'border-amber-300 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/20' : ''}
                  placeholder={composerMode === 'internal' ? 'Visible to staff only' : 'Write to the employee. Do not include other employees\' details.'} />
                <Button type="submit" className="self-end" disabled={!body.trim()} loading={comment.isPending}><Send />{composerMode === 'internal' ? 'Add internal note' : 'Send to employee'}</Button>
              </form>
            )}
          </Section>

          {t.otherTicketsFromEmployee.length > 0 && (
            <Section title="Other tickets from this employee">
              <ul className="divide-y divide-line text-sm">
                {t.otherTicketsFromEmployee.map((o) => (
                  <li key={o.id} className="flex items-center gap-3 py-2">
                    <Link className="font-mono text-xs text-brand-text underline" to={`/desk/tickets/${o.id}`}>{o.ticket_code}</Link>
                    <span className="min-w-0 flex-1 truncate">{o.title}</span>
                    <StatusBadge status={o.status} />
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>

        <aside className="flex flex-col gap-6" aria-label="Ticket controls">
          <Section title="Workflow">
            {t.allowedTransitions.length === 0 ? <p className="text-sm text-muted">No further status changes are possible.</p> : (
              <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (to) status.mutate(undefined); }}>
                <Field label="Move to">
                  {(a) => <Select {...a} value={to} onChange={(e) => { setTo(e.target.value); if (e.target.value === 'resolution_communicated' || e.target.value === 'resolved') setNoteVis('employee'); }}>
                    <option value="">Choose next status…</option>{t.allowedTransitions.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                  </Select>}
                </Field>
                {to && (
                  <>
                    <Field label={needsNote ? 'Resolution note for the employee' : 'Note'} optional={!needsNote} hint={needsNote ? 'Explain the outcome in plain language. Required unless a resolution note already exists.' : undefined}>
                      {(a) => <Textarea {...a} rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={5000} />}
                    </Field>
                    {note && (
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span>Visible to the employee</span>
                        <Switch checked={noteVis === 'employee'} onCheckedChange={(v) => setNoteVis(v ? 'employee' : 'internal')} aria-label="Note visible to the employee" />
                      </div>
                    )}
                  </>
                )}
                <Button type="submit" disabled={!to} loading={status.isPending}>Update status</Button>
              </form>
            )}
          </Section>

          {canManage && (
            <Section title="Owner and priority">
              <div className="flex gap-2">
                <Select aria-label="Owner" value={owner} onChange={(e) => setOwner(e.target.value)}>
                  <option value="">Unassigned</option>{assignees.data?.users.filter((a) => a.id !== undefined).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </Select>
                <Button variant="outline" disabled={owner === (t.owner?.id ?? '')} loading={assign.isPending} onClick={() => assign.mutate(undefined)}>Assign</Button>
              </div>
              <div className="flex flex-col gap-2 border-t border-line pt-3">
                <div className="flex gap-2">
                  <Select aria-label="Priority" value={prio} onChange={(e) => setPrio(e.target.value)}>{PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}</Select>
                </div>
                {prio !== t.priority && (
                  <>
                    <Input aria-label="Reason for the priority change" placeholder="Reason (required)" value={prioReason} onChange={(e) => setPrioReason(e.target.value)} maxLength={500} />
                    <Button variant="outline" disabled={!prioReason.trim()} loading={priority.isPending} onClick={() => priority.mutate(undefined)}>Change priority</Button>
                  </>
                )}
                <p className="text-xs text-muted">Suggested {t.prioritySuggested}: {t.priorityReason}</p>
              </div>
            </Section>
          )}

          <Section title="SLA" aside={canManage && !closed && !t.resolutionCommunicatedAt ? (
            t.sla.paused
              ? <Button size="sm" variant="outline" onClick={() => setSlaDialog('resume')}><PlayCircle />Resume</Button>
              : <Button size="sm" variant="outline" onClick={() => setSlaDialog('pause')}><PauseCircle />Pause</Button>
          ) : undefined}>
            <DefinitionList items={[
              ['Acknowledge by', <span>{formatDateTime(t.sla.ackDueAt)} <SlaPill state={t.sla.ack} /></span>],
              ['Resolve by', <span>{formatDateTime(t.sla.resolutionDueAt)} <SlaPill state={t.sla.paused ? 'paused' : t.sla.resolution} /></span>],
              ['First response', t.firstResponseAt ? timeAgo(t.firstResponseAt) : 'Not yet'],
              ...(t.sla.pausedMinutes ? [['Paused so far', `${Math.round(t.sla.pausedMinutes / 60)} business hours`]] as [string, ReactNode][] : []),
            ]} />
            <p className="text-xs text-muted">Business hours, working days and holidays apply. Pausing needs a reason and is recorded.</p>
          </Section>

          <Section title="Internal fields" aside={<Badge tone="warning"><Lock className="size-3" />Staff only</Badge>}>
            <Field label="Payroll validation">{(a) => <Select {...a} value={internal.payrollValidationStatus} onChange={(e) => setInternal({ ...internal, payrollValidationStatus: e.target.value })}>{VALIDATION_STATUSES.map((v) => <option key={v} value={v}>{VALIDATION_LABELS[v]}</option>)}</Select>}</Field>
            <Field label="Finance validation" hint={user.isFinance || user.isAdmin ? undefined : 'Recorded by Finance'}>{(a) => <Select {...a} disabled={!(user.isFinance || user.isAdmin)} value={internal.financeValidationStatus} onChange={(e) => setInternal({ ...internal, financeValidationStatus: e.target.value })}>{VALIDATION_STATUSES.map((v) => <option key={v} value={v}>{VALIDATION_LABELS[v]}</option>)}</Select>}</Field>
            <Field label="Expected resolution date" optional>{(a) => <Input {...a} type="date" value={internal.expectedResolutionDate} onChange={(e) => setInternal({ ...internal, expectedResolutionDate: e.target.value })} />}</Field>
            <Field label="Approving authority" optional>{(a) => <Input {...a} value={internal.approvingAuthority} onChange={(e) => setInternal({ ...internal, approvingAuthority: e.target.value })} maxLength={120} placeholder="Role, e.g. Payroll Administrator" />}</Field>
            <label className="flex items-center justify-between gap-2 text-sm">Finance involved<Switch checked={internal.financeInvolved} onCheckedChange={(v) => setInternal({ ...internal, financeInvolved: v })} /></label>
            <Button variant="outline" loading={saveInternal.isPending} onClick={() => saveInternal.mutate(undefined)}>Save internal fields</Button>
          </Section>

          <Section title="Financial correction" aside={t.adjustment ? <PaymentBadge status={t.adjustment.paymentStatus} /> : undefined}>
            <SignedMoney label="Discrepancy found" value={adj.discrepancy} onChange={(v) => setAdj({ ...adj, discrepancy: v })} />
            <SignedMoney label="Approved correction" value={adj.approved} onChange={(v) => setAdj({ ...adj, approved: v })} />
            <div className="grid grid-cols-1 gap-3">
              <Field label="Payroll month">{(a) => <Select {...a} value={adj.month} onChange={(e) => setAdj({ ...adj, month: e.target.value })}><option value="">-</option>{correctionMonths(meta.data?.currentPayrollMonth, adj.month).map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</Select>}</Field>
              <Field label="Status">{(a) => <Select {...a} value={adj.paymentStatus} onChange={(e) => setAdj({ ...adj, paymentStatus: e.target.value })}>{PAYMENT_STATUSES.map((p) => <option key={p} value={p}>{PAYMENT_STATUS_LABELS[p]}</option>)}</Select>}</Field>
              <Field label="Committed date" optional>{(a) => <Input {...a} type="date" value={adj.committedDate} onChange={(e) => setAdj({ ...adj, committedDate: e.target.value })} />}</Field>
              <Field label="Paid on" optional={adj.paymentStatus !== 'paid'} required={adj.paymentStatus === 'paid'}>{(a) => <Input {...a} type="date" value={adj.actualCorrectionDate} onChange={(e) => setAdj({ ...adj, actualCorrectionDate: e.target.value })} />}</Field>
            </div>
            <Field label="Notes" optional>{(a) => <Textarea {...a} rows={2} value={adj.notes} onChange={(e) => setAdj({ ...adj, notes: e.target.value })} maxLength={2000} />}</Field>
            <p className="text-xs text-muted">While a correction is pending, approved or scheduled, the ticket cannot be resolved or closed. The employee sees the status and dates, not these notes.</p>
            <Button variant="outline" loading={saveAdj.isPending} onClick={() => saveAdj.mutate(undefined)}>Save correction</Button>
          </Section>

          <Section title="Root cause">
            <Field label="Category">{(a) => <Select {...a} value={rca.category} onChange={(e) => setRca({ ...rca, category: e.target.value })}><option value="">Choose…</option>{ROOT_CAUSE_CATEGORIES.map((r) => <option key={r} value={r}>{ROOT_CAUSE_LABELS[r]}</option>)}</Select>}</Field>
            <div className="flex items-center justify-between gap-2 text-sm"><span>Confirmed payroll error?</span><YesNo name="confirmed" value={rca.confirmedError} onChange={(v) => setRca({ ...rca, confirmedError: v })} /></div>
            {rca.confirmedError && <div className="flex items-center justify-between gap-2 text-sm"><span>Preventable?</span><YesNo name="preventable" value={rca.preventable} onChange={(v) => setRca({ ...rca, preventable: v })} /></div>}
            <Field label="What happened" optional>{(a) => <Textarea {...a} rows={2} value={rca.description} onChange={(e) => setRca({ ...rca, description: e.target.value })} maxLength={2000} />}</Field>
            <Field label="Corrective action" optional>{(a) => <Input {...a} value={rca.correctiveAction} onChange={(e) => setRca({ ...rca, correctiveAction: e.target.value })} maxLength={2000} />}</Field>
            <Field label="Preventive action" optional>{(a) => <Input {...a} value={rca.preventiveAction} onChange={(e) => setRca({ ...rca, preventiveAction: e.target.value })} maxLength={2000} />}</Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Action owner" optional>{(a) => <Input {...a} value={rca.actionOwner} onChange={(e) => setRca({ ...rca, actionOwner: e.target.value })} maxLength={120} />}</Field>
              <Field label="Target date" optional>{(a) => <Input {...a} type="date" value={rca.targetDate} onChange={(e) => setRca({ ...rca, targetDate: e.target.value })} />}</Field>
            </div>
            <Button variant="outline" disabled={!rca.category || rca.confirmedError === null} loading={saveRca.isPending} onClick={() => saveRca.mutate(undefined)}>Save root cause</Button>
          </Section>

          {t.feedback && (
            <Section title="Employee feedback">
              <p className="text-2xl font-semibold">{t.feedback.rating}/5</p>
              {t.feedback.comments && <p className="text-sm">“{t.feedback.comments}”</p>}
            </Section>
          )}

          {canManage && !closed && (
            <Section title="Duplicate">
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (dupCode.trim()) duplicate.mutate(undefined); }}>
                <Input aria-label="Original ticket ID" placeholder="Original ticket ID, e.g. PP-202611-BLR-0004" value={dupCode} onChange={(e) => setDupCode(e.target.value.toUpperCase())} className="font-mono text-xs" />
                <Button type="submit" variant="outline" disabled={!dupCode.trim()} loading={duplicate.isPending}>Link</Button>
              </form>
              <p className="text-xs text-muted">Only tickets from the same employee can be linked. The employee is told which ticket carries their query.</p>
            </Section>
          )}
          {t.duplicateOf && <Callout tone="info">Duplicate of <Link className="font-mono underline" to={`/desk/tickets/${t.duplicateOf.id}`}>{t.duplicateOf.ticket_code}</Link></Callout>}
          {t.appointment && <Callout tone="brand" title="Appointment">{formatDate(t.appointment.starts_at)} · {t.appointment.mode === 'virtual' ? 'Virtual' : 'In person'} · {t.appointment.status}</Callout>}
        </aside>
      </div>

      <ReasonDialog open={slaDialog === 'pause'} onOpenChange={(o) => !o && setSlaDialog(null)} title="Pause the SLA" description="Use this when the clock should stop for a reason outside People & Culture's control (for example, waiting for a bank confirmation)." confirmLabel="Pause SLA"
        onConfirm={async (reason) => { try { await post(`/api/desk/tickets/${id}/sla/pause`, { version: t.version, reason }); toast.success('SLA paused'); refresh(); } catch (e) { onError(e); throw e; } }} />
      <ReasonDialog open={slaDialog === 'resume'} onOpenChange={(o) => !o && setSlaDialog(null)} title="Resume the SLA" description="The resolution due time moves out by the business time the ticket was paused." confirmLabel="Resume SLA"
        onConfirm={async (reason) => { try { await post(`/api/desk/tickets/${id}/sla/resume`, { version: t.version, reason }); toast.success('SLA resumed'); refresh(); } catch (e) { onError(e); throw e; } }} />
    </div>
  );
}

const Back = () => <Link to="/desk/tickets" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" />Ticket queue</Link>;
