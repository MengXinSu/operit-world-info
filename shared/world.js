"use strict";

/**
 * world-info · 共享核心
 * main（钩子）与 sandbox（工具）共用：状态读写、指纹、日期算法、渲染。
 */

const DAY_MS = 86400000;

const WORLD_FILE = "world.json";
const RUNTIME_FILE = "runtime.json";

const MAX_BASELINE = 128;
const MAX_PENDING = 8;
const MAX_LOG = 200;
// 等待落盘回执的 pending 有效期：超过就认为那条消息没发出去/没落盘，允许重发
const PENDING_TTL_MS = 10 * 60 * 1000;

const DEFAULT_TEMPLATE = [
  "【世界】{date} {weekday}{lunar}",
  "场景：{scene}",
  "今日：{today}",
  "此刻：{active}",
  "倒计时：{countdown}",
  "约定：{events}",
  "{reminders}"
].join("\n");

/* ---------------- 时间工具 ---------------- */

function pad2(n) {
  return (n < 10 ? "0" : "") + n;
}

function fmtDate(d) {
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}

function parseYMD(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
  if (!m) return null;
  const y = +m[1], mo = +m[2], da = +m[3];
  const d = new Date(y, mo - 1, da);
  if (d.getFullYear() !== y || d.getMonth() !== mo - 1 || d.getDate() !== da) return null;
  return { y: y, m: mo, d: da };
}

function ymdToUTC(y, m, d) {
  return Date.UTC(y, m - 1, d);
}

function diffDays(aYmd, bYmd) {
  const a = parseYMD(aYmd), b = parseYMD(bYmd);
  if (!a || !b) return NaN;
  return Math.round((ymdToUTC(b.y, b.m, b.d) - ymdToUTC(a.y, a.m, a.d)) / DAY_MS);
}

function addDays(ymd, n) {
  const p = parseYMD(ymd);
  if (!p) return "";
  const d = new Date(Date.UTC(p.y, p.m - 1, p.d) + n * DAY_MS);
  return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
}

const WEEKDAYS = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];

function weekdayOf(ymd) {
  const p = parseYMD(ymd);
  if (!p) return "";
  return WEEKDAYS[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()];
}

function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/* ---------------- 节日表 ---------------- */

const SOLAR_FESTIVALS = [
  { name: "元旦", m: 1, d: 1 },
  { name: "情人节", m: 2, d: 14 },
  { name: "妇女节", m: 3, d: 8 },
  { name: "劳动节", m: 5, d: 1 },
  { name: "儿童节", m: 6, d: 1 },
  { name: "国庆节", m: 10, d: 1 },
  { name: "平安夜", m: 12, d: 24 },
  { name: "圣诞节", m: 12, d: 25 },
  { name: "跨年夜", m: 12, d: 31 }
];

const LUNAR_FESTIVALS = [
  { name: "春节", m: 1, d: 1 },
  { name: "元宵节", m: 1, d: 15 },
  { name: "龙抬头", m: 2, d: 2 },
  { name: "端午节", m: 5, d: 5 },
  { name: "七夕", m: 7, d: 7 },
  { name: "中元节", m: 7, d: 15 },
  { name: "中秋节", m: 8, d: 15 },
  { name: "重阳节", m: 9, d: 9 },
  { name: "腊八节", m: 12, d: 8 }
];

const ALL_FESTIVAL_NAMES = SOLAR_FESTIVALS.map(function (x) { return x.name; })
  .concat(LUNAR_FESTIVALS.map(function (x) { return x.name; }))
  .concat(["除夕"]);

/* ---------------- chinese-days（懒加载） ---------------- */

let _cd;
function chineseDays() {
  if (_cd === undefined) {
    try { _cd = require("../vendor/chinese-days.min.js"); } catch (e) { _cd = null; }
  }
  return _cd;
}

function lunarInfo(ymd) {
  const cd = chineseDays();
  if (!cd || typeof cd.getLunarDate !== "function") return null;
  try {
    const r = cd.getLunarDate(ymd);
    if (!r || !r.lunarYear || r.lunarMon < 1 || r.lunarDay < 1) return null;
    return r;
  } catch (e) {
    return null;
  }
}

