import { useQuery } from '@tanstack/react-query';
import { AlarmClock, Banknote, CircleCheck, FileBarChart, Repeat, Smile, Ticket, Timer, TriangleAlert, Users } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { addMonths, monthShortLabel, payrollMonthFor } from '@shared/dates';
import { Button, Callout, ErrorState, PageHeader, Select, Skeleton, Stat } from '@/components/ui';
import { get, qs } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatINR, num, pct } from '@/lib/utils';
import { useMeta } from '../employee/Home';
import { ChartCard, ColumnChart, MeterList, RankedBars, TrendLine } from './charts';

type Rate = { value: number | null; [k: string]: number | null };
export interface Core {
  tickets: number; open: number; resolvedOrClosed: number; duplicates: number; cancelled: number; critical: number; confirmedErrors: number;
  ackCompliance: Rate & { met: number; eligible: number }; resolutionCompliance: Rate & { met: number; eligible: number };
  medianAckHours: number | null; medianResolutionDays: number | null; reopenRate: Rate; disputeRate: Rate;
  csat: { average: number; satisfiedShare: number; responses: number; responseRate: number | null } | null; repeatRate: Rate;
}
export interface Breakdown { key: string | number; label: string; count: number; share?: number | null }
export interface Financial { corrections: number; outstanding: { count: number; paise: number }; paid: { count: number; paise: number }; notRequired: number; medianTurnaroundDays: number | null }
interface Overview {
  filters: { from: string; to: string }; definitions: Record<string, { label: string; definition: string; unavailableWhen?: string }>;
  headcount: { applies: boolean; reason: string; missingMonths: string[] };
  summary: Core;
  series: { month: string; label: string; tickets: number; confirmedErrors: number; employeesProcessed: number | null; ticketsPer100: number | null; errorRate: number | null; ackCompliance: number | null; resolutionCompliance: number | null; csat: number | null }[];
  byCategory: Breakdown[]; bySubcategory: Breakdown[]; byLocation: Breakdown[]; byDepartment: Breakdown[]; byPriority: Breakdown[]; byStatus: Breakdown[];
  rootCauses: { key: string; label: string; count: number; confirmed: number; preventable: number }[];
  backlog: { label: string; count: number }[];
  financial: Financial | null;
  truncated: boolean;
}

