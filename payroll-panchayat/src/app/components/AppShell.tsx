import { useQuery } from '@tanstack/react-query';
import {
  BarChart3, Bell, BookOpen, CalendarDays, ClipboardList, FileBarChart, Home, Inbox, LayoutDashboard, LogOut, Megaphone, Menu, Moon,
  PlusCircle, Settings2, Sun, Ticket, X,
} from 'lucide-react';
import { Dialog as RDialog, DropdownMenu } from 'radix-ui';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { APP_NAME, APP_TAGLINE, ROLE_LABELS } from '@shared/constants';
import { get, post } from '@/lib/api';
import { useSession } from '@/lib/session';
import { cn } from '@/lib/utils';
import { Signature } from './Signature';

interface NavItem { to: string; label: string; icon: ReactNode; end?: boolean }

function useNav() {
  const { user } = useSession();
  const groups: { label: string; items: NavItem[] }[] = [
    {
      label: user.kind === 'former' ? 'Full & Final' : 'My payroll',
      items: [
        { to: '/', label: 'Home', icon: <Home />, end: true },
        { to: '/tickets/new', label: 'Raise a ticket', icon: <PlusCircle /> },
        { to: '/tickets', label: 'My tickets', icon: <Ticket />, end: true },
        ...(user.kind === 'employee' ? [{ to: '/appointments', label: 'Appointments', icon: <CalendarDays /> }] : []),
        { to: '/help', label: 'Help & FAQs', icon: <BookOpen /> },
      ],
    },
  ];
  if (user.isStaff) {
    groups.push({
      label: 'Service desk',
      items: [
        { to: '/desk', label: 'Dashboard', icon: <LayoutDashboard />, end: true },
        { to: '/desk/tickets', label: 'Ticket queue', icon: <Inbox /> },
        ...(user.isHr || user.isAdmin ? [{ to: '/desk/appointments', label: 'Appointments', icon: <CalendarDays /> }] : []),
        { to: '/desk/campaigns', label: 'Campaigns', icon: <Megaphone /> },
      ],
    });
    groups.push({
      label: 'Insights',
      items: [
        { to: '/insights', label: 'Analytics', icon: <BarChart3 />, end: true },
        { to: '/insights/report', label: 'Monthly report', icon: <FileBarChart /> },
      ],
    });
  }
  if (user.isAdmin || user.isHr || user.isFinance) {
    groups.push({ label: 'Administration', items: [{ to: '/admin', label: user.isAdmin ? 'Admin & settings' : 'People & Culture tools', icon: <Settings2 /> }] });
  }
  return groups;
}

