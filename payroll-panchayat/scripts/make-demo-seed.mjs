#!/usr/bin/env node
// Generates SYNTHETIC demo data for a LOCAL database:
//   npm run db:seed:local
// Every person, email (example.com), employee ID, amount and message is made
// up. Never run the output against a production database: it starts by
// deleting all users and tickets.

import { readFileSync } from 'node:fs';

const SEED = Number(process.env.SEED || 20261130);
// DEMO_SCALE > 1 multiplies people and tickets (used to measure query cost on a bigger table).
const SCALE = Math.max(1, Number(process.env.DEMO_SCALE || 1));
const NOW = Date.now();
const IST = 330 * 60_000;
const DAY = 86_400_000;

// ------------------------------------------------------------------ helpers
let s = SEED >>> 0;
const rand = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rand() * a.length)];
const between = (a, b) => a + rand() * (b - a);
const weighted = (pairs) => { const total = pairs.reduce((x, [, w]) => x + w, 0); let r = rand() * total; for (const [v, w] of pairs) { if ((r -= w) <= 0) return v; } return pairs[0][0]; };
const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.floor(rand() * 16); return (c === 'x' ? r : (r & 3) | 8).toString(16); });
const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(Math.round(v)) : typeof v === 'boolean' ? (v ? '1' : '0') : `'${String(v).replace(/'/g, "''")}'`);
const out = [];
const insert = (table, row) => out.push(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(q).join(', ')});`);

const parts = (ms) => { const d = new Date(ms + IST); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), dow: d.getUTCDay() }; };
const istTime = (y, m, d, hh = 0, mi = 0) => Date.UTC(y, m - 1, d, hh, mi) - IST;
const isoDate = (ms) => { const p = parts(ms); return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`; };
const ym = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
const addMonths = (s0, n) => { const [y, m] = s0.split('-').map(Number); const t = y * 12 + (m - 1) + n; return ym(Math.floor(t / 12), (t % 12) + 1); };
const working = (ms) => { const p = parts(ms); return p.dow >= 1 && p.dow <= 5; };
const START = 9 * 60 + 30, END = 18 * 60 + 30, PER_DAY = END - START;

function addBusinessMinutes(from, minutes) {
  let cursor = from;
  let remaining = Math.round(minutes);
  for (let i = 0; i < 800; i++) {
    const p = parts(cursor);
    const ws = istTime(p.y, p.m, p.d, 9, 30), we = istTime(p.y, p.m, p.d, 18, 30);
    if (p.dow >= 1 && p.dow <= 5) {
      const st = Math.max(cursor, ws);
      if (st < we) {
        const avail = Math.floor((we - st) / 60_000);
        if (remaining <= avail) return st + remaining * 60_000;
        remaining -= avail;
      }
    }
    const n = parts(istTime(p.y, p.m, p.d) + DAY + 3_600_000);
    cursor = istTime(n.y, n.m, n.d, 9, 30);
  }
  throw new Error('no business time');
}
/** A random moment inside business hours on the given day (or the next working day). */
function businessMoment(dayMs) {
  let p = parts(dayMs);
  while (!(p.dow >= 1 && p.dow <= 5)) p = parts(istTime(p.y, p.m, p.d) + DAY + 3_600_000);
  return istTime(p.y, p.m, p.d, 9, 30) + Math.floor(between(0, PER_DAY - 20)) * 60_000;
}
function lastWorkingDay(month) {
  const [y, m] = month.split('-').map(Number);
  let d = new Date(Date.UTC(y, m, 0)).getUTCDate();
  while (!working(istTime(y, m, d, 12))) d--;
  return istTime(y, m, d, 12);
}
const payrollMonthFor = (ms) => { const p = parts(ms); return p.d >= 27 ? addMonths(ym(p.y, p.m), 1) : ym(p.y, p.m); };

// ------------------------------------------------------------------ reference (ids from migrations/0002)
const LOC = { BLR: 1, HYD: 2, BBSR: 3, OTH: 4 };
const DEPTS = 12;
const SLA = { P1: [120, 1 * PER_DAY], P2: [240, 2 * PER_DAY], P3: [PER_DAY, 5 * PER_DAY], P4: [PER_DAY, 5 * PER_DAY] };
// Subcategories exactly as the reference migration inserts them (ids follow insertion order).
const ref = readFileSync(new URL('../migrations/0002_reference_data.sql', import.meta.url), 'utf8');
const subStart = ref.indexOf('INSERT INTO ticket_subcategories');
const SUBS = [...ref.slice(subStart, ref.indexOf(';', subStart)).matchAll(/\((\d+), '((?:[^']|'')*)', '(P[1-4])', ([01]), (\d+)\)/g)]
  .map((m, i) => ({ id: i + 1, cat: Number(m[1]), name: m[2].replace(/''/g, "'"), prio: m[3], asksUnpaid: m[4] === '1' }));