function lunarText(ymd) {
  const r = lunarInfo(ymd);
  if (!r) return "";
  const m = String(r.lunarMonCN || "");
  const d = String(r.lunarDayCN || "");
  if (!m || !d || m.indexOf("undefined") >= 0 || d.indexOf("undefined") >= 0) return "";
  return (r.isLeap ? "闰" : "") + m + d;
}

function lunarToSolar(y, m, d) {
  const cd = chineseDays();
  if (!cd || typeof cd.getSolarDateFromLunar !== "function") return "";
  try {
    const r = cd.getSolarDateFromLunar(y + "-" + m + "-" + d);
    return r && r.date ? String(r.date) : "";
  } catch (e) {
    return "";
  }
}

function solarTermsBetween(from, to) {
  const cd = chineseDays();
  if (!cd || typeof cd.getSolarTerms !== "function") return [];
  try {
    const r = cd.getSolarTerms(from, to);
    return Array.isArray(r) ? r : [];
  } catch (e) {
    return [];
  }
}

/* ---------------- 下次日期 ---------------- */

function nextSolarFestivalDate(m, d, today) {
  const p = parseYMD(today);
  if (!p) return "";
  for (let k = 0; k < 2; k++) {
    const y = p.y + k;
    let dd = d;
    if (m === 2 && d === 29) dd = isLeapYear(y) ? 29 : 28;
    const cand = y + "-" + pad2(m) + "-" + pad2(dd);
    if (cand >= today) return cand;
  }
  return "";
}

function nextLunarFestivalDate(m, d, today) {
  const li = lunarInfo(today);
  if (!li) return "";
  for (let k = 0; k < 3; k++) {
    const s = lunarToSolar(li.lunarYear + k, m, d);
    if (s && s >= today) return s;
  }
  return "";
}

function nextChuxiDate(today) {
  const li = lunarInfo(today);
  if (!li) return "";
  for (let k = 0; k < 3; k++) {
    const first = lunarToSolar(li.lunarYear + k + 1, 1, 1);
    if (!first) continue;
    const eve = addDays(first, -1);
    if (eve && eve >= today) return eve;
  }
  return "";
}

function festivalNextDate(name, today) {
  for (let i = 0; i < SOLAR_FESTIVALS.length; i++) {
    const f = SOLAR_FESTIVALS[i];
    if (f.name === name) return nextSolarFestivalDate(f.m, f.d, today);
  }
  for (let i = 0; i < LUNAR_FESTIVALS.length; i++) {
    const f = LUNAR_FESTIVALS[i];
    if (f.name === name) return nextLunarFestivalDate(f.m, f.d, today);
  }
  if (name === "除夕") return nextChuxiDate(today);
  return "";
}

/* ---------------- 时段型事件（daily / weekly / monthly / custom） ---------------- */

function isTimeKind(kind) {
  return kind === "daily" || kind === "weekly" || kind === "monthly" || kind === "custom";
}

function parseHHMM(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s == null ? "" : s).trim());
  if (!m) return -1;
  const h = +m[1], mi = +m[2];
  if (h < 0 || h > 23 || mi < 0 || mi > 59) return -1;
  return h * 60 + mi;
}

/* 周一=1 … 周日=7 */
function isoDow(ymd) {
  const p = parseYMD(ymd);
  if (!p) return 0;
  const d = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
  return d === 0 ? 7 : d;
}

