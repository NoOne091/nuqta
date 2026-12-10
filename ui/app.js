/* Dashboard: statistics, tasks, history, quotes and customization */
"use strict";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const win = T.window.getCurrentWindow();

const TITLES = { home: "الرئيسية", stats: "الإحصائيات", tasks: "المهام", sessions: "سجل الجلسات", quotes: "العبارات", widget: "النافذة العائمة والشخصية", settings: "الإعدادات" };
let page = "home";
let statsRange = 30;
let selDay = dayKey(new Date());
let sessionDays = 14;
let brand, heroNq;

/* ============================================================ boot */
async function init() {
  lockdown();
  await Store.load();
  applyAppTheme(Store.settings);
  brand = new Nuqta("#brandChar", { style: Store.settings.cStyle });
  EyeTracker.start();
  await Quotes.load().catch(() => { });
  renderAll();
  await invoke("reveal");

  setInterval(liveTick, 1000);
  listen("changed", async () => { await Store.load(); renderLive(); });
  listen("settings", e => {
    Store.settings = withDefaults(e.payload); DIGITS = Store.settings.digits;
    applyAppTheme(Store.settings);
    for (const n of Nuqta.all) if (!n.fixedStyle) n.setStyle(Store.settings.cStyle);
    Quotes.filter();
  });
  listen("quotes-changed", async () => { await Quotes.load(); if (page === "quotes") renderQuotes(); });
  listen("navigate", e => go(e.payload));
  listen("nuqta-event", e => onEvent(e.payload));

  $("#nav").addEventListener("click", e => { const a = e.target.closest("a"); if (a) go(a.dataset.p); });
  $("#wMin").onclick = () => invoke("win_action", { action: "minimize" });
  $("#wMax").onclick = () => invoke("win_action", { action: "maximize" });
  $("#wClose").onclick = () => invoke("win_action", { action: "hide" });
  setupTooltip();
  window.addEventListener("resize", debounce(() => { if (page === "stats" || page === "home") renderPage(page); }, 200));
}

function go(p) {
  if (!TITLES[p]) return;
  page = p;
  $$("#nav a").forEach(a => a.classList.toggle("on", a.dataset.p === p));
  $$(".page").forEach(s => s.classList.toggle("on", s.id === "p-" + p));
  $("#pageTitle").textContent = TITLES[p];
  $("#scroll").scrollTop = 0;
  renderPage(p);
}
function renderAll() { renderSide(); renderPage(page); }
function renderPage(p) {
  ({ home: renderHome, stats: renderStats, tasks: renderTasks, sessions: renderSessions, quotes: renderQuotes, widget: renderWidget, settings: renderSettings })[p]();
}
/** Data changed: refresh what depends on data, without wiping forms the user is editing. */
function renderLive() {
  renderSide();
  if (["home", "stats", "tasks", "sessions"].includes(page)) renderPage(page);
}
function liveTick() {
  if (document.hidden) return;
  const a = Store.active();
  const e = fmtClock(Store.elapsed());
  $$("[data-live=elapsed]").forEach(el => (el.textContent = e));
  if (a && !a.paused_at && Date.now() % 60000 < 1000) renderSide();
}

function onEvent(ev) {
  const kinds = { started: "started", stopped: "stopped", goal: "goal", break: "break", paused: "paused", resumed: "resumed", idle: "idle", back: "back" };
  if (!kinds[ev.kind]) return;
  brand.react(ev.kind);
  if (heroNq && heroNq.svg.isConnected) {
    heroNq.react(ev.kind);
    const b = $("#heroBubble");
    const t = ev.task || Store.active()?.task || "";
    const txt = { started: line("started", { t }), stopped: line("stopped", { t, d: fmtDur(ev.ms || 0) }), goal: line("goal"), break: line("break", { m: fmtDur((ev.minutes || 60) * 60000) }) }[ev.kind];
    if (b && txt) { b.textContent = txt; b.hidden = false; clearTimeout(b._t); b._t = setTimeout(() => (b.hidden = true), 7000); }
  }
}

