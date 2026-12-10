/* نُقطة — shared helpers: IPC, formatting, statistics, settings and the character. */
"use strict";

const T = window.__TAURI__;
const invoke = (cmd, args) => T.core.invoke(cmd, args);
const listen = (ev, cb) => T.event.listen(ev, cb);

/* ------------------------------------------------------------------ settings */
const DEFAULTS = {
  userName: "",
  dailyGoal: 240,        // minutes
  streakMin: 15,         // minutes per day to keep the streak
  breakEvery: 60,        // minutes of continuous focus before a break suggestion
  idleMinutes: 10,       // auto-pause after this much inactivity (0 = off)
  autostart: true,
  digits: "latin",       // latin | arabic
  appTheme: "dark",      // dark | light
  appAccent: "#8B9CFF",
  // floating widget
  showWidget: true,
  alwaysOnTop: true,
  clickThrough: false,
  lockPosition: false,
  wTheme: "obsidian",
  wAccent: "#8B9CFF",
  wFont: "Segoe UI Variable Display",
  wTimerFont: "Bahnschrift",
  wFontScale: 1,
  wScale: 1,
  wWidth: 340,
  wOpacity: 0.88,
  wRadius: 24,
  wLayout: "standard",   // compact | standard | expanded
  wShowChar: true,
  wShowQuote: true,
  wShowStats: true,
  wControls: "hover",    // hover | always
  wPosition: "free",     // free | tr | tl | br | bl | tc
  wGlow: true,
  // character
  cStyle: "cute",
  cName: "نُقطة",
  cFollow: true,
  cReactions: true,
  cBlush: true,
  // quotes
  qCats: null,           // null = all categories
  qInterval: 60,         // seconds
  qQuranFont: "",        // custom font file name (fonts folder) for Quran text
  qFontScale: 1,
  // taskbar mini
  tbAnchor: "right",     // left | right
  tbMargin: 10,          // distance from the screen edge
  tbOpacity: .78,
  tbShowTask: true,
  tbShowChar: true,
  tbTheme: "auto",       // auto | dark | light
};

/** Display presets for the floating window (the user can still fine-tune every toggle). */
const W_PRESETS = {
  full:    { label: "كامل",            wLayout: "standard", wShowChar: true,  wShowStats: true,  wShowQuote: true },
  noquote: { label: "بدون اقتباس",     wLayout: "standard", wShowChar: true,  wShowStats: true,  wShowQuote: false },
  compact: { label: "مضغوط",           wLayout: "compact",  wShowChar: true,  wShowStats: false, wShowQuote: false },
  nochar:  { label: "بدون شخصية",      wLayout: "standard", wShowChar: false, wShowStats: true,  wShowQuote: false },
  mini:    { label: "صغير (الوقت فقط)", wLayout: "mini",     wShowChar: false, wShowStats: false, wShowQuote: false },
};
function presetOf(s) {
  for (const [k, p] of Object.entries(W_PRESETS))
    if (p.wLayout === s.wLayout && p.wShowChar === s.wShowChar && p.wShowStats === s.wShowStats && p.wShowQuote === s.wShowQuote) return k;
  return "custom";
}
function nextPreset(s) {
  const keys = Object.keys(W_PRESETS);
  const i = keys.indexOf(presetOf(s));
  const { label, ...p } = W_PRESETS[keys[(i + 1) % keys.length]];
  return p;
}

function withDefaults(s) { return Object.assign({}, DEFAULTS, s || {}); }

