# Sales Dangal + review move to December — 2 Dec 2026

CBC's December tab is **"Dec 2026"** (checked 2 Dec: same columns A–AE as
November, 121 rows). Not **"December"** — that older tab is Dec 2025.

In the **Sales Dangal CBC** Apps Script project:

1. In the Sales Dangal file, change `var DG_TAB = 'Nov 2026';` to
   `var DG_TAB = 'Dec 2026';` → **Save**. Change only that one line.
2. In the box next to **Run** choose **`dangalCheck`** → **Run**. The log
   must end with `ALL CHECKS PASS - the board matches CBC`. The TV is not
   touched yet: it keeps serving the deployed November version.
3. **Deploy → Manage deployments → pencil → Version: New version →
   Deploy.** Same URL. The TVs show December within about a minute.

The review follows by itself: its 5-minute refresh builds a "Dec 2026" tab
in the Inside Sales sheet, and "Nov 2026" stays as it was. `reviewCheck`
prints December's numbers without writing anything.

If `dangalCheck` does not pass: put `'Nov 2026'` back and **Save** (so the
review stays on November too), then send the log. The TV is unaffected.

Early in the month most agents show ₹0. That is December's real figure,
not a fault.

---

# Inside Sales review from CBC — 24 Nov 2026

The Inside Sales sheet (1BKnNBPg9aoeSg9UMAQFhqNcoLuweF37EJ6Of8Xzh3uQ) becomes
one tab per month ("Nov 2026") in the review format — Inside Sale on the
left, Orchestrator Report on the right — rebuilt from CBC every 5 minutes by
[`cbc-review.gs`](cbc-review.gs). Revenue, India, International, desks and
managers are CBC's own figures; Orchestrator / Accelerator, units and weeks
are the "Mastery Payments" / "All Payments" rows CBC's own Realised Revenue
formula adds up. CBC is only read.

In the **Sales Dangal CBC** Apps Script project (the TV feed):

1. Click **+** next to *Files* → **Script** → name it `Review` → delete what
   is in it → paste all of `cbc-review.gs` → **Save**.
2. In the box next to **Run** choose **`setupReview`** → **Run** → allow the
   permission it asks for (it now runs on a timer and edits the Inside Sales
   sheet). It saves a full backup copy of the Inside Sales sheet in Drive,
   builds the "Nov 2026" tab, deletes every other tab and turns on the
   5-minute refresh. The log lists what it did and every check.

No new deployment is needed: the TV is not affected. `reviewCheck` prints the
numbers without writing anything; `stopReview` turns the refresh off.

**Next month:** change `DG_TAB` in the Sales Dangal file (and deploy a new
version for the TV). The review starts a new tab by itself; November stays.

---

# Sales Dangal reads CBC only — 19 Nov 2026

From now on the TV board (https://outskill-garvit.vercel.app/warroom) shows
exactly what the **CBC "Nov 2026" tab** shows: the Total row (G2, K2), the
agent rows (4–114) and the summary block **F117:G136** (India,
International, the six desks, the nine managers). Nothing from the Inside
Sales Master Tracker. No units. It re-reads CBC by itself about once a
minute. Nothing is ever written to CBC or any other sheet.

It runs as **its own small Apps Script project**. The Inside Sales
workbook and its script are not touched, and no existing code is edited.
Use the Google account that can open CBC.

1. Open **https://script.google.com** → click **New project** (top left).
2. You see a file `Code.gs` with a few lines in it. Click inside it, press
   **Ctrl+A**, then **Delete**. Paste the whole of
   [`cbc-dangal.gs`](cbc-dangal.gs) (**Ctrl+V**). Click the **Save** icon.
   Click *Untitled project* at the top and name it `Sales Dangal CBC`.
3. In the box next to **Run** at the top, choose **`dangalCheck`** → click
   **Run**. Google asks for permission once: **Review permissions** → your
   account → if it says *Google hasn't verified this app*: **Advanced** →
   **Go to Sales Dangal CBC (unsafe)** → **Allow**. (Google's wording says
   "see, edit ... spreadsheets" for any script that opens a sheet; this one
   only reads.) The log at the bottom must end with
   `ALL CHECKS PASS - the board matches CBC`.
4. **Deploy** (top right) → **New deployment** → click the **gear** next to
   *Select type* → **Web app**. *Execute as*: **Me**. *Who has access*:
   **Anyone**. → **Deploy** → copy the **Web app URL** (ends in `/exec`).
5. Send that URL. The board page's `API_URL` is switched to it (one line in
   `public/warroom.html`), and the TVs show CBC within a minute.
   *Done 19 Nov 2026 — the board now calls the Sales Dangal CBC web app.*

If you already added a `CbcDangal` file to the Inside Sales project from the
earlier version of these steps, delete it there (⋮ next to the file →
Delete). It did nothing on its own.

