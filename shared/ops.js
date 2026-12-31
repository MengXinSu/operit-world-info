"use strict";

/**
 * world-info · 共享操作层
 * 工具（sandbox）与设置页 IPC（main）共用：事件增删改、设置保存、预览、汇总。
 */

const w = require("./world.js");

function clean(s, max) {
  return String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max);
}

function clampInt(v, lo, hi, fallback) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
}

function validDate(kind, date) {
  const s = String(date || "").trim();
  if (kind === "solar") {
    const m = /^(\d{2})-(\d{2})$/.exec(s);
    if (!m) return "solar 日期要写成 MM-DD，例如 06-15";
    const mo = +m[1], da = +m[2];
    if (mo < 1 || mo > 12) return "月份超出范围";
    const days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
    if (da < 1 || da > days) return "日期不存在";
    return "";
  }
  if (kind === "lunar") {
    const m = /^(\d{1,2})-(\d{1,2})$/.exec(s);
    if (!m) return "lunar 日期要写成 M-D，例如 8-15";
    const mo = +m[1], da = +m[2];
    if (mo < 1 || mo > 12) return "农历月份超出范围";
    if (da < 1 || da > 30) return "农历日期超出范围";
    return "";
  }
  if (kind === "once") {
    if (!w.parseYMD(s)) return "once 日期要写成 YYYY-MM-DD 且必须真实存在";
    return "";
  }
  if (kind === "festival") {
    if (w.ALL_FESTIVAL_NAMES.indexOf(s) >= 0) return "";
    if (/^(\d{2})-(\d{2})$/.test(s)) {
      const m = /^(\d{2})-(\d{2})$/.exec(s);
      const mo = +m[1], da = +m[2];
      if (mo < 1 || mo > 12) return "月份超出范围";
      const days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
      if (da < 1 || da > days) return "日期不存在";
      return "";
    }
    if (/^(\d{1,2})-(\d{1,2})$/.test(s)) return "";
    if (w.parseYMD(s)) return "";
    return "festival 的 date 写节日名（如 圣诞节）或 MM-DD / M-D / YYYY-MM-DD";
  }
  if (kind === "daily") return "";
  if (kind === "weekly") {
    const parts = String(s || "").split(",");
    let n = 0;
    for (let i = 0; i < parts.length; i++) {
      const v = +String(parts[i]).trim();
      if (v < 1 || v > 7) return "weekly 的 date 写星期几（1-7，逗号分隔），1=周一 7=周日";
      n++;
    }
    if (!n) return "weekly 至少选一天";
    return "";
  }
  if (kind === "monthly") {
    const v = +String(s || "").trim();
    if (!Number.isInteger(v) || v < 1 || v > 31) return "monthly 的 date 写几号（1-31）";
    return "";
  }
  if (kind === "custom") {
    if (!w.parseYMD(s)) return "custom 的 date 写起始日 YYYY-MM-DD";
    return "";
  }
  if (kind === "random") return "";
  if (kind === "random") return "";
  return "kind 只能是 solar | lunar | once | festival | daily | weekly | monthly | custom | random";
}

/* 从参数里取时段：优先 window{from,to}，其次 from/to 两个平铺参数 */
function pickWindow(p) {
  if (p && p.window && typeof p.window === "object") return p.window;
  if (p && (p.from !== undefined || p.to !== undefined)) return { from: p.from, to: p.to };
  return null;
}

/* 时间窗校验：空 = 全天；否则 HH:MM-HH:MM，允许跨午夜 */
function validWindow(win) {
  if (!win || typeof win !== "object") return { ok: true, from: "", to: "" };
  const from = String(win.from == null ? "" : win.from).trim();
  const to = String(win.to == null ? "" : win.to).trim();
  if (!from && !to) return { ok: true, from: "", to: "" };
  const f = w.parseHHMM(from), t = w.parseHHMM(to);
  if (f < 0 || t < 0) return { ok: false, error: "时间要写成 HH:MM，例如 06:00" };
  return { ok: true, from: from, to: to };
}

