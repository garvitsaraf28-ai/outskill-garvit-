// Payroll-specific display components shared by the employee and desk views.

import { ArrowRightLeft, CircleDot, Clock, FileText, Lock, MessageSquare, PauseCircle, UserRound } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { PAYMENT_STATUS_LABELS, STATUS_GROUP, STATUS_LABELS, type PaymentStatus, type Status } from '@shared/constants';
import { rupeesToPaise } from '@shared/money';
import { cn, formatDateTime, formatINR, timeAgo } from '@/lib/utils';
import { Badge, Button, Dialog, DialogContent, DialogFooter, Field, Input, Textarea, type Tone } from './ui';

const GROUP_TONE: Record<string, Tone> = { new: 'info', active: 'brand', waiting: 'warning', resolution: 'violet', done: 'neutral' };

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const s = status as Status;
  const tone: Tone = s === 'resolved' || s === 'closed' ? 'success' : s === 'cancelled' || s === 'duplicate' ? 'neutral' : s === 'reopened' ? 'orange' : GROUP_TONE[STATUS_GROUP[s]] ?? 'neutral';
  return <Badge tone={tone} className={className}><CircleDot className="size-3" aria-hidden />{STATUS_LABELS[s] ?? status}</Badge>;
}

export function PriorityBadge({ priority }: { priority: string }) {
  const tone: Tone = priority === 'P1' ? 'danger' : priority === 'P2' ? 'orange' : priority === 'P3' ? 'info' : 'neutral';
  return <Badge tone={tone} className="font-semibold tabular" title={{ P1: 'Critical', P2: 'High', P3: 'Medium', P4: 'Low' }[priority]}>{priority}</Badge>;
}

const SLA_TEXT: Record<string, [string, Tone]> = {
  on_track: ['On track', 'success'], at_risk: ['At risk', 'warning'], breached: ['Overdue', 'danger'], met: ['Met', 'success'],
  breached_met: ['Met late', 'orange'], paused: ['Paused', 'neutral'], not_applicable: ['n/a', 'neutral'],
};
export function SlaPill({ state, dueAt, label }: { state: string; dueAt?: number | null; label?: string }) {
  const [text, tone] = SLA_TEXT[state] ?? [state, 'neutral'];
  return (
    <Badge tone={tone} title={dueAt ? `Due ${formatDateTime(dueAt)}` : undefined}>
      {state === 'paused' ? <PauseCircle className="size-3" aria-hidden /> : <Clock className="size-3" aria-hidden />}
      {label ? `${label}: ` : ''}{text}{dueAt && ['on_track', 'at_risk', 'breached'].includes(state) ? ` · ${timeAgo(dueAt)}` : ''}
    </Badge>
  );
}

export const PaymentBadge = ({ status }: { status: string }) => (
  <Badge tone={status === 'paid' ? 'success' : status === 'not_required' || status === 'cancelled' ? 'neutral' : 'warning'}>{PAYMENT_STATUS_LABELS[status as PaymentStatus] ?? status}</Badge>
);

export function Markdown({ children }: { children: string }) {
  return (
    <div className="prose-pp text-sm">
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{ a: ({ href, children: c }) => <a href={href} rel="noopener noreferrer" target={href?.startsWith('/') ? undefined : '_blank'}>{c}</a> }}>
        {children}
      </ReactMarkdown>
    </div>
  );
}

/** Rupee amount input that keeps the value as a string and reports paise. */
export function MoneyField({ label, value, onChange, hint, error, optional }: { label: string; value: string; onChange: (v: string) => void; hint?: string; error?: string | null; optional?: boolean }) {
  const paise = rupeesToPaise(value);
  const invalid = value.trim() !== '' && paise === null;
  return (
    <Field label={label} hint={hint ?? (paise !== null ? formatINR(paise) : undefined)} error={error ?? (invalid ? 'Enter an amount like 45000 or 45,000.50' : null)} optional={optional}>
      {(a) => (
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted" aria-hidden>₹</span>
          <Input {...a} inputMode="decimal" autoComplete="off" className="pl-7 tabular" value={value} onChange={(e) => onChange(e.target.value)} placeholder="0" />
        </div>
      )}
    </Field>
  );
}

export interface TimelineItem {
  type: 'comment' | 'status' | 'assignment' | 'sla'; id: string; at: number;
  kind?: string; visibility?: string; body?: string; author?: string; authorRole?: string;
  from?: string | null; to?: string; toLabel?: string; by?: string; reason?: string; team?: string; data?: Record<string, unknown>;
}