/* ============================================================ helpers */
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove("on"), 2200); }
function setupTooltip() {
  const tip = $("#tip");
  document.addEventListener("mouseover", e => {
    const el = e.target.closest("[data-tip]");
    if (!el) { tip.classList.remove("on"); return; }
    tip.textContent = el.dataset.tip; tip.classList.add("on");
  });
  document.addEventListener("mousemove", e => {
    if (!tip.classList.contains("on")) return;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = e.clientX - w / 2, y = e.clientY - h - 14;
    x = Math.max(8, Math.min(innerWidth - w - 8, x)); if (y < 8) y = e.clientY + 18;
    tip.style.left = x + "px"; tip.style.top = y + "px";
  });
}
function modal(html, onMount) {
  $("#modal").innerHTML = html;
  $("#modalBg").classList.add("on");
  onMount && onMount($("#modal"));
  const f = $("#modal input, #modal select"); f && f.focus();
}
function closeModal() { $("#modalBg").classList.remove("on"); }
$("#modalBg").addEventListener("mousedown", e => { if (e.target.id === "modalBg") closeModal(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeModal(); });
function confirmBox(title, text, okLabel, fn) {
  modal(`<h3>${esc(title)}</h3><p>${text}</p><div class="acts"><button class="btn pri" id="mOk" style="background:var(--bad);box-shadow:none;color:#fff">${esc(okLabel)}</button><button class="btn" id="mNo">إلغاء</button></div>`, m => {
    $("#mOk", m).onclick = () => { closeModal(); fn(); };
    $("#mNo", m).onclick = closeModal;
  });
}
const ICON = {
  play: `<svg viewBox="0 0 24 24"><path d="M16 5.5v13L5.5 12z"/></svg>`,
  pause: `<svg viewBox="0 0 24 24"><rect x="6.5" y="5" width="4" height="14" rx="1.4"/><rect x="13.5" y="5" width="4" height="14" rx="1.4"/></svg>`,
  stop: `<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2.6"/></svg>`,
  edit: `<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>`,
  del: `<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>`,
};
function durOf(s) { return Math.max(0, s.end - s.start - (s.paused || 0)); }
function taskChip(t, cls = "chip") { return `<span class="${cls}" data-t="${esc(t)}"><i style="background:${Store.taskColor(t)}"></i>${esc(t)}</span>`; }
function emptyState(msg) { return `<div class="empty"><div class="char" data-nq></div><div>${msg}</div></div>`; }
function mountChars(root) {
  $$("[data-nq]", root).forEach(el => { const n = new Nuqta(el, { style: el.dataset.nq || Store.settings.cStyle }); if (el.dataset.nq) n.fixedStyle = true; n.setFace("happy"); setTimeout(() => n.setFace("idle"), 1200); });
}

/* ============================================================ sidebar */
function renderSide() {
  const days = Store.byDay();
  const sk = Store.streak(days);
  const a = Store.active();
  $("#sideCard").innerHTML = `
    <small>سلسلة الأيام</small>
    <div class="big">${sk.todayDone ? "🔥" : "<span style='filter:grayscale(1);opacity:.5'>🔥</span>"} ${digits(sk.current)} <small style="font-size:13px;font-weight:400">${sk.current === 1 ? "يوم" : "أيام"}</small></div>
    <small>الأفضل: ${digits(sk.best)} · اليوم ${fmtDur(Store.todayTotal(days), true)}</small>
    ${a ? `<div class="live">${esc(a.task)}${a.paused_at ? " · متوقف" : ""}<b data-live="elapsed">${fmtClock(Store.elapsed())}</b></div>` : ""}`;
}

/* ============================================================ home */
function renderHome() {
  const el = $("#p-home");
  const keep = $("#heroInput")?.value || "";
  const days = Store.byDay();
  const now = new Date(Store.now());
  const tk = dayKey(now);
  const today = days.get(tk) || { total: 0, tasks: new Map(), sessions: [] };
  const sk = Store.streak(days);
  const goal = Store.settings.dailyGoal * 60000;
  const pct = goal ? Math.min(1, today.total / goal) : 0;
  let week = 0, prevWeek = 0;
  for (let i = 0; i < 7; i++) { week += days.get(dayKey(addDays(now, -i)))?.total || 0; prevWeek += days.get(dayKey(addDays(now, -7 - i)))?.total || 0; }
  const wDiff = prevWeek ? Math.round(((week - prevWeek) / prevWeek) * 100) : null;
  const a = Store.active();
  const todaySessions = today.sessions.length;
  const C = 2 * Math.PI * 25;

  el.innerHTML = `
  <div class="card hero">
    <div class="char" id="heroChar"></div>
    <div>
      <h1>${esc(greeting(Store.settings.userName))} 👋</h1>
      <div class="date">${fmtDayLong(tk)}</div>
      ${a ? `
      <div class="session ${a.paused_at ? "paused" : ""}">
        <div>
          <div class="tname"><i style="background:${Store.taskColor(a.task)}"></i>${esc(a.task)}${a.paused_at ? " · متوقف مؤقتاً" : ""}</div>
          <div class="big" data-live="elapsed">${fmtClock(Store.elapsed())}</div>
        </div>
        <div class="acts">
          <button class="btn ${a.paused_at ? "pri" : ""}" id="hPause">${a.paused_at ? ICON.play + "استئناف" : ICON.pause + "إيقاف مؤقت"}</button>
          <button class="btn" id="hStop">${ICON.stop}إنهاء وحفظ</button>
        </div>
      </div>` : `
      <form class="startbar" id="heroForm" autocomplete="off">
        <input class="inp" id="heroInput" maxlength="80" placeholder="على إيش بتشتغل الحين؟" value="${esc(keep)}">
        <button class="btn pri" type="submit">${ICON.play}ابدأ</button>
      </form>
      <div class="chips" id="heroChips">${Store.recentTasks(7).map(t => taskChip(t)).join("")}</div>`}
      <div class="bubble-dash" id="heroBubble" hidden></div>
    </div>
  </div>

  <div class="grid g4 mt">
    <div class="card kpi">
      <svg class="ring" viewBox="0 0 58 58"><circle class="bg" cx="29" cy="29" r="25"/><circle class="fg" cx="29" cy="29" r="25" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct)}"/><text x="29" y="29">${digits(Math.round(pct * 100))}%</text></svg>
      <div class="lbl"><i>⏱</i>اليوم</div>
      <div class="val">${fmtDur(today.total, true)}</div>
      <div class="foot">الهدف ${fmtDur(goal, true)}</div>
    </div>
    <div class="card kpi">
      <div class="lbl"><i>◉</i>جلسات اليوم</div>
      <div class="val">${digits(todaySessions)}</div>
      <div class="foot">${today.tasks.size ? digits(today.tasks.size) + " مهام مختلفة" : "لا توجد جلسات بعد"}</div>
    </div>
    <div class="card kpi">
      <div class="lbl"><i>🔥</i>سلسلة الأيام</div>
      <div class="val">${digits(sk.current)} <span style="font-size:15px;font-weight:500;color:var(--muted)">${sk.current === 1 ? "يوم" : "أيام"}</span></div>
      <div class="foot">${sk.todayDone ? "✓ اليوم محسوب" : `اشتغل ${fmtDur(Store.settings.streakMin * 60000, true)} لتحافظ عليها`} · الأفضل ${digits(sk.best)}</div>
    </div>
    <div class="card kpi">
      <div class="lbl"><i>📅</i>آخر ٧ أيام</div>
      <div class="val">${fmtDur(week, true)}</div>
      <div class="foot">${wDiff === null ? "لا توجد بيانات للأسبوع السابق" : `<span class="${wDiff >= 0 ? "up" : "down"}">${wDiff >= 0 ? "▲" : "▼"} ${digits(Math.abs(wDiff))}%</span> عن الأسبوع السابق`}</div>
    </div>
  </div>

  <div class="card mt">
    <h3>يومك على الخط الزمني <small>${digits(todaySessions)} جلسة</small></h3>
    <div class="timeline" id="tl"></div>
    <div class="tl-axis">${[0, 3, 6, 9, 12, 15, 18, 21, 24].map(h => `<span>${digits(h === 24 ? "24" : pad(h))}</span>`).join("")}</div>
  </div>

  <div class="grid g21 mt">
    <div class="card"><h3>آخر ١٤ يوماً <small>اضغط على يوم لعرض تفاصيله</small></h3><div id="homeBars"></div></div>
    <div class="card"><h3>مهام اليوم</h3><div id="todayTasks"></div></div>
  </div>`;

  heroNq = new Nuqta("#heroChar", { style: Store.settings.cStyle });
  heroNq.onPoke = () => { const b = $("#heroBubble"); b.textContent = a ? line("poke") : line("idleHello"); b.hidden = false; clearTimeout(b._t); b._t = setTimeout(() => (b.hidden = true), 2600); };
  if (a) heroNq.setBase(a.paused_at ? "sleepy" : "idle");

  // timeline
  const ds = startOfDay(now.getTime());
  $("#tl").innerHTML = today.sessions.map(s => {
    const st = Math.max(s.start, ds), en = Math.min(s.end, ds + 86400000);
    const l = ((st - ds) / 864e5) * 100, w = ((en - st) / 864e5) * 100;
    return `<div class="seg-b" style="left:${l}%;width:${w}%;background:${Store.taskColor(s.task)}" data-tip="${esc(s.task)}\n${fmtTime(s.start)} – ${s.live ? "الآن" : fmtTime(s.end)}\n${fmtDur(durOf(s))}"></div>`;
  }).join("") + `<div class="now" style="left:${((Store.now() - ds) / 864e5) * 100}%"></div>`;

  // bars
  const cols = [];
  for (let i = 13; i >= 0; i--) { const k = dayKey(addDays(now, -i)); const d = days.get(k); cols.push({ key: k, label: digits(keyToDate(k).getDate()), total: d?.total || 0, tasks: d?.tasks || new Map() }); }
  barChart($("#homeBars"), cols, { h: 200, goal, onPick: k => { selDay = k; go("stats"); } });

  // today tasks
  const tt = [...today.tasks.entries()].sort((a, b) => b[1] - a[1]);
  $("#todayTasks").innerHTML = tt.length ? tt.map(([t, ms]) => `
    <div style="margin-bottom:14px">
      <div style="display:flex;justify-content:space-between;margin-bottom:6px"><span class="tn"><i style="background:${Store.taskColor(t)}"></i><span>${esc(t)}</span></span><b class="num">${fmtDur(ms, true)}</b></div>
      <div class="share"><div class="b"><div style="width:${(ms / today.total) * 100}%;background:${Store.taskColor(t)}"></div></div><em>${digits(Math.round((ms / today.total) * 100))}%</em></div>
    </div>`).join("") : emptyState("ابدأ أول مهمة لك اليوم ✨");
  mountChars(el);

  // events
  if (a) {
    $("#hPause").onclick = () => invoke("toggle_pause");
    $("#hStop").onclick = () => invoke("stop_task");
  } else {
    $("#heroForm").onsubmit = e => { e.preventDefault(); const v = $("#heroInput").value.trim(); if (v) invoke("start_task", { name: v }); else heroNq.react("sad"); };
    $("#heroChips").onclick = e => { const c = e.target.closest(".chip"); if (c) invoke("start_task", { name: c.dataset.t }); };
  }
}

/* ============================================================ charts */
function niceStep(maxMs) {
  const h = maxMs / 3600000;
  const steps = [0.25, 0.5, 1, 2, 3, 4, 6, 10, 12, 24, 48, 100, 200, 500, 1000];
  for (const s of steps) if (h / s <= 4) return s * 3600000;
  return 2000 * 3600000;
}
function axisLabel(ms) { const h = ms / 3600000; return h < 1 ? digits(Math.round(h * 60) + "د") : digits((Number.isInteger(h) ? h : h.toFixed(1)) + "س"); }

/** Stacked bar chart. cols: [{key,label,total,tasks:Map}]; newest on the left (RTL). */
function barChart(host, cols, opts = {}) {
  const W = Math.max(300, host.clientWidth || 700), H = opts.h || 220;
  const padT = 10, padB = 24, padR = 40, padL = 6;
  const maxV = Math.max(1, opts.goal || 0, ...cols.map(c => c.total));
  const step = niceStep(maxV);
  const top = Math.ceil(maxV / step) * step || step;
  const ch = H - padT - padB, cw = (W - padR - padL) / cols.length;
  const bw = Math.max(3, Math.min(38, cw * .62));
  const y = v => padT + ch - (v / top) * ch;
  let svg = `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  for (let v = 0; v <= top + 1; v += step) {
    svg += `<line class="grid-l" x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}"/><text x="${W - padR + 8}" y="${y(v) + 4}" text-anchor="start">${axisLabel(v)}</text>`;
  }
  const labelEvery = Math.ceil(cols.length / Math.max(4, Math.floor((W - padR) / 46)));
  cols.forEach((c, i) => {
    const xCol = W - padR - (i + 1) * cw;
    const x = xCol + (cw - bw) / 2;
    const tipLines = [c.title || fmtDayLong(c.key), "المجموع: " + fmtDur(c.total, true)];
    let yy = padT + ch;
    const segs = [...c.tasks.entries()].sort((a, b) => b[1] - a[1]);
    let rects = "";
    segs.forEach(([t, ms], j) => {
      const hgt = (ms / top) * ch;
      yy -= hgt;
      const isTop = j === segs.length - 1;
      rects += `<rect x="${x}" y="${yy}" width="${bw}" height="${Math.max(0, hgt - (isTop ? 0 : 1))}" rx="${isTop ? Math.min(5, bw / 3) : 1.5}" fill="${Store.taskColor(t)}"/>`;
      tipLines.push(`${t}: ${fmtDur(ms, true)}`);
    });
    if (!segs.length) rects = `<rect x="${x}" y="${padT + ch - 2}" width="${bw}" height="2" rx="1" fill="var(--line2)"/>`;
    const sel = opts.selected === c.key ? " sel" : "";
    svg += `<g class="col${sel}" data-k="${c.key}" data-tip="${esc(tipLines.join("\n"))}"><rect class="bgcol" x="${xCol}" y="${padT}" width="${cw}" height="${ch}" fill="transparent" rx="6"/>${rects}</g>`;
    if (i % labelEvery === 0 || cols.length <= 16) svg += `<text x="${xCol + cw / 2}" y="${H - 6}" text-anchor="middle">${esc(c.label)}</text>`;
  });
  if (opts.goal && opts.goal <= top) svg += `<line class="goal-l" x1="${padL}" x2="${W - padR}" y1="${y(opts.goal)}" y2="${y(opts.goal)}"><title>الهدف</title></line>`;
  svg += `</svg>`;
  host.innerHTML = svg;
  if (opts.onPick) host.querySelectorAll("g.col").forEach(g => g.addEventListener("click", () => opts.onPick(g.dataset.k)));
}

