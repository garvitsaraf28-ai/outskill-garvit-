# Backup and recovery

All data lives in one D1 database (`payroll_panchayat`). The app holds no files.

## What protects the data

1. **D1 Time Travel** - point-in-time restore. On the Free plan it covers the last 7 days (30 days on paid plans; verify current limits).
2. **Your own exports** - SQL dumps you keep in an approved, access-controlled company location (not personal drives, not public storage).
3. **The repository** - schema, reference data and code (no data).

## Routine (recommended)

| When | Do |
|---|---|
| Weekly, and before every deployment with new migrations | Export the database (below) |
| Before a retention purge or a large roster import | Export the database |
| Monthly | Test a restore into a scratch database |

Exports contain personal and payroll data: store them encrypted in an approved company
location with restricted access, and delete old ones according to the retention policy.

## Export

```bash
npx wrangler d1 export payroll_panchayat --remote --output=payroll-panchayat-$(date +%Y%m%d).sql
```

## Restore

### Undo a recent mistake (within the Time Travel window)

```bash
npx wrangler d1 time-travel info payroll_panchayat                     # current bookmark
npx wrangler d1 time-travel restore payroll_panchayat --timestamp=2026-11-30T10:00:00+05:30
```

Restoring replaces the whole database with its state at that time; everything after it
is lost. Tell People & Culture which period to re-check.

### Restore from an export

1. Create a scratch database and test the file first:
   ```bash
   npx wrangler d1 create payroll_panchayat_restore
   npx wrangler d1 execute payroll_panchayat_restore --remote --file=payroll-panchayat-YYYYMMDD.sql
   ```
2. Check counts (tickets, users) in the scratch database.
3. In a maintenance window, recreate the production database from the file (the deploy script finds the database by its name, `payroll_panchayat`), or ask a developer to point the Worker at the restored database.

## Recovering access

- **No admin can sign in:** add the secret `BOOTSTRAP_ADMIN_EMAILS` (Cloudflare → Workers & Pages → payroll-panchayat → Settings → Variables and Secrets) with a trusted work email; that person becomes an admin on sign-in if they are not already a user. If they are already a user, grant the role with `npx wrangler d1 execute payroll_panchayat --remote --command "INSERT INTO user_roles (user_id, role_key, created_at) SELECT id, 'admin', strftime('%s','now')*1000 FROM users WHERE email = '<email>'"`. Delete the secret afterwards.
- **Compromised secret:** rotate it at its source (Google Cloud, Slack), then replace the secret in Cloudflare → Settings → Variables and Secrets (or `npx wrangler secret put <NAME>`); likewise rotate the Cloudflare API token under My Profile → API Tokens. To sign everyone out: `npx wrangler d1 execute payroll_panchayat --remote --command "DELETE FROM sessions"`.

## Disaster scenarios

| Scenario | Recovery |
|---|---|
| Bad deployment | Roll back the Worker version (dashboard → Deployments, or `npx wrangler rollback`) |
| Bad migration or bulk mistake | Time Travel to just before it, or restore the pre-deployment export |
| Accidental purge | Time Travel (within 7 days) or the pre-purge export |
| Cloudflare account loss | Restore exports into a new account's D1, redeploy from the repository, update Google OAuth URLs |