/* 今天是否命中重复规则（不含时段判断） */
function repeatHitsToday(ev, today) {
  const kind = String((ev && ev.kind) || "");
  if (kind === "daily") return true;
  if (kind === "weekly") {
    const dow = isoDow(today);
    const parts = String(ev.date || "").split(",");
    for (let i = 0; i < parts.length; i++) {
      if (+String(parts[i]).trim() === dow) return true;
    }
    return false;
  }
  if (kind === "monthly") {
    const want = +String(ev.date || "").trim();
    const day = +String(today).slice(8, 10);
    return want >= 1 && want <= 31 && day === want;
  }
  if (kind === "custom") {
    const n = Math.max(1, Math.floor(Number(ev.every) || 1));
    const anchor = String(ev.date || "").trim();
    if (!parseYMD(anchor)) return false;
    const diff = diffDays(anchor, today);
    return diff >= 0 && diff % n === 0;
  }
  return false;
}

/* 时段型事件的下一次日期（用于倒计时） */
function nextTimeKindDate(ev, today) {
  const kind = String((ev && ev.kind) || "");
  if (kind === "daily") return today;
  if (kind === "weekly") {
    const want = [];
    const parts = String(ev.date || "").split(",");
    for (let i = 0; i < parts.length; i++) {
      const v = +String(parts[i]).trim();
      if (v >= 1 && v <= 7) want.push(v);
    }
    if (!want.length) return "";
    const cur = isoDow(today);
    let best = 0;
    for (let i = 0; i < want.length; i++) {
      let d = want[i] - cur;
      if (d < 0) d += 7;
      if (!best || d < best) best = d;
    }
    return addDays(today, best);
  }
  if (kind === "monthly") {
    const want = +String(ev.date || "").trim();
    if (!(want >= 1 && want <= 31)) return "";
    const p = parseYMD(today);
    if (!p) return "";
    for (let k = 0; k < 3; k++) {
      const y = p.y, m = p.m + k;
      const yy = y + Math.floor((m - 1) / 12);
      const mm = ((m - 1) % 12) + 1;
      const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
      const day = Math.min(want, last);
      const cand = yy + "-" + pad2(mm) + "-" + pad2(day);
      if (cand >= today) return cand;
    }
    return "";
  }
  if (kind === "custom") {
    const n = Math.max(1, Math.floor(Number(ev.every) || 1));
    const anchor = String(ev.date || "").trim();
    if (!parseYMD(anchor)) return "";
    const diff = diffDays(anchor, today);
    if (diff <= 0) return anchor >= today ? anchor : addDays(anchor, Math.ceil((0 - diff + 1) / n) * n);
    const r = diff % n;
    return r === 0 ? today : addDays(today, n - r);
  }
  return "";
}

/* 此刻是否落在 window 里（没配 window 就是全天） */
function inWindow(ev, nowMin) {
  const win = ev && ev.window;
  if (!win || typeof win !== "object") return true;
  const f = parseHHMM(win.from), t = parseHHMM(win.to);
  if (f < 0 || t < 0 || f === t) return true;
  if (f < t) return nowMin >= f && nowMin < t;
  return nowMin >= f || nowMin < t; /* 跨午夜，例如 22:00-02:00 */
}

/* 随机型事件：按「事件 id + 日期」做稳定哈希，同一天结果不变 */
function randomHits(ev, today) {
  const chance = Math.max(1, Math.min(100, Math.floor(Number(ev && ev.chance) || 30)));
  const seed = String((ev && ev.id) || "") + "|" + today;
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return (h % 100) < chance;
}

/* 今天是否命中（不含时段判断）：时段型看重复规则，随机型看抽签，其余看 eventNextDate */
function eventTriggersToday(ev, today) {
  if (!ev || ev.enabled === false) return false;
  const kind = String(ev.kind || "");
  if (isTimeKind(kind)) return repeatHitsToday(ev, today);
  if (kind === "random") return randomHits(ev, today);
  return eventNextDate(ev, today) === today;
}

/* 这条事件此刻是否生效（命中今天 + 落在时间窗里） */
function eventActiveNow(ev, today, nowMin) {
  if (!ev || ev.enabled === false) return false;
  const kind = String(ev.kind || "");
  if (!isTimeKind(kind) && kind !== "random") return false;
  if (!eventTriggersToday(ev, today)) return false;
  return inWindow(ev, nowMin);
}

