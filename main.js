"use strict";

/**
 * world-info · main 入口（main 上下文）
 * 注册钩子：发送前按天注入「世界块」；消息落盘回执确认 baseline。
 * 另外注册设置页（Compose DSL）与 IPC 通道 world_info.request。
 */

const w = require("./shared/world.js");
const ops = require("./shared/ops.js");

const ATTACH_ID_PREFIX = "world_state_";
const ATTACH_FILE_NAME = "世界信息";
const SETTINGS_ROUTE = "toolpkg:com.viya.world_info:ui:world_info_settings";
const SETTINGS_TITLE = { zh: "世界信息", en: "World Info" };

function escXml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function chatIdOf(payload) {
  const ctx = payload && payload.metadata && payload.metadata.executionContext;
  return String((payload && payload.chatId) || (ctx && ctx.chatId) || "").trim();
}

function currentChatId() {
  try {
    if (typeof getChatId === "function") {
      const id = getChatId();
      if (id) return String(id);
    }
  } catch (_) {}
  return "";
}

/** 当前对话未知时，退回到最近写入 baseline 的那个对话（只用于设置页展示）。 */
async function resolveUiChatId(explicit) {
  if (explicit) return String(explicit);
  const cur = currentChatId();
  if (cur) return cur;
  try {
    const rt = await w.readRuntime();
    let best = "";
    let bestAt = -1;
    const keys = Object.keys(rt.baseline || {});
    for (let i = 0; i < keys.length; i++) {
      const at = Number(rt.baseline[keys[i]].at) || 0;
      if (at > bestAt) { bestAt = at; best = keys[i]; }
    }
    return best;
  } catch (_) {
    return "";
  }
}

/**
 * promptInputHook：before_process → 把世界块拼到 processedInput 尾部。
 * 返回 null = 不注入。
 */
async function onPromptInput(input) {
  try {
    const payload = (input && input.eventPayload) || {};
    const stage = String(payload.stage || (input && input.eventName) || "");
    if (stage !== "before_process") return null;

    const text = String(payload.processedInput != null ? payload.processedInput : (payload.rawInput || ""));
    if (!text.trim()) return null;
    if (text.indexOf('id="' + ATTACH_ID_PREFIX) >= 0) return null;

    const chatId = chatIdOf(payload);
    if (!chatId) return null;

    const world = await w.readWorld();
    const now = Date.now();
    const body = w.buildBody(world, chatId, now);
    if (!body) return null;

    const rt = await w.readRuntime();
    const base = rt.baseline && rt.baseline[chatId];
    const fp = w.fp(body);
    if (base && base.fp === fp) return null;

    // 已发出、等待回执的同指纹条目：避免回执到达前重复发
    const pend = Array.isArray(rt.pending[chatId]) ? rt.pending[chatId] : [];
    for (let i = 0; i < pend.length; i++) {
      if (pend[i] && pend[i].fp === fp && (now - (pend[i].at || 0)) < w.PENDING_TTL_MS) return null;
    }

    const id = ATTACH_ID_PREFIX + now;
    const tag = '<attachment id="' + escXml(id) +
      '" filename="' + escXml(ATTACH_FILE_NAME) +
      '" type="text/plain" size="' + body.length + '">' + escXml(body) + "</attachment>";

    await w.pushPending(chatId, { id: id, fp: fp, date: w.fmtDate(new Date(now)), at: now });
    return text.replace(/\s+$/, "") + " " + tag;
  } catch (e) {
    try { console.warn("[world_info] promptInput error: " + w.errText(e)); } catch (_) {}
    return null;
  }
}