function simpleBars(host, values, labels, tips, color = "var(--accent)") {
  const W = Math.max(260, host.clientWidth || 400), H = 150, padB = 20, padT = 6;
  const max = Math.max(1, ...values);
  const cw = W / values.length, bw = Math.max(3, cw * .64);
  let svg = `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  values.forEach((v, i) => {
    const h = (v / max) * (H - padB - padT);
    const x = W - (i + 1) * cw + (cw - bw) / 2;
    svg += `<rect class="bar" x="${x}" y="${H - padB - h}" width="${bw}" height="${Math.max(h, 1.5)}" rx="${Math.min(4, bw / 3)}" fill="${color}" opacity="${.35 + .65 * (v / max)}" data-tip="${esc(tips[i])}"/>`;
    if (labels[i]) svg += `<text x="${x + bw / 2}" y="${H - 5}" text-anchor="middle">${labels[i]}</text>`;
  });
  host.innerHTML = svg + "</svg>";
}

/* ============================================================ stats */
function rangeKeys(days) {
  const now = new Date(Store.now());
  let n = statsRange;
  if (statsRange === "all") {
    const keys = [...days.keys()].sort();
    const first = keys.length ? keyToDate(keys[0]) : now;
    n = Math.max(1, Math.round((startOfDay(now.getTime()) - first.getTime()) / 864e5) + 1);
  }
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(dayKey(addDays(now, -i)));
  return out;
}
function renderStats() {
  const el = $("#p-stats");
  const days = Store.byDay();
  const keys = rangeKeys(days);
  const inRange = keys.map(k => ({ key: k, ...(days.get(k) || { total: 0, tasks: new Map(), sessions: [] }) }));
  const total = inRange.reduce((s, d) => s + d.total, 0);
  const activeDays = inRange.filter(d => d.total > 0).length;
  const sessSet = new Set(); inRange.forEach(d => d.sessions.forEach(s => sessSet.add(s)));
  const sessions = [...sessSet];
  const longest = sessions.reduce((m, s) => Math.max(m, durOf(s)), 0);
  const best = inRange.reduce((b, d) => (d.total > (b?.total || 0) ? d : b), null);
  const taskTotals = new Map(), taskSess = new Map(), taskLast = new Map();
  inRange.forEach(d => d.tasks.forEach((ms, t) => taskTotals.set(t, (taskTotals.get(t) || 0) + ms)));
  sessions.forEach(s => { taskSess.set(s.task, (taskSess.get(s.task) || 0) + 1); taskLast.set(s.task, Math.max(taskLast.get(s.task) || 0, s.end)); });
  const sk = Store.streak(days);
  const allTotal = [...days.values()].reduce((s, d) => s + d.total, 0);

  const ranges = [[7, "٧ أيام"], [30, "٣٠ يوماً"], [90, "٩٠ يوماً"], [365, "سنة"], ["all", "الكل"]];
  el.innerHTML = `
  <div class="ph-row">
    <div><h1 class="ph">الإحصائيات</h1><div class="ph-sub">كل وقتك، مرتّب وواضح. المجموع الكلي منذ البداية: <b>${fmtDur(allTotal, true)}</b></div></div>
    <div class="seg" id="rangeSeg">${ranges.map(([v, l]) => `<button data-v="${v}" class="${String(v) === String(statsRange) ? "on" : ""}">${l}</button>`).join("")}</div>
  </div>
  <div class="grid g4">
    ${kpi("⏱", "إجمالي الوقت", fmtDur(total, true), `${digits(activeDays)} يوم نشط من ${digits(keys.length)}`)}
    ${kpi("📈", "المتوسط اليومي", fmtDur(activeDays ? total / activeDays : 0, true), `على كل الأيام: ${fmtDur(total / keys.length, true)}`)}
    ${kpi("◉", "الجلسات", digits(sessions.length), `متوسط الجلسة ${fmtDur(sessions.length ? sessions.reduce((s, x) => s + durOf(x), 0) / sessions.length : 0, true)} · الأطول ${fmtDur(longest, true)}`)}
    ${kpi("🏆", "أفضل يوم", best && best.total ? fmtDur(best.total, true) : "—", best && best.total ? fmtDayLong(best.key) : "لا يوجد بعد")}
  </div>

  <div class="card mt">
    <h3>الوقت اليومي <small>${statsRange === "all" || statsRange >= 365 ? "مجمّع حسب الشهر" : "اضغط على عمود لعرض اليوم"}</small></h3>
    <div id="mainChart"></div>
    <div class="legend">${[...taskTotals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t]) => `<span><i style="background:${Store.taskColor(t)}"></i>${esc(t)}</span>`).join("")}</div>
  </div>

  <div class="grid g21 mt">
    <div class="card" id="dayCard"></div>
    <div class="card">
      <h3>سلسلة الأيام</h3>
      <div style="display:flex;gap:26px;align-items:flex-end">
        <div><div class="kpi"><div class="val" style="margin:0;font-size:38px">🔥 ${digits(sk.current)}</div></div><div class="muted">السلسلة الحالية</div></div>
        <div><div class="val" style="font-size:24px;font-weight:700">${digits(sk.best)}</div><div class="muted">أطول سلسلة</div></div>
      </div>
      <div class="note mt">يُحسب اليوم ضمن السلسلة إذا اشتغلت فيه ${fmtDur(Store.settings.streakMin * 60000, true)} على الأقل. يمكنك تغيير ذلك من الإعدادات.</div>
    </div>
  </div>

  <div class="card mt">
    <h3>خريطة النشاط <small>آخر ١٢ شهراً</small></h3>
    <div class="heat" id="heat"></div>
    <div class="heat-legend"><span>أقل</span><div style="background:var(--line)"></div><div class="l1" style="background:color-mix(in srgb,var(--accent) 28%,transparent)"></div><div style="background:color-mix(in srgb,var(--accent) 50%,transparent)"></div><div style="background:color-mix(in srgb,var(--accent) 75%,transparent)"></div><div style="background:var(--accent)"></div><span>أكثر</span></div>
  </div>

  <div class="grid g2 mt">
    <div class="card"><h3>حسب ساعة اليوم <small>متى تكون في أفضل تركيز</small></h3><div id="hourChart"></div></div>
    <div class="card"><h3>حسب أيام الأسبوع</h3><div id="wdChart"></div></div>
  </div>

  <div class="card mt">
    <h3>حسب المهمة <small>${digits(taskTotals.size)} مهمة في هذه الفترة</small></h3>
    <div class="trow head"><span>المهمة</span><span>النسبة</span><span>الوقت</span><span>الجلسات</span><span>متوسط الجلسة</span></div>
    ${[...taskTotals.entries()].sort((a, b) => b[1] - a[1]).map(([t, ms]) => `
      <div class="trow">
        <span class="tn"><i style="background:${Store.taskColor(t)}"></i><span>${esc(t)}</span></span>
        <span class="share"><span class="b"><div style="width:${(ms / total) * 100}%;background:${Store.taskColor(t)}"></div></span><em>${digits(Math.round((ms / total) * 100))}%</em></span>
        <span class="num"><b>${fmtDur(ms, true)}</b></span>
        <span class="num">${digits(taskSess.get(t) || 0)}</span>
        <span class="num muted">${fmtDur(ms / Math.max(1, taskSess.get(t) || 1), true)}</span>
      </div>`).join("") || emptyState("لا توجد بيانات في هذه الفترة")}
  </div>`;

  $("#rangeSeg").onclick = e => { const b = e.target.closest("button"); if (!b) return; statsRange = b.dataset.v === "all" ? "all" : Number(b.dataset.v); renderStats(); };

  // main chart
  const goal = Store.settings.dailyGoal * 60000;
  if (statsRange === "all" || statsRange >= 365) {
    const months = new Map();
    inRange.forEach(d => {
      const mk = d.key.slice(0, 7);
      let m = months.get(mk); if (!m) { m = { key: mk + "-01", label: MONTHS[Number(mk.slice(5)) - 1].slice(0, 3), title: `${MONTHS[Number(mk.slice(5)) - 1]} ${digits(mk.slice(0, 4))}`, total: 0, tasks: new Map() }; months.set(mk, m); }
      m.total += d.total; d.tasks.forEach((ms, t) => m.tasks.set(t, (m.tasks.get(t) || 0) + ms));
    });
    barChart($("#mainChart"), [...months.values()], { h: 240 });
  } else {
    barChart($("#mainChart"), inRange.map(d => ({ key: d.key, label: fmtDayShort(d.key), total: d.total, tasks: d.tasks })), { h: 240, goal, selected: selDay, onPick: k => { selDay = k; renderDay(days); markSel(); } });
  }
  renderDay(days);
  renderHeat(days);

  // hours & weekdays over the range
  const hours = new Array(24).fill(0), wd = new Array(7).fill(0);
  const rStart = keyToDate(keys[0]).getTime();
  for (const s of sessions) {
    const dur = durOf(s), span = Math.max(1, s.end - s.start);
    let cur = Math.max(s.start, rStart);
    while (cur < s.end) {
      const d = new Date(cur);
      const nextH = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1).getTime();
      const segEnd = Math.min(nextH, s.end);
      const part = dur * ((segEnd - cur) / span);
      hours[d.getHours()] += part; wd[d.getDay()] += part;
      cur = segEnd;
    }
  }
  simpleBars($("#hourChart"), hours, hours.map((_, i) => (i % 3 === 0 ? digits(i) : "")), hours.map((v, i) => `${digits(pad(i))}:00 – ${digits(pad((i + 1) % 24))}:00\n${fmtDur(v, true)}`));
  const order = [6, 0, 1, 2, 3, 4, 5];
  simpleBars($("#wdChart"), order.map(i => wd[i]), order.map(i => DAY_NAMES[i].replace("ال", "").slice(0, 3)), order.map(i => `${DAY_NAMES[i]}\n${fmtDur(wd[i], true)}`), "var(--accent)");
  mountChars(el);
}
function kpi(icon, label, val, foot) {
  return `<div class="card kpi"><div class="lbl"><i>${icon}</i>${label}</div><div class="val">${val}</div><div class="foot">${foot}</div></div>`;
}
function markSel() { $$("#mainChart g.col").forEach(g => g.classList.toggle("sel", g.dataset.k === selDay)); }

function renderDay(days) {
  const d = days.get(selDay) || { total: 0, tasks: new Map(), sessions: [] };
  const ss = d.sessions.slice().sort((a, b) => a.start - b.start);
  const tt = [...d.tasks.entries()].sort((a, b) => b[1] - a[1]);
  const goal = Store.settings.dailyGoal * 60000;
  $("#dayCard").innerHTML = `
    <h3><span>تفاصيل يوم</span>
      <span style="display:flex;gap:6px;align-items:center">
        <button class="ibtn" id="dPrev" data-tip="اليوم السابق"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></button>
        <input type="date" class="inp" id="dPick" value="${selDay}" style="height:34px;font-size:13px">
        <button class="ibtn" id="dNext" data-tip="اليوم التالي"><svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg></button>
      </span></h3>
    <div style="display:flex;gap:28px;flex-wrap:wrap;margin-bottom:14px">
      <div><div class="muted" style="font-size:12.5px">${fmtDayLong(selDay)}</div><div style="font-size:28px;font-weight:700">${fmtDur(d.total, true)}</div></div>
      <div><div class="muted" style="font-size:12.5px">الجلسات</div><div style="font-size:22px;font-weight:600">${digits(ss.length)}</div></div>
      <div><div class="muted" style="font-size:12.5px">من الهدف</div><div style="font-size:22px;font-weight:600">${digits(goal ? Math.round((d.total / goal) * 100) : 0)}%</div></div>
      ${ss.length ? `<div><div class="muted" style="font-size:12.5px">من – إلى</div><div style="font-size:15px;font-weight:600;margin-top:5px">${fmtTime(ss[0].start)} – ${ss[ss.length - 1].live ? "الآن" : fmtTime(ss[ss.length - 1].end)}</div></div>` : ""}
    </div>
    ${tt.map(([t, ms]) => `<div class="share" style="margin-bottom:8px"><span class="tn" style="width:150px"><i style="background:${Store.taskColor(t)}"></i><span>${esc(t)}</span></span><span class="b"><div style="width:${(ms / d.total) * 100}%;background:${Store.taskColor(t)}"></div></span><b class="num" style="width:74px;text-align:left">${fmtDur(ms, true)}</b></div>`).join("")}
    <div style="margin-top:12px">${ss.map(s => `<div class="srow ${s.live ? "live" : ""}" style="padding:8px 10px"><span class="tn"><i style="background:${Store.taskColor(s.task)}"></i><span>${esc(s.task)}</span></span><span class="tm">${fmtTime(s.start)} – ${s.live ? "الآن" : fmtTime(s.end)}</span><span></span><span class="du">${fmtDur(durOf(s), true)}</span></div>`).join("") || `<div class="muted" style="padding:10px 0">لا توجد جلسات في هذا اليوم.</div>`}</div>`;
  const shift = n => { selDay = dayKey(addDays(keyToDate(selDay), n)); renderDay(days); markSel(); };
  $("#dPrev").onclick = () => shift(-1);
  $("#dNext").onclick = () => shift(1);
  $("#dPick").onchange = e => { if (e.target.value) { selDay = e.target.value; renderDay(days); markSel(); } };
}

function renderHeat(days) {
  const now = new Date(Store.now());
  const end = startOfDay(now.getTime());
  let start = addDays(new Date(end), -364);
  const off = (start.getDay() - 6 + 7) % 7; // weeks start on Saturday
  start = addDays(start, -off);
  const goal = Store.settings.dailyGoal * 60000;
  const max = Math.max(1, ...[...days.values()].map(d => d.total));
  const ref = goal || max;
  let html = "";
  for (let d = new Date(start); d.getTime() <= end; d = addDays(d, 1)) {
    const k = dayKey(d), v = days.get(k)?.total || 0;
    const lv = !v ? "" : v < ref * .25 ? "l1" : v < ref * .5 ? "l2" : v < ref ? "l3" : "l4";
    html += `<div class="${lv}" data-k="${k}" data-tip="${esc(fmtDayLong(k))}\n${v ? fmtDur(v, true) : "لا نشاط"}"></div>`;
  }
  $("#heat").innerHTML = html;
  $("#heat").onclick = e => { const c = e.target.closest("[data-k]"); if (!c) return; selDay = c.dataset.k; renderDay(days); markSel(); $("#dayCard").scrollIntoView({ behavior: "smooth", block: "center" }); };
}

/* ============================================================ tasks */
function renderTasks() {
  const el = $("#p-tasks");
  const days = Store.byDay();
  const all = Store.allSessions();
  const now = new Date(Store.now());
  const tk = dayKey(now);
  const a = Store.active();
  const info = Store.data.tasks.map(t => {
    const ss = all.filter(s => s.task === t.name);
    const total = ss.reduce((x, s) => x + durOf(s), 0);
    const last = ss.reduce((m, s) => Math.max(m, s.end), 0);
    const spark = []; for (let i = 13; i >= 0; i--) spark.push(days.get(dayKey(addDays(now, -i)))?.tasks.get(t.name) || 0);
    return { ...t, total, count: ss.length, last, today: days.get(tk)?.tasks.get(t.name) || 0, spark };
  }).sort((x, y) => y.last - x.last);

  el.innerHTML = `
  <div class="ph-row">
    <div><h1 class="ph">المهام</h1><div class="ph-sub">كل مهمة تجمع جلساتها. غيّر اللون أو الاسم، أو ادمج مهمتين بإعطائهما نفس الاسم.</div></div>
    <form id="newTask" style="display:flex;gap:8px" autocomplete="off"><input class="inp" id="ntName" placeholder="مهمة جديدة…" maxlength="80"><button class="btn pri">${ICON.play}ابدأ</button></form>
  </div>
  ${info.length ? `<div class="tasks">${info.map(t => `
    <div class="card tcard ${a && a.task === t.name ? "live" : ""}" data-t="${esc(t.name)}">
      <div class="top">
        <div class="clr" style="background:${t.color}" data-tip="تغيير اللون"><input type="color" value="${t.color.slice(0, 7)}" data-act="color"></div>
        <div class="nm" title="${esc(t.name)}">${esc(t.name)}</div>
      </div>
      <div class="tot">${fmtDur(t.total, true)}</div>
      <div class="meta"><span>اليوم ${fmtDur(t.today, true)}</span><span>${digits(t.count)} جلسة</span><span>${t.last ? "آخر عمل " + fmtDayShort(dayKey(t.last)) : "لم تبدأ بعد"}</span></div>
      <svg class="spark chart" viewBox="0 0 140 34" preserveAspectRatio="none" width="100%">${sparkBars(t.spark, t.color)}</svg>
      <div class="acts">
        ${a && a.task === t.name ? `<button class="btn sm" data-act="pause">${a.paused_at ? ICON.play + "استئناف" : ICON.pause + "إيقاف"}</button>` : `<button class="btn sm pri" data-act="start">${ICON.play}ابدأ</button>`}
        <button class="btn sm" data-act="rename">${ICON.edit.replace("<svg", '<svg style="fill:none;stroke:currentColor;stroke-width:2"')}تعديل الاسم</button>
        <button class="btn sm danger" data-act="delete" style="margin-inline-start:auto">${ICON.del.replace("<svg", '<svg style="fill:none;stroke:currentColor;stroke-width:2"')}</button>
      </div>
    </div>`).join("")}</div>` : `<div class="card">${emptyState("لا توجد مهام بعد. اكتب اسم مهمة وابدأ!")}</div>`}`;

  $("#newTask").onsubmit = e => { e.preventDefault(); const v = $("#ntName").value.trim(); if (v) invoke("start_task", { name: v }); };
  el.querySelectorAll(".tcard").forEach(c => {
    const name = c.dataset.t;
    c.addEventListener("click", e => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (act === "start") invoke("start_task", { name });
      if (act === "pause") invoke("toggle_pause");
      if (act === "rename") modal(`<h3>تعديل اسم المهمة</h3><p>إذا كتبت اسم مهمة موجودة سيتم دمج الجلسات فيها.</p><input class="inp" id="rn" value="${esc(name)}" maxlength="80"><div class="acts"><button class="btn pri" id="mOk">حفظ</button><button class="btn" id="mNo">إلغاء</button></div>`, m => {
        const save = () => { const v = $("#rn", m).value.trim(); if (v && v !== name) invoke("rename_task", { old: name, new: v }); closeModal(); };
        $("#mOk", m).onclick = save; $("#rn", m).onkeydown = e => { if (e.key === "Enter") save(); }; $("#mNo", m).onclick = closeModal;
      });
      if (act === "delete") confirmBox("حذف المهمة؟", `سيتم حذف «${esc(name)}» وجميع جلساتها نهائياً. لا يمكن التراجع.`, "حذف", () => invoke("delete_task", { name }));
    });
    c.querySelector("input[type=color]").addEventListener("change", e => invoke("set_task_color", { name, color: e.target.value }));
  });
  mountChars(el);
}
function sparkBars(vals, color) {
  const max = Math.max(1, ...vals), n = vals.length, cw = 140 / n;
  return vals.map((v, i) => { const h = Math.max(1.5, (v / max) * 32); return `<rect x="${140 - (i + 1) * cw + 1}" y="${34 - h}" width="${cw - 2}" height="${h}" rx="1.5" fill="${color}" opacity="${v ? .9 : .18}"/>`; }).join("");
}

/* ============================================================ sessions */
function renderSessions() {
  const el = $("#p-sessions");
  const all = Store.allSessions().sort((a, b) => b.start - a.start);
  const groups = new Map();
  for (const s of all) { const k = dayKey(s.start); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); }
  const keys = [...groups.keys()];
  const shown = keys.slice(0, sessionDays);
  el.innerHTML = `
  <div class="ph-row">
    <div><h1 class="ph">سجل الجلسات</h1><div class="ph-sub">${digits(all.length)} جلسة مسجّلة. مرّر على الجلسة لتعديلها أو حذفها.</div></div>
    <button class="btn" id="addSess">＋ إضافة جلسة يدوياً</button>
  </div>
  <div class="card">
  ${shown.length ? shown.map(k => {
    const ss = groups.get(k);
    const tot = ss.reduce((x, s) => x + durOf(s), 0);
    return `<div class="day-group"><div class="day-head"><b>${fmtDayLong(k)}</b><span>${digits(ss.length)} جلسة · ${fmtDur(tot, true)}</span></div>
      ${ss.map(s => `<div class="srow ${s.live ? "live" : ""}" data-id="${s.id}">
        <span class="tn"><i style="background:${Store.taskColor(s.task)}"></i><span>${esc(s.task)}</span></span>
        <span class="tm">${fmtTime(s.start)} – ${s.live ? "الآن" : fmtTime(s.end)}${s.paused > 60000 ? ` · توقف ${fmtDur(s.paused, true)}` : ""}</span>
        <span class="du">${s.live ? `<span data-live="elapsed">${fmtClock(Store.elapsed())}</span>` : fmtDur(durOf(s), true)}</span>
        <span class="acts">${s.live ? "" : `<button class="ibtn" data-act="edit" data-tip="تعديل">${ICON.edit}</button><button class="ibtn del" data-act="del" data-tip="حذف">${ICON.del}</button>`}</span>
      </div>`).join("")}</div>`;
  }).join("") : emptyState("لا توجد جلسات بعد")}
  ${keys.length > sessionDays ? `<div style="text-align:center"><button class="btn" id="more">عرض المزيد</button></div>` : ""}
  </div>`;
  mountChars(el);
  $("#addSess").onclick = () => sessionModal(null);
  $("#more") && ($("#more").onclick = () => { sessionDays += 14; renderSessions(); });
  el.querySelectorAll(".srow[data-id]").forEach(r => r.addEventListener("click", e => {
    const act = e.target.closest("[data-act]")?.dataset.act; if (!act) return;
    const s = Store.data.sessions.find(x => x.id === Number(r.dataset.id)); if (!s) return;
    if (act === "del") confirmBox("حذف الجلسة؟", `${esc(s.task)} · ${fmtDur(durOf(s), true)} · ${fmtDayLong(dayKey(s.start))}`, "حذف", () => invoke("delete_session", { id: s.id }));
    if (act === "edit") sessionModal(s);
  }));
}
function hm(ts) { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function sessionModal(s) {
  const now = Store.now();
  const start = s ? s.start : now - 3600000, end = s ? s.end : now;
  modal(`<h3>${s ? "تعديل الجلسة" : "إضافة جلسة يدوياً"}</h3>
    <label>المهمة</label><input class="inp" id="sT" list="taskList" value="${esc(s ? s.task : Store.recentTasks(1)[0] || "")}" maxlength="80">
    <datalist id="taskList">${Store.data.tasks.map(t => `<option value="${esc(t.name)}">`).join("")}</datalist>
    <label>التاريخ</label><input class="inp" type="date" id="sD" value="${dayKey(start)}">
    <div class="row2"><div><label>من</label><input class="inp" type="time" id="sA" value="${hm(start)}"></div><div><label>إلى</label><input class="inp" type="time" id="sB" value="${hm(end)}"></div></div>
    <div class="acts"><button class="btn pri" id="mOk">حفظ</button><button class="btn" id="mNo">إلغاء</button></div>`, m => {
    $("#mNo", m).onclick = closeModal;
    $("#mOk", m).onclick = async () => {
      const task = $("#sT", m).value.trim();
      const [y, mo, d] = $("#sD", m).value.split("-").map(Number);
      const [ah, am] = $("#sA", m).value.split(":").map(Number);
      const [bh, bm] = $("#sB", m).value.split(":").map(Number);
      if (!task || !y || isNaN(ah) || isNaN(bh)) return toast("أكمل الحقول");
      const a = new Date(y, mo - 1, d, ah, am).getTime();
      let b = new Date(y, mo - 1, d, bh, bm).getTime();
      if (b <= a) b += 864e5; // crosses midnight
      try {
        if (s) await invoke("update_session", { id: s.id, task, start: a, end: b });
        else await invoke("add_session", { task, start: a, end: b });
        closeModal(); toast("تم الحفظ ✓");
      } catch { toast("وقت غير صالح"); }
    };
  });
}

/* ============================================================ settings builders */
function F(label, hint, ctl) { return `<div class="field"><div class="lab"><b>${label}</b>${hint ? `<small>${hint}</small>` : ""}</div><div class="ctl">${ctl}</div></div>`; }
function tog(k) { return `<label class="tog"><input type="checkbox" data-k="${k}" ${Store.settings[k] ? "checked" : ""}><span></span></label>`; }
function rng(k, min, max, step, fmt) {
  const v = Store.settings[k];
  return `<div class="range"><input type="range" data-k="${k}" data-fmt="${fmt}" min="${min}" max="${max}" step="${step}" value="${v}" style="--p:${((v - min) / (max - min)) * 100}%"><output>${fmtVal(fmt, v)}</output></div>`;
}
function fmtVal(fmt, v) {
  v = Number(v);
  switch (fmt) {
    case "pct": return digits(Math.round(v * 100) + "%");
    case "x": return digits(v.toFixed(2).replace(/0$/, "") + "×");
    case "px": return digits(v + "px");
    case "min": return v ? fmtDur(v * 60000, true) : "إيقاف";
    case "sec": return digits(v + " ث");
    default: return digits(v);
  }
}
function sel(k, opts) { return `<select class="inp" data-k="${k}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(Store.settings[k]) === String(v) ? "selected" : ""} style="font-family:'${esc(String(v).startsWith("file:") ? "" : v)}'">${esc(l)}</option>`).join("")}</select>`; }
function seg(k, opts) { return `<div class="seg" data-seg="${k}">${opts.map(([v, l]) => `<button data-v="${esc(v)}" class="${String(Store.settings[k]) === String(v) ? "on" : ""}">${l}</button>`).join("")}</div>`; }
function swatches(k, colors) {
  const cur = Store.settings[k];
  return `<div class="swatches" data-sw="${k}">${colors.map(c => `<span class="sw ${c.toLowerCase() === String(cur).toLowerCase() ? "on" : ""}" data-v="${c}" style="background:${c}"></span>`).join("")}<input type="color" data-k="${k}" value="${cur}" data-tip="لون مخصص"></div>`;
}
const saveDebounced = (() => { const pend = {}; const flush = debounce(() => { const p = { ...pend }; for (const k in pend) delete pend[k]; Store.saveSettings(p); }, 140); return patch => { Object.assign(pend, patch); Object.assign(Store.settings, patch); flush(); }; })();

