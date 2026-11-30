import { Archive, CalendarCog, ClipboardList, FileClock, FileUp, Library, ListTree, Rocket, Settings, ShieldCheck, UserRoundCog, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router';
import { PageHeader } from '@/components/ui';
import { useSession } from '@/lib/session';
import { cn } from '@/lib/utils';
import { PeoplePage, RosterPage } from './People';
import { CategoriesPage, SettingsPage, SlaPage } from './Config';
import { AuditPage, CyclesPage, FormerAccessPage, KbEditor, KbPage, RetentionPage } from './Ops';
import { GoLivePage } from './GoLive';
import { RecordsPage } from './Records';

interface Section { path: string; label: string; icon: ReactNode; element: ReactNode; allowed: boolean }

export default function Admin() {
  const { user } = useSession();
  const a = user.isAdmin, hr = user.isHr, fin = user.isFinance;
  const sections: Section[] = [
    { path: 'go-live', label: 'Go-live checklist', icon: <Rocket />, element: <GoLivePage />, allowed: a },
    { path: 'people', label: 'Access list & roles', icon: <Users />, element: <PeoplePage />, allowed: a },
    { path: 'roster', label: 'Roster import', icon: <FileUp />, element: <RosterPage />, allowed: a },
    { path: 'records', label: 'Records & data', icon: <Archive />, element: <RecordsPage />, allowed: a },
    { path: 'settings', label: 'Settings', icon: <Settings />, element: <SettingsPage />, allowed: a },
    { path: 'categories', label: 'Categories', icon: <ListTree />, element: <CategoriesPage />, allowed: a },
    { path: 'sla', label: 'SLAs, holidays & routing', icon: <CalendarCog />, element: <SlaPage />, allowed: a },
    { path: 'kb', label: 'Knowledge base', icon: <Library />, element: <KbPage />, allowed: a || hr },
    { path: 'former-access', label: 'Former employees', icon: <UserRoundCog />, element: <FormerAccessPage />, allowed: a || hr },
    { path: 'payroll-cycles', label: 'Payroll cycles & headcount', icon: <ClipboardList />, element: <CyclesPage />, allowed: a || fin || hr },
    { path: 'audit', label: 'Audit log', icon: <FileClock />, element: <AuditPage />, allowed: a },
    { path: 'retention', label: 'Data retention', icon: <ShieldCheck />, element: <RetentionPage />, allowed: a },
  ].filter((s) => s.allowed);

  return (
    <div>
      <PageHeader eyebrow="Administration" title={a ? 'Admin & settings' : 'People & Culture tools'} description="Changes here are recorded in the audit log." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[230px_minmax(0,1fr)]">
        <nav aria-label="Admin sections" className="flex gap-1 overflow-x-auto lg:flex-col">
          {sections.map((s) => (
            <NavLink key={s.path} to={`/admin/${s.path}`} className={({ isActive }) => cn('flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm [&_svg]:size-4', isActive ? 'bg-brand-soft font-medium text-brand-text' : 'text-fg/80 hover:bg-surface-2')}>
              {s.icon}{s.label}
            </NavLink>
          ))}
        </nav>
        <div className="min-w-0">
          <Routes>
            <Route index element={<Navigate to={sections[0]?.path ?? '/'} replace />} />
            {sections.map((s) => <Route key={s.path} path={s.path} element={s.element} />)}
            {(a || hr) && <Route path="kb/:id" element={<KbEditor />} />}
            <Route path="*" element={<Navigate to={sections[0]?.path ?? '/'} replace />} />
          </Routes>
        </div>
      </div>
    </div>
  );
}
