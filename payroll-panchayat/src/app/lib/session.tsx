import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ApiError, get, setCsrfToken } from './api';

export interface SessionUser {
  id: string; name: string; email: string; kind: 'employee' | 'former'; roles: string[];
  isStaff: boolean; isAdmin: boolean; isHr: boolean; isFinance: boolean;
}
export interface Session {
  user: SessionUser;
  csrfToken: string;
  branding: { brandPrimary: string; logoUrl: string };
  features: { attachments: boolean };
  /** setup: before go-live (staff only) · live: open to employees · paused: closed again by an admin */
  portal: 'setup' | 'live' | 'paused';
  privacyContact: string;
}

const Ctx = createContext<Session | null>(null);

export function useSessionQuery() {
  return useQuery({
    queryKey: ['session'],
    queryFn: () => get<Session>('/api/session'),
    retry: (count, e) => !(e instanceof ApiError && e.status === 401) && count < 2,
    staleTime: 5 * 60_000,
  });
}

export function SessionProvider({ session, children }: { session: Session; children: ReactNode }) {
  useEffect(() => {
    setCsrfToken(session.csrfToken);
    const hex = session.branding.brandPrimary;
    if (/^#[0-9a-fA-F]{6}$/.test(hex)) document.documentElement.style.setProperty('--brand', hex);
  }, [session]);
  setCsrfToken(session.csrfToken);
  return <Ctx.Provider value={session}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
export const useUser = () => useSession().user;
