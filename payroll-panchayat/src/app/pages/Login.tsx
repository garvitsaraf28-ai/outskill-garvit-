import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CalendarCheck2, FlaskConical, LockKeyhole, MessagesSquare, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { APP_DESCRIPTION, APP_TAGLINE } from '@shared/constants';
import { Signature } from '@/components/Signature';
import { Badge, Button, Callout } from '@/components/ui';

const ERRORS: Record<string, string> = {
  sso_not_configured: 'Google sign-in has not been configured for this deployment yet. An administrator needs to add the Google OAuth client.',
  google_cancelled: 'Sign-in was cancelled. Please try again.',
  state_expired: 'The sign-in link expired. Please try again.',
  google_error: 'Google could not confirm your sign-in. Please try again.',
  domain_not_allowed: 'Please sign in with your company Google Workspace account.',
  not_in_roster: 'Your account is not on the employee list yet. Please contact People & Culture.',
  access_revoked: 'Your access to The Payroll Panchayat is not active. Please contact People & Culture.',
  no_grant: 'There is no active Full & Final access for this email. Please contact People & Culture.',
  not_open: 'The Payroll Panchayat is not open to employees yet. People & Culture will tell you when it opens.',
  paused: 'The Payroll Panchayat is paused by People & Culture for now. Nothing you submitted is lost. Please try again later.',
};

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

interface DevUser { email: string; name: string; roles: string | null }

function DevPicker({ next }: { next: string }) {
  const q = useQuery({ queryKey: ['dev-users'], queryFn: async () => { const r = await fetch('/auth/dev-users'); if (!r.ok) return null; return (await r.json()) as { users: DevUser[] }; }, retry: false });
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!q.data) return null;
  const featured = q.data.users.filter((u) => u.roles).concat(q.data.users.filter((u) => !u.roles).slice(0, 4));
  return (
    <div className="mt-8 rounded-2xl border border-dashed border-amber-400/70 bg-amber-50/60 p-4 dark:border-amber-700 dark:bg-amber-950/20">
      <p className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200"><FlaskConical className="size-4" />Development sign-in (synthetic data)</p>
      <p className="mt-1 text-xs text-amber-900/80 dark:text-amber-200/80">Shown only when DEV_LOGIN is on outside production. Pick a demo person:</p>
      {err && <p className="mt-2 text-xs text-red-700">{err}</p>}
      <ul className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {featured.map((u) => (
          <li key={u.email}>
            <button
              type="button"
              disabled={!!busy}
              className="flex w-full items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-left text-sm hover:border-brand/50 disabled:opacity-60"
              onClick={async () => {
                setBusy(u.email); setErr(null);
                const r = await fetch('/auth/dev-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: u.email }) });
                if (r.ok) { window.location.assign(next); return; }
                let msg = 'Sign-in failed';
                try { msg = ((await r.json()) as { error?: { message?: string } }).error?.message ?? msg; } catch { /* not JSON */ }
                setErr(msg); setBusy(null);
              }}
            >
              <span className="min-w-0">
                <span className="block truncate font-medium">{u.name}</span>
                <span className="block truncate text-xs text-muted">{u.email}</span>
              </span>
              <Badge tone={u.roles?.includes('admin') ? 'violet' : u.roles?.includes('hr') ? 'brand' : u.roles?.includes('finance') ? 'info' : 'neutral'}>
                {u.roles?.includes('admin') ? 'CHRO / Admin' : u.roles?.includes('hr') ? 'HR' : u.roles?.includes('finance') ? 'Finance' : 'Employee'}
              </Badge>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LoginPage() {
  const [params] = useSearchParams();
  const error = params.get('error');
  const next = params.get('next') && params.get('next')!.startsWith('/') && !params.get('next')!.startsWith('//') ? params.get('next')! : '/';
  return (
    <div className="grid grid-cols-1 min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden overflow-hidden bg-brand-strong p-12 text-white lg:flex lg:flex-col lg:justify-between" aria-label="About The Payroll Panchayat">
        <div className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-white/5" aria-hidden />
        <div className="pointer-events-none absolute -bottom-32 -left-16 size-[28rem] rounded-full bg-white/5" aria-hidden />
        <div className="relative flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="size-10 rounded-xl ring-1 ring-white/20" />
          <span className="text-lg font-semibold tracking-tight">The Payroll Panchayat</span>
        </div>
        <div className="relative max-w-md">
          <p className="text-4xl font-semibold leading-tight tracking-tight">{APP_TAGLINE}</p>
          <p className="mt-4 text-white/80">{APP_DESCRIPTION} Raise a payroll question, follow it to resolution, and book time with People &amp; Culture when you would rather talk it through.</p>
          <ul className="mt-8 flex flex-col gap-3 text-sm text-white/85">
            <li className="flex items-center gap-3"><MessagesSquare className="size-5 shrink-0" />One ticket ID, a clear timeline and a named owner for every query</li>
            <li className="flex items-center gap-3"><CalendarCheck2 className="size-5 shrink-0" />Book an in-person or virtual Panchayat slot each month</li>
            <li className="flex items-center gap-3"><LockKeyhole className="size-5 shrink-0" />Visible only to you and the authorised P&amp;C and Finance team</li>
          </ul>
        </div>
        <p className="relative text-xs text-white/85">People &amp; Culture · Outskill</p>
      </section>

      <section className="relative flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <img src="/favicon.svg" alt="" className="size-10 rounded-xl" />
            <div>
              <p className="font-semibold">The Payroll Panchayat</p>
              <p className="text-xs text-muted">{APP_TAGLINE}</p>
            </div>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
          <p className="mt-1 text-sm text-muted">Use your company Google Workspace account.</p>
          {params.get('signed_out') && <Callout tone="success" className="mt-5">You have been signed out.</Callout>}
          {error && <Callout tone="danger" className="mt-5">{ERRORS[error] ?? 'Sign-in failed. Please try again.'}</Callout>}
          <Button asChild size="lg" variant="outline" className="mt-6 w-full justify-center">
            <a href={`/auth/login?next=${encodeURIComponent(next)}`}><GoogleIcon />Continue with Google<ArrowRight className="ml-auto" /></a>
          </Button>
          <div className="mt-6 rounded-xl border border-line bg-surface p-4 text-sm">
            <p className="font-medium">Left the organisation?</p>
            <p className="mt-1 text-muted">If People &amp; Culture has given you Full &amp; Final access, sign in with the personal Google account they registered.</p>
            <a className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-brand-text hover:underline" href="/auth/login?mode=former">Former employee sign-in <ArrowRight className="size-4" /></a>
          </div>
          <p className="mt-6 flex items-start gap-2 text-xs text-muted"><ShieldCheck className="mt-px size-4 shrink-0" />We never ask for your password, OTP, Aadhaar, PAN or bank details here.</p>
          <p className="mt-2 pl-6 text-xs"><a href="/privacy" className="text-muted underline underline-offset-2 hover:text-fg">How your data is handled</a></p>
          <DevPicker next={next} />
        </div>
        <Signature className="absolute bottom-4 right-5" />
      </section>
    </div>
  );
}
