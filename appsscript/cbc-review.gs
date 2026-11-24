/* =====================================================================
   INSIDE SALES REVIEW - LIVE FROM CBC                  (Apps Script file:
                                                        name it Review)

   Lives in the SAME Apps Script project as the Sales Dangal feed
   ("Sales Dangal CBC") and uses that file's DG_CBC_ID and DG_TAB, so
   changing DG_TAB for a new month moves the TV and this review together.

   WHAT IT DOES
   Every 5 minutes it reads CBC (read only - nothing is ever written to
   CBC) and rewrites one tab of the Inside Sales sheet (RV_SHEET_ID),
   named like the CBC month tab ("Nov 2026"), in the review format:
   Inside Sale (region, program, weeks, desks, managers, agents) on the
   left, Orchestrator Report on the right, checks at the bottom.

   WHERE EVERY NUMBER COMES FROM
     Inside Sale total, India,       CBC month tab: the Total row and the
     International, desks, managers  summary block (same as the TV)
     Targets and man-months (MM)     CBC month tab, agent rows. A blank
                                     MM counts as 0.
     Orchestrator / Accelerator      the rows CBC's own Realised Revenue
     revenue                         formula adds up: "Mastery Payments"
                                     and "All Payments", Lead Owner = the
                                     agent's name exactly as written in
                                     the month tab, date inside the same
                                     window. Columns and window are read
                                     from that formula itself.
     Units                           those same rows whose Payment Type
                                     is "1st Part Payment" or "Full
                                     Payment"
     Weeks                           those same rows, split on the week
                                     dates in the month tab (rows 1 and 2
                                     above "W1 Achieved" ... "W4 Achieved")
     Ache %                          revenue / target. In the Orchestrator
                                     tables: Orchestrator revenue / the
                                     same (total) target.

   CHECKS on every run, listed at the bottom of the tab: Accelerator +
   Orchestrator equals CBC's Realised Revenue for every agent, the
   summary lines add up, names that differ from CBC only by spaces, etc.

   ONE-TIME SETUP - run setupReview() from the editor. It
     1. reads CBC and works out every number first (stops if it cannot),
     2. saves a full copy of the Inside Sales sheet in your Drive,
     3. builds the review tab,
     4. deletes every other tab of the Inside Sales sheet,
     5. turns on the 5-minute refresh (refreshReview).
   stopReview() turns the refresh off. reviewCheck() prints the numbers
   and the checks in the log without writing anything anywhere.

   NEXT MONTH: change DG_TAB in the Sales Dangal file. The next refresh
   starts a new tab for that month; the old month's tab stays as it was.
   ===================================================================== */

var RV_SHEET_ID   = '1BKnNBPg9aoeSg9UMAQFhqNcoLuweF37EJ6Of8Xzh3uQ';
var RV_EVERY_MIN  = 5;
var RV_UNIT_TYPES = ['1st part payment', 'full payment'];
var RV_DEFAULT_TABS = ['Mastery Payments', 'All Payments'];
var RV_PROGRAM = { 'mastery payments': 'Orchestrator', 'all payments': 'Accelerator' };
var RV_ORCH_TAB = 'mastery payments';
var RV_TOL = 0.5;

/* look of the tab */
var RV_W = 15;                              /* columns A..O */
var RV_L = 2, RV_R = 10;                    /* left block starts at B, right block at J */
var RV_NAVY = '#1F3864', RV_YELLOW = '#FFE699', RV_GREY = '#F2F2F2', RV_GREEN = '#38761D';
var RV_INR = '[>=10000000]"\u20b9"#\\,##\\,##\\,##0;[>=100000]"\u20b9"#\\,##\\,##0;"\u20b9"#,##0';
var RV_FMT = { inr: RV_INR, int: '#,##0', pct: '0.00%', mm: '0.00', chg: '+0.0%;-0.0%;0.0%', text: '@' };
var RV_WIDTHS = [18, 200, 125, 80, 120, 85, 85, 70, 28, 200, 125, 80, 120, 110, 140];


/* =====================================================================
   ENTRY POINTS
   ===================================================================== */

function setupReview() {
  rv_need_();
  var model = rv_model_();                                 /* read only; throws if CBC cannot be read */
  var ss = SpreadsheetApp.openById(RV_SHEET_ID);
  var when = Utilities.formatDate(new Date(), DG_TZ, 'd MMM yyyy HH:mm');
  var backup = ss.copy('Backup of ' + ss.getName() + ' (before CBC review, ' + when + ')');
  var sh = rv_write_(ss, model);
  PropertiesService.getScriptProperties().setProperty(rv_hashKey_(model.tab), rv_hash_(model));
  var gone = [], kept = [];
  ss.getSheets().forEach(function (s) {
    if (s.getSheetId() === sh.getSheetId()) return;
    try { gone.push(s.getName()); ss.deleteSheet(s); }
    catch (e) { kept.push(s.getName() + ' (' + e.message + ')'); }
  });
  rv_trigger_();
  Logger.log([
    'Backup saved in your Drive: ' + backup.getName() + ' - ' + backup.getUrl(),
    'Review tab built: "' + sh.getName() + '"',
    'Deleted ' + gone.length + ' old tab(s)' + (kept.length ? '; could NOT delete: ' + kept.join(', ') : ''),
    'Refresh is on: every ' + RV_EVERY_MIN + ' minutes from CBC.',
    rv_checkSummary_(model)
  ].join('\n'));
}

function refreshReview() {
  rv_need_();
  var cache = CacheService.getScriptCache();
  if (cache.get('rv_busy')) return;                        /* a run is already going */
  cache.put('rv_busy', '1', 240);
  try {
    var ss = SpreadsheetApp.openById(RV_SHEET_ID);
    var model;
    try { model = rv_model_(); }
    catch (e) {                                            /* keep the last good numbers, say why */
      rv_stampError_(ss, e);
      console.error('refreshReview: ' + ((e && e.message) || e));
      return;
    }
    var sh = ss.getSheetByName(model.tab);
    var props = PropertiesService.getScriptProperties();
    var key = rv_hashKey_(model.tab), hash = rv_hash_(model);
    if (!sh || props.getProperty(key) !== hash) {
      rv_write_(ss, model);
      props.setProperty(key, hash);
    } else {
      rv_stamp_(sh, model);                                /* nothing changed in CBC */
    }
  } finally {
    cache.remove('rv_busy');
  }
}

function stopReview() {
  var n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'refreshReview') { ScriptApp.deleteTrigger(t); n++; }
  });
  Logger.log('Refresh turned off (' + n + ' trigger(s) removed). The tab keeps its last numbers.');
}

