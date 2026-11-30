// Printable case record for one ticket - for documentation kept alongside the
// portal. Everything except internal staff notes. Opening it is audited.

import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { PAYMENT_STATUS_LABELS, ROOT_CAUSE_LABELS, STATUS_LABELS, type PaymentStatus, type RootCauseCategory, type Status } from '@shared/constants';
import { Money, Timeline, type TimelineItem } from '@/components/domain';
import { Button, DefinitionList, ErrorState, Skeleton } from '@/components/ui';
import { get } from '@/lib/api';
import { formatDate, formatDateTime, monthLabel } from '@/lib/utils';

interface CaseRecordData {
  id: string; code: string; status: Status; payrollMonthLabel: string; payrollCycle: string; location: string; department: string; category: string; subcategory: string;
  title: string; description: string; expectedAmountPaise: number | null; actualAmountPaise: number | null; difference: { text: string } | null;
  previouslyReported: boolean; salaryUnpaid: boolean | null; preferredResolutionLabel: string; preferredContactTime: string;
  employee: { name: string; email: string; code: string; designation: string }; owner: { id: string; name: string } | null;
  createdAt: number; acknowledgedAt: number | null; resolutionCommunicatedAt: number | null; resolvedAt: number | null; closedAt: number | null;
  employeeConfirmation: string | null; reopenedCount: number; priority: string; team: string;
  adjustment: { discrepancyPaise: number | null; approvedCorrectionPaise: number | null; adjustmentPayrollMonth: string | null; paymentStatus: string; committedDate: string | null; actualCorrectionDate: string | null; notes: string } | null;
  rootCause: { category: string; description: string; confirmedError: boolean; preventable: boolean | null; correctiveAction: string; preventiveAction: string; actionOwner: string; targetDate: string | null } | null;
  feedback: { rating: number; comments: string } | null;
  previousTicket: { ticket_code: string } | null; duplicateOf: { ticket_code: string } | null;
  timeline: TimelineItem[]; internalNotesExcluded: number; generatedAt: number; generatedBy: string;
}

const yesNo = (v: boolean | null | undefined) => (v === null || v === undefined ? '' : v ? 'Yes' : 'No');

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="break-inside-avoid border-t border-line py-5">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">{title}</h2>
      {children}
    </section>
  );
}

