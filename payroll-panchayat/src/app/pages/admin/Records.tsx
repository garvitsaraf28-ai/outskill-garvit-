// Records & data: where everything employees write is saved, how to keep
// documentation alongside it (case records, register, message log, audit log)
// and how records are kept and backed up. Admin only.

import { useMutation, useQuery } from '@tanstack/react-query';
import { Download, FileClock, FileText, Printer, ScrollText } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import {
  Button, Callout, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, Dialog, DialogContent, DialogFooter, ErrorState, Skeleton, Table, TableWrap, Td, Th,
} from '@/components/ui';
import { errorMessage, get } from '@/lib/api';
import { downloadPagedCsv, todayIST } from '@/lib/download';
import { formatDate, num } from '@/lib/utils';

interface Summary {
  counts: {
    people: number; activePeople: number; tickets: number; openTickets: number; messages: number; internalNotes: number; statusChanges: number;
    corrections: number; rootCauses: number; feedback: number; bookings: number; auditEntries: number; oldestTicketAt: number | null; oldestAuditAt: number | null;
  };
  retentionMonths: number;
  database: string;
}

const WHO_ALL = 'The employee, People & Culture for their location, Finance when brought in, admins';
const WHO_STAFF = 'People & Culture, Finance (their tickets), admins - never the employee';