function reviewCheck() {
  rv_need_();
  var m = rv_model_(), L = [];
  L.push('CBC tab "' + m.tab + '" | month window ' + m.windowText);
  L.push('Inside Sale ' + rv_inr_(m.total.rev) + ' | target ' + rv_inr_(m.total.target) +
         ' | units ' + m.total.units + ' | MM ' + m.total.mm);
  m.programs.forEach(function (p) { L.push('  ' + p.name + ' ' + rv_inr_(p.rev) + ', ' + p.units + ' units'); });
  m.regions.forEach(function (x) {
    L.push('  ' + x.name + ' ' + rv_inr_(x.rev) + ', ' + x.units + ' units, target ' + rv_inr_(x.target) +
           ', MM ' + x.mm + ' | Orchestrator ' + rv_inr_(x.orch) + ', ' + x.orchUnits + ' units');
  });
  m.weeks.forEach(function (w) {
    L.push('  ' + w.label + ': Accelerator ' + rv_inr_(w.acc) + ', Orchestrator ' + rv_inr_(w.orch) +
           ', total ' + rv_inr_(w.total));
  });
  m.desks.forEach(function (d) {
    L.push('  desk ' + d.label + ' ' + rv_inr_(d.rev) + ', ' + d.units + ' units, target ' + rv_inr_(d.target) +
           ', MM ' + d.mm + ' | Orchestrator ' + rv_inr_(d.orch) + ', ' + d.orchUnits + ' units');
  });
  m.managers.forEach(function (x) {
    L.push('  manager ' + x.name + ' (' + x.region + ') ' + rv_inr_(x.rev) + ' of ' + rv_inr_(x.target) +
           ', MM ' + x.mm + ' | Orchestrator ' + rv_inr_(x.orch));
  });
  L.push(rv_checkSummary_(m));
  Logger.log(L.join('\n'));
  return m;
}


/* =====================================================================
   THE NUMBERS - read only
   ===================================================================== */