function bindSettings(root, onChange) {
  root.querySelectorAll("[data-k]").forEach(inp => {
    const k = inp.dataset.k;
    const handler = () => {
      let v;
      if (inp.type === "checkbox") v = inp.checked;
      else if (inp.type === "range" || inp.type === "number") v = Number(inp.value);
      else v = inp.value;
      if (inp.type === "range") {
        inp.style.setProperty("--p", ((inp.value - inp.min) / (inp.max - inp.min)) * 100 + "%");
        inp.nextElementSibling.textContent = fmtVal(inp.dataset.fmt, v);
      }
      if (inp.type === "color") inp.closest(".swatches")?.querySelectorAll(".sw").forEach(s => s.classList.remove("on"));
      saveDebounced({ [k]: v });
      onChange && onChange(k, v);
    };
    inp.addEventListener(inp.type === "range" || inp.type === "color" ? "input" : "change", handler);
  });
  root.querySelectorAll("[data-seg]").forEach(sg => sg.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    sg.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
    const v = isNaN(Number(b.dataset.v)) || b.dataset.v === "" ? b.dataset.v : Number(b.dataset.v);
    saveDebounced({ [sg.dataset.seg]: v });
    onChange && onChange(sg.dataset.seg, v);
  }));
  root.querySelectorAll("[data-sw]").forEach(sw => sw.addEventListener("click", e => {
    const s = e.target.closest(".sw"); if (!s) return;
    sw.querySelectorAll(".sw").forEach(x => x.classList.toggle("on", x === s));
    sw.querySelector("input[type=color]").value = s.dataset.v;
    saveDebounced({ [sw.dataset.sw]: s.dataset.v });
    onChange && onChange(sw.dataset.sw, s.dataset.v);
  }));
}

