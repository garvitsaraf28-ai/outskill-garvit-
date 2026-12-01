# Handover to People & Culture

_The Payroll Panchayat · made by Garvit · 30 Nov 2026_

This is the starting point for the People & Culture team and for the IT colleague who
will put the portal online. It covers what is ready, what only you can provide, and how
to run the portal day to day. None of it needs coding.

## Where things stand

- **Ready:** the complete application, tested with made-up data. It has 85 automated tests and a browser walk-through of 32 screens; see [BUILD_STATUS.md](../BUILD_STATUS.md).
- **Not online yet.** There is no web address until IT deploys the portal to the company's own Cloudflare account.
- **Safe by default.** A new installation starts in **set-up mode**. Only People & Culture, Finance and admins can sign in; employees see "not open yet". The portal opens to employees only after an admin has done three things in the app:
  - recorded IT/security approval,
  - recorded privacy approval,
  - finished the go-live checklist.

## There are no passwords to hand over

Nobody gets a login ID or a password for this portal. Everyone signs in with their own
company Google account, the one they already use for work email. Two things decide who
gets in:

1. **The company email domain.** IT enters it at deployment. The domain is not built into the code, so nobody can sign in until IT sets it. Any other Google account is refused.
2. **The access list** inside the portal. Only email addresses on the list can sign in, even with a valid company account. An admin adds people by pasting their emails and can remove anyone at once.

IT names the first admin (normally the CHRO) when it deploys the portal. From then on,
admins manage everything inside the portal.

## Who does what

| # | Step | Who | Where |
|---|---|---|---|
| 1 | Review the portal and give written approval for real payroll data | IT/security | [APPROVAL_PACK.md](APPROVAL_PACK.md) |
| 2 | Review privacy (what is collected, who sees it, how long it is kept) and give written approval | Privacy / legal | [APPROVAL_PACK.md](APPROVAL_PACK.md) |
| 3 | Move the code to an Outskill-owned private GitHub repository | IT | - |
| 4 | Create a company-owned Cloudflare account on the free plan (no card, no paid plan), and an access key for it | IT, or People & Culture with a shared mailbox | [DEPLOYMENT.md](DEPLOYMENT.md), step 1 |
| 5 | Put it online: add the key in GitHub and press *Run workflow* | IT | [DEPLOYMENT.md](DEPLOYMENT.md), step 2 |
| 6 | Set up Google sign-in in the company Google Workspace, and decide whether people who have left may sign in with a personal Gmail for Full & Final queries; add the sign-in settings in Cloudflare | IT (Workspace admin) | [DEPLOYMENT.md](DEPLOYMENT.md), steps 3-4 |
| 7 | Sign in as the first admin and add a second admin | CHRO | Admin → Access list & roles |
| 8 | Add the People & Culture, Finance and admin staff and give their roles | People & Culture + CHRO | Admin → Access list & roles |
| 9 | Agree how long closed tickets are kept; review service levels, holidays and help articles; add the privacy contact | People & Culture (+ legal for retention) | Admin → Go-live checklist |
| 10 | Record both approvals | Admin | Admin → Go-live checklist |
| 11 | Add every employee who should have access (after the privacy approval) | People & Culture | Admin → Roster import, or *Add people by email* |
| 12 | Open the portal by typing OPEN | Admin | Admin → Go-live checklist |
| 13 | Tell employees the link, what the portal is for and what not to share | People & Culture | - |

Steps 1, 2, 6 and 9 are decisions. The portal does not make them for you; it only records
them and refuses to open until they are recorded. Before the privacy approval, only the
staff who set the portal up are added; the employee list follows the approval.

## Controlling access (Admin → Access list & roles)

