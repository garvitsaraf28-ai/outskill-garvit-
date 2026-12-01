import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { PRIORITIES, PRIORITY_LABELS, type Priority } from '@shared/constants';
import { Badge, Button, Callout, Card, CardContent, CardDescription, CardHeader, CardTitle, ErrorState, Field, Input, Select, Skeleton, Switch, Table, TableWrap, Td, Th } from '@/components/ui';
import { del, errorMessage, get, patch, post, put } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { useAssignees } from '../desk/shared';

interface Reference {
  categories: { id: number; code: string; name: string; description: string; default_priority: Priority; is_fnf: number; is_active: number; sort_order: number }[];
  subcategories: { id: number; category_id: number; name: string; default_priority: Priority; asks_unpaid: number; is_active: number; sort_order: number }[];
  locations: { id: number; code: string; name: string }[];
  departments: { id: number; name: string; is_active: number; sort_order: number }[];
  slaPolicies: { priority: Priority; label: string; example: string; ack_value: number; ack_unit: 'hours' | 'days'; resolution_value: number; resolution_unit: 'hours' | 'days' }[];
  escalationRules: { id: number; trigger: string; priority: Priority | null; notify_role: string; level: number }[];
  holidays: { id: number; date: string; name: string; location_id: number | null; location_name: string | null }[];
  routingRules: { id: number; location_id: number | null; category_id: number | null; priority: Priority | null; assignee_id: string; team: string; assignee_name: string; location_name: string | null; category_name: string | null }[];
  settings: {
    allowedEmailDomains: string[]; envAllowedEmailDomains: string[]; brandPrimary: string; logoUrl: string; businessHours: { start: string; end: string; workingDays: number[] };
    cycle: { startDay: number; endDay: number }; reopenWindowDays: number; autoCloseResolved: boolean; bookingChangeCutoffHours: number; maxTicketsPerHour: number;
    attachmentsEnabled: boolean; emailNotifications: boolean; slackNotifications: boolean; retentionMonths: number;
    selfEnrollment: boolean; privacyContact: string; retentionConfirmed: boolean; slaReviewed: boolean; kbReviewed: boolean;
    cadence: { triageDays: number; validationDays: number; sessionDays: number; closureDays: number; reportingDays: number };
  };
}
export const useReference = () => useQuery({ queryKey: ['admin-reference'], queryFn: () => get<Reference>('/api/admin/reference') });

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function SettingsPage() {
  const qc = useQueryClient();
  const ref = useReference();
  const [s, setS] = useState<Reference['settings'] | null>(null);
  const [domainsText, setDomainsText] = useState('');
  const [depts, setDepts] = useState<{ id?: number; name: string; isActive: boolean }[]>([]);
  useEffect(() => {
    if (!ref.data) return;
    setS(ref.data.settings);
    setDomainsText(ref.data.settings.allowedEmailDomains.join(', '));
    setDepts(ref.data.departments.map((d) => ({ id: d.id, name: d.name, isActive: !!d.is_active })));
  }, [ref.data]);
  const [testResult, setTestResult] = useState<{ channel: 'email' | 'slack'; ok: boolean; error?: string } | null>(null);
  const test = useMutation({
    mutationFn: (channel: 'email' | 'slack') => post<{ ok: boolean; error?: string }>('/api/admin/notifications/test', { channel }).then((r) => ({ channel, ...r })),
    onSuccess: (r) => setTestResult(r),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const save = useMutation({
    mutationFn: () => {
      const { envAllowedEmailDomains: _e, attachmentsEnabled: _a, ...rest } = s!;
      return put('/api/admin/settings', { ...rest, allowedEmailDomains: domainsText.split(/[\s,]+/).map((d) => d.trim().toLowerCase()).filter(Boolean), departments: depts.filter((d) => d.name.trim()) });
    },
    onSuccess: () => { toast.success('Settings saved'); qc.invalidateQueries({ queryKey: ['admin-reference'] }); qc.invalidateQueries({ queryKey: ['session'] }); qc.invalidateQueries({ queryKey: ['meta'] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (ref.error) return <ErrorState error={ref.error} />;
  if (!s) return <Skeleton className="h-[600px]" />;
  const num = (k: keyof Reference['settings']) => ({ value: String(s[k] as number), onChange: (e: React.ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: Number(e.target.value) }) });
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Card>
        <CardHeader><CardTitle>Sign-in</CardTitle><CardDescription>Only Google Workspace accounts on these domains (and on the employee roster) can sign in.</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-3">
          {s.envAllowedEmailDomains.length > 0 && <p className="text-sm">Set at deployment: {s.envAllowedEmailDomains.map((d) => <Badge key={d} className="mr-1">{d}</Badge>)}</p>}
          <Field label="Additional allowed domains" optional hint="Comma-separated, e.g. company.com">{(a) => <Input {...a} value={domainsText} onChange={(e) => setDomainsText(e.target.value)} />}</Field>
          <label className="flex items-start justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm">
            <span>Let any company account sign in automatically
              <span className="mt-0.5 block text-xs text-muted">Employees on an allowed domain are added on first sign-in - no roster needed. Staff still get their roles by hand. Removing access still works, and a leaver loses it when IT disables their Google account. Turn on only with privacy approval.</span>
            </span>
            <Switch checked={s.selfEnrollment} onCheckedChange={(v) => setS({ ...s, selfEnrollment: v })} aria-label="Let any company account sign in automatically" />
          </label>
          {s.selfEnrollment && <Callout tone="warning">Self-enrolment is on: anyone with a {(s.envAllowedEmailDomains[0] || s.allowedEmailDomains[0]) ? `@${s.envAllowedEmailDomains[0] || s.allowedEmailDomains[0]}` : 'company'} Google account can sign in once the portal is open. The company domain is the gate, not a list you curate.</Callout>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Branding</CardTitle><CardDescription>Default is a neutral teal. Use your approved brand colour and logo.</CardDescription></CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Primary colour">{(a) => <div className="flex gap-2"><input type="color" aria-label="Pick colour" value={s.brandPrimary} onChange={(e) => setS({ ...s, brandPrimary: e.target.value })} className="h-10 w-12 cursor-pointer rounded-lg border border-line bg-surface" /><Input {...a} value={s.brandPrimary} onChange={(e) => setS({ ...s, brandPrimary: e.target.value })} className="font-mono" /></div>}</Field>
          <Field label="Logo URL" optional hint="An https image the app may load (allowed by the content security policy).">{(a) => <Input {...a} value={s.logoUrl} onChange={(e) => setS({ ...s, logoUrl: e.target.value })} />}</Field>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Working time and payroll cycle</CardTitle><CardDescription>SLA clocks count only working time. Changing these affects tickets created afterwards.</CardDescription></CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Business hours start (IST)">{(a) => <Input {...a} type="time" value={s.businessHours.start} onChange={(e) => setS({ ...s, businessHours: { ...s.businessHours, start: e.target.value } })} />}</Field>
          <Field label="Business hours end (IST)">{(a) => <Input {...a} type="time" value={s.businessHours.end} onChange={(e) => setS({ ...s, businessHours: { ...s.businessHours, end: e.target.value } })} />}</Field>
          <fieldset className="sm:col-span-2"><legend className="mb-2 text-sm font-medium">Working days</legend>
            <div className="flex flex-wrap gap-2">{DAYS.map((d, i) => (
              <label key={d} className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm">
                <input type="checkbox" checked={s.businessHours.workingDays.includes(i)} onChange={(e) => setS({ ...s, businessHours: { ...s.businessHours, workingDays: e.target.checked ? [...s.businessHours.workingDays, i].sort() : s.businessHours.workingDays.filter((x) => x !== i) } })} />{d}
              </label>))}
            </div>
          </fieldset>
          <Field label="Cycle starts on day (previous month)">{(a) => <Input {...a} type="number" min={1} max={28} value={s.cycle.startDay} onChange={(e) => setS({ ...s, cycle: { ...s.cycle, startDay: Number(e.target.value) } })} />}</Field>
          <Field label="Cycle ends on day">{(a) => <Input {...a} type="number" min={1} max={28} value={s.cycle.endDay} onChange={(e) => setS({ ...s, cycle: { ...s.cycle, endDay: Number(e.target.value) } })} />}</Field>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Tickets and appointments</CardTitle></CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Reopen window (days after resolution)">{(a) => <Input {...a} type="number" min={0} max={90} {...num('reopenWindowDays')} />}</Field>
          <Field label="Booking change cut-off (hours before slot)">{(a) => <Input {...a} type="number" min={0} max={72} {...num('bookingChangeCutoffHours')} />}</Field>
          <Field label="Maximum tickets per person per hour" hint="Protects against accidental floods.">{(a) => <Input {...a} type="number" min={1} max={100} {...num('maxTicketsPerHour')} />}</Field>
          <Field label="Keep closed tickets for (months)" hint="Retention is a policy decision - confirm with People & Culture and legal.">{(a) => <Input {...a} type="number" min={12} max={120} {...num('retentionMonths')} />}</Field>
          <label className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm sm:col-span-2">Close resolved tickets automatically after the reopen window<Switch checked={s.autoCloseResolved} onCheckedChange={(v) => setS({ ...s, autoCloseResolved: v })} /></label>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Monthly cadence (working days after salary credit)</CardTitle><CardDescription>Targets for the People &amp; Culture team, shown on campaign pages.</CardDescription></CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-5">
          {(['triageDays', 'validationDays', 'sessionDays', 'closureDays', 'reportingDays'] as const).map((k) => (
            <Field key={k} label={{ triageDays: 'Triage', validationDays: 'Validation', sessionDays: 'Sessions', closureDays: 'Closure', reportingDays: 'Reporting' }[k]}>
              {(a) => <Input {...a} type="number" min={0} max={30} value={s.cadence[k]} onChange={(e) => setS({ ...s, cadence: { ...s.cadence, [k]: Number(e.target.value) } })} />}
            </Field>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Notifications and attachments</CardTitle><CardDescription>In-app notifications are always on. Messages never include amounts or query details.</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-3">
          <label className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm">Email notifications (needs the Gmail service account set up - see DEPLOYMENT.md)<Switch checked={s.emailNotifications} onCheckedChange={(v) => setS({ ...s, emailNotifications: v })} /></label>
          <label className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm">Slack alerts to an HR operations channel (P1 and SLA escalations, ticket IDs only)<Switch checked={s.slackNotifications} onCheckedChange={(v) => setS({ ...s, slackNotifications: v })} /></label>
          <label className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-line px-3 py-2 text-sm text-muted">File attachments - off until a private, approved file store with malware scanning exists and IT/security approves<Switch checked={false} disabled aria-label="Attachments (disabled)" /></label>
          <div className="flex flex-col gap-2 rounded-lg bg-surface-2 p-3">
            <p className="text-sm">Check the set-up before switching alerts on. The test email goes only to you; the Slack test says only that it is a test.</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" loading={test.isPending && test.variables === 'email'} disabled={test.isPending} onClick={() => test.mutate('email')}>Send me a test email</Button>
              <Button type="button" variant="outline" size="sm" loading={test.isPending && test.variables === 'slack'} disabled={test.isPending} onClick={() => test.mutate('slack')}>Send a test Slack message</Button>
            </div>
            {testResult && (
              <Callout tone={testResult.ok ? 'success' : 'warning'}>
                {testResult.ok
                  ? (testResult.channel === 'email' ? 'Test email sent. Check your inbox (and spam folder).' : 'Test message sent. Check the Slack channel.')
                  : <>Not sent: {testResult.error} IT can follow the steps in docs/DEPLOYMENT.md.</>}
              </Callout>
            )}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Departments</CardTitle><CardDescription>Shown in the submission form. Deactivate instead of deleting so past tickets keep their department.</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-2">
          {depts.map((d, i) => (
            <div key={d.id ?? `n${i}`} className="flex items-center gap-2">
              <Input aria-label="Department name" value={d.name} onChange={(e) => setDepts(depts.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} maxLength={80} />
              <label className="flex shrink-0 items-center gap-2 text-sm"><Switch checked={d.isActive} onCheckedChange={(v) => setDepts(depts.map((x, j) => (j === i ? { ...x, isActive: v } : x)))} aria-label={`${d.name} active`} />Active</label>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setDepts([...depts, { name: '', isActive: true }])}><Plus />Add department</Button>
        </CardContent>
      </Card>
      <div className="sticky bottom-0 -mx-1 flex justify-end border-t border-line bg-bg/95 px-1 py-3 backdrop-blur"><Button type="submit" loading={save.isPending}>Save settings</Button></div>
    </form>
  );
}

export function CategoriesPage() {
  const qc = useQueryClient();
  const ref = useReference();
  const [newSub, setNewSub] = useState<Record<number, string>>({});
  const [newCat, setNewCat] = useState('');
  const refresh = () => { qc.invalidateQueries({ queryKey: ['admin-reference'] }); qc.invalidateQueries({ queryKey: ['meta'] }); };
  const m = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onSuccess: () => { toast.success('Saved'); refresh(); }, onError: (e) => toast.error(errorMessage(e)) });
  if (ref.error) return <ErrorState error={ref.error} />;
  if (!ref.data) return <Skeleton className="h-[600px]" />;
  const r = ref.data;
  return (
    <div className="flex flex-col gap-4">
      <Callout tone="info">Categories and subcategories drive the submission form, routing and default priority. Deactivate items rather than renaming their meaning - past tickets keep their original category.</Callout>
      {r.categories.map((c) => (
        <Card key={c.id} className={c.is_active ? '' : 'opacity-70'}>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>{c.code}. {c.name} {c.is_fnf ? <Badge tone="warning" className="ml-1">Former employees can use</Badge> : null}</CardTitle>
            <div className="flex items-center gap-2">
              <Select className="h-8 w-auto text-[13px]" aria-label={`${c.name} default priority`} value={c.default_priority}
                onChange={(e) => m.mutate(() => patch(`/api/admin/categories/${c.id}`, { name: c.name, description: c.description, defaultPriority: e.target.value, isActive: !!c.is_active, sortOrder: c.sort_order, isFnf: !!c.is_fnf }))}>
                {PRIORITIES.map((p) => <option key={p} value={p}>Default {p}</option>)}
              </Select>
              <label className="flex items-center gap-2 text-sm"><Switch checked={!!c.is_active} onCheckedChange={(v) => m.mutate(() => patch(`/api/admin/categories/${c.id}`, { name: c.name, description: c.description, defaultPriority: c.default_priority, isActive: v, sortOrder: c.sort_order, isFnf: !!c.is_fnf }))} aria-label={`${c.name} active`} />Active</label>
            </div>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-line text-sm">
              {r.subcategories.filter((s) => s.category_id === c.id).map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className={s.is_active ? 'flex-1' : 'flex-1 text-muted line-through'}>{s.name}</span>
                  {s.asks_unpaid ? <Badge tone="danger">Asks "fully unpaid?"</Badge> : null}
                  <Select className="h-8 w-auto text-[13px]" aria-label={`${s.name} priority`} value={s.default_priority}
                    onChange={(e) => m.mutate(() => patch(`/api/admin/subcategories/${s.id}`, { categoryId: c.id, name: s.name, defaultPriority: e.target.value, asksUnpaid: !!s.asks_unpaid, isActive: !!s.is_active, sortOrder: s.sort_order }))}>
                    {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                  </Select>
                  <Switch checked={!!s.is_active} aria-label={`${s.name} active`} onCheckedChange={(v) => m.mutate(() => patch(`/api/admin/subcategories/${s.id}`, { categoryId: c.id, name: s.name, defaultPriority: s.default_priority, asksUnpaid: !!s.asks_unpaid, isActive: v, sortOrder: s.sort_order }))} />
                </li>
              ))}
            </ul>
            <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); const name = (newSub[c.id] ?? '').trim(); if (name) m.mutate(() => post('/api/admin/subcategories', { categoryId: c.id, name, defaultPriority: c.default_priority, asksUnpaid: false, isActive: true, sortOrder: 500 }).then(() => setNewSub({ ...newSub, [c.id]: '' }))); }}>
              <Input aria-label={`New subcategory in ${c.name}`} placeholder="New subcategory" value={newSub[c.id] ?? ''} onChange={(e) => setNewSub({ ...newSub, [c.id]: e.target.value })} maxLength={120} />
              <Button type="submit" variant="outline"><Plus />Add</Button>
            </form>
          </CardContent>
        </Card>
      ))}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (newCat.trim()) m.mutate(() => post('/api/admin/categories', { name: newCat.trim(), description: '', defaultPriority: 'P3', isActive: true, sortOrder: 500 }).then(() => setNewCat(''))); }}>
        <Input aria-label="New category" placeholder="New category name" value={newCat} onChange={(e) => setNewCat(e.target.value)} maxLength={120} />
        <Button type="submit"><Plus />Add category</Button>
      </form>
    </div>
  );
}

const TRIGGERS: Record<string, string> = { ack_breach: 'Acknowledgement overdue', resolution_at_risk: 'Resolution at risk (under 25% of time left)', resolution_breach: 'Resolution overdue', resolution_breach_1d: 'Resolution overdue by a business day' };

export function SlaPage() {
  const qc = useQueryClient();
  const ref = useReference();
  const assignees = useAssignees();
  const [pol, setPol] = useState<Reference['slaPolicies']>([]);
  const [rules, setRules] = useState<{ trigger: string; priority: string; notifyRole: string }[]>([]);
  const [hol, setHol] = useState({ date: '', name: '', locationId: '' });
  const [route, setRoute] = useState({ locationId: '', categoryId: '', priority: '', assigneeId: '', team: 'hr' });
  useEffect(() => { if (ref.data) { setPol(ref.data.slaPolicies); setRules(ref.data.escalationRules.map((r) => ({ trigger: r.trigger, priority: r.priority ?? '', notifyRole: r.notify_role }))); } }, [ref.data]);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin-reference'] });
  const m = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onSuccess: () => { toast.success('Saved'); refresh(); }, onError: (e) => toast.error(errorMessage(e)) });
  if (ref.error) return <ErrorState error={ref.error} />;
  if (!ref.data) return <Skeleton className="h-[600px]" />;
  const r = ref.data;
  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardHeader><CardTitle>Service levels</CardTitle><CardDescription>Applied to new tickets and to priority changes. Days mean working days of the configured business hours.</CardDescription></CardHeader>
        <CardContent>
          <TableWrap><Table>
            <thead><tr><Th>Priority</Th><Th>Acknowledge within</Th><Th>Resolve within</Th></tr></thead>
            <tbody>{pol.map((p, i) => (
              <tr key={p.priority}>
                <Td><span className="font-medium">{PRIORITY_LABELS[p.priority]}</span><span className="block text-xs text-muted">{p.example}</span></Td>
                {(['ack', 'resolution'] as const).map((k) => (
                  <Td key={k}><div className="flex gap-2">
                    <Input aria-label={`${p.priority} ${k} value`} type="number" min={1} max={1000} className="w-20" value={p[`${k}_value`]} onChange={(e) => setPol(pol.map((x, j) => (j === i ? { ...x, [`${k}_value`]: Number(e.target.value) } : x)))} />
                    <Select aria-label={`${p.priority} ${k} unit`} className="w-28" value={p[`${k}_unit`]} onChange={(e) => setPol(pol.map((x, j) => (j === i ? { ...x, [`${k}_unit`]: e.target.value as 'hours' | 'days' } : x)))}><option value="hours">hours</option><option value="days">days</option></Select>
                  </div></Td>
                ))}
              </tr>
            ))}</tbody>
          </Table></TableWrap>
          <Button className="mt-3" loading={m.isPending} onClick={() => m.mutate(() => put('/api/admin/sla-policies', { policies: pol.map((p) => ({ priority: p.priority, ackValue: p.ack_value, ackUnit: p.ack_unit, resolutionValue: p.resolution_value, resolutionUnit: p.resolution_unit })) }))}>Save service levels</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Escalations</CardTitle><CardDescription>Checked every 15 minutes. Each rule notifies once per ticket and due time.</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-2">
          {rules.map((x, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <Select aria-label="Trigger" className="w-auto" value={x.trigger} onChange={(e) => setRules(rules.map((y, j) => (j === i ? { ...y, trigger: e.target.value } : y)))}>{Object.entries(TRIGGERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
              <Select aria-label="Priority" className="w-auto" value={x.priority} onChange={(e) => setRules(rules.map((y, j) => (j === i ? { ...y, priority: e.target.value } : y)))}><option value="">Any priority</option>{PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}</Select>
              <span className="text-sm text-muted">notify</span>
              <Select aria-label="Notify" className="w-auto" value={x.notifyRole} onChange={(e) => setRules(rules.map((y, j) => (j === i ? { ...y, notifyRole: e.target.value } : y)))}><option value="owner">Ticket owner</option><option value="hr">HR for the location</option><option value="admin">Admins (CHRO)</option></Select>
              <Button variant="ghost" size="icon" aria-label="Remove rule" onClick={() => setRules(rules.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          ))}
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setRules([...rules, { trigger: 'resolution_breach', priority: '', notifyRole: 'hr' }])}><Plus />Add rule</Button>
            <Button size="sm" loading={m.isPending} onClick={() => m.mutate(() => put('/api/admin/escalation-rules', { rules: rules.map((x) => ({ trigger: x.trigger, priority: x.priority || null, notifyRole: x.notifyRole })) }))}>Save escalations</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Holidays</CardTitle><CardDescription>Excluded from SLA time. Add company-wide holidays or ones for a single office, as approved by People &amp; Culture.</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-3">
          {r.holidays.length === 0 ? <p className="text-sm text-muted">No holidays configured yet.</p> : (
            <ul className="divide-y divide-line text-sm">{r.holidays.map((h) => (
              <li key={h.id} className="flex items-center gap-3 py-2"><span className="w-28 tabular">{formatDate(h.date)}</span><span className="flex-1">{h.name}</span><Badge>{h.location_name ?? 'All locations'}</Badge>
                <Button variant="ghost" size="icon" aria-label={`Remove ${h.name}`} onClick={() => m.mutate(() => del(`/api/admin/holidays/${h.id}`))}><Trash2 /></Button></li>
            ))}</ul>
          )}
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); m.mutate(() => post('/api/admin/holidays', { date: hol.date, name: hol.name, locationId: hol.locationId ? Number(hol.locationId) : null }).then(() => setHol({ date: '', name: '', locationId: '' }))); }}>
            <Input type="date" aria-label="Holiday date" className="w-44" value={hol.date} onChange={(e) => setHol({ ...hol, date: e.target.value })} required />
            <Input aria-label="Holiday name" placeholder="Name" className="w-56" value={hol.name} onChange={(e) => setHol({ ...hol, name: e.target.value })} required maxLength={120} />
            <Select aria-label="Holiday location" className="w-auto" value={hol.locationId} onChange={(e) => setHol({ ...hol, locationId: e.target.value })}><option value="">All locations</option>{r.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
            <Button type="submit" variant="outline"><Plus />Add holiday</Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Routing</CardTitle><CardDescription>New tickets go to the most specific matching rule's owner; otherwise to the unassigned queue for the location's HR.</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-3">
          {r.routingRules.length > 0 && (
            <ul className="divide-y divide-line text-sm">{r.routingRules.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="flex-1">{x.location_name ?? 'Any location'} · {x.category_name ?? 'any category'} · {x.priority ?? 'any priority'} → <span className="font-medium">{x.assignee_name}</span> ({x.team === 'finance' ? 'Finance' : 'HR'})</span>
                <Button variant="ghost" size="icon" aria-label="Remove routing rule" onClick={() => m.mutate(() => del(`/api/admin/routing-rules/${x.id}`))}><Trash2 /></Button>
              </li>
            ))}</ul>
          )}
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); m.mutate(() => post('/api/admin/routing-rules', { locationId: route.locationId ? Number(route.locationId) : null, categoryId: route.categoryId ? Number(route.categoryId) : null, priority: route.priority || null, assigneeId: route.assigneeId, team: route.team })); }}>
            <Select aria-label="Location" className="w-auto" value={route.locationId} onChange={(e) => setRoute({ ...route, locationId: e.target.value })}><option value="">Any location</option>{r.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
            <Select aria-label="Category" className="w-auto" value={route.categoryId} onChange={(e) => setRoute({ ...route, categoryId: e.target.value })}><option value="">Any category</option>{r.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
            <Select aria-label="Priority" className="w-auto" value={route.priority} onChange={(e) => setRoute({ ...route, priority: e.target.value })}><option value="">Any priority</option>{PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}</Select>
            <Select aria-label="Assign to" className="w-auto" value={route.assigneeId} onChange={(e) => setRoute({ ...route, assigneeId: e.target.value })} required><option value="">Assign to…</option>{assignees.data?.users.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
            <Select aria-label="Team" className="w-auto" value={route.team} onChange={(e) => setRoute({ ...route, team: e.target.value })}><option value="hr">HR</option><option value="finance">Finance</option></Select>
            <Button type="submit" variant="outline" disabled={!route.assigneeId}><Plus />Add rule</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
