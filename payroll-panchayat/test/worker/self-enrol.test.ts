// Self-enrolment: when an admin switches it on, a company-domain account that is
// not on the access list is added as an EMPLOYEE on first sign-in - only when the
// portal is open, and never with a staff role. These tests cover the gate rule,
// the account that gets created, and that such an account stays scoped to itself.

import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { shouldSelfEnrol } from '../../src/worker/portal';
import { enrolEmployee } from '../../src/worker/auth';
import { as, people, raise, seedPeople } from './helpers';

beforeAll(seedPeople);

describe('shouldSelfEnrol (the gate rule)', () => {
  const base = { resolvedUserId: null as string | null, selfEnrollment: true, domainAllowed: true, gate: 'live' as const };
  it('adds an unknown company account only when everything lines up', () => {
    expect(shouldSelfEnrol(base)).toBe(true);
  });
  it('never adds someone who already resolved (existing user or bootstrap admin)', () => {
    expect(shouldSelfEnrol({ ...base, resolvedUserId: 'some-id' })).toBe(false);
  });
  it('is off unless the admin switched it on', () => {
    expect(shouldSelfEnrol({ ...base, selfEnrollment: false })).toBe(false);
  });
  it('never adds an account whose domain is not allowed', () => {
    expect(shouldSelfEnrol({ ...base, domainAllowed: false })).toBe(false);
  });
  it('waits until the portal is open to employees', () => {
    expect(shouldSelfEnrol({ ...base, gate: 'setup' })).toBe(false);
    expect(shouldSelfEnrol({ ...base, gate: 'paused' })).toBe(false);
  });
});

describe('enrolEmployee (the account it creates)', () => {
  it('creates an active employee with a profile, no staff role, and an audit entry', async () => {
    const email = 'self.enrolled@example.com';
    const id = await enrolEmployee(env, email, 'Self Enrolled');

    const u = await env.DB.prepare('SELECT id, email, status FROM users WHERE id = ?').bind(id).first<{ id: string; email: string; status: string }>();
    expect(u).toMatchObject({ email, status: 'active' });

    const profile = await env.DB.prepare('SELECT 1 FROM employee_profiles WHERE user_id = ?').bind(id).first();
    expect(profile).toBeTruthy();

    const roles = await env.DB.prepare('SELECT COUNT(*) AS n FROM user_roles WHERE user_id = ?').bind(id).first<{ n: number }>();
    expect(roles!.n).toBe(0); // employee only - never hr/finance/admin

    const log = await env.DB.prepare("SELECT 1 FROM audit_logs WHERE action = 'auth.self_enroll' AND entity_id = ?").bind(id).first();
    expect(log).toBeTruthy();
  });

  it('is safe if the same first sign-in races itself (returns the same account)', async () => {
    const email = 'race.enrolled@example.com';
    const [a, b] = await Promise.all([enrolEmployee(env, email, 'Race One'), enrolEmployee(env, email, 'Race Two')]);
    expect(a).toBe(b);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE email = ?').bind(email).first<{ n: number }>();
    expect(n!.n).toBe(1);
  });

  it('a self-enrolled account is a plain employee: it works its own ticket but cannot see another employee\'s', async () => {
    const id = await enrolEmployee(env, 'scoped.enrolled@example.com', 'Scoped Enrolled');
    // Give it a code/location so it can raise a ticket, like any employee profile.
    await env.DB.prepare("UPDATE employee_profiles SET employee_code = 'SELF01', location_id = 1, department_id = 1 WHERE user_id = ?").bind(id).run();
    const me = await as({ id, email: 'scoped.enrolled@example.com', name: 'Scoped Enrolled', code: 'SELF01', loc: 1, roles: [] });

    const mine = await raise(me);
    expect((await me.get(`/api/tickets/${mine.id}`)).status).toBe(200);

    const others = await as(people.emp2);
    const theirs = await raise(others);
    expect((await me.get(`/api/tickets/${theirs.id}`)).status).toBe(404); // cannot reach another employee's ticket

    // No staff surface either.
    expect((await me.get('/api/desk/summary')).status).toBe(403);
  });
});