/* ------------------------------------------------------------------ formatting */
let DIGITS = "latin";
const AR = "٠١٢٣٤٥٦٧٨٩";
function digits(str) {
  str = String(str);
  return DIGITS === "arabic" ? str.replace(/\d/g, d => AR[d]) : str;
}
const pad = n => String(n).padStart(2, "0");
function fmtClock(ms, withHours = true) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
  return digits(withHours || h ? `${pad(h)}:${pad(m)}:${pad(x)}` : `${pad(m)}:${pad(x)}`);
}
function fmtDur(ms, short = false) {
  const totalMin = Math.round(Math.max(0, ms) / 60000);
  const h = Math.floor(totalMin / 60), m = totalMin % 60;
  if (short) {
    if (!h) return digits(`${m}د`);
    return digits(m ? `${h}س ${m}د` : `${h}س`);
  }
  if (!h && !m) return ms > 0 ? "أقل من دقيقة" : digits("0 دقيقة");
  const parts = [];
  if (h) parts.push(`${h} ساعة`);
  if (m) parts.push(`${m} دقيقة`);
  return digits(parts.join(" و"));
}
function fmtHours(ms) {
  return digits((ms / 3600000).toFixed(ms >= 36000000 ? 0 : 1));
}
function fmtTime(ts) {
  const d = new Date(ts);
  let h = d.getHours(); const m = d.getMinutes();
  const suf = h < 12 ? "ص" : "م";
  h = h % 12 || 12;
  return digits(`${h}:${pad(m)} ${suf}`);
}
const DAY_NAMES = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
function dayKey(d) {
  d = d instanceof Date ? d : new Date(d);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function keyToDate(k) { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); }
function fmtDayLong(k) {
  const d = keyToDate(k);
  return digits(`${DAY_NAMES[d.getDay()]}، ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`);
}
function fmtDayShort(k) { const d = keyToDate(k); return digits(`${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`); }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function startOfDay(ts) { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); }
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

/* ------------------------------------------------------------------ state + statistics */
const Store = {
  data: null,
  settings: { ...DEFAULTS },
  offset: 0, // server clock - local clock
  async load() {
    const d = await invoke("get_data");
    this.data = d;
    this.settings = withDefaults(d.settings);
    this.offset = d.now - Date.now();
    DIGITS = this.settings.digits;
    return d;
  },
  now() { return Date.now() + this.offset; },
  active() { return this.data && this.data.active; },
  elapsed() {
    const a = this.active();
    if (!a) return 0;
    const now = this.now();
    const extra = a.paused_at ? now - a.paused_at : 0;
    return Math.max(0, now - a.start - (a.paused || 0) - extra);
  },
  taskColor(name) {
    const t = this.data && this.data.tasks.find(t => t.name === name);
    return t ? t.color : "#8B9CFF";
  },
  async saveSettings(patch) {
    this.settings = Object.assign({}, this.settings, patch);
    DIGITS = this.settings.digits;
    await invoke("save_settings", { settings: this.settings });
  },
  /** All sessions including the running one (as a pseudo-session). */
  allSessions() {
    const list = this.data.sessions.slice();
    const a = this.active();
    if (a) {
      const now = this.now();
      const extra = a.paused_at ? now - a.paused_at : 0;
      list.push({ id: -1, task: a.task, start: a.start, end: now, paused: (a.paused || 0) + extra, live: true });
    }
    return list;
  },
  /** Map dayKey -> { total, tasks: Map(task -> ms), sessions: [] }, splitting sessions across midnight. */
  byDay() {
    const days = new Map();
    const get = k => { let d = days.get(k); if (!d) { d = { total: 0, tasks: new Map(), sessions: [] }; days.set(k, d); } return d; };
    for (const s of this.allSessions()) {
      const dur = Math.max(0, s.end - s.start - (s.paused || 0));
      if (dur <= 0) continue;
      const span = Math.max(1, s.end - s.start);
      let cur = s.start;
      while (cur < s.end) {
        const nm = startOfDay(addDays(new Date(cur), 1).getTime()); // next local midnight (DST safe)
        const segEnd = Math.min(s.end, nm);
        const part = dur * ((segEnd - cur) / span);
        const d = get(dayKey(cur));
        d.total += part;
        d.tasks.set(s.task, (d.tasks.get(s.task) || 0) + part);
        if (!d.sessions.includes(s)) d.sessions.push(s);
        cur = segEnd;
      }
    }
    return days;
  },
  streak(days) {
    days = days || this.byDay();
    const min = this.settings.streakMin * 60000;
    const ok = k => (days.get(k)?.total || 0) >= Math.max(min, 1);
    const today = new Date(this.now());
    let cur = 0;
    let d = ok(dayKey(today)) ? today : addDays(today, -1);
    while (ok(dayKey(d))) { cur++; d = addDays(d, -1); }
    // best streak
    const keys = [...days.keys()].filter(ok).sort();
    let best = 0, run = 0, prev = null;
    for (const k of keys) {
      if (prev && dayKey(addDays(keyToDate(prev), 1)) === k) run++; else run = 1;
      best = Math.max(best, run); prev = k;
    }
    return { current: cur, best: Math.max(best, cur), todayDone: ok(dayKey(today)) };
  },
  todayTotal(days) {
    days = days || this.byDay();
    return days.get(dayKey(new Date(this.now())))?.total || 0;
  },
  recentTasks(n = 6) {
    const seen = new Map();
    const ss = this.data.sessions;
    for (let i = ss.length - 1; i >= 0 && seen.size < n; i--) if (!seen.has(ss[i].task)) seen.set(ss[i].task, ss[i].end);
    for (const t of this.data.tasks) if (seen.size < n && !seen.has(t.name)) seen.set(t.name, 0);
    return [...seen.keys()];
  },
};

