#!/usr/bin/env node
// Puts The Payroll Panchayat online in a Cloudflare account with no file edits.
//
//   CLOUDFLARE_API_TOKEN=... npm run deploy          (or the "Deploy" GitHub Action)
//   npm run deploy:check                              (offline: builds and checks, uploads nothing)
//
// It finds or creates the D1 database, applies the migrations, builds the app
// and deploys the Worker in production mode (developer sign-in off), then prints
// the address and the Google redirect URI to register.
//
// Optional settings (environment variables):
//   CLOUDFLARE_ACCOUNT_ID  needed only when the token can see more than one account
//   APP_ORIGIN             a custom domain, e.g. https://payroll.company.com
//                          (default https://payroll-panchayat.<subdomain>.workers.dev)
//   D1_LOCATION            where the database is created the first time (default apac)
//   WORKERS_SUBDOMAIN      only if the account has no workers.dev address yet: the name to
//                          register (default payroll-desk, with a short suffix if taken)
// Sign-in settings are kept as Worker secrets. They can be added in the Cloudflare
// dashboard (Workers & Pages > payroll-panchayat > Settings > Variables and Secrets)
// or passed here; only the ones present are uploaded, nothing else is changed:
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, BOOTSTRAP_ADMIN_EMAILS, ALLOWED_EMAIL_DOMAINS,
//   GMAIL_SERVICE_ACCOUNT_JSON, SLACK_WEBHOOK_URL
// Values are never printed.

import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { liveCheck, rowsToLine, rowsToMarkdown } from './live-check.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');
const WORKER = 'payroll-panchayat';
const DB_NAME = 'payroll_panchayat';
const SECRET_KEYS = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'BOOTSTRAP_ADMIN_EMAILS', 'ALLOWED_EMAIL_DOMAINS', 'GMAIL_SERVICE_ACCOUNT_JSON', 'SLACK_WEBHOOK_URL'];

const say = (msg) => process.stdout.write(`${msg}\n`);
/** One-line GitHub annotation (shown on the run page and readable through the GitHub API). */
const annotate = (level, title, msg) => { if (process.env.GITHUB_ACTIONS) say(`::${level} title=${title}::${msg.replace(/\r?\n/g, ' ')}`); };
/** On GitHub Actions, also show the outcome at the top of the run's page. */
const summary = (md) => { if (process.env.GITHUB_STEP_SUMMARY) { try { appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`); } catch { /* best effort */ } } };
const fail = (msg) => {
  process.stderr.write(`\nDeploy stopped: ${msg}\n`);
  summary(`### Deploy stopped\n\n${msg}\n\nNothing was changed by this run after that point. Copy this message to whoever maintains the portal.`);
  process.exit(1);
};

/** wrangler.jsonc without comments (string-aware, so "https://" survives). */
export function stripJsonComments(text) {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === '\\') { out += text[++i] ?? ''; continue; }
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; out += ch; continue; }
    if (ch === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i++; out += '\n'; continue; }
    if (ch === '/' && text[i + 1] === '*') { i += 2; while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++; i++; continue; }
    out += ch;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

async function api(path, init = {}) {
  const r = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  let body = null;
  try { body = await r.json(); } catch { /* not JSON */ }
  if (!r.ok || !body?.success) {
    const why = body?.errors?.map((e) => e.message).join('; ') || `HTTP ${r.status}`;
    const err = new Error(why);
    err.status = r.status;
    throw err;
  }
  return body.result;
}

function wrangler(args, extraEnv = {}) {
  execFileSync('npx', ['wrangler', ...args], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: 'true', ...extraEnv } });
}

const NO_SUBDOMAIN_HELP = 'Open Workers & Pages in the Cloudflare dashboard once and choose a name, then run the deploy again.';

/**
 * The account's workers.dev name. A brand-new account has none yet; then one is
 * registered (only when Cloudflare clearly says none exists, so an existing name
 * is never changed).
 */