/* 事件归属默认值：
   - chat_id === "" → 全局（所有对话都生效）
   - chat_id 非空 → 只在该对话生效
   - 没传 → 一律默认挂当前对话（每个会话的约定不同） */
function resolveScope(chatIdInput, kind, currentChatId) {
  if (chatIdInput !== undefined && chatIdInput !== null) {
    return String(chatIdInput).trim();
  }
  return String(currentChatId || "");
}

function snapshotEvent(ev) {
  return {
    id: ev.id,
    title: ev.title,
    kind: ev.kind,
    date: ev.date,
    every: ev.every || 0,
    chance: ev.chance || 0,
    chatId: ev.chatId || "",
    scene: ev.scene && ev.scene.name ? { name: ev.scene.name, desc: ev.scene.desc || "" } : null,
    window: ev.window && typeof ev.window === "object" ? { from: ev.window.from || "", to: ev.window.to || "" } : null,
    remindDays: ev.remindDays || 0,
    todayText: ev.todayText || "",
    reminder: ev.reminder || "",
    enabled: ev.enabled !== false
  };
}

function summarize(world, chatId, now) {
  const today = w.fmtDate(new Date(now));
  const events = (world.events || []).map(function (ev) {
    const nd = w.eventNextDate(ev, today);
    return Object.assign(snapshotEvent(ev), {
      next: nd || null,
      daysUntil: nd ? w.diffDays(today, nd) : null
    });
  });
  return {
    ok: true,
    chatId: chatId,
    scene: (world.scenes && world.scenes[chatId]) || null,
    scenePresets: Array.isArray(world.scenePresets) ? world.scenePresets : [],
    events: events,
    expired: expiredEvents(world, today),
    settings: world.settings,
    today: today,
    world: w.buildBody(world, chatId, now)
  };
}

/* 过期的一次性事件：once 且日期已过，或被手动标记 archived */
function expiredEvents(world, today) {
  const out = [];
  const evs = (world && world.events) || [];
  for (let i = 0; i < evs.length; i++) {
    const ev = evs[i];
    if (!ev) continue;
    if (ev.archived === true) { out.push(ev); continue; }
    if (String(ev.kind || "") === "once" && !(ev.date >= today)) out.push(ev);
  }
  return out;
}

/* 清掉过期的一次性事件（只删 archived 或 once 且已过期的） */
async function pruneExpired(chatId) {
  return w.withLock(async function () {
    const world = await w.readWorld();
    const today = w.fmtDate(new Date());
    const before = (world.events || []).length;
    world.events = (world.events || []).filter(function (ev) {
      if (!ev) return false;
      if (ev.archived === true) return false;
      if (String(ev.kind || "") === "once" && !(ev.date >= today)) return false;
      return true;
    });
    const removed = before - world.events.length;
    if (removed > 0) await w.writeWorld(world);
    return Object.assign(summarize(world, chatId, Date.now()), { removed: removed });
  });
}

async function mutate(action, fn) {
  return w.withLock(async function () {
    const world = await w.readWorld();
    const rt = await w.readRuntime();
    const snap = function () {
      return JSON.stringify({
        events: world.events,
        scenes: world.scenes,
        scenePresets: world.scenePresets
      });
    };
    const beforeState = snap();
    const result = await fn(world, rt);
    const afterState = snap();
    if (beforeState !== afterState) {
      w.pushLog(rt, action, beforeState, afterState);
      await w.writeWorld(world);
      await w.writeRuntime(rt);
    }
    return result;
  });
}