- **Add people.** Choose *Add people by email* and paste one person per line. Plain emails, `Name <email>` and two columns copied from a spreadsheet all work. Only company addresses are accepted; anything else is listed back with the reason.
- **Give a role.** Open the person and tick HR (choose their locations), Finance or Admin. Staff roles show other people's payroll queries, so grant them only with approval.
- **Remove access.** Open the person, choose *Remove access* and confirm. They are signed out everywhere at once, and their tickets stay on record. *Restore access* undoes it.
- **Update the whole company at once.** *Roster import* takes a CSV of any size; it is checked and sent in parts of 500 rows automatically.
  - Always run *Check file (dry run)* first.
  - Tick *Remove access for people not in this file* only when the file lists everyone. Admins are never removed.
  - A Google Workspace admin can export the whole company from Google Admin (**Directory → Users → Download users**) instead of building a sheet by hand.
- **Or skip the employee list entirely (self-enrolment).** Admin → Settings → Sign-in → *Let any company account sign in automatically*. When on, anyone on an allowed company domain is added as an employee the first time they sign in, once the portal is open. Staff still get their roles by hand, you can still remove anyone, and a leaver loses access when IT disables their Google account. It makes the company domain the gate instead of a list you curate, so turn it on only with **privacy approval** (APPROVAL_PACK.md, row 12).
- **Leavers.** Open the person and set Employment to *Exited*.
  - If IT allowed personal Gmail sign-in, give them Full & Final access under *Former employees*.
  - If not, HR raises and follows the query on their behalf.
- Keep **at least two admins**, so access can never be lost.

## Where everything is saved

Everything employees and staff write is saved together, in one database inside the
company's own Cloudflare account. Each ticket keeps its whole history with it:

- what the employee wrote;
- every message;
- internal staff notes;
- each status change, with who made it and when;
- any salary correction;
- the root cause;
- the employee's feedback.

Nothing depends on spreadsheets, email threads or chat.

To keep documentation side by side (Admin → Records & data):

| Record | What it is | How to get it |
|---|---|---|
| Case record | One ticket, complete and printable (everything except internal notes) | Open the ticket → *Case record* → *Print or save as PDF* |
| Ticket register | One row per ticket with every detail | *Download register (CSV)* |
| Message log | Every message the employee could see, in order | *Download messages (CSV)* |
| Audit log | Who did what and when, including every download | Admin → Audit log |
| Monthly report | The leadership summary for one payroll month | Insights → Monthly report → Print |

A sensible routine after each month's reporting:

- An admin saves the monthly report and the register in a place IT has approved for confidential HR records. Access there must be restricted; never use a public link or an open shared folder.
- IT takes the monthly database export described in [BACKUP_RECOVERY.md](BACKUP_RECOVERY.md).

More detail is in [DATA_AND_RECORDS.md](DATA_AND_RECORDS.md).

## Running it

- **Day to day and the monthly rhythm:** [ADMIN_GUIDE.md](ADMIN_GUIDE.md).
- **What employees see:** [EMPLOYEE_GUIDE.md](EMPLOYEE_GUIDE.md), and the public page `/privacy` (no sign-in needed).
- **Emergency stop:** Admin → Go-live checklist → *Pause the portal*, with a reason.
  - Employees are signed out at once and see a "paused" message.
  - Nothing is deleted, and staff keep working.
  - Reopen it from the same page.

## Switched off on purpose

| Item | Why | What to do |
|---|---|---|
| File attachments | There is no approved private place to store files yet | Employees describe the issue in text; HR asks for documents through the existing secure channel. Turning attachments on needs new work and IT/security approval |
| Email and Slack alerts | Built, but untested without real accounts | IT sets them up ([DEPLOYMENT.md](DEPLOYMENT.md), steps 10-11). Before switching them on, use *Send me a test email* or *Send a test Slack message* in Admin → Settings to check they work. In-app notifications always work |
| Free-plan limits | Checked on 30 Nov 2026 against Cloudflare's documentation. Since 1 Sep 2026 Cloudflare stops the database for the rest of the day (until 05:30 IST) if a daily free limit is passed; the expected peak is about a quarter of the limit | IT watches the database usage in the first two payroll cycles ([COST_AND_USAGE.md](COST_AND_USAGE.md)). Do not switch on a paid plan without approval |
| Help articles | They start as drafts and state no Outskill policy | People & Culture approves each one; an admin publishes it |

Large roster files no longer need splitting by hand: the portal sends them in parts
automatically, up to 10,000 people per file.
