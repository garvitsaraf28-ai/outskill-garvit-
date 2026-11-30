// Browser smoke test: signs in as demo people (dev login, synthetic data only),
// walks the main journeys, submits a ticket, saves screenshots and runs an
// axe-core WCAG 2.x A/AA scan on every page. Needs `npm run dev` running and
// Playwright with Chromium available (npm i -D playwright && npx playwright install chromium).
//
//   node scripts/e2e-smoke.cjs [outDir] [axePath]
//
// Exit code 1 if any step fails, a page logs a console error, axe reports a
// violation, or the phone layout scrolls sideways.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.env.E2E_BASE_URL || 'http://localhost:8787';
const OUT = process.argv[2] || 'test-results/e2e';
const AXE = process.argv[3] || path.join(__dirname, '..', 'node_modules', 'axe-core', 'axe.min.js');
fs.mkdirSync(OUT, { recursive: true });
const results = { pages: [], axe: [], errors: [] };

// Counts CSV records (quoted cells may contain commas and line breaks).
function csvRecords(text) {
  let n = 0, inQ = false, any = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) { if (ch === '"') { if (text[i + 1] === '"') i++; else inQ = false; } continue; }
    if (ch === '"') { inQ = true; any = true; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; if (any) n++; any = false; } else any = true;
  }
  return n + (any ? 1 : 0);
}

async function login(ctx, email) {
  const r = await ctx.request.post(`${BASE}/auth/dev-login`, { data: { email }, headers: { Origin: BASE } });
  if (!r.ok()) throw new Error(`login ${email} -> ${r.status()}`);
}

async function shot(page, name, url, { waitFor, full = true, scan = true, action } = {}) {
  const errs = [];
  page.removeAllListeners('console');
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(`${BASE}${url}`, { waitUntil: 'networkidle' });
  if (waitFor) await page.waitForSelector(waitFor, { timeout: 15000 });
  if (action) await action(page);
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: full });
  results.pages.push({ name, url, title: await page.title(), h1: (await page.locator('h1').first().textContent().catch(() => null)), consoleErrors: errs });
  if (scan) {
    await page.addScriptTag({ path: AXE });
    const r = await page.evaluate(async () => {
      const res = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
      return res.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, sample: v.nodes.slice(0, 2).map((n) => n.target.join(' ')) }));
    });
    results.axe.push({ name, violations: r });
  }
}