/* 事件归属：chatId 为空 = 全局（所有对话都生效）；有值 = 只在该对话生效 */
function eventInScope(ev, chatId) {
  if (!ev) return false;
  if (!ev.chatId) return true;
  return String(ev.chatId) === String(chatId || "");
}

/* 今天该用哪个场景：事件里带 scene 的、且此刻生效的，第一条优先 */
function sceneOverride(world, chatId, today, nowMin) {
  const evs = (world && world.events) || [];
  for (let i = 0; i < evs.length; i++) {
    const ev = evs[i];
    if (!ev || ev.enabled === false) continue;
    if (!eventInScope(ev, chatId)) continue;
    if (!ev.scene || !ev.scene.name) continue;
    if (!eventTriggersToday(ev, today)) continue;
    if (!inWindow(ev, nowMin)) continue;
    return { name: ev.scene.name, desc: ev.scene.desc || "", by: ev.title || "", eventId: ev.id || "" };
  }
  return null;
}

function eventNextDate(ev, today) {
  if (!ev || ev.enabled === false) return "";
  const kind = String(ev.kind || "");
  if (isTimeKind(kind) || kind === "random") return "";
  if (kind === "festival") {
    const d = String(ev.date || "").trim();
    if (ALL_FESTIVAL_NAMES.indexOf(d) >= 0) return festivalNextDate(d, today);
    const m = /^(\d{2})-(\d{2})$/.exec(d);
    if (m) return nextSolarFestivalDate(+m[1], +m[2], today);
    if (parseYMD(d)) return d >= today ? d : "";
    return "";
  }
  if (kind === "once") {
    return parseYMD(ev.date) && ev.date >= today ? ev.date : "";
  }
  if (kind === "solar") {
    const m = /^(\d{2})-(\d{2})$/.exec(String(ev.date || ""));
    if (!m) return "";
    return nextSolarFestivalDate(+m[1], +m[2], today);
  }
  if (kind === "lunar") {
    const m = /^(\d{1,2})-(\d{1,2})$/.exec(String(ev.date || ""));
    if (!m) return "";
    return nextLunarFestivalDate(+m[1], +m[2], today);
  }
  return "";
}

/* ---------------- 指纹 ---------------- */

