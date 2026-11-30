# Deployment guide

Everything here uses free plans. Nothing in this guide enables usage-based billing.
Steps marked **Approval** need a decision from Outskill IT/security, privacy or People &
Culture before you do them. Do not load real employee data until the go-live approvals
in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) are recorded.

## 0. Before you start

- A **company-owned** Cloudflare account (not a personal one), on the Free plan.
- A Google Cloud project owned by the company's Google Workspace organisation, and someone with permission to create OAuth clients.
- Node.js 20+ on the machine you deploy from.
- This code in an Outskill-owned **private** Git repository.
- Decide the address. Either a Workers subdomain (`https://payroll-panchayat.<your-subdomain>.workers.dev`) or a custom domain such as `https://payroll.<company-domain>` (the domain's DNS must be on Cloudflare). This value is `APP_ORIGIN` below.

> Hosting note: this app runs on Cloudflare Workers, not Vercel. Before launch, confirm
> that the current Cloudflare terms of service allow your organisation's use of the Free
> plan (Vercel's Hobby plan, by contrast, excludes commercial use).

## 1. Install and sign in to Cloudflare

```bash
cd payroll-panchayat
npm ci
npx wrangler login           # opens a browser to authorise Wrangler for the company account
```

## 2. Create the database

```bash
npx wrangler d1 create payroll_panchayat
```

Copy the printed `database_id` into `wrangler.jsonc` (replace the zeros).

## 3. Google sign-in (OAuth client)  — **Approval: IT/security**

In Google Cloud Console, in the company project:

1. **APIs & Services → OAuth consent screen.** User type **Internal** (only accounts in your Workspace can sign in). App name "The Payroll Panchayat"; support email: a P&C mailbox. Scopes: `openid`, `email`, `profile` only.
   - *Former employees:* signing in with a personal Google account needs User type **External** (published, non-sensitive scopes). The app still enforces exact-email grants with expiry. Choose External only if IT/security approves; otherwise keep Internal and let HR handle Full & Final queries on the person's behalf.
2. **Credentials → Create credentials → OAuth client ID → Web application.**
   - Authorized JavaScript origin: `APP_ORIGIN`
   - Authorized redirect URI: `APP_ORIGIN/auth/callback`
3. Copy the client ID and secret.

## 4. Configure

Edit the `vars` in `wrangler.jsonc`:

| Variable | Value |
|---|---|
| `ENVIRONMENT` | `production` |
| `APP_ORIGIN` | your address, e.g. `https://payroll.<company-domain>` (no trailing slash) |
| `ALLOWED_EMAIL_DOMAINS` | your Workspace domain(s), comma-separated. Nothing is hard-coded - sign-in is refused until this or Admin → Settings lists a domain |
| `GOOGLE_CLIENT_ID` | the OAuth client ID |
| `BOOTSTRAP_ADMIN_EMAILS` | the work email of the first admin (CHRO). Clear it after setup (step 8) |
| `DEV_LOGIN` | `false` (the code also refuses dev sign-in when `ENVIRONMENT=production`) |
| `EMAIL_PROVIDER` | `none` (see step 10) |

Set the secret (never put secrets in files):

```bash
npx wrangler secret put GOOGLE_CLIENT_SECRET
```

## 5. Create the tables and deploy

```bash
npm test                     # 85 tests should pass
npm run deploy               # typecheck, build, apply D1 migrations remotely, deploy the Worker
```

`npm run deploy` runs `wrangler d1 migrations apply payroll_panchayat --remote` (schema,
reference data with draft help articles, indexes) and `wrangler deploy`.

## 6. Custom domain (optional)

Cloudflare dashboard → Workers & Pages → `payroll-panchayat` → Settings → Domains &
Routes → Add → Custom domain. Then make sure `APP_ORIGIN` and the Google redirect URI use
the same address, and redeploy.

## 7. Check the deployment

- `APP_ORIGIN/api/health` returns `{"ok":true}`.
- `curl -I APP_ORIGIN/` shows `content-security-policy`, `x-frame-options: DENY` and `strict-transport-security`.
- `APP_ORIGIN/auth/dev-users` returns 403 (dev sign-in is off).
- Sign in as the bootstrap admin. A Google account outside the allowed domain must be refused, and an allowed-domain account that is not on the roster must be refused.
- Cloudflare dashboard → the Worker → Settings → Triggers shows the `*/15 * * * *` cron; its runs appear under Logs.

## 8. First-time setup in the app

A new installation is in **set-up mode**: only people with the HR, Finance or admin role
can sign in, and employees are told the portal is not open yet. Every step below is
safe to do in set-up mode. Use test content only until step 9.

Signed in as the admin:

1. **Admin → Settings:** confirm allowed domains, brand colour and logo, business hours, payroll cycle days, reopen window, retention period (**Approval: P&C and legal** for the retention period).
2. **Admin → Access list & roles:** add a second admin and the People & Culture and Finance staff (*Add people by email* takes a pasted list). Give HR people the HR role with their location scope, Finance people the Finance role.
3. **Admin → Roster import** (or *Add people by email*): add everyone who should have access. Download the template, fill `email, name, employee_id, location, department, designation, employment_status, exit_date` from the HR system, run the **dry run**, fix errors, then import. Files of any size are checked and sent in parts of 500 rows; the file itself is not stored.
4. Clear `BOOTSTRAP_ADMIN_EMAILS` in `wrangler.jsonc` and redeploy.
5. **Admin → SLAs, holidays & routing:** set the service levels, escalation rules and the approved holiday list; optionally route categories or locations to named owners.
6. **Admin → Categories:** adjust categories and subcategories if needed.
7. **Admin → Knowledge base:** People & Culture reviews each draft; an admin publishes only approved articles.
8. **Admin → Payroll cycles:** enter employees processed per payroll so per-employee rates can be shown.
9. **Admin → Go-live checklist** (**Approval: IT/security and privacy**): tick the People & Culture confirmations, add the privacy contact, record the IT/security and privacy approvals (name, role, date, reference to the written approval), then **Open to employees** (type `OPEN`). The server checks the checklist again and refuses to open if anything required is missing. **Pause the portal** on the same page signs all employees out at once if you ever need to stop.

## 9. Each month

When salaries are credited: **Service desk → Campaigns → New campaign** (`PPC-YYYYMM`),
set the window and announcement, open it, add sessions per office or a virtual session.
See [ADMIN_GUIDE.md](ADMIN_GUIDE.md).

## 10. Optional email notifications — **Approval: IT/security (domain-wide delegation)**

1. In the Google Cloud project, enable the **Gmail API** and create a **service account**; create a JSON key.
2. In Google Workspace Admin → Security → API controls → **Domain-wide delegation**, add the service account's client ID with only the scope `https://www.googleapis.com/auth/gmail.send`.
3. Choose a sender mailbox (for example a P&C desk mailbox) and set `GMAIL_SENDER` and `EMAIL_PROVIDER=gmail` in `wrangler.jsonc`.
4. `npx wrangler secret put GMAIL_SERVICE_ACCOUNT_JSON` (paste the key JSON) and deploy.
5. In Admin → Settings choose **Send me a test email**. It reports success or the exact missing piece. Only when it works, switch on **Email notifications**.

Emails contain the ticket ID, a status phrase and a sign-in link - never amounts or descriptions.

## 11. Optional Slack alerts

Create an incoming webhook for the private HR operations channel, run
`npx wrangler secret put SLACK_WEBHOOK_URL`, use **Send a test Slack message** in Admin →
Settings, and switch on **Slack alerts** once the test message arrives.
Only P1 tickets and SLA escalations are posted, with ticket IDs and no personal details.

## Updating

```bash
git pull && npm ci && npm test && npm run deploy
```

New migrations in `migrations/` are applied by `npm run deploy`. Take a backup first
([BACKUP_RECOVERY.md](BACKUP_RECOVERY.md)).

## Rolling back

- Code: Cloudflare dashboard → the Worker → Deployments → roll back to a previous version (or `npx wrangler rollback`).
- Data: D1 Time Travel or a SQL export - see [BACKUP_RECOVERY.md](BACKUP_RECOVERY.md).

## Continuous deployment (not configured)

A GitHub Actions workflow could run `npm test` and `npm run deploy` with a Cloudflare API
token stored as a repository secret. It is intentionally not included: it needs a token
scoped by IT and a protected branch policy.
