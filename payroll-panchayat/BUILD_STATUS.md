# Build status - The Payroll Panchayat

_Last updated: 30 Nov 2026. Everything below was built and run in a development
environment with synthetic data only._

## Summary

The application is complete for a first release: backend API, database, Google sign-in,
role-based access, the employee portal, the HR/Finance service desk, CHRO analytics and
report, administration, scheduled SLA escalations, tests and documentation.

Added for the handover (30 Nov 2026):

- **Go-live gate.** The portal starts in set-up mode (staff only) and opens to employees only after an admin records IT/security and privacy approval and completes the checklist. A pause switch signs employees out at once.
- **Access list.** Only listed emails can sign in. Admins add people by pasting emails, and remove or restore access in one step.
- **Records & data.** Shows where everything is saved, a printable case record per ticket, and ticket register and message log downloads (admin only, never internal notes, audited). There is also a public privacy page.
- **Limits removed.**
  - Roster files of any size (checked and sent in 500-row parts).
  - Paged queue exports.
  - Email and Slack "send test" buttons.
- **Signature.** A small "GARVIT" mark in a corner, as on the Sales Dangal board.
- **Handover documents.** [docs/HR_HANDOVER.md](docs/HR_HANDOVER.md), [docs/APPROVAL_PACK.md](docs/APPROVAL_PACK.md) and [docs/DATA_AND_RECORDS.md](docs/DATA_AND_RECORDS.md).
- **One-click deployment.** `scripts/deploy.mjs` and the GitHub Action "Deploy The Payroll Panchayat" find or create the database, apply migrations and deploy in production mode, with no file edits. Sign-in settings live as Cloudflare secrets. `npm run deploy:check` (offline) passed; a real deploy has not been run because no company Cloudflare account exists yet.
- **Free-plan limits checked** against Cloudflare's documentation on 30 Nov 2026, through a web search of the pages. Since 1 Sep 2026 the D1 daily limits are enforced, which is now documented with monitoring guidance.

**It is not deployed.** No live URL exists yet. Deployment needs a company Cloudflare
account, a Google OAuth client and the approvals listed in
[docs/PRODUCTION_READINESS.md](docs/PRODUCTION_READINESS.md).

## Phases

| Phase | Scope | Status |
|---|---|---|
| 1. Foundations | Project setup, shared domain logic (dates/IST, payroll cycle, SLA business time, IDs, money, CSV, schemas) | Done |
| 2. Data | Normalised D1 schema, reference data (locations, categories A-I, SLAs, escalations, draft help articles), read-efficiency indexes, synthetic seed | Done |
| 3. Auth and access | Google OIDC (PKCE, nonce, JWKS), roster and domain checks, server-side sessions, CSRF, roles with location scope, former-employee grants | Done (live Google sign-in not yet exercised) |
| 4. Tickets and workflow | Five-step submission, atomic IDs, idempotency, 14 statuses, transitions, internal notes, SLA pause/resume, priority, assignment, corrections, root cause, duplicates, bulk actions, CSV export | Done |
| 5. Campaigns and appointments | `PPC-YYYYMM` campaigns, sessions and slots, booking with database-level double-booking prevention, day view and attendance | Done |
| 6. Desk, analytics, admin UI | Dashboard, queue (table/board, saved views, filters), ticket workspace, analytics with definitions, monthly report, admin pages | Done |
| 7. Notifications and scheduled jobs | In-app notifications; optional Gmail and Slack (off by default); cron for escalations, auto-close, campaign deadlines, housekeeping | Done (email/Slack not tested against live services) |
| 8. Verification and docs | Unit, integration, concurrency and browser tests; accessibility scan; screenshots; documentation | Done |

## Tests actually executed

| Suite | Command | Result |
|---|---|---|
| Unit (domain logic, access-list parsing, roster splitting) | `npm run test:unit` | **29 passed** |
| Worker integration (real Workers runtime + local D1), including the go-live gate, access list, records and paged exports | `npm run test:worker` | **56 passed** |
| Type checks (React app and Worker) | `npm run typecheck` | **Passed** |
| Production build | `npm run build:client` | **Passed** |
| Browser smoke (Playwright, Chromium) against `wrangler dev` | `npm run e2e` | **32 pages, 0 console errors, no horizontal scroll at 390 px (6 pages checked).** Steps verified: a ticket submitted end to end; the queue export downloaded with one header; the ticket register downloaded with 135 of 135 tickets; 2 people added by pasting emails (a Gmail address refused); a case record opened; the portal paused (employee sign-in refused, 403) and reopened (employee sign-in 200) |
| Accessibility (axe-core 4.14, WCAG 2.0/2.1 A + AA rules, light and dark) | part of `npm run e2e` | **0 violations on 32 pages.** Fixed along the way: contrast on the sign-in panel; label/name mismatches on the logo, account menu and notification badge; tab widgets without panels; scrollable tables that could not be reached by keyboard |
| Scheduled job | `curl …/cdn-cgi/local/scheduled` on local data | Ran: escalations raised once each, resolved tickets auto-closed |
| Query plans at scale | `EXPLAIN QUERY PLAN` on 5,243 synthetic tickets | Frequent queries use indexes (docs/COST_AND_USAGE.md) |

| Deployment check (offline) | `npm run deploy:check` | **Passed**: the Worker bundles with the generated production configuration (production mode, developer sign-in off) |

Not executed (needs real services or people): a real deployment to Cloudflare (no company
account yet), Google sign-in end to end, Gmail sending, Slack posting, load testing
against Cloudflare's production limits, manual screen-reader testing, penetration testing.

## Known limitations

- Attachments are intentionally disabled (no approved private file store with scanning).
- Former-employee sign-in with personal Google accounts requires an *External* OAuth consent screen - a security decision; otherwise HR handles Full & Final queries for the person.
- Free-plan limits were checked through a web search of Cloudflare's pages (direct access was blocked here); IT should glance at them again at launch. Since 1 Sep 2026 passing a daily D1 limit stops the database until 05:30 IST, so usage should be watched in the first cycles. Roster imports and downloads are split into 500-row requests to stay small.
- Help articles are drafts and must be approved by People & Culture before publishing.
- Usage figures in docs/COST_AND_USAGE.md are estimates from stated assumptions; measure after the first payroll cycle.
- Retention default (84 months) is a placeholder setting, not a policy.
- The code is in a personal working repository and should move to an Outskill-owned private repository.

## Next steps

1. IT/security and privacy review using docs/APPROVAL_PACK.md; decide the OAuth consent-screen type.
2. Create the company Cloudflare account and Google OAuth client; deploy following docs/DEPLOYMENT.md.
3. Import the roster, assign roles, configure SLAs/holidays, approve help articles.
4. Pilot with one location for one payroll cycle, then roll out.
