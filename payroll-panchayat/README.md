# The Payroll Panchayat

> **This folder is a copy.** The app now lives in its own private repository,
> `garvitsaraf28-ai/payroll-panchayat`, which is where it is deployed from and where
> changes should be made.

**Money matters. Clarity matters more.** — Your monthly payroll help desk.

An internal web app for Outskill's People & Culture team. Employees raise payroll
questions as tickets, follow them to a written resolution and book a slot at the
monthly *Payroll Panchayat*. HR and Finance work the tickets on a service desk with
SLAs, internal notes, financial corrections and root-cause records. The CHRO gets
analytics and a printable monthly report.

> **Status:** built and tested locally with synthetic data. **Not deployed.** Real
> employee payroll submissions must wait for Outskill IT/security and privacy
> approval, and the app enforces this: a new installation starts in **set-up mode**
> (staff only) and opens to employees only after an admin records both approvals and
> completes the go-live checklist. See [BUILD_STATUS.md](BUILD_STATUS.md) and
> [docs/PRODUCTION_READINESS.md](docs/PRODUCTION_READINESS.md).
>
> **Handing over?** Start with [docs/HR_HANDOVER.md](docs/HR_HANDOVER.md) (People & Culture) and
> [docs/APPROVAL_PACK.md](docs/APPROVAL_PACK.md) (IT/security and privacy).

![Employee home](docs/screenshots/02-employee-home.jpg)

## What it does

| Who | What they get |
|---|---|
| **Employees** (350-2,000) | Google sign-in with the company account · five-step ticket form (no Aadhaar, PAN, bank details or passwords asked) · ticket ID `PP-YYYYMM-LOC-NNNN` · progress tracker and conversation · accept / dispute / reopen / cancel · feedback · appointment booking · help articles · in-app notifications |
| **People & Culture (HR)** | Desk dashboard · queue with filters, saved views, table and board views, bulk actions, CSV export · ticket workspace with internal notes, status workflow (14 statuses), ownership, priority, SLA pause/resume, validation fields, correction and root cause · campaigns `PPC-YYYYMM` with sessions and slots · day view of appointments |
| **Finance** | Tickets that involve Finance · finance validation · correction amounts, dates and payment status |
| **CHRO / admin** | Go-live checklist with recorded IT/security and privacy approvals, and a pause switch · access list (only listed emails can sign in; paste emails to add, remove access instantly) · roster CSV import of any size · records & data (where everything is saved, printable case records, ticket register and message log downloads) · analytics with written metric definitions · executive monthly report (print to PDF) · categories, SLAs, escalations, holidays, routing, settings, branding, email/Slack test · help-article approval · former-employee Full & Final access · headcount per payroll · audit log · data retention |

Locations: Bengaluru (BLR), Hyderabad (HYD), Bhubaneswar (BBSR), Remote / Others (OTH).
Payroll cycle: 27th of the previous month to the 26th; salary on the last working day.
Money is stored in integer paise and shown as INR with Indian grouping; times are IST;
dates are DD MMM YYYY.

## Stack (no paid services, no AI APIs)

- **Cloudflare Workers** (one Worker: API + static React app) with **Workers Static Assets**
- **Cloudflare D1** (SQLite) - normalised schema, migrations in `migrations/`
- **Google Workspace sign-in** (OpenID Connect, authorization code + PKCE)
- **React 19 + TypeScript + Tailwind CSS 4**, Radix UI primitives (shadcn-style components), TanStack Query, Recharts
- **Hono** router, **Zod** validation shared by browser and server
- **Vitest** (unit + Workers runtime integration tests), Playwright + axe-core smoke test
- Cron Trigger every 15 minutes for SLA escalations and housekeeping

## Run it locally (synthetic data)

Requires Node.js 22.12 or newer (the Cloudflare deploy tool needs it).

```bash
cd payroll-panchayat
npm install
cp .dev.vars.example .dev.vars        # development settings, DEV_LOGIN=true, example.com
npm run db:migrate:local               # create the local D1 schema
npm run db:seed:local                  # load SYNTHETIC demo data (wipes local users/tickets)
npm run dev                            # builds the app and starts http://localhost:8787
```

Open <http://localhost:8787/login>. Because `DEV_LOGIN=true` outside production, the
sign-in page lists demo people. All of them are invented (`@example.com`):

| Person | Role |
|---|---|
| Asha Rao | Employee (Bengaluru) |
| Meera Iyer | HR, Bengaluru |
| Karthik Reddy | HR, Hyderabad |
| Sasmita Das | HR, Bhubaneswar |
| Priya Nair | HR lead, all locations |
| Rahul Mehta | Finance / payroll administrator |
| Anita Sharma | CHRO / admin |