function rv_model_() {
  var book = SpreadsheetApp.openById(DG_CBC_ID);
  var tz = book.getSpreadsheetTimeZone() || DG_TZ;
  var sh = dg_tab_(book, DG_TAB);
  if (!sh) throw new Error('CBC has no tab named "' + DG_TAB + '"');
  var lastRow = sh.getLastRow(), lastCol = Math.min(sh.getLastColumn(), 80);
  var grid = sh.getRange(1, 1, lastRow, lastCol).getValues();
  var hd = dg_header_(grid);
  if (!hd) throw new Error('CBC tab "' + sh.getName() + '": no header row with "Agent" and "Realised Revenue"');
  var C = hd.cols, head = grid[hd.row], checks = [];
  var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');

  /* ---- week columns (W1 Achieved ...) with their dates above the header ---- */
  var weekDefs = [], cMM = -1;
  for (var j = 0; j < head.length; j++) {
    var h = dg_key_(head[j]), wm = /^w(\d+)\s*achieved$/.exec(h);
    if (wm) {
      var ds = [];
      for (var r0 = 0; r0 < hd.row; r0++) if (rv_isDate_(grid[r0][j])) ds.push(grid[r0][j]);
      if (ds.length >= 2) weekDefs.push({ n: +wm[1], start: ds[0], end: ds[1] });
    }
    if (h === 'mm' || h === 'man month' || h === 'man-month' || h === 'man months') cMM = j;
  }
  weekDefs.sort(function (a, b) { return a.n - b.n; });
  var mmFromHeader = cMM > -1;
  if (cMM < 0 && head.length > 27) cMM = 27;               /* column AB: CBC's MM column has no header */

  /* ---- Total row, summary block, agent rows ---- */
  var totalRow = -1;
  for (var r = 0; r < grid.length; r++) if (dg_key_(grid[r][C.agent]) === 'total') { totalRow = r; break; }
  var block = dg_block_(grid, hd.row + 1);
  var end = block.found ? block.firstRow : grid.length;
  var agents = [], byKey = {}, normKey = {}, dupes = [], badMM = 0, blankMM = 0, firstAgentRow = -1;
  for (r = hd.row + 1; r < end; r++) {
    var raw = grid[r][C.agent];
    var name = dg_clean_(raw);
    if (!name || name.toLowerCase() === 'total') continue;
    var label = C.city != null ? dg_clean_(grid[r][C.city]) : '';
    var desk = dg_desk_(label);
    var mmv = cMM > -1 ? grid[r][cMM] : '';
    var mm = 0;
    if (mmv === '' || mmv === null) blankMM++;
    else if (typeof mmv === 'number' && mmv >= 0 && mmv <= 2) mm = mmv;
    else badMM++;
    var a = {
      raw: String(raw), name: name,
      manager: C.manager != null ? dg_clean_(grid[r][C.manager]) : '',
      desk: label, team: desk ? desk.team : '', city: desk ? desk.city : '',
      G: dg_num_(grid[r][C.rev]) || 0,
      K: C.target != null ? (dg_num_(grid[r][C.target]) || 0) : 0,
      mm: mm, row: r + 1, prog: {}
    };
    var key = rv_key_(a.raw);                               /* compared the way SUMIFS compares */
    if (byKey[key]) dupes.push(name); else byKey[key] = a;
    normKey[rv_norm_(a.raw)] = a;
    agents.push(a);
    if (firstAgentRow < 0) firstAgentRow = r + 1;
  }
  if (!agents.length) throw new Error('CBC tab "' + sh.getName() + '": no agent rows found');
  if (!mmFromHeader && badMM > agents.length / 3) { cMM = -1; agents.forEach(function (x) { x.mm = 0; }); }

  /* ---- the Realised Revenue formula: which tabs, columns and dates CBC adds up ---- */
  var parts = [], formulaText = '';
  try {
    var fs = sh.getRange(firstAgentRow, C.rev + 1, Math.max(1, end - firstAgentRow + 1), 1).getFormulas();
    for (var i = 0; i < fs.length && !parts.length; i++) {
      if (/SUMIFS\(/i.test(fs[i][0])) { formulaText = fs[i][0]; parts = rv_parseFormula_(fs[i][0]); }
    }
  } catch (eF) { parts = []; }
  var tm = dg_tabMonth_(sh.getName());
  var windowSource = 'formula';
  if (!parts.length) {
    windowSource = 'tab name';
    var y0 = tm ? tm.y : +today.substring(0, 4), m0 = tm ? tm.m + 1 : +today.substring(5, 7);
    var lastDay = new Date(Date.UTC(y0, m0, 0)).getUTCDate();
    RV_DEFAULT_TABS.forEach(function (t) {
      parts.push({ tab: t, sumCol: null, ownerCol: null, dateCol: null,
                   lo: { op: '>=', y: y0, m: m0, d: 1 }, hi: { op: '<=', y: y0, m: m0, d: lastDay } });
    });
    checks.push(rv_chk_('note', 'Could not read CBC\'s Realised Revenue formula; used the whole month of ' +
      sh.getName() + ' and the columns named Date / Lead Owner / Amount Paid / Payment Type.'));
  }

  /* ---- read each payment tab and fold its rows onto the agents ---- */
  var programs = [], nearMiss = {}, textDates = [];
  parts.forEach(function (p) {
    var pkey = p.tab.toLowerCase();
    if (programs.some(function (x) { return x.key === pkey; })) return;   /* same tab twice in the formula */
    var tab = book.getSheetByName(p.tab);
    if (!tab) throw new Error('CBC has no tab named "' + p.tab + '" (used in Realised Revenue)');
    var n = tab.getLastRow() - 1;
    var hdr = tab.getRange(1, 1, 1, tab.getLastColumn()).getValues()[0];
    var col = function (want) {
      for (var c = 0; c < hdr.length; c++) if (dg_key_(hdr[c]) === want) return c;
      return null;
    };
    var cDate = p.dateCol != null ? p.dateCol : col('date');
    var cOwner = p.ownerCol != null ? p.ownerCol : col('lead owner');
    var cSum = p.sumCol != null ? p.sumCol : col('amount paid');
    var cType = col('payment type');
    if (cDate == null || cOwner == null || cSum == null) throw new Error('"' + p.tab + '": cannot find its Date / Lead Owner / Amount Paid columns');
    var lo = rv_day_(p.lo.y, p.lo.m, p.lo.d, tz), hi = rv_day_(p.hi.y, p.hi.m, p.hi.d, tz);
    var prog = { key: pkey, tab: p.tab, name: RV_PROGRAM[pkey] || p.tab, rev: 0, units: 0,
                 window: { lo: lo, hi: hi, loOp: p.lo.op, hiOp: p.hi.op } };
    programs.push(prog);
    if (n < 1) return;
    var get = function (c) { return tab.getRange(2, c + 1, n, 1).getValues(); };
    var vD = get(cDate), vO = get(cOwner), vS = get(cSum), vT = cType != null ? get(cType) : null;
    for (var k = 0; k < n; k++) {
      var d = vD[k][0];
      if (!rv_isDate_(d)) {
        if (d !== '' && d !== null && byKey[rv_key_(vO[k][0])]) textDates.push(p.tab + ' row ' + (k + 2));
        continue;
      }
      var t = d.getTime();
      if (!((p.lo.op === '>' ? t > lo.getTime() : t >= lo.getTime()) &&
            (p.hi.op === '<' ? t < hi.getTime() : t <= hi.getTime()))) continue;
      var owner = vO[k][0];
      var amt = typeof vS[k][0] === 'number' ? vS[k][0] : 0;
      var unit = vT ? RV_UNIT_TYPES.indexOf(dg_key_(vT[k][0])) > -1 : false;
      /* Exact match first (capitals ignored, a non-breaking space read as
         a space - that is how CBC's SUMIFS matched Veena  Madhuri Pallapu).
         A name that only matches once spaces are tidied goes to a side
         bucket; it is counted only if CBC's own figure for that agent
         shows CBC counted it too (decided below). */
      var ag = byKey[rv_key_(owner)], store;
      if (ag) store = ag.prog;
      else {
        ag = normKey[rv_norm_(owner)];
        if (!ag) continue;
        store = ag.near || (ag.near = {});
        var nk = prog.tab + '|' + String(owner) + '|' + ag.name;
        nearMiss[nk] = nearMiss[nk] || { tab: prog.tab, owner: String(owner), agent: ag, amt: 0 };
        nearMiss[nk].amt += amt;
      }
      var slot = store[pkey] || (store[pkey] = { rev: 0, units: 0, weeks: {}, outside: 0 });
      slot.rev += amt;
      if (unit) slot.units++;
      var wk = -1;
      for (var w = 0; w < weekDefs.length; w++) {
        if (t >= weekDefs[w].start.getTime() && t <= weekDefs[w].end.getTime()) { wk = w; break; }
      }
      if (wk > -1) slot.weeks[wk] = (slot.weeks[wk] || 0) + amt;
      else slot.outside += amt;
    }
  });

  /* Side-bucket rows: CBC's Realised Revenue for the agent decides. If the
     exact rows alone already equal it, CBC did not count the others (like
     a trailing space) - they stay out and are listed as a check. If only
     exact + side rows equal it, CBC counted them - so they count here. */
  var merged = [];
  agents.forEach(function (a) {
    if (!a.near) return;
    var exact = 0, side = 0;
    Object.keys(a.prog).forEach(function (k) { exact += a.prog[k].rev; });
    Object.keys(a.near).forEach(function (k) { side += a.near[k].rev; });
    if (Math.abs(exact - a.G) > RV_TOL && Math.abs(exact + side - a.G) <= RV_TOL) {
      Object.keys(a.near).forEach(function (k) {
        var s = a.prog[k] || (a.prog[k] = { rev: 0, units: 0, weeks: {}, outside: 0 }), x = a.near[k];
        s.rev += x.rev; s.units += x.units; s.outside += x.outside;
        Object.keys(x.weeks).forEach(function (w) { s.weeks[w] = (s.weeks[w] || 0) + x.weeks[w]; });
      });
      a.nearMerged = true;
      merged.push(a.name);
    }
  });
  programs.sort(function (a, b) {                          /* Orchestrator first, like the report */
    return (a.key === RV_ORCH_TAB ? 0 : 1) - (b.key === RV_ORCH_TAB ? 0 : 1);
  });
  var orchKey = programs.some(function (x) { return x.key === RV_ORCH_TAB; }) ? RV_ORCH_TAB : null;
  var P = function (a, key, f) { var s = a.prog[key]; return s ? (s[f] || 0) : 0; };
  agents.forEach(function (a) {
    a.units = 0; a.calc = 0;
    programs.forEach(function (p) { a.units += P(a, p.key, 'units'); a.calc += P(a, p.key, 'rev'); });
    a.orch = orchKey ? P(a, orchKey, 'rev') : 0;
    a.orchUnits = orchKey ? P(a, orchKey, 'units') : 0;
  });

  /* ---- totals as CBC states them ---- */
  var sumG = 0, sumK = 0, sumMM = 0;
  agents.forEach(function (a) { sumG += a.G; sumK += a.K; sumMM += a.mm; });
  var totRev = totalRow > -1 ? dg_num_(grid[totalRow][C.rev]) : null;
  var totTgt = (totalRow > -1 && C.target != null) ? dg_num_(grid[totalRow][C.target]) : null;
  if (totRev === null) { totRev = sumG; checks.push(rv_chk_('check', 'No usable Total row in CBC - total taken from the agent rows.')); }
  if (totTgt === null) totTgt = sumK;

  /* ---- programs ---- */
  programs.forEach(function (p) {
    agents.forEach(function (a) { p.rev += P(a, p.key, 'rev'); p.units += P(a, p.key, 'units'); });
  });
  var totUnits = 0, totCalc = 0;
  programs.forEach(function (p) { totUnits += p.units; totCalc += p.rev; });

  /* ---- regions (India / International): CBC summary block revenue ---- */
  var regions = [{ name: 'India', team: 'India', rev: block.india }, { name: 'International', team: 'International', rev: block.international }];
  regions.forEach(function (g) {
    var mine = agents.filter(function (a) { return a.team === g.team; });
    if (g.rev === null || g.rev === undefined) g.rev = rv_sum_(mine, 'G');
    g.units = rv_sum_(mine, 'units'); g.target = rv_sum_(mine, 'K'); g.mm = rv_round_(rv_sum_(mine, 'mm'));
    g.orch = rv_sum_(mine, 'orch'); g.orchUnits = rv_sum_(mine, 'orchUnits'); g.agents = mine.length;
  });

  /* ---- desks: CBC summary block ---- */
  var desks = (block.desks.length ? block.desks : rv_uniqueDesks_(agents)).map(function (d) {
    var mine = agents.filter(function (a) { return a.desk.toLowerCase() === d.label.toLowerCase(); });
    var rev = (d.revenue === null || d.revenue === undefined) ? rv_sum_(mine, 'G') : d.revenue;
    return { label: d.label, team: d.team, rev: rev, rowsRev: rv_sum_(mine, 'G'), units: rv_sum_(mine, 'units'),
             target: rv_sum_(mine, 'K'), mm: rv_round_(rv_sum_(mine, 'mm')), orch: rv_sum_(mine, 'orch'),
             orchUnits: rv_sum_(mine, 'orchUnits'), agents: mine.length };
  });

  /* ---- managers: CBC summary block ---- */
  var mgrList = block.managers.length ? block.managers.map(function (m) { return { name: m.name, revenue: m.revenue }; }) : [];
  agents.forEach(function (a) {
    if (!mgrList.some(function (m) { return m.name.toLowerCase() === a.manager.toLowerCase(); })) {
      mgrList.push({ name: a.manager || 'No manager', revenue: null, notInBlock: true });
    }
  });
  var managers = mgrList.map(function (m) {
    var mine = agents.filter(function (a) { return a.manager.toLowerCase() === m.name.toLowerCase(); });
    var ind = mine.filter(function (a) { return a.team === 'India'; }).length;
    var intl = mine.filter(function (a) { return a.team === 'International'; }).length;
    return { name: m.name, region: ind > intl ? 'IND' : (intl > ind ? 'INTL' : (ind ? 'IND/INTL' : '')),
             rev: (m.revenue === null || m.revenue === undefined) ? rv_sum_(mine, 'G') : m.revenue,
             rowsRev: rv_sum_(mine, 'G'), target: rv_sum_(mine, 'K'), mm: rv_round_(rv_sum_(mine, 'mm')),
             orch: rv_sum_(mine, 'orch'), units: rv_sum_(mine, 'units'), agents: mine.length,
             notInBlock: !!m.notInBlock };
  });

  /* ---- weeks ---- */
  var weeks = weekDefs.map(function (wd, w) {
    var o = { n: wd.n, start: wd.start, end: wd.end, acc: 0, orch: 0, total: 0, other: 0 };
    agents.forEach(function (a) {
      programs.forEach(function (p) {
        var s = a.prog[p.key], v = s && s.weeks[w] ? s.weeks[w] : 0;
        o.total += v;
        if (p.key === RV_ORCH_TAB) o.orch += v; else if (p.key === 'all payments') o.acc += v; else o.other += v;
      });
    });
    var s0 = Utilities.formatDate(wd.start, tz, 'yyyy-MM-dd'), e0 = Utilities.formatDate(wd.end, tz, 'yyyy-MM-dd');
    o.days = Math.round((wd.end.getTime() - wd.start.getTime()) / 86400000) + 1;
    o.state = today < s0 ? 'not started' : (today <= e0 ? 'so far' : '');
    if (o.state === 'so far') {
      o.daysDone = Math.round((rv_day_(+today.substring(0, 4), +today.substring(5, 7), +today.substring(8, 10), tz).getTime() -
                               wd.start.getTime()) / 86400000) + 1;
    }
    o.label = 'W' + wd.n + ' (' + Utilities.formatDate(wd.start, tz, 'd') + '-' + Utilities.formatDate(wd.end, tz, 'd MMM') + ')' +
              (o.state === 'so far' ? ' so far, day ' + o.daysDone + ' of ' + o.days : (o.state ? ' ' + o.state : ''));
    return o;
  });
  /* vs previous week: only for weeks that are over. A week still running
     against a full one would read like a collapse (-99%) when it is just
     Monday. */
  weeks.forEach(function (o, w) {
    var prev = w > 0 ? weeks[w - 1] : null, done = o.state === '';
    o.chgTotal = (prev && prev.total > 0 && done) ? (o.total - prev.total) / prev.total : null;
    o.chgOrch = (prev && prev.orch > 0 && done) ? (o.orch - prev.orch) / prev.orch : null;
  });
  var after = { acc: 0, orch: 0, total: 0 };
  agents.forEach(function (a) {
    Object.keys(a.prog).forEach(function (k) {
      var v = a.prog[k].outside || 0;
      after.total += v;
      if (k === RV_ORCH_TAB) after.orch += v; else if (k === 'all payments') after.acc += v;
    });
  });

  /* ---- checks ---- */
  var mism = agents.filter(function (a) { return Math.abs(a.calc - a.G) > RV_TOL; });
  checks.push(mism.length
    ? rv_chk_('check', mism.length + ' agent(s) where ' + programs.map(function (p) { return p.name; }).join(' + ') +
              ' does not equal CBC Realised Revenue: ' + mism.slice(0, 5).map(function (a) {
                return a.name + ' (CBC ' + rv_inr_(a.G) + ', payments ' + rv_inr_(a.calc) + ')'; }).join('; '))
    : rv_chk_('ok', programs.map(function (p) { return p.name; }).join(' + ') + ' = CBC Realised Revenue for all ' + agents.length + ' agents'));
  checks.push(rv_chk_(Math.abs(totCalc - totRev) <= RV_TOL ? 'ok' : 'check',
    'Programs add up to the Total row: ' + rv_inr_(totCalc) + ' vs ' + rv_inr_(totRev)));
  checks.push(rv_chk_(Math.abs(sumG - totRev) <= RV_TOL ? 'ok' : 'check',
    'Agent rows add up to the Total row: ' + rv_inr_(sumG) + ' vs ' + rv_inr_(totRev) +
    rv_edgeHint_(agents, 'G', sumG - totRev, totalRow > -1 ? C.rev : null)));
  if (block.found) {
    if (block.india !== null && block.international !== null) {
      checks.push(rv_chk_(Math.abs(block.india + block.international - totRev) <= RV_TOL ? 'ok' : 'check',
        'India + International = Total row: ' + rv_inr_(block.india) + ' + ' + rv_inr_(block.international)));
    }
    var dsum = rv_sum_(desks, 'rev'), msum = rv_sum_(managers, 'rev');
    checks.push(rv_chk_(Math.abs(dsum - totRev) <= RV_TOL ? 'ok' : 'check', 'Desk lines add up to the Total row: ' + rv_inr_(dsum)));
    checks.push(rv_chk_(Math.abs(msum - totRev) <= RV_TOL ? 'ok' : 'check', 'Manager lines add up to the Total row: ' + rv_inr_(msum)));
    desks.forEach(function (d) {
      if (Math.abs(d.rev - d.rowsRev) > RV_TOL) checks.push(rv_chk_('check', 'Desk ' + d.label + ': summary ' + rv_inr_(d.rev) + ' vs its agents ' + rv_inr_(d.rowsRev)));
    });
    managers.forEach(function (m) {
      if (m.notInBlock) checks.push(rv_chk_('check', 'Manager ' + m.name + ' is not in CBC\'s Manager | Revenue list - shown from the agent rows'));
      else if (Math.abs(m.rev - m.rowsRev) > RV_TOL) checks.push(rv_chk_('check', 'Manager ' + m.name + ': summary ' + rv_inr_(m.rev) + ' vs agents ' + rv_inr_(m.rowsRev)));
    });
    block.issues.forEach(function (s) { checks.push(rv_chk_('check', 'Summary block: ' + s)); });
  } else {
    checks.push(rv_chk_('check', 'CBC summary block (India / International / desks / managers) not found - built from the agent rows'));
  }
  checks.push(rv_chk_(Math.abs(totTgt - sumK) <= RV_TOL ? 'ok' : 'check',
    'Total row target ' + rv_inr_(totTgt) + (Math.abs(totTgt - sumK) <= RV_TOL ? ' = agents\' targets added up'
      : ' vs agents\' targets added up ' + rv_inr_(sumK) + rv_edgeHint_(agents, 'K', sumK - totTgt, C.target))));
  Object.keys(nearMiss).forEach(function (k) {
    var x = nearMiss[k];
    if (x.agent.nearMerged || !(Math.abs(x.amt) > RV_TOL)) return;
    checks.push(rv_chk_('check', rv_inr_(x.amt) + ' in ' + x.tab + ' for "' + x.owner + '" is NOT counted by CBC: the name differs from "' +
                         x.agent.name + '" in ' + sh.getName() + ' only by spaces'));
  });
  if (merged.length) checks.push(rv_chk_('note', 'Spelled with different spacing in the payment tabs, but counted by CBC, so counted here too: ' + merged.join(', ')));
  if (dupes.length) checks.push(rv_chk_('check', 'Agent listed twice in ' + sh.getName() + ': ' + dupes.join(', ')));
  if (after.total > RV_TOL) checks.push(rv_chk_('note', rv_inr_(after.total) + ' is inside CBC\'s month window but after the last week (W' +
                                        (weekDefs.length ? weekDefs[weekDefs.length - 1].n : '?') + '); CBC counts it in this month'));
  var noT = agents.filter(function (a) { return !a.K; }).map(function (a) { return a.name; });
  if (noT.length) checks.push(rv_chk_('note', noT.length + ' agent(s) with no target in CBC: ' + noT.join(', ')));
  if (cMM < 0) checks.push(rv_chk_('check', 'Man-month column not found - MM shown as 0'));
  else if (blankMM) checks.push(rv_chk_('note', blankMM + ' agent(s) with no man-month in CBC - counted as 0'));
  if (badMM && cMM > -1) checks.push(rv_chk_('check', badMM + ' man-month cell(s) that are not a number - counted as 0'));
  if (textDates.length) checks.push(rv_chk_('note', textDates.length + ' payment row(s) of these agents whose Date is not a real date, so CBC skips them too: ' +
                                    textDates.slice(0, 3).join(', ') + (textDates.length > 3 ? ' ...' : '')));

  var w0 = programs.length ? programs[0].window : null;
  return {
    tab: sh.getName(),
    month: tm ? DG_MONTH_NAMES[tm.m] + ' ' + tm.y : sh.getName(),
    tz: tz,
    windowText: w0 ? (w0.loOp + ' ' + Utilities.formatDate(w0.lo, tz, 'd MMM yyyy') + ' and ' + w0.hiOp + ' ' +
                      Utilities.formatDate(w0.hi, tz, 'd MMM yyyy') + ' (from ' + windowSource + ')') : '',
    formula: formulaText ? 'found' : 'none',
    total: { rev: totRev, target: totTgt, units: totUnits, mm: rv_round_(sumMM), agents: agents.length },
    orchTotal: { rev: orchKey ? rv_sum_(agents, 'orch') : 0, units: orchKey ? rv_sum_(agents, 'orchUnits') : 0 },
    programs: programs.map(function (p) { return { name: p.name, rev: p.rev, units: p.units }; }),
    regions: regions, desks: desks, managers: managers, weeks: weeks, after: after,
    agents: agents.map(function (a) {
      return { name: a.name, manager: a.manager, rev: a.G, target: a.K, orch: a.orch, orchUnits: a.orchUnits };
    }),
    checks: checks
  };
}


/* =====================================================================
   THE TAB - rebuilt in one go
   ===================================================================== */

function rv_write_(ss, m) {
  var sh = ss.getSheetByName(m.tab) || ss.insertSheet(m.tab, 0);
  var cv = rv_canvas_();
  var T = m.total, O = m.orchTotal;
  var pct = function (a, b) { return b ? a / b : '\u2014'; };

  /* titles */
  cv.put(1, RV_L, rv_stampText_(m), { note: true });
  cv.put(2, RV_L + 1, m.tab, { fill: RV_YELLOW, bold: true, align: 'center' });
  cv.put(3, RV_L, 'Inside Sale', { bold: true });
  cv.put(3, RV_L + 1, T.rev, { kind: 'inr', bold: true });
  cv.box(3, RV_L, 1, 2);
  cv.put(2, RV_R + 1, 'Orchestrator Report', { fill: RV_YELLOW, bold: true, align: 'center' });
  cv.put(3, RV_R, 'Orchestrator Revenue', { bold: true });
  cv.put(3, RV_R + 1, O.rev, { kind: 'inr', bold: true });
  cv.box(3, RV_R, 1, 2);

  var r = 5, a, b;
  /* band 1: Region | Market. Every table's Total row adds up its own rows;
     the Inside Sale box above is CBC's Total row as CBC states it. */
  var RG = { rev: rv_sum_(m.regions, 'rev'), units: rv_sum_(m.regions, 'units'),
             target: rv_sum_(m.regions, 'target'), mm: rv_round_(rv_sum_(m.regions, 'mm')) };
  a = cv.table(r, RV_L, ['Region', 'Revenue', 'Units', 'Target', 'Ache %', 'MM'],
    ['text', 'inr', 'int', 'inr', 'pct', 'mm'],
    m.regions.map(function (g) { return [g.name, g.rev, g.units, g.target, pct(g.rev, g.target), g.mm]; }),
    ['Total', RG.rev, RG.units, RG.target, pct(RG.rev, RG.target), RG.mm]);
  b = cv.table(r, RV_R, ['Market', 'Net revenue', 'Units', 'Share of revenue', 'Share of units', 'Avg revenue per unit'],
    ['text', 'inr', 'int', 'pct', 'pct', 'inr'],
    m.regions.map(function (g) { return [g.name, g.orch, g.orchUnits, pct(g.orch, O.rev), pct(g.orchUnits, O.units), pct(g.orch, g.orchUnits)]; }),
    ['Total', O.rev, O.units, O.rev ? 1 : '\u2014', O.units ? 1 : '\u2014', O.units ? O.rev / O.units : '\u2014']);
  r = Math.max(a, b) + 2;

  /* band 2: Program | Week (Orchestrator) */
  a = cv.table(r, RV_L, ['Program', 'Revenue', 'Units'], ['text', 'inr', 'int'],
    m.programs.map(function (p) { return [p.name, p.rev, p.units]; }),
    ['Total', rv_sum_(m.programs, 'rev'), rv_sum_(m.programs, 'units')]);
  var chg = function (w, v) { return w.state === 'so far' ? 'in progress' : (v === null ? '\u2014' : v); };
  var wrows = m.weeks.map(function (w) { return [w.label, w.orch, chg(w, w.chgOrch)]; });
  if (m.after.orch > RV_TOL) wrows.push(['After the last week', m.after.orch, '\u2014']);
  b = cv.table(r, RV_R, ['Week', 'Orchestra net', 'vs previous week'], ['text', 'inr', 'chg'], wrows,
    ['Total', rv_sum_(m.weeks, 'orch') + m.after.orch, '']);
  r = Math.max(a, b) + 2;

  /* band 3: Week (all programs) */
  var arows = m.weeks.map(function (w) { return [w.label, w.acc, w.orch, w.total, chg(w, w.chgTotal)]; });
  if (m.after.total > RV_TOL) arows.push(['After the last week', m.after.acc, m.after.orch, m.after.total, '\u2014']);
  a = cv.table(r, RV_L, ['Week', 'Accelerator', 'Orchestrator', 'Total', 'vs previous week'], ['text', 'inr', 'inr', 'inr', 'chg'], arows,
    ['Total', rv_sum_(m.weeks, 'acc') + m.after.acc, rv_sum_(m.weeks, 'orch') + m.after.orch, rv_sum_(m.weeks, 'total') + m.after.total, '']);
  r = a + 2;

  /* band 4: City | Team. Shares are of the table's own total, so they add to 100%. */
  var DK = rv_sum_(m.desks, 'rev');
  a = cv.table(r, RV_L, ['City', 'Revenue', 'Units', 'Share of revenue', 'Target', 'Ache %', 'MM'],
    ['text', 'inr', 'int', 'pct', 'inr', 'pct', 'mm'],
    m.desks.map(function (d) { return [d.label, d.rev, d.units, pct(d.rev, DK), d.target, pct(d.rev, d.target), d.mm]; }),
    ['Total', DK, rv_sum_(m.desks, 'units'), pct(DK, DK), rv_sum_(m.desks, 'target'),
     pct(rv_sum_(m.desks, 'rev'), rv_sum_(m.desks, 'target')), rv_round_(rv_sum_(m.desks, 'mm'))]);
  b = cv.table(r, RV_R, ['Team', 'Net revenue', 'Units', 'Share of revenue'], ['text', 'inr', 'int', 'pct'],
    m.desks.map(function (d) { return [d.label, d.orch, d.orchUnits, pct(d.orch, O.rev)]; }),
    ['Total', rv_sum_(m.desks, 'orch'), rv_sum_(m.desks, 'orchUnits'), pct(rv_sum_(m.desks, 'orch'), O.rev)]);
  r = Math.max(a, b) + 2;

  /* band 5: Manager | Manager (Orchestrator) */
  a = cv.table(r, RV_L, ['Manager', 'Region', 'Revenue', 'Target', 'Ache %', 'MM'], ['text', 'center', 'inr', 'inr', 'pct', 'mm'],
    m.managers.map(function (x) { return [x.name, x.region, x.rev, x.target, pct(x.rev, x.target), x.mm]; }),
    ['Total', '', rv_sum_(m.managers, 'rev'), rv_sum_(m.managers, 'target'), pct(rv_sum_(m.managers, 'rev'), rv_sum_(m.managers, 'target')),
     rv_round_(rv_sum_(m.managers, 'mm'))]);
  b = cv.table(r, RV_R, ['Manager', 'Region', 'Revenue', 'Ache % of target'], ['text', 'center', 'inr', 'pct'],
    m.managers.map(function (x) { return [x.name, x.region, x.orch, pct(x.orch, x.target)]; }),
    ['Total', '', rv_sum_(m.managers, 'orch'), pct(rv_sum_(m.managers, 'orch'), rv_sum_(m.managers, 'target'))]);
  r = Math.max(a, b) + 2;

  /* band 6: Agent | Agent (Orchestrator) */
  var byRev = m.agents.slice().sort(function (x, y) { return y.rev - x.rev || (x.name < y.name ? -1 : 1); });
  var byOrch = m.agents.slice().sort(function (x, y) { return y.orch - x.orch || y.rev - x.rev || (x.name < y.name ? -1 : 1); });
  a = cv.table(r, RV_L, ['Agent', 'Manager', 'Revenue', 'Target', 'Ache %'], ['text', 'text', 'inr', 'inr', 'pct'],
    byRev.map(function (x) { return [x.name, x.manager, x.rev, x.target || '\u2014', pct(x.rev, x.target)]; }), null);
  b = cv.table(r, RV_R, ['Agent', 'Manager', 'Revenue', 'Ache % of target'], ['text', 'text', 'inr', 'pct'],
    byOrch.map(function (x) { return [x.name, x.manager, x.orch, pct(x.orch, x.target)]; }), null);
  r = Math.max(a, b) + 2;

  /* band 7: checks and definitions */
  cv.put(r, RV_L, 'Checks against CBC', { head: true });
  cv.box(r, RV_L, 1, 1);
  r++;
  m.checks.forEach(function (c) {
    cv.put(r++, RV_L, (c.level === 'ok' ? 'OK  ' : (c.level === 'note' ? 'Note  ' : 'CHECK  ')) + c.text,
           { color: c.level === 'check' ? '#C00000' : (c.level === 'ok' ? RV_GREEN : '#555555') });
  });
  r++;
  [
    'How this tab is made: every number comes from CBC, tab "' + m.tab + '". Revenue, India, International, desks and managers are CBC\'s own figures.',
    'Orchestrator = CBC "Mastery Payments", Accelerator = CBC "All Payments": the same rows CBC adds into Realised Revenue (window ' + m.windowText + ').',
    'Units = those rows with Payment Type "1st Part Payment" or "Full Payment". Weeks use the week dates in the CBC tab. Blank man-month = 0.',
    'Ache % = revenue / target. In the Orchestrator tables: Orchestrator revenue / the same total target.'
  ].forEach(function (s) { cv.put(r++, RV_L, s, { note: true }); });

  /* write it */
  sh.clear();
  if (sh.getMaxRows() < cv.n + 2) sh.insertRowsAfter(sh.getMaxRows(), cv.n + 2 - sh.getMaxRows());
  if (sh.getMaxColumns() < RV_W) sh.insertColumnsAfter(sh.getMaxColumns(), RV_W - sh.getMaxColumns());
  var g = cv.grid();
  sh.getRange(1, 1, cv.n, RV_W)
    .setNumberFormats(g.nf).setValues(g.v).setBackgrounds(g.bg).setFontColors(g.fc)
    .setFontWeights(g.fw).setFontStyles(g.fs).setFontSizes(g.fz).setHorizontalAlignments(g.ha);
  cv.boxes.forEach(function (x) {
    sh.getRange(x.r, x.c, x.h, x.w).setBorder(true, true, true, true, null, null, RV_NAVY, SpreadsheetApp.BorderStyle.SOLID);
  });
  for (var c = 0; c < RV_W; c++) sh.setColumnWidth(c + 1, RV_WIDTHS[c]);
  if (!sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).length) {
    sh.protect().setWarningOnly(true).setDescription('Rebuilt from CBC every ' + RV_EVERY_MIN + ' minutes - edits here are overwritten');
  }
  return sh;
}

