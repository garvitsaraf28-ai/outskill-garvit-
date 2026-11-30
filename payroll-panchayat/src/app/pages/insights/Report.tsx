// Executive monthly report: printable (browser "Save as PDF"), no employee
// names or descriptions - ticket IDs, counts, definitions and actions only.

import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { APP_NAME } from '@shared/constants';
import { addMonths, monthLabel, payrollMonthFor } from '@shared/dates';
import { Button, Card, CardContent, CardHeader, CardTitle, ErrorState, PageHeader, Select, Skeleton, Table, TableWrap, Td, Th } from '@/components/ui';
import { get } from '@/lib/api';
import { formatDate, formatDateTime, formatINR, num, pct } from '@/lib/utils';
import type { Breakdown, Core, Financial } from './Insights';

interface ReportData {
  month: string; monthLabel: string; previousMonthLabel: string; generatedAt: number; scopeNote: string;
  definitions: Record<string, { label: string; definition: string }>;
  headcount: { current: number | null; previous: number | null; applies: boolean; reason: string };
  current: Core & { ticketsPer100: number | null; errorRate: number | null }; previous: Core & { ticketsPer100: number | null; errorRate: number | null };
  highlights: string[]; topCategories: Breakdown[];
  rootCauses: { label: string; count: number; confirmed: number; preventable: number }[];
  actions: { code: string; categoryLabel: string; preventiveAction: string; correctiveAction: string; actionOwner: string; targetDate: string | null }[];
  critical: { code: string; category: string; status: string; ageDays: number }[];
  campaigns: { code: string; name: string; status: string; sessions: number; completed: number; no_show: number; booked: number; attendance: number | null }[];
  financial: Financial | null; backlog: { label: string; count: number }[];
}

const fmtDelta = (a: number | null, b: number | null, kind: 'count' | 'rate' | 'num') => {
  if (a === null || b === null) return '-';
  const d = a - b;
  if (d === 0) return 'no change';
  return kind === 'rate' ? `${d > 0 ? '+' : ''}${(d * 100).toFixed(1)} pts` : `${d > 0 ? '+' : ''}${kind === 'num' ? d.toFixed(2) : d}`;
};