Trigger the scheduled job locally: `curl http://localhost:8787/cdn-cgi/local/scheduled`.

## Put it online (no terminal needed)

Create a free company Cloudflare account and an access key, add the key to the GitHub
repository as the secret `CLOUDFLARE_API_TOKEN`, then press **Actions → "Deploy The Payroll
Panchayat" → Run workflow**. The workflow runs every test, creates the database, applies
the migrations and deploys in production mode; Google sign-in settings are added as
secrets in the Cloudflare dashboard. Step by step: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
From a terminal the same is `CLOUDFLARE_API_TOKEN=<token> npm run deploy`, and
`npm run deploy:check` runs a complete offline check that uploads nothing.

## Tests

```bash
npm test             # 29 unit + 56 Worker integration tests (runs inside the Workers runtime with a local D1)
npm run typecheck    # both TypeScript projects
npm run e2e          # browser smoke + accessibility scan (needs `npm run dev` running and Playwright)
```

What the integration tests cover: no access without a session; CSRF and Origin checks;
an employee can never read or act on another employee's ticket by UUID, ticket code or
any API; HR location scope; Finance scope; staff never see their own ticket on the desk;
former-employee sessions limited to Full & Final; internal notes never reach the
employee view, notifications or exports; CSV formula neutralising; amounts in exports
only for Finance/admin; 30 simultaneous submissions get unique, gap-free IDs; five
identical submissions create one ticket; lifecycle rules (valid transitions, optimistic
locking, resolution note, open correction blocks resolve); SLA pause/resume; duplicate
linking; bulk actions; escalations fire once; auto-close; one booking per slot even
under simultaneous clicks; one booking per employee per campaign; session maximum;
roster import with dry run; attachments stay off; at least one admin remains; only
admins publish help articles; headcount-based rates only when headcount exists; the
go-live gate (employees refused in set-up and paused modes, existing sessions blocked,
opening refused until approvals and checklist are complete, pausing ends employee
sessions, admin-only); access list (company domain only, safe to repeat, revoke and
re-add); a complete roster removes access only for the missing person and leaves
everyone else unchanged; register, message log and case records never contain internal
notes and are audited; paged exports without repeated headers or rows.

## Project layout

```
payroll-panchayat/
├─ src/shared/        domain logic used by server and browser (dates, SLA, IDs, money, CSV, schemas, metrics)
├─ src/worker/        Cloudflare Worker: auth, tickets, routes (me, desk, admin, insights), cron
├─ src/app/           React app (employee, desk, insights, admin)
├─ migrations/        D1 schema, reference data, indexes
├─ scripts/           synthetic demo seed, browser smoke test
├─ test/              unit and Worker integration tests
├─ public/            favicon, _headers (CSP and security headers for static files)
└─ docs/              architecture, deployment, guides, security, costs, metrics, readiness
```

## Documentation

- **[Handover to People & Culture](docs/HR_HANDOVER.md)** - start here
- **[Approval pack for IT/security and privacy](docs/APPROVAL_PACK.md)**
- [Data and records](docs/DATA_AND_RECORDS.md) - where everything is saved; case records, register, audit
- [Architecture](docs/ARCHITECTURE.md)
- [Deployment guide](docs/DEPLOYMENT.md) - accounts, Google OAuth, D1, secrets, domain, first admin, roster
- [Admin & People & Culture guide](docs/ADMIN_GUIDE.md)
- [Employee guide](docs/EMPLOYEE_GUIDE.md)
- [Security](docs/SECURITY.md)
- [Backup and recovery](docs/BACKUP_RECOVERY.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Cost and usage (free tier)](docs/COST_AND_USAGE.md)
- [Metric definitions](docs/METRICS.md)
- [Production readiness](docs/PRODUCTION_READINESS.md)
- [Build status](BUILD_STATUS.md)

## Important boundaries

- Demo data is synthetic. Never load real employee information into development,
  test fixtures, screenshots, this repository or third-party AI tools.
- Help articles ship as **drafts**; they do not state Outskill payroll policies or
  statutory rates. People & Culture must approve before an admin publishes them.
- Technical controls are not a compliance certification. See [docs/SECURITY.md](docs/SECURITY.md).
- This code currently lives in a personal working repository. Move it to an
  Outskill-owned private repository before any production use.
- The small "GARVIT" mark in a corner of the sign-in page, the sidebar and the privacy page is the maker's signature.