function rv_canvas_() {
  var cv = { n: 0, cells: {}, boxes: [] };
  cv.put = function (r, c, v, st) {
    cv.cells[r + ':' + c] = { v: v, st: st || {} };
    if (r > cv.n) cv.n = r;
  };
  cv.box = function (r, c, h, w) { cv.boxes.push({ r: r, c: c, h: h, w: w }); };
  cv.table = function (r, c, heads, kinds, rows, total) {
    heads.forEach(function (h, j) { cv.put(r, c + j, h, { head: true }); });
    var all = total ? rows.concat([total]) : rows;
    all.forEach(function (row, i) {
      var isTotal = total && i === all.length - 1;
      row.forEach(function (v, j) {
        cv.put(r + 1 + i, c + j, v, { kind: kinds[j], bold: isTotal, fill: isTotal ? RV_GREY : null });
      });
    });
    if (!all.length) cv.put(r + 1, c, 'nothing yet', { note: true });
    var h = 1 + Math.max(1, all.length);
    cv.box(r, c, h, heads.length);
    return r + h - 1;
  };
  cv.grid = function () {
    var g = { v: [], nf: [], bg: [], fc: [], fw: [], fs: [], fz: [], ha: [] };
    for (var r = 1; r <= cv.n; r++) {
      var v = [], nf = [], bg = [], fc = [], fw = [], fs = [], fz = [], ha = [];
      for (var c = 1; c <= RV_W; c++) {
        var cell = cv.cells[r + ':' + c], st = cell ? cell.st : {}, val = cell ? cell.v : '';
        var isNum = typeof val === 'number';
        var kind = st.kind || 'text';
        v.push(val === null || val === undefined ? '' : val);
        nf.push(isNum ? (RV_FMT[kind] || RV_FMT.int) : RV_FMT.text);
        bg.push(st.head ? RV_NAVY : (st.fill || '#FFFFFF'));
        fc.push(st.head ? '#FFFFFF' : (st.color || (isNum ? RV_GREEN : '#000000')));
        fw.push(st.head || st.bold ? 'bold' : 'normal');
        fs.push(st.note ? 'italic' : 'normal');
        fz.push(st.note ? 9 : 10);
        ha.push(st.head || kind === 'center' ? 'center' : (st.align || (isNum || kind !== 'text' ? 'right' : 'left')));
      }
      g.v.push(v); g.nf.push(nf); g.bg.push(bg); g.fc.push(fc); g.fw.push(fw); g.fs.push(fs); g.fz.push(fz); g.ha.push(ha);
    }
    return g;
  };
  return cv;
}

