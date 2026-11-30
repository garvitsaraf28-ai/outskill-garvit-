// Public page (no sign-in needed): what the portal stores, who sees it, where it
// is kept and for how long. It describes how the software works; it is not a
// legal policy and does not claim compliance with any regulation.

import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Ban, Clock, Database, Eye, FileText, Mail } from 'lucide-react';
import type { ReactNode } from 'react';
import { Signature } from '@/components/Signature';
import { Skeleton } from '@/components/ui';

interface PrivacyInfo { retentionMonths: number; privacyContact: string; attachments: boolean; portal: 'setup' | 'live' | 'paused' }

function Block({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="flex gap-4 border-t border-line py-6">
      <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-text [&_svg]:size-[18px]" aria-hidden>{icon}</span>
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold">{title}</h2>
        <div className="mt-2 flex flex-col gap-2 text-sm leading-relaxed text-fg/85 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">{children}</div>
      </div>
    </section>
  );
}

export function PrivacyPage() {
  const q = useQuery({
    queryKey: ['privacy-info'],
    queryFn: async () => { const r = await fetch('/auth/privacy-info', { cache: 'no-store' }); if (!r.ok) throw new Error('Could not load'); return (await r.json()) as PrivacyInfo; },
  });
  const info = q.data;
  return (
    <div className="relative min-h-dvh">
      <main className="mx-auto w-full max-w-2xl px-5 py-10 sm:py-14">
        <a href="/" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" aria-hidden />The Payroll Panchayat</a>
        <h1 className="mt-6 text-2xl font-semibold tracking-tight sm:text-3xl">How your data is handled</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          This page explains what The Payroll Panchayat stores, who can see it, where it is kept and for how long. It describes how the software works.
          Outskill&apos;s own privacy policy and employment terms continue to apply.
        </p>

        <div className="mt-8">
          <Block icon={<FileText />} title="What is stored">
            <ul>
              <li>From the employee list People &amp; Culture maintains: your work email, name, employee ID, location, department and designation.</li>
              <li>What you write: each ticket (category, payroll month, title, description and any amounts you enter), your messages, appointment bookings and feedback.</li>
              <li>A record of activity: when tickets are raised, changed, exported or opened for records, and by whom. This is the audit log.</li>
              <li>Sign-in is done by Google. The portal never sees or stores your Google password.</li>
            </ul>
          </Block>
          <Block icon={<Ban />} title="What is never asked for">
            <p>Aadhaar number, PAN, bank account details, passwords or OTPs. File uploads are switched off.</p>
            <p>If anyone asks you for these through the portal, do not share them and tell People &amp; Culture.</p>
          </Block>
          <Block icon={<Eye />} title="Who can see your tickets">
            <ul>
              <li>You.</li>
              <li>People &amp; Culture staff responsible for your location.</li>
              <li>Finance, only for tickets People &amp; Culture brings them into, such as a salary correction.</li>
              <li>The admins who run the portal for People &amp; Culture.</li>
            </ul>
            <p>Other employees can never see your tickets. Staff can add internal notes that are not shown to you.</p>
          </Block>
          <Block icon={<Database />} title="Where it is kept">
            <p>In one database inside Outskill&apos;s own Cloudflare account. Every connection to the portal is encrypted (HTTPS).</p>
            <p>Email or Slack alerts, when switched on, carry only a ticket ID and status - never amounts or what you wrote.</p>
          </Block>
          <Block icon={<Clock />} title="How long it is kept">
            {q.isPending ? <Skeleton className="h-5 w-64" /> : info
              ? <p>Closed tickets are kept for <strong>{info.retentionMonths} months</strong>. After that an administrator deletes them. People &amp; Culture sets this period.</p>
              : <p>People &amp; Culture sets how long closed tickets are kept.</p>}
          </Block>
          <Block icon={<Mail />} title="Questions about your data">
            {q.isPending ? <Skeleton className="h-5 w-64" /> : info?.privacyContact
              ? <p>Contact: <strong>{info.privacyContact}</strong></p>
              : <p>Contact People &amp; Culture. A named privacy contact is added here before the portal opens.</p>}
          </Block>
        </div>
      </main>
      <Signature className="absolute bottom-4 right-5" />
    </div>
  );
}