export async function workersSubdomain(accountId) {
  try {
    const sub = (await api(`/accounts/${accountId}/workers/subdomain`))?.subdomain;
    if (sub) return sub;
  } catch (e) {
    if (e.status === 401 || e.status === 403) throw e;
    if (e.status !== 404 && !/subdomain/i.test(e.message)) fail(`could not read the account's workers.dev address (${e.message}). ${NO_SUBDOMAIN_HELP}`);
  }
  const wanted = (process.env.WORKERS_SUBDOMAIN || '').trim().toLowerCase();
  if (wanted && !/^[a-z0-9](?:[a-z0-9-]{0,40}[a-z0-9])?$/.test(wanted)) fail(`"${wanted}" cannot be used as an address name: use lowercase letters, numbers and dashes.`);
  const base = wanted || 'payroll-desk';
  const suffix = () => Math.random().toString(36).slice(2, 6);
  let last = null;
  for (const name of [base, `${base}-${suffix()}`, `${base}-${suffix()}`, `${base}-${suffix()}`]) {
    try {
      const r = await api(`/accounts/${accountId}/workers/subdomain`, { method: 'PUT', body: JSON.stringify({ subdomain: name }) });
      const sub = r?.subdomain || name;
      say(`Registered this account's web address name: ${sub}.workers.dev`);
      return sub;
    } catch (e) {
      if (e.status === 401 || e.status === 403) throw e;
      last = e;
    }
  }
  fail(`could not register a workers.dev address (${last?.message}). ${NO_SUBDOMAIN_HELP}`);
}