/** message_persisted：用户消息落盘 → 若带我们的 id，写 baseline。 */
async function onMessagePersisted(input) {
  try {
    const p = (input && input.eventPayload) || {};
    if (input && input.eventName && input.eventName !== "message_persisted") return;
    if (String(p.sender || "").toLowerCase() !== "user") return;
    const chatId = String(p.chatId || "").trim();
    const content = String(p.content || "");
    if (!chatId || !content) return;
    const re = new RegExp('id="(' + ATTACH_ID_PREFIX + '[0-9]+)"');
    const m = re.exec(content);
    if (!m) return;
    await w.confirmPending(chatId, m[1]);
  } catch (e) {
    try { console.warn("[world_info] messagePersisted error: " + w.errText(e)); } catch (_) {}
  }
}

/** 菜单开关：读/切 settings.masterEnabled */
async function onInputMenuToggle(input) {
  const action = String((input && input.eventPayload && input.eventPayload.action) || "").toLowerCase();
  try {
    if (action === "toggle") {
      await w.withLock(async function () {
        const world = await w.readWorld();
        world.settings.masterEnabled = world.settings.masterEnabled === false;
        await w.writeWorld(world);
      });
      return [];
    }
    if (action !== "create") return [];
    const world = await w.readWorld();
    const on = world.settings.masterEnabled !== false;
    return [{
      id: "world_info_toggle",
      icon: "public",
      title: "世界信息",
      description: "按天注入世界：日期、农历、场景、节日、约定与提醒",
      isChecked: on
    }];
  } catch (e) {
    return [];
  }
}

/* ---------------- 设置页 IPC ---------------- */

/* 用 Tools.Chat 拿对话标题（拿不到就退回 id 前 8 位） */
async function chatTitleOf(id) {
  if (!id) return "";
  try {
    if (typeof Tools !== "undefined" && Tools && Tools.Chat && typeof Tools.Chat.listChats === "function") {
      const res = await Tools.Chat.listChats({ chat_ids: [String(id)], limit: 1 });
      const list = (res && res.chats) || [];
      for (let i = 0; i < list.length; i++) {
        if (list[i] && String(list[i].id) === String(id)) return String(list[i].title || "");
      }
    }
  } catch (_) {}
  return "";
}

/* 列出对话（给设置页选归属用）：id + title + 更新时间 + 消息数，按最近使用排序 */
async function listChatsForUi() {
  const out = [];
  try {
    if (typeof Tools !== "undefined" && Tools && Tools.Chat && typeof Tools.Chat.listChats === "function") {
      const res = await Tools.Chat.listChats({ limit: 200, sort_by: "updatedAt", sort_order: "desc" });
      const list = (res && res.chats) || [];
      const cur = currentChatId();
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (!c || !c.id) continue;
        out.push({
          id: String(c.id),
          title: String(c.title || ""),
          updatedAt: String(c.updatedAt || ""),
          messageCount: Number(c.messageCount) || 0,
          isCurrent: cur ? String(c.id) === cur : !!c.isCurrent
        });
      }
    }
  } catch (_) {}
  out.sort(function (a, b) {
    if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1;
    return 0;
  });
  return out;
}