function fp(text) {
  let h = 0x811c9dc5;
  const s = String(text || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return ("00000000" + h.toString(16)).slice(-8);
}

/* ---------------- 默认值 ---------------- */

function defaultSettings() {
  return {
    masterEnabled: true,
    injectDate: true,
    injectLunar: true,
    injectScene: true,
    injectCountdown: true,
    injectEvents: true,
    injectReminders: true,
    injectActive: true,
    solarTerms: false,
    maxCountdown: 3,
    countdownHorizonDays: 60,
    template: DEFAULT_TEMPLATE
  };
}

function emptyWorld() {
  return { version: 1, scenes: {}, scenePresets: [], events: [], settings: defaultSettings() };
}

function emptyRuntime() {
  return { version: 1, baseline: {}, pending: {}, log: [] };
}

/* ---------------- 目录与文件 ---------------- */

function dirCandidates() {
  const out = [];
  try {
    if (typeof getPluginConfigDir === "function") {
      const d = getPluginConfigDir();
      if (d) out.push(String(d));
    }
  } catch (_) {}
  try {
    if (typeof getPluginConfigDir === "function") {
      const d = getPluginConfigDir("com.viya.world_info");
      if (d) out.push(String(d));
    }
  } catch (_) {}
  try {
    if (typeof ToolPkg !== "undefined" && ToolPkg && typeof ToolPkg.getConfigDir === "function") {
      const d = ToolPkg.getConfigDir();
      if (d) out.push(String(d));
    }
  } catch (_) {}
  try {
    if (typeof getConfigDir === "function") {
      const d = getConfigDir();
      if (d) out.push(String(d));
    }
  } catch (_) {}
  return out;
}

function getStateDir() {
  const c = dirCandidates();
  return c.length ? c[0] : "";
}

function filePath(name) {
  const d = getStateDir();
  if (!d) throw new Error("无法确定插件配置目录");
  return d.replace(/\/+$/, "") + "/" + name;
}

function errText(e) {
  if (!e) return "unknown";
  return e && e.message ? String(e.message) : String(e);
}

let _lock = Promise.resolve();
function withLock(fn) {
  const run = _lock.then(fn, fn);
  _lock = run.then(function () {}, function () {});
  return run;
}

async function readJson(path, fallback) {
  try {
    const r = await Tools.Files.read(path);
    const c = r && r.content != null ? String(r.content) : "";
    if (!c.trim()) return fallback;
    const p = JSON.parse(c);
    return p && typeof p === "object" ? p : fallback;
  } catch (e) {
    return fallback;
  }
}

let _seq = 0;
async function writeJson(path, obj) {
  const text = JSON.stringify(obj, null, 2);
  _seq++;
  const tmp = path + ".tmp." + Date.now() + "-" + _seq;
  await Tools.Files.write(tmp, text, false);
  let back = "";
  try {
    const r = await Tools.Files.read(tmp);
    back = r && r.content != null ? String(r.content) : "";
  } catch (e) {
    try { await Tools.Files.deleteFile(tmp); } catch (_) {}
    throw new Error("临时文件回读失败: " + errText(e));
  }
  if (back.length !== text.length) {
    try { await Tools.Files.deleteFile(tmp); } catch (_) {}
    throw new Error("临时文件回读校验失败（长度不符）");
  }
  await Tools.Files.move(tmp, path);
}

/* ---------------- 状态读写 ---------------- */

async function readWorld() {
  const raw = await readJson(filePath(WORLD_FILE), null);
  const w = raw && typeof raw === "object" ? raw : {};
  return {
    version: 1,
    scenes: w.scenes && typeof w.scenes === "object" ? w.scenes : {},
    scenePresets: Array.isArray(w.scenePresets) ? w.scenePresets : [],
    events: Array.isArray(w.events) ? w.events : [],
    settings: Object.assign(defaultSettings(), w.settings && typeof w.settings === "object" ? w.settings : {})
  };
}

async function writeWorld(world) {
  await writeJson(filePath(WORLD_FILE), world);
}

async function readRuntime() {
  const raw = await readJson(filePath(RUNTIME_FILE), null);
  const r = raw && typeof raw === "object" ? raw : {};
  return {
    version: 1,
    baseline: r.baseline && typeof r.baseline === "object" ? r.baseline : {},
    pending: r.pending && typeof r.pending === "object" ? r.pending : {},
    log: Array.isArray(r.log) ? r.log : []
  };
}

async function writeRuntime(rt) {
  await writeJson(filePath(RUNTIME_FILE), rt);
}

/* ---------------- 渲染 ---------------- */

/* 某一天命中的所有事件（含时段型）；chatId 给了就只算该对话的（+全局） */
function eventsOnDate(world, date, chatId) {
  const out = [];
  const evs = (world && world.events) || [];
  for (let i = 0; i < evs.length; i++) {
    const ev = evs[i];
    if (!ev || ev.enabled === false) continue;
    if (chatId !== undefined && !eventInScope(ev, chatId)) continue;
    const kind = String(ev.kind || "");
    if (isTimeKind(kind) || kind === "random") {
      if (eventTriggersToday(ev, date)) out.push(ev);
    } else if (eventNextDate(ev, date) === date) {
      out.push(ev);
    }
  }
  return out;
}

/* 模板变量：{title} {date} {days} {weekday} {lunar} */
function fillVars(text, ev, today) {
  const s = String(text == null ? "" : text);
  if (!s) return "";
  const nd = eventNextDate(ev, today);
  const target = nd || today;
  const days = nd ? String(diffDays(today, nd)) : "0";
  const p = parseYMD(target);
  const md = p ? (p.m + " 月 " + p.d + " 日") : target;
  return s
    .replace(/\{title\}/g, String((ev && ev.title) || ""))
    .replace(/\{date\}/g, target)
    .replace(/\{md\}/g, md)
    .replace(/\{days\}/g, days)
    .replace(/\{weekday\}/g, weekdayOf(target))
    .replace(/\{lunar\}/g, lunarText(target));
}

function buildBody(world, chatId, nowMs) {
  const s = world && world.settings ? world.settings : {};
  if (s.masterEnabled === false) return "";
  const nowDate = new Date(nowMs);
  const today = fmtDate(nowDate);
  const nowMin = nowDate.getHours() * 60 + nowDate.getMinutes();
  const wd = weekdayOf(today);
  const lunar = s.injectLunar !== false ? lunarText(today) : "";
  const lunarPart = lunar ? " · 农历" + lunar : "";

  /* 场景：事件触发的优先（比如约定今天去海边），否则用当前场景 */
  let scene = "";
  let sc = null;
  const ovr = sceneOverride(world, chatId, today, nowMin);
  if (ovr) sc = ovr;
  else if (world.scenes) sc = world.scenes[chatId] || null;
  if (s.injectScene === false) sc = null;
  if (sc && (sc.name || sc.desc)) {
    scene = [sc.name, sc.desc].filter(Boolean).join(" · ");
  }

  /* 今日：用户加过的事件（节日类事件也在其中）+ 节气（可选） */
  const todays = [];
  if (s.solarTerms) {
    const st = solarTermsBetween(today, today);
    for (let i = 0; i < st.length; i++) todays.push(st[i].name);
  }
  if (s.injectEvents !== false) {
    const evs = world.events || [];
    for (let i = 0; i < evs.length; i++) {
      const ev = evs[i];
      if (!ev || ev.enabled === false) continue;
      if (!eventInScope(ev, chatId)) continue;
      if (eventNextDate(ev, today) !== today) continue;
      if (ev.kind === "once" && !ev.todayText) continue;
      if (ev.kind === "festival") { todays.push(ev.title); continue; }
      todays.push(fillVars(ev.todayText || ("今天是" + ev.title), ev, today));
    }
  }

  /* 倒计时：节气（可选）+ 用户事件（含节日事件，按 remindDays 窗口） */
  const horizon = Number(s.countdownHorizonDays) > 0 ? Number(s.countdownHorizonDays) : 60;
  const maxCd = Number(s.maxCountdown) > 0 ? Number(s.maxCountdown) : 3;
  const pool = [];
  if (s.injectCountdown !== false) {
    if (s.solarTerms) {
      const st = solarTermsBetween(today, addDays(today, horizon));
      for (let i = 0; i < st.length; i++) {
        const du = diffDays(today, st[i].date);
        if (du > 0 && du <= horizon) pool.push({ name: st[i].name, days: du });
      }
    }
    const evs = world.events || [];
    for (let i = 0; i < evs.length; i++) {
      const ev = evs[i];
      if (!ev || ev.enabled === false) continue;
      if (!eventInScope(ev, chatId)) continue;
      if (ev.kind === "once") continue;
      const kind = String(ev.kind || "");
      let d = "";
      if (isTimeKind(kind)) {
        /* 每天/每周/每月/自定义：也能进倒计时（每天当天不算） */
        if (kind === "daily") continue;
        d = nextTimeKindDate(ev, today);
      } else if (kind === "random") {
        continue;
      } else {
        d = eventNextDate(ev, today);
      }
      if (!d) continue;
      const du = diffDays(today, d);
      const rd = Number(ev.remindDays) || 0;
      if (du > 0 && du <= rd && du <= horizon) pool.push({ name: ev.title, days: du });
    }
  }
  const seenCd = {};
  const pool2 = [];
  for (let i = 0; i < pool.length; i++) {
    const k = pool[i].name + "|" + pool[i].days;
    if (seenCd[k]) continue;
    seenCd[k] = 1;
    pool2.push(pool[i]);
  }
  pool2.sort(function (a, b) {
    if (a.days !== b.days) return a.days - b.days;
    return String(a.name).localeCompare(String(b.name));
  });
  const countdown = pool2.slice(0, maxCd).map(function (x) {
    return x.name + " " + x.days + " 天";
  }).join(" · ");

  /* 此刻：时段型事件（每天/每周/每月/自定义）+ 随机事件，在当前时间窗内生效的 */
  const activeLines = [];
  if (s.injectActive !== false) {
    const evs = world.events || [];
    for (let i = 0; i < evs.length; i++) {
      const ev = evs[i];
      if (!ev || ev.enabled === false) continue;
      if (!eventInScope(ev, chatId)) continue;
      const kind = String(ev.kind || "");
      if (!isTimeKind(kind) && kind !== "random") continue;
      if (!eventActiveNow(ev, today, nowMin)) continue;
      const win = ev.window && typeof ev.window === "object" ? ev.window : null;
      const span = win && parseHHMM(win.from) >= 0 && parseHHMM(win.to) >= 0 && parseHHMM(win.from) !== parseHHMM(win.to)
        ? "（" + win.from + "-" + win.to + "）" : "";
      activeLines.push((ev.todayText || ev.title) + span);
    }
  }
  const activeText = activeLines.join(" · ");

  /* 约定（一次性事件） */
  const onceLines = [];
  if (s.injectEvents !== false) {
    const evs = world.events || [];
    for (let i = 0; i < evs.length; i++) {
      const ev = evs[i];
      if (!ev || ev.enabled === false || ev.kind !== "once") continue;
      if (!eventInScope(ev, chatId)) continue;
      const d = eventNextDate(ev, today);
      if (!d) continue;
      const du = diffDays(today, d);
      if (!(du >= 0)) continue;
      const rd = Number(ev.remindDays) || 0;
      if (du > rd) continue;
      onceLines.push(du === 0
        ? ev.title + " " + d + "（今天）"
        : ev.title + " " + d + "（还有 " + du + " 天）");
    }
  }
  const events = onceLines.join(" · ");

  /* 提醒（当天 / 提前 remindDays 天内） */
  const reminders = [];
  if (s.injectReminders !== false) {
    const evs = world.events || [];
    for (let i = 0; i < evs.length; i++) {
      const ev = evs[i];
      if (!ev || ev.enabled === false) continue;
      if (!eventInScope(ev, chatId)) continue;
      if (!ev.reminder) continue;
      if (!eventTriggersToday(ev, today)) continue;
      const text = fillVars(String(ev.reminder), ev, today);
      if (text) reminders.push(text);
    }
  }
  let remindersText = "";
  if (reminders.length) {
    let total = 0;
    const out = [];
    for (let i = 0; i < reminders.length; i++) {
      const line = "提醒：" + reminders[i];
      if (total + line.length > 800) break;
      total += line.length;
      out.push(line);
    }
    remindersText = out.join("\n");
  }

  /* 模板 */
  const tpl = String(s.template || DEFAULT_TEMPLATE);
  const lines = tpl.split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    let t = lines[i]
      .replace(/\{date\}/g, today)
      .replace(/\{weekday\}/g, wd)
      .replace(/\{lunar\}/g, lunarPart)
      .replace(/\{scene\}/g, scene)
      .replace(/\{today\}/g, todays.join(" · "))
      .replace(/\{countdown\}/g, countdown)
      .replace(/\{events\}/g, events)
      .replace(/\{reminders\}/g, remindersText)
      .replace(/\{active\}/g, activeText);
    if (!t.trim()) continue;
    if (/^[^：:【】]*[：:]\s*$/.test(t.trim())) continue;
    const subs = t.split("\n");
    for (let j = 0; j < subs.length; j++) {
      const sub = subs[j].replace(/\s+$/, "");
      if (sub.trim()) out.push(sub);
    }
  }
  return out.join("\n");
}