if (SUBS.length < 40) throw new Error(`Could not read subcategories from the migration (found ${SUBS.length})`);
const CATS = {
  1: { w: 30, money: true, rc: ['calculation_error', 'bank_or_transfer', 'no_error_clarification', 'employee_data_change'] },
  2: { w: 22, money: true, rc: ['attendance_data', 'input_delay', 'no_error_clarification'] },
  3: { w: 9, money: false, rc: ['no_error_clarification', 'statutory_change', 'policy_misinterpretation'] },
  4: { w: 13, money: false, rc: ['employee_data_change', 'system_configuration', 'no_error_clarification'] },
  5: { w: 11, money: true, rc: ['input_delay', 'communication_gap', 'calculation_error'] },
  6: { w: 8, money: true, rc: ['input_delay', 'communication_gap'] },
  7: { w: 5, money: true, rc: ['calculation_error', 'communication_gap'] },
  9: { w: 2, money: false, rc: ['no_error_clarification', 'other'] },
};
for (const [k, v] of Object.entries(CATS)) v.subs = SUBS.filter((x) => x.cat === Number(k));

const TITLES = {
  1: ['Salary credited is lower than expected', 'Payslip shows a different net pay', 'Salary not received yet', 'Question about my salary structure'],
  2: ['LOP applied for days I was on leave', 'Attendance deduction looks incorrect', 'Missed punch marked as absence', 'Working days count seems wrong'],
  3: ['PF contribution looks different this month', 'Professional Tax deducted twice?', 'UAN not linked on my payslip', 'ESI deduction query'],
  4: ['TDS higher than expected', 'Tax regime change not applied', 'Investment proofs not considered', 'Form 16 query'],
  5: ['Sales incentive not paid', 'Quarterly incentive amount differs', 'Variable pay missing from payslip'],
  6: ['Travel reimbursement not paid', 'Insurance deduction query', 'Expense claim still pending'],
  7: ['Arrears from revision not paid', 'Recovery amount is unclear'],
  9: ['General payroll question', 'Need help reading my payslip'],
};
const DESCRIPTIONS = [
  'The amount on my payslip does not match what I expected for this cycle. Please check and let me know what changed.',
  'I compared this month with last month and the difference is not clear to me. Could you please review?',
  'I was on approved leave and want to make sure the deduction is correct. Happy to share more details here.',
  'My manager confirmed the approval but I do not see it reflected yet. Requesting a quick review.',
  'Please help me understand this line on my payslip. I could not find the answer in the FAQ.',
];
const ACKS = ['Thanks for raising this. We are checking it with payroll and will update you here.', 'Received - we are reviewing your payslip for this cycle.'];
const INFO_REQ = ['Could you confirm the dates of the leave you applied for during this cycle?', 'Please confirm which payslip line you are referring to so we can check the right component.', 'Could you share the approval reference your manager gave you? (No documents with bank or ID numbers, please.)'];
const EMP_REPLY = ['Thanks - the dates were the 3rd and 4th of the month, approved in the leave tool.', 'It is the variable pay line. I expected it in this cycle.', 'Shared the reference with my manager copied as well.'];
const INTERNAL = ['Checked the attendance register - leave approval reached payroll after the cut-off.', 'Validated with the payroll register; difference matches late input.', 'Finance confirmed the amount; correction can go in the next run.', 'No error found. Explained the component split to the employee.'];
const RESOLUTIONS = {
  error: ['We found the issue: an input reached payroll after the cut-off. The correction will be paid in the next payroll run and shown as a separate line.', 'Thank you for flagging this. The amount was calculated incorrectly and has been corrected; the difference will be paid with the next salary.'],
  noError: ['We rechecked your salary for this cycle. The amount is correct: the change comes from the attendance and tax components listed on your payslip. Happy to walk you through it at the Payroll Panchayat.', 'We have reviewed this and there is no error. The difference is explained by the components on your payslip; we have added a short explanation here.'],
};
const PREVENTIVE = ['Send a reminder to managers two days before the attendance cut-off.', 'Add a pre-payroll check for incentive inputs received after cut-off.', 'Reconcile leave approvals with attendance before locking payroll.', 'Update the payroll checklist for statutory changes.'];

// ------------------------------------------------------------------ people (synthetic)
const FIRST = ['Aarav', 'Aditi', 'Akash', 'Ananya', 'Arjun', 'Bhavna', 'Chetan', 'Deepa', 'Divya', 'Farhan', 'Gauri', 'Harsh', 'Isha', 'Jatin', 'Kavya', 'Kiran', 'Lakshmi', 'Manav', 'Nandini', 'Nikhil', 'Pooja', 'Rohan', 'Sana', 'Siddharth', 'Sneha', 'Tanvi', 'Uday', 'Varun', 'Yamini', 'Zoya', 'Abhishek', 'Bhoomi', 'Debashis', 'Ipsita', 'Subhashree', 'Pranav', 'Ritika', 'Sourav', 'Tejas', 'Vidya'];
const LAST = ['Agarwal', 'Bose', 'Chopra', 'Desai', 'Gupta', 'Hegde', 'Iyer', 'Jain', 'Kapoor', 'Kulkarni', 'Menon', 'Mishra', 'Mohanty', 'Naidu', 'Patel', 'Pillai', 'Rao', 'Reddy', 'Sahu', 'Sen', 'Shetty', 'Singh', 'Varma', 'Yadav'];

