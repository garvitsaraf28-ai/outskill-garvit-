# Deployment guide

Everything here uses free plans. Nothing in this guide enables usage-based billing, and
nobody needs to edit code or configuration files. Steps marked **Approval** need a
decision from Outskill IT/security, privacy or People & Culture before you do them.

The portal deploys in **set-up mode**: only People & Culture, Finance and admins can sign
in, and employees cannot submit anything until an admin records the IT/security and
privacy approvals in the app (step 8). Before the privacy approval, add only the staff
who set the portal up; import the full employee list after it.

## 0. Before you start

- A **company-owned** Cloudflare account on the Free plan - ideally registered to a shared People & Culture or IT mailbox, so the account does not depend on one person.
- Someone who may create Google OAuth clients in the company's Google Workspace (often IT).
- This code in an Outskill-owned **private** GitHub repository.

> Hosting note: this app runs on Cloudflare Workers, not Vercel. Before launch, confirm
> that the current Cloudflare terms of service allow your organisation's use of the Free
> plan (Vercel's Hobby plan, by contrast, excludes commercial use).

## 1. Cloudflare account and address (10 minutes)

1. Sign up at `dash.cloudflare.com` with the company mailbox and verify the email. Choose the **Free** plan; no card is needed.
2. *(Optional)* The portal's address is `https://payroll-panchayat.<name>.workers.dev`. The first deploy registers `<name>` automatically: the name typed in the *Run workflow* box (for example the company name plus `-hr`), or `payroll-desk` (with a short suffix if taken). To choose it in Cloudflare instead, open **Workers & Pages** once before the first deploy. An existing name is never changed.
3. **Person icon (top right) → Settings → API Tokens → Create Token → "Edit Cloudflare Workers" template → Use template.** (Older screens: My Profile → API Tokens.) Add one more permission: **Account · D1 · Edit**. Under *Account Resources* choose only the company account. Optionally set an expiry. **Continue → Create Token**, and copy the token (it is shown once). Treat it like a password.

## 2. Put it online (one click)

In the company GitHub repository: **Settings → Secrets and variables → Actions → New repository secret**, name `CLOUDFLARE_API_TOKEN`, paste the token. Then **Actions → "Deploy The Payroll Panchayat" → Run workflow**.

The workflow runs every automated test, then `scripts/deploy.mjs`:

- finds or creates the `payroll_panchayat` database (created in Asia-Pacific unless `D1_LOCATION` says otherwise - **Approval: IT/privacy** if Outskill has a data-location requirement);
- applies the database migrations;
- builds the app and deploys it in production mode, with developer sign-in off;
- checks the live site from the outside: the site and database answer, the security headers are present, signed-out requests are refused and not cached, the test-only sign-in is off, and whether Google sign-in is set up. It reads only public pages and never signs in.

The top of the run page shows the address, the **Google redirect URI** and the live check (also in the last lines of the log). If a check fails, the run is marked failed even though the portal is online; fix the item it names before anyone uses the portal. Run the same workflow again for every later update.

To repeat the live check at any time: `npm run check:live -- https://<the portal's address>`.

*Without GitHub Actions:* on any computer with Node.js 22.12 or newer, run
`cd payroll-panchayat && npm ci && CLOUDFLARE_API_TOKEN=<token> npm run deploy`. It does
exactly the same, and `npm run deploy:check` does a full offline check that uploads
nothing.

## 3. Google sign-in (15 minutes) — **Approval: IT/security**

In Google Cloud Console (`console.cloud.google.com`), signed in with a company account:

1. Create a project named "The Payroll Panchayat" inside the company organisation.
2. Open the **OAuth consent screen** (called **Google Auth Platform** in newer consoles). Set the app name "The Payroll Panchayat" and a People & Culture support email. Choose audience / user type **Internal**, so only company accounts can sign in. Request only the `openid`, `email` and `profile` scopes.
   - *Former employees:* signing in with a personal Google account needs **External** instead. The app still limits them to exact-email Full & Final grants with an expiry. Choose External only if IT/security approves; otherwise keep Internal and let HR handle Full & Final queries for the person.
3. **Clients** (or **Credentials → Create credentials → OAuth client ID**) → **Web application**.
   - Authorized JavaScript origin: the portal's address, for example `https://payroll-panchayat.<name>.workers.dev`.
   - Authorized redirect URI: the redirect URI printed in step 2, i.e. the address followed by `/auth/callback`.
4. Copy the **Client ID** and the **Client secret**.

## 4. Sign-in settings (5 minutes)

In Cloudflare: **Workers & Pages → payroll-panchayat → Settings → Variables and Secrets → Add**.
Choose the type **Secret** for each, then **Deploy**:

| Name | Value |
|---|---|
| `GOOGLE_CLIENT_ID` | the Client ID from step 3 |
| `GOOGLE_CLIENT_SECRET` | the Client secret from step 3 |
| `BOOTSTRAP_ADMIN_EMAILS` | the work email of the first admin (normally the CHRO). Delete it after setup (step 8) |
| `ALLOWED_EMAIL_DOMAINS` | optional: the company email domain. It can also be set in the app (Admin → Settings) after the first sign-in. Nothing is hard-coded |

Secrets are never shown again, never stored in the code and survive later deploys. They
can instead be added as GitHub repository secrets with the same names; the deploy workflow
then uploads them.

## 5. Check it

- Open the address: the sign-in page shows **Continue with Google** and no "Development sign-in" panel.
- `<address>/api/health` returns `{"ok":true}`; `<address>/auth/dev-users` returns 403.
- Sign in as the first admin. A Google account outside the company domain must be refused, and a company account that is not on the access list must be refused.
- Cloudflare → the Worker → Settings → Triggers shows the `*/15 * * * *` schedule; its runs appear under Logs.

## 6. Custom domain (optional)

Cloudflare dashboard → Workers & Pages → `payroll-panchayat` → Settings → Domains &
Routes → Add → Custom domain (the domain's DNS must be on Cloudflare). Then add the
repository secret `APP_ORIGIN` with that address (for example `https://payroll.<company-domain>`),
add the matching origin and redirect URI to the Google client, and run the deploy again.

## 7. Security headers

`curl -I <address>/` shows `content-security-policy`, `x-frame-options: DENY` and
`strict-transport-security`.

## 8. First-time setup in the app

A new installation is in **set-up mode**: only people with the HR, Finance or admin role
can sign in, and employees are told the portal is not open yet. Use test content only
until the portal is opened.

Signed in as the first admin:

1. **Admin → Settings:** set the company email domain if it was not added as a secret; confirm brand colour and logo, business hours, payroll cycle days, reopen window and the retention period (**Approval: P&C and legal** for the retention period).
2. **Admin → Access list & roles:** add a second admin and the People & Culture and Finance staff (*Add people by email* takes a pasted list). Give HR people the HR role with their location scope, Finance people the Finance role.
3. Delete the `BOOTSTRAP_ADMIN_EMAILS` secret in Cloudflare (Settings → Variables and Secrets).
4. **Admin → SLAs, holidays & routing:** set the service levels, escalation rules and the approved holiday list; optionally route categories or locations to named owners.
5. **Admin → Categories:** adjust categories and subcategories if needed.
6. **Admin → Knowledge base:** People & Culture reviews each draft; an admin publishes only approved articles.
7. **Admin → Payroll cycles:** enter employees processed per payroll so per-employee rates can be shown.
8. **Admin → Go-live checklist** (**Approval: IT/security and privacy**): tick the People & Culture confirmations, add the privacy contact, and record the IT/security and privacy approvals (name, role, date, reference to the written approval).
9. **Admin → Roster import** (after the privacy approval): add everyone who should have access. Download the template, fill `email, name, employee_id, location, department, designation, employment_status, exit_date` from the HR system, run the **dry run**, fix errors, then import. Files of any size are checked and sent in parts of 500 rows; the file itself is not stored.
10. **Admin → Go-live checklist → Open to employees** (type `OPEN`). The server checks the checklist again and refuses to open if anything required is missing. **Pause the portal** on the same page signs all employees out at once if you ever need to stop.

## 9. Each month

When salaries are credited: **Service desk → Campaigns → New campaign** (`PPC-YYYYMM`),
set the window and announcement, open it, add sessions per office or a virtual session.
See [ADMIN_GUIDE.md](ADMIN_GUIDE.md).

## 10. Optional email notifications — **Approval: IT/security (domain-wide delegation)**

1. In the Google Cloud project, enable the **Gmail API** and create a **service account**; create a JSON key.
2. In Google Workspace Admin → Security → API controls → **Domain-wide delegation**, add the service account's client ID with only the scope `https://www.googleapis.com/auth/gmail.send`.
3. Choose a sender mailbox (for example a P&C desk mailbox). In Cloudflare (Settings → Variables and Secrets) add `EMAIL_PROVIDER` = `gmail`, `GMAIL_SENDER` = that mailbox, and the secret `GMAIL_SERVICE_ACCOUNT_JSON` = the key JSON, then **Deploy**.
4. In Admin → Settings choose **Send me a test email**. It reports success or the exact missing piece. Only when it works, switch on **Email notifications**.

Emails contain the ticket ID, a status phrase and a sign-in link - never amounts or descriptions.

## 11. Optional Slack alerts

Create an incoming webhook for the private HR operations channel and add it in Cloudflare
as the secret `SLACK_WEBHOOK_URL`. Use **Send a test Slack message** in Admin → Settings,
and switch on **Slack alerts** once the test message arrives. Only P1 tickets and SLA
escalations are posted, with ticket IDs and no personal details.

## Updating

Run **Actions → "Deploy The Payroll Panchayat" → Run workflow** again (or `npm run deploy`).
It runs every test first and stops if one fails. New migrations in `migrations/` are
applied automatically. Take a backup first ([BACKUP_RECOVERY.md](BACKUP_RECOVERY.md)).
Settings and secrets added in Cloudflare are kept across deploys.

## Rolling back

- Code: Cloudflare dashboard → the Worker → Deployments → roll back to a previous version (or `npx wrangler rollback`).
- Data: D1 Time Travel or a SQL export - see [BACKUP_RECOVERY.md](BACKUP_RECOVERY.md).

## Automatic deployment (deliberately off)

The workflow deploys only when someone presses **Run workflow**; it never deploys on a
push. Keep it that way unless IT adds branch protection and reviews.