export default function Insights() {
  const { user } = useSession();
  const meta = useMeta();
  const [params, setParams] = useSearchParams();
  const latest = addMonths(payrollMonthFor(Date.now()), -1);
  const to = params.get('to') ?? latest;
  const from = params.get('from') ?? addMonths(to, -5);
  const f = { from, to, location: params.get('location') ?? '', department: params.get('department') ?? '', category: params.get('category') ?? '' };
  const q = useQuery({ queryKey: ['insights', f], queryFn: () => get<Overview>(`/api/insights/overview${qs(f)}`), placeholderData: (p) => p });
  const set = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n); };
  const months = Array.from({ length: 24 }, (_, i) => addMonths(latest, 1 - i));
  const d = q.data;
  const def = (k: string) => d?.definitions[k]?.definition;
  const s = d?.summary;
  const latestSeries = d?.series[d.series.length - 1];

  return (
    <div>
      <PageHeader eyebrow="Insights" title="Payroll query analytics" description={user.isAdmin ? 'All locations. Every figure follows the written definition shown in its info tip.' : 'Limited to the tickets you are allowed to see.'}
        actions={<Button asChild variant="outline"><Link to={`/insights/report?month=${to}`}><FileBarChart />Monthly report</Link></Button>} />

      <section aria-label="Filters" className="no-print mb-5 flex flex-wrap items-center gap-2">
        <Select className="h-9 w-auto text-[13px]" aria-label="From payroll month" value={from} onChange={(e) => set('from', e.target.value)}>{months.map((m) => <option key={m} value={m}>From {monthShortLabel(m)}</option>)}</Select>
        <Select className="h-9 w-auto text-[13px]" aria-label="To payroll month" value={to} onChange={(e) => set('to', e.target.value)}>{months.map((m) => <option key={m} value={m}>To {monthShortLabel(m)}</option>)}</Select>
        <Select className="h-9 w-auto text-[13px]" aria-label="Location" value={f.location} onChange={(e) => set('location', e.target.value)}><option value="">All locations</option>{meta.data?.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
        <Select className="h-9 w-auto text-[13px]" aria-label="Department" value={f.department} onChange={(e) => set('department', e.target.value)}><option value="">All departments</option>{meta.data?.departments.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
        <Select className="h-9 w-auto text-[13px]" aria-label="Category" value={f.category} onChange={(e) => set('category', e.target.value)}><option value="">All categories</option>{meta.data?.categories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
        {(params.toString() !== '') && <Button variant="ghost" size="sm" onClick={() => setParams({})}>Reset</Button>}
      </section>

      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !d || !s ? <Skeleton className="h-[600px]" /> : (
        <div className={q.isFetching ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          {!d.headcount.applies ? (
            <Callout tone="info" className="mb-5" title="Rates per employee are not shown for this view">{d.headcount.reason}</Callout>
          ) : d.headcount.missingMonths.length > 0 && (
            <Callout tone="warning" className="mb-5" title="Headcount missing">
              Tickets per 100 employees and the error rate are unavailable for {d.headcount.missingMonths.map(monthShortLabel).join(', ')} until the number of employees processed is entered{user.isAdmin || user.isFinance ? <> under <Link className="underline" to="/admin/payroll-cycles">Admin › Payroll cycles</Link></> : ''}.
            </Callout>
          )}

          <section aria-label="Headline numbers" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <Stat label="Tickets raised" value={num(s.tickets)} icon={<Ticket />} info={def('tickets')} hint={`${s.open} still open`} />
            <Stat label="Per 100 employees" value={latestSeries?.ticketsPer100 ?? 'Unavailable'} icon={<Users />} info={def('ticketsPer100')} hint={latestSeries ? `${monthShortLabel(latestSeries.month)}${latestSeries.employeesProcessed ? ` · ${num(latestSeries.employeesProcessed)} processed` : ''}` : undefined} />
            <Stat label="Confirmed payroll errors" value={num(s.confirmedErrors)} icon={<TriangleAlert />} info={def('confirmedErrors')} hint={latestSeries?.errorRate !== null && latestSeries?.errorRate !== undefined ? `${latestSeries.errorRate}% of employees in ${monthShortLabel(latestSeries.month)}` : 'Error rate needs headcount'} />
            <Stat label="Acknowledged on time" value={pct(s.ackCompliance.value)} icon={<AlarmClock />} info={def('ackCompliance')} hint={`${s.ackCompliance.met} of ${s.ackCompliance.eligible}`} />
            <Stat label="Resolved on time" value={pct(s.resolutionCompliance.value)} icon={<CircleCheck />} info={def('resolutionCompliance')} hint={`${s.resolutionCompliance.met} of ${s.resolutionCompliance.eligible}`} />
            <Stat label="Median time to acknowledge" value={s.medianAckHours === null ? '-' : `${s.medianAckHours} business h`} icon={<Timer />} info={def('medianAckHours')} />
            <Stat label="Median time to resolution" value={s.medianResolutionDays === null ? '-' : `${s.medianResolutionDays} business days`} icon={<Timer />} info={def('medianResolutionDays')} />
            <Stat label="Reopen rate" value={pct(s.reopenRate.value, 1)} icon={<Repeat />} info={def('reopenRate')} hint={`Dispute rate ${pct(s.disputeRate.value, 1)}`} />
            <Stat label="Employee rating" value={s.csat ? `${s.csat.average}/5` : '-'} icon={<Smile />} info={def('csat')} hint={s.csat ? `${pct(s.csat.satisfiedShare)} satisfied · ${s.csat.responses} responses (${pct(s.csat.responseRate)} response rate)` : 'No ratings in this period'} />
            <Stat label="Repeat queries" value={pct(s.repeatRate.value, 1)} icon={<Repeat />} info={def('repeatRate')} />
          </section>

          {d.financial && (
            <section aria-label="Financial corrections" className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="Corrections recorded" value={d.financial.corrections} icon={<Banknote />} />
              <Stat label="Outstanding" value={d.financial.outstanding.count} icon={<Banknote />} tone={d.financial.outstanding.count ? 'warning' : undefined} hint={`${formatINR(d.financial.outstanding.paise, { showSign: true }) || '₹0'} net`} info={def('outstandingCorrections')} />
              <Stat label="Paid" value={d.financial.paid.count} icon={<Banknote />} hint={`${formatINR(d.financial.paid.paise, { showSign: true }) || '₹0'} net`} />
              <Stat label="Median correction turnaround" value={d.financial.medianTurnaroundDays === null ? '-' : `${d.financial.medianTurnaroundDays} days`} icon={<Timer />} info={def('correctionTurnaround')} />
            </section>
          )}

          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <ChartCard title="Tickets by payroll month" definition={def('tickets')} columns={['Payroll month', 'Tickets']} rows={d.series.map((x) => [x.label, x.tickets])}>
              <ColumnChart name="Tickets" data={d.series.map((x) => ({ label: monthShortLabel(x.month).split(' ')[0], value: x.tickets }))} />
            </ChartCard>
            <ChartCard title="Tickets per 100 employees" definition={def('ticketsPer100')} columns={['Payroll month', 'Per 100', 'Employees processed']}
              rows={d.series.map((x) => [x.label, x.ticketsPer100 ?? 'Unavailable', x.employeesProcessed ?? 'Not entered'])} empty={d.series.every((x) => x.ticketsPer100 === null)}>
              <TrendLine name="Tickets per 100 employees" data={d.series.map((x) => ({ label: monthShortLabel(x.month).split(' ')[0], value: x.ticketsPer100 }))} format={(v) => v.toFixed(1)}
                domain={[0, Math.max(5, Math.ceil(Math.max(...d.series.map((x) => x.ticketsPer100 ?? 0)) + 1))]} />
            </ChartCard>
            <ChartCard title="Resolution SLA met" definition={def('resolutionCompliance')} columns={['Payroll month', 'Met']} rows={d.series.map((x) => [x.label, pct(x.resolutionCompliance)])}>
              <TrendLine name="Resolution SLA met" data={d.series.map((x) => ({ label: monthShortLabel(x.month).split(' ')[0], value: x.resolutionCompliance }))} format={(v) => `${Math.round(v * 100)}%`} />
            </ChartCard>
            <ChartCard title="Employee rating (CSAT)" definition={def('csat')} columns={['Payroll month', 'Average rating']} rows={d.series.map((x) => [x.label, x.csat ?? '-'])} empty={d.series.every((x) => x.csat === null)}>
              <TrendLine name="Average rating" data={d.series.map((x) => ({ label: monthShortLabel(x.month).split(' ')[0], value: x.csat }))} format={(v) => v.toFixed(1)} domain={[1, 5]} />
            </ChartCard>
            <ChartCard title="By category" columns={['Category', 'Tickets', 'Share']} rows={d.byCategory.map((x) => [x.label, x.count, pct(x.share ?? null)])} empty={!d.byCategory.length}>
              <RankedBars name="Tickets" data={d.byCategory.map((x) => ({ label: x.label, value: x.count }))} />
            </ChartCard>
            <ChartCard title="Top subcategories" columns={['Subcategory', 'Tickets']} rows={d.bySubcategory.map((x) => [x.label, x.count])} empty={!d.bySubcategory.length}>
              <RankedBars name="Tickets" data={d.bySubcategory.map((x) => ({ label: x.label, value: x.count }))} />
            </ChartCard>
            <ChartCard title="By location" columns={['Location', 'Tickets']} rows={d.byLocation.map((x) => [x.label, x.count])} empty={!d.byLocation.length}>
              <RankedBars name="Tickets" data={d.byLocation.map((x) => ({ label: x.label, value: x.count }))} />
            </ChartCard>
            <ChartCard title="Open backlog by age" definition={def('backlogAge')} columns={['Age', 'Open tickets']} rows={d.backlog.map((x) => [x.label, x.count])}>
              <ColumnChart name="Open tickets" labelAll data={d.backlog.map((x) => ({ label: x.label, value: x.count }))} />
            </ChartCard>
            <ChartCard title="Root causes" definition="Recorded by People & Culture when a ticket is resolved. Confirmed = a payroll error was confirmed." columns={['Root cause', 'Tickets', 'Confirmed errors', 'Preventable']}
              rows={d.rootCauses.map((x) => [x.label, x.count, x.confirmed, x.preventable])} empty={!d.rootCauses.length}>
              <MeterList rows={d.rootCauses.map((x) => ({ label: x.label, value: x.count, total: Math.max(...d.rootCauses.map((r) => r.count)), note: `${x.confirmed} confirmed` }))} />
            </ChartCard>
            <ChartCard title="By department" columns={['Department', 'Tickets']} rows={d.byDepartment.map((x) => [x.label, x.count])} empty={!d.byDepartment.length}>
              <RankedBars name="Tickets" data={d.byDepartment.map((x) => ({ label: x.label, value: x.count }))} />
            </ChartCard>
          </div>
          {d.truncated && <p className="mt-4 text-xs text-muted">Showing the first 20,000 tickets. Narrow the range for exact totals.</p>}
          <details className="mt-8 rounded-xl border border-line bg-surface p-4 text-sm">
            <summary className="cursor-pointer font-medium">Metric definitions</summary>
            <dl className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
              {Object.entries(d.definitions).map(([k, v]) => (
                <div key={k}><dt className="font-medium">{v.label}</dt><dd className="text-muted">{v.definition}{v.unavailableWhen ? ` Shown as unavailable when: ${v.unavailableWhen}` : ''}</dd></div>
              ))}
            </dl>
          </details>
        </div>
      )}
    </div>
  );
}
