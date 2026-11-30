import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { ShieldOff } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { Button, EmptyState, ErrorState, Spinner } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { SessionProvider, useSession, useSessionQuery } from '@/lib/session';
import { LoginPage } from '@/pages/Login';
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
  return <SessionProvider session={q.data}><AppShell /></SessionProvider>;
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
