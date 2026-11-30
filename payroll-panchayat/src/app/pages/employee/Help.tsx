import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, BookOpen, FileQuestion, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Markdown } from '@/components/domain';
import { Badge, Button, Callout, Card, CardContent, EmptyState, ErrorState, Input, PageHeader, Skeleton } from '@/components/ui';
import { get } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate } from '@/lib/utils';
import { useMeta } from './Home';

interface Article { id: number; slug: string; title: string; categoryId: number | null; status: string; updatedAt: number }

export function HelpPage() {
  const { user } = useSession();
  const meta = useMeta();
  const q = useQuery({ queryKey: ['kb'], queryFn: () => get<{ articles: Article[] }>('/api/kb') });
  const [term, setTerm] = useState('');
  const list = useMemo(() => (q.data?.articles ?? []).filter((a) => a.title.toLowerCase().includes(term.toLowerCase())), [q.data, term]);
  const catName = (id: number | null) => meta.data?.categories.find((c) => c.id === id)?.name ?? 'General';
  const groups = new Map<string, Article[]>();
  for (const a of list) groups.set(catName(a.categoryId), [...(groups.get(catName(a.categoryId)) ?? []), a]);
  const drafts = (q.data?.articles ?? []).some((a) => a.status === 'draft');

  return (
    <div>
      <PageHeader title="Help & FAQs" description="Answers to common payroll questions, approved by People & Culture." />
      {(user.isHr || user.isAdmin) && drafts && (
        <Callout tone="warning" className="mb-5" title="You are seeing drafts">
          Articles marked Draft are visible only to People &amp; Culture and admins until an admin approves and publishes them{user.isAdmin ? ' (Admin › Knowledge base)' : ''}.
        </Callout>
      )}
      <div className="relative mb-5 max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <Input className="pl-9" placeholder="Search articles" aria-label="Search articles" value={term} onChange={(e) => setTerm(e.target.value)} />
      </div>
      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : q.isPending ? <Skeleton className="h-64" /> : list.length === 0 ? (
        <EmptyState icon={<FileQuestion />} title={term ? 'No matching articles' : 'Help articles are on their way'} action={<Button asChild><Link to="/tickets/new">Raise a ticket</Link></Button>}>
          {term ? 'Try a different word, or raise a ticket and we will answer directly.' : 'People & Culture is reviewing the help articles. Until they are published, raise a ticket and we will answer directly.'}
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {[...groups.entries()].map(([g, arts]) => (
            <Card key={g}>
              <CardContent className="pt-5">
                <h2 className="mb-3 text-sm font-semibold text-muted">{g}</h2>
                <ul className="flex flex-col gap-1">
                  {arts.map((a) => (
                    <li key={a.id}>
                      <Link to={`/help/${a.slug}`} className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-surface-2">
                        <BookOpen className="size-4 shrink-0 text-muted" aria-hidden />
                        <span className="flex-1">{a.title}</span>
                        {a.status === 'draft' && <Badge tone="warning">Draft</Badge>}
                      </Link>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export function ArticlePage() {
  const { slug } = useParams();
  const q = useQuery({ queryKey: ['kb', slug], queryFn: () => get<{ title: string; body: string; status: string; updatedAt: number; approvedAt: number | null }>(`/api/kb/${slug}`) });
  return (
    <div className="mx-auto max-w-3xl">
      <Link to="/help" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" />Help &amp; FAQs</Link>
      {q.error ? <ErrorState error={q.error} /> : q.isPending ? <Skeleton className="h-96" /> : (
        <article>
          <h1 className="text-2xl font-semibold tracking-tight">{q.data.title}</h1>
          <p className="mt-1 flex items-center gap-2 text-xs text-muted">
            {q.data.status === 'draft' ? <Badge tone="warning">Draft - not yet approved</Badge> : <span>Approved {formatDate(q.data.approvedAt ?? q.data.updatedAt)}</span>}
          </p>
          <Card className="mt-5"><CardContent className="pt-5"><Markdown>{q.data.body}</Markdown></CardContent></Card>
          <Callout tone="brand" className="mt-6" title="Still unsure?">This article is general guidance. For anything specific to your pay, <Link className="font-medium underline" to="/tickets/new">raise a ticket</Link>.</Callout>
        </article>
      )}
    </div>
  );
}
