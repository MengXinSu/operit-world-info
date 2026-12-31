"use strict";

// 用假 ctx 渲染设置页（日历版），抓运行期错误（未定义变量、null 调用等）
const path = require("path");
const fs = require("fs");
const os = require("os");
const ROOT = path.resolve(__dirname, "..");

let pass = 0, fail = 0;
function t(name, cond, extra) {
  if (cond) { pass++; console.log("  PASS " + name); }
  else { fail++; console.log("  FAIL " + name + (extra !== undefined ? "  -> " + extra : "")); }
}

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "wiui-"));
const files = new Map();
global.getPluginConfigDir = () => TMP;
global.getChatId = () => "c1";
global.complete = () => {};
global.Tools = {
  Files: {
    exists: async (p) => ({ exists: files.has(p) }),
    read: async (p) => ({ content: files.get(p) }),
    write: async (p, c, a) => { files.set(p, a ? (files.get(p) || "") + c : c); return {}; },
    deleteFile: async (p) => { files.delete(p); },
    move: async (a, b) => { files.set(b, files.get(a)); files.delete(a); }
  }
};

// 给 world 预置数据
const w = require(path.join(ROOT, "shared/world.js"));
const world = {
  version: 1,
  scenes: { c1: { name: "海边", desc: "傍晚", at: 1 } },
  events: [
    { id: "e1", title: "我的生日", kind: "solar", date: "06-15", remindDays: 7, todayText: "今天是我的生日", reminder: "", enabled: true, by: "user" },
    { id: "e2", title: "圣诞节", kind: "festival", date: "圣诞节", reminder: "记得准备礼物", enabled: true, by: "user" }
  ],
  settings: w.defaultSettings()
};
files.set(path.join(TMP, "world.json"), JSON.stringify(world, null, 2));
files.set(path.join(TMP, "runtime.json"), JSON.stringify({ version: 1, baseline: {}, pending: {}, log: [{ ts: Date.now(), action: "add_event", before: "{}", after: "{}" }] }, null, 2));

// main 的 IPC handler
const main = require(path.join(ROOT, "main.js"));

function makeNode(kind, props, kids) {
  return { kind: kind, props: props || {}, kids: kids || [] };
}

function makeCtx() {
  const state = {};
  const refs = {};
  const UI = new Proxy({}, {
    get: function (_t, name) {
      return function () {
        var args = Array.prototype.slice.call(arguments);
        var props = args[0] && typeof args[0] === "object" && !Array.isArray(args[0]) && !args[0].kind ? args[0] : {};
        var children = [];
        for (var i = 0; i < args.length; i++) {
          if (Array.isArray(args[i])) children = children.concat(args[i]);
          else if (args[i] && typeof args[i] === "object" && args[i].kind) children.push(args[i]);
        }
        return makeNode(String(name), props, children);
      };
    }
  });
  var ctx = {
    UI: UI,
    Modifier: new Proxy({}, {
      get: function () { return function () { return ctx.Modifier; }; }
    }),
    MaterialTheme: { colorScheme: new Proxy({}, { get: function () { return "#000000"; } }) },
    useState: function (key, initial) {
      if (!(key in state)) state[key] = initial;
      return [state[key], function (v) { state[key] = v; }];
    },
    useRef: function (key, initial) {
      if (!(key in refs)) refs[key] = { current: initial };
      return refs[key];
    },
    useEffect: function (k, setup) {
      if (ctx.__ran && ctx.__ran[k]) return;
      ctx.__ran = ctx.__ran || {};
      ctx.__ran[k] = 1;
      try { setup(); } catch (e) {}
    },
    useMemo: function (_k, f) { return f(); },
    showToast: function () {},
    __state: state
  };
  return ctx;
}

// 假 ToolPkg.ipc → 直接调 main.handleRequest
global.ToolPkg = {
  ipc: {
    call: async function (channel, body) {
      if (channel !== "world_info.request") throw new Error("unexpected channel " + channel);
      return await main.handleRequest(body);
    },
    on: function () {}
  }
};

const mod = require(path.join(ROOT, "ui/index.ui.js"));
const Screen = mod.default;