/* ------------------------------------------------------------------ quotes */
const Quotes = {
  file: null, error: null, path: "", list: [], order: [], idx: 0,
  async load() {
    const r = await invoke("get_quotes");
    this.file = r.data || { categories: {}, quotes: [] };
    this.error = r.ok ? null : r.error;
    this.path = r.path;
    this.filter();
    return r;
  },
  categories() {
    const c = Object.assign({}, this.file?.categories || {});
    for (const q of this.file?.quotes || []) if (q.category && !c[q.category]) c[q.category] = { label: q.category };
    return c;
  },
  filter() {
    const cats = Store.settings.qCats;
    this.list = (this.file?.quotes || []).filter(q => q && q.text && (!cats || cats.includes(q.category)));
    this.order = this.list.map((_, i) => i);
    for (let i = this.order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [this.order[i], this.order[j]] = [this.order[j], this.order[i]]; }
    this.idx = 0;
  },
  next() {
    if (!this.list.length) return null;
    const q = this.list[this.order[this.idx % this.order.length]];
    this.idx++;
    return q;
  },
  isQuran(q) {
    const c = this.categories()[q.category];
    return q.category === "quran" || (c && c.style === "quran");
  },
};

const QURAN_FONT_STACK = `"KFGQPC HAFS Uthmanic Script", "KFGQPC Uthmanic Script HAFS", "Amiri Quran", "Amiri", "Scheherazade New", "Sakkal Majalla", "Traditional Arabic", serif`;
const loadedFonts = new Set();
/** Load a font file from Documents/Nuqta/fonts and return a CSS family name. */
async function useCustomFont(file) {
  if (!file) return null;
  const fam = "nq-" + file.replace(/\W+/g, "_");
  if (loadedFonts.has(fam)) return fam;
  try {
    const buf = await invoke("read_font", { name: file });
    const face = new FontFace(fam, buf);
    await face.load();
    document.fonts.add(face);
    loadedFonts.add(fam);
    return fam;
  } catch (e) { console.warn("font", e); return null; }
}
async function quranFontFamily() {
  const fam = await useCustomFont(Store.settings.qQuranFont);
  return fam ? `"${fam}", ${QURAN_FONT_STACK}` : QURAN_FONT_STACK;
}