const users = [];
let codeN = 1000;
function person(name, loc, roles = [], dept = null, designation = 'Associate', exited = false, email = null) {
  const id = uuid();
  const u = { id, name, email: email ?? `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`, loc, roles, dept: dept ?? 1 + Math.floor(rand() * DEPTS), designation, code: `DEMO${++codeN}`, exited };
  users.push(u);
  return u;
}
// Named demo accounts used in the guides and screenshots.
const asha = person('Asha Rao', LOC.BLR, [], 5, 'Software Engineer');
const meera = person('Meera Iyer', LOC.BLR, [['hr', LOC.BLR]], 10, 'People Partner');
const karthik = person('Karthik Reddy', LOC.HYD, [['hr', LOC.HYD]], 10, 'HR Executive');
const sasmita = person('Sasmita Das', LOC.BBSR, [['hr', LOC.BBSR]], 10, 'HR Executive');
const priya = person('Priya Nair', LOC.BLR, [['hr', null]], 10, 'People & Culture Lead');
const rahul = person('Rahul Mehta', LOC.BLR, [['finance', null]], 9, 'Payroll Administrator');
const anita = person('Anita Sharma', LOC.BLR, [['admin', null]], 11, 'Chief Human Resources Officer');
const used = new Set(users.map((u) => u.email));
for (let i = 0; i < 64 * Math.min(SCALE, 10); i++) {
  let name;
  do name = `${pick(FIRST)} ${pick(LAST)}`; while (used.has(`${name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`));
  used.add(`${name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`);
  const loc = weighted([[LOC.BLR, 45], [LOC.HYD, 25], [LOC.BBSR, 20], [LOC.OTH, 10]]);
  person(name, loc, [], null, pick(['Associate', 'Senior Associate', 'Analyst', 'Engineer', 'Manager', 'Executive']), i % 31 === 30);
}
const employees = users.filter((u) => !u.roles.length && !u.exited && u !== asha);
const hrFor = (loc) => (loc === LOC.BLR ? meera : loc === LOC.HYD ? karthik : loc === LOC.BBSR ? sasmita : priya);

// ------------------------------------------------------------------ wipe + people
out.push('-- SYNTHETIC DEMO DATA - local development only. Generated by scripts/make-demo-seed.mjs');
for (const t of ['notifications', 'employee_feedback', 'root_cause_records', 'financial_adjustments', 'sla_events', 'attachments', 'ticket_status_history', 'ticket_comments',
  'ticket_assignments', 'appointment_bookings', 'appointment_slots', 'appointment_sessions']) out.push(`DELETE FROM ${t};`);
out.push('UPDATE tickets SET previous_ticket_id = NULL, duplicate_of_ticket_id = NULL;');
for (const t of ['tickets', 'ticket_sequences', 'campaign_hr_reps', 'campaigns', 'payroll_cycles', 'saved_views', 'routing_rules', 'external_access_grants', 'sessions', 'oauth_states',
  'user_roles', 'employee_profiles', 'users', 'audit_logs', 'rate_limits']) out.push(`DELETE FROM ${t};`);

const created0 = NOW - 400 * DAY;
for (const u of users) {
  insert('users', { id: u.id, email: u.email, name: u.name, status: 'active', last_login_at: u.roles.length || u === asha ? NOW - Math.floor(between(1, 48)) * 3_600_000 : null, created_at: created0, updated_at: created0 });
  insert('employee_profiles', { user_id: u.id, employee_code: u.code, location_id: u.loc, department_id: u.dept, designation: u.designation, employment_status: u.exited ? 'exited' : 'active', exit_date: u.exited ? isoDate(NOW - 40 * DAY) : null, updated_at: created0 });
  for (const [role, loc] of u.roles) insert('user_roles', { user_id: u.id, role_key: role, location_id: loc, created_at: created0 });
}
insert('routing_rules', { location_id: LOC.OTH, category_id: null, priority: null, assignee_id: priya.id, team: 'hr', created_at: created0 });

// ------------------------------------------------------------------ cycles + campaigns
const CURRENT = payrollMonthFor(NOW);              // the cycle in progress
const LATEST = addMonths(CURRENT, -1);             // latest payroll that was paid
const MONTHS = Array.from({ length: 6 }, (_, i) => addMonths(LATEST, i - 5));
const headcount = { 0: 412, 1: 418, 2: 425, 3: 431, 4: 437 };
const campaigns = {};
let campaignId = 0;
for (const [i, m] of MONTHS.entries()) {
  const [y, mm] = m.split('-').map(Number);
  const prev = addMonths(m, -1).split('-').map(Number);
  const credit = lastWorkingDay(m);
  insert('payroll_cycles', {
    payroll_month: m, cycle_start: `${ym(prev[0], prev[1])}-27`, cycle_end: `${m}-26`, salary_credit_date: isoDate(credit),
    employees_processed: headcount[i] ?? null, notes: headcount[i] ? 'Demo headcount' : '', updated_at: credit,
  });
  const isLatest = m === LATEST;
  const opens = credit;
  const closes = credit + 10 * DAY;
  const id = ++campaignId;
  campaigns[m] = { id, code: `PPC-${m.replace('-', '')}`, opens, closes, credit };
  insert('campaigns', {
    id, code: `PPC-${m.replace('-', '')}`, name: `Payroll Panchayat - ${new Date(Date.UTC(y, mm - 1, 15)).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}`,
    payroll_month: m, opens_on: isoDate(opens), closes_on: isoDate(closes), status: isLatest && NOW < closes ? 'open' : 'completed', location_id: null,
    announcement: isLatest ? 'Salaries for this cycle have been credited. If something on your payslip is unclear, raise a ticket by the deadline or book a slot at the Payroll Panchayat.' : '',
    created_by: anita.id, created_at: opens - DAY, updated_at: opens - DAY,
  });
  for (const rep of [meera, karthik, sasmita]) insert('campaign_hr_reps', { campaign_id: id, user_id: rep.id });
}