async function handleRequest(req) {
  const r = req && typeof req === "object" ? req : {};
  const action = String(r.action || "");
  const chatId = await resolveUiChatId(r.chatId);

  if (action === "load") {
    const world = await w.readWorld();
    const rt = await w.readRuntime();
    const sum = ops.summarize(world, chatId, Date.now());
    const now = new Date();
    const chatTitle = await chatTitleOf(chatId);
    return Object.assign(sum, {
      preview: sum.world,
      log: rt.log || [],
      settings: world.settings,
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      chatTitle: chatTitle
    });
  }

  if (action === "month") {
    const world = await w.readWorld();
    const g = ops.monthGrid(world, r.year, r.month, chatId);
    if (!g.ok) return g;
    return Object.assign(g, { today: w.fmtDate(new Date()) });
  }

  if (action === "saveSettings") {
    const sum = await ops.saveSettings(chatId, r.patch || {});
    const rt = await w.readRuntime();
    return Object.assign(sum, { preview: sum.world, log: rt.log || [] });
  }

  if (action === "preview") {
    const p = await ops.preview(chatId, r.template);
    return { ok: true, preview: p.preview };
  }

  if (action === "export") {
    return await ops.exportWorld();
  }

  if (action === "chats") {
    return { ok: true, chats: await listChatsForUi() };
  }

  if (action === "import") {
    const res = await ops.importWorld(r.json);
    if (!res.ok) return res;
    const world = await w.readWorld();
    const rt = await w.readRuntime();
    const sum = ops.summarize(world, chatId, Date.now());
    return Object.assign(sum, { preview: sum.world, log: rt.log || [], summary: res.summary });
  }

  if (action === "undo") {
    const sum = await ops.doWorldState(chatId, { action: "undo", steps: r.steps });
    const rt = await w.readRuntime();
    return Object.assign(sum, { preview: sum.world, log: rt.log || [] });
  }

  if (action === "set_scene" || action === "clear_scene" || action === "add_event" ||
      action === "update_event" || action === "remove_event" || action === "set_festival_note" ||
      action === "save_scene_preset" || action === "remove_scene_preset" || action === "use_scene_preset" ||
      action === "prune_expired" || action === "save_settings") {
    const payload = Object.assign({}, r);
    delete payload.action;
    if (action === "add_event") payload.by = "user";
    const sum = await ops.doWorldState(chatId, Object.assign({ action: action }, payload));
    const rt = await w.readRuntime();
    return Object.assign(sum, { preview: sum.world, log: rt.log || [] });
  }

  throw new Error("未知 action：" + action);
}

/* ---------------- 注册 ---------------- */

/* IPC 处理器必须在模块顶层注册（与 prompt_customizer / 内置 coding_suite 写法一致）；
   放进 registerToolPkg 里注册不上，会报 "channel is not registered"。 */
try {
  ToolPkg.ipc.on("world_info.request", handleRequest);
} catch (e) {
  try { console.warn("[world_info] ipc.on failed: " + w.errText(e)); } catch (_) {}
}

function registerToolPkg() {
  ToolPkg.registerPromptInputHook({
    id: "world_info_prompt_input",
    function: onPromptInput
  });
  ToolPkg.registerChatMessageHook({
    id: "world_info_message_persisted",
    function: onMessagePersisted
  });
  ToolPkg.registerInputMenuTogglePlugin({
    id: "world_info_menu_toggle",
    function: onInputMenuToggle
  });

  let screenRef = null;
  try {
    const mod = require("./ui/index.ui.js");
    screenRef = mod && (mod.default || mod);
  } catch (e) {
    try { console.warn("[world_info] ui require failed: " + w.errText(e)); } catch (_) {}
  }

  try {
    ToolPkg.registerToolboxUiModule({
      id: "world_info_settings_module",
      runtime: "compose_dsl",
      screen: screenRef || "ui/index.ui.js",
      params: {},
      title: SETTINGS_TITLE
    });
  } catch (e) {
    try { console.warn("[world_info] registerToolboxUiModule failed: " + w.errText(e)); } catch (_) {}
  }

  try {
    ToolPkg.registerUiRoute({
      id: "world_info_settings_route",
      route: SETTINGS_ROUTE,
      runtime: "compose_dsl",
      screen: screenRef || "ui/index.ui.js",
      params: {},
      title: SETTINGS_TITLE
    });
  } catch (e) {
    try { console.warn("[world_info] registerUiRoute failed: " + w.errText(e)); } catch (_) {}
  }

  try {
    ToolPkg.registerNavigationEntry({
      id: "world_info_sidebar",
      route: SETTINGS_ROUTE,
      surface: "main_sidebar_plugins",
      icon: "public",
      title: SETTINGS_TITLE,
      order: 168
    });
  } catch (e) {
    try { console.warn("[world_info] registerNavigationEntry failed: " + w.errText(e)); } catch (_) {}
  }

  return true;
}

exports.registerToolPkg = registerToolPkg;
exports.onPromptInput = onPromptInput;
exports.onMessagePersisted = onMessagePersisted;
exports.onInputMenuToggle = onInputMenuToggle;
exports.handleRequest = handleRequest;