function rv_stampText_(m) {
  return 'Live from CBC, tab "' + m.tab + '". Checked ' + Utilities.formatDate(new Date(), DG_TZ, 'd MMM yyyy, HH:mm') +
         ' IST. Refreshes every ' + RV_EVERY_MIN + ' minutes. Do not type in this tab: it is rebuilt from CBC.';
}
function rv_stamp_(sh, m) {
  sh.getRange(1, RV_L).setValue(rv_stampText_(m)).setFontColor('#000000');
}
function rv_stampError_(ss, e) {
  var sh = ss.getSheetByName(DG_TAB);
  if (!sh) return;
  sh.getRange(1, RV_L).setValue('Could not read CBC at ' + Utilities.formatDate(new Date(), DG_TZ, 'd MMM yyyy, HH:mm') +
    ' IST (' + ((e && e.message) || e) + '). Showing the numbers from the last good read.').setFontColor('#C00000');
}


/* =====================================================================
   HELPERS
   ===================================================================== */

function rv_need_() {
  if (typeof DG_CBC_ID === 'undefined' || typeof dg_block_ !== 'function') {
    throw new Error('This file must sit in the "Sales Dangal CBC" project, next to the Sales Dangal file.');
  }
}

/* Read CBC's Realised Revenue formula, e.g.
   =SUMIFS('All Payments'!H:H,'All Payments'!B:B,E6,'All Payments'!A:A,">="&DATE(2026,11,1),
           'All Payments'!A:A,"<="&DATE(2026,11,31))+SUMIFS('Mastery Payments'!H:H, ...)
   into one entry per SUMIFS: tab, the summed column, the Lead Owner column,
   the date column and the two dates. Anything it cannot read is left out. */