function walk(n, fn) {
  if (!n || typeof n !== "object") return;
  fn(n);
  (n.kids || []).forEach(k => walk(k, fn));
}

function findByText(tree, kind, text) {
  let hit = null;
  walk(tree, function (n) {
    if (!hit && n.kind === kind && n.props && n.props.text === text) hit = n;
  });
  return hit;
}

(async function () {
  console.log("\n[UI] 首屏渲染（未加载）");
  const ctx = makeCtx();
  let tree = Screen(ctx);
  t("首屏返回节点", tree && tree.kind === "Box", tree && tree.kind);

  await new Promise(r => setTimeout(r, 400));
  const st = ctx.__state.wi_state;
  t("load 后 loaded=true", st && st.loaded === true, st && st.loaded);
  t("load 后 events 有 2 条", st && st.events.length === 2, st && st.events.length);
  t("load 后有 year/month", st.year > 2000 && st.month >= 1 && st.month <= 12, st.year + "-" + st.month);
  t("load 后 cells 42 格", st.cells && st.cells.length === 42, st.cells && st.cells.length);
  t("selDate 默认是今天", st.selDate === st.today, st.selDate + " vs " + st.today);

  console.log("\n[UI] 日历渲染");
  tree = Screen(ctx);
  const text = JSON.stringify(tree);
  t("渲染含年月标题", text.indexOf(st.year + " 年 " + st.month + " 月") >= 0);
  t("渲染含星期行", text.indexOf("三") >= 0 && text.indexOf("日") >= 0);
  t("渲染含日期面板", text.indexOf("月") >= 0 && text.indexOf("日 · ") >= 0);
  t("渲染含『给这天加一条』", text.indexOf("给这天加一条") >= 0);
  t("设置区直接展开（不再有更多设置折叠）", text.indexOf("更多设置") < 0 && text.indexOf("当前世界块") >= 0, text.indexOf("当前世界块"));
  t("设置区出现在日历之后", text.indexOf(st.year + " 年 " + st.month + " 月") < text.indexOf("当前世界块"));
  t("总开关在最上面（不折叠）", text.indexOf("世界信息") >= 0 && text.indexOf("已开启") >= 0, text.slice(0, 200));
  // 总开关出现在日历之前
  const idxSwitch = text.indexOf("按天注入世界块");
  const idxCal = text.indexOf(st.year + " 年 " + st.month + " 月");
  t("总开关排在日历前面", idxSwitch > 0 && idxCal > idxSwitch, idxSwitch + " vs " + idxCal);

  // 找日历格子：Surface with key cell_YYYY-MM-DD
  let cellNode = null;
  walk(tree, function (n) {
    if (n.kind === "Surface" && n.props && typeof n.props.key === "string" && n.props.key.indexOf("cell_") === 0 && !cellNode) cellNode = n;
  });
  t("找到日历格子 Surface", !!cellNode, cellNode && cellNode.props.key);

  // 点一个含圣诞节的格子（2026-12-25）
  let xmasCell = null;
  walk(tree, function (n) {
    if (n.kind === "Surface" && n.props && n.props.key === "cell_2026-12-25") xmasCell = n;
  });
  if (xmasCell) {
    xmasCell.props.onClick();
    t("点格子后 selDate 变了", ctx.__state.wi_state.selDate === "2026-12-25", ctx.__state.wi_state.selDate);
    tree = Screen(ctx);
    t("面板出现圣诞节", JSON.stringify(tree).indexOf("圣诞节") >= 0);
  } else {
    t("找到 2026-12-25 格子（跳过点选测试）", false, "grid 里没这一格");
  }

  console.log("\n[UI] 翻月");
  let prevBtn = null;
  walk(tree, function (n) {
    if (n.kind === "IconButton" && n.props && n.props.name === "prev") prevBtn = n;
  });
  t("找到上月按钮", !!prevBtn);
  const y0 = ctx.__state.wi_state.year, m0 = ctx.__state.wi_state.month;
  prevBtn.props.onClick();
  await new Promise(r => setTimeout(r, 300));
  const y1 = ctx.__state.wi_state.year, m1 = ctx.__state.wi_state.month;
  t("翻月生效", (m1 === m0 - 1 && y1 === y0) || (m0 === 1 && m1 === 12 && y1 === y0 - 1), y0 + "-" + m0 + " -> " + y1 + "-" + m1);
  t("翻月后 cells 重新加载", ctx.__state.wi_state.cells.length === 42);
  // 翻回来
  let nextBtn = null;
  tree = Screen(ctx);
  walk(tree, function (n) {
    if (n.kind === "IconButton" && n.props && n.props.name === "next") nextBtn = n;
  });
  nextBtn.props.onClick();
  await new Promise(r => setTimeout(r, 300));
  t("翻回原月份", ctx.__state.wi_state.month === m0, ctx.__state.wi_state.month);

  console.log("\n[UI] 添加事件（点日期 → 加一条）");
  const today0 = ctx.__state.wi_state.today;
  const addDate = w.addDays(today0, 1);
  ctx.__state.wi_state.selDate = addDate;
  tree = Screen(ctx);
  let addLink = findByText(tree, "TextButton", "＋ 给这天加一条");
  t("找到『＋ 给这天加一条』", !!addLink);
  addLink.props.onClick();
  await new Promise(r => setTimeout(r, 30));
  t("addOpen 打开", ctx.__state.wi_state.addOpen === true);
  t("addDraft 预填 selDate", ctx.__state.wi_state.addDraft.date === addDate, JSON.stringify(ctx.__state.wi_state.addDraft));
  tree = Screen(ctx);
  const formText = JSON.stringify(tree);
  t("表单出现 8 种频率 chip", formText.indexOf("只这一次") >= 0 && formText.indexOf("每天") >= 0 && formText.indexOf("每周") >= 0 && formText.indexOf("每月") >= 0 && formText.indexOf("自定义") >= 0, formText.length);

  // 填一条「只这一次」
  ctx.__state.wi_state.addDraft.title = "测试事件";
  ctx.__state.wi_state.addDraft.reminder = "记得带伞";
  tree = Screen(ctx);
  let okBtn = findByText(tree, "FilledTonalButton", "加进这天");
  t("找到『加进这天』", !!okBtn);
  okBtn.props.onClick();
  await new Promise(r => setTimeout(r, 400));
  let ww = await w.readWorld();
  t("事件写入 world.json", ww.events.some(e => e.title === "测试事件" && e.date === addDate), JSON.stringify(ww.events.map(e => [e.title, e.kind, e.date])));
  t("addOpen 关闭", ctx.__state.wi_state.addOpen === false);
  if (addDate.slice(0, 7) === ctx.__state.wi_state.year + "-" + w.pad2(ctx.__state.wi_state.month)) {
    t("月历重新加载后有新事件", JSON.stringify(ctx.__state.wi_state.cells).indexOf("测试事件") >= 0);
  } else {
    t("月历重新加载（跨月跳过断言）", ctx.__state.wi_state.cells.length === 42);
  }

  console.log("\n[UI] 添加「每天 + 时段」事件");
  ctx.__state.wi_state.addDraft = null;
  ctx.__state.wi_state.addOpen = false;
  tree = Screen(ctx);
  addLink = findByText(tree, "TextButton", "＋ 给这天加一条");
  addLink.props.onClick();
  await new Promise(r => setTimeout(r, 30));
  tree = Screen(ctx);
  // 点「每天」chip（FilterChip 的 label 在 props 里）
  let dailyChip = null;
  walk(tree, function (n) {
    if (n.kind === "FilterChip" && n.props && n.props.onClick && n.props.label && n.props.label.props && n.props.label.props.text === "每天") {
      dailyChip = n;
    }
  });
  t("找到『每天』chip", !!dailyChip);
  dailyChip.props.onClick();
  t("kind 变成 daily", ctx.__state.wi_state.addDraft.kind === "daily", ctx.__state.wi_state.addDraft.kind);
  ctx.__state.wi_state.addDraft.title = "清晨散步";
  ctx.__state.wi_state.addDraft.from = "06:00";
  ctx.__state.wi_state.addDraft.to = "09:00";
  tree = Screen(ctx);
  okBtn = findByText(tree, "FilledTonalButton", "加进这天");
  okBtn.props.onClick();
  await new Promise(r => setTimeout(r, 400));
  ww = await w.readWorld();
  const daily = ww.events.find(e => e.title === "清晨散步");
  t("daily 事件写入 world.json", !!daily && daily.kind === "daily" && daily.window && daily.window.from === "06:00" && daily.window.to === "09:00", JSON.stringify(daily));

  console.log("\n[UI] 改 / 删（图标按钮）");
  ctx.__state.wi_state.selDate = addDate;
  tree = Screen(ctx);
  let editBtn2 = null;
  walk(tree, function (n) {
    if (!editBtn2 && n.kind === "IconButton" && n.props && typeof n.props.name === "string" && n.props.name.indexOf("evEdit_") === 0) editBtn2 = n;
  });
  t("找到编辑图标按钮", !!editBtn2, editBtn2 && editBtn2.props.name);
  editBtn2.props.onClick();
  await new Promise(r => setTimeout(r, 30));
  t("editingId 设上", !!ctx.__state.wi_state.editingId, ctx.__state.wi_state.editingId);
  tree = Screen(ctx);
  t("编辑表单出现（保存）", JSON.stringify(tree).indexOf("保存") >= 0);
  ctx.__state.wi_state.draft.reminder = "改成带雨衣";
  tree = Screen(ctx);
  let saveBtn = findByText(tree, "FilledTonalButton", "保存");
  saveBtn.props.onClick();
  await new Promise(r => setTimeout(r, 400));
  ww = await w.readWorld();
  t("编辑写入 world.json", ww.events.some(e => e.title === "测试事件" && e.reminder === "改成带雨衣"), JSON.stringify(ww.events.find(e => e.title === "测试事件")));

  tree = Screen(ctx);
  let delBtn2 = null;
  walk(tree, function (n) {
    if (!delBtn2 && n.kind === "IconButton" && n.props && typeof n.props.name === "string" && n.props.name.indexOf("evDel_") === 0) delBtn2 = n;
  });
  t("找到删除图标按钮", !!delBtn2, delBtn2 && delBtn2.props.name);
  delBtn2.props.onClick();
  await new Promise(r => setTimeout(r, 400));
  ww = await w.readWorld();
  t("删除生效", !ww.events.some(e => e.title === "测试事件"), JSON.stringify(ww.events.map(e => e.title)));

  console.log("\n[UI] 设置区（直接展开）");
  tree = Screen(ctx);
  t("默认就有当前世界块", JSON.stringify(tree).indexOf("当前世界块") >= 0);
  t("默认就有模板占位符说明", JSON.stringify(tree).indexOf("{reminders}") >= 0);
  t("默认就有撤销按钮", JSON.stringify(tree).indexOf("撤销") >= 0);

  let saveTpl = findByText(tree, "FilledTonalButton", "保存模板");
  t("找到保存模板按钮", !!saveTpl);
  ctx.__state.wi_state.templateDraft = "【世界】{date}\n场景：{scene}";
  saveTpl.props.onClick();
  await new Promise(r => setTimeout(r, 300));
  t("模板写入 world.json", (await w.readWorld()).settings.template.indexOf("【世界】{date}") === 0, (await w.readWorld()).settings.template);

  console.log("\n[UI] 模板草稿预览 + 数量文案");
  tree = Screen(ctx);
  let pvBtn = findByText(tree, "FilledTonalButton", "用草稿预览");
  t("找到『用草稿预览』", !!pvBtn);
  ctx.__state.wi_state.templateDraft = "【草稿】{date}";
  pvBtn.props.onClick();
  await new Promise(r => setTimeout(r, 300));
  t("draftPreview 有内容", (ctx.__state.wi_state.draftPreview || "").indexOf("【草稿】") === 0, ctx.__state.wi_state.draftPreview);
  t("预览不改 st.preview", (ctx.__state.wi_state.preview || "").indexOf("【草稿】") < 0);
  t("预览后 today 没被清空", !!ctx.__state.wi_state.today, ctx.__state.wi_state.today);
  tree = Screen(ctx);
  const pvText = JSON.stringify(tree);
  t("渲染出草稿预览卡片", pvText.indexOf("草稿预览（还没保存）") >= 0);
  t("数量有文字说明", pvText.indexOf("倒计时最多显示几条") >= 0 && pvText.indexOf("只看多少天以内的倒计时") >= 0);

  console.log("\n[UI] 场景预设");
  tree = Screen(ctx);
  // 场景编辑区默认收起 → 点铅笔图标展开
  let sceneEditBtn = null;
  walk(tree, function (n) {
    if (n.kind === "IconButton" && n.props && n.props.name === "editScene") sceneEditBtn = n;
  });
  t("找到场景编辑图标", !!sceneEditBtn);
  sceneEditBtn.props.onClick();
  await new Promise(r => setTimeout(r, 30));
  t("sceneEdit 打开", ctx.__state.wi_state.sceneEdit === true);
  ctx.__state.wi_state.scene = { name: "海边", desc: "傍晚，退潮" };
  tree = Screen(ctx);
  let savePreset = findByText(tree, "TextButton", "存为预设");
  t("找到『存为预设』", !!savePreset);
  savePreset.props.onClick();
  await new Promise(r => setTimeout(r, 400));
  let ww2 = await w.readWorld();
  t("预设写入 world.json", ww2.scenePresets.some(p => p.name === "海边"), JSON.stringify(ww2.scenePresets));
  t("UI 里 scenePresets 有内容", ctx.__state.wi_state.scenePresets.length > 0, ctx.__state.wi_state.scenePresets.length);

  // 渲染预设 chip
  tree = Screen(ctx);
  const preText = JSON.stringify(tree);
  t("渲染场景预设区", preText.indexOf("海边") >= 0 && preText.indexOf("Surface") >= 0, preText.length);

  // 加第二个预设并点 chip 切换
  await main.handleRequest({ action: "save_scene_preset", chatId: "c1", name: "卧室", desc: "台灯亮着" });
  await main.handleRequest({ action: "load" });
  ctx.__state.wi_state.scenePresets = (await main.handleRequest({ action: "load" })).scenePresets;
  ctx.__state.wi_state.scene = { name: "海边", desc: "傍晚，退潮" };
  tree = Screen(ctx);
  let bedChip = null;
  walk(tree, function (n) {
    if (n.kind === "Surface" && n.props && n.props.onClick) {
      const s = JSON.stringify(n.kids || []);
      if (s.indexOf('"卧室"') >= 0 && !bedChip) bedChip = n;
    }
  });
  t("找到卧室 chip", !!bedChip);
  bedChip.props.onClick();
  await new Promise(r => setTimeout(r, 500));
  t("点 chip 后场景切到卧室", ctx.__state.wi_state.scene && ctx.__state.wi_state.scene.name === "卧室", JSON.stringify(ctx.__state.wi_state.scene));

  // 管理预设（在编辑区里）：删
  ctx.__state.wi_state.sceneEdit = true;
  tree = Screen(ctx);
  let delPresetBtn = null;
  walk(tree, function (n) {
    if (!delPresetBtn && n.kind === "IconButton" && n.props && typeof n.props.name === "string" && n.props.name.indexOf("prDel_") === 0) delPresetBtn = n;
  });
  t("预设列表有删除图标", !!delPresetBtn);
  delPresetBtn.props.onClick();
  await new Promise(r => setTimeout(r, 500));
  ww2 = await w.readWorld();
  t("删预设生效", ww2.scenePresets.length === 1, JSON.stringify(ww2.scenePresets.map(p => p.name)));

  console.log("\n[UI] 随机 + 切场景");
  ctx.__state.wi_state.selDate = addDate;
  ctx.__state.wi_state.addOpen = false;
  ctx.__state.wi_state.addDraft = null;
  tree = Screen(ctx);
  addLink = findByText(tree, "TextButton", "＋ 给这天加一条");
  addLink.props.onClick();
  await new Promise(r => setTimeout(r, 30));
  tree = Screen(ctx);
  let randChip = null;
  walk(tree, function (n) {
    if (n.kind === "FilterChip" && n.props && n.props.label && n.props.label.props && n.props.label.props.text === "随机") randChip = n;
  });
  t("找到『随机』chip", !!randChip);
  randChip.props.onClick();
  t("kind 变成 random", ctx.__state.wi_state.addDraft.kind === "random", ctx.__state.wi_state.addDraft.kind);
  ctx.__state.wi_state.addDraft.title = "随机出门";
  ctx.__state.wi_state.addDraft.chance = 40;
  ctx.__state.wi_state.addDraft.scene_name = "海边";
  ctx.__state.wi_state.addDraft.scene_desc = "傍晚";
  tree = Screen(ctx);
  const randFormText = JSON.stringify(tree);
  t("表单有概率栏", randFormText.indexOf("今天触发概率") >= 0);
  t("表单有场景栏", randFormText.indexOf("切到场景（可选）") >= 0);
  okBtn = findByText(tree, "FilledTonalButton", "加进这天");
  okBtn.props.onClick();
  await new Promise(r => setTimeout(r, 400));
  const ww3 = await w.readWorld();
  const randEv = ww3.events.find(e => e.title === "随机出门");
  t("random 事件写入 world.json", !!randEv && randEv.kind === "random" && randEv.chance === 40, JSON.stringify(randEv));
  t("事件带 scene", !!randEv && randEv.scene && randEv.scene.name === "海边" && randEv.scene.desc === "傍晚", JSON.stringify(randEv && randEv.scene));

  console.log("\n[UI] 数值框可以清空");
  ctx.__state.wi_state.nums = {};
  tree = Screen(ctx);
  let horizonField = null;
  walk(tree, function (n) {
    if (!horizonField && n.kind === "TextField" && n.props && n.props.key === "wi_horizon") horizonField = n;
  });
  t("找到 wi_horizon 输入框", !!horizonField, horizonField && horizonField.props.value);
  t("初始显示 60", horizonField.props.value === "60", horizonField.props.value);
  horizonField.props.onValueChange("");
  await new Promise(r => setTimeout(r, 20));
  tree = Screen(ctx);
  let horizonField2 = null;
  walk(tree, function (n) {
    if (!horizonField2 && n.kind === "TextField" && n.props && n.props.key === "wi_horizon") horizonField2 = n;
  });
  t("清空后显示空（不再弹回 60）", horizonField2.props.value === "", JSON.stringify(horizonField2.props.value));
  // 空着保存 → 用回默认 60
  let saveNums = findByText(tree, "FilledTonalButton", "保存数量");
  saveNums.props.onClick();
  await new Promise(r => setTimeout(r, 300));
  t("空着保存不报错、用回 60", (await w.readWorld()).settings.countdownHorizonDays === 60, (await w.readWorld()).settings.countdownHorizonDays);

  console.log("\n[UI] 过期事件 + 备份导出");
  ctx.__state.wi_state.expired = [{ id: "x1", title: "去年的事", kind: "once", date: "2026-01-01" }];
  tree = Screen(ctx);
  const expText = JSON.stringify(tree);
  t("渲染已过期区", expText.indexOf("已过期") >= 0 && expText.indexOf("去年的事") >= 0, expText.length);
  t("有『清掉』按钮", !!findByText(tree, "TextButton", "清掉"));
  t("渲染备份与迁移", expText.indexOf("备份与迁移") >= 0);
  t("有导出配置按钮", !!findByText(tree, "FilledTonalButton", "导出配置"));
  t("有导入配置按钮", !!findByText(tree, "TextButton", "导入配置"));
  t("模板卡有变量说明", expText.indexOf("{title} {date} {md} {days}") >= 0);

  console.log("\n[UI] 归属回显 + 对话名");
  const cells2 = ctx.__state.wi_state.cells;
  // 找 12-25 的圣诞事件（chatId 应为空）
  const cellXmas = cells2.find(c => c.date === "2026-12-25");
  t("格子事件带 chatId 字段", !!cellXmas && cellXmas.events.some(e => e.chatId === ""), JSON.stringify(cellXmas && cellXmas.events.map(e => [e.title, e.chatId])));
  // 塞一个 chatId 非空的事件，确认编辑时 scope 显示 chat
  const scoped = { id: "zz1", title: "本对话约定", kind: "once", date: "2026-12-25", chatId: "c1", reminder: "" };
  ctx.__state.wi_state.cells = cells2.map(c => c.date === "2026-12-25" ? Object.assign({}, c, { events: c.events.concat([scoped]) }) : c);
  ctx.__state.wi_state.selDate = "2026-12-25";
  tree = Screen(ctx);
  const rowText = JSON.stringify(tree);
  t("事件行显示「只这个对话」", rowText.indexOf("只这个对话") >= 0, rowText.length);
  t("事件行显示「所有对话」", rowText.indexOf("所有对话") >= 0);
  // 点编辑 → draft.scope 应为 chat
  let editScoped = null;
  walk(tree, function (n) {
    if (!editScoped && n.kind === "IconButton" && n.props && n.props.name === "evEdit_zz1") editScoped = n;
  });
  t("找到 scoped 事件的编辑按钮", !!editScoped);
  editScoped.props.onClick();
  await new Promise(r => setTimeout(r, 20));
  t("draft.scope = 该对话 id", ctx.__state.wi_state.draft && ctx.__state.wi_state.draft.scope === "c1", JSON.stringify(ctx.__state.wi_state.draft && ctx.__state.wi_state.draft.scope));
  ctx.__state.wi_state.editingId = ""; ctx.__state.wi_state.draft = null;

  console.log("\n[UI] 归属选择器（当前对话 / 所有对话 / 选别的对话）");
  ctx.__state.wi_state.chatId = "c1";
  ctx.__state.wi_state.chatTitle = "温泉旅行";
  ctx.__state.wi_state.chats = [{ id: "c1", title: "温泉旅行" }, { id: "c9", title: "测试会话" }];
  ctx.__state.wi_state.chatsLoaded = true;
  ctx.__state.wi_state.chatPickFor = null;
  ctx.__state.wi_state.sceneEdit = false;
  ctx.__state.wi_state.addOpen = true;
  ctx.__state.wi_state.addDraft = { title: "", kind: "once", date: "2026-12-25", every: 1, chance: 30, scene_name: "", scene_desc: "", from: "", to: "", reminder: "", scope: "c1" };
  tree = Screen(ctx);
  const spText = JSON.stringify(tree);
  t("有『当前对话』chip", spText.indexOf("当前对话") >= 0);
  t("有『所有对话』chip", spText.indexOf("所有对话") >= 0);
  t("有『指定对话』chip", spText.indexOf("指定对话") >= 0);
  t("显示生效范围：温泉旅行", spText.indexOf("生效范围：温泉旅行") >= 0);
  // 点「指定对话」
  let pickChip = null;
  walk(tree, function (n) {
    if (!pickChip && n.kind === "FilterChip" && n.props && n.props.label && n.props.label.props && n.props.label.props.text === "指定对话") pickChip = n;
  });
  t("找到指定对话 chip", !!pickChip);
  pickChip.props.onClick();
  await new Promise(r => setTimeout(r, 20));
  t("chatPickOpen 打开", ctx.__state.wi_state.chatPickOpen === true);
  tree = Screen(ctx);
  const dlgText = JSON.stringify(tree);
  t("弹出选择对话 Dialog", dlgText.indexOf("选择对话") >= 0);
  t("列表有测试会话", dlgText.indexOf("测试会话") >= 0);
  t("列表可滚动（ScrollArea 420）", dlgText.indexOf("chat_pick_scroll") >= 0);
  // 点测试会话那一行
  let pickRow = null;
  walk(tree, function (n) {
    if (!pickRow && n.kind === "Row" && n.props && typeof n.props.onClick === "function" && JSON.stringify(n.kids || []).indexOf("测试会话") >= 0) pickRow = n;
  });
  t("找到对话行", !!pickRow);
  pickRow.props.onClick();
  t("scope 切成 c9", ctx.__state.wi_state.addDraft.scope === "c9", ctx.__state.wi_state.addDraft.scope);
  t("选完关弹窗", ctx.__state.wi_state.chatPickOpen === false);

  console.log("\n结果: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