/* ------------------------------------------------------------------ the character */
const NQ_STYLES = {
  cute:     { label: "كيوت وردي",  s1: "#FFE1EA", s2: "#FF9DBA", eye: "#3A2433", hl: "#fff", ring: "none", blush: .6, glow: "none" },
  peach:    { label: "خوخي دافئ",  s1: "#FFE8D2", s2: "#FFB07A", eye: "#3B2618", hl: "#fff", ring: "none", blush: .55, glow: "none" },
  mint:     { label: "نعناعي",     s1: "#D9FFF1", s2: "#5ED3AE", eye: "#173A31", hl: "#fff", ring: "none", blush: .35, glow: "none" },
  sky:      { label: "سماوي",      s1: "#E0EEFF", s2: "#7FA8FF", eye: "#16244A", hl: "#fff", ring: "none", blush: .35, glow: "none" },
  luxury:   { label: "فاخر أسود وذهبي", s1: "#34343E", s2: "#08080B", eye: "#F4D27E", hl: "#FFF6D8", ring: "url(#RING)", blush: 0, glow: "#F4D27E" },
  pearl:    { label: "لؤلؤي فاخر", s1: "#FFFDF8", s2: "#D8CBB2", eye: "#2A2217", hl: "#fff", ring: "url(#RING)", blush: .15, glow: "none" },
  midnight: { label: "منتصف الليل نيون", s1: "#262C55", s2: "#090B1C", eye: "#7DF3FF", hl: "#E9FDFF", ring: "#7DF3FF55", blush: 0, glow: "#7DF3FF" },
  glass:    { label: "زجاجي",      s1: "#FFFFFFCC", s2: "#FFFFFF40", eye: "#1C2233", hl: "#fff", ring: "#FFFFFF99", blush: .2, glow: "none" },
};
let nqCounter = 0;