function Brand({ compact }: { compact?: boolean }) {
  const { branding } = useSession();
  return (
    <NavLink to="/" className="flex items-center gap-2.5 rounded-lg px-1 py-1" aria-label={compact ? `${APP_NAME} home` : undefined}>
      {branding.logoUrl
        ? <img src={branding.logoUrl} alt="" className="size-8 rounded-lg object-contain" />
        : <img src="/favicon.svg" alt="" className="size-8 rounded-lg" />}
      {!compact && (
        <span className="flex flex-col leading-tight">
          <span className="text-[15px] font-semibold tracking-tight">The Payroll Panchayat</span>
          <span className="text-[11px] text-muted">{APP_TAGLINE}</span>
        </span>
      )}
    </NavLink>
  );
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const groups = useNav();
  return (
    <nav aria-label="Main" className="flex flex-col gap-5">
      {groups.map((g) => (
        <div key={g.label}>
          <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted">{g.label}</p>
          <ul className="flex flex-col gap-0.5">
            {g.items.map((it) => (
              <li key={it.to}>
                <NavLink
                  to={it.to}
                  end={it.end}
                  onClick={onNavigate}
                  className={({ isActive }) => cn('flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors [&_svg]:size-[18px]', isActive ? 'bg-brand-soft font-medium text-brand-text' : 'text-fg/80 hover:bg-surface-2 hover:text-fg')}
                >
                  {it.icon}{it.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  return (
    <button
      type="button"
      className="grid size-9 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg"
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      onClick={() => {
        const next = !dark;
        setDark(next);
        document.documentElement.classList.toggle('dark', next);
        try { localStorage.setItem('pp-theme', next ? 'dark' : 'light'); } catch { /* ignore */ }
      }}
    >
      {dark ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
    </button>
  );
}

function NotificationBell() {
  const q = useQuery({ queryKey: ['notifications'], queryFn: () => get<{ notifications: { readAt: number | null }[] }>('/api/notifications'), refetchInterval: 2 * 60_000 });
  const unread = q.data?.notifications.filter((n) => !n.readAt).length ?? 0;
  return (
    <NavLink to="/notifications" className="relative grid size-9 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg">
      <Bell className="size-[18px]" aria-hidden />
      <span className="sr-only">{unread ? `Notifications, ${unread} unread` : 'Notifications'}</span>
      {unread > 0 && <span aria-hidden className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-semibold leading-4 text-white">{unread > 9 ? '9+' : unread}</span>}
    </NavLink>
  );
}

/** Staff see a clear banner whenever employees cannot use the portal. */
function PortalBanner() {
  const { portal, user } = useSession();
  if (portal === 'live' || !user.isStaff) return null;
  const setup = portal === 'setup';
  return (
    <div role="status" className={cn('no-print mb-6 flex flex-col gap-1 rounded-xl border px-4 py-3 text-sm sm:flex-row sm:items-center sm:gap-3',
      setup ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100' : 'border-red-300 bg-red-50 text-red-950 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100')}>
      <p className="flex-1">
        <strong className="font-semibold">{setup ? 'Set-up mode: employees cannot sign in yet.' : 'Paused: employees cannot sign in.'}</strong>{' '}
        {setup ? 'Use test content only - no real employee payroll data until IT/security and privacy approval is recorded.' : 'Staff can keep working on existing tickets.'}
      </p>
      {user.isAdmin && <Link to="/admin/go-live" className="shrink-0 font-medium underline underline-offset-2">Go-live checklist</Link>}
    </div>
  );
}

function SidebarFooter() {
  return (
    <div className="border-t border-line px-5 py-3">
      <p className="text-[11px] leading-relaxed text-muted">Confidential. Visible only to you and authorised People &amp; Culture and Finance staff.</p>
      <div className="mt-2 flex items-center justify-between gap-2">
        <a href="/privacy" className="text-[11px] text-muted underline underline-offset-2 hover:text-fg">Privacy</a>
        <Signature />
      </div>
    </div>
  );
}

function UserMenu() {
  const { user } = useSession();
  const role = user.kind === 'former' ? ROLE_LABELS.former : user.isAdmin ? ROLE_LABELS.admin : user.isHr ? ROLE_LABELS.hr : user.isFinance ? ROLE_LABELS.finance : ROLE_LABELS.employee;
  const initials = user.name.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="flex items-center gap-2 rounded-lg p-1 pr-2 hover:bg-surface-2">
        <span className="sr-only">Account menu</span>
        <span className="grid size-8 place-items-center rounded-full bg-brand text-xs font-semibold text-brand-fg" aria-hidden>{initials}</span>
        <span className="hidden text-left leading-tight md:block">
          <span className="block max-w-40 truncate text-sm font-medium">{user.name}</span>
          <span className="block max-w-40 truncate text-[11px] text-muted">{role}</span>
        </span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="z-50 min-w-56 rounded-xl border border-line bg-surface p-1.5 shadow-xl">
          <div className="px-2.5 py-2">
            <p className="text-sm font-medium">{user.name}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
            <p className="mt-1 text-xs text-muted">{role}</p>
          </div>
          <DropdownMenu.Separator className="my-1 h-px bg-line" />
          <DropdownMenu.Item
            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-surface-2"
            onSelect={async () => { try { await post('/auth/logout'); } finally { window.location.assign('/login?signed_out=1'); } }}
          >
            <LogOut className="size-4" />Sign out
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function AppShell() {
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only z-50 rounded-lg bg-brand px-4 py-2 text-brand-fg focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line bg-surface lg:flex">
        <div className="border-b border-line px-4 py-4"><Brand /></div>
        <div className="flex-1 overflow-y-auto px-3 py-5"><NavList /></div>
        <SidebarFooter />
      </aside>
      <div className="app-content lg:pl-64">
        <header className="no-print sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-line bg-surface/90 px-3 backdrop-blur sm:px-5">
          <RDialog.Root open={open} onOpenChange={setOpen}>
            <RDialog.Trigger className="grid size-9 place-items-center rounded-lg hover:bg-surface-2 lg:hidden" aria-label="Open menu"><Menu className="size-5" /></RDialog.Trigger>
            <RDialog.Portal>
              <RDialog.Overlay className="fixed inset-0 z-40 bg-black/40 lg:hidden" />
              <RDialog.Content className="fixed inset-y-0 left-0 z-50 flex w-[min(20rem,85vw)] flex-col bg-surface shadow-2xl lg:hidden">
                <RDialog.Title className="sr-only">Menu</RDialog.Title>
                <RDialog.Description className="sr-only">Navigation</RDialog.Description>
                <div className="flex items-center justify-between border-b border-line px-4 py-3"><Brand /><RDialog.Close className="rounded-md p-1.5 hover:bg-surface-2" aria-label="Close menu"><X className="size-5" /></RDialog.Close></div>
                <div className="flex-1 overflow-y-auto px-3 py-4"><NavList onNavigate={() => setOpen(false)} /></div>
                <SidebarFooter />
              </RDialog.Content>
            </RDialog.Portal>
          </RDialog.Root>
          <div className="lg:hidden"><Brand compact /></div>
          <div className="ml-auto flex items-center gap-1">
            <NotificationBell />
            <ThemeToggle />
            <UserMenu />
          </div>
        </header>
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl px-4 py-6 focus:outline-none sm:px-6 lg:px-8 lg:py-8">
          <PortalBanner />
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export const ClipboardIcon = ClipboardList;
