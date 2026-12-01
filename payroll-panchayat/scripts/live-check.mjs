#!/usr/bin/env node
// Checks a deployed Payroll Panchayat from the outside, the way a browser sees it.
//
//   npm run check:live -- https://payroll-panchayat.<subdomain>.workers.dev
//
// scripts/deploy.mjs runs it after every deploy and puts the result on the
// GitHub run page. It reads only public pages and signed-out responses: it
// never signs in, never reads payroll data and sends no personal data.
import { fileURLToPath } from 'node:url';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (url, init = {}) => fetch(url, { redirect: 'manual', ...init, headers: { 'User-Agent': 'payroll-panchayat-live-check', ...(init.headers ?? {}) } });
const why = (e) => String(e?.cause?.code || e?.message || e);

/**
 * Runs the checks and returns rows of { name, level, detail }, where level is
 * pass, todo (an expected next set-up step), warn (try again later) or fail.
 */
export async function liveCheck(origin, { waitSeconds = 120, expectGoogle = false } = {}) {
  origin = origin.replace(/\/+$/, '');
  const rows = [];
  const add = (name, level, detail) => rows.push({ name, level, detail });

  // A new version, or a new workers.dev address, can take a little while to reach every Cloudflare location.
  let health = null;
  let last = '';
  const until = Date.now() + waitSeconds * 1000;
  while (Date.now() < until) {
    try {
      const r = await get(`${origin}/api/health`);
      if (r.status === 200) { health = await r.json(); break; }
      last = `HTTP ${r.status}`;
    } catch (e) { last = why(e); }
    await sleep(4000);
  }
  if (!health?.ok) {
    add('Site answers', 'warn', `no answer yet (${last || 'timeout'}). New addresses can take a few minutes; open it in a browser shortly, or run this workflow again.`);
    return rows;
  }
  add('Site answers', 'pass', 'the app is running');

  try {
    const r = await get(`${origin}/auth/privacy-info`);
    const j = r.status === 200 ? await r.json() : null;
    const portal = { setup: 'in set-up mode (only People & Culture, Finance and admins can sign in)', live: 'open to employees', paused: 'paused' }[j?.portal] ?? String(j?.portal);
    rows.portal = j?.portal;
    add('Database', j ? 'pass' : 'fail', j ? `connected. The portal is ${portal}` : `HTTP ${r.status}`);
  } catch (e) { add('Database', 'fail', why(e)); }

  try {
    const r = await get(`${origin}/login`);
    const h = (k) => r.headers.get(k) || '';
    add('Sign-in page', r.status === 200 && h('content-type').includes('text/html') ? 'pass' : 'fail', `HTTP ${r.status}`);
    const missing = [];
    if (!h('content-security-policy').includes("frame-ancestors 'none'")) missing.push('Content-Security-Policy');
    if (!h('strict-transport-security')) missing.push('Strict-Transport-Security');
    if (h('x-content-type-options') !== 'nosniff') missing.push('X-Content-Type-Options');
    if (!h('x-frame-options')) missing.push('X-Frame-Options');
    add('Browser security headers', missing.length ? 'fail' : 'pass', missing.length ? `missing: ${missing.join(', ')}` : 'content security policy, HTTPS only, no framing, no sniffing');
  } catch (e) { add('Sign-in page', 'fail', why(e)); }

  try {
    const r = await get(`${origin}/privacy`);
    add('Privacy page', r.status === 200 ? 'pass' : 'fail', `HTTP ${r.status}`);
  } catch (e) { add('Privacy page', 'fail', why(e)); }

  try {
    const r = await get(`${origin}/api/session`);
    const cc = r.headers.get('cache-control') || '';
    add('Signed-out requests refused', r.status === 401 && cc.includes('no-store') ? 'pass' : 'fail', `HTTP ${r.status}, not cached: ${cc.includes('no-store') ? 'yes' : 'no'}`);
  } catch (e) { add('Signed-out requests refused', 'fail', why(e)); }

  try {
    // When the test-only sign-in is on, this lists people (200). Only the status is read.
    const r = await get(`${origin}/auth/dev-users`);
    const off = r.status === 403 || r.status === 404;
    add('Developer sign-in switched off', off ? 'pass' : 'fail', off ? `HTTP ${r.status}` : `HTTP ${r.status}: the test-only sign-in is ON. Set ENVIRONMENT=production and DEV_LOGIN=false`);
    await r.body?.cancel();
  } catch (e) { add('Developer sign-in switched off', 'fail', why(e)); }

  try {
    // A deploy reaches every Cloudflare location within seconds, but not instantly: when
    // this run uploaded the Google settings, give the new version up to a minute.
    let r = await get(`${origin}/auth/login`);
    for (let i = 0; expectGoogle && i < 12 && (r.headers.get('location') || '').includes('sso_not_configured'); i++) {
      await sleep(5000);
      r = await get(`${origin}/auth/login`);
    }
    const loc = r.headers.get('location') || '';
    if (loc.startsWith('https://accounts.google.com/')) {
      const redirect = new URL(loc).searchParams.get('redirect_uri');
      const expected = `${origin}/auth/callback`;
      add('Google sign-in', redirect === expected ? 'pass' : 'fail', redirect === expected ? 'set up: the button sends people to Google' : `Google is told to return to ${redirect}, expected ${expected}`);
    } else if (loc.includes('sso_not_configured')) {
      add('Google sign-in', 'todo', 'not set up yet: add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, then run again');
    } else {
      add('Google sign-in', 'fail', `unexpected answer: HTTP ${r.status}${loc ? ` to ${loc.split('?')[0]}` : ''}`);
    }
  } catch (e) { add('Google sign-in', 'fail', why(e)); }

  return rows;
}

const ICON = { pass: '✅', todo: '⏳', warn: '⚠️', fail: '❌' };
export const rowsToMarkdown = (rows) => ['| Check | Result |', '|---|---|', ...rows.map((r) => `| ${r.name} | ${ICON[r.level]} ${r.detail} |`)].join('\n');
export const rowsToLine = (rows) => rows.map((r) => `${ICON[r.level]} ${r.name}`).join(' · ');

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const origin = process.argv[2] || process.env.APP_ORIGIN;
  if (!origin || !/^https?:\/\/[^/]+\/?$/.test(origin)) {
    process.stderr.write('Usage: npm run check:live -- https://your-portal-address\n');
    process.exit(2);
  }
  const rows = await liveCheck(origin, { waitSeconds: 30 });
  for (const r of rows) process.stdout.write(`${ICON[r.level]} ${r.name}: ${r.detail}\n`);
  process.exitCode = rows.some((r) => r.level === 'fail') ? 1 : 0;
}
