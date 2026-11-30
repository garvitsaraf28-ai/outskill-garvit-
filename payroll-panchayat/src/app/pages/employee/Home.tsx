import { useQuery } from '@tanstack/react-query';
import { ArrowRight, BookOpen, CalendarClock, CalendarDays, CheckCircle2, Clock, Inbox, Megaphone, PlusCircle, Ticket, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import { StatusBadge } from '@/components/domain';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, ErrorState, Skeleton } from '@/components/ui';
import { get } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDateTime, formatTime, monthLabel, payrollCycleLabel, timeAgo } from '@/lib/utils';

export interface Meta {
  locations: { id: number; code: string; name: string }[];
  departments: { id: number; name: string }[];
  categories: { id: number; code: string; name: string; description: string }[];
  subcategories: { id: number; categoryId: number; name: string; asksUnpaid: number }[];
  campaigns: { id: number; code: string; name: string; payrollMonth: string; opensOn: string; closesOn: string; announcement: string; locationId: number | null }[];
  myTickets: { id: string; code: string; title: string; payrollMonth: string }[];
  payrollMonths: { value: string; label: string; cycle: string }[];
  currentPayrollMonth: string;
  salaryCreditDate: string;
  profile: { name: string; email: string; employeeCode?: string | null; locationId?: number | null; departmentId?: number | null; designation?: string; employmentStatus?: string };
  reopenWindowDays: number;
  attachmentsEnabled: boolean;
}
export const useMeta = () => useQuery({ queryKey: ['meta'], queryFn: () => get<Meta>('/api/meta'), staleTime: 5 * 60_000 });

interface Summary {
  counts: { open: number | null; awaitingYou: number | null; resolved: number | null; total: number };
  upcoming: { id: number; startsAt: number; endsAt: number; mode: string; venue: string; meetingLink: string; ticketCode: string | null }[];
  updates: { ticketId: string; code: string; title: string; status: string; statusLabel: string; at: number }[];
  unread: number;
}

