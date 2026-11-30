# Production readiness

Status legend: **Done** - built and verified in this repository · **Needs action** - a
person must do it · **Needs approval** - a decision by the named owner.

## Must be true before real employee data

The app enforces the items marked **(gate)**: it stays in set-up mode (staff only) and
refuses to open to employees until they are recorded in Admin → Go-live checklist.

| # | Item | Status | Owner |
|---|---|---|---|
| 1 | IT/security review of the code, this checklist and a test deployment ([APPROVAL_PACK.md](APPROVAL_PACK.md)) **(gate)** | Needs approval | IT/security |
| 2 | Privacy review (data collected, purpose, retention, access, notices to employees) **(gate)** | Needs approval | Privacy / legal |
| 3 | Code moved to an Outskill-owned private repository; branch protection on | Needs action | IT |
| 4 | Company-owned Cloudflare account; Free plan; no billing enabled | Needs action | IT |
| 5 | Google OAuth client in the company's Google Cloud project; consent screen *Internal* (or *External* only if former-employee sign-in is approved) | Needs approval | IT/security |
| 6 | Deployed with the one-click workflow or `npm run deploy` (production mode and developer sign-in off are set automatically); `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `BOOTSTRAP_ADMIN_EMAILS` added as Cloudflare secrets | Needs action | IT |
| 7 | Database created and migrated by the deploy; first admin signed in; `BOOTSTRAP_ADMIN_EMAILS` secret deleted afterwards | Needs action | IT + CHRO |
| 8 | Access list filled (roster import or pasted emails); roles assigned (HR with location scope, Finance, at least two admins) **(gate: HR + admin present)** | Needs action | P&C + CHRO |
| 9 | SLA targets, escalation rules, holidays and retention period agreed and configured **(gate: confirmations)** | Needs approval | P&C (retention: + legal) |
| 10 | Help articles reviewed; only approved ones published **(gate: confirmation)** | Needs approval | P&C |
| 10a | Privacy contact entered (shown on the public `/privacy` page) **(gate)** | Needs action | P&C / privacy |
| 11 | Employees informed (what the portal is for, who can see their queries, what not to share) | Needs action | P&C |
| 12 | Backup routine set up and one restore tested | Needs action | IT |
| 13 | Free-plan limits re-checked on Cloudflare's current pages (checked 30 Nov 2026 through a web search of the docs - see COST_AND_USAGE.md; glance again at launch) | Mostly done | IT |
| 14 | Optional: Gmail domain-wide delegation (`gmail.send` only) | Needs approval | IT/security + Workspace admin |
| 15 | Optional: Slack webhook to a private HR operations channel | Needs approval | IT/security |
| 16 | Manual accessibility check with a screen reader and keyboard on the main journeys | Needs action | P&C / QA |
| 17 | A short pilot with one location before company-wide launch | Recommended | P&C |

## Built and verified

| Area | Status | Evidence |
|---|---|---|
| Google OIDC sign-in, roster check, domain check from config | Done (code); **not yet exercised against real Google** | Code review; needs a real OAuth client to test end to end |
| Sessions, CSRF, Origin checks, cookie flags | Done | Integration tests |
| Record-level isolation (employee, HR location, Finance, own-ticket exclusion, former employees) | Done | Integration tests |
| Internal notes and internal fields never reach employees, notifications or exports | Done | Integration tests |
| Atomic, unique, gap-free ticket IDs; idempotent submission | Done | Concurrency tests (30 parallel, 5 identical) |
| 14-status lifecycle, transition rules, optimistic locking, resolution note, correction blocking | Done | Integration tests |
| Business-hours SLAs, pauses, priority suggestion, escalations once per due time, auto-close | Done | Unit + integration tests; scheduled job run locally |
| Campaigns, sessions, slots; no double booking (database constraints) | Done | Concurrency test |
| CSV export with formula neutralising and role-based amounts | Done | Integration tests |
| Roster import with dry run and validation; any file size (parts of 500 rows, cross-file duplicate checks); revoke-missing preview | Done | Integration + unit tests |
| Go-live gate: set-up / open / paused, approvals recorded, checklist enforced by the server, pause ends employee sessions | Done | Integration tests; browser test pauses and reopens (employee sign-in 403 while paused, 200 after) |
| Access list: paste emails to add, remove/restore access | Done | Integration + unit tests; browser test |
| Records: case record, ticket register, message log (no internal notes, audited, paged) | Done | Integration tests; browser test downloads the register (135 of 135 rows) |
| Public privacy page; employee "not open / paused" screens | Done | Browser test |
| Email/Slack "send test" buttons | Done | Integration test (reports the missing setting); live sending not tested |
| Analytics with definitions; headcount-based rates only when available | Done | Integration test; browser check |
| Employee, desk, insights, admin UIs; light/dark; phone layout | Done | Browser smoke test (32 pages, no console errors, no horizontal scroll at 390 px on the six pages checked) |
| Automated accessibility scan (axe-core, WCAG 2.0/2.1 A and AA rules) | Done | 0 violations on 32 pages |
| Security headers (CSP, HSTS, frame denial, no-store on API) | Done | Checked on the local server |
| Free-tier efficiency (indexed frequent queries) | Done | Query plans on a 5,243-ticket database |
| Email (Gmail API) and Slack | Built, off by default; **not tested against live services** | Needs credentials and approval |
| Attachments | Deliberately disabled | Server refuses to enable |

## Go-live day

1. Deploy (DEPLOYMENT.md), run the checks in step 7. The portal is in set-up mode.
2. Staff rehearse in set-up mode with clearly marked test content; cancel test tickets afterwards.
3. Record the approvals and open the portal (Admin → Go-live checklist). Pilot employees sign in and raise one real query each.
4. Create the month's campaign and sessions; send the announcement with the link.
5. Watch Cloudflare metrics and the desk dashboard during the first week. If anything looks wrong, pause the portal.