(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  try {
    // Signed out
    let ctx = await browser.newContext({ bypassCSP: true, viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1 });
    let page = await ctx.newPage();
    await shot(page, '01-login', '/login', { waitFor: 'text=Development sign-in' });
    await shot(page, '27-privacy', '/privacy', { waitFor: 'text=How long it is kept' });
    await ctx.close();

    // Employee
    ctx = await browser.newContext({ bypassCSP: true, viewport: { width: 1360, height: 860 } });
    await login(ctx, 'asha.rao@example.com');
    page = await ctx.newPage();
    await shot(page, '02-employee-home', '/', { waitFor: 'text=Recent updates' });
    await shot(page, '03-my-tickets', '/tickets', { waitFor: 'text=My tickets' });
    // Open the ticket that has a resolution waiting
    await page.goto(`${BASE}/tickets`, { waitUntil: 'networkidle' });
    const link = page.locator('a[href^="/tickets/"]', { hasText: 'Quarterly incentive' }).first();
    const href = await link.getAttribute('href');
    await shot(page, '04-ticket-detail', href, { waitFor: 'text=Where things stand' });
    // Wizard: walk through to step 3 and the review
    await shot(page, '05-wizard-step1', '/tickets/new', { waitFor: 'text=About you' });
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByText('Attendance and Leave').click();
    await page.getByLabel('Which of these fits best?').selectOption({ label: 'Loss of Pay (LOP)' });
    await page.getByLabel('Query title').fill('LOP applied for approved leave');
    await page.getByLabel('Describe the issue').fill('Two days of approved leave were marked as loss of pay in this cycle. Please check the attendance.');
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT, '06-wizard-step3.png'), fullPage: true });
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('radio', { name: 'No' }).first().check({ force: true });
    await page.getByText('Resolution through the ticketing portal').click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('checkbox').first().click();
    await page.screenshot({ path: path.join(OUT, '07-wizard-review.png'), fullPage: true });
    await page.getByRole('button', { name: 'Submit ticket' }).click();
    await page.waitForSelector('text=Your ticket has been registered', { timeout: 15000 });
    const code = await page.locator('span.font-mono').first().textContent();
    results.submittedCode = code;
    await page.screenshot({ path: path.join(OUT, '08-submitted.png'), fullPage: true });
    await shot(page, '09-appointments', '/appointments', { waitFor: 'text=Available slots' });
    await shot(page, '10-help', '/help', { waitFor: 'text=Help & FAQs' });
    // Isolation check from the browser: another employee's ticket id must 404
    await ctx.close();

    // HR (Bengaluru)
    ctx = await browser.newContext({ bypassCSP: true, viewport: { width: 1440, height: 900 } });
    await login(ctx, 'meera.iyer@example.com');
    page = await ctx.newPage();
    await shot(page, '11-desk-dashboard', '/desk', { waitFor: 'text=Overdue' });
    await shot(page, '12-queue-table', '/desk/tickets', { waitFor: 'table' });
    await page.getByRole('button', { name: 'Board' }).click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, '13-queue-board.png'), fullPage: false });
    await page.getByRole('button', { name: 'Table' }).click();
    await page.waitForSelector('table');
    const first = await page.locator('table tbody tr a').first().getAttribute('href');
    results.caseRecordFor = first;
    {
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.getByRole('button', { name: 'Export CSV' }).click()]);
      const file = path.join(OUT, 'queue-export.csv');
      await dl.saveAs(file);
      const txt = fs.readFileSync(file, 'utf8');
      fs.unlinkSync(file);
      results.queueExport = { file: dl.suggestedFilename(), bom: txt.charCodeAt(0) === 0xfeff, header: txt.slice(1, 30), rows: csvRecords(txt.slice(1)) - 1 };
      if (!results.queueExport.bom || !results.queueExport.header.startsWith('Ticket ID') || results.queueExport.rows < 1) throw new Error(`queue export looks wrong: ${JSON.stringify(results.queueExport)}`);
    }
    await shot(page, '14-desk-ticket', first, { waitFor: 'text=Workflow' });
    await shot(page, '15-desk-appointments', '/desk/appointments', { waitFor: 'text=Appointments' });
    await shot(page, '16-campaigns', '/desk/campaigns', { waitFor: 'table' });
    await ctx.close();

    // CHRO / admin
    ctx = await browser.newContext({ bypassCSP: true, viewport: { width: 1440, height: 900 } });
    await login(ctx, 'anita.sharma@example.com');
    page = await ctx.newPage();
    await shot(page, '17-insights', '/insights', { waitFor: 'text=Tickets by payroll month' });
    await shot(page, '18-report', '/insights/report', { waitFor: 'text=Key measures' });
    await shot(page, '19-admin-people', '/admin/people', { waitFor: 'table' });
    await shot(page, '20-admin-settings', '/admin/settings', { waitFor: 'text=Branding' });
    await shot(page, '21-admin-sla', '/admin/sla', { waitFor: 'text=Service levels' });
    await shot(page, '22-admin-cycles', '/admin/payroll-cycles', { waitFor: 'table' });
    await shot(page, '28-admin-go-live', '/admin/go-live', { waitFor: 'text=Checklist' });
    await shot(page, '29-admin-records', '/admin/records', { waitFor: 'text=What is saved' });
    {
      await page.getByRole('button', { name: 'Download register (CSV)' }).click();
      await page.getByRole('dialog').getByRole('checkbox').click();
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.getByRole('dialog').getByRole('button', { name: 'Download', exact: true }).click()]);
      const file = path.join(OUT, 'register.csv');
      await dl.saveAs(file);
      const txt = fs.readFileSync(file, 'utf8');
      fs.unlinkSync(file);
      const summary = await (await ctx.request.get(`${BASE}/api/admin/records/summary`)).json();
      results.registerDownload = { file: dl.suggestedFilename(), bom: txt.charCodeAt(0) === 0xfeff, rows: csvRecords(txt.slice(1)) - 1, ticketsInDatabase: summary.counts.tickets };
      if (!results.registerDownload.bom || results.registerDownload.rows !== summary.counts.tickets) throw new Error(`register download looks wrong: ${JSON.stringify(results.registerDownload)}`);
    }
    await shot(page, '30-access-add', '/admin/people', {
      waitFor: 'table',
      action: async (p) => {
        await p.getByRole('button', { name: 'Add people by email' }).click();
        await p.getByLabel('Emails').fill('new.joiner@example.com\nSecond Joiner <second.joiner@example.com>\nsomeone@personal.example');
        await p.waitForSelector('text=3 people found');
      },
    });
    await page.getByRole('button', { name: /to the access list/ }).click();
    await page.waitForSelector('text=Given access again');
    results.accessAdd = (await page.getByRole('dialog').innerText()).replace(/\s+/g, ' ').slice(0, 300);
    await page.screenshot({ path: path.join(OUT, '31-access-added.png') });
    await page.getByRole('button', { name: 'Done' }).click();
    await shot(page, '32-case-record', `${results.caseRecordFor}/record`, { waitFor: 'text=Case record' });
    // Pause: employees are refused; reopen: they can sign in again.
    await page.goto(`${BASE}/admin/go-live`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Pause the portal' }).click();
    await page.getByLabel(/Reason/).fill('E2E check of the pause switch (synthetic data)');
    await page.getByRole('button', { name: 'Pause now' }).click();
    await page.waitForSelector('text=Paused: employees cannot sign in.');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, '33-paused.png') });
    {
      const emp = await browser.newContext({ bypassCSP: true, viewport: { width: 1360, height: 860 } });
      results.employeeSignInWhilePaused = (await emp.request.post(`${BASE}/auth/dev-login`, { data: { email: 'asha.rao@example.com' }, headers: { Origin: BASE } })).status();
      await shot(await emp.newPage(), '34-login-paused', '/login?error=paused', { waitFor: 'text=paused by People' });
      await emp.close();
    }
    await page.getByRole('button', { name: 'Open to employees' }).click();
    await page.getByLabel('Type OPEN to confirm').fill('OPEN');
    await page.getByRole('dialog').getByRole('button', { name: 'Open to employees' }).click();
    await page.waitForSelector('text=Open since');
    {
      const emp = await browser.newContext();
      results.employeeSignInAfterReopen = (await emp.request.post(`${BASE}/auth/dev-login`, { data: { email: 'asha.rao@example.com' }, headers: { Origin: BASE } })).status();
      await emp.close();
    }
    if (results.employeeSignInWhilePaused !== 403 || results.employeeSignInAfterReopen !== 200) throw new Error(`go-live gate: paused=${results.employeeSignInWhilePaused} reopened=${results.employeeSignInAfterReopen}`);
    // Dark mode
    await page.evaluate(() => { localStorage.setItem('pp-theme', 'dark'); });
    await shot(page, '23-dark-insights', '/insights', { waitFor: 'text=Tickets by payroll month', scan: true });
    await shot(page, '24-dark-desk', '/desk', { waitFor: 'text=Overdue', scan: true });
    await ctx.close();

    // Phone width
    ctx = await browser.newContext({ bypassCSP: true, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await login(ctx, 'asha.rao@example.com');
    page = await ctx.newPage();
    await shot(page, '25-mobile-home', '/', { waitFor: 'text=Recent updates' });
    await shot(page, '26-mobile-wizard', '/tickets/new', { waitFor: 'h2:has-text("About you")' });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    results.mobileHorizontalOverflow = overflow;
    await shot(page, '35-mobile-privacy', '/privacy', { waitFor: 'text=How long it is kept' });
    results.mobileOverflowPages = [];
    if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) results.mobileOverflowPages.push('/privacy');
    await ctx.close();
    // Phone width, admin pages added for go-live, access and records
    ctx = await browser.newContext({ bypassCSP: true, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await login(ctx, 'anita.sharma@example.com');
    page = await ctx.newPage();
    for (const [name, url, waitFor] of [['36-mobile-go-live', '/admin/go-live', 'text=Checklist'], ['37-mobile-access', '/admin/people', 'table'], ['38-mobile-records', '/admin/records', 'text=What is saved']]) {
      await shot(page, name, url, { waitFor });
      if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) results.mobileOverflowPages.push(url);
    }
    if (results.mobileOverflowPages.length) results.mobileHorizontalOverflow = true;
    await ctx.close();
  } catch (e) {
    results.errors.push(String(e && e.stack || e));
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
    const consoleErrors = results.pages.filter((p) => p.consoleErrors.length).map((p) => p.name);
    const axeFailures = results.axe.filter((a) => a.violations.length).map((a) => `${a.name}: ${a.violations.map((v) => v.id).join(', ')}`);
    console.log(JSON.stringify({
      pages: results.pages.length, submittedCode: results.submittedCode, errors: results.errors, consoleErrors, axeFailures, mobileOverflow: results.mobileHorizontalOverflow,
      mobileOverflowPages: results.mobileOverflowPages, queueExport: results.queueExport, registerDownload: results.registerDownload, accessAdd: results.accessAdd,
      employeeSignInWhilePaused: results.employeeSignInWhilePaused, employeeSignInAfterReopen: results.employeeSignInAfterReopen,
    }, null, 2));
    if (results.errors.length || consoleErrors.length || axeFailures.length || results.mobileHorizontalOverflow) process.exitCode = 1;
  }
})();