function rv_parseFormula_(f) {
  var out = [], s = String(f || ''), re = /SUMIFS\(/gi, m;
  while ((m = re.exec(s))) {
    var i = m.index + m[0].length, depth = 1, inQ = false, args = [], cur = '';
    for (; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch === '"') inQ = !inQ;
      if (!inQ) {
        if (ch === '(') depth++;
        else if (ch === ')') { depth--; if (depth === 0) break; }
        else if (ch === ',' && depth === 1) { args.push(cur); cur = ''; continue; }
      }
      cur += ch;
    }
    args.push(cur);
    var part = { tab: rv_rangeTab_(args[0]), sumCol: rv_rangeCol_(args[0]), ownerCol: null, dateCol: null, lo: null, hi: null };
    for (var k = 1; k + 1 < args.length; k += 2) {
      var crit = args[k + 1].replace(/\s+/g, '');
      var dm = /^"(>=|<=|>|<)"&DATE\((\d+),(\d+),(\d+)\)$/i.exec(crit);
      if (dm) {
        part.dateCol = rv_rangeCol_(args[k]);
        part[(dm[1].charAt(0) === '>') ? 'lo' : 'hi'] = { op: dm[1], y: +dm[2], m: +dm[3], d: +dm[4] };
      } else if (/^\$?[A-Z]{1,3}\$?\d+$/i.test(crit)) {
        part.ownerCol = rv_rangeCol_(args[k]);
      }
    }
    if (part.tab && part.sumCol !== null && part.ownerCol !== null && part.dateCol !== null && part.lo && part.hi) out.push(part);
  }
  return out;
}
function rv_rangeTab_(r) {
  var m = /^\s*(?:'((?:[^']|'')+)'|([^!'\s]+))!/.exec(String(r || ''));
  return m ? (m[1] ? m[1].replace(/''/g, "'") : m[2]) : '';
}
function rv_rangeCol_(r) {
  var m = /!\s*\$?([A-Z]{1,3})/i.exec(String(r || ''));
  if (!m) return null;
  var L = m[1].toUpperCase(), n = 0;
  for (var i = 0; i < L.length; i++) n = n * 26 + (L.charCodeAt(i) - 64);
  return n - 1;
}