/* ---------------- 写入辅助 ---------------- */

function pushLog(rt, action, before, after) {
  if (!Array.isArray(rt.log)) rt.log = [];
  rt.log.push({ ts: Date.now(), action: action, before: before, after: after });
  while (rt.log.length > MAX_LOG) rt.log.shift();
}

function pruneBaseline(rt) {
  const keys = Object.keys(rt.baseline || {});
  if (keys.length <= MAX_BASELINE) return;
  keys.sort(function (a, b) {
    return (rt.baseline[a].at || 0) - (rt.baseline[b].at || 0);
  });
  const drop = keys.length - MAX_BASELINE;
  for (let i = 0; i < drop; i++) delete rt.baseline[keys[i]];
}

async function pushPending(chatId, entry) {
  return withLock(async function () {
    const rt = await readRuntime();
    if (!Array.isArray(rt.pending[chatId])) rt.pending[chatId] = [];
    rt.pending[chatId].push(entry);
    while (rt.pending[chatId].length > MAX_PENDING) rt.pending[chatId].shift();
    await writeRuntime(rt);
    return true;
  });
}

async function confirmPending(chatId, id) {
  return withLock(async function () {
    const rt = await readRuntime();
    const arr = Array.isArray(rt.pending[chatId]) ? rt.pending[chatId] : [];
    let idx = -1;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] && arr[i].id === id) { idx = i; break; }
    }
    if (idx < 0) return false;
    const hit = arr[idx];
    rt.baseline[chatId] = {
      fp: hit.fp,
      date: hit.date || "",
      id: hit.id,
      at: Date.now()
    };
    rt.pending[chatId] = arr.slice(idx + 1);
    pruneBaseline(rt);
    await writeRuntime(rt);
    return true;
  });
}