/* ============================================================ widget customization */
const W_THEMES = [
  ["obsidian", "زجاج داكن", "rgba(20,21,28,.95)", "#fff", "rgba(255,255,255,.12)"],
  ["frost", "زجاج فاتح", "#F5F6FA", "#151722", "rgba(0,0,0,.08)"],
  ["gold", "فاخر ذهبي", "linear-gradient(150deg,#1d1a14,#070707)", "#F2D48A", "linear-gradient(90deg,#F6D98A,#9A6B12)"],
  ["pastel", "كيوت باستيل", "linear-gradient(135deg,#FFE2EE,#E4DEFF)", "#4B2E4A", "rgba(255,126,168,.5)"],
  ["neon", "نيون ليلي", "#070916", "#7DF3FF", "rgba(125,243,255,.45)"],
  ["aurora", "أورورا", "linear-gradient(135deg,#281E5A,#0C3C50 60%,#461446)", "#fff", "rgba(255,255,255,.2)"],
  ["minimal", "شفاف بسيط", "repeating-conic-gradient(#2a2b33 0 25%, #1c1d24 0 50%) 0 0/14px 14px", "#fff", "rgba(255,255,255,.15)"],
];
const ACCENTS = ["#8B9CFF", "#7FD8BE", "#F7A8C4", "#FFC66D", "#6FD3F5", "#B49CFF", "#FF9F7A", "#A6E36F", "#F4F4F6"];
const UI_FONTS = ["Segoe UI Variable Display", "Segoe UI", "Bahnschrift", "Tahoma", "Sakkal Majalla", "Traditional Arabic", "Simplified Arabic", "Arial", "Calibri", "Georgia", "Cascadia Code", "Segoe Print"];
const TIMER_FONTS = ["Bahnschrift", "Segoe UI Variable Display", "Segoe UI Light", "Cascadia Code", "Consolas", "Georgia", "Arial Black", "Calibri Light"];

