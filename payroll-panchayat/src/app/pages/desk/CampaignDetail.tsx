import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CalendarPlus, MapPin, Pencil, Video } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { CAMPAIGN_STATUS_LABELS, type CampaignStatus } from '@shared/constants';
import { addDays, isoDateIST, monthLabel } from '@shared/dates';
import { CopyButton } from '@/components/domain';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, ChoiceCards, Dialog, DialogContent, DialogFooter, EmptyState, ErrorState, Field, Input, PageHeader, Select, Skeleton, Table, TableWrap, Td, Th } from '@/components/ui';
import { errorMessage, get, patch, post } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate } from '@/lib/utils';
import { useMeta } from '../employee/Home';
import { CampaignForm, campaignTone } from './Campaigns';
import { useAssignees } from './shared';

interface Detail {
  campaign: { id: number; code: string; name: string; payroll_month: string; opens_on: string; closes_on: string; status: CampaignStatus; location_id: number | null; announcement: string };
  hrReps: { id: string; name: string }[];
  sessions: { id: number; mode: string; date: string; start_time: string; end_time: string; slot_minutes: number; max_appointments: number | null; venue: string; meeting_link: string; status: string; location_name: string | null; hr_rep_name: string | null; slots: number; blocked: number; booked: number }[];
  link: string;
}
interface Report { total: number; resolved: number; unresolved: { id: string; code: string; title: string; status: string; priority: string; owner: string; committedDateLabel: string; correction: string | null }[] }