class Nuqta {
  constructor(host, opts = {}) {
    this.host = typeof host === "string" ? document.querySelector(host) : host;
    this.id = "nq" + (++nqCounter);
    this.face = "idle";
    this.faceTimer = null;
    this.opts = opts;
    this.render();
    this.setStyle(opts.style || "cute");
    this.blinkLoop();
    this.host.addEventListener("click", e => { if (!opts.noClick) this.poke(e); });
    Nuqta.all.add(this);
  }
  render() {
    const id = this.id;
    const eye = (cx, side) => `
      <g class="nq-eye ${side}" transform="translate(${cx} 49)">
        <g class="nq-look">
          <g class="e-open">
            <ellipse class="e-iris" rx="5.6" ry="7.6"/>
            <circle class="e-hl" cx="1.8" cy="-3" r="2"/>
            <circle class="e-hl e-hl2" cx="-1.8" cy="2.6" r=".9"/>
          </g>
          <path class="e-happy" d="M-6 2.2 Q0 -6.8 6 2.2" />
          <path class="e-closed" d="M-6 0 Q0 4.6 6 0" />
          <path class="e-heart" d="M0 6 C-9 -1 -5 -8 0 -3.6 C5 -8 9 -1 0 6Z"/>
          <path class="e-star" d="M0 -7 L2 -2 L7.2 -2 L3 1.2 L4.6 6.4 L0 3.3 L-4.6 6.4 L-3 1.2 L-7.2 -2 L-2 -2Z"/>
          <path class="e-x" d="M-4.5 -4.5 L4.5 4.5 M4.5 -4.5 L-4.5 4.5"/>
        </g>
      </g>`;
    this.host.innerHTML = `
    <svg class="nq face-idle" viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id="${id}g" cx="38%" cy="30%" r="75%">
          <stop offset="0" class="s1"/><stop offset="1" class="s2"/>
        </radialGradient>
        <linearGradient id="${id}ring" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#FFF0B8"/><stop offset=".35" stop-color="#E2B04A"/>
          <stop offset=".65" stop-color="#9A6B12"/><stop offset="1" stop-color="#F6D98A"/>
        </linearGradient>
        <radialGradient id="${id}blush"><stop offset="0" stop-color="#FF6F91" stop-opacity=".9"/><stop offset="1" stop-color="#FF6F91" stop-opacity="0"/></radialGradient>
        <radialGradient id="${id}shine" cx="35%" cy="22%" r="40%">
          <stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <ellipse class="nq-shadow" cx="50" cy="94" rx="24" ry="3.5"/>
      <g class="nq-body">
        <circle class="nq-skin" cx="50" cy="50" r="40" fill="url(#${id}g)"/>
        <circle class="nq-ring" cx="50" cy="50" r="40.2" fill="none"/>
        <ellipse cx="44" cy="30" rx="26" ry="16" fill="url(#${id}shine)" class="nq-shine"/>
        <g class="nq-face">
          <ellipse class="nq-blush" cx="28" cy="62" rx="8" ry="4.6" fill="url(#${id}blush)"/>
          <ellipse class="nq-blush" cx="72" cy="62" rx="8" ry="4.6" fill="url(#${id}blush)"/>
          ${eye(36.5, "l")}${eye(63.5, "r")}
        </g>
      </g>
      <g class="nq-fx"></g>
    </svg>`;
    this.svg = this.host.querySelector("svg");
    this.looks = [...this.svg.querySelectorAll(".nq-look")];
    this.faceG = this.svg.querySelector(".nq-face");
  }
  setStyle(name) {
    const st = NQ_STYLES[name] || NQ_STYLES.cute;
    this.style = name;
    const s = this.svg.style;
    s.setProperty("--s1", st.s1); s.setProperty("--s2", st.s2);
    s.setProperty("--eye", st.eye); s.setProperty("--hl", st.hl);
    s.setProperty("--blush", (Store.settings.cBlush === false ? 0 : st.blush));
    s.setProperty("--glow", st.glow);
    const ring = this.svg.querySelector(".nq-ring");
    ring.setAttribute("stroke", st.ring === "url(#RING)" ? `url(#${this.id}ring)` : st.ring);
    ring.setAttribute("stroke-width", st.ring === "none" ? 0 : (st.ring.startsWith("url") ? 2.4 : 1.2));
    this.svg.dataset.style = name;
  }
  setFace(face, ms) {
    clearTimeout(this.faceTimer);
    this.svg.classList.remove("face-" + this.face);
    this.face = face;
    this.svg.classList.add("face-" + face);
    if (ms) this.faceTimer = setTimeout(() => this.setFace(this.baseFace || "idle"), ms);
  }
  setBase(face) { this.baseFace = face; if (!this.faceTimer || this.face === "idle" || this.face === "focus" || this.face === "sleepy") this.setFace(face); }
  anim(name, ms = 700) {
    const b = this.svg.querySelector(".nq-body");
    b.classList.remove(name); void b.getBoundingClientRect(); b.classList.add(name);
    setTimeout(() => b.classList.remove(name), ms);
  }
  burst(kind = "spark", n = 7) {
    const fx = this.svg.querySelector(".nq-fx");
    const glyph = { spark: "✦", heart: "♥", star: "★", drop: "💧", cup: "☕", zz: "z" }[kind] || "✦";
    for (let i = 0; i < n; i++) {
      const t = document.createElementNS("http://www.w3.org/2000/svg", "text");
      const a = (Math.PI * 2 * i) / n + Math.random() * .5;
      t.textContent = glyph; t.setAttribute("x", 50); t.setAttribute("y", 50);
      t.setAttribute("class", "nq-p nq-p-" + kind);
      t.style.setProperty("--dx", Math.cos(a) * (40 + Math.random() * 14) + "px");
      t.style.setProperty("--dy", Math.sin(a) * (40 + Math.random() * 14) - 8 + "px");
      t.style.animationDelay = (Math.random() * 120) + "ms";
      fx.appendChild(t);
      setTimeout(() => t.remove(), 1400);
    }
  }
  react(kind) {
    if (Store.settings.cReactions === false && kind !== "poke") return;
    const map = {
      started: ["happy", "bounce", "spark"], stopped: ["love", "bounce", "heart"],
      goal: ["star", "jump", "star"], streak: ["star", "jump", "star"],
      break: ["wink", "wiggle", "cup"], water: ["happy", "wiggle", "drop"],
      paused: ["closed", "squish", null], resumed: ["happy", "bounce", "spark"],
      idle: ["sleepy", "squish", "zz"], back: ["surprised", "jump", "spark"],
      poke: ["surprised", "squish", null], sad: ["sad", "squish", null],
    };
    const [face, anim, fx] = map[kind] || ["happy", "bounce", null];
    this.setFace(face, 2600);
    this.anim(anim, 800);
    if (fx) this.burst(fx);
  }
  poke() {
    this.pokes = (this.pokes || 0) + 1;
    clearTimeout(this.pokeReset);
    this.pokeReset = setTimeout(() => (this.pokes = 0), 1800);
    if (this.pokes >= 5) { this.setFace("dizzy", 1800); this.anim("wiggle", 800); this.pokes = 0; }
    else {
      this.setFace("surprised", 320); this.anim("squish", 450);
      setTimeout(() => { this.setFace(["happy", "love", "wink"][Math.floor(Math.random() * 3)], 1500); }, 330);
    }
    if (this.onPoke) this.onPoke(this.pokes);
  }
  blinkLoop() {
    const next = 2200 + Math.random() * 4200;
    setTimeout(() => {
      if (!this.svg.isConnected) { Nuqta.all.delete(this); return; } // element was re-rendered away
      if (this.face === "idle" || this.face === "focus") {
        this.svg.classList.add("blink");
        setTimeout(() => this.svg.classList.remove("blink"), 130);
        if (Math.random() < .18) setTimeout(() => { this.svg.classList.add("blink"); setTimeout(() => this.svg.classList.remove("blink"), 120); }, 260);
      }
      this.blinkLoop();
    }, next);
  }
  lookAt(cx, cy) {
    const r = this.svg.getBoundingClientRect();
    if (!r.width) return;
    const ox = r.left + r.width / 2, oy = r.top + r.height * .49;
    const dx = cx - ox, dy = cy - oy;
    const dist = Math.hypot(dx, dy) || 1;
    const k = Math.min(1, dist / (r.width * 2.2));
    const ex = (dx / dist) * 4.2 * k, ey = (dy / dist) * 3.6 * k;
    for (const l of this.looks) l.setAttribute("transform", `translate(${ex.toFixed(2)} ${ey.toFixed(2)})`);
    this.faceG.setAttribute("transform", `translate(${(ex * .45).toFixed(2)} ${(ey * .4).toFixed(2)})`);
  }
}
Nuqta.all = new Set();