function DownloadCard({ icon, title, children, path, file, label }: { icon: ReactNode; title: string; children: ReactNode; path: string; file: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [ok, setOk] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const m = useMutation({
    mutationFn: () => downloadPagedCsv(path, `${file}-${todayIST()}.csv`, (done, total) => setProgress({ done, total })),
    onSuccess: (n) => { toast.success(`Downloaded ${num(n)} rows. The download is recorded in the audit log.`); setOpen(false); setOk(false); setProgress(null); },
    onError: (e) => { toast.error(errorMessage(e)); setProgress(null); },
  });
  return (
    <Card>
      <CardHeader className="flex-row items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-text [&_svg]:size-[18px]" aria-hidden>{icon}</span>
        <div className="min-w-0"><CardTitle as="h3">{title}</CardTitle><CardDescription>{children}</CardDescription></div>
      </CardHeader>
      <CardContent><Button variant="outline" size="sm" onClick={() => setOpen(true)}><Download />{label}</Button></CardContent>
      {open && (
        <Dialog open onOpenChange={(o) => { if (!o && !m.isPending) { setOpen(false); setOk(false); } }}>
          <DialogContent title={`Download: ${title}`} description="This file contains confidential payroll information.">
            <div className="flex flex-col gap-3 text-sm">
              <p>It includes names, employee IDs, amounts and what employees wrote. Internal staff notes are never included. The download is recorded in the audit log under your name.</p>
              <p>Keep it only in a location IT has approved for confidential HR records, with access limited to the people who need it. Do not email it widely, share it by public link or put it in an open shared folder.</p>
              <label className="flex items-start gap-3"><Checkbox className="mt-0.5" checked={ok} onCheckedChange={(v) => setOk(v === true)} /><span>I understand and will store the file securely.</span></label>
              {progress && <p role="status" className="text-muted">Fetching {num(progress.done)} of {num(progress.total)} rows…</p>}
            </div>
            <DialogFooter>
              <Button variant="outline" disabled={m.isPending} onClick={() => { setOpen(false); setOk(false); }}>Cancel</Button>
              <Button disabled={!ok} loading={m.isPending} onClick={() => m.mutate()}><Download />Download</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}

export function RecordsPage() {
  const q = useQuery({ queryKey: ['records-summary'], queryFn: () => get<Summary>('/api/admin/records/summary') });
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Skeleton className="h-[640px]" />;
  const { counts: c, retentionMonths } = q.data;
  const rows: [string, string, string, ReactNode][] = [
    ['Tickets', 'What the employee submitted: category, payroll month, title, description and any amounts', WHO_ALL, <>{num(c.tickets)}<span className="block text-xs text-muted">{num(c.openTickets)} open</span></>],
    ['Messages', 'The conversation on each ticket, including information requests and resolution notes', WHO_ALL, num(c.messages)],
    ['Internal notes', 'Notes staff write to each other on a ticket', WHO_STAFF, num(c.internalNotes)],
    ['Status history', 'Every status change, with who made it and when', WHO_ALL, num(c.statusChanges)],
    ['Salary corrections', 'Discrepancy, approved correction, payroll month and payment status', 'Finance, People & Culture, admins; the employee sees its status and dates', num(c.corrections)],
    ['Root causes', 'Why the issue happened and the preventive action', WHO_STAFF, num(c.rootCauses)],
    ['Feedback', 'Rating and comments after resolution', 'The employee and the staff who can see the ticket', num(c.feedback)],
    ['Appointments', 'Panchayat session bookings', 'The employee, People & Culture, admins', num(c.bookings)],
    ['Access list', 'Work email, name, employee ID, location, department, designation, roles', 'Admins', <>{num(c.people)}<span className="block text-xs text-muted">{num(c.activePeople)} with access</span></>],
    ['Audit log', 'Sign-ins, changes, record views and downloads, with who and when', 'Admins', num(c.auditEntries)],
  ];
  return (
    <div className="flex flex-col gap-5">
      <Callout tone="brand" title="Everything is saved together, in one place">
        Every ticket, message, status change, correction and piece of feedback is saved in the portal&apos;s own database, inside the company&apos;s Cloudflare account.
        Nothing depends on spreadsheets, email threads or chat. Each ticket keeps its complete history with it, and every view of records, download and change is written to the audit log.
      </Callout>

      <Card>
        <CardHeader><CardTitle>What is saved</CardTitle><CardDescription>Live counts from the database. Nobody else&apos;s tickets are ever visible to an employee.</CardDescription></CardHeader>
        <CardContent>
          <TableWrap tabIndex={0} role="region" aria-label="What is saved, by record">
            <Table>
              <thead><tr><Th>Record</Th><Th>What it contains</Th><Th>Who can see it</Th><Th className="text-right">Count</Th></tr></thead>
              <tbody>
                {rows.map(([name, what, who, n]) => (
                  <tr key={name}><Td className="font-medium">{name}</Td><Td className="min-w-56 text-muted">{what}</Td><Td className="min-w-48 text-muted">{who}</Td><Td className="whitespace-nowrap text-right tabular">{n}</Td></tr>
                ))}
              </tbody>
            </Table>
          </TableWrap>
          <p className="mt-3 text-xs text-muted">
            Oldest ticket: {c.oldestTicketAt ? formatDate(c.oldestTicketAt) : 'none yet'} · Audit log since: {c.oldestAuditAt ? formatDate(c.oldestAuditAt) : 'none yet'}
          </p>
        </CardContent>
      </Card>

      <section aria-labelledby="docs-h" className="flex flex-col gap-3">
        <div>
          <h2 id="docs-h" className="text-[15px] font-semibold">Documentation, side by side</h2>
          <p className="text-sm text-muted">Use these to keep formal records alongside the portal. Downloads are built page by page, so even very large records work.</p>
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="flex-row items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-text [&_svg]:size-[18px]" aria-hidden><Printer /></span>
              <div className="min-w-0"><CardTitle as="h3">Case record for one ticket</CardTitle>
                <CardDescription>A complete, printable record of a single ticket: details, conversation, status history, correction, root cause and feedback. Open any ticket and choose Case record, then print or save as PDF.</CardDescription></div>
            </CardHeader>
            <CardContent><Button asChild variant="outline" size="sm"><Link to="/desk/tickets?view=all">Open the ticket queue</Link></Button></CardContent>
          </Card>
          <DownloadCard icon={<FileText />} title="Ticket register" path="/api/admin/records/register.csv" file="payroll-panchayat-register" label="Download register (CSV)">
            One row per ticket with every detail: what the employee wrote, amounts, dates, owner, resolution notes, correction, root cause and feedback.
          </DownloadCard>
          <DownloadCard icon={<ScrollText />} title="Message log" path="/api/admin/records/messages.csv" file="payroll-panchayat-messages" label="Download messages (CSV)">
            Every message the employee could see, in order, ticket by ticket. Internal notes are not included.
          </DownloadCard>
          <Card>
            <CardHeader className="flex-row items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-text [&_svg]:size-[18px]" aria-hidden><FileClock /></span>
              <div className="min-w-0"><CardTitle as="h3">Audit log and monthly report</CardTitle>
                <CardDescription>Who did what and when, and the monthly summary for leadership.</CardDescription></div>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm"><Link to="/admin/audit">Audit log</Link></Button>
              <Button asChild variant="outline" size="sm"><Link to="/insights/report">Monthly report</Link></Button>
            </CardContent>
          </Card>
        </div>
      </section>

      <Card>
        <CardHeader><CardTitle>Keeping and backing up records</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm leading-relaxed">
          <p><strong>Retention:</strong> closed tickets are kept for {retentionMonths} months, then an admin deletes them from <Link to="/admin/retention" className="text-brand-text underline underline-offset-2">Data retention</Link>. Nothing is deleted automatically.</p>
          <p><strong>Backups:</strong> Cloudflare keeps a short point-in-time history of the database that IT can restore from (how far back depends on the plan - IT should confirm the current limit). For a lasting archive, IT exports the whole database each month. The steps are in docs/BACKUP_RECOVERY.md.</p>
          <p><strong>Where copies go:</strong> exports and downloads belong only in a location IT has approved for confidential HR records, never in a public link or an open shared folder.</p>
        </CardContent>
      </Card>
    </div>
  );
}