// ------------------------------------------------------------------ tickets
const seq = {};
const tickets = [];
let commentId = 0;
const notifications = [];

function newTicket({ emp, month, created, cat, finalStatus, title, description, script, subName }) {
  const c = CATS[cat];
  // Mostly ordinary queries; "salary not credited" stays rare.
  const sub = (subName && c.subs.find((x) => x.name === subName)) || pick(c.subs.filter((x) => x.prio !== 'P1' || rand() < 0.15)) || c.subs[0];
  const subId = sub.id, subPrio = sub.prio;
  const salaryUnpaid = sub.asksUnpaid ? sub.prio === 'P1' && rand() < 0.7 : null;
  const previouslyReported = rand() < 0.08;
  let priority = subPrio;
  if (salaryUnpaid) priority = 'P1';
  else if (previouslyReported && priority > 'P2') priority = { P3: 'P2', P4: 'P3' }[priority];
  const loc = emp.loc;
  const locCode = Object.keys(LOC).find((k) => LOC[k] === loc);
  const key = `${month}|${locCode}`;
  seq[key] = (seq[key] ?? 0) + 1;
  const code = `PP-${month.replace('-', '')}-${locCode}-${String(seq[key]).padStart(4, '0')}`;
  const [ackMin, resMin] = SLA[priority];
  const ackDue = addBusinessMinutes(created, ackMin);
  const resDue = addBusinessMinutes(created, resMin);
  const owner = hrFor(loc);
  const t = {
    id: uuid(), code, emp, month, cat, subId, priority, salaryUnpaid, previouslyReported, created, ackDue, resDue, owner, finalStatus, script,
    title: title ?? pick([sub.name, `${sub.name} - please check`, `Query: ${sub.name.toLowerCase()}`, ...(rand() < 0.3 ? TITLES[cat] : [])]),
    description: description ?? pick(DESCRIPTIONS), history: [], comments: [], status: 'submitted',
    acknowledged_at: null, resolution_communicated_at: null, resolved_at: null, closed_at: null, first_response_at: null, finance: false,
    confirmation: null, duplicateOf: null, adjustment: null, rca: null, feedback: null, reopened: 0, updated: created,
  };
  if (c.money) {
    const expected = Math.round(between(40_000, 180_000)) * 100;
    const diff = Math.round(between(500, 15_000)) * 100;
    t.expected = expected; t.actual = salaryUnpaid ? 0 : expected - diff;
  }
  t.history.push({ from: null, to: 'submitted', by: emp.id, at: created, reason: 'Ticket submitted' });
  tickets.push(t);
  return t;
}

