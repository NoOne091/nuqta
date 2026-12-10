/* Floating always-on-top widget */
"use strict";
lockdown();
const $ = s => document.querySelector(s);
const card = $("#card"), wrap = $("#wrap");
const win = T.window.getCurrentWindow();
let nq, quoteTimer = null, bubbleTimer = null, streakWasDone = null, userDragged = false;

async function init() {
  await Store.load();
  nq = new Nuqta("#char", { style: Store.settings.cStyle });
  nq.onPoke = n => {
    if (n >= 5) return say(line("dizzy"), [], 2500);
    if (Math.random() < .45) say(Store.active() ? line("poke") : line("idleHello"), [], 2600);
  };
  EyeTracker.start();
  await Quotes.load();
  applySettings();
  render();
  nextQuote(true);
  streakWasDone = Store.streak().todayDone;
  await fit();
  await place();
  await invoke("reveal");

  setInterval(tick, 1000);
  setInterval(renderStats, 20000);
  listen("changed", async () => { await Store.load(); render(); });
  listen("settings", async e => { Store.settings = withDefaults(e.payload); DIGITS = Store.settings.digits; Quotes.filter(); applySettings(); render(); nextQuote(true); await place(); });
  listen("quotes-changed", async () => { await Quotes.load(); nextQuote(true); });
  listen("nuqta-event", e => onEvent(e.payload));
  listen("cycle-layout", () => cycleLayout());
  new ResizeObserver(debounce(fit, 30)).observe(card);
  win.onMoved(debounce(savePos, 500));
}

/* ------------------------------------------------ settings → look */
async function applySettings() {
  const s = Store.settings;
  card.className = "card";
  card.classList.add("t-" + s.wTheme, "l-" + s.wLayout);
  if (!s.wShowChar) card.classList.add("no-char");
  if (!s.wShowStats) card.classList.add("no-stats");
  if (!s.wShowQuote) card.classList.add("no-quote");
  if (s.wControls === "hover") card.classList.add("hover-controls");
  if (!s.wGlow) card.classList.add("noglow");
  const st = card.style;
  st.setProperty("--a", s.wOpacity);
  st.setProperty("--r", s.wRadius + "px");
  st.setProperty("--w", s.wWidth + "px");
  if (s.wTheme !== "gold" && s.wTheme !== "neon" && s.wTheme !== "pastel") st.setProperty("--accent", s.wAccent);
  else st.removeProperty("--accent");
  const custom = await useCustomFont(s.wFont.startsWith("file:") ? s.wFont.slice(5) : "");
  document.body.style.setProperty("--font", custom ? `"${custom}"` : `"${s.wFont}"`);
  document.body.style.setProperty("--tfont", `"${s.wTimerFont}"`);
  document.body.style.setProperty("--fs", s.wFontScale);
  document.body.style.setProperty("--scale", s.wScale);
  document.body.style.setProperty("--qfont", await quranFontFamily());
  document.body.style.setProperty("--qfs", s.qFontScale);
  nq && nq.setStyle(s.cStyle);
  restartQuoteTimer();
  card.classList.toggle("idle", !Store.active());
}

/* ------------------------------------------------ render */
function render() {
  const a = Store.active();
  card.classList.toggle("idle", !a);
  card.classList.toggle("running-paused", !!(a && a.paused_at));
  const r = $("#running");
  if (a) {
    $("#taskName").textContent = a.task;
    $("#taskDot").style.background = Store.taskColor(a.task);
    r.classList.toggle("paused", !!a.paused_at);
    r.classList.toggle("live", !a.paused_at);
    nq.setBase(a.paused_at ? "sleepy" : "idle");
  } else {
    nq.setBase("idle");
    renderSuggest();
  }
  tick();
  renderStats();
}

function tick() {
  if (document.hidden) return;
  if (Store.active()) $("#timer").textContent = fmtClock(Store.elapsed());
}

