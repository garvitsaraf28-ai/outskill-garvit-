// Five-step submission form. Nothing typed here is saved in the browser; the
// idempotency key makes a double click or a retry after a network error safe.

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Banknote, CalendarRange, CircleHelp, ClipboardCheck, FileText, Landmark, Laptop, Mail, Receipt, Scale, ShieldAlert, Users, Wallet } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { CONFIDENTIALITY_NOTICE, DECLARATION_TEXT, PREFERRED_RESOLUTION_LABELS, type PreferredResolution } from '@shared/constants';
import { describeDifference, rupeesToPaise } from '@shared/money';
import { MoneyField } from '@/components/domain';
import { Badge, Button, Callout, Card, CardContent, Checkbox, ChoiceCards, DefinitionList, ErrorState, Field, Input, PageHeader, Select, Skeleton, Textarea, YesNo } from '@/components/ui';
import { ApiError, post } from '@/lib/api';
import { useSession } from '@/lib/session';
import { cn, formatINR } from '@/lib/utils';
import { useMeta } from './Home';

const STEPS = ['About you', 'Payroll month', 'Your query', 'Follow-up', 'Review'] as const;
const CAT_ICON: Record<string, ReactNode> = { A: <Wallet />, B: <CalendarRange />, C: <Landmark />, D: <Receipt />, E: <Banknote />, F: <FileText />, G: <Scale />, H: <Users />, I: <CircleHelp /> };
const RES_ICON: Record<PreferredResolution, ReactNode> = { portal: <Laptop />, email: <Mail />, panchayat_in_person: <Users />, virtual_one_on_one: <Laptop /> };

interface Form {
  employeeCode: string; locationId: string; departmentId: string; designation: string; payrollMonth: string;
  categoryId: number | null; subcategoryId: string; salaryUnpaid: boolean | null; title: string; description: string;
  expected: string; actual: string; previouslyReported: boolean | null; previousTicketId: string;
  preferredResolution: PreferredResolution | null; preferredContactTime: string; declaration: boolean;
}