function advance(t) {
  const chain = {
    closed: ['acknowledged', 'under_review', 'resolution_communicated', 'resolved', 'closed'],
    resolved: ['acknowledged', 'under_review', 'resolution_communicated', 'resolved'],
    resolution_communicated: ['acknowledged', 'under_review', 'resolution_communicated'],
    financial_adjustment_pending: ['acknowledged', 'under_review', 'financial_adjustment_pending'],
    awaiting_finance: ['acknowledged', 'under_review', 'awaiting_finance'],
    awaiting_employee: ['acknowledged', 'awaiting_employee'],
    under_review: ['acknowledged', 'under_review'],
    acknowledged: ['acknowledged'],
    submitted: [],
    cancelled: ['cancelled'],
    duplicate: ['duplicate'],
  }[t.finalStatus];
  const [, resMin] = SLA[t.priority];
  const ackMin = SLA[t.priority][0];
  const willError = rand() < 0.45;
  const detour = rand() < 0.25 && t.finalStatus !== 'awaiting_employee';
  let at = t.created;
  const step = (to, when, by, reason = '') => {
    if (when > NOW - 60_000) return false;
    t.history.push({ from: t.status, to, by, at: when, reason });
    t.status = to; t.updated = when; at = when;
    if (to === 'acknowledged' && !t.acknowledged_at) t.acknowledged_at = when;
    if (to === 'resolution_communicated') t.resolution_communicated_at = when;
    if (to === 'resolved') { t.resolved_at = when; t.resolution_communicated_at ??= when; }
    if (to === 'closed') t.closed_at = when;
    if (to === 'awaiting_finance') t.finance = true;
    return true;
  };
  const comment = (author, role, visibility, kind, body, when) => {
    if (when > NOW - 60_000) return;
    t.comments.push({ id: ++commentId, author, role, visibility, kind, body, at: when });
    if (visibility === 'employee' && role !== 'employee' && !t.first_response_at) t.first_response_at = when;
    t.updated = Math.max(t.updated, when);
  };
  for (const to of chain) {
    if (to === 'acknowledged') {
      const when = addBusinessMinutes(t.created, ackMin * between(0.1, 1.35));
      if (!step('acknowledged', when, t.owner.id)) break;
      if (rand() < 0.6) comment(t.owner.id, 'hr', 'employee', 'comment', pick(ACKS), when + 60_000);
    } else if (to === 'under_review') {
      if (!step('under_review', addBusinessMinutes(at, between(20, 240)), t.owner.id)) break;
      if (detour) {
        const ask = addBusinessMinutes(at, between(30, 300));
        if (!step('awaiting_employee', ask, t.owner.id)) break;
        comment(t.owner.id, 'hr', 'employee', 'info_request', pick(INFO_REQ), ask);
        const reply = addBusinessMinutes(ask, between(60, 900));
        if (reply > NOW - 60_000) break;
        comment(t.emp.id, 'employee', 'employee', 'comment', pick(EMP_REPLY), reply);
        step('under_review', reply, null, 'Employee responded');
      }
      comment(t.owner.id, 'hr', 'internal', 'comment', pick(INTERNAL), addBusinessMinutes(at, between(10, 120)));
    } else if (to === 'awaiting_finance') {
      if (!step('awaiting_finance', addBusinessMinutes(at, between(60, 600)), t.owner.id, 'Finance validation needed')) break;
    } else if (to === 'awaiting_employee') {
      const ask = addBusinessMinutes(at, between(30, 300));
      if (!step('awaiting_employee', ask, t.owner.id)) break;
      comment(t.owner.id, 'hr', 'employee', 'info_request', pick(INFO_REQ), ask);
    } else if (to === 'financial_adjustment_pending') {
      const when = addBusinessMinutes(at, between(120, 900));
      if (when > NOW - 60_000) break;
      t.finance = true;
      const owed = t.expected && t.actual !== undefined ? t.expected - t.actual : Math.round(between(500, 9000)) * 100;
      t.adjustment = { discrepancy: owed, approved: owed, status: rand() < 0.5 ? 'scheduled' : 'approved', committed: isoDate(lastWorkingDay(addMonths(t.month, 1))), paid: null, at: when };
      step('financial_adjustment_pending', when, rahul.id, 'Correction approved for the next payroll run');
      comment(rahul.id, 'finance', 'internal', 'comment', 'Correction approved; will be processed in the next run.', when);
    } else if (to === 'resolution_communicated') {
      const when = addBusinessMinutes(t.created, resMin * between(0.35, 1.3));
      if (when <= at || when > NOW - 60_000) break;
      if (willError && t.expected) {
        const disc = (t.expected - t.actual);
        t.adjustment = { discrepancy: disc, approved: disc, status: 'paid', committed: isoDate(lastWorkingDay(addMonths(t.month, 1))), paid: isoDate(Math.min(NOW - DAY, lastWorkingDay(addMonths(t.month, 1)))), at: when };
        t.finance = true;
      }
      comment(t.owner.id, 'hr', 'employee', 'resolution', pick(willError ? RESOLUTIONS.error : RESOLUTIONS.noError), when);
      step('resolution_communicated', when, t.owner.id);
    } else if (to === 'resolved') {
      const when = at + between(0.2, 2.5) * DAY;
      if (!step('resolved', when, t.emp.id, 'Employee accepted the resolution')) break;
      t.confirmation = 'accepted';
    } else if (to === 'closed') {
      if (!step('closed', t.resolved_at + 7 * DAY, null, 'Closed automatically after the reopen window')) break;
    } else if (to === 'cancelled') {
      comment(t.emp.id, 'employee', 'employee', 'comment', 'Cancelled: sorted out after talking to my manager.', t.created + between(1, 20) * 3_600_000);
      step('cancelled', t.created + between(1, 20) * 3_600_000, t.emp.id, 'Cancelled by employee');
    } else if (to === 'duplicate') {
      const orig = tickets.find((x) => x !== t && x.emp === t.emp && x.month === t.month && x.created < t.created);
      if (!orig) { t.finalStatus = 'cancelled'; return advance(t); }
      t.duplicateOf = orig.id;
      const when = addBusinessMinutes(t.created, between(30, 300));
      step('duplicate', when, t.owner.id, `Duplicate of ${orig.code}`);
      comment(t.owner.id, 'hr', 'employee', 'system', `This ticket has been linked to ${orig.code}, where your query is being handled.`, when);
    }
  }
  if (t.status === 'resolved' || t.status === 'closed') {
    const rcKey = willError ? pick(CATS[t.cat].rc.filter((r) => r !== 'no_error_clarification')) ?? 'other' : (CATS[t.cat].rc.includes('no_error_clarification') ? 'no_error_clarification' : 'communication_gap');
    const confirmed = willError && rcKey !== 'communication_gap';
    t.rca = { category: rcKey, confirmed, preventable: confirmed ? rand() < 0.6 : null, preventive: confirmed && rand() < 0.6 ? pick(PREVENTIVE) : '' };
    if (rand() < 0.55) t.feedback = { rating: weighted([[5, 45], [4, 30], [3, 15], [2, 7], [1, 3]]), at: (t.resolved_at ?? t.updated) + between(1, 30) * 3_600_000 };
    if (t.feedback && t.feedback.at > NOW) t.feedback = null;
  }
}