/** Eyes follow the mouse: mousemove inside the window, and a "cursor" event pushed by
 *  the Rust side (only when the cursor really moves) for the rest of the screen. No polling. */
const EyeTracker = {
  last: [0, 0], lastMove: Date.now(), wander: null,
  start() {
    document.addEventListener("mousemove", e => this.feed(e.clientX, e.clientY));
    listen("cursor", e => { if (!document.hidden) this.feed(e.payload[0], e.payload[1]); });
    this.wander = setInterval(() => { if (!document.hidden) this.idleLook(); }, 3000);
  },
  feed(x, y) {
    if (Math.abs(x - this.last[0]) < .5 && Math.abs(y - this.last[1]) < .5) return;
    this.last = [x, y]; this.lastMove = Date.now();
    for (const n of Nuqta.all) { if (!n.svg.isConnected) { Nuqta.all.delete(n); continue; } n.lookAt(x, y); }
  },
  idleLook() {
    const quiet = Date.now() - this.lastMove;
    if (quiet > 12000 && Math.random() < .5) {
      for (const n of Nuqta.all) {
        const r = n.svg.getBoundingClientRect();
        n.lookAt(r.left + r.width / 2 + (Math.random() - .5) * 400, r.top + r.height / 2 + (Math.random() - .5) * 200);
      }
    }
  },
};