export function NewTicketPage() {
  const meta = useMeta();
  const { user } = useSession();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const idem = useRef(crypto.randomUUID());
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [f, setF] = useState<Form>({
    employeeCode: '', locationId: '', departmentId: '', designation: '', payrollMonth: '', categoryId: null, subcategoryId: '', salaryUnpaid: null,
    title: '', description: '', expected: '', actual: '', previouslyReported: null, previousTicketId: '', preferredResolution: null, preferredContactTime: '', declaration: false,
  });
  const headingRef = useRef<HTMLHeadingElement>(null);
  const dirty = !!(f.title || f.description);

  // Prefill from the roster profile once the metadata arrives.
  useEffect(() => {
    if (!meta.data) return;
    const p = meta.data.profile;
    const latestPaid = meta.data.payrollMonths[1]?.value ?? meta.data.currentPayrollMonth;
    setF((x) => ({
      ...x,
      employeeCode: x.employeeCode || p.employeeCode || '',
      locationId: x.locationId || (p.locationId ? String(p.locationId) : ''),
      departmentId: x.departmentId || (p.departmentId ? String(p.departmentId) : ''),
      designation: x.designation || p.designation || '',
      payrollMonth: x.payrollMonth || latestPaid,
      categoryId: x.categoryId ?? (user.kind === 'former' ? meta.data.categories[0]?.id ?? null : null),
    }));
  }, [meta.data, user.kind]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => { headingRef.current?.focus(); }, [step]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => { setF((x) => ({ ...x, [k]: v })); setErrors((e) => { const n = { ...e }; delete n[k]; return n; }); };
  const subs = useMemo(() => meta.data?.subcategories.filter((s) => s.categoryId === f.categoryId) ?? [], [meta.data, f.categoryId]);
  const sub = subs.find((s) => String(s.id) === f.subcategoryId);
  const category = meta.data?.categories.find((c) => c.id === f.categoryId);
  const campaign = meta.data?.campaigns.find((c) => c.payrollMonth === f.payrollMonth && (c.locationId === null || String(c.locationId) === f.locationId)) ?? null;
  const expectedP = rupeesToPaise(f.expected), actualP = rupeesToPaise(f.actual);
  const diff = describeDifference(expectedP, actualP);
  const rosterCode = !!meta.data?.profile.employeeCode;

  function validate(s: number): Record<string, string> {
    const e: Record<string, string> = {};
    if (s === 0) {
      if (!f.employeeCode.trim()) e.employeeCode = 'Employee ID is required';
      if (!f.locationId) e.locationId = 'Choose your office location';
      if (!f.departmentId) e.departmentId = 'Choose your department';
    }
    if (s === 1 && !f.payrollMonth) e.payrollMonth = 'Choose the payroll month';
    if (s === 2) {
      if (!f.categoryId) e.categoryId = 'Choose what your query is about';
      if (!f.subcategoryId) e.subcategoryId = 'Choose the closest match';
      if (sub?.asksUnpaid && f.salaryUnpaid === null) e.salaryUnpaid = 'Please answer this question';
      if (f.title.trim().length < 5) e.title = 'Give your query a short title (at least 5 characters)';
      if (f.description.trim().length < 20) e.description = 'Please describe the issue in a little more detail (at least 20 characters)';
      if (f.expected.trim() && expectedP === null) e.expected = 'Enter a valid amount';
      if (f.actual.trim() && actualP === null) e.actual = 'Enter a valid amount';
    }
    if (s === 3) {
      if (f.previouslyReported === null) e.previouslyReported = 'Please answer this question';
      if (!f.preferredResolution) e.preferredResolution = 'Choose how you would like this resolved';
    }
    if (s === 4 && !f.declaration) e.declaration = 'Please confirm the declaration to submit';
    return e;
  }

  const submit = useMutation({
    mutationFn: () => post<{ id: string; code: string; replayed: boolean }>('/api/tickets', {
      idempotencyKey: idem.current,
      employeeCode: f.employeeCode.trim(), locationId: Number(f.locationId), departmentId: Number(f.departmentId), designation: f.designation.trim(),
      payrollMonth: f.payrollMonth, categoryId: f.categoryId, subcategoryId: Number(f.subcategoryId), title: f.title.trim(), description: f.description.trim(),
      expectedAmountPaise: expectedP, actualAmountPaise: actualP, previouslyReported: !!f.previouslyReported,
      previousTicketId: f.previouslyReported && f.previousTicketId ? f.previousTicketId : null, salaryUnpaid: sub?.asksUnpaid ? f.salaryUnpaid : null,
      preferredResolution: f.preferredResolution, preferredContactTime: f.preferredContactTime.trim(), campaignId: campaign?.id ?? (Number(params.get('campaignId')) || null), declarationAccepted: true,
    }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['me-summary'] });
      qc.invalidateQueries({ queryKey: ['my-tickets'] });
      qc.invalidateQueries({ queryKey: ['meta'] });
      nav(`/tickets/${r.id}/submitted`, { replace: true, state: { code: r.code } });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'validation') toast.error(e.message);
      else toast.error(e instanceof Error ? e.message : 'Could not submit');
    },
  });

  function next() {
    const e = validate(step);
    setErrors(e);
    if (Object.keys(e).length) { toast.error('Please fix the highlighted fields'); return; }
    if (step < STEPS.length - 1) setStep(step + 1);
    else submit.mutate();
  }

  if (meta.error) return <ErrorState error={meta.error} retry={() => meta.refetch()} />;
  if (!meta.data) return <div className="flex flex-col gap-4"><Skeleton className="h-10 w-72" /><Skeleton className="h-96" /></div>;
  const m = meta.data;
  const locName = m.locations.find((l) => String(l.id) === f.locationId)?.name;
  const depName = m.departments.find((d) => String(d.id) === f.departmentId)?.name;
  const monthInfo = m.payrollMonths.find((x) => x.value === f.payrollMonth);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="New ticket" title="Raise a payroll ticket" description="Tell us what looks wrong or unclear. It takes about three minutes." />

      <ol className="mb-6 grid grid-cols-5 gap-2" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s} className="flex flex-col gap-1.5" aria-current={i === step ? 'step' : undefined}>
            <span className={cn('h-1.5 rounded-full', i < step ? 'bg-brand' : i === step ? 'bg-brand/60' : 'bg-line')} />
            <span className={cn('hidden text-xs sm:block', i === step ? 'font-semibold text-fg' : 'text-muted')}>{i + 1}. {s}</span>
          </li>
        ))}
      </ol>

      <Card>
        <CardContent className="flex flex-col gap-5 p-5 sm:p-7">
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold focus:outline-none">
            <span className="mr-2 text-sm font-normal text-muted sm:hidden">Step {step + 1} of 5 ·</span>{STEPS[step]}
          </h2>

          {step === 0 && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Name">{(a) => <Input {...a} value={m.profile.name} readOnly disabled />}</Field>
                <Field label="Work email">{(a) => <Input {...a} value={m.profile.email} readOnly disabled />}</Field>
              </div>
              <Field label="Employee ID" required error={errors.employeeCode} hint={rosterCode ? 'From the employee roster. Contact People & Culture if this is wrong.' : 'As shown on your payslip.'}>
                {(a) => <Input {...a} value={f.employeeCode} onChange={(e) => set('employeeCode', e.target.value)} readOnly={rosterCode} disabled={rosterCode} autoComplete="off" maxLength={40} />}
              </Field>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Office location" required error={errors.locationId}>
                  {(a) => <Select {...a} value={f.locationId} onChange={(e) => set('locationId', e.target.value)}><option value="">Select…</option>{m.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>}
                </Field>
                <Field label="Department" required error={errors.departmentId}>
                  {(a) => <Select {...a} value={f.departmentId} onChange={(e) => set('departmentId', e.target.value)}><option value="">Select…</option>{m.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}
                </Field>
              </div>
              <Field label="Designation" optional>{(a) => <Input {...a} value={f.designation} onChange={(e) => set('designation', e.target.value)} maxLength={120} />}</Field>
            </>
          )}

          {step === 1 && (
            <>
              <Field label="Which payroll month is this about?" required error={errors.payrollMonth} hint={monthInfo ? `Payroll cycle: ${monthInfo.cycle}` : 'The month in which the salary was credited.'}>
                {(a) => (
                  <Select {...a} value={f.payrollMonth} onChange={(e) => set('payrollMonth', e.target.value)}>
                    {m.payrollMonths.map((p, i) => <option key={p.value} value={p.value}>{p.label}{i === 0 ? ' (current cycle)' : ''}</option>)}
                  </Select>
                )}
              </Field>
              <Callout tone="brand" title="How payroll months work">
                Each payroll cycle runs from the 27th of the previous month to the 26th, and salary is credited on the last working day. For example, the November payroll covers 27 October to 26 November.
              </Callout>
              {campaign && <Callout tone="success" title={`This ticket will join ${campaign.name}`}><Badge tone="success">{campaign.code}</Badge> Submissions are open until {campaign.closesOn.split('-').reverse().join('-')}.</Callout>}
            </>
          )}

          {step === 2 && (
            <>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-sm font-medium">What is your query about? <span className="text-red-700" aria-hidden>*</span></legend>
                <ChoiceCards
                  name="category" columns={3} value={f.categoryId ? String(f.categoryId) : null} invalid={!!errors.categoryId}
                  onChange={(v) => { set('categoryId', Number(v)); set('subcategoryId', ''); set('salaryUnpaid', null); }}
                  options={m.categories.map((c) => ({ value: String(c.id), label: c.name, description: c.description, icon: CAT_ICON[c.code] ?? <CircleHelp /> }))}
                />
                {errors.categoryId && <p className="text-xs font-medium text-red-700 dark:text-red-400">{errors.categoryId}</p>}
              </fieldset>
              {f.categoryId && (
                <Field label="Which of these fits best?" required error={errors.subcategoryId}>
                  {(a) => <Select {...a} value={f.subcategoryId} onChange={(e) => { set('subcategoryId', e.target.value); set('salaryUnpaid', null); }}><option value="">Select…</option>{subs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>}
                </Field>
              )}
              {sub?.asksUnpaid ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-medium">Is your salary for this month completely unpaid? <span className="text-red-700" aria-hidden>*</span></p>
                  <YesNo name="unpaid" value={f.salaryUnpaid} onChange={(v) => set('salaryUnpaid', v)} />
                  {f.salaryUnpaid && <Callout tone="warning">We will treat this as critical and respond within business hours as a priority.</Callout>}
                  {errors.salaryUnpaid && <p className="text-xs font-medium text-red-700 dark:text-red-400">{errors.salaryUnpaid}</p>}
                </div>
              ) : null}
              <Field label="Query title" required error={errors.title} hint="A short summary, e.g. 'LOP applied for approved leave'">
                {(a) => <Input {...a} value={f.title} onChange={(e) => set('title', e.target.value)} maxLength={140} />}
              </Field>
              <Field label="Describe the issue" required error={errors.description} hint={`${f.description.trim().length}/5000 · What you expected, what you see, and any dates that matter.`}>
                {(a) => <Textarea {...a} rows={6} value={f.description} onChange={(e) => set('description', e.target.value)} maxLength={5000} />}
              </Field>
              <Callout tone="warning" icon={<ShieldAlert />}>{CONFIDENTIALITY_NOTICE}</Callout>
              {category && ['A', 'B', 'E', 'F', 'G', 'H'].includes(category.code) && (
                <div className="flex flex-col gap-3 rounded-xl border border-line p-4">
                  <p className="text-sm font-medium">Amounts <span className="font-normal text-muted">(optional, if they help explain the query)</span></p>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <MoneyField label="Amount you expected" value={f.expected} onChange={(v) => set('expected', v)} error={errors.expected} />
                    <MoneyField label="Amount you received" value={f.actual} onChange={(v) => set('actual', v)} error={errors.actual} />
                  </div>
                  {diff && <p className="text-sm text-muted" aria-live="polite">{diff.text}.</p>}
                </div>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium">Have you reported this issue before? <span className="text-red-700" aria-hidden>*</span></p>
                <YesNo name="prev" value={f.previouslyReported} onChange={(v) => set('previouslyReported', v)} />
                {errors.previouslyReported && <p className="text-xs font-medium text-red-700 dark:text-red-400">{errors.previouslyReported}</p>}
              </div>
              {f.previouslyReported && (
                <Field label="Link your earlier ticket" optional hint="If you reported it outside this portal, leave this empty.">
                  {(a) => <Select {...a} value={f.previousTicketId} onChange={(e) => set('previousTicketId', e.target.value)}><option value="">Not in this portal / not sure</option>{m.myTickets.map((t) => <option key={t.id} value={t.id}>{t.code} - {t.title}</option>)}</Select>}
                </Field>
              )}
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-sm font-medium">How would you like this resolved? <span className="text-red-700" aria-hidden>*</span></legend>
                <ChoiceCards
                  name="res" value={f.preferredResolution} onChange={(v) => set('preferredResolution', v)} invalid={!!errors.preferredResolution}
                  options={(Object.keys(PREFERRED_RESOLUTION_LABELS) as PreferredResolution[]).filter((k) => user.kind === 'employee' || k === 'portal' || k === 'email').map((k) => ({ value: k, label: PREFERRED_RESOLUTION_LABELS[k], icon: RES_ICON[k] }))}
                />
                {errors.preferredResolution && <p className="text-xs font-medium text-red-700 dark:text-red-400">{errors.preferredResolution}</p>}
              </fieldset>
              <Field label="Preferred time to reach you" optional hint="e.g. weekdays after 3 pm">
                {(a) => <Input {...a} value={f.preferredContactTime} onChange={(e) => set('preferredContactTime', e.target.value)} maxLength={120} />}
              </Field>
            </>
          )}

          {step === 4 && (
            <>
              <DefinitionList items={[
                ['Employee', `${m.profile.name} · ${f.employeeCode}`],
                ['Location', locName], ['Department', depName],
                ['Payroll month', monthInfo ? `${monthInfo.label} (${monthInfo.cycle})` : f.payrollMonth],
                ['Category', `${category?.name ?? ''}${sub ? ` › ${sub.name}` : ''}`],
                ...(sub?.asksUnpaid ? [['Salary completely unpaid', f.salaryUnpaid ? 'Yes' : 'No'] as [string, string]] : []),
                ['Title', f.title],
                ['Description', <span className="whitespace-pre-wrap">{f.description}</span>],
                ...(expectedP !== null || actualP !== null ? [['Amounts', `Expected ${formatINR(expectedP) || '-'} · Received ${formatINR(actualP) || '-'}`] as [string, string]] : []),
                ['Reported before', f.previouslyReported ? 'Yes' : 'No'],
                ['Resolution preference', f.preferredResolution ? PREFERRED_RESOLUTION_LABELS[f.preferredResolution] : ''],
                ...(f.preferredContactTime ? [['Contact time', f.preferredContactTime] as [string, string]] : []),
              ]} />
              <label className={cn('flex cursor-pointer gap-3 rounded-xl border p-4 text-sm', errors.declaration ? 'border-red-600' : 'border-line')}>
                <Checkbox checked={f.declaration} onCheckedChange={(v) => set('declaration', v === true)} aria-invalid={!!errors.declaration} className="mt-0.5" />
                <span>{DECLARATION_TEXT}</span>
              </label>
              {errors.declaration && <p className="-mt-3 text-xs font-medium text-red-700 dark:text-red-400">{errors.declaration}</p>}
            </>
          )}

          <div className="flex items-center justify-between gap-3 border-t border-line pt-5">
            <Button variant="ghost" onClick={() => (step === 0 ? nav(-1) : setStep(step - 1))} disabled={submit.isPending}><ArrowLeft />{step === 0 ? 'Cancel' : 'Back'}</Button>
            <Button onClick={next} loading={submit.isPending}>
              {step === STEPS.length - 1 ? <><ClipboardCheck />Submit ticket</> : <>Continue<ArrowRight /></>}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