/* Midnight of a day in the given time zone, the way DATE() makes it:
   DATE(2026,11,31) is 1 Dec 2026. */
function rv_day_(y, m, d, tz) {
  var u = new Date(Date.UTC(y, m - 1, d));
  return Utilities.parseDate(Utilities.formatDate(u, 'UTC', 'yyyy-MM-dd'), tz, 'yyyy-MM-dd');
}

/* When a Total row disagrees with the agent rows, say which rows at the
   top or bottom of the list it seems to leave out - the usual cause is a
   SUM range that stops short of rows added later. */
function rv_edgeHint_(agents, f, gap, col) {
  if (!(Math.abs(gap) > RV_TOL) || !agents.length) return '';
  var v = agents.map(function (a) { return Number(a[f]) || 0; });
  var n = v.length, best = null;
  for (var h = 0; h <= Math.min(6, n); h++) {
    for (var t = 0; t <= Math.min(6, n - h); t++) {
      if (!h && !t) continue;
      var s = 0, i;
      for (i = 0; i < h; i++) s += v[i];
      for (i = n - t; i < n; i++) s += v[i];
      if (Math.abs(s - gap) <= RV_TOL && (!best || h + t < best.h + best.t)) best = { h: h, t: t };
    }
  }
  if (!best) return '';
  var parts = [];
  if (best.h) parts.push(best.h === 1 ? 'row ' + agents[0].row : 'rows ' + agents[0].row + '-' + agents[best.h - 1].row);
  if (best.t) parts.push(best.t === 1 ? 'row ' + agents[n - 1].row : 'rows ' + agents[n - best.t].row + '-' + agents[n - 1].row);
  var L = (col === null || col === undefined) ? '' : dg_col_(col);
  return ' - the Total row seems to leave out ' + parts.join(' and ') +
         (L ? '; its SUM should cover ' + L + agents[0].row + ':' + L + agents[n - 1].row : '');
}