export default function CaseRecord() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ['case-record', id], queryFn: () => get<CaseRecordData>(`/api/desk/tickets/${id}/record`), staleTime: 0, gcTime: 0 });
  const back = <Link to={`/desk/tickets/${id}`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" />Back to the ticket</Link>;
  if (q.error) return <div className="flex flex-col gap-4">{back}<ErrorState error={q.error} retry={() => q.refetch()} /></div>;
  const t = q.data;
  if (!t) return <Skeleton className="h-[640px]" />;
  return (
    <div className="mx-auto max-w-3xl">
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        {back}
        <Button onClick={() => window.print()}><Printer />Print or save as PDF</Button>
      </div>
      <article className="rounded-xl border border-line bg-surface p-6 shadow-card sm:p-8 print:border-0 print:p-0 print:shadow-none">
        <header className="flex flex-col gap-1 pb-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">The Payroll Panchayat · Case record · Confidential</p>
          <h1 className="text-xl font-semibold tracking-tight">{t.code} - {t.title}</h1>
          <p className="text-xs text-muted">Generated {formatDateTime(t.generatedAt)} by {t.generatedBy}. Status: {STATUS_LABELS[t.status] ?? t.status}.</p>
        </header>

        <Part title="Employee and query">
          <div className="grid grid-cols-1 items-start gap-x-8 gap-y-2 sm:grid-cols-2">
            <DefinitionList items={[
              ['Employee', t.employee.name], ['Employee ID', t.employee.code], ['Work email', t.employee.email], ['Designation', t.employee.designation],
              ['Location', t.location], ['Department', t.department],
            ]} />
            <DefinitionList items={[
              ['Payroll month', t.payrollMonthLabel], ['Payroll cycle', t.payrollCycle], ['Category', `${t.category} › ${t.subcategory}`],
              ['Priority', t.priority], ['Owner', t.owner?.name ?? 'Unassigned'], ['Team', t.team === 'finance' ? 'Finance' : 'People & Culture'],
            ]} />
          </div>
        </Part>

        <Part title="What the employee wrote">
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{t.description}</p>
          <div className="mt-4 grid grid-cols-1 items-start gap-x-8 gap-y-2 sm:grid-cols-2">
            <DefinitionList items={[
              ['Expected', <Money key="e" paise={t.expectedAmountPaise} />], ['Received', <Money key="r" paise={t.actualAmountPaise} />], ['Difference', t.difference?.text ?? ''],
            ]} />
            <DefinitionList items={[
              ['Salary fully unpaid', yesNo(t.salaryUnpaid)], ['Reported before', yesNo(t.previouslyReported)], ['Preferred resolution', t.preferredResolutionLabel],
              ['Contact time', t.preferredContactTime],
            ]} />
          </div>
        </Part>

        <Part title="Key dates">
          <div className="grid grid-cols-1 items-start gap-x-8 gap-y-2 sm:grid-cols-2">
            <DefinitionList items={[
              ['Submitted', formatDateTime(t.createdAt)], ['Acknowledged', formatDateTime(t.acknowledgedAt)], ['Resolution sent', formatDateTime(t.resolutionCommunicatedAt)],
            ]} />
            <DefinitionList items={[
              ['Resolved', formatDateTime(t.resolvedAt)], ['Closed', formatDateTime(t.closedAt)], ['Times reopened', String(t.reopenedCount)],
              ['Employee confirmation', t.employeeConfirmation ?? ''],
              ...(t.previousTicket ? [['Follows ticket', t.previousTicket.ticket_code] as [string, string]] : []),
              ...(t.duplicateOf ? [['Duplicate of', t.duplicateOf.ticket_code] as [string, string]] : []),
            ]} />
          </div>
        </Part>

        {t.adjustment && (
          <Part title="Salary correction">
            <div className="grid grid-cols-1 items-start gap-x-8 gap-y-2 sm:grid-cols-2">
              <DefinitionList items={[
                ['Discrepancy', <Money key="d" paise={t.adjustment.discrepancyPaise} sign />], ['Approved correction', <Money key="a" paise={t.adjustment.approvedCorrectionPaise} sign />],
                ['In payroll of', t.adjustment.adjustmentPayrollMonth ? monthLabel(t.adjustment.adjustmentPayrollMonth) : ''],
              ]} />
              <DefinitionList items={[
                ['Status', PAYMENT_STATUS_LABELS[t.adjustment.paymentStatus as PaymentStatus] ?? t.adjustment.paymentStatus],
                ['Committed date', t.adjustment.committedDate ? formatDate(t.adjustment.committedDate) : ''], ['Paid on', t.adjustment.actualCorrectionDate ? formatDate(t.adjustment.actualCorrectionDate) : ''],
              ]} />
            </div>
            {t.adjustment.notes && <p className="mt-3 whitespace-pre-wrap text-sm">{t.adjustment.notes}</p>}
          </Part>
        )}

        {t.rootCause && (
          <Part title="Root cause">
            <DefinitionList items={[
              ['Category', ROOT_CAUSE_LABELS[t.rootCause.category as RootCauseCategory] ?? t.rootCause.category], ['What happened', t.rootCause.description],
              ['Confirmed payroll error', yesNo(t.rootCause.confirmedError)], ['Preventable', yesNo(t.rootCause.preventable)],
              ['Corrective action', t.rootCause.correctiveAction], ['Preventive action', t.rootCause.preventiveAction],
              ['Action owner', t.rootCause.actionOwner], ['Target date', t.rootCause.targetDate ? formatDate(t.rootCause.targetDate) : ''],
            ]} />
          </Part>
        )}

        {t.feedback && (
          <Part title="Employee feedback">
            <DefinitionList items={[['Rating', `${t.feedback.rating} of 5`], ['Comments', t.feedback.comments]]} />
          </Part>
        )}

        <Part title="History">
          <Timeline items={t.timeline} staff absolute />
        </Part>

        <footer className="border-t border-line pt-4 text-xs leading-relaxed text-muted">
          {t.internalNotesExcluded > 0
            ? `${t.internalNotesExcluded} internal staff note${t.internalNotesExcluded === 1 ? ' is' : 's are'} not included in this record.`
            : 'This ticket has no internal staff notes.'}{' '}
          The complete ticket and its audit trail stay in The Payroll Panchayat. Store printed or saved copies only where IT has approved confidential HR records.
        </footer>
      </article>
    </div>
  );
}