// Scripted tickets for the demo employee (Asha Rao).
const [m6, m5, m4, m3, m2, m1] = MONTHS; // m1 = latest paid payroll
const businessAfter = (ms, days) => businessMoment(ms + days * DAY);
newTicket({ emp: asha, month: m3, created: businessAfter(campaigns[m3].credit, 2), cat: 2, subName: 'Loss of Pay (LOP)', finalStatus: 'closed', title: 'LOP applied for days I was on approved leave', description: 'Two days were marked as loss of pay although my leave was approved in the leave tool. Please check the attendance for this cycle.' });
newTicket({ emp: asha, month: m2, created: businessAfter(campaigns[m2].credit, 3), cat: 5, subName: 'Quarterly incentive', finalStatus: 'resolution_communicated', title: 'Quarterly incentive amount differs from the plan', description: 'The quarterly incentive on my payslip is lower than what the incentive statement showed. Could you check the calculation?' });
const now11 = Math.min(NOW - 2 * 3_600_000, businessMoment(campaigns[m1].credit));
newTicket({ emp: asha, month: m1, created: now11, cat: 1, subName: 'Incorrect salary amount', finalStatus: 'submitted', title: 'Salary credited is lower than my payslip', description: 'The amount credited to my account is lower than the net pay on my payslip for this month. Please check.' });

// Random tickets for everyone else.
const volume = { [m6]: 20, [m5]: 24, [m4]: 21, [m3]: 27, [m2]: 30, [m1]: 9 };
for (const m of MONTHS) {
  const credit = campaigns[m].credit;
  for (let i = 0; i < volume[m] * SCALE; i++) {
    const emp = pick(employees);
    const cat = Number(weighted(Object.entries(CATS).map(([k, v]) => [k, v.w])));
    const created = m === m1 ? Math.min(NOW - Math.floor(between(10, 300)) * 60_000, businessMoment(credit)) : businessMoment(credit + between(0, 11) * DAY);
    if (created > NOW) continue;
    const age = (NOW - created) / DAY;
    const finalStatus = m === m1
      ? weighted([['submitted', 45], ['acknowledged', 30], ['under_review', 15], ['awaiting_employee', 10]])
      : age > 20
        ? weighted([['closed', 80], ['cancelled', 6], ['duplicate', 4], ['financial_adjustment_pending', 3], ['awaiting_finance', 2], ['under_review', 2], ['resolved', 3]])
        : weighted([['closed', 30], ['resolved', 20], ['resolution_communicated', 12], ['under_review', 12], ['awaiting_finance', 8], ['awaiting_employee', 6], ['financial_adjustment_pending', 7], ['cancelled', 3], ['duplicate', 2]]);
    newTicket({ emp, month: m, created, cat, finalStatus });
  }
}
tickets.sort((a, b) => a.created - b.created);
for (const t of tickets) advance(t);

// Re-number codes in creation order so each month/location sequence is chronological.
for (const k of Object.keys(seq)) seq[k] = 0;
for (const t of tickets) {
  const locCode = t.code.split('-')[2];
  const key = `${t.month}|${locCode}`;
  seq[key] += 1;
  t.code = `PP-${t.month.replace('-', '')}-${locCode}-${String(seq[key]).padStart(4, '0')}`;
}
for (const t of tickets) {
  if (!t.duplicateOf) continue;
  const code = tickets.find((x) => x.id === t.duplicateOf).code;
  for (const c of t.comments) c.body = c.body.replace(/PP-\d{6}-[A-Z]+-\d{4}/, code);
  for (const h of t.history) h.reason = h.reason.replace(/PP-\d{6}-[A-Z]+-\d{4}/, code);
}