export default function Report() {
  const [params, setParams] = useSearchParams();
  const latest = addMonths(payrollMonthFor(Date.now()), -1);
  const month = params.get('month') ?? latest;
  const q = useQuery({ queryKey: ['report', month], queryFn: () => get<ReportData>(`/api/insights/report?month=${month}`) });
  const r = q.data;
  const rows: [string, string, string, string][] = r ? [
    ['Tickets raised', num(r.current.tickets), num(r.previous.tickets), fmtDelta(r.current.tickets, r.previous.tickets, 'count')],
    ['Tickets per 100 employees', r.current.ticketsPer100?.toString() ?? 'Unavailable', r.previous.ticketsPer100?.toString() ?? 'Unavailable', fmtDelta(r.current.ticketsPer100, r.previous.ticketsPer100, 'num')],
    ['Confirmed payroll errors', num(r.current.confirmedErrors), num(r.previous.confirmedErrors), fmtDelta(r.current.confirmedErrors, r.previous.confirmedErrors, 'count')],
    ['Error rate (% of employees)', r.current.errorRate === null ? 'Unavailable' : `${r.current.errorRate}%`, r.previous.errorRate === null ? 'Unavailable' : `${r.previous.errorRate}%`, '-'],
    ['Acknowledged on time', pct(r.current.ackCompliance.value), pct(r.previous.ackCompliance.value), fmtDelta(r.current.ackCompliance.value, r.previous.ackCompliance.value, 'rate')],
    ['Resolved on time', pct(r.current.resolutionCompliance.value), pct(r.previous.resolutionCompliance.value), fmtDelta(r.current.resolutionCompliance.value, r.previous.resolutionCompliance.value, 'rate')],
    ['Median time to resolution (business days)', r.current.medianResolutionDays?.toString() ?? '-', r.previous.medianResolutionDays?.toString() ?? '-', fmtDelta(r.current.medianResolutionDays, r.previous.medianResolutionDays, 'num')],
    ['Reopen rate', pct(r.current.reopenRate.value, 1), pct(r.previous.reopenRate.value, 1), fmtDelta(r.current.reopenRate.value, r.previous.reopenRate.value, 'rate')],
    ['Average employee rating', r.current.csat ? `${r.current.csat.average}/5` : '-', r.previous.csat ? `${r.previous.csat.average}/5` : '-', fmtDelta(r.current.csat?.average ?? null, r.previous.csat?.average ?? null, 'num')],
    ['Still open', num(r.current.open), num(r.previous.open), '-'],
  ] : [];

  return (
    <div className="mx-auto max-w-5xl">
      <div className="no-print">
        <PageHeader eyebrow="Insights" title="Executive monthly report" description="Counts, rates, root causes and actions for one payroll month. No employee names or query details."
          actions={<>
            <Select className="w-auto" aria-label="Payroll month" value={month} onChange={(e) => setParams({ month: e.target.value })}>
              {Array.from({ length: 18 }, (_, i) => addMonths(latest, 1 - i)).map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
            </Select>
            <Button onClick={() => window.print()} disabled={!r}><Printer />Print / save as PDF</Button>
          </>} />
      </div>
      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !r ? <Skeleton className="h-[700px]" /> : (
        <article className="flex flex-col gap-6">
          <header className="rounded-2xl border border-line bg-surface p-6 shadow-card">
            <p className="text-xs font-medium uppercase tracking-wider text-brand-text">{APP_NAME} · Confidential</p>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight">{r.monthLabel} payroll - monthly report</h2>
            <p className="mt-1 text-sm text-muted">Compared with {r.previousMonthLabel}. {r.scopeNote} Generated {formatDateTime(r.generatedAt)}.</p>
            <ul className="mt-5 flex list-disc flex-col gap-1.5 pl-5 text-[15px] leading-relaxed">{r.highlights.map((h, i) => <li key={i}>{h}</li>)}</ul>
          </header>

          <Card>
            <CardHeader><CardTitle>Key measures</CardTitle></CardHeader>
            <CardContent>
              <TableWrap>
                <Table>
                  <thead><tr><Th>Measure</Th><Th className="text-right">{r.monthLabel}</Th><Th className="text-right">{r.previousMonthLabel}</Th><Th className="text-right">Change</Th></tr></thead>
                  <tbody>{rows.map(([a, b, c, d]) => <tr key={a}><Td>{a}</Td><Td className="text-right tabular font-medium">{b}</Td><Td className="text-right tabular text-muted">{c}</Td><Td className="text-right tabular">{d}</Td></tr>)}</tbody>
                </Table>
              </TableWrap>
              {!r.headcount.applies && <p className="mt-2 text-xs text-muted">{r.headcount.reason}</p>}
              {r.headcount.applies && r.headcount.current === null && <p className="mt-2 text-xs text-muted">Headcount for {r.monthLabel} has not been entered, so per-employee rates are unavailable.</p>}
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>Top categories</CardTitle></CardHeader>
              <CardContent>
                {r.topCategories.length === 0 ? <p className="text-sm text-muted">No tickets.</p> : (
                  <Table><thead><tr><Th>Category</Th><Th className="text-right">Tickets</Th><Th className="text-right">Share</Th></tr></thead>
                    <tbody>{r.topCategories.map((c) => <tr key={c.key}><Td>{c.label}</Td><Td className="text-right tabular">{c.count}</Td><Td className="text-right tabular">{pct(c.share ?? null)}</Td></tr>)}</tbody></Table>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Root causes</CardTitle></CardHeader>
              <CardContent>
                {r.rootCauses.length === 0 ? <p className="text-sm text-muted">No root causes recorded yet.</p> : (
                  <Table><thead><tr><Th>Root cause</Th><Th className="text-right">Tickets</Th><Th className="text-right">Confirmed</Th><Th className="text-right">Preventable</Th></tr></thead>
                    <tbody>{r.rootCauses.map((c) => <tr key={c.label}><Td>{c.label}</Td><Td className="text-right tabular">{c.count}</Td><Td className="text-right tabular">{c.confirmed}</Td><Td className="text-right tabular">{c.preventable}</Td></tr>)}</tbody></Table>
                )}
              </CardContent>
            </Card>
          </div>

          {r.financial && (
            <Card>
              <CardHeader><CardTitle>Financial corrections</CardTitle></CardHeader>
              <CardContent className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-4">
                <div><p className="text-muted">Recorded</p><p className="text-lg font-semibold">{r.financial.corrections}</p></div>
                <div><p className="text-muted">Outstanding</p><p className="text-lg font-semibold">{r.financial.outstanding.count} · {formatINR(r.financial.outstanding.paise, { showSign: true }) || '₹0'}</p></div>
                <div><p className="text-muted">Paid</p><p className="text-lg font-semibold">{r.financial.paid.count} · {formatINR(r.financial.paid.paise, { showSign: true }) || '₹0'}</p></div>
                <div><p className="text-muted">Median turnaround</p><p className="text-lg font-semibold">{r.financial.medianTurnaroundDays === null ? '-' : `${r.financial.medianTurnaroundDays} days`}</p></div>
              </CardContent>
            </Card>
          )}

          <Card className="print-break">
            <CardHeader><CardTitle>Corrective and preventive actions</CardTitle></CardHeader>
            <CardContent>
              {r.actions.length === 0 ? <p className="text-sm text-muted">No actions recorded for this month.</p> : (
                <TableWrap><Table>
                  <thead><tr><Th>Ticket</Th><Th>Root cause</Th><Th>Action</Th><Th>Owner</Th><Th>Target</Th></tr></thead>
                  <tbody>{r.actions.map((a) => <tr key={a.code}><Td className="font-mono text-xs">{a.code}</Td><Td>{a.categoryLabel}</Td><Td>{a.preventiveAction || a.correctiveAction}</Td><Td>{a.actionOwner || '-'}</Td><Td className="whitespace-nowrap">{formatDate(a.targetDate) || '-'}</Td></tr>)}</tbody>
                </Table></TableWrap>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>Critical (P1) tickets</CardTitle></CardHeader>
              <CardContent>
                {r.critical.length === 0 ? <p className="text-sm text-muted">No P1 tickets this month.</p> : (
                  <Table><thead><tr><Th>Ticket</Th><Th>Category</Th><Th>Status</Th><Th className="text-right">Age</Th></tr></thead>
                    <tbody>{r.critical.map((c) => <tr key={c.code}><Td className="font-mono text-xs">{c.code}</Td><Td>{c.category}</Td><Td>{c.status}</Td><Td className="text-right tabular">{c.ageDays} d</Td></tr>)}</tbody></Table>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Payroll Panchayat sessions</CardTitle></CardHeader>
              <CardContent>
                {r.campaigns.length === 0 ? <p className="text-sm text-muted">No campaign for this month.</p> : (
                  <Table><thead><tr><Th>Campaign</Th><Th className="text-right">Sessions</Th><Th className="text-right">Attended</Th><Th className="text-right">Attendance</Th></tr></thead>
                    <tbody>{r.campaigns.map((c) => <tr key={c.code}><Td><span className="font-mono text-xs">{c.code}</span></Td><Td className="text-right tabular">{c.sessions}</Td><Td className="text-right tabular">{c.completed}</Td><Td className="text-right tabular">{pct(c.attendance)}</Td></tr>)}</tbody></Table>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader><CardTitle>Definitions</CardTitle></CardHeader>
            <CardContent>
              <dl className="grid grid-cols-1 gap-3 text-sm md:grid-cols-2">
                {Object.entries(r.definitions).map(([k, v]) => <div key={k}><dt className="font-medium">{v.label}</dt><dd className="text-muted">{v.definition}</dd></div>)}
              </dl>
              <p className="mt-4 text-xs text-muted">These figures describe how payroll queries were handled. They are management information, not a statement of compliance with any law or regulation.</p>
            </CardContent>
          </Card>
        </article>
      )}
    </div>
  );
}