function renderStats() {
  const days = Store.byDay();
  const today = Store.todayTotal(days);
  const goal = Store.settings.dailyGoal * 60000;
  $("#today").textContent = fmtDur(today, true);
  const pct = goal ? Math.min(100, (today / goal) * 100) : 0;
  $("#goalFill").style.width = pct + "%";
  $(".goal").classList.toggle("done", pct >= 100);
  $(".goal").title = `هدف اليوم: ${fmtDur(today, true)} / ${fmtDur(goal, true)}`;
  const sk = Store.streak(days);
  $("#streak").textContent = digits(sk.current);
  $("#streakChip").classList.toggle("on", sk.todayDone);
  $("#streakChip").title = `سلسلة الأيام: ${digits(sk.current)} · الأفضل: ${digits(sk.best)}`;
  if (streakWasDone === false && sk.todayDone) {
    nq.react("streak");
    say(line("streak", { n: digits(sk.current) }), [], 7000);
  }
  streakWasDone = sk.todayDone;
}

function renderSuggest() {
  const box = $("#suggest");
  const list = Store.recentTasks(5);
  box.innerHTML = list.map(t => `<span class="chip" data-t="${esc(t)}"><i style="background:${Store.taskColor(t)}"></i><span>${esc(t)}</span></span>`).join("");
}

/* ------------------------------------------------ quotes */
function restartQuoteTimer() {
  clearInterval(quoteTimer);
  quoteTimer = setInterval(() => nextQuote(), Math.max(10, Store.settings.qInterval) * 1000);
}
function nextQuote(instant) {
  const q = Quotes.next();
  const box = $("#quote");
  const set = () => {
    const t = $("#qText"), s = $("#qSrc");
    if (!q) { t.textContent = "لا توجد عبارات في الأقسام المختارة"; t.className = "q-text"; s.textContent = ""; return; }
    const quran = Quotes.isQuran(q);
    t.className = "q-text" + (quran ? " quran" : "");
    t.textContent = q.text;
    s.className = "q-src" + (quran ? " center" : "");
    s.textContent = q.source ? (quran ? q.source : "— " + q.source) : "";
    box.classList.remove("fade");
  };
  if (instant) return set();
  box.classList.add("fade");
  setTimeout(set, 450);
}

/* ------------------------------------------------ speech bubble */
function say(text, actions = [], ms = 7000) {
  const b = $("#bubble");
  $("#bubbleText").textContent = text;
  const act = $("#bubbleActions");
  act.innerHTML = "";
  for (const a of actions) {
    const btn = document.createElement("button");
    btn.textContent = a.label;
    btn.onclick = e => { e.stopPropagation(); hideBubble(); a.fn && a.fn(); };
    act.appendChild(btn);
  }
  b.hidden = false;
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(hideBubble, ms);
}
function hideBubble() { $("#bubble").hidden = true; }

function onEvent(ev) {
  const a = Store.active();
  const task = (ev.task || a?.task || "");
  switch (ev.kind) {
    case "started": nq.react("started"); say(line("started", { t: task }), [], 4500); break;
    case "stopped": nq.react("stopped"); say(line("stopped", { t: task, d: fmtDur(ev.ms) }), [], 5000); break;
    case "paused": nq.react("paused"); break;
    case "resumed": nq.react("resumed"); break;
    case "goal": nq.react("goal"); say(line("goal"), [], 9000); break;
    case "idle": nq.react("idle"); say(line("idle"), [{ label: "▶ رجعت، كمّل", fn: () => invoke("toggle_pause") }], 60000); break;
    case "back": nq.react("back"); say(line("back", { t: task }), [{ label: "▶ نكمل", fn: () => invoke("toggle_pause") }, { label: "■ إنهاء", fn: () => invoke("stop_task") }], 30000); break;
    case "break":
      nq.react("break");
      say(line("break", { m: fmtDur(ev.minutes * 60000) }), [
        { label: "💧 شربت ماء", fn: () => { nq.react("water"); say("ممتاز! الترطيب = تركيز أعلى 💙", [], 3500); } },
        { label: "☕ أصنع شي دافئ", fn: () => { invoke("toggle_pause"); nq.react("break"); say("استمتع بمشروبك ☕ أوقفت العدّاد لين ترجع", [], 5000); } },
        { label: "⏸ استراحة", fn: () => invoke("toggle_pause") },
        { label: "لاحقاً", fn: () => nq.setFace("wink", 1200) },
      ], 45000);
      break;
  }
}