/* ---------------- 导出 ---------------- */

module.exports = {
  MAX_BASELINE: MAX_BASELINE,
  MAX_PENDING: MAX_PENDING,
  MAX_LOG: MAX_LOG,
  PENDING_TTL_MS: PENDING_TTL_MS,
  DAY_MS: DAY_MS,
  WORLD_FILE: WORLD_FILE,
  RUNTIME_FILE: RUNTIME_FILE,
  DEFAULT_TEMPLATE: DEFAULT_TEMPLATE,
  SOLAR_FESTIVALS: SOLAR_FESTIVALS,
  LUNAR_FESTIVALS: LUNAR_FESTIVALS,
  ALL_FESTIVAL_NAMES: ALL_FESTIVAL_NAMES,
  pad2: pad2,
  fmtDate: fmtDate,
  parseYMD: parseYMD,
  diffDays: diffDays,
  addDays: addDays,
  weekdayOf: weekdayOf,
  isLeapYear: isLeapYear,
  chineseDays: chineseDays,
  lunarInfo: lunarInfo,
  lunarText: lunarText,
  lunarToSolar: lunarToSolar,
  solarTermsBetween: solarTermsBetween,
  nextSolarFestivalDate: nextSolarFestivalDate,
  nextLunarFestivalDate: nextLunarFestivalDate,
  nextChuxiDate: nextChuxiDate,
  festivalNextDate: festivalNextDate,
  eventNextDate: eventNextDate,
  nextTimeKindDate: nextTimeKindDate,
  fillVars: fillVars,
  fp: fp,
  defaultSettings: defaultSettings,
  emptyWorld: emptyWorld,
  emptyRuntime: emptyRuntime,
  getStateDir: getStateDir,
  filePath: filePath,
  errText: errText,
  withLock: withLock,
  readWorld: readWorld,
  writeWorld: writeWorld,
  readRuntime: readRuntime,
  writeRuntime: writeRuntime,
  buildBody: buildBody,
  isTimeKind: isTimeKind,
  parseHHMM: parseHHMM,
  isoDow: isoDow,
  repeatHitsToday: repeatHitsToday,
  inWindow: inWindow,
  eventActiveNow: eventActiveNow,
  eventInScope: eventInScope,
  randomHits: randomHits,
  eventTriggersToday: eventTriggersToday,
  sceneOverride: sceneOverride,
  eventsOnDate: eventsOnDate,
  pushLog: pushLog,
  pushPending: pushPending,
  confirmPending: confirmPending,
  pruneBaseline: pruneBaseline
};
