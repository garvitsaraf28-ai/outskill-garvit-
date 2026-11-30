import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellOff, CheckCheck } from 'lucide-react';
import { Link } from 'react-router';
import { Button, EmptyState, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { get, post } from '@/lib/api';
import { cn, formatDateTime, timeAgo } from '@/lib/utils';

interface Note { id: number; kind: string; ticketId: string | null; title: string; link: string; readAt: number | null; createdAt: number }

export function NotificationsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['notifications'], queryFn: () => get<{ notifications: Note[] }>('/api/notifications') });
  const markAll = useMutation({ mutationFn: () => post('/api/notifications/read', {}), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
  const markOne = (id: number) => post('/api/notifications/read', { ids: [id] }).then(() => qc.invalidateQueries({ queryKey: ['notifications'] }));
  const unread = q.data?.notifications.filter((n) => !n.readAt).length ?? 0;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Notifications" description="Updates on your tickets and appointments. Details stay inside the portal." actions={unread > 0 && <Button variant="outline" size="sm" onClick={() => markAll.mutate()} loading={markAll.isPending}><CheckCheck />Mark all as read</Button>} />
      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : q.isPending ? <Skeleton className="h-64" /> : q.data.notifications.length === 0 ? (
        <EmptyState icon={<BellOff />} title="You are all caught up">New updates on your tickets will show up here.</EmptyState>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {q.data.notifications.map((n) => (
            <li key={n.id}>
              <Link to={n.link || '/'} onClick={() => !n.readAt && markOne(n.id)} className={cn('flex items-start gap-3 px-4 py-3.5 hover:bg-surface-2/70', !n.readAt && 'bg-brand-soft/50')}>
                <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-brand')} aria-hidden />
                <span className="flex-1">
                  <span className={cn('block text-sm', !n.readAt && 'font-medium')}>{n.title}{!n.readAt && <span className="sr-only"> (unread)</span>}</span>
                  <time className="text-xs text-muted" title={formatDateTime(n.createdAt)}>{timeAgo(n.createdAt)}</time>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
