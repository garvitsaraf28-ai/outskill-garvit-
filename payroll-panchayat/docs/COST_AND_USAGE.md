# Cost and usage (free tier)

**Target: ₹0 recurring.** The app uses Cloudflare Workers (Free), Workers Static Assets,
D1 (Free), Google sign-in (free) and optionally the Gmail API and a Slack incoming
webhook (free). No paid APIs, no AI APIs, no usage-based billing is switched on.

> **Checked on 30 Nov 2026** against Cloudflare's documentation pages
> ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/),
> [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/),
> [D1 limits](https://developers.cloudflare.com/d1/platform/limits/),
> [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/),
> [D1 free-tier enforcement](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/)).
> The build environment could not open those pages directly, so the figures were read
> through a web search of them. Limits change; IT should glance at the pages again at
> launch. Do not enable a paid plan without explicit approval.

## Free-plan limits that matter

| Service | Limit (Free) | What happens at the limit | How this app stays inside it |
|---|---|---|---|
| Workers requests | 100,000 per day, reset 00:00 UTC (05:30 IST) | Requests fail with error 1027 until the reset | Static files (the whole React app) are served without invoking the Worker; only `/api/*` and `/auth/*` run code |
| Workers CPU time | 10 ms per request; time spent waiting on the database or network does not count | That request fails with error 1102 | Set-based SQL, indexed queries, small JSON payloads; imports and downloads split into 500-row requests |
| Workers subrequests | 50 per request | The extra subrequests fail | Google sign-in uses 2; optional email up to 1 + recipients (capped) |
| Cron Triggers | a small number per account (not re-checked) | - | One trigger, every 15 minutes |
| D1 rows read | 5 million per day, reset 00:00 UTC | **Since 1 Sep 2026 queries fail until the reset** - the portal would stop working for the rest of that day | Frequent queries are index-only (verified below); the estimated peak is about 28 % of the limit at 2,000 employees |
| D1 rows written | 100,000 per day, reset 00:00 UTC; each indexed column written also counts a row | **Queries fail until the reset** (as above) | A ticket's whole life is a few dozen rows, plus index entries |
| D1 storage | 500 MB per database, 5 GB per account, 10 databases per account | Writes fail | Text only; no attachments |
| D1 queries per request | 50 | The extra queries fail | Batches, `json_each` for lists, one-statement bulk updates and notifications |
| D1 bound parameters | 100 per query | The query fails | ID lists are sent as one JSON parameter |
| D1 Time Travel | 7 days of point-in-time restore (30 on paid) | Older points cannot be restored | Plus monthly exports, see BACKUP_RECOVERY.md |
| Static assets | free, unlimited requests | - | `public/_headers` sets security headers |

Because the D1 daily limits are now enforced, watch **D1 → payroll_panchayat → Metrics**
during the first two payroll cycles (rows read and written per day). If either passes
about 60 % of its limit on a normal day, plan a fix or ask for approval of a paid plan
before it reaches 100 %.

## Query plans (measured)

A scaled synthetic database (647 people, 5,243 tickets) was loaded into a local D1 and
`EXPLAIN QUERY PLAN` was run for the frequent queries:

| Query | Plan |
|---|---|
| Queue, open tickets (default view) | `SEARCH … USING COVERING INDEX ix_tickets_status` |
| Queue, HR location scope | `MULTI-INDEX OR` on `ix_tickets_owner` and `ix_tickets_location` |
| Desk dashboard KPIs | `SEARCH … ix_tickets_status` (open rows only) |
| Desk on-time stats (30 days) | `SEARCH … ix_tickets_resolution_at`, `ix_feedback_created` |
| Cron candidates / auto-close | `SEARCH … ix_tickets_status` |
| Cron cleanup | `SEARCH … ix_notifications_created` (hourly) |
| Analytics (6 months) | `SEARCH … ix_tickets_month` |
| Employee "my tickets", notification bell | `SEARCH … ix_tickets_employee`, `ix_notifications_user` |
| Queue "All tickets (incl. closed)" | full index scan - deliberately not the default |

D1 bills rows read roughly as the rows a query visits, so these queries read about as
many rows as they return (open tickets, the last month's resolutions, one person's
notifications), not the whole table.

## Estimated daily usage at peak (first 10 days after salary credit)

Assumptions (no real data was used - replace with actual figures after a month):
12 tickets per 100 employees per month, 70 % of them in the 10 days after salary credit;
30 % of employees open the portal twice in that period; one HR person per ~200 employees
plus 2 Finance and 1 admin, each with the desk open about 6 hours a day (notification
check every 2 minutes, dashboard refresh every 5 minutes while visible); the CHRO opens
analytics ~10 times a day; two years of history retained.

| Employees | Tickets / month | Staff | Worker requests / day | D1 rows read / day | D1 rows written / day | Data after 2 years |
|---:|---:|---:|---:|---:|---:|---:|
| 350 | ~42 | 5 | ~2,700 (3 % of limit) | ~0.3 M (6 %) | ~3,000 (3 %) | ~10 MB |
| 500 | ~60 | 6 | ~3,300 (3 %) | ~0.4 M (8 %) | ~4,000 (4 %) | ~15 MB |
| 1,000 | ~120 | 8 | ~4,600 (5 %) | ~0.75 M (15 %) | ~7,000 (7 %) | ~30 MB |
| 2,000 | ~240 | 13 | ~7,700 (8 %) | ~1.4 M (28 %) | ~12,000 (12 %) | ~60 MB |

Rows-read estimates assume ~200 rows per staff request at 2,000 employees (reference
lookups, the user's session and the page's query) and ~40 per employee request.
Writes include audit entries (every desk ticket view is audited), notifications,
session refreshes and escalations.

## Where the free plan could be tight

1. **CPU time on heavy one-off actions.** These are now split so that no single request does much work:
   - Roster imports go in parts of 500 rows, and each part reads only the people named in it. "Remove access for people not in this file" runs as one set-based SQL statement.
   - Queue exports, the ticket register and the message log are fetched 500 rows per request and joined in the browser.

   Analytics over a very long range is the remaining heavy request; use shorter ranges if it ever fails with a CPU-limit error (Cloudflare error 1102).
2. **Many staff leaving the desk open.** Polling only runs while the tab is visible; intervals are 2 and 5 minutes. They can be lengthened in `src/app` if needed.
3. **Very long retention.** Old closed tickets do not slow the default views (indexes), but the "all tickets" view and exports scan more. Use Admin → Data retention once People & Culture and legal agree a period.

If any of these becomes a real constraint, the Workers Paid plan (about USD 5 per month at
the time of writing; check current pricing) raises CPU and D1 limits substantially. That
is a spending decision - **do not enable it without explicit approval.**

## Monitoring

Cloudflare dashboard → Workers & Pages → `payroll-panchayat` → Metrics (requests, errors,
CPU time) and D1 → `payroll_panchayat` → Metrics (rows read/written, storage). Review
them weekly during the first two payroll cycles and update the assumptions above.