**Next month:** in this project change `var DG_TAB = 'Nov 2026';` to the new
tab name, Save, then **Deploy → Manage deployments → pencil → Version: New
version → Deploy**. Same URL, nothing else changes.

**To undo:** point `API_URL` in `public/warroom.html` back to the Inside
Sales web app (`.../exec?feed=warroom`).

---

# What to do — 6 Oct 2026

Everything below takes about five minutes. After it, the sheet and the TV
both read **25.03 L** and stay current on their own.

---

## 1. One code edit — `WarRoom.gs`

Open `WarRoom.gs` in Apps Script. Press **Ctrl+F**, search for:

```
fold payments onto roster agents
```

You will land on this block. **Select all of it** (from `var roster =` down
to the closing `}`):

```js
  var roster = wr_roster_(ss, monthKey);
  WR_HAS_MM = roster.mmCol;   // gates every per-man-month figure below
  var tB = new Date().getTime();
  var pay    = wr_payments_(ss, monthKey);
  var tC = new Date().getTime();

  /* ---- fold payments onto roster agents ---- */
  var agents = {};   // lowercase name -> record
  var k;

  for (k in roster.byAgent) {
    var r = roster.byAgent[k];
    agents[k] = {
      name: r.name, manager: r.manager, city: r.city, team: r.team,
      target: r.target, revenue: 0, units: 0,
      mm: r.mm, upgrade: r.upgrade, counted: (r.mm > 0) ? 1 : 0
    };
  }
```

**Replace it with this.** Only two lines differ — the new second line, and
`revenue: 0` becoming `revenue: r.upgrade`:

```js
  var roster = wr_roster_(ss, monthKey);
  wr_fillUpgrade_(ss, monthKey, roster);
  WR_HAS_MM = roster.mmCol;   // gates every per-man-month figure below
  var tB = new Date().getTime();
  var pay    = wr_payments_(ss, monthKey);
  var tC = new Date().getTime();

  /* ---- fold payments onto roster agents ---- */
  var agents = {};   // lowercase name -> record
  var k;

  for (k in roster.byAgent) {
    var r = roster.byAgent[k];
    agents[k] = {
      name: r.name, manager: r.manager, city: r.city, team: r.team,
      target: r.target, revenue: r.upgrade, units: 0,
      mm: r.mm, upgrade: r.upgrade, counted: (r.mm > 0) ? 1 : 0
    };
  }
```

Then **Save**.

> Why both lines: the first fetches the upgrade figure out of
> `src_Roster_Oct`, because `mdl_Roster` does not carry that column. The
> second counts it. One without the other does nothing.

---

## 2. Redeploy the web app

**Deploy → Manage deployments → the pencil icon → Version: New version →
Deploy**

The `/exec` URL serves a frozen snapshot. Without this the TV keeps running
the old code no matter what the editor says.

---

## 3. Run these two, once each

| Function | What it does |
|---|---|
| `warRoomInstallSync` | Keeps the model current by itself, every 30 min |
| `warRoomRefreshNow`  | Drops the board's 7-minute cache so the TV updates now |

`warRoomInstallSync` is the important one. The model rebuilds six times a
day today — 10:00, 13:30, 17:00, 20:30, 00:00, 03:30 — while payments
arrive all day. Every gap between those is a window where every screen is
short and none of them say so. That is what cost today.

---

## 4. Check it worked

- The **Management Report** tab says `Total revenue  25.03 L`
- The **TV** says the same within a minute of `warRoomRefreshNow`
- `warRoomSyncStatus` says **UP TO DATE**

---

## Keep these three files

| File | Why |
|---|---|
| `warroomautosync` | The actual fix. Deleting it brings today back. |
| `ManagementReportUpgrade` | Upgrade revenue on the report. The report needs it. |
| `warroomfind` | Answers "where is this agent's money" in one run. |

## Safe to delete — today's scaffolding

`warroomwhere`, `warroomorphans`, `warroomthreeway`, and the
agent-by-agent file. They answered their question and are not wired into
anything.

Also worth clearing out when you have a quiet moment: `fixfailed`,
`whydiff`, `cbccheck`, `where is the`, `reconcile sept`, `killduplicate`,
`fixmanager`, `auditerrors`, `showreport`. Nine one-off files from earlier
rounds. They are harmless, but a project with two copies of a function and
nobody sure which one runs is how this kind of day starts.

---

## Not a code problem

CBC says 26.18 L, the sheet says 25.03 L. The 1.15 L difference is
**Dinesh Kumar Tarenia (80,000)** and **Satyam Aditya Samant (35,000)**.
Both have payments in the tracker for August and September and **none for
October**, while the tracker itself is current to 06 Oct. CBC also shows
them as booked-but-not-collected.

So that is a conversation with Abhishek Anand about what got logged, not
something to change in the sheet. The sheet is right to leave it out.