async function renderWidget() {
  const el = $("#p-widget");
  const s = Store.settings;
  let custom = [];
  try { custom = await invoke("list_fonts"); } catch { }
  const fontOpts = UI_FONTS.map(f => [f, f]).concat(custom.map(f => ["file:" + f, "📁 " + f]));
  const tb = Store.data.ui.taskbar_mode;
  el.innerHTML = `
  <div class="ph-row"><div><h1 class="ph">النافذة العائمة والشخصية</h1><div class="ph-sub">كل تغيير يظهر مباشرة على النافذة العائمة. اسحبها من أي مكان فارغ لتحريكها.</div></div>
    <div style="display:flex;gap:8px"><button class="btn" id="tbBtn">${tb ? "⬆ إرجاعها للشاشة" : "⬇ تصغيرها فوق الساعة"}</button><button class="btn" id="showW">إظهار النافذة</button></div></div>

  <div class="card"><h3>نمط العرض <small>أو اضغط بزر الفأرة الأيمن على النافذة ← «تبديل نمط العرض»</small></h3>
    <div class="seg" id="presets">${Object.entries(W_PRESETS).map(([k, p]) => `<button data-v="${k}" class="${presetOf(s) === k ? "on" : ""}">${p.label}</button>`).join("")}${presetOf(s) === "custom" ? '<button class="on" disabled>مخصّص</button>' : ""}</div>
    <div class="mt">
      ${F("الحجم العام", "صغّر أو كبّر النافذة كلها", rng("wScale", .6, 1.6, .05, "x"))}
      ${F("العرض", "", rng("wWidth", 240, 560, 10, "px"))}
    </div></div>

  <div class="card mt"><h3>النمط</h3>
    <div class="themes" id="themes">${W_THEMES.map(([k, l, bg, fg, br]) => `<div class="theme ${s.wTheme === k ? "on" : ""}" data-v="${k}" style="background:${bg};color:${fg}"><span class="mini" style="background:${br}"></span>${l}</div>`).join("")}</div>
    <div class="mt">
      ${F("لون التمييز", "يُستخدم في الأزرار وشريط الهدف (الأنماط الذهبي والنيون والباستيل لها ألوانها الخاصة)", swatches("wAccent", ACCENTS))}
      ${F("الشفافية", "شفافية خلفية النافذة", rng("wOpacity", .15, 1, .01, "pct"))}
      ${F("استدارة الحواف", "", rng("wRadius", 6, 36, 1, "px"))}
      ${F("الظل والتوهج", "", tog("wGlow"))}
    </div></div>

  <div class="grid g2 mt">
    <div class="card"><h3>الحجم والتخطيط</h3>
      ${F("التخطيط", "", seg("wLayout", [["mini", "صغير"], ["compact", "مضغوط"], ["standard", "قياسي"], ["expanded", "موسّع"]]))}
      ${F("حجم الخط", "", rng("wFontScale", .8, 1.4, .05, "x"))}
    </div>
    <div class="card"><h3>الخطوط</h3>
      ${F("خط الواجهة", "ضع ملفات خطوط في مجلد الخطوط لتظهر هنا", sel("wFont", fontOpts))}
      ${F("خط العدّاد", "", sel("wTimerFont", TIMER_FONTS.map(f => [f, f])))}
      ${F("مجلد الخطوط", "ttf / otf / woff2", `<button class="btn sm" id="openFonts">فتح المجلد</button>`)}
    </div>
  </div>

  <div class="grid g2 mt">
    <div class="card"><h3>المحتوى</h3>
      ${F("إظهار الشخصية", "", tog("wShowChar"))}
      ${F("إظهار شريط اليوم", "مجموع اليوم، الهدف، السلسلة", tog("wShowStats"))}
      ${F("إظهار العبارات", "يمكنك اختيار الأقسام من صفحة العبارات", tog("wShowQuote"))}
      ${F("أزرار التحكم", "", seg("wControls", [["hover", "عند المرور"], ["always", "دائماً"]]))}
    </div>
    <div class="card"><h3>المكان والسلوك</h3>
      ${F("المكان", "اختر زاوية، أو اسحبها بحرية", `<div class="posgrid" id="posgrid">${[["tl", "أعلى اليسار"], ["tc", "أعلى الوسط"], ["tr", "أعلى اليمين"], ["bl", "أسفل اليسار"], ["free", "حر"], ["br", "أسفل اليمين"]].map(([v, l]) => `<button data-v="${v}" data-tip="${l}" class="${s.wPosition === v ? "on" : ""}" ${v === "free" ? 'style="font-size:10px"' : ""}>${v === "free" ? "حر" : ""}</button>`).join("")}</div>`)}
      ${F("فوق كل النوافذ", "تبقى ظاهرة فوق أي تطبيق", tog("alwaysOnTop"))}
      ${F("قفل المكان", "منع السحب بالخطأ", tog("lockPosition"))}
      ${F("تمرير النقرات", "النافذة لا تستقبل الماوس (للعرض فقط). للإلغاء: أيقونة البرنامج بجانب الساعة ← إلغاء تمرير النقرات", tog("clickThrough"))}
      ${F("إظهار النافذة العائمة", "", tog("showWidget"))}
    </div>
  </div>

  <div class="card mt"><h3>الشخصية <small>اضغط عليها في أي مكان لتتفاعل معك</small></h3>
    <div class="chars" id="chars">${Object.entries(NQ_STYLES).map(([k, v]) => `<div class="cstyle ${s.cStyle === k ? "on" : ""}" data-v="${k}"><div class="char" data-nq="${k}"></div>${v.label}</div>`).join("")}</div>
    <div class="mt">
      ${F("اسم الشخصية", "", `<input class="inp" data-k="cName" value="${esc(s.cName)}" maxlength="20" style="width:170px">`)}
      ${F("العيون تتبع الماوس", "حتى خارج النافذة", tog("cFollow"))}
      ${F("التفاعلات والتعابير", "عند بدء مهمة، الإنجازات، التذكير بالراحة…", tog("cReactions"))}
      ${F("الخدود الوردية", "", tog("cBlush"))}
    </div></div>

  <div class="card mt"><h3>العدّاد المصغّر <small>يظهر في زاوية الشاشة فوق الساعة</small></h3>
    ${F("الجهة", "", seg("tbAnchor", [["right", "يمين"], ["left", "يسار"]]))}
    ${F("المسافة من الطرف", "أو اسحب العدّاد أفقياً", rng("tbMargin", 0, 1600, 2, "px"))}
    ${F("الشفافية", "تزداد وضوحاً عند مرور الماوس", rng("tbOpacity", .2, 1, .02, "pct"))}
    ${F("اسم المهمة", "", tog("tbShowTask"))}
    ${F("الشخصية", "", tog("tbShowChar"))}
    ${F("لون النص", "", seg("tbTheme", [["auto", "تلقائي"], ["dark", "فاتح على داكن"], ["light", "داكن على فاتح"]]))}
  </div>`;

  mountChars(el);
  bindSettings(el, (k) => { if (k === "cBlush") for (const n of Nuqta.all) n.setStyle(n.style); });
  $("#presets").onclick = e => { const b = e.target.closest("button[data-v]"); if (!b) return; const { label, ...p } = W_PRESETS[b.dataset.v]; Store.saveSettings(p).then(renderWidget); };
  $("#themes").onclick = e => { const t = e.target.closest(".theme"); if (!t) return; $$("#themes .theme").forEach(x => x.classList.toggle("on", x === t)); saveDebounced({ wTheme: t.dataset.v }); };
  $("#chars").onclick = e => { const c = e.target.closest(".cstyle"); if (!c) return; $$("#chars .cstyle").forEach(x => x.classList.toggle("on", x === c)); saveDebounced({ cStyle: c.dataset.v }); for (const n of Nuqta.all) if (!n.fixedStyle) n.setStyle(c.dataset.v); };
  $("#posgrid").onclick = e => { const b = e.target.closest("button"); if (!b) return; $$("#posgrid button").forEach(x => x.classList.toggle("on", x === b)); saveDebounced({ wPosition: b.dataset.v }); };
  $("#openFonts").onclick = () => invoke("open_path", { what: "fonts" });
  $("#tbBtn").onclick = async () => { await invoke("set_taskbar_mode", { on: !Store.data.ui.taskbar_mode }); await Store.load(); renderWidget(); };
  $("#showW").onclick = async () => { if (!Store.settings.showWidget) await Store.saveSettings({ showWidget: true }); invoke("set_taskbar_mode", { on: false }); };
}

