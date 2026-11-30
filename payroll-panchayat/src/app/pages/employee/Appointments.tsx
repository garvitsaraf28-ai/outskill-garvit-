import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, CalendarX2, MapPin, Video } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Badge, Button, Callout, Card, CardContent, CardHeader, CardTitle, Dialog, DialogContent, DialogFooter, EmptyState, ErrorState, Field, PageHeader, Select, Skeleton } from '@/components/ui';
import { errorMessage, get, post } from '@/lib/api';
import { formatDate, formatTime } from '@/lib/utils';
import { useMeta } from './Home';

interface Booking { id: number; status: string; sessionId: number; campaignId: number; slotId: number; startsAt: number; endsAt: number; mode: string; venue: string; meetingLink: string; campaignCode: string; ticketId: string | null; ticketCode: string | null }
interface SessionRow { id: number; campaignId: number; campaignCode: string; campaignName: string; mode: string; date: string; startTime: string; endTime: string; slotMinutes: number; venue: string; location: string | null; slots: { id: number; startsAt: number; endsAt: number }[] }

export function AppointmentsPage() {
  const qc = useQueryClient();
  const meta = useMeta();
  const q = useQuery({ queryKey: ['appointments'], queryFn: () => get<{ mine: Booking[]; sessions: SessionRow[] }>('/api/appointments') });
  const [pick, setPick] = useState<{ slot: SessionRow['slots'][number]; session: SessionRow } | null>(null);
  const [ticketId, setTicketId] = useState('');
  const refresh = () => { qc.invalidateQueries({ queryKey: ['appointments'] }); qc.invalidateQueries({ queryKey: ['me-summary'] }); };
  const live = q.data?.mine.filter((b) => b.status === 'booked' && b.endsAt > Date.now()) ?? [];
  const reschedule = (s: SessionRow) => live.find((b) => b.campaignId === s.campaignId);

  const book = useMutation({
    mutationFn: async () => {
      if (!pick) return;
      const existing = reschedule(pick.session);
      if (existing) await post(`/api/appointments/${existing.id}/reschedule`, { slotId: pick.slot.id, ticketId: ticketId || null });
      else await post('/api/appointments', { slotId: pick.slot.id, ticketId: ticketId || null });
    },
    onSuccess: () => { toast.success('Your slot is booked'); setPick(null); setTicketId(''); refresh(); },
    onError: (e) => { toast.error(errorMessage(e)); refresh(); },
  });
  const cancel = useMutation({ mutationFn: (id: number) => post(`/api/appointments/${id}/cancel`), onSuccess: () => { toast.success('Booking cancelled'); refresh(); }, onError: (e) => toast.error(errorMessage(e)) });

  const byDate = new Map<string, SessionRow[]>();
  for (const s of q.data?.sessions ?? []) byDate.set(s.date, [...(byDate.get(s.date) ?? []), s]);

  return (
    <div>
      <PageHeader title="Payroll Panchayat appointments" description="Book a short slot with People & Culture - in person at your office or online. One booking per Panchayat; you can reschedule up to a few hours before." />
      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : q.isPending ? <Skeleton className="h-72" /> : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <section aria-labelledby="avail" className="flex flex-col gap-4">
            <h2 id="avail" className="text-base font-semibold">Available slots</h2>
            {byDate.size === 0 ? (
              <EmptyState icon={<CalendarX2 />} title="No sessions open right now">People &amp; Culture publishes sessions when a Payroll Panchayat opens. You can still raise a ticket any time.</EmptyState>
            ) : [...byDate.entries()].map(([date, sessions]) => (
              <Card key={date}>
                <CardHeader><CardTitle>{formatDate(date)}</CardTitle></CardHeader>
                <CardContent className="flex flex-col gap-5">
                  {sessions.map((s) => (
                    <div key={s.id}>
                      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                        {s.mode === 'virtual' ? <Badge tone="info"><Video className="size-3" />Virtual</Badge> : <Badge tone="brand"><MapPin className="size-3" />{s.location ?? 'In person'}</Badge>}
                        <span className="text-muted">{s.startTime}-{s.endTime} IST · {s.slotMinutes} min slots{s.venue ? ` · ${s.venue}` : ''}</span>
                        <Badge>{s.campaignCode}</Badge>
                      </div>
                      {s.slots.length === 0 ? <p className="text-sm text-muted">Fully booked.</p> : (
                        <div className="flex flex-wrap gap-2">
                          {s.slots.map((sl) => (
                            <Button key={sl.id} variant="outline" size="sm" className="tabular" onClick={() => setPick({ slot: sl, session: s })} aria-label={`Book ${formatTime(sl.startsAt)} on ${formatDate(date)}`}>
                              {formatTime(sl.startsAt)}
                            </Button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </CardContent>
              </Card>
            ))}
          </section>
          <aside className="flex flex-col gap-4">
            <h2 className="text-base font-semibold">Your bookings</h2>
            {(q.data.mine.length === 0) ? <p className="text-sm text-muted">No bookings yet.</p> : q.data.mine.map((b) => (
              <Card key={b.id} className={b.status !== 'booked' ? 'opacity-70' : ''}>
                <CardContent className="flex flex-col gap-1.5 pt-5 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{formatDate(b.startsAt)}</span>
                    <Badge tone={b.status === 'booked' ? 'success' : b.status === 'completed' ? 'brand' : 'neutral'}>{b.status === 'no_show' ? 'Missed' : b.status[0].toUpperCase() + b.status.slice(1)}</Badge>
                  </div>
                  <p className="tabular">{formatTime(b.startsAt)}-{formatTime(b.endsAt)} IST</p>
                  <p className="text-muted">{b.mode === 'virtual' ? 'Virtual' : b.venue || 'In person'}</p>
                  {b.mode === 'virtual' && b.meetingLink && b.status === 'booked' && <a className="text-brand-text underline" href={b.meetingLink} target="_blank" rel="noopener noreferrer">Join link</a>}
                  {b.ticketCode && <p className="text-xs">For <Link className="font-mono text-brand-text underline" to={`/tickets/${b.ticketId}`}>{b.ticketCode}</Link></p>}
                  {b.status === 'booked' && b.startsAt > Date.now() && (
                    <Button variant="ghost" size="sm" className="mt-1 self-start text-red-700 dark:text-red-400" loading={cancel.isPending && cancel.variables === b.id} onClick={() => cancel.mutate(b.id)}>Cancel booking</Button>
                  )}
                </CardContent>
              </Card>
            ))}
          </aside>
        </div>
      )}

      <Dialog open={!!pick} onOpenChange={(o) => !o && setPick(null)}>
        {pick && (
          <DialogContent title="Confirm your slot" description={`${formatDate(pick.slot.startsAt)}, ${formatTime(pick.slot.startsAt)}-${formatTime(pick.slot.endsAt)} IST · ${pick.session.mode === 'virtual' ? 'Virtual' : pick.session.venue || pick.session.location || 'In person'}`}>
            {reschedule(pick.session) && <Callout tone="warning" className="mb-4">This replaces your current booking for {pick.session.campaignCode}.</Callout>}
            <Field label="Which ticket is this about?" optional hint="Linking a ticket lets People & Culture prepare beforehand.">
              {(a) => (
                <Select {...a} value={ticketId} onChange={(e) => setTicketId(e.target.value)}>
                  <option value="">A general question</option>
                  {meta.data?.myTickets.map((t) => <option key={t.id} value={t.id}>{t.code} - {t.title}</option>)}
                </Select>
              )}
            </Field>
            <DialogFooter>
              <Button variant="outline" onClick={() => setPick(null)}>Back</Button>
              <Button onClick={() => book.mutate()} loading={book.isPending}><CalendarDays />Book slot</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
