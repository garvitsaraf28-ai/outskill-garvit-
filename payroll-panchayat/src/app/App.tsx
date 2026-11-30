import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { ShieldOff } from 'lucide-react';
import { Signature } from '@/components/Signature';
import { AppShell } from '@/components/AppShell';
import { Button, EmptyState, ErrorState, Spinner } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { post } from '@/lib/api';
import { SessionProvider, useSession, useSessionQuery, type Session } from '@/lib/session';
import { LoginPage } from '@/pages/Login';
import { PrivacyPage } from '@/pages/Privacy';
import { HomePage } from '@/pages/employee/Home';
import { NewTicketPage } from '@/pages/employee/NewTicket';
import { MyTicketsPage, SubmittedPage, TicketDetailPage } from '@/pages/employee/Tickets';
import { AppointmentsPage } from '@/pages/employee/Appointments';
import { ArticlePage, HelpPage } from '@/pages/employee/Help';
import { NotificationsPage } from '@/pages/employee/Notifications';

// Staff areas load on demand (keeps the employee app small).
const DeskDashboard = lazy(() => import('@/pages/desk/Dashboard'));
const DeskQueue = lazy(() => import('@/pages/desk/Queue'));
const DeskTicket = lazy(() => import('@/pages/desk/DeskTicket'));
const CaseRecord = lazy(() => import('@/pages/desk/CaseRecord'));
const DeskAppointments = lazy(() => import('@/pages/desk/DeskAppointments'));
const Campaigns = lazy(() => import('@/pages/desk/Campaigns'));
const CampaignDetail = lazy(() => import('@/pages/desk/CampaignDetail'));
const Insights = lazy(() => import('@/pages/insights/Insights'));
const Report = lazy(() => import('@/pages/insights/Report'));
const Admin = lazy(() => import('@/pages/admin/Admin'));

function Authed() {
  const q = useSessionQuery();
  const loc = useLocation();
  if (q.isPending) return <div className="grid min-h-dvh place-items-center"><Spinner label="Opening The Payroll Panchayat" /></div>;
  if (q.error instanceof ApiError && q.error.status === 401) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (q.error) return <div className="mx-auto max-w-lg p-8"><ErrorState error={q.error} retry={() => q.refetch()} /></div>;
  if (!q.data.user.isStaff && q.data.portal !== 'live') return <PortalClosed session={q.data} />;
  return <SessionProvider session={q.data}><AppShell /></SessionProvider>;
}

/** What employees see while the portal is in set-up or paused (the server refuses their requests too). */
function PortalClosed({ session }: { session: Session }) {
  const paused = session.portal === 'paused';
  return (
    <div className="relative grid min-h-dvh place-items-center px-5 py-12">
      <main className="w-full max-w-md text-center">
        <img src="/favicon.svg" alt="" className="mx-auto size-12 rounded-xl" />
        <h1 className="mt-5 text-2xl font-semibold tracking-tight">{paused ? 'The Payroll Panchayat is paused' : 'The Payroll Panchayat is not open yet'}</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          {paused
            ? 'People & Culture has paused the portal for now. Nothing you submitted earlier is lost. For anything urgent, please contact People & Culture directly.'
            : 'People & Culture is completing the set-up and approvals. You will be told when it opens. Until then, please raise payroll questions the usual way.'}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button variant="outline" onClick={async () => { try { await post('/auth/logout'); } finally { window.location.assign('/login?signed_out=1'); } }}>Sign out</Button>
          <Button asChild variant="ghost"><a href="/privacy">How your data is handled</a></Button>
        </div>
      </main>
      <Signature className="absolute bottom-4 right-5" />
    </div>
  );
}

function Require({ any, children }: { any: ('staff' | 'admin' | 'hr' | 'finance' | 'employee')[]; children: ReactNode }) {
  const { user } = useSession();
  const ok = any.some((r) => (r === 'staff' ? user.isStaff : r === 'admin' ? user.isAdmin : r === 'hr' ? user.isHr : r === 'finance' ? user.isFinance : user.kind === 'employee'));
  if (!ok) return <EmptyState icon={<ShieldOff />} title="You do not have access to this page">This area is limited to authorised People &amp; Culture, Finance and admin roles.<div className="mt-4"><Button asChild variant="outline"><a href="/">Go home</a></Button></div></EmptyState>;
  return <Suspense fallback={<Spinner />}>{children}</Suspense>;
}

function NotFound() {
  return <EmptyState title="Page not found">The page you were looking for does not exist or you do not have access to it.<div className="mt-4"><Button asChild variant="outline"><a href="/">Go home</a></Button></div></EmptyState>;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route element={<Authed />}>
        <Route index element={<HomePage />} />
        <Route path="tickets" element={<MyTicketsPage />} />
        <Route path="tickets/new" element={<NewTicketPage />} />
        <Route path="tickets/:id" element={<TicketDetailPage />} />
        <Route path="tickets/:id/submitted" element={<SubmittedPage />} />
        <Route path="appointments" element={<Require any={['employee']}><AppointmentsPage /></Require>} />
        <Route path="help" element={<HelpPage />} />
        <Route path="help/:slug" element={<ArticlePage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="desk" element={<Require any={['staff']}><DeskDashboard /></Require>} />
        <Route path="desk/tickets" element={<Require any={['staff']}><DeskQueue /></Require>} />
        <Route path="desk/tickets/:id" element={<Require any={['staff']}><DeskTicket /></Require>} />
        <Route path="desk/tickets/:id/record" element={<Require any={['staff']}><CaseRecord /></Require>} />
        <Route path="desk/appointments" element={<Require any={['hr', 'admin']}><DeskAppointments /></Require>} />
        <Route path="desk/campaigns" element={<Require any={['staff']}><Campaigns /></Require>} />
        <Route path="desk/campaigns/:id" element={<Require any={['staff']}><CampaignDetail /></Require>} />
        <Route path="insights" element={<Require any={['staff']}><Insights /></Require>} />
        <Route path="insights/report" element={<Require any={['staff']}><Report /></Require>} />
        <Route path="admin/*" element={<Require any={['admin', 'hr', 'finance']}><Admin /></Require>} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