function greeting() {
  const h = Number(new Intl.DateTimeFormat('en-IN', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }).format(Date.now()));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function DeskTeaser() {
  const q = useQuery({ queryKey: ['desk-summary'], queryFn: () => get<{ kpis: Record<string, number | null> }>('/api/desk/summary') });
  const k = q.data?.kpis;
  return (
    <Card className="border-brand/25">
      <CardHeader className="flex-row items-center justify-between gap-3">
        <div>
          <CardTitle>Service desk</CardTitle>
          <CardDescription>Tickets in your scope</CardDescription>
        </div>
        <Button asChild size="sm"><Link to="/desk">Open desk<ArrowRight /></Link></Button>
      </CardHeader>
      <CardContent className="grid grid-cols-3 gap-3 pb-5">
        {[['New', k?.new], ['Open', k?.open], ['Overdue', k?.overdue]].map(([l, v]) => (
          <div key={l as string} className="rounded-lg bg-surface-2 p-3">
            <p className="text-xs text-muted">{l}</p>
            <p className={`text-xl font-semibold tabular ${l === 'Overdue' && Number(v) > 0 ? 'text-red-700 dark:text-red-400' : ''}`}>{q.isPending ? '…' : v ?? 0}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function HomePage() {
  const { user } = useSession();
  const meta = useMeta();
  const summary = useQuery({ queryKey: ['me-summary'], queryFn: () => get<Summary>('/api/me/summary') });
  const campaign = meta.data?.campaigns.find((c) => c.payrollMonth) ?? null;
  const first = user.name.split(/\s+/)[0];
  const c = summary.data?.counts;

  return (
    <div className="flex flex-col gap-6">
      <section className="relative overflow-hidden rounded-2xl border border-line bg-surface p-6 shadow-card sm:p-8">
        <div className="pointer-events-none absolute -right-20 -top-28 size-80 rounded-full bg-brand-soft" aria-hidden />
        <div className="relative flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div className="max-w-xl">
            <p className="text-sm font-medium text-brand-text">{greeting()}, {first}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">Questions about your pay? We are listening.</h1>
            <p className="mt-2 text-sm text-muted">
              {user.kind === 'former'
                ? 'You can raise and follow Full & Final Settlement queries here.'
                : 'Raise a payroll ticket, follow its progress, or book a slot at this month\'s Payroll Panchayat.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="lg"><Link to="/tickets/new"><PlusCircle />Raise a payroll ticket</Link></Button>
            {user.kind === 'employee' && <Button asChild size="lg" variant="outline"><Link to="/appointments"><CalendarDays />Book a slot</Link></Button>}
          </div>
        </div>
      </section>

      {campaign && (
        <section className="flex flex-col gap-3 rounded-2xl border border-amber-300/70 bg-amber-50 p-5 dark:border-amber-800 dark:bg-amber-950/30 sm:flex-row sm:items-center" aria-label="Current Payroll Panchayat">
          <Megaphone className="size-6 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
          <div className="flex-1">
            <p className="font-semibold">{campaign.name} <Badge tone="warning" className="ml-1 align-middle">{campaign.code}</Badge></p>
            <p className="mt-0.5 text-sm text-fg/80">{campaign.announcement || `Open for ${monthLabel(campaign.payrollMonth)} payroll queries.`}</p>
          </div>
          <p className="shrink-0 text-sm"><span className="text-muted">Submit by</span> <span className="font-semibold">{formatDate(campaign.closesOn)}</span></p>
        </section>
      )}

      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        {[
          { label: 'Open tickets', value: c?.open ?? 0, icon: <Inbox />, to: '/tickets?tab=open' },
          { label: 'Waiting for you', value: c?.awaitingYou ?? 0, icon: <TriangleAlert />, to: '/tickets?tab=open', tone: (c?.awaitingYou ?? 0) > 0 },
          { label: 'Resolved', value: c?.resolved ?? 0, icon: <CheckCircle2 />, to: '/tickets?tab=closed' },
        ].map((s) => (
          <Link key={s.label} to={s.to} className="group min-w-0 rounded-xl border border-line bg-surface p-3 shadow-card transition-colors hover:border-brand/40 sm:p-4">
            <div className="flex items-center gap-2 text-[11px] font-medium leading-tight text-muted sm:text-xs [&_svg]:hidden sm:[&_svg]:block [&_svg]:size-4">{s.icon}{s.label}</div>
            <p className={`mt-1.5 text-2xl font-semibold tabular ${s.tone ? 'text-amber-700 dark:text-amber-400' : ''}`}>{summary.isPending ? <Skeleton className="h-7 w-10" /> : s.value}</p>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div><CardTitle>Recent updates</CardTitle><CardDescription>What changed on your tickets</CardDescription></div>
            <Button asChild variant="ghost" size="sm"><Link to="/tickets">All tickets<ArrowRight /></Link></Button>
          </CardHeader>
          <CardContent>
            {summary.error ? <ErrorState error={summary.error} retry={() => summary.refetch()} /> : summary.isPending ? (
              <div className="flex flex-col gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
            ) : summary.data.updates.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted">
                <Ticket className="size-8 text-muted/60" aria-hidden />
                No tickets yet. When you raise one, its progress shows up here.
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {summary.data.updates.map((u, i) => (
                  <li key={`${u.ticketId}-${i}`}>
                    <Link to={`/tickets/${u.ticketId}`} className="flex flex-col gap-1.5 rounded-lg px-1 py-3 hover:bg-surface-2/60 sm:flex-row sm:items-center sm:gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{u.title}</p>
                        <p className="text-xs text-muted"><span className="font-mono">{u.code}</span> · {timeAgo(u.at)}</p>
                      </div>
                      <StatusBadge status={u.status} className="self-start sm:self-auto" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          {user.isStaff && <DeskTeaser />}
          <Card>
            <CardHeader><CardTitle>This payroll cycle</CardTitle></CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              {meta.data ? (
                <>
                  <div className="flex items-center gap-3"><Clock className="size-4 text-muted" aria-hidden /><span><span className="text-muted">Cycle:</span> {payrollCycleLabel(meta.data.currentPayrollMonth)}</span></div>
                  <div className="flex items-center gap-3"><CalendarClock className="size-4 text-muted" aria-hidden /><span><span className="text-muted">Salary credit (expected):</span> {formatDate(meta.data.salaryCreditDate)}</span></div>
                  <p className="text-xs text-muted">The salary credit date shown is the last working day of the month. People &amp; Culture will announce any change.</p>
                </>
              ) : <Skeleton className="h-16" />}
            </CardContent>
          </Card>
          {summary.data && summary.data.upcoming.length > 0 && (
            <Card>
              <CardHeader><CardTitle>Your next appointment</CardTitle></CardHeader>
              <CardContent className="text-sm">
                {summary.data.upcoming.slice(0, 1).map((a) => (
                  <div key={a.id} className="flex flex-col gap-1">
                    <p className="font-medium">{formatDateTime(a.startsAt).replace(/, \d\d:\d\d IST$/, '')} · {formatTime(a.startsAt)}-{formatTime(a.endsAt)} IST</p>
                    <p className="text-muted">{a.mode === 'virtual' ? 'Virtual' : a.venue || 'In person'}{a.ticketCode ? ` · ${a.ticketCode}` : ''}</p>
                    <Button asChild variant="outline" size="sm" className="mt-2 self-start"><Link to="/appointments">Manage booking</Link></Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader><CardTitle>Help &amp; FAQs</CardTitle><CardDescription>Payslips, LOP, PF, tax and more</CardDescription></CardHeader>
            <CardContent><Button asChild variant="outline" size="sm"><Link to="/help"><BookOpen />Browse help articles</Link></Button></CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
