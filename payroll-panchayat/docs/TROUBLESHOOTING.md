# Troubleshooting

## Sign-in messages

| Message (URL `?error=`) | Cause | Fix |
|---|---|---|
| Google sign-in has not been configured (`sso_not_configured`) | `GOOGLE_CLIENT_ID` or the `GOOGLE_CLIENT_SECRET` secret is missing | Set both (DEPLOYMENT.md step 3-4) |
| Please sign in with your company account (`domain_not_allowed`) | Email domain or Google `hd` not in the allowed domains | Add the domain in `ALLOWED_EMAIL_DOMAINS` or Admin → Settings |
| Not on the employee list (`not_in_roster`) | The person is not in `users` | Import the roster or add the person (Admin → People) |
| Access not active (`access_revoked`) | User revoked, or marked exited | Re-activate in Admin → People, or grant Full & Final access |
| No active Full & Final access (`no_grant`) | Former-employee sign-in without a matching, unexpired grant | Admin → Former employees → Grant access with the exact personal email |
| Sign-in link expired (`state_expired`) | More than 10 minutes on Google's page, or the back button | Start again |
| Google could not confirm (`google_error`) | Wrong client secret, redirect URI mismatch or clock problems | Check the OAuth client's redirect URI is exactly `APP_ORIGIN/auth/callback` |
| `redirect_uri_mismatch` on Google's page | `APP_ORIGIN` differs from the URI registered in Google | Make them identical (scheme, host, no trailing slash) |

## In the app

| Symptom | Cause | Fix |
|---|---|---|
| "Your session check failed. Refresh the page" | CSRF token mismatch (an old tab after signing in again) | Refresh |
| "Cross-site request blocked" | `Origin` differs from `APP_ORIGIN` (for example opening the app on another host name) | Use the exact `APP_ORIGIN` address |
| "This ticket changed while you were working on it" | Someone else updated it | The latest version reloads; redo your change |
| "Too many requests" | Rate limit (tickets per hour, replies, exports, sign-in attempts) | Wait; adjust *Maximum tickets per person per hour* in Settings if genuinely needed |
| A status is not in *Move to* | Not a valid transition from the current status | See the status table in ADMIN_GUIDE.md |
| Cannot resolve or close | A correction is pending, approved or scheduled | Mark it *Paid* (with date) or *Not required* |
| "Per 100 employees: Unavailable" | Headcount not entered, or a filtered / location-scoped view | Admin → Payroll cycles; view company-wide as an admin |
| Help page empty for employees | No articles are published yet | P&C approves drafts; an admin publishes |
| Slot already taken / already booked | Database prevents double booking | Choose another slot or reschedule the existing booking |
| Error 1102 / CPU limit on import or export | Free-plan CPU limit on a very large request | Import in files of ~300 rows; export with filters (COST_AND_USAGE.md) |

## Local development

| Symptom | Fix |
|---|---|
| Dev sign-in list is missing | `.dev.vars` needs `DEV_LOGIN=true` and `ENVIRONMENT=development`; run `npm run db:seed:local` |
| Dev sign-in says "Cross-site request blocked" | Open the app at the `APP_ORIGIN` in `.dev.vars` (`http://localhost:8787`), not `127.0.0.1` |
| `Could not resolve "@shared/..."` from Wrangler | Worker code must import shared modules with relative paths (`../shared/...`); the `@shared` alias is for the React app and tests |
| Pages return 500 right after `vite build` while `wrangler dev` runs | Restart `npm run dev` so it picks up the new asset manifest |
| `npm install` peer-dependency errors | The project uses `legacy-peer-deps` (`.npmrc`); run `npm ci` |
| Run the scheduled job locally | `curl http://localhost:8787/cdn-cgi/local/scheduled` |

## Where to look

- Cloudflare dashboard → the Worker → **Logs** (errors show route, method and error type - never request bodies).
- Admin → **Audit log** for who changed what.
- D1 → `payroll_panchayat` → **Console** for read-only checks (avoid ad-hoc writes; take an export first).