/* ============================================================ quotes */
const AI_PROMPT = `أنشئ لي ملف JSON لتطبيق «نُقطة» بهذا الشكل بالضبط:
{
  "categories": {
    "quran": { "label": "آيات قرآنية", "style": "quran" },
    "cute":  { "label": "لطيفة ومشجّعة" },
    "deep":  { "label": "اقتباسات عميقة" }
  },
  "quotes": [
    { "category": "cute", "text": "النص هنا", "source": "المصدر (اختياري)" }
  ]
}
أريد [عدد] عبارة عن [الموضوع]. يمكنك إضافة أقسام جديدة في categories.
مهم: للآيات القرآنية انسخ النص حرفياً برسم المصحف العثماني من مصدر موثوق (مثل tanzil.net أو quran.com)، واكتب اسم السورة ورقم الآية في source، ولا تكتب أي آية من الذاكرة دون تحقق. انسب الاقتباسات لأصحابها بدقة، وإن كانت النسبة غير مؤكدة فاكتب «يُنسب إلى».
أعد ملف JSON صالحاً فقط بدون أي شرح.`;

async function renderQuotes() {
  const el = $("#p-quotes");
  await Quotes.load().catch(() => { });
  const cats = Quotes.categories();
  const counts = {};
  for (const q of Quotes.file?.quotes || []) counts[q.category] = (counts[q.category] || 0) + 1;
  const selCats = Store.settings.qCats;
  let custom = [];
  try { custom = await invoke("list_fonts"); } catch { }
  const filter = el.dataset.filter || "";
  const shown = (Quotes.file?.quotes || []).filter(q => !filter || q.category === filter);
  el.innerHTML = `
  <div class="ph-row"><div><h1 class="ph">العبارات</h1><div class="ph-sub">ملف خارجي بسيط تقدر تعدّله بنفسك أو تطلب من أي نموذج ذكاء اصطناعي ينشئ واحداً جديداً. التطبيق يقرأ التغييرات تلقائياً.</div></div></div>
  <div class="grid g2">
    <div class="card"><h3>ملف العبارات <small>${digits((Quotes.file?.quotes || []).length)} عبارة</small></h3>
      <div class="path">${esc(Quotes.path)}</div>
      ${Quotes.error ? `<div class="alert">⚠ الملف فيه خطأ ولم يُقرأ، يتم عرض العبارات الافتراضية مؤقتاً:<br><span style="direction:ltr;display:block;text-align:left;font-family:Consolas">${esc(Quotes.error)}</span></div>` : ""}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
        <button class="btn pri" id="qOpen">فتح الملف للتعديل</button>
        <button class="btn" id="qFolder">فتح المجلد</button>
        <button class="btn" id="qReload">إعادة التحميل</button>
        <button class="btn danger" id="qReset">استعادة الافتراضي</button>
      </div>
      <h3 class="mt" style="margin-top:20px">أنشئ ملفاً بالذكاء الاصطناعي</h3>
      <pre class="prompt">${esc(AI_PROMPT)}</pre>
      <button class="btn sm mt" id="qCopy">نسخ الطلب</button>
    </div>
    <div class="card"><h3>ماذا تعرض النافذة العائمة؟</h3>
      <div class="muted" style="font-size:12.5px;margin-bottom:10px">اختر قسماً أو أكثر</div>
      <div class="chips" id="qCats">${Object.entries(cats).map(([k, c]) => `<span class="chip ${!selCats || selCats.includes(k) ? "on" : ""}" data-c="${esc(k)}">${esc(c.label || k)} <span class="muted">${digits(counts[k] || 0)}</span></span>`).join("")}</div>
      <div class="mt">
        ${F("تغيير العبارة كل", "", rng("qInterval", 10, 600, 5, "sec"))}
        ${F("خط الآيات", "الخط الافتراضي يستخدم خطوط المصحف المثبتة إن وجدت (KFGQPC / Amiri Quran) ثم Sakkal Majalla. لأفضل رسم: ضع ملف خط المصحف في مجلد الخطوط واختره هنا.", sel("qQuranFont", [["", "تلقائي"]].concat(custom.map(f => [f, "📁 " + f]))))}
        ${F("حجم خط الآيات", "", rng("qFontScale", .8, 1.6, .05, "x"))}
      </div>
    </div>
  </div>
  <div class="card mt"><h3>معاينة <span class="seg" id="qFilter"><button data-v="" class="${!filter ? "on" : ""}">الكل</button>${Object.entries(cats).map(([k, c]) => `<button data-v="${esc(k)}" class="${filter === k ? "on" : ""}">${esc(c.label || k)}</button>`).join("")}</span></h3>
    <div class="qlist">${shown.map(q => { const qr = Quotes.isQuran(q); return `<div class="qitem ${qr ? "quran" : ""}">${qr ? "" : `<div class="cat">${esc(cats[q.category]?.label || q.category)}</div>`}${esc(q.text)}${q.source ? `<small>${qr ? "" : "— "}${esc(q.source)}</small>` : ""}</div>`; }).join("") || `<div class="muted">لا توجد عبارات</div>`}</div>
  </div>`;
  document.body.style.setProperty("--qfont", await quranFontFamily());
  document.body.style.setProperty("--qfs", Store.settings.qFontScale);
  bindSettings(el, async k => { if (k === "qQuranFont") document.body.style.setProperty("--qfont", await quranFontFamily()); if (k === "qFontScale") document.body.style.setProperty("--qfs", Store.settings.qFontScale); });
  $("#qOpen").onclick = () => invoke("open_path", { what: "quotes" });
  $("#qFolder").onclick = () => invoke("open_path", { what: "home" });
  $("#qReload").onclick = async () => { await renderQuotes(); toast("تم التحميل ✓"); };
  $("#qReset").onclick = () => confirmBox("استعادة الملف الافتراضي؟", "سيتم حفظ نسخة احتياطية من ملفك الحالي (quotes.backup.json) ثم استبداله بالعبارات المئة الافتراضية.", "استعادة", async () => { await invoke("reset_quotes"); renderQuotes(); });
  $("#qCopy").onclick = async () => { try { await navigator.clipboard.writeText(AI_PROMPT); toast("تم النسخ ✓"); } catch { toast("تعذّر النسخ"); } };
  $("#qFilter").onclick = e => { const b = e.target.closest("button"); if (!b) return; el.dataset.filter = b.dataset.v; renderQuotes(); };
  $("#qCats").onclick = async e => {
    const c = e.target.closest(".chip"); if (!c) return;
    c.classList.toggle("on");
    const on = $$("#qCats .chip.on").map(x => x.dataset.c);
    const all = Object.keys(cats);
    await Store.saveSettings({ qCats: on.length === all.length ? null : on });
    Quotes.filter();
  };
}