async function main() {
  const base = JSON.parse(stripJsonComments(readFileSync(join(ROOT, 'wrangler.jsonc'), 'utf8')));
  let accountId = process.env.CLOUDFLARE_ACCOUNT_ID || '';
  let origin = (process.env.APP_ORIGIN || '').replace(/\/+$/, '');
  let databaseId = '00000000-0000-0000-0000-000000000000';

  if (CHECK) {
    say('Check mode: nothing is uploaded and no Cloudflare account is used.');
    origin ||= `https://${WORKER}.example.workers.dev`;
  } else {
    if (!process.env.CLOUDFLARE_API_TOKEN) fail('CLOUDFLARE_API_TOKEN is not set. Create an API token in Cloudflare (person icon > Settings > API Tokens) and provide it as described in docs/DEPLOYMENT.md.');
    if (!accountId) {
      const accounts = await api('/accounts?per_page=50');
      if (accounts.length !== 1) fail(`the token can see ${accounts.length} accounts. Set CLOUDFLARE_ACCOUNT_ID to the one to use.`);
      accountId = accounts[0].id;
    }
    say('Cloudflare account found.');
    if (!origin) origin = `https://${WORKER}.${await workersSubdomain(accountId)}.workers.dev`;
    const existing = await api(`/accounts/${accountId}/d1/database?name=${DB_NAME}&per_page=50`);
    const found = (existing ?? []).find((d) => d.name === DB_NAME);
    if (found) {
      databaseId = found.uuid;
      say(`Database ${DB_NAME} found.`);
    } else {
      const created = await api(`/accounts/${accountId}/d1/database`, { method: 'POST', body: JSON.stringify({ name: DB_NAME, primary_location_hint: process.env.D1_LOCATION || 'apac' }) });
      databaseId = created.uuid;
      say(`Database ${DB_NAME} created (location hint ${process.env.D1_LOCATION || 'apac'}).`);
    }
  }
  if (!/^https:\/\/[^/]+$/.test(origin) && !CHECK) fail(`APP_ORIGIN must look like https://host (got "${origin}").`);

  // The deploy configuration is generated, never committed: production mode, developer
  // sign-in off, the real database id. Sign-in settings stay as Worker secrets.
  const config = {
    ...base,
    keep_vars: true,
    d1_databases: base.d1_databases.map((d) => (d.binding === 'DB' ? { ...d, database_id: databaseId } : d)),
    vars: { ...base.vars, ENVIRONMENT: 'production', APP_ORIGIN: origin, DEV_LOGIN: 'false' },
  };
  const configPath = join(ROOT, 'wrangler.deploy.json');
  writeFileSync(configPath, JSON.stringify(config, null, 2));
  const env = accountId ? { CLOUDFLARE_ACCOUNT_ID: accountId } : {};

  const secrets = Object.fromEntries(SECRET_KEYS.filter((k) => (process.env[k] ?? '').trim()).map((k) => [k, process.env[k].trim()]));
  const tmp = mkdtempSync(join(tmpdir(), 'pp-deploy-'));
  try {
    say('Building the app…');
    execFileSync('npm', ['run', 'build:client'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
    if (CHECK) {
      wrangler(['deploy', '--dry-run', '--outdir', join(tmp, 'out'), '-c', configPath]);
      say('\nCheck passed: the Worker bundles with the production configuration.');
      return;
    }
    say('Applying database migrations…');
    wrangler(['d1', 'migrations', 'apply', DB_NAME, '--remote', '-c', configPath], env);
    const args = ['deploy', '-c', configPath, '--keep-vars'];
    if (Object.keys(secrets).length) {
      const file = join(tmp, 'secrets.json');
      writeFileSync(file, JSON.stringify(secrets), { mode: 0o600 });
      args.push('--secrets-file', file);
      say(`Uploading ${Object.keys(secrets).length} secret(s): ${Object.keys(secrets).join(', ')} (values not shown).`);
    }
    say('Deploying…');
    wrangler(args, env);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  say(`\nThe Payroll Panchayat is deployed at ${origin}`);
  say(`Google sign-in redirect URI to register: ${origin}/auth/callback`);
  say('It starts in set-up mode: only People & Culture, Finance and admins can sign in until the go-live checklist is complete.');
  annotate('notice', 'Address', origin);

  // Check the live site from the outside (public pages and signed-out answers only).
  say('\nChecking the live site…');
  const rows = await liveCheck(origin, { expectGoogle: Boolean(secrets.GOOGLE_CLIENT_ID && secrets.GOOGLE_CLIENT_SECRET) });
  for (const r of rows) say(`  ${r.level.toUpperCase().padEnd(4)} ${r.name}: ${r.detail}`);
  const failed = rows.filter((r) => r.level === 'fail');
  annotate(failed.length ? 'error' : 'notice', 'Live check', rowsToLine(rows));
  for (const r of failed) annotate('error', r.name, r.detail);
  const missing = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'BOOTSTRAP_ADMIN_EMAILS'].filter((k) => !secrets[k]);
  if (missing.length) say(`If not added yet, add these in Cloudflare > Workers & Pages > ${WORKER} > Settings > Variables and Secrets (type Secret): ${missing.join(', ')}.`);
  summary([
    '### The Payroll Panchayat is online',
    '',
    '| | |',
    '|---|---|',
    `| Address | ${origin} |`,
    `| Google redirect URI | ${origin}/auth/callback |`,
    '',
    rows.portal === 'live' ? 'It is **open to employees**.'
      : rows.portal === 'paused' ? 'It is **paused**: employees cannot sign in until an admin reopens it (Admin > Go-live checklist).'
        : 'It is in **set-up mode**: only People & Culture, Finance and admins can sign in until an admin completes the go-live checklist with the IT/security and privacy approvals.',
    missing.length
      ? `\nSign-in settings not provided in this run: ${missing.join(', ')}. Add them as repository secrets (or in Cloudflare) and run this workflow again.`
      : '\nSign-in settings were uploaded with this run.',
    '',
    '#### Live check',
    '',
    rowsToMarkdown(rows),
    failed.length ? '\nA check failed: the portal is online, but something above needs fixing before people use it.' : '',
  ].join('\n'));
  if (failed.length) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => fail(e?.status === 401 || e?.status === 403 ? 'Cloudflare refused the API token. Create it from the "Edit Cloudflare Workers" template and add Account > D1 > Edit.' : String(e?.message || e)));
}