/* ------------------------------------------------ window size & position */
let lastSize = "";
async function fit() {
  const r = wrap.getBoundingClientRect();
  let w = r.width, h = r.height;
  const z = Store.settings.wScale;
  if (z !== 1 && Math.abs(w - wrap.offsetWidth) < 1) { w *= z; h *= z; }
  w = Math.ceil(w); h = Math.ceil(h);
  const key = w + "x" + h;
  if (key === lastSize) return;
  const before = lastSize;
  lastSize = key;
  await invoke("set_geom", { w, h });
  if (before && Store.settings.wPosition !== "free" && Store.settings.wPosition !== "tl" && Store.settings.wPosition !== "tc") place();
}

async function place() {
  const s = Store.settings;
  const g = await invoke("get_geom");
  const m = g.monitor; if (!m) return;
  const wa = m.work || m, M = 16, w = g.w, h = g.h;
  let x, y;
  const pos = s.wPosition;
  if (pos === "free") {
    const p = Store.data.ui.widget_pos;
    if (p && isFinite(p[0]) && p[0] > -20000) { [x, y] = p; }
    else { x = wa.x + wa.w - w - M; y = wa.y + M + 40; }
  } else {
    x = pos.endsWith("r") ? wa.x + wa.w - w - M : pos.endsWith("l") ? wa.x + M : wa.x + (wa.w - w) / 2;
    y = pos.startsWith("b") ? wa.y + wa.h - h - M : wa.y + M;
  }
  await invoke("set_geom", { x: Math.round(x), y: Math.round(y) });
}

async function savePos() {
  const g = await invoke("get_geom");
  if (g.x == null) return;
  await invoke("save_ui_pos", { which: "widget", x: g.x, y: g.y });
  Store.data.ui.widget_pos = [g.x, g.y];
  if (userDragged && Store.settings.wPosition !== "free") await Store.saveSettings({ wPosition: "free" });
  userDragged = false;
}

/* ------------------------------------------------ interactions */
card.addEventListener("mousedown", e => {
  if (e.button !== 0) return;
  if (e.target.closest("button,input,.quote,.chip,.char,.bubble")) return;
  if (Store.settings.lockPosition) return;
  userDragged = true;
  win.startDragging();
});
$("#startForm").addEventListener("submit", e => {
  e.preventDefault();
  const v = $("#taskInput").value.trim();
  if (!v) { nq.react("sad"); $("#taskInput").focus(); return; }
  $("#taskInput").value = "";
  $("#suggest").classList.remove("show");
  invoke("start_task", { name: v });
});
$("#taskInput").addEventListener("focus", () => { $("#suggest").classList.toggle("show", Store.recentTasks(1).length > 0); invoke("win_action", { action: "focus" }); });
$("#taskInput").addEventListener("blur", () => setTimeout(() => $("#suggest").classList.remove("show"), 180));
$("#suggest").addEventListener("mousedown", e => {
  const c = e.target.closest(".chip"); if (!c) return;
  e.preventDefault();
  $("#suggest").classList.remove("show");
  invoke("start_task", { name: c.dataset.t });
});
$("#btnPause").onclick = () => invoke("toggle_pause");
$("#btnStop").onclick = () => invoke("stop_task");
$("#btnDash").onclick = () => invoke("show_window", { label: "main" });
$("#btnTaskbar").onclick = () => invoke("set_taskbar_mode", { on: true });
$("#quote").onclick = () => nextQuote();
$("#timer").addEventListener("dblclick", () => invoke("toggle_pause"));
document.addEventListener("keydown", e => { if (e.key === "Escape") document.activeElement.blur(); });
// right-click anywhere: native menu (dashboard, pause, stop, display style, taskbar, quit)
document.addEventListener("contextmenu", e => { if (!e.target.closest("input")) { e.preventDefault(); invoke("context_menu"); } });
async function cycleLayout() {
  const p = nextPreset(Store.settings);
  await Store.saveSettings(p);
  const name = W_PRESETS[presetOf(Store.settings)]?.label || "";
  if (Store.settings.wShowChar) nq.react("poke");
  if (name && Store.settings.wLayout !== "mini") say("نمط العرض: " + name, [], 1600);
}

init();