/* ============================================================ settings */
function renderSettings() {
  const el = $("#p-settings");
  const s = Store.settings;
  el.innerHTML = `
  <div class="ph-row"><div><h1 class="ph">الإعدادات</h1></div></div>
  <div class="grid g2">
    <div class="card"><h3>عنك وأهدافك</h3>
      ${F("اسمك", "تناديك به الشخصية في الترحيب", `<input class="inp" data-k="userName" value="${esc(s.userName)}" maxlength="30" style="width:180px" placeholder="اختياري">`)}
      ${F("هدف اليوم", "", rng("dailyGoal", 15, 720, 15, "min"))}
      ${F("الحد الأدنى لاحتساب يوم في السلسلة", "", rng("streakMin", 1, 240, 1, "min"))}
    </div>
    <div class="card"><h3>العافية والتركيز</h3>
      ${F("اقتراح استراحة كل", "تسألك الشخصية إن كنت تبي تشرب ماء أو تصنع شيئاً دافئاً", rng("breakEvery", 0, 180, 5, "min"))}
      ${F("إيقاف تلقائي عند الخمول بعد", "لا يُحسب الوقت وأنت بعيد عن الجهاز", rng("idleMinutes", 0, 60, 1, "min"))}
    </div>
  </div>
  <div class="grid g2 mt">
    <div class="card"><h3>المظهر</h3>
      ${F("سمة لوحة التحكم", "", seg("appTheme", [["dark", "داكن"], ["light", "فاتح"]]))}
      ${F("لون التمييز", "", swatches("appAccent", ACCENTS))}
      ${F("الأرقام", "", seg("digits", [["latin", "123"], ["arabic", "١٢٣"]]))}
    </div>
    <div class="card"><h3>النظام</h3>
      ${F("التشغيل مع بدء ويندوز", "ترحّب بك وتسألك عن مهمة اليوم", tog("autostart"))}
      ${F("نافذة الترحيب", "", `<button class="btn sm" id="sWelcome">عرضها الآن</button>`)}
      ${F("مجلد البيانات", "البيانات محفوظة محلياً على جهازك فقط", `<button class="btn sm" id="sData">فتح</button>`)}
      ${F("إغلاق البرنامج نهائياً", "يحفظ الجلسة الحالية ثم يغلق", `<button class="btn sm danger" id="sQuit">خروج</button>`)}
    </div>
  </div>
  <div class="card mt" style="text-align:center;padding:26px">
    <div class="char" data-nq style="width:64px;height:64px;margin:0 auto 10px"></div>
    <b>نُقطة</b> <span class="muted">· الإصدار 1.0 · مصنوع بـ Rust و Tauri</span>
  </div>`;
  mountChars(el);
  bindSettings(el, k => {
    if (k === "appTheme" || k === "appAccent") applyAppTheme(Store.settings);
    if (k === "digits") { DIGITS = Store.settings.digits; renderSide(); renderSettings(); }
  });
  $("#sWelcome").onclick = () => invoke("show_window", { label: "welcome" });
  $("#sData").onclick = () => invoke("open_path", { what: "data" });
  $("#sQuit").onclick = () => confirmBox("إغلاق نُقطة؟", "سيتم حفظ الجلسة الجارية وإغلاق البرنامج والنافذة العائمة.", "خروج", () => invoke("quit"));
}

init();