for (const t of tickets) {
  insert('tickets', {
    id: t.id, ticket_code: t.code, idempotency_key: uuid(), employee_user_id: t.emp.id, created_by: t.emp.id,
    employee_name: t.emp.name, employee_email: t.emp.email, employee_code: t.emp.code, designation: t.emp.designation,
    location_id: t.emp.loc, location_code: t.code.split('-')[2], department_id: t.emp.dept, payroll_month: t.month, campaign_id: campaigns[t.month].id,
    category_id: t.cat, subcategory_id: t.subId, title: t.title, description: t.description,
    expected_amount_paise: t.expected ?? null, actual_amount_paise: t.actual ?? null, previously_reported: t.previouslyReported, previous_ticket_id: null,
    salary_unpaid: t.salaryUnpaid, preferred_resolution: weighted([['portal', 60], ['email', 10], ['panchayat_in_person', 20], ['virtual_one_on_one', 10]]), preferred_contact_time: '',
    status: t.status, priority: t.priority, priority_suggested: t.priority, priority_reason: t.salaryUnpaid ? 'Salary reported as not paid' : t.previouslyReported ? 'Raised one level: reported before' : 'Default for this subcategory',
    assigned_owner_id: t.status === 'submitted' && rand() < 0.5 ? null : t.owner.id, assigned_team: t.status === 'awaiting_finance' ? 'finance' : 'hr', finance_involved: t.finance,
    payroll_validation_status: ['submitted', 'acknowledged'].includes(t.status) ? 'not_started' : t.rca ? 'validated' : 'in_progress',
    finance_validation_status: t.finance ? (t.status === 'awaiting_finance' ? 'in_progress' : 'validated') : 'not_applicable',
    expected_resolution_date: t.adjustment?.committed ?? null, approving_authority: t.adjustment ? 'Payroll Administrator' : '', duplicate_of_ticket_id: t.duplicateOf,
    escalation_level: !t.acknowledged_at && NOW > t.ackDue ? 1 : !t.resolution_communicated_at && NOW > t.resDue && !['cancelled', 'duplicate'].includes(t.status) ? 2 : 0,
    sla_ack_due_at: t.ackDue, sla_resolution_due_at: t.resDue, sla_paused_at: null, sla_paused_minutes: 0,
    acknowledged_at: t.acknowledged_at, resolution_communicated_at: t.resolution_communicated_at, resolved_at: t.resolved_at, closed_at: t.closed_at,
    reopened_count: 0, employee_confirmation: t.confirmation, first_response_at: t.first_response_at, version: t.history.length - 1, created_at: t.created, updated_at: t.updated,
  });
  for (const h of t.history) insert('ticket_status_history', { ticket_id: t.id, from_status: h.from, to_status: h.to, changed_by: h.by, reason: h.reason, created_at: Math.round(h.at) });
  for (const c of t.comments) insert('ticket_comments', { ticket_id: t.id, author_id: c.author, author_role: c.role, visibility: c.visibility, kind: c.kind, body: c.body, created_at: Math.round(c.at) });
  if (t.status !== 'submitted' || rand() < 0.5) insert('ticket_assignments', { ticket_id: t.id, assigned_to: t.owner.id, team: 'hr', assigned_by: priya.id, created_at: t.created + 600_000 });
  if (t.adjustment) {
    insert('financial_adjustments', {
      ticket_id: t.id, discrepancy_paise: t.adjustment.discrepancy, approved_correction_paise: t.adjustment.approved, adjustment_payroll_month: addMonths(t.month, 1),
      payment_status: t.adjustment.status, committed_date: t.adjustment.committed, actual_correction_date: t.adjustment.paid, notes: '',
      created_by: rahul.id, created_at: Math.round(t.adjustment.at), updated_by: rahul.id, updated_at: Math.round(t.adjustment.at),
    });
  }
  if (t.rca) {
    insert('root_cause_records', {
      ticket_id: t.id, category: t.rca.category, description: '', confirmed_error: t.rca.confirmed, preventable: t.rca.preventable,
      corrective_action: t.rca.confirmed ? 'Corrected in the following payroll run.' : '', preventive_action: t.rca.preventive, action_owner: t.rca.preventive ? 'Payroll Administrator' : '',
      target_date: t.rca.preventive ? isoDate(NOW + between(5, 40) * DAY) : null, created_by: t.owner.id, updated_at: Math.round(t.updated),
    });
  }
  if (t.feedback) insert('employee_feedback', { ticket_id: t.id, employee_user_id: t.emp.id, rating: t.feedback.rating, resolved_satisfactorily: t.feedback.rating >= 3, timely: t.feedback.rating >= 4, clear_communication: t.feedback.rating >= 3, comments: t.feedback.rating >= 4 ? 'Clear explanation, thank you.' : t.feedback.rating <= 2 ? 'Took longer than I expected.' : '', created_at: Math.round(t.feedback.at) });
  if (!t.acknowledged_at && NOW > t.ackDue && t.status === 'submitted') insert('sla_events', { ticket_id: t.id, kind: 'escalation', event_key: `ack_breach:hr:${t.ackDue}`, reason: 'acknowledgement overdue', data: '{}', actor_id: null, created_at: t.ackDue + 900_000 });
  // Notifications for the people demo accounts sign in as.
  if (t.emp === asha) {
    for (const h of t.history.slice(1)) notifications.push({ user_id: asha.id, kind: `status_${h.to}`, ticket_id: t.id, title: `${t.code} ${h.to === 'resolution_communicated' ? 'has a resolution ready' : `is now ${h.to.replace(/_/g, ' ')}`}`, link: `/tickets/${t.id}`, at: h.at, read: h.at < NOW - 5 * DAY });
    notifications.push({ user_id: asha.id, kind: 'ticket_submitted', ticket_id: t.id, title: `Ticket ${t.code} registered`, link: `/tickets/${t.id}`, at: t.created, read: t.created < NOW - 5 * DAY });
  }
  if (t.created > NOW - 5 * DAY) {
    notifications.push({ user_id: t.owner.id, kind: 'ticket_new', ticket_id: t.id, title: `New ticket: ${t.code} (${t.priority})`, link: `/desk/tickets/${t.id}`, at: t.created, read: rand() < 0.4 });
  }
}
for (const [key, value] of Object.entries(seq)) {
  const [month, loc] = key.split('|');
  if (value) insert('ticket_sequences', { payroll_month: month, location_code: loc, last_value: value });
}

