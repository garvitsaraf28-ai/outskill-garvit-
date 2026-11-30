# Troubleshooting

## Sign-in messages

| Message (URL `?error=`) | Cause | Fix |
|---|---|---|
| Google sign-in has not been configured (`sso_not_configured`) | `GOOGLE_CLIENT_ID` or the `GOOGLE_CLIENT_SECRET` secret is missing | Set both (DEPLOYMENT.md step 3-4) |
| Please sign in with your company account (`domain_not_allowed`) | Email domain or Google `hd` not in the allowed domains | Add the domain in `ALLOWED_EMAIL_DOMAINS` or Admin → Settings |
| Not on the employee list (`not_in_roster`) | The email is not on the access list | Admin → Access list & roles → *Add people by email* (or import the roster) |
| Access not active (`access_revoked`) | Access removed, or marked exited | Open the person → *Restore access*, or grant Full & Final access |
| Not open to employees yet (`not_open`) | The portal is in set-up mode; only HR, Finance and admins can sign in | Expected before go-live. An admin completes Admin → Go-live checklist and opens it |
| Paused by People & Culture (`paused`) | An admin paused the portal | Admin → Go-live checklist → *Open to employees* when ready |
| No active Full & Final access (`no_grant`) | Former-employee sign-in without a matching, unexpired grant | Admin → Former employees → Grant access with the exact personal email |
| Sign-in link expired (`state_expired`) | More than 10 minutes on Google's page, or the back button | Start again |
| Google could not confirm (`google_error`) | Wrong client secret, redirect URI mismatch or clock problems | Check the OAuth client's redirect URI is exactly `APP_ORIGIN/auth/callback` |
| `redirect_uri_mismatch` on Google's page | `APP_ORIGIN` differs from the URI registered in Google | Make them identical (scheme, host, no trailing slash) |

## In the app

| Symptom | Cause | Fix |
|---|---|---|
| "Your session check failed. Refresh the page" | CSRF token mismatch (an old tab after signing in again) | Refresh |
| Employee sees "not open yet" or "paused" (`portal_closed`) | Set-up or paused mode | See the go-live checklist; staff are not affected |
| *Open to employees* is greyed out, or "Complete the checklist first" | A required checklist item is missing | The checklist lists it, with a link to where it is done |
| Email or Slack test says "Not sent: …" | The named setting or secret is missing, or Google/Slack refused | Follow DEPLOYMENT.md steps 10-11; the message names the missing piece |
| "Cross-site request blocked" | `Origin` differs from `APP_ORIGIN` (for example opening the app on another host name) | Use the exact `APP_ORIGIN` address |
| "This ticket changed while you were working on it" | Someone else updated it | The latest version reloads; redo your change |
| "Too many requests" | Rate limit (tickets per hour, replies, exports, sign-in attempts) | Wait; adjust *Maximum tickets per person per hour* in Settings if genuinely needed |
| A status is not in *Move to* | Not a valid transition from the current status | See the status table in ADMIN_GUIDE.md |
| Cannot resolve or close | A correction is pending, approved or scheduled | Mark it *Paid* (with date) or *Not required* |
| "Per 100 employees: Unavailable" | Headcount not entered, or a filtered / location-scoped view | Admin → Payroll cycles; view company-wide as an admin |
| Help page empty for employees | No articles are published yet | P&C approves drafts; an admin publishes |
| Slot already taken / already booked | Database prevents double booking | Choose another slot or reschedule the existing booking |
| Error 1102 / CPU limit on import or export | Free-plan CPU limit on a very large request | Imports and downloads are already split into parts of 500 rows; if it still happens, use filters (month, location) and tell IT (COST_AND_USAGE.md) |
| Roster import stopped part-way | A network or server error on one part | The message says which parts were imported; run the import again - people already imported are simply updated |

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
