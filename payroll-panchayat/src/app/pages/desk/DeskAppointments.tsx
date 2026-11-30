import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Check, ChevronLeft, ChevronRight, MapPin, UserX, Video, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { addDays, isoDateIST } from '@shared/dates';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, EmptyState, ErrorState, Input, PageHeader, Skeleton } from '@/components/ui';
import { errorMessage, get, post } from '@/lib/api';
import { cn, formatDate, formatTime } from '@/lib/utils';

interface Slot { id: number; session_id: number; starts_at: number; ends_at: number; is_blocked: number; booking_id: number | null; booking_status: string | null; employee_name: string | null; ticket_id: string | null; ticket_code: string | null }
interface Session { id: number; campaign_code: string; mode: string; date: string; start_time: string; end_time: string; venue: string; meeting_link: string; location_name: string | null; hr_rep_name: string | null; status: string; slots: Slot[] }

export default function DeskAppointments() {
  const qc = useQueryClient();
  const [date, setDate] = useState(isoDateIST(Date.now()));
  const q = useQuery({ queryKey: ['desk-appointments', date], queryFn: () => get<{ date: string; sessions: Session[] }>(`/api/desk/appointments?date=${date}`) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['desk-appointments'] });
  const mark = useMutation({ mutationFn: ({ id, status }: { id: number; status: string }) => post(`/api/desk/bookings/${id}/status`, { status }), onSuccess: () => { toast.success('Updated'); refresh(); }, onError: (e) => toast.error(errorMessage(e)) });
  const block = useMutation({ mutationFn: ({ id, blocked }: { id: number; blocked: boolean }) => post(`/api/desk/slots/${id}/block`, { blocked }), onSuccess: refresh, onError: (e) => toast.error(errorMessage(e)) });
  const cancelSession = useMutation({ mutationFn: (id: number) => post<{ cancelledBookings: number }>(`/api/desk/sessions/${id}/cancel`), onSuccess: (r) => { toast.success(`Session cancelled. ${r.cancelledBookings} employee(s) notified.`); refresh(); }, onError: (e) => toast.error(errorMessage(e)) });

  return (
    <div>
      <PageHeader eyebrow="Service desk" title="Appointments" description="Day view of Payroll Panchayat sessions. Mark attendance, block slots or cancel a session." />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Button variant="outline" size="icon" aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}><ChevronLeft /></Button>
        <Input type="date" aria-label="Date" className="w-44" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        <Button variant="outline" size="icon" aria-label="Next day" onClick={() => setDate(addDays(date, 1))}><ChevronRight /></Button>
        <Button variant="ghost" size="sm" onClick={() => setDate(isoDateIST(Date.now()))}>Today</Button>
        <span className="ml-2 text-sm font-medium">{formatDate(date)}</span>
      </div>
      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : q.isPending ? <Skeleton className="h-72" /> : q.data.sessions.length === 0 ? (
        <EmptyState title="No sessions on this day">Create sessions from a campaign (Service desk › Campaigns).</EmptyState>
      ) : (
        <div className="flex flex-col gap-5">
          {q.data.sessions.map((s) => {
            const booked = s.slots.filter((x) => x.booking_status === 'booked').length;
            return (
              <Card key={s.id} className={s.status === 'cancelled' ? 'opacity-60' : ''}>
                <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      {s.mode === 'virtual' ? <Video className="size-4" aria-hidden /> : <MapPin className="size-4" aria-hidden />}
                      {s.start_time}-{s.end_time} · {s.mode === 'virtual' ? 'Virtual' : s.location_name ?? 'In person'}
                      <Badge>{s.campaign_code}</Badge>{s.status === 'cancelled' && <Badge tone="danger">Cancelled</Badge>}
                    </CardTitle>
                    <p className="mt-1 text-xs text-muted">{s.venue || s.meeting_link || ''}{s.hr_rep_name ? ` · ${s.hr_rep_name}` : ''} · {booked} booked of {s.slots.length}</p>
                  </div>
                  {s.status !== 'cancelled' && (
                    <Button variant="ghost" size="sm" className="text-red-700 dark:text-red-400" loading={cancelSession.isPending && cancelSession.variables === s.id}
                      onClick={() => { if (window.confirm('Cancel this session? Booked employees will be notified to rebook.')) cancelSession.mutate(s.id); }}><X />Cancel session</Button>
                  )}
                </CardHeader>
                <CardContent>
                  <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {s.slots.map((sl) => (
                      <li key={sl.id} className={cn('flex flex-col gap-1.5 rounded-lg border p-3 text-sm', sl.booking_status === 'booked' ? 'border-brand/40 bg-brand-soft' : sl.is_blocked ? 'border-dashed border-line bg-surface-2' : 'border-line')}>
                        <div className="flex items-center justify-between">
                          <span className="font-medium tabular">{formatTime(sl.starts_at)}-{formatTime(sl.ends_at)}</span>
                          {sl.booking_status ? <Badge tone={sl.booking_status === 'booked' ? 'brand' : sl.booking_status === 'completed' ? 'success' : 'warning'}>{sl.booking_status === 'no_show' ? 'No-show' : sl.booking_status}</Badge> : sl.is_blocked ? <Badge>Blocked</Badge> : <Badge tone="success">Free</Badge>}
                        </div>
                        {sl.employee_name && <p>{sl.employee_name}{sl.ticket_code && <> · <Link className="font-mono text-xs text-brand-text underline" to={`/desk/tickets/${sl.ticket_id}`}>{sl.ticket_code}</Link></>}</p>}
                        <div className="flex flex-wrap gap-1">
                          {sl.booking_status === 'booked' && sl.booking_id && <>
                            <Button size="sm" variant="outline" onClick={() => mark.mutate({ id: sl.booking_id!, status: 'completed' })}><Check />Attended</Button>
                            <Button size="sm" variant="ghost" onClick={() => mark.mutate({ id: sl.booking_id!, status: 'no_show' })}><UserX />No-show</Button>
                            <Button size="sm" variant="ghost" onClick={() => { if (window.confirm('Cancel this booking? The employee will be notified.')) mark.mutate({ id: sl.booking_id!, status: 'cancelled' }); }}><X />Cancel</Button>
                          </>}
                          {!sl.booking_status && s.status !== 'cancelled' && (
                            <Button size="sm" variant="ghost" onClick={() => block.mutate({ id: sl.id, blocked: !sl.is_blocked })}><Ban />{sl.is_blocked ? 'Unblock' : 'Block'}</Button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