/** `absolute` shows full dates and times (for printed records) instead of "2 h ago". */
export function Timeline({ items, staff, absolute }: { items: TimelineItem[]; staff?: boolean; absolute?: boolean }) {
  const when = (at: number) => (absolute ? formatDateTime(at) : timeAgo(at));
  if (!items.length) return <p className="text-sm text-muted">No activity yet.</p>;
  return (
    <ol className="relative flex flex-col gap-4 border-l border-line pl-6">
      {items.map((it) => {
        const internal = it.type === 'comment' && it.visibility === 'internal';
        const icon = it.type === 'comment' ? (internal ? <Lock /> : it.kind === 'resolution' ? <FileText /> : <MessageSquare />) : it.type === 'status' ? <ArrowRightLeft /> : it.type === 'assignment' ? <UserRound /> : <Clock />;
        return (
          <li key={it.id} className="relative">
            <span className={cn('absolute -left-[35px] top-0.5 grid size-[22px] place-items-center rounded-full border bg-surface [&_svg]:size-3', internal ? 'border-amber-400 text-amber-700 dark:text-amber-400' : 'border-line text-muted')} aria-hidden>{icon}</span>
            {it.type === 'comment' ? (
              <div className={cn('rounded-xl border p-3.5', internal ? 'border-amber-300 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/30' : it.kind === 'resolution' ? 'border-violet-200 bg-violet-50/60 dark:border-violet-900 dark:bg-violet-950/30' : it.authorRole === 'employee' ? 'border-line bg-surface' : 'border-brand/20 bg-brand-soft')}>
                <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-fg">{it.author}</span>
                  {internal && <Badge tone="warning"><Lock className="size-3" />Internal note - not visible to the employee</Badge>}
                  {it.kind === 'resolution' && <Badge tone="violet">Resolution</Badge>}
                  {it.kind === 'info_request' && <Badge tone="warning">Information requested</Badge>}
                  <time className="text-muted" dateTime={new Date(it.at).toISOString()} title={formatDateTime(it.at)}>{when(it.at)}</time>
                </div>
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{it.body}</p>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-sm">
                {it.type === 'status' && <><span className="text-muted">Status changed to</span><StatusBadge status={it.to ?? ''} /></>}
                {it.type === 'assignment' && <span className="text-muted">Assigned to <span className="font-medium text-fg">{it.to}</span>{it.team === 'finance' ? ' (Finance)' : ''}</span>}
                {it.type === 'sla' && <span className="text-muted">SLA {it.kind === 'pause' ? 'paused' : it.kind === 'resume' ? 'resumed' : it.kind === 'priority_override' ? 'priority changed' : it.kind}{it.reason ? `: ${it.reason}` : ''}</span>}
                {staff && it.by && it.by !== 'System' && <span className="text-xs text-muted">by {it.by}</span>}
                {staff && it.type === 'status' && it.reason && <span className="text-xs text-muted">· {it.reason}</span>}
                <time className="text-xs text-muted" dateTime={new Date(it.at).toISOString()} title={formatDateTime(it.at)}>· {when(it.at)}</time>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** A dialog that asks for a reason (or just confirmation) before an action. */
export function ReasonDialog({ open, onOpenChange, title, description, label = 'Reason', required = true, confirmLabel, onConfirm, danger, children }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: ReactNode; label?: string; required?: boolean; confirmLabel: string;
  onConfirm: (reason: string) => Promise<unknown>; danger?: boolean; children?: ReactNode;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) { onOpenChange(o); if (!o) { setReason(''); setErr(null); } } }}>
      <DialogContent title={title} description={description}>
        <form onSubmit={async (e) => {
          e.preventDefault();
          if (required && !reason.trim()) { setErr('Please add a short reason.'); return; }
          setBusy(true);
          try { await onConfirm(reason.trim()); onOpenChange(false); setReason(''); } catch (x) { setErr(x instanceof Error ? x.message : 'Failed'); } finally { setBusy(false); }
        }}>
          {children}
          <Field label={label} error={err} optional={!required}>{(a) => <Textarea {...a} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} />}</Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
            <Button type="submit" variant={danger ? 'danger' : 'primary'} loading={busy}>{confirmLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button type="button" variant="outline" size="sm" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* clipboard blocked */ } }}>
      {done ? 'Copied' : label}
    </Button>
  );
}

export const Money = ({ paise, sign }: { paise: number | null | undefined; sign?: boolean }) => <span className="tabular">{paise === null || paise === undefined ? '-' : formatINR(paise, { showSign: sign })}</span>;