export default function CampaignDetail() {
  const { id } = useParams();
  const { user } = useSession();
  const qc = useQueryClient();
  const meta = useMeta();
  const reps = useAssignees();
  const q = useQuery({ queryKey: ['campaign', id], queryFn: () => get<Detail>(`/api/desk/campaigns/${id}`) });
  const report = useQuery({ queryKey: ['campaign-report', id], queryFn: () => get<Report>(`/api/desk/campaigns/${id}/report`) });
  const [edit, setEdit] = useState(false);
  const [sessionOpen, setSessionOpen] = useState(false);
  const [s, setS] = useState({ mode: 'in_person', locationId: '', date: addDays(isoDateIST(Date.now()), 3), startTime: '14:00', endTime: '16:00', slotMinutes: '15', maxAppointments: '', hrRepId: '', venue: '', meetingLink: '' });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['campaign', id] }); qc.invalidateQueries({ queryKey: ['campaigns'] }); };
  const save = useMutation({
    mutationFn: (v: { name: string; payrollMonth: string; opensOn: string; closesOn: string; status: CampaignStatus; locationId: string; announcement: string }) =>
      patch(`/api/desk/campaigns/${id}`, { ...v, locationId: v.locationId ? Number(v.locationId) : null, hrRepIds: q.data?.hrReps.map((r) => r.id) ?? [] }),
    onSuccess: () => { toast.success('Campaign updated'); setEdit(false); refresh(); }, onError: (e) => toast.error(errorMessage(e)),
  });
  const addSession = useMutation({
    mutationFn: () => post<{ slots: number }>(`/api/desk/campaigns/${id}/sessions`, {
      mode: s.mode, locationId: s.locationId ? Number(s.locationId) : null, date: s.date, startTime: s.startTime, endTime: s.endTime, slotMinutes: Number(s.slotMinutes),
      maxAppointments: s.maxAppointments ? Number(s.maxAppointments) : null, hrRepId: s.hrRepId || null, venue: s.venue, meetingLink: s.meetingLink,
    }),
    onSuccess: (r) => { toast.success(`Session created with ${r.slots} slots`); setSessionOpen(false); refresh(); }, onError: (e) => toast.error(errorMessage(e)),
  });

  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Skeleton className="h-96" />;
  const c = q.data.campaign;
  return (
    <div>
      <Link to="/desk/campaigns" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" />Campaigns</Link>
      <PageHeader eyebrow={<span className="font-mono normal-case tracking-normal">{c.code}</span>} title={c.name}
        description={`${monthLabel(c.payroll_month)} payroll · submissions ${formatDate(c.opens_on)} to ${formatDate(c.closes_on)}`}
        actions={<><Badge tone={campaignTone(c.status)}>{CAMPAIGN_STATUS_LABELS[c.status]}</Badge>{user.isAdmin && <Button variant="outline" size="sm" onClick={() => setEdit(true)}><Pencil />Edit</Button>}</>} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader className="flex-row items-center justify-between"><CardTitle>Sessions</CardTitle>{(user.isHr || user.isAdmin) && <Button size="sm" onClick={() => setSessionOpen(true)}><CalendarPlus />Add session</Button>}</CardHeader>
            <CardContent>
              {q.data.sessions.length === 0 ? <EmptyState title="No sessions yet">Add in-person sessions per office, or a virtual session for everyone.</EmptyState> : (
                <ul className="divide-y divide-line">
                  {q.data.sessions.map((x) => (
                    <li key={x.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                      {x.mode === 'virtual' ? <Video className="size-4 text-muted" aria-hidden /> : <MapPin className="size-4 text-muted" aria-hidden />}
                      <span className="font-medium">{formatDate(x.date)} · {x.start_time}-{x.end_time}</span>
                      <span className="text-muted">{x.mode === 'virtual' ? 'Virtual' : x.location_name ?? 'In person'}{x.venue ? ` · ${x.venue}` : ''}{x.hr_rep_name ? ` · ${x.hr_rep_name}` : ''}</span>
                      <span className="ml-auto tabular text-muted">{x.booked}/{x.slots - x.blocked} booked</span>
                      {x.status === 'cancelled' && <Badge tone="danger">Cancelled</Badge>}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Completion report</CardTitle></CardHeader>
            <CardContent>
              {report.isPending ? <Skeleton className="h-32" /> : report.error ? <ErrorState error={report.error} /> : (
                <>
                  <p className="mb-3 text-sm">{report.data.resolved} of {report.data.total} tickets resolved or closed. {report.data.unresolved.length} still need action{report.data.unresolved.length ? ' (including open corrections)' : ''}.</p>
                  {report.data.unresolved.length > 0 && (
                    <TableWrap>
                      <Table>
                        <thead><tr><Th>Ticket</Th><Th>Status</Th><Th>Owner</Th><Th>Committed date</Th></tr></thead>
                        <tbody>
                          {report.data.unresolved.map((r) => (
                            <tr key={r.id}>
                              <Td><Link className="font-mono text-xs text-brand-text underline" to={`/desk/tickets/${r.id}`}>{r.code}</Link><span className="block max-w-72 truncate">{r.title}</span></Td>
                              <Td>{r.status}{r.correction && <span className="block text-xs text-muted">Correction: {r.correction}</span>}</Td>
                              <Td>{r.owner}</Td>
                              <Td>{r.committedDateLabel || <span className="text-muted">Not set</span>}</Td>
                            </tr>
                          ))}
                        </tbody>
                      </Table>
                    </TableWrap>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
        <aside className="flex flex-col gap-6">
          <Card>
            <CardHeader><CardTitle>Share with employees</CardTitle></CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              <p className="break-all rounded-lg bg-surface-2 p-2 font-mono text-xs">{q.data.link}</p>
              <CopyButton text={q.data.link} label="Copy link" />
              <p className="text-xs text-muted">Employees sign in with Google first. Share the link, not ticket details, in announcements.</p>
            </CardContent>
          </Card>
          {c.announcement && <Card><CardHeader><CardTitle>Announcement</CardTitle></CardHeader><CardContent className="text-sm">{c.announcement}</CardContent></Card>}
        </aside>
      </div>

      <Dialog open={edit} onOpenChange={setEdit}>
        <DialogContent title="Edit campaign" wide>
          <CampaignForm lockMonth busy={save.isPending} submitLabel="Save changes" onSubmit={(v) => save.mutate(v)}
            initial={{ name: c.name, payrollMonth: c.payroll_month, opensOn: c.opens_on, closesOn: c.closes_on, status: c.status, locationId: c.location_id ? String(c.location_id) : '', announcement: c.announcement }} />
        </DialogContent>
      </Dialog>
      <Dialog open={sessionOpen} onOpenChange={setSessionOpen}>
        <DialogContent title="Add a session" description="Slots are created automatically for the time window." wide>
          <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); addSession.mutate(); }}>
            <ChoiceCards name="mode" value={s.mode} onChange={(v) => setS({ ...s, mode: v })} options={[{ value: 'in_person', label: 'In person', icon: <MapPin className="size-4" /> }, { value: 'virtual', label: 'Virtual', icon: <Video className="size-4" /> }]} />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {s.mode === 'in_person' && <Field label="Office" required>{(a) => <Select {...a} value={s.locationId} onChange={(e) => setS({ ...s, locationId: e.target.value })}><option value="">Choose…</option>{meta.data?.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>}</Field>}
              <Field label="Date" required>{(a) => <Input {...a} type="date" value={s.date} onChange={(e) => setS({ ...s, date: e.target.value })} />}</Field>
              <Field label="Start (IST)" required>{(a) => <Input {...a} type="time" value={s.startTime} onChange={(e) => setS({ ...s, startTime: e.target.value })} />}</Field>
              <Field label="End (IST)" required>{(a) => <Input {...a} type="time" value={s.endTime} onChange={(e) => setS({ ...s, endTime: e.target.value })} />}</Field>
              <Field label="Slot length">{(a) => <Select {...a} value={s.slotMinutes} onChange={(e) => setS({ ...s, slotMinutes: e.target.value })}>{['10', '15', '20', '30'].map((m) => <option key={m} value={m}>{m} minutes</option>)}</Select>}</Field>
              <Field label="Maximum bookings" optional>{(a) => <Input {...a} type="number" min={1} max={200} value={s.maxAppointments} onChange={(e) => setS({ ...s, maxAppointments: e.target.value })} />}</Field>
              <Field label="HR representative" optional>{(a) => <Select {...a} value={s.hrRepId} onChange={(e) => setS({ ...s, hrRepId: e.target.value })}><option value="">-</option>{reps.data?.users.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>}</Field>
              {s.mode === 'in_person'
                ? <Field label="Venue" optional>{(a) => <Input {...a} value={s.venue} onChange={(e) => setS({ ...s, venue: e.target.value })} maxLength={200} />}</Field>
                : <Field label="Meeting link" optional hint="Company Google Meet link">{(a) => <Input {...a} type="url" value={s.meetingLink} onChange={(e) => setS({ ...s, meetingLink: e.target.value })} />}</Field>}
            </div>
            <DialogFooter><Button type="submit" loading={addSession.isPending} disabled={s.mode === 'in_person' && !s.locationId}>Create session</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
