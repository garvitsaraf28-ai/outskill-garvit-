import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CalendarDays, Check, CheckCircle2, Clock, Inbox, MessageSquareReply, PlusCircle, RotateCcw, Star, ThumbsDown, XCircle } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { FEEDBACK_SCALE } from '@shared/constants';
import { CopyButton, Money, PaymentBadge, ReasonDialog, StatusBadge, Timeline, type TimelineItem } from '@/components/domain';
import { Badge, Button, Callout, Card, CardContent, CardHeader, CardTitle, DefinitionList, EmptyState, ErrorState, Field, PageHeader, Segmented, Skeleton, Textarea, YesNo } from '@/components/ui';
import { errorMessage, get, post } from '@/lib/api';
import { cn, formatDate, formatDateTime, formatTime, timeAgo } from '@/lib/utils';

interface ListItem { id: string; code: string; title: string; status: string; statusLabel: string; payrollMonth: string; category: string; subcategory: string; createdAt: number; updatedAt: number }

export function MyTicketsPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'all';
  const q = useQuery({ queryKey: ['my-tickets', tab], queryFn: () => get<{ tickets: ListItem[] }>(`/api/tickets?scope=${tab}`) });
  return (
    <div>
      <PageHeader title="My tickets" description="Every payroll query you have raised, newest activity first." actions={<Button asChild><Link to="/tickets/new"><PlusCircle />Raise a ticket</Link></Button>} />
      <Segmented label="Filter tickets" value={tab} onChange={(v) => setParams(v === 'all' ? {} : { tab: v })} options={[{ value: 'all', label: 'All' }, { value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }]} />
      <div className="mt-4">
        {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : q.isPending ? (
          <div className="flex flex-col gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20" />)}</div>
        ) : q.data.tickets.length === 0 ? (
          <EmptyState icon={<Inbox />} title={tab === 'open' ? 'No open tickets' : 'No tickets yet'} action={<Button asChild><Link to="/tickets/new">Raise a payroll ticket</Link></Button>}>
            If something on your payslip looks wrong or unclear, raise a ticket and we will take it from there.
          </EmptyState>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {q.data.tickets.map((t) => (
              <li key={t.id}>
                <Link to={`/tickets/${t.id}`} className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4 shadow-card transition-colors hover:border-brand/40 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{t.title}</p>
                    <p className="mt-0.5 text-xs text-muted"><span className="font-mono">{t.code}</span> · {t.category} › {t.subcategory}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-muted">Updated {timeAgo(t.updatedAt)}</span>
                    <StatusBadge status={t.status} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function SubmittedPage() {
  const { id } = useParams();
  const loc = useLocation() as { state?: { code?: string } };
  const q = useQuery({ queryKey: ['ticket', id], queryFn: () => get<Detail>(`/api/tickets/${id}`) });
  const code = loc.state?.code ?? q.data?.code;
  return (
    <div className="mx-auto max-w-2xl py-6 text-center">
      <div className="mx-auto grid size-16 place-items-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"><CheckCircle2 className="size-8" aria-hidden /></div>
      <h1 className="mt-5 text-2xl font-semibold tracking-tight">Your ticket has been registered</h1>
      <p className="mt-2 text-muted">Keep this ticket ID for reference. You will also find it under My tickets.</p>
      {code ? (
        <div className="mx-auto mt-6 flex max-w-sm items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4 shadow-card">
          <span className="font-mono text-lg font-semibold tracking-wide" aria-label={`Ticket ID ${code.split('').join(' ')}`}>{code}</span>
          <CopyButton text={code} />
        </div>
      ) : <Skeleton className="mx-auto mt-6 h-16 max-w-sm" />}
      <Card className="mt-8 text-left">
        <CardHeader><CardTitle>What happens next</CardTitle></CardHeader>
        <CardContent>
          <ol className="flex flex-col gap-3 text-sm">
            {[
              'People & Culture acknowledges your ticket and assigns an owner.',
              'They check it against payroll records - and with Finance if needed. If anything is unclear, they will ask you here.',
              'You get a clear written resolution. If money is owed either way, the correction and its date are recorded.',
              'You confirm the resolution or tell us if something is still not right.',
            ].map((t, i) => (
              <li key={i} className="flex gap-3"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-semibold text-brand-text">{i + 1}</span><span className="pt-0.5">{t}</span></li>
            ))}
          </ol>
        </CardContent>
      </Card>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button asChild><Link to={`/tickets/${id}`}>View ticket</Link></Button>
        <Button asChild variant="outline"><Link to="/appointments"><CalendarDays />Book a Panchayat slot</Link></Button>
        <Button asChild variant="ghost"><Link to="/">Back home</Link></Button>
      </div>
    </div>
  );
}

interface Detail {
  id: string; code: string; status: string; statusLabel: string; payrollMonthLabel: string; payrollCycle: string; location: string; department: string;
  category: string; subcategory: string; title: string; description: string; expectedAmountPaise: number | null; actualAmountPaise: number | null;
  difference: { text: string } | null; previouslyReported: boolean; salaryUnpaid: boolean | null; preferredResolutionLabel: string; preferredContactTime: string;
  employee: { name: string; code: string }; owner: { name: string } | null; createdAt: number; acknowledgedAt: number | null; resolutionCommunicatedAt: number | null;
  resolvedAt: number | null; closedAt: number | null; employeeConfirmation: string | null; reopenedCount: number;
  previousTicket: { id: string; ticket_code: string } | null; duplicateOf: { id: string; ticket_code: string } | null;
  feedback: { rating: number } | null;
  appointment: { id: number; status: string; starts_at: number; ends_at: number; mode: string; meeting_link: string; venue: string } | null;
  correction: { status: string; committedDate: string | null; completedOn: string | null } | null;
  actions: { canReply: boolean; canAccept: boolean; canDispute: boolean; canReopen: boolean; canCancel: boolean; canGiveFeedback: boolean; reopenUntil: number | null };
  timeline: TimelineItem[];
}

const STEP_OF: Record<string, number> = {
  submitted: 0, acknowledged: 1, under_review: 2, awaiting_employee: 2, awaiting_finance: 2, awaiting_business_approval: 2, discussion_scheduled: 2, reopened: 2,
  resolution_communicated: 3, financial_adjustment_pending: 3, resolved: 4, closed: 5,
};
const NEXT_TEXT: Record<string, string> = {
  submitted: 'We have your ticket. People & Culture will acknowledge it shortly.',
  acknowledged: 'Your ticket has an owner and is being looked into.',
  under_review: 'We are checking your query against payroll records.',
  awaiting_employee: 'We need a little more information from you. Please reply below.',
  awaiting_finance: 'Your query is with Finance for validation. Nothing is needed from you right now.',
  awaiting_business_approval: 'Your query is waiting for a business approval. Nothing is needed from you right now.',
  discussion_scheduled: 'A discussion has been scheduled. Check your appointment details.',
  resolution_communicated: 'A resolution has been shared below. Please accept it, or tell us if something is still not right.',
  financial_adjustment_pending: 'A correction has been approved and will be processed through payroll. We will let you know when it is complete.',
  resolved: 'This ticket is resolved. Tell us how we did.',
  closed: 'This ticket is closed.',
  reopened: 'You reopened this ticket. People & Culture will review it again.',
  cancelled: 'You cancelled this ticket.',
  duplicate: 'This ticket was linked to another ticket where your query is being handled.',
};

function Progress({ status }: { status: string }) {
  if (status === 'cancelled' || status === 'duplicate') return null;
  const at = STEP_OF[status] ?? 0;
  const steps = ['Submitted', 'Acknowledged', 'Under review', 'Resolution shared', 'Resolved', 'Closed'];
  return (
    <ol className="grid grid-cols-6 gap-1.5" aria-label="Ticket progress">
      {steps.map((s, i) => (
        <li key={s} className="flex flex-col gap-1.5" aria-current={i === at ? 'step' : undefined}>
          <span className={cn('h-1.5 rounded-full', i <= at ? 'bg-brand' : 'bg-line')} />
          <span className={cn('hidden text-[11px] md:block', i === at ? 'font-semibold' : 'text-muted')}>{s}</span>
        </li>
      ))}
    </ol>
  );
}

function FeedbackForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [rating, setRating] = useState(0);
  const [resolved, setResolved] = useState<boolean | null>(null);
  const [timely, setTimely] = useState<boolean | null>(null);
  const [clear, setClear] = useState<boolean | null>(null);
  const [comments, setComments] = useState('');
  const m = useMutation({
    mutationFn: () => post(`/api/tickets/${id}/feedback`, { rating, resolvedSatisfactorily: resolved, timely, clearCommunication: clear, comments }),
    onSuccess: () => { toast.success('Thank you for the feedback'); onDone(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Card className="border-brand/30">
      <CardHeader><CardTitle>How did we do?</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div role="radiogroup" aria-label="Rating from 1 to 5" className="flex items-center gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="cursor-pointer rounded-md p-1 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand" title={FEEDBACK_SCALE[n]}>
              <input type="radio" name="rating" className="sr-only" checked={rating === n} onChange={() => setRating(n)} aria-label={`${n} - ${FEEDBACK_SCALE[n]}`} />
              <Star className={cn('size-7', n <= rating ? 'fill-amber-400 text-amber-500' : 'text-line')} aria-hidden />
            </label>
          ))}
          <span className="ml-2 text-sm text-muted">{rating ? FEEDBACK_SCALE[rating] : 'Choose a rating'}</span>
        </div>
        {[['Was your query resolved satisfactorily?', resolved, setResolved], ['Was it resolved in reasonable time?', timely, setTimely], ['Was the communication clear?', clear, setClear]].map(([label, v, s], i) => (
          <div key={i} className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-sm">{label as string}</span>
            <YesNo name={`fb${i}`} value={v as boolean | null} onChange={s as (b: boolean) => void} />
          </div>
        ))}
        <Field label="Anything else?" optional>{(a) => <Textarea {...a} rows={3} value={comments} onChange={(e) => setComments(e.target.value)} maxLength={2000} />}</Field>
        <Button className="self-start" disabled={!rating} loading={m.isPending} onClick={() => m.mutate()}>Submit feedback</Button>
      </CardContent>
    </Card>
  );
}

export function TicketDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['ticket', id], queryFn: () => get<Detail>(`/api/tickets/${id}`) });
  const [reply, setReply] = useState('');
  const [dialog, setDialog] = useState<null | 'dispute' | 'reopen' | 'cancel'>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['ticket', id] }); qc.invalidateQueries({ queryKey: ['me-summary'] }); qc.invalidateQueries({ queryKey: ['my-tickets'] }); };
  const send = useMutation({ mutationFn: () => post(`/api/tickets/${id}/comments`, { body: reply }), onSuccess: () => { setReply(''); toast.success('Reply sent'); refresh(); }, onError: (e) => toast.error(errorMessage(e)) });
  const accept = useMutation({ mutationFn: () => post(`/api/tickets/${id}/accept`, { reason: '' }), onSuccess: () => { toast.success('Thanks for confirming'); refresh(); }, onError: (e) => toast.error(errorMessage(e)) });

  if (q.error) return <><BackLink /><ErrorState error={q.error} retry={() => q.refetch()} /></>;
  if (q.isPending) return <div className="flex flex-col gap-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-40" /><Skeleton className="h-64" /></div>;
  const t = q.data;

  return (
    <div>
      <BackLink />
      <PageHeader
        eyebrow={<span className="font-mono normal-case tracking-normal">{t.code}</span>}
        title={t.title}
        description={`${t.category} › ${t.subcategory} · ${t.payrollMonthLabel} payroll`}
        actions={<StatusBadge status={t.status} className="text-sm" />}
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-6">
          <Card>
            <CardContent className="flex flex-col gap-4 pt-5">
              <Progress status={t.status} />
              <Callout tone={t.status === 'awaiting_employee' || t.status === 'resolution_communicated' ? 'warning' : 'brand'} title="Where things stand">{NEXT_TEXT[t.status]}</Callout>
              {t.duplicateOf && <p className="text-sm">Linked to <Link className="font-mono font-medium text-brand-text underline" to={`/tickets/${t.duplicateOf.id}`}>{t.duplicateOf.ticket_code}</Link>.</p>}
              {(t.actions.canAccept || t.actions.canDispute || t.actions.canReopen || t.actions.canCancel) && (
                <div className="flex flex-wrap gap-2">
                  {t.actions.canAccept && <Button onClick={() => accept.mutate()} loading={accept.isPending}><Check />Accept resolution</Button>}
                  {t.actions.canDispute && <Button variant="outline" onClick={() => setDialog('dispute')}><ThumbsDown />Something is still not right</Button>}
                  {t.actions.canReopen && !t.actions.canDispute && <Button variant="outline" onClick={() => setDialog('reopen')}><RotateCcw />Reopen</Button>}
                  {t.actions.canCancel && <Button variant="ghost" onClick={() => setDialog('cancel')}><XCircle />Cancel ticket</Button>}
                </div>
              )}
              {t.actions.reopenUntil && (t.status === 'resolved' || t.status === 'closed') && t.actions.canReopen && <p className="text-xs text-muted">You can reopen or dispute until {formatDateTime(t.actions.reopenUntil)}. After that, raise a new ticket and link this one.</p>}
            </CardContent>
          </Card>

          {t.actions.canGiveFeedback && <FeedbackForm id={t.id} onDone={refresh} />}

          <Card>
            <CardHeader><CardTitle>Conversation</CardTitle></CardHeader>
            <CardContent className="flex flex-col gap-6">
              <div className="rounded-xl border border-line bg-surface-2/50 p-4">
                <p className="mb-1 text-xs text-muted">Your description · {formatDateTime(t.createdAt)}</p>
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{t.description}</p>
              </div>
              <Timeline items={t.timeline} />
              {t.actions.canReply && (
                <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); if (reply.trim()) send.mutate(); }}>
                  <Field label="Reply to People & Culture" hint="Please do not share Aadhaar, PAN, bank account numbers, passwords or OTPs.">
                    {(a) => <Textarea {...a} rows={3} value={reply} onChange={(e) => setReply(e.target.value)} maxLength={5000} placeholder="Type your message" />}
                  </Field>
                  <Button type="submit" className="self-end" disabled={!reply.trim()} loading={send.isPending}><MessageSquareReply />Send reply</Button>
                </form>
              )}
            </CardContent>
          </Card>
        </div>

        <aside className="flex flex-col gap-6">
          <Card>
            <CardHeader><CardTitle>Details</CardTitle></CardHeader>
            <CardContent>
              <DefinitionList items={[
                ['Ticket ID', <span className="font-mono">{t.code}</span>],
                ['Payroll cycle', t.payrollCycle],
                ['Location', t.location],
                ['Submitted', formatDateTime(t.createdAt)],
                ['Owner', t.owner?.name ?? 'Being assigned'],
                ...(t.expectedAmountPaise !== null ? [['Expected', <Money paise={t.expectedAmountPaise} />] as [string, ReactNode]] : []),
                ...(t.actualAmountPaise !== null ? [['Received', <Money paise={t.actualAmountPaise} />] as [string, ReactNode]] : []),
                ...(t.difference ? [['Difference', t.difference.text] as [string, string]] : []),
                ['Preference', t.preferredResolutionLabel],
                ...(t.previousTicket ? [['Earlier ticket', <Link className="font-mono text-brand-text underline" to={`/tickets/${t.previousTicket.id}`}>{t.previousTicket.ticket_code}</Link>] as [string, ReactNode]] : []),
              ]} />
            </CardContent>
          </Card>
          {t.correction && (
            <Card>
              <CardHeader><CardTitle>Payment correction</CardTitle></CardHeader>
              <CardContent className="flex flex-col gap-2 text-sm">
                <PaymentBadge status={t.correction.status} />
                {t.correction.completedOn ? <p>Completed on {formatDate(t.correction.completedOn)}.</p> : t.correction.committedDate ? <p>Expected by {formatDate(t.correction.committedDate)}.</p> : null}
                <p className="text-xs text-muted">Amounts and details are explained in the resolution note.</p>
              </CardContent>
            </Card>
          )}
          {t.appointment && (
            <Card>
              <CardHeader><CardTitle>Appointment</CardTitle></CardHeader>
              <CardContent className="text-sm">
                <p className="font-medium">{formatDate(t.appointment.starts_at)} · {formatTime(t.appointment.starts_at)}-{formatTime(t.appointment.ends_at)} IST</p>
                <p className="text-muted">{t.appointment.mode === 'virtual' ? 'Virtual' : t.appointment.venue || 'In person'}</p>
                <Button asChild variant="outline" size="sm" className="mt-3"><Link to="/appointments">Manage</Link></Button>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardContent className="flex items-start gap-3 pt-5 text-xs text-muted">
              <Clock className="mt-px size-4 shrink-0" aria-hidden />
              <p>Response times follow People &amp; Culture working hours (Monday to Friday) and exclude holidays. {t.reopenedCount > 0 && <Badge tone="orange" className="ml-1">Reopened {t.reopenedCount}×</Badge>}</p>
            </CardContent>
          </Card>
        </aside>
      </div>

      <ReasonDialog open={dialog === 'dispute'} onOpenChange={(o) => !o && setDialog(null)} title="Tell us what is still not right" confirmLabel="Reopen ticket" label="What is still not right?"
        onConfirm={async (r) => { await post(`/api/tickets/${id}/dispute`, { reason: r }); toast.success('Ticket reopened'); refresh(); }} />
      <ReasonDialog open={dialog === 'reopen'} onOpenChange={(o) => !o && setDialog(null)} title="Reopen this ticket" confirmLabel="Reopen ticket"
        onConfirm={async (r) => { await post(`/api/tickets/${id}/reopen`, { reason: r }); toast.success('Ticket reopened'); refresh(); }} />
      <ReasonDialog open={dialog === 'cancel'} onOpenChange={(o) => !o && setDialog(null)} title="Cancel this ticket?" description="Cancel only if the query is no longer needed. You can always raise a new ticket." confirmLabel="Cancel ticket" danger required={false}
        onConfirm={async (r) => { await post(`/api/tickets/${id}/cancel`, { reason: r }); toast.success('Ticket cancelled'); refresh(); }} />
    </div>
  );
}

const BackLink = () => <Link to="/tickets" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" />My tickets</Link>;