function rv_isDate_(v) { return Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime()); }
function rv_key_(s) { return String(s === null || s === undefined ? '' : s).replace(/\u00a0/g, ' ').toLowerCase(); }
function rv_norm_(s) { return String(s === null || s === undefined ? '' : s).replace(/[\s\u00a0]+/g, ' ').trim().toLowerCase(); }
function rv_sum_(list, f) { var t = 0; (list || []).forEach(function (x) { t += Number(x[f]) || 0; }); return t; }
function rv_round_(v) { return Math.round(v * 100) / 100; }
function rv_chk_(level, text) { return { level: level, text: text }; }
function rv_uniqueDesks_(agents) {
  var seen = {}, out = [];
  agents.forEach(function (a) {
    if (a.desk && !seen[a.desk.toLowerCase()]) { seen[a.desk.toLowerCase()] = 1; out.push({ label: a.desk, team: a.team, revenue: null }); }
  });
  return out;
}
function rv_inr_(v) {
  if (v === null || v === undefined || !isFinite(v)) return 'n/a';
  var neg = v < 0, s = String(Math.round(Math.abs(v))), last3 = s.slice(-3), rest = s.slice(0, -3);
  if (rest) last3 = ',' + last3;
  return (neg ? '-' : '') + '\u20b9' + rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + last3;
}
function rv_hashKey_(tab) { return 'RV_HASH_' + String(tab).replace(/[^A-Za-z0-9]/g, ''); }
function rv_hash_(m) {
  var json = JSON.stringify(m, function (k, v) { return v; });
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, json, Utilities.Charset.UTF_8));
}
function rv_checkSummary_(m) {
  var bad = m.checks.filter(function (c) { return c.level === 'check'; });
  return m.checks.map(function (c) { return (c.level === 'ok' ? '  OK    ' : (c.level === 'note' ? '  Note  ' : '  CHECK ')) + c.text; }).join('\n') +
         '\n' + (bad.length ? bad.length + ' CHECK(S) NEED A LOOK - they are listed at the bottom of the tab too' : 'ALL CHECKS PASS - the review matches CBC');
}

function rv_trigger_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'refreshReview') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('refreshReview').timeBased().everyMinutes(RV_EVERY_MIN).create();
}