/* ------------------------------------------------------------------ messages the character says */
const LINES = {
  started: ["يلا نبدأ! أنا معك في «{t}» 💪", "«{t}»؟ اختيار ممتاز، ركّز وأنا أعدّ ⏱️", "بسم الله، انطلقنا في «{t}» ✨", "مهمة جديدة! خلّينا نخلّصها سوا 🌱"],
  stopped: ["أحسنت! {d} من التركيز الحقيقي 👏", "جلسة رائعة: {d} 💛", "سجّلتها لك: {d} في «{t}» ✅"],
  paused: ["استراحة صغيرة؟ أنا هنا لما ترجع ☁️", "خذ نفس… وارجع لي 🌿"],
  resumed: ["رجعنا! نكمل 🔥", "هيا بنا من جديد ✨"],
  break: [
    "صار لك {m} تشتغل! وش رأيك تقوم تمدّ جسمك دقيقتين؟ 🧘",
    "{m} من التركيز 👏 تشرب كوب ماء؟ 💧",
    "عيونك تستاهل راحة: انظر لشيء بعيد ٢٠ ثانية 👀",
    "وقت مثالي لكوب شاي أو قهوة دافئة ☕ تبي؟",
    "أحسنت! {m} متواصلة. قم تمشّى شوي وارجع أقوى 🚶",
    "شوي ماء، شوي هوا، ونرجع للشغل 🌬️",
  ],
  goal: ["🎉 حققت هدف اليوم! فخور فيك جداً", "هدف اليوم ✅ أنت نجم اليوم ⭐"],
  streak: ["🔥 سلسلة {n} أيام متتالية! لا تكسرها", "يوم جديد في السلسلة: {n} 🔥"],
  idle: ["وين رحت؟ 👀 أوقفت المؤقت مؤقتاً لين ترجع", "يبدو أنك أخذت استراحة… أوقفت العدّاد 😴"],
  back: ["أهلاً بعودتك! نكمل «{t}»؟ ▶️", "رجعت! 🌟 اضغط تشغيل لما تكون جاهز"],
  poke: ["هيهي 😆", "أوه! 👀", "أنا صاحي، أنا صاحي!", "دغدغة؟ 🤭", "نعم؟ تبي شي؟ 😊", "ركّز يا بطل 😄"],
  dizzy: ["دوّختني 😵‍💫", "خلاص خلاص! 🌀"],
  idleHello: ["جاهز نبدأ؟ اكتب مهمة واضغط ▶", "وش مهمتنا الحين؟ ✍️"],
};
function line(kind, vars = {}) {
  const arr = LINES[kind] || [""];
  let s = arr[Math.floor(Math.random() * arr.length)];
  for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
  return digits(s);
}
function greeting(name) {
  const h = new Date().getHours();
  const g = h < 5 ? "سهرانين؟" : h < 12 ? "صباح الخير" : h < 17 ? "مساء النور" : "مساء الخير";
  return name ? `${g} يا ${name}` : g;
}

/* ------------------------------------------------------------------ misc */
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function hexA(hex, a) {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map(c => c + c).join("") : h.slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function applyAppTheme(s) {
  document.documentElement.dataset.theme = s.appTheme;
  document.documentElement.style.setProperty("--accent", s.appAccent);
  document.documentElement.style.setProperty("--accent-soft", hexA(s.appAccent, .16));
}
// no default context menu / text drag in the floating windows
function lockdown() {
  document.addEventListener("contextmenu", e => { if (!e.target.closest("input,textarea")) e.preventDefault(); });
  document.addEventListener("keydown", e => { if ((e.ctrlKey && ["r", "p", "f", "g", "u"].includes(e.key.toLowerCase())) || e.key === "F5") e.preventDefault(); });
}