// ------------------------------------------------------------------ appointment sessions
let sessionId = 0, slotId = 0;
function session(month, locId, mode, dayMs, start, end, minutes, rep, venue = '', link = '') {
  const id = ++sessionId;
  const p = parts(dayMs);
  insert('appointment_sessions', { id, campaign_id: campaigns[month].id, location_id: locId, mode, date: isoDate(dayMs), start_time: start, end_time: end, slot_minutes: minutes, max_appointments: null, hr_rep_id: rep.id, meeting_link: link, venue, status: 'active', created_at: campaigns[month].opens });
  const [sh, sm] = start.split(':').map(Number), [eh, em] = end.split(':').map(Number);
  const slots = [];
  for (let at = istTime(p.y, p.m, p.d, sh, sm); at + minutes * 60_000 <= istTime(p.y, p.m, p.d, eh, em); at += minutes * 60_000) {
    const sid = ++slotId;
    insert('appointment_slots', { id: sid, session_id: id, starts_at: at, ends_at: at + minutes * 60_000, is_blocked: 0 });
    slots.push({ id: sid, at, session: id });
  }
  return slots;
}
const nextWorking = (ms, n) => { let d = ms; let k = 0; while (k < n) { d += DAY; if (working(d)) k++; } return d; };
const upcomingBlr = session(m1, LOC.BLR, 'in_person', nextWorking(NOW, 3), '14:00', '16:00', 15, meera, 'Bengaluru office - Training Room 2');
const upcomingHyd = session(m1, LOC.HYD, 'in_person', nextWorking(NOW, 4), '11:00', '12:30', 15, karthik, 'Hyderabad office - Meeting Room 1');
session(m1, null, 'virtual', nextWorking(NOW, 5), '15:00', '16:00', 20, priya, '', 'https://meet.example.com/payroll-panchayat-demo');
const pastSlots = session(m2, LOC.BLR, 'in_person', nextWorking(campaigns[m2].credit, 4), '14:00', '16:00', 15, meera, 'Bengaluru office - Training Room 2');
let bookingId = 0;
const book = (slot, emp, month, status, ticket = null) => insert('appointment_bookings', { id: ++bookingId, slot_id: slot.id, session_id: slot.session, campaign_id: campaigns[month].id, employee_user_id: emp.id, ticket_id: ticket, status, created_at: Math.min(NOW, slot.at - 2 * DAY), updated_at: Math.min(NOW, slot.at - 2 * DAY) });
const ashaLatest = tickets.find((t) => t.emp === asha && t.month === m1);
book(upcomingBlr[2], asha, m1, 'booked', ashaLatest?.id ?? null);
const blrEmps = employees.filter((e) => e.loc === LOC.BLR), hydEmps = employees.filter((e) => e.loc === LOC.HYD);
book(upcomingBlr[0], blrEmps[0], m1, 'booked');
book(upcomingBlr[5], blrEmps[1], m1, 'booked');
book(upcomingHyd[1], hydEmps[0], m1, 'booked');
pastSlots.slice(0, 6).forEach((sl, i) => book(sl, blrEmps[i + 2] ?? blrEmps[0], m2, i === 4 ? 'no_show' : 'completed'));

// ------------------------------------------------------------------ notifications + audit
for (const n of notifications.filter((x) => x.at <= NOW).sort((a, b) => a.at - b.at).slice(-160)) {
  insert('notifications', { user_id: n.user_id, kind: n.kind, ticket_id: n.ticket_id, title: n.title, link: n.link, read_at: n.read ? n.at + 3_600_000 : null, created_at: Math.round(n.at) });
}
insert('notifications', { user_id: asha.id, kind: 'appointment_booked', ticket_id: null, title: 'Your Payroll Panchayat slot is booked', link: '/appointments', read_at: null, created_at: NOW - 3_600_000 });
for (const t of tickets.slice(-25)) insert('audit_logs', { actor_id: t.emp.id, actor_email: t.emp.email, action: 'ticket.create', entity_type: 'ticket', entity_id: t.id, details: JSON.stringify({ code: t.code, priority: t.priority }), created_at: t.created });
insert('audit_logs', { actor_id: anita.id, actor_email: anita.email, action: 'roster.import', entity_type: 'user', entity_id: null, details: JSON.stringify({ rows: users.length, created: users.length, updated: 0, revoked: 0 }), created_at: created0 });

// ------------------------------------------------------------------ go-live (SYNTHETIC)
// The demo portal is shown as open. These "approvals" are labelled as demo data and
// are not real approvals; a real deployment starts in set-up mode.
const demoApproval = (role) => ({ name: 'Synthetic demo approver', role, date: isoDate(NOW - 7 * DAY), reference: 'DEMO ONLY - not a real approval', recordedBy: anita.email, recordedAt: NOW - 7 * DAY });
const setting = (key, value) => out.push(`INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (${q(key)}, ${q(JSON.stringify(value))}, ${NOW});`);
setting('goLive', { status: 'live', liveSince: NOW - 7 * DAY, changedAt: NOW - 7 * DAY, pausedReason: '', itSecurity: demoApproval('IT security (demo)'), privacy: demoApproval('Privacy (demo)') });
setting('privacyContact', 'People & Culture desk (demo contact)');
for (const k of ['slaReviewed', 'retentionConfirmed', 'kbReviewed']) setting(k, true);

process.stdout.write(out.join('\n') + '\n');
process.stderr.write(`Synthetic demo data: ${users.length} people, ${tickets.length} tickets, ${sessionId} sessions, payroll months ${MONTHS[0]}..${MONTHS[5]}.\n`);