async function doWorldState(chatId, p) {
  const action = String((p && p.action) || "").trim().toLowerCase();
  if (!action) return { ok: false, error: "缺少 action" };
  if (action === "view") {
    const world = await w.readWorld();
    return summarize(world, chatId, Date.now());
  }

  if (action === "prune_expired") {
    return await pruneExpired(chatId);
  }

  if (action === "set_scene") {
    const name = clean(p.name, 60);
    if (!name) return { ok: false, error: "set_scene 需要 name" };
    const desc = clean(p.desc, 200);
    return await mutate("set_scene", async function (world) {
      world.scenes[chatId] = { name: name, desc: desc, at: Date.now() };
      return summarize(world, chatId, Date.now());
    });
  }

  if (action === "clear_scene") {
    return await mutate("clear_scene", async function (world) {
      delete world.scenes[chatId];
      return summarize(world, chatId, Date.now());
    });
  }

  /* ---------- 场景预设 ---------- */

  if (action === "save_scene_preset") {
    const name = clean(p.name, 60);
    if (!name) return { ok: false, error: "预设需要 name" };
    const desc = clean(p.desc, 200);
    return await mutate("save_scene_preset", async function (world) {
      if (!Array.isArray(world.scenePresets)) world.scenePresets = [];
      let found = -1;
      for (let i = 0; i < world.scenePresets.length; i++) {
        const pr = world.scenePresets[i];
        if (pr && String(pr.name) === name) { found = i; break; }
      }
      if (found >= 0) {
        world.scenePresets[found].desc = desc;
        world.scenePresets[found].at = Date.now();
      } else {
        if (world.scenePresets.length >= 40) world.scenePresets.shift();
        world.scenePresets.push({ name: name, desc: desc, at: Date.now() });
      }
      return summarize(world, chatId, Date.now());
    });
  }

  if (action === "remove_scene_preset") {
    const name = clean(p.name, 60);
    if (!name) return { ok: false, error: "需要预设名" };
    return await mutate("remove_scene_preset", async function (world) {
      const list = Array.isArray(world.scenePresets) ? world.scenePresets : [];
      world.scenePresets = list.filter(function (pr) { return !(pr && String(pr.name) === name); });
      return summarize(world, chatId, Date.now());
    });
  }

  if (action === "use_scene_preset") {
    const name = clean(p.name, 60);
    if (!name) return { ok: false, error: "需要预设名" };
    return await mutate("use_scene_preset", async function (world) {
      const list = Array.isArray(world.scenePresets) ? world.scenePresets : [];
      let hit = null;
      for (let i = 0; i < list.length; i++) {
        if (list[i] && String(list[i].name) === name) { hit = list[i]; break; }
      }
      if (!hit) return { ok: false, error: "找不到场景预设：" + name };
      world.scenes[chatId] = { name: hit.name, desc: hit.desc || "", at: Date.now(), preset: true };
      return summarize(world, chatId, Date.now());
    });
  }

  if (action === "add_event") {
    const title = clean(p.title, 60);
    if (!title) return { ok: false, error: "add_event 需要 title" };
    const kind = String(p.kind || "solar").trim().toLowerCase();
    const date = String(p.date || "").trim();
    const bad = validDate(kind, date);
    if (bad) return { ok: false, error: bad };
    if (kind === "once" && date < w.fmtDate(new Date())) {
      return { ok: false, error: "once 日期已过期：" + date };
    }
    const wv = validWindow(pickWindow(p));
    if (!wv.ok) return { ok: false, error: wv.error };
    const rd = Number(p.remind_days);
    const remindDays = Number.isFinite(rd) && rd >= 0 ? Math.min(365, Math.floor(rd)) : 0;
    const ev = {
      id: "ev_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
      title: title,
      kind: kind,
      date: date,
      remindDays: remindDays,
      todayText: clean(p.today_text, 120),
      reminder: clean(p.reminder, 400),
      enabled: p.enabled !== false,
      by: p.by === "user" ? "user" : "ai",
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    if (w.isTimeKind(kind) || kind === "random") {
      ev.window = { from: wv.from, to: wv.to };
      if (kind === "custom") ev.every = Math.max(1, Math.min(366, Math.floor(Number(p.every) || 1)));
      else ev.every = 0;
      if (kind === "random") ev.chance = Math.max(1, Math.min(100, Math.floor(Number(p.chance) || 30)));
      ev.remindDays = 0;
    }
    /* 事件自带场景：那天自动切过去 */
    if (p.scene_name !== undefined) {
      const sn = clean(p.scene_name, 60);
      if (sn) ev.scene = { name: sn, desc: clean(p.scene_desc, 200) };
    }
    /* 归属：chat_id 传空 = 全局；传当前对话 = 只在这个对话生效；不传 = 看 kind 默认 */
    ev.chatId = resolveScope(p.chat_id, kind, chatId);
    return await mutate("add_event", async function (world) {
      world.events.push(ev);
      return summarize(world, chatId, Date.now());
    });
  }

  if (action === "update_event" || action === "remove_event") {
    const id = String(p.id || "").trim();
    if (!id) return { ok: false, error: action + " 需要 id" };
    return await mutate(action, async function (world) {
      let idx = -1;
      for (let i = 0; i < world.events.length; i++) {
        if (world.events[i] && world.events[i].id === id) { idx = i; break; }
      }
      if (idx < 0) return { ok: false, error: "找不到事件：" + id };
      if (action === "remove_event") {
        world.events.splice(idx, 1);
        return summarize(world, chatId, Date.now());
      }
      const ev = world.events[idx];
      if (p.title !== undefined) {
        const t = clean(p.title, 60);
        if (!t) return { ok: false, error: "title 不能为空" };
        ev.title = t;
      }
      if (p.kind !== undefined) {
        const k = String(p.kind).trim().toLowerCase();
        const bad = validDate(k, p.date !== undefined ? p.date : ev.date);
        if (bad) return { ok: false, error: bad };
        ev.kind = k;
      }
      if (p.date !== undefined) {
        const d = String(p.date).trim();
        const bad = validDate(ev.kind, d);
        if (bad) return { ok: false, error: bad };
        ev.date = d;
      }
      if (p.remind_days !== undefined) {
        const rd = Number(p.remind_days);
        if (Number.isFinite(rd) && rd >= 0) ev.remindDays = Math.min(365, Math.floor(rd));
      }
      if (p.today_text !== undefined) ev.todayText = clean(p.today_text, 120);
      if (p.reminder !== undefined) ev.reminder = clean(p.reminder, 400);
      if (p.window !== undefined || p.from !== undefined || p.to !== undefined) {
        const wv = validWindow(pickWindow(p));
        if (!wv.ok) return { ok: false, error: wv.error };
        if (w.isTimeKind(String(ev.kind || ""))) ev.window = { from: wv.from, to: wv.to };
      }
      if (p.every !== undefined && String(ev.kind || "") === "custom") {
        ev.every = Math.max(1, Math.min(366, Math.floor(Number(p.every) || 1)));
      }
      if (p.chance !== undefined && String(ev.kind || "") === "random") {
        ev.chance = Math.max(1, Math.min(100, Math.floor(Number(p.chance) || 30)));
      }
      if (p.scene_name !== undefined) {
        const sn = clean(p.scene_name, 60);
        if (sn) ev.scene = { name: sn, desc: clean(p.scene_desc, 200) };
        else delete ev.scene;
      }
      if (p.chat_id !== undefined) ev.chatId = String(p.chat_id == null ? "" : p.chat_id).trim();
      if (p.enabled !== undefined) ev.enabled = p.enabled !== false;
      ev.updatedAt = Date.now();
      return summarize(world, chatId, Date.now());
    });
  }

  if (action === "set_festival_note") {
    const festival = String(p.festival || "").trim();
    if (!festival) return { ok: false, error: "需要 festival" };
    const note = clean(p.note, 400);
    return await mutate("set_festival_note", async function (world) {
      let idx = -1;
      for (let i = 0; i < world.events.length; i++) {
        const e = world.events[i];
        if (e && e.kind === "festival" && e.date === festival) { idx = i; break; }
      }
      if (!note) {
        if (idx >= 0) world.events.splice(idx, 1);
        return summarize(world, chatId, Date.now());
      }
      if (idx >= 0) {
        world.events[idx].reminder = note;
        world.events[idx].updatedAt = Date.now();
      } else {
        world.events.push({
          id: "ev_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
          title: festival,
          kind: "festival",
          date: festival,
          remindDays: 0,
          todayText: "",
          reminder: note,
          enabled: true,
          by: "ai",
          createdAt: Date.now(),
          updatedAt: Date.now()
        });
      }
      return summarize(world, chatId, Date.now());
    });
  }

  if (action === "save_settings") {
    const patch = {};
    for (let i = 0; i < BOOL_KEYS.length; i++) {
      const k = BOOL_KEYS[i];
      if (p[k] !== undefined) patch[k] = !!p[k];
    }
    if (p.maxCountdown !== undefined) patch.maxCountdown = p.maxCountdown;
    if (p.countdownHorizonDays !== undefined) patch.countdownHorizonDays = p.countdownHorizonDays;
    if (p.template !== undefined) patch.template = p.template;
    if (!Object.keys(patch).length) return { ok: false, error: "save_settings 没有可改的字段" };
    return await saveSettings(chatId, patch);
  }

  if (action === "undo") {
    const steps = Math.max(1, Math.min(20, Math.floor(Number(p.steps) || 1)));
    return await w.withLock(async function () {
      const rt = await w.readRuntime();
      const world = await w.readWorld();
      let undone = 0;
      for (let i = 0; i < steps; i++) {
        const last = rt.log.length ? rt.log[rt.log.length - 1] : null;
        if (!last || !last.before) break;
        try {
          const b = JSON.parse(last.before);
          if (b && Array.isArray(b.events)) world.events = b.events;
          if (b && b.scenes && typeof b.scenes === "object") world.scenes = b.scenes;
          if (b && Array.isArray(b.scenePresets)) world.scenePresets = b.scenePresets;
        } catch (_) { break; }
        rt.log.pop();
        undone++;
      }
      if (undone) {
        await w.writeWorld(world);
        await w.writeRuntime(rt);
      }
      return Object.assign(summarize(world, chatId, Date.now()), { undone: undone });
    });
  }

  return { ok: false, error: "未知 action：" + action };
}

/* ---------------- 设置 ---------------- */

const BOOL_KEYS = [
  "masterEnabled", "injectDate", "injectLunar", "injectScene",
  "injectCountdown", "injectEvents", "injectReminders", "injectActive", "solarTerms"
];

/* ---------------- 导出 / 导入 ---------------- */

async function exportWorld() {
  const world = await w.readWorld();
  return { ok: true, json: JSON.stringify(world, null, 2) };
}

/* 导入：校验结构，保留本对话的 scenes 里其他 chatId；整体覆盖 events/scenePresets/settings */
async function importWorld(text) {
  let parsed = null;
  try { parsed = JSON.parse(String(text || "")); } catch (e) {
    return { ok: false, error: "不是合法的 JSON 文件" };
  }
  if (!parsed || typeof parsed !== "object") return { ok: false, error: "文件内容不是对象" };
  if (!Array.isArray(parsed.events)) return { ok: false, error: "文件里没有 events 数组，不像是世界信息配置" };
  return await w.withLock(async function () {
    const world = await w.readWorld();
    const before = (world.events || []).length;
    const evs = [];
    for (let i = 0; i < parsed.events.length; i++) {
      const ev = parsed.events[i];
      if (!ev || typeof ev !== "object") continue;
      const kind = String(ev.kind || "").toLowerCase();
      if (!ev.title) continue;
      if (!kind) continue;
      evs.push(Object.assign({}, ev, { kind: kind }));
    }
    world.events = evs;
    if (Array.isArray(parsed.scenePresets)) {
      world.scenePresets = parsed.scenePresets.filter(function (p) { return p && p.name; }).map(function (p) {
        return { name: String(p.name), desc: String(p.desc || ""), at: Number(p.at) || Date.now() };
      });
    }
    if (parsed.settings && typeof parsed.settings === "object") {
      world.settings = Object.assign(w.defaultSettings(), parsed.settings);
    }
    await w.writeWorld(world);
    return { ok: true, summary: evs.length + " 条事件 · " + world.scenePresets.length + " 个预设（原来是 " + before + " 条）" };
  });
}

async function saveSettings(chatId, patchInput) {
  return w.withLock(async function () {
    const world = await w.readWorld();
    const s = world.settings;
    const p = patchInput && typeof patchInput === "object" ? patchInput : {};
    for (let i = 0; i < BOOL_KEYS.length; i++) {
      const k = BOOL_KEYS[i];
      if (p[k] !== undefined) s[k] = !!p[k];
    }
    if (p.maxCountdown !== undefined) s.maxCountdown = clampInt(p.maxCountdown, 1, 5, s.maxCountdown || 3);
    if (p.countdownHorizonDays !== undefined) {
      s.countdownHorizonDays = clampInt(p.countdownHorizonDays, 1, 365, s.countdownHorizonDays || 60);
    }
    if (p.template !== undefined) {
      const t = String(p.template || "").slice(0, 2000);
      s.template = t.trim() ? t : w.DEFAULT_TEMPLATE;
    }
    await w.writeWorld(world);
    return summarize(world, chatId, Date.now());
  });
}

/* 某个月的日历格子数据（6 行 × 7 列，周日起） */
function monthGrid(world, year, month, chatId) {
  const y = Number(year), m = Number(month);
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) {
    return { ok: false, error: "month 参数不对" };
  }
  const first = y + "-" + w.pad2(m) + "-01";
  const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const start = w.addDays(first, -firstDow);
  const terms = {};
  try {
    const st = w.solarTermsBetween(start, w.addDays(start, 41));
    for (let i = 0; i < st.length; i++) terms[st[i].date] = st[i].name;
  } catch (_) {}
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const date = w.addDays(start, i);
    const li = w.lunarInfo(date);
    let lunar = "";
    if (li) lunar = li.lunarDay === 1 ? ((li.isLeap ? "闰" : "") + li.lunarMonCN) : li.lunarDayCN;
    const evs = w.eventsOnDate(world, date, chatId);
    cells.push({
      date: date,
      day: +date.slice(8, 10),
      inMonth: +date.slice(5, 7) === m,
      lunar: lunar,
      term: terms[date] || "",
      events: evs.map(function (e) {
        return {
          id: e.id, title: e.title, kind: e.kind, date: e.date,
          every: e.every || 0,
          chance: e.chance || 0,
          chatId: e.chatId || "",
          scene: e.scene && e.scene.name ? { name: e.scene.name, desc: e.scene.desc || "" } : null,
          window: e.window && typeof e.window === "object" ? e.window : null,
          reminder: e.reminder || ""
        };
      })
    });
  }
  return { ok: true, year: y, month: m, cells: cells };
}

async function preview(chatId, templateOverride) {
  const world = await w.readWorld();
  const s = Object.assign({}, world.settings);
  if (templateOverride !== undefined && String(templateOverride).trim()) s.template = String(templateOverride).slice(0, 2000);
  s.masterEnabled = true;
  const copy = Object.assign({}, world, { settings: s });
  return { ok: true, preview: w.buildBody(copy, chatId, Date.now()) };
}

module.exports = {
  clean: clean,
  clampInt: clampInt,
  validDate: validDate,
  validWindow: validWindow,
  snapshotEvent: snapshotEvent,
  summarize: summarize,
  expiredEvents: expiredEvents,
  pruneExpired: pruneExpired,
  doWorldState: doWorldState,
  saveSettings: saveSettings,
  monthGrid: monthGrid,
  exportWorld: exportWorld,
  importWorld: importWorld,
  preview: preview
};
