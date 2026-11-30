import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Megaphone, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { CAMPAIGN_STATUS_LABELS, CAMPAIGN_STATUSES, type CampaignStatus } from '@shared/constants';
import { addDays, addMonths, isoDateIST, monthLabel, payrollMonthFor } from '@shared/dates';
import { Badge, Button, Dialog, DialogContent, DialogFooter, EmptyState, ErrorState, Field, Input, PageHeader, Select, Skeleton, Table, TableWrap, Td, Textarea, Th } from '@/components/ui';
import { errorMessage, get, post } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate } from '@/lib/utils';
import { useMeta } from '../employee/Home';

export interface CampaignRow { id: number; code: string; name: string; payroll_month: string; opens_on: string; closes_on: string; status: CampaignStatus; location_id: number | null; location_name: string | null; announcement: string; tickets: number; open_tickets: number; bookings: number }

export const campaignTone = (s: string) => (s === 'open' ? 'success' : s === 'draft' ? 'neutral' : s === 'completed' || s === 'archived' ? 'neutral' : 'warning') as 'success' | 'neutral' | 'warning';

export function CampaignForm({ initial, onSubmit, busy, submitLabel, lockMonth }: {
  initial: { name: string; payrollMonth: string; opensOn: string; closesOn: string; status: CampaignStatus; locationId: string; announcement: string };
  onSubmit: (v: typeof initial) => void; busy: boolean; submitLabel: string; lockMonth?: boolean;
}) {
  const meta = useMeta();
  const [v, setV] = useState(initial);
  const months = [0, -1, -2, 1].map((i) => addMonths(payrollMonthFor(Date.now()), i));
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); onSubmit(v); }}>
      <Field label="Name" required>{(a) => <Input {...a} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={120} />}</Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Payroll month" required hint="The campaign code is PPC-YYYYMM.">{(a) => <Select {...a} disabled={lockMonth} value={v.payrollMonth} onChange={(e) => setV({ ...v, payrollMonth: e.target.value })}>{[...new Set([v.payrollMonth, ...months])].map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</Select>}</Field>
        <Field label="Location" hint="Leave as all locations for one company-wide campaign.">{(a) => <Select {...a} disabled={lockMonth} value={v.locationId} onChange={(e) => setV({ ...v, locationId: e.target.value })}><option value="">All locations</option>{meta.data?.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>}</Field>
        <Field label="Opens on" required>{(a) => <Input {...a} type="date" value={v.opensOn} onChange={(e) => setV({ ...v, opensOn: e.target.value })} />}</Field>
        <Field label="Submission deadline" required>{(a) => <Input {...a} type="date" value={v.closesOn} onChange={(e) => setV({ ...v, closesOn: e.target.value })} />}</Field>
      </div>
      <Field label="Status">{(a) => <Select {...a} value={v.status} onChange={(e) => setV({ ...v, status: e.target.value as CampaignStatus })}>{CAMPAIGN_STATUSES.map((s) => <option key={s} value={s}>{CAMPAIGN_STATUS_LABELS[s]}</option>)}</Select>}</Field>
      <Field label="Announcement" optional hint="Shown on every employee's home page while the campaign is open. No salary details.">{(a) => <Textarea {...a} rows={3} value={v.announcement} onChange={(e) => setV({ ...v, announcement: e.target.value })} maxLength={4000} />}</Field>
      <DialogFooter className="mt-2"><Button type="submit" loading={busy}>{submitLabel}</Button></DialogFooter>
    </form>
  );
}

export default function Campaigns() {
  const { user } = useSession();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['campaigns'], queryFn: () => get<{ campaigns: CampaignRow[] }>('/api/desk/campaigns') });
  const create = useMutation({
    mutationFn: (v: { name: string; payrollMonth: string; opensOn: string; closesOn: string; status: CampaignStatus; locationId: string; announcement: string }) =>
      post<{ id: number; code: string }>('/api/desk/campaigns', { ...v, locationId: v.locationId ? Number(v.locationId) : null, hrRepIds: [] }),
    onSuccess: (r) => { toast.success(`Campaign ${r.code} created`); qc.invalidateQueries({ queryKey: ['campaigns'] }); setOpen(false); nav(`/desk/campaigns/${r.id}`); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const pm = addMonths(payrollMonthFor(Date.now()), -1);
  const today = isoDateIST(Date.now());
  return (
    <div>
      <PageHeader eyebrow="Service desk" title="Payroll Panchayat campaigns" description="One campaign per payroll month (PPC-YYYYMM): an announcement, a submission window and appointment sessions."
        actions={user.isAdmin && <Button onClick={() => setOpen(true)}><Plus />New campaign</Button>} />
      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : q.isPending ? <Skeleton className="h-64" /> : q.data.campaigns.length === 0 ? (
        <EmptyState icon={<Megaphone />} title="No campaigns yet" action={user.isAdmin && <Button onClick={() => setOpen(true)}>Create the first campaign</Button>}>Create a campaign when salaries are credited to open the monthly Payroll Panchayat.</EmptyState>
      ) : (
        <TableWrap>
          <Table>
            <thead><tr><Th>Campaign</Th><Th>Payroll month</Th><Th>Window</Th><Th>Status</Th><Th className="text-right">Tickets</Th><Th className="text-right">Open</Th><Th className="text-right">Bookings</Th></tr></thead>
            <tbody>
              {q.data.campaigns.map((c) => (
                <tr key={c.id} className="hover:bg-surface-2/50">
                  <Td><Link className="font-medium hover:underline" to={`/desk/campaigns/${c.id}`}>{c.name}</Link><span className="block font-mono text-xs text-muted">{c.code}{c.location_name ? ` · ${c.location_name}` : ''}</span></Td>
                  <Td>{monthLabel(c.payroll_month)}</Td>
                  <Td className="whitespace-nowrap">{formatDate(c.opens_on)} - {formatDate(c.closes_on)}</Td>
                  <Td><Badge tone={campaignTone(c.status)}>{CAMPAIGN_STATUS_LABELS[c.status]}</Badge></Td>
                  <Td className="text-right tabular">{c.tickets}</Td>
                  <Td className="text-right tabular">{c.open_tickets}</Td>
                  <Td className="text-right tabular">{c.bookings}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="New campaign" wide>
          <CampaignForm busy={create.isPending} submitLabel="Create campaign" onSubmit={(v) => create.mutate(v)}
            initial={{ name: `Payroll Panchayat - ${monthLabel(pm)}`, payrollMonth: pm, opensOn: today, closesOn: addDays(today, 10), status: 'draft', locationId: '', announcement: '' }} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
