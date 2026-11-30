import { useQuery } from '@tanstack/react-query';
import { AlarmClock, ArrowRight, Banknote, CircleAlert, Inbox, ListChecks, RotateCcw, Smile, Timer, UserRoundX } from 'lucide-react';
import { Link } from 'react-router';
import { PriorityBadge, SlaPill, StatusBadge } from '@/components/domain';
import { Button, Card, CardContent, CardHeader, CardTitle, ErrorState, PageHeader, Skeleton, Stat } from '@/components/ui';
import { get } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatINR, hoursLabel, pct } from '@/lib/utils';
import { headlineSla, type QueueRow } from './shared';

interface Summary {
  kpis: { total: number; new: number | null; open: number | null; unassigned: number | null; critical: number | null; resolved: number | null; closed: number | null; overdue: number | null; reopened: number | null; mine: number | null };
  adjustmentsPending: number; outstandingPaise: number; slaCompliance: number | null; slaSample: number; avgResolutionHours: number | null;
  csat: { avg: number; satisfiedShare: number; responses: number } | null; window: string;
}

function MiniList({ title, view, empty }: { title: string; view: string; empty: string }) {
  const q = useQuery({ queryKey: ['desk-list', view, 'mini'], queryFn: () => get<{ rows: QueueRow[]; total: number }>(`/api/desk/tickets?view=${view}&pageSize=6&sort=due`) });
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>{title}{q.data ? <span className="ml-2 text-sm font-normal text-muted">{q.data.total}</span> : null}</CardTitle>
        <Button asChild variant="ghost" size="sm"><Link to={`/desk/tickets?view=${view}`}>View all<ArrowRight /></Link></Button>
      </CardHeader>
      <CardContent>
        {q.isPending ? <Skeleton className="h-40" /> : q.error ? <ErrorState error={q.error} /> : q.data.rows.length === 0 ? <p className="py-6 text-center text-sm text-muted">{empty}</p> : (
          <ul className="divide-y divide-line">
            {q.data.rows.map((r) => {
              const s = headlineSla(r.sla);
              return (
                <li key={r.id}>
                  <Link to={`/desk/tickets/${r.id}`} className="flex items-start gap-3 py-2.5 hover:bg-surface-2/50">
                    <PriorityBadge priority={r.priority} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{r.title}</p>
                      <p className="truncate text-xs text-muted"><span className="font-mono">{r.code}</span> · {r.employeeName} · {r.owner?.name ?? 'Unassigned'}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5"><StatusBadge status={r.status} /><SlaPill state={s.state} dueAt={s.dueAt} label={s.label} /></div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export default function DeskDashboard() {
  const { user } = useSession();
  const q = useQuery({ queryKey: ['desk-summary'], queryFn: () => get<Summary>('/api/desk/summary'), refetchInterval: 5 * 60_000 });
  const k = q.data?.kpis;
  const money = user.isAdmin || user.isFinance;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Service desk" title="Dashboard" description={user.isAdmin ? 'All locations' : user.isHr ? 'Tickets for your locations and tickets assigned to you' : 'Tickets that involve Finance'}
        actions={<Button asChild><Link to="/desk/tickets"><Inbox />Open the queue</Link></Button>} />
      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data ? <Skeleton className="h-48" /> : (
        <>
          <section aria-label="Key numbers" className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-5">
            <Stat label="New" value={k?.new ?? 0} icon={<Inbox />} to="/desk/tickets?status=submitted" hint="Awaiting acknowledgement" />
            <Stat label="Open" value={k?.open ?? 0} icon={<ListChecks />} to="/desk/tickets?view=open" />
            <Stat label="Overdue (SLA)" value={k?.overdue ?? 0} icon={<AlarmClock />} tone={(k?.overdue ?? 0) > 0 ? 'danger' : undefined} to="/desk/tickets?view=breached" />
            <Stat label="Unassigned" value={k?.unassigned ?? 0} icon={<UserRoundX />} tone={(k?.unassigned ?? 0) > 0 ? 'warning' : undefined} to="/desk/tickets?view=unassigned" />
            <Stat label="Critical (P1) open" value={k?.critical ?? 0} icon={<CircleAlert />} tone={(k?.critical ?? 0) > 0 ? 'danger' : undefined} to="/desk/tickets?view=critical" />
            <Stat label="Assigned to me" value={k?.mine ?? 0} icon={<ListChecks />} to="/desk/tickets?view=mine" />
            <Stat label="Reopened (open)" value={k?.reopened ?? 0} icon={<RotateCcw />} />
            <Stat label="Resolution SLA met" value={pct(q.data.slaCompliance)} icon={<Timer />} hint={`${q.data.slaSample} resolved, last ${q.data.window}`} info="Share of tickets whose resolution was communicated by the resolution due time, over the last 30 days." />
            <Stat label="Avg time to resolution" value={hoursLabel(q.data.avgResolutionHours)} icon={<Timer />} hint={`Calendar time, last ${q.data.window}`} />
            <Stat label="Employee rating" value={q.data.csat ? `${q.data.csat.avg.toFixed(1)}/5` : '-'} icon={<Smile />} hint={q.data.csat ? `${pct(q.data.csat.satisfiedShare)} satisfied · ${q.data.csat.responses} responses` : 'No ratings yet'} />
            {money && <Stat label="Corrections pending" value={q.data.adjustmentsPending} icon={<Banknote />} hint={`${formatINR(q.data.outstandingPaise, { showSign: true }) || '₹0'} net outstanding`} to="/desk/tickets?view=adjustments" />}
          </section>
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <MiniList title="Overdue" view="breached" empty="Nothing overdue. Nice work." />
            <MiniList title="Unassigned" view="unassigned" empty="Every open ticket has an owner." />
            <MiniList title="My open tickets" view="mine" empty="Nothing assigned to you right now." />
            <MiniList title="Waiting on Finance" view="awaiting_finance" empty="Nothing waiting on Finance." />
          </div>
        </>
      )}
    </div>
  );
}
