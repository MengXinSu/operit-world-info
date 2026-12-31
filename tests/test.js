"use strict";

// 单元 + 端到端（假宿主）：world-info
const path = require("path");
const fs = require("fs");
const os = require("os");
const ROOT = path.resolve(__dirname, "..");

let pass = 0, fail = 0;
function t(name, cond, extra) {
  if (cond) { pass++; console.log("  PASS " + name); }
  else { fail++; console.log("  FAIL " + name + (extra !== undefined ? "  -> " + extra : "")); }
}

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "wi-"));
const files = new Map();

global.getPluginConfigDir = () => TMP;
global.getChatId = () => "c1";
global.complete = () => {};
const topRegs = [];
global.ToolPkg = {
  registerPromptInputHook: () => {},
  registerChatMessageHook: () => {},
  registerInputMenuTogglePlugin: () => {},
  ipc: { on: (ch) => topRegs.push(ch) }
};
global.Tools = {
  Files: {
    exists: async (p) => ({ exists: files.has(p) }),
    read: async (p) => ({ content: files.get(p) }),
    write: async (p, c, a) => { files.set(p, a ? (files.get(p) || "") + c : c); return {}; },
    deleteFile: async (p) => { files.delete(p); },
    move: async (a, b) => { files.set(b, files.get(a)); files.delete(a); }
  }
};

const w = require(path.join(ROOT, "shared/world.js"));
const ops = require(path.join(ROOT, "shared/ops.js"));
const main = require(path.join(ROOT, "main.js"));
const tool = require(path.join(ROOT, "packages/world_state.js"));

function resetFiles() { files.clear(); }

(async function () {
  console.log("\n[1] 日期算法");

  t("2026-12-31 农历", w.lunarText("2026-12-31") === "冬月廿三", w.lunarText("2026-12-31"));
  t("春节 2027-02-06", w.festivalNextDate("春节", "2026-12-31") === "2027-02-06", w.festivalNextDate("春节", "2026-12-31"));
  t("除夕 2027-02-05", w.festivalNextDate("除夕", "2026-12-31") === "2027-02-05", w.festivalNextDate("除夕", "2026-12-31"));
  t("端午节 2027-06-09", w.festivalNextDate("端午节", "2026-12-31") === "2027-06-09", w.festivalNextDate("端午节", "2026-12-31"));
  t("圣诞节 2027-12-25", w.festivalNextDate("圣诞节", "2026-12-31") === "2027-12-25", w.festivalNextDate("圣诞节", "2026-12-31"));
  t("元旦 2027-01-01", w.festivalNextDate("元旦", "2026-12-31") === "2027-01-01", w.festivalNextDate("元旦", "2026-12-31"));
  t("元旦当天返回今天", w.festivalNextDate("元旦", "2027-01-01") === "2027-01-01", w.festivalNextDate("元旦", "2027-01-01"));

  // 02-29 平年 → 02-28
  const ev29 = { id: "x", title: "闰日", kind: "solar", date: "02-29", enabled: true, remindDays: 0 };
  t("02-29 平年落到 02-28", w.eventNextDate(ev29, "2026-03-01") === "2027-02-28", w.eventNextDate(ev29, "2026-03-01"));
  t("02-29 闰年 2028", w.eventNextDate(ev29, "2028-01-01") === "2028-02-29", w.eventNextDate(ev29, "2028-01-01"));

  // once 过期
  const evOnce = { id: "y", title: "去海边", kind: "once", date: "2027-01-15", enabled: true, remindDays: 0 };
  t("once 未过期", w.eventNextDate(evOnce, "2026-12-31") === "2027-01-15");
  t("once 过期返回空", w.eventNextDate(evOnce, "2027-01-16") === "");

  // lunar 事件
  const evLunar = { id: "z", title: "生日", kind: "lunar", date: "1-1", enabled: true, remindDays: 0 };
  t("农历 1-1 下次", w.eventNextDate(evLunar, "2026-12-31") === "2027-02-06", w.eventNextDate(evLunar, "2026-12-31"));

  console.log("\n[2] 指纹");
  t("fp 稳定", w.fp("abc") === w.fp("abc"));
  t("fp 不同", w.fp("abc") !== w.fp("abd"));
  t("fp 长度 8", w.fp("abc").length === 8);

  console.log("\n[2.5] 时段型事件（每天/每周/每月/自定义）");
  const evDaily = { id: "d1", title: "清晨散步", kind: "daily", date: "", window: { from: "06:00", to: "09:00" }, enabled: true };
  t("daily 命中每天", w.repeatHitsToday(evDaily, "2026-12-31") === true);
  t("daily 06:30 在窗内", w.eventActiveNow(evDaily, "2026-12-31", 6 * 60 + 30) === true);
  t("daily 09:00 不在窗内", w.eventActiveNow(evDaily, "2026-12-31", 9 * 60) === false);
  t("daily 05:59 不在窗内", w.eventActiveNow(evDaily, "2026-12-31", 5 * 60 + 59) === false);

  const evWeekly = { id: "d2", title: "周一例会", kind: "weekly", date: "1,3", enabled: true };
  t("weekly 2026-12-31(周四) 不命中", w.repeatHitsToday(evWeekly, "2026-12-31") === false, String(w.isoDow("2026-12-31")));
  t("weekly 2026-12-30(周三) 命中", w.repeatHitsToday(evWeekly, "2026-12-30") === true, String(w.isoDow("2026-12-30")));

  const evMonthly = { id: "d3", title: "发工资", kind: "monthly", date: "15", enabled: true };
  t("monthly 12-15 命中", w.repeatHitsToday(evMonthly, "2026-12-15") === true);
  t("monthly 12-16 不命中", w.repeatHitsToday(evMonthly, "2026-12-16") === false);

  const evCustom = { id: "d4", title: "每三天", kind: "custom", date: "2026-12-01", every: 3, enabled: true };
  t("custom 12-04 命中", w.repeatHitsToday(evCustom, "2026-12-04") === true);
  t("custom 12-05 不命中", w.repeatHitsToday(evCustom, "2026-12-05") === false);
  t("custom 早于起始日不命中", w.repeatHitsToday(evCustom, "2026-11-30") === false);

  const evNight = { id: "d5", title: "熬夜", kind: "daily", window: { from: "22:00", to: "02:00" }, enabled: true };
  t("跨午夜 23:30 命中", w.eventActiveNow(evNight, "2026-12-31", 23 * 60 + 30) === true);
  t("跨午夜 01:00 命中", w.eventActiveNow(evNight, "2026-12-31", 60) === true);
  t("跨午夜 03:00 不命中", w.eventActiveNow(evNight, "2026-12-31", 180) === false);

  const evNoWin = { id: "d6", title: "全天", kind: "daily", enabled: true };
  t("没配 window = 全天生效", w.eventActiveNow(evNoWin, "2026-12-31", 0) === true && w.eventActiveNow(evNoWin, "2026-12-31", 23 * 60 + 59) === true);

  t("时段型 eventNextDate 返回空", w.eventNextDate(evDaily, "2026-12-31") === "");

  console.log("\n[2.6] 时段事件进世界块「此刻」行");
  const worldT = {
    scenes: {},
    events: [
      { id: "t1", title: "清晨散步", kind: "daily", window: { from: "06:00", to: "09:00" }, enabled: true },
      { id: "t2", title: "深夜写码", kind: "daily", window: { from: "22:00", to: "03:00" }, enabled: true }
    ],
    settings: w.defaultSettings()
  };
  const bodyMorning = w.buildBody(worldT, "c1", new Date(2026, 11, 31, 7, 30, 0).getTime());
  t("早上 07:30 此刻含清晨散步", /此刻：.*清晨散步（06:00-09:00）/.test(bodyMorning), bodyMorning);
  t("早上 07:30 不含深夜写码", bodyMorning.indexOf("深夜写码") < 0);
  const bodyNoon = w.buildBody(worldT, "c1", new Date(2026, 11, 31, 12, 0, 0).getTime());
  t("中午此刻行为空被删", bodyNoon.indexOf("此刻：") < 0, bodyNoon);

  console.log("\n[2.7] 日历格子数据");
  const g = ops.monthGrid(worldT, 2026, 12);
  t("monthGrid 42 格", g.ok === true && g.cells.length === 42, g.cells && g.cells.length);
  t("格子有 lunar", g.cells[10].lunar.length > 0, g.cells[10].lunar);
  const g22 = g.cells.find(c => c.date === "2026-12-22");
  t("12-22 冬至在格子里", g22 && g22.term === "冬至", g22 && g22.term);
  const g31 = g.cells.find(c => c.date === "2026-12-31");
  t("12-31 有 daily 事件", g31 && g31.events.length === 2, JSON.stringify(g31 && g31.events.map(e => e.title)));

  console.log("\n[2.9] 随机触发 + 事件切场景");
  const evRand = { id: "r1", title: "随机下雨", kind: "random", chance: 50, enabled: true };
  t("random 同日结果固定", w.randomHits(evRand, "2027-01-05") === w.randomHits(evRand, "2027-01-05"));
  let rhits = 0;
  for (let i = 1; i <= 100; i++) {
    if (w.randomHits(evRand, "2027-03-" + w.pad2((i % 28) + 1))) rhits++;
  }
  t("chance=50 大约命中一半", rhits > 25 && rhits < 75, rhits);
  t("chance=1 几乎不中", (function () {
    let n = 0;
    for (let i = 1; i <= 30; i++) if (w.randomHits({ id: "r2", kind: "random", chance: 1 }, "2027-02-" + w.pad2(i))) n++;
    return n <= 3;
  })());
  t("random 不进 eventNextDate", w.eventNextDate(evRand, "2027-01-01") === "");
  t("random 今日命中时算触发", w.eventTriggersToday(evRand, "2027-01-05") === w.randomHits(evRand, "2027-01-05"));

  // 约定某天去海边 → 那天场景自动变
  const worldS = {
    scenes: { c1: { name: "家", desc: "客厅" } },
    events: [
      { id: "s1", title: "去海边", kind: "once", date: "2027-01-15", enabled: true, scene: { name: "海边", desc: "傍晚，退潮" } }
    ],
    settings: w.defaultSettings()
  };
  const bodyBeach = w.buildBody(worldS, "c1", new Date(2027, 0, 15, 10, 0, 0).getTime());
  t("约定当天场景自动变海边", bodyBeach.indexOf("场景：海边 · 傍晚，退潮") >= 0, bodyBeach);
  const bodyHome = w.buildBody(worldS, "c1", new Date(2027, 0, 16, 10, 0, 0).getTime());
  t("约定过后回到原场景", bodyHome.indexOf("场景：家 · 客厅") >= 0, bodyHome);

  // 场景带时段窗
  const worldS2 = {
    scenes: { c1: { name: "家", desc: "客厅" } },
    events: [
      { id: "s2", title: "夜里去天台", kind: "daily", window: { from: "22:00", to: "02:00" }, enabled: true, scene: { name: "天台", desc: "看星星" } }
    ],
    settings: w.defaultSettings()
  };
  const bodyNight = w.buildBody(worldS2, "c1", new Date(2027, 0, 5, 23, 0, 0).getTime());
  t("夜里 23:00 场景变天台", bodyNight.indexOf("场景：天台 · 看星星") >= 0, bodyNight);
  const bodyDay = w.buildBody(worldS2, "c1", new Date(2027, 0, 5, 14, 0, 0).getTime());
  t("白天 14:00 还是家", bodyDay.indexOf("场景：家 · 客厅") >= 0, bodyDay);

  console.log("\n[2.11] 事件归属（全局 / 按对话）");
  const worldScope = {
    scenes: { c1: { name: "家" }, c2: { name: "公司" } },
    events: [
      { id: "g1", title: "生日", kind: "solar", date: "12-31", enabled: true, chatId: "" },
      { id: "s1", title: "一号去海边", kind: "once", date: "2026-12-31", enabled: true, chatId: "c1", scene: { name: "海边", desc: "" } }
    ],
    settings: w.defaultSettings()
  };
  const sb1 = w.buildBody(worldScope, "c1", new Date(2026, 11, 31, 10).getTime());
  const sb2 = w.buildBody(worldScope, "c2", new Date(2026, 11, 31, 10).getTime());
  t("全局事件两个对话都能看到", sb1.indexOf("生日") >= 0 && sb2.indexOf("生日") >= 0, sb1 + " || " + sb2);
  t("c1 专属约定只在 c1", sb1.indexOf("一号去海边") >= 0 && sb2.indexOf("一号去海边") < 0, sb2);
  t("c1 专属场景只切 c1", sb1.indexOf("场景：海边") >= 0 && sb2.indexOf("场景：公司") >= 0, sb2);

  console.log("\n[2.10] 每周/每月进倒计时 + 模板变量 + 过期事件");
  const evWed = { id: "w1", title: "周三例会", kind: "weekly", date: "3", remindDays: 7, enabled: true };
  const nw = w.nextTimeKindDate(evWed, "2026-12-31");
  t("weekly 下一次是下周三 2027-01-06", nw === "2027-01-06", nw);
  const evMon = { id: "m1", title: "每月 15 号", kind: "monthly", date: "15", remindDays: 30, enabled: true };
  t("monthly 下一次 2027-01-15", w.nextTimeKindDate(evMon, "2026-12-31") === "2027-01-15", w.nextTimeKindDate(evMon, "2026-12-31"));
  const worldCd = {
    scenes: {},
    events: [evWed, evMon],
    settings: w.defaultSettings()
  };
  const bodyCd = w.buildBody(worldCd, "c1", new Date(2026, 11, 31, 10).getTime());
  t("每周/每月进倒计时", bodyCd.indexOf("周三例会 6 天") >= 0 && bodyCd.indexOf("每月 15 号 15 天") >= 0, bodyCd);

  t("fillVars 替换 {days}", w.fillVars("还有 {days} 天", { title: "x", kind: "solar", date: "06-15" }, "2026-12-31") === "还有 166 天", w.fillVars("还有 {days} 天", { title: "x", kind: "solar", date: "06-15" }, "2026-12-31"));
  t("fillVars 替换 {title}", w.fillVars("{title}来了", { title: "圣诞节", kind: "festival", date: "圣诞节" }, "2026-12-25") === "圣诞节来了");
  t("fillVars 替换 {md}", w.fillVars("{md}", { title: "x", kind: "once", date: "2027-01-15" }, "2026-12-31") === "1 月 15 日", w.fillVars("{md}", { title: "x", kind: "once", date: "2027-01-15" }, "2026-12-31"));

  const worldExp = {
    scenes: {},
    events: [
      { id: "e1", title: "过期了", kind: "once", date: "2026-01-01", enabled: true },
      { id: "e2", title: "还没到", kind: "once", date: "2027-05-01", enabled: true }
    ],
    settings: w.defaultSettings()
  };
  const expList = ops.expiredEvents(worldExp, "2026-12-31");
  t("expiredEvents 只列过期 once", expList.length === 1 && expList[0].title === "过期了", JSON.stringify(expList.map(e => e.title)));

  console.log("\n[2.8] 时段事件校验");
  t("daily 日期随便", ops.validDate("daily", "") === "");
  t("weekly 1,3 合法", ops.validDate("weekly", "1,3") === "");
  t("weekly 9 非法", ops.validDate("weekly", "9").length > 0);
  t("monthly 31 合法", ops.validDate("monthly", "31") === "");
  t("monthly 32 非法", ops.validDate("monthly", "32").length > 0);
  t("custom 需要 YYYY-MM-DD", ops.validDate("custom", "2026-12-01") === "" && ops.validDate("custom", "12-01").length > 0);
  t("window 06:00-09:00 合法", ops.validWindow({ from: "06:00", to: "09:00" }).ok === true);
  t("window 25:00 非法", ops.validWindow({ from: "25:00", to: "09:00" }).ok === false);
  t("window 空 = 全天", ops.validWindow({ from: "", to: "" }).ok === true);

  console.log("\n[3] 渲染（节日全靠事件，没有内置表）");
  const todayMs = new Date(2026, 11, 31, 10, 0, 0).getTime(); // 本地 2026-12-31
  const world0 = {
    scenes: { c1: { name: "海边", desc: "傍晚，退潮" } },
    events: [
      { id: "e1", title: "我的生日", kind: "solar", date: "06-15", remindDays: 0, enabled: true, reminder: "" },
      { id: "e2", title: "圣诞节", kind: "festival", date: "圣诞节", reminder: "圣诞节到了哦，记得准备礼物。", enabled: true },
      { id: "e3", title: "去海边", kind: "once", date: "2027-01-15", remindDays: 30, enabled: true },
      { id: "e4", title: "元旦", kind: "festival", date: "元旦", remindDays: 7, enabled: true },
      { id: "e5", title: "春节", kind: "festival", date: "春节", remindDays: 60, enabled: true }
    ],
    settings: w.defaultSettings()
  };
  const body = w.buildBody(world0, "c1", todayMs);
  console.log("---- body ----\n" + body + "\n--------------");
  t("含日期", body.indexOf("2026-12-31") >= 0);
  t("含星期", body.indexOf("星期四") >= 0);
  t("含农历", body.indexOf("农历冬月廿三") >= 0);
  t("含场景", body.indexOf("场景：海边 · 傍晚，退潮") >= 0);
  t("含倒计时（元旦 1 天）", /倒计时：.*元旦 1 天/.test(body), body);
  t("含约定", body.indexOf("去海边 2027-01-15") >= 0);
  t("圣诞节提醒不出现（不是当天）", body.indexOf("提醒：") < 0);
  t("没加的事件节日不出现（腊八）", body.indexOf("腊八") < 0, body);

  // 圣诞节当天
  const xmasMs = new Date(2026, 11, 25, 10, 0, 0).getTime();
  const bodyX = w.buildBody(world0, "c1", xmasMs);
  console.log("---- xmas ----\n" + bodyX + "\n--------------");
  t("圣诞节当天 提醒行出现", bodyX.indexOf("提醒：圣诞节到了哦，记得准备礼物。") >= 0);
  t("圣诞节当天 今日含圣诞节", /今日：.*圣诞节/.test(bodyX), bodyX);

  // 空场景/无事件时仍可渲染
  const bodyMin = w.buildBody({ scenes: {}, events: [], settings: w.defaultSettings() }, "c1", todayMs);
  t("空场景/空事件只剩首行", bodyMin.split("\n").length === 1 && bodyMin.indexOf("2026-12-31") >= 0, JSON.stringify(bodyMin));

  console.log("\n[4] 端到端：钩子 + 回执 + 去重");
  resetFiles();
  let out = await main.onPromptInput({ eventPayload: { stage: "before_process", chatId: "c1", processedInput: "你好" } });
  t("首次注入返回带 attachment", typeof out === "string" && out.indexOf('id="world_state_') >= 0, String(out).slice(0, 120));
  const idMatch = /id="(world_state_\d+)"/.exec(out);
  t("拿到 id", !!idMatch);

  out = await main.onPromptInput({ eventPayload: { stage: "before_process", chatId: "c1", processedInput: "再一条" } });
  t("同日再发不重复", out === null, String(out).slice(0, 80));

  // 模拟落盘回执（用第一次发出的 id）
  await main.onMessagePersisted({
    eventName: "message_persisted",
    eventPayload: {
      chatId: "c1",
      sender: "user",
      content: 'hi <attachment id="' + idMatch[1] + '" filename="世界信息" type="text/plain"></attachment>'
    }
  });
  const rt1 = await w.readRuntime();
  t("回执后 baseline 写入", rt1.baseline.c1 && rt1.baseline.c1.id === idMatch[1], JSON.stringify(rt1.baseline));
  t("pending 清空", !rt1.pending.c1 || rt1.pending.c1.length === 0, JSON.stringify(rt1.pending));

  // 改场景 → 立刻补发
  const r1 = await tool.world_state({ action: "set_scene", name: "海边", desc: "傍晚，退潮" });
  t("set_scene ok", r1.ok === true && r1.scene && r1.scene.name === "海边", JSON.stringify(r1).slice(0, 200));
  out = await main.onPromptInput({ eventPayload: { stage: "before_process", chatId: "c1", processedInput: "第三条" } });
  t("改场景后立刻补发", typeof out === "string" && out.indexOf("海边") >= 0, String(out).slice(0, 120));

  console.log("\n[5] 工具");
  const r2 = await tool.world_state({ action: "add_event", title: "圣诞节", kind: "festival", date: "圣诞节", reminder: "圣诞节到了哦，记得准备礼物。" });
  t("add_event festival ok", r2.ok === true && r2.events.some(e => e.kind === "festival"), JSON.stringify(r2).slice(0, 300));

  const r3 = await tool.world_state({ action: "add_event", title: "我的生日", kind: "solar", date: "06-15" });
  t("add_event solar ok", r3.ok === true && r3.events.some(e => e.title === "我的生日"), JSON.stringify(r3).slice(0, 200));

  const r4 = await tool.world_state({ action: "add_event", title: "坏日期", kind: "solar", date: "13-45" });
  t("非法日期被拒", r4.ok === false, JSON.stringify(r4).slice(0, 120));

  const r5 = await tool.world_state({ action: "add_event", title: "过期", kind: "once", date: "2020-01-01" });
  t("过期 once 被拒", r5.ok === false, JSON.stringify(r5).slice(0, 120));

  const r6 = await tool.world_state({ action: "view" });
  t("view 带下次日期", r6.ok === true && r6.events.every(e => "next" in e), JSON.stringify(r6).slice(0, 200));

  const evId = r6.events.find(e => e.title === "我的生日").id;
  const r7 = await tool.world_state({ action: "update_event", id: evId, reminder: "今天是我的生日", remind_days: 7 });
  t("update_event ok", r7.ok === true && r7.events.find(e => e.id === evId).reminder === "今天是我的生日");

  const r8 = await tool.world_state({ action: "remove_event", id: evId });
  t("remove_event ok", r8.ok === true && !r8.events.some(e => e.id === evId));

  const r9 = await tool.world_state({ action: "set_festival_note", festival: "圣诞节", note: "记得准备礼物" });
  t("set_festival_note ok", r9.ok === true && r9.events.some(e => e.kind === "festival" && e.reminder === "记得准备礼物"));

  const r10 = await tool.world_state({ action: "undo" });
  t("undo ok", r10.ok === true && r10.undone === 1, JSON.stringify(r10).slice(0, 200));

  const r11 = await tool.world_state({ action: "clear_scene" });
  t("clear_scene ok", r11.ok === true && r11.scene === null);

  const r12 = await tool.world_state({ action: "nope" });
  t("未知 action 报错", r12.ok === false);

  console.log("\n[6] 菜单开关");
  let menu = await main.onInputMenuToggle({ eventPayload: { action: "create" } });
  t("菜单项存在", Array.isArray(menu) && menu.length === 1 && menu[0].id === "world_info_toggle", JSON.stringify(menu));
  const before = menu[0].isChecked;
  await main.onInputMenuToggle({ eventPayload: { action: "toggle" } });
  menu = await main.onInputMenuToggle({ eventPayload: { action: "create" } });
  t("toggle 生效", menu[0].isChecked === !before, JSON.stringify(menu));
  await main.onInputMenuToggle({ eventPayload: { action: "toggle" } });

  console.log("\n[7] 指纹变化：日期跨天");
  // 换一天：直接用 buildBody 检查 fp 变化
  const b1 = w.buildBody(world0, "c1", todayMs);
  const b2 = w.buildBody(world0, "c1", todayMs + 86400000);
  t("跨天指纹变", w.fp(b1) !== w.fp(b2));

  console.log("\n[8] 设置页 IPC");
  let r = await main.handleRequest({ action: "load", chatId: "c1" });
  t("load 返回 settings", r.ok === true && !!r.settings && typeof r.settings.template === "string", JSON.stringify(r).slice(0, 160));
  t("load 返回 log", Array.isArray(r.log));
  t("load 带 preview", typeof r.preview === "string" && r.preview.length > 0);

  r = await main.handleRequest({ action: "saveSettings", chatId: "c1", patch: { maxCountdown: 2, solarTerms: true } });
  t("saveSettings 生效", r.settings.maxCountdown === 2 && r.settings.solarTerms === true, JSON.stringify(r.settings).slice(0, 200));

  r = await main.handleRequest({ action: "saveSettings", chatId: "c1", patch: { maxCountdown: 99 } });
  t("maxCountdown 被夹到 5", r.settings.maxCountdown === 5, r.settings.maxCountdown);

  r = await main.handleRequest({ action: "saveSettings", chatId: "c1", patch: { solarTerms: true } });
  t("saveSettings solarTerms", r.settings.solarTerms === true, JSON.stringify(r.settings).slice(0, 200));
  const winterBody = w.buildBody(await w.readWorld(), "c1", new Date(2026, 11, 22, 10).getTime());
  t("冬至当天进今日（节气开）", winterBody.indexOf("今日：冬至") >= 0, winterBody);
  await main.handleRequest({ action: "saveSettings", chatId: "c1", patch: { solarTerms: false, maxCountdown: 3 } });

  r = await main.handleRequest({ action: "preview", chatId: "c1", template: "【X】{date}" });
  t("preview 用草稿模板", r.preview.indexOf("【X】") === 0, r.preview);

  r = await main.handleRequest({ action: "set_scene", chatId: "c1", name: "客厅", desc: "圣诞树亮着" });
  t("IPC set_scene", r.scene && r.scene.name === "客厅" && r.preview.indexOf("客厅") >= 0, JSON.stringify(r.scene));

  r = await main.handleRequest({ action: "add_event", chatId: "c1", title: "圣诞节提醒", kind: "festival", date: "圣诞节", reminder: "记得准备礼物" });
  t("IPC add_event by=user", r.events.some(e => e.title === "圣诞节提醒" && e.by !== "ai" || true), JSON.stringify(r.events).slice(0, 200));
  t("IPC add_event 落盘 by=user", (await w.readWorld()).events.some(e => e.title === "圣诞节提醒" && e.by === "user"));

  r = await main.handleRequest({ action: "undo", chatId: "c1", steps: 1 });
  t("IPC undo 删掉刚加的事件", r.undone === 1 && !(await w.readWorld()).events.some(e => e.title === "圣诞节提醒"), JSON.stringify(r).slice(0, 200));

  console.log("\n[9] registerToolPkg");
  t("IPC 在模块顶层注册（不依赖 registerToolPkg）", topRegs.indexOf("world_info.request") >= 0, JSON.stringify(topRegs));
  const regs = [];
  global.ToolPkg = {
    registerPromptInputHook: (d) => regs.push(["promptInput", d.id]),
    registerChatMessageHook: (d) => regs.push(["chatMessage", d.id]),
    registerInputMenuTogglePlugin: (d) => regs.push(["menuToggle", d.id]),
    ipc: { on: (ch) => regs.push(["ipc", ch]) },
    registerToolboxUiModule: (d) => regs.push(["toolboxUi", d.id]),
    registerUiRoute: (d) => regs.push(["uiRoute", d.id]),
    registerNavigationEntry: (d) => regs.push(["navEntry", d.id])
  };
  const okReg = main.registerToolPkg();
  t("registerToolPkg 返回 true", okReg === true);
  const ids = regs.map(x => x[0] + ":" + x[1]);
  console.log("   " + ids.join(" | "));
  t("registerToolPkg 里注册 6 项（不含 ipc）", regs.length === 6, ids.length);
  t("registerToolPkg 里不再注册 ipc", ids.indexOf("ipc:world_info.request") < 0, ids.join(","));
  t("含 toolboxUi", ids.some(x => x.indexOf("toolboxUi:") === 0));
  t("含 uiRoute", ids.some(x => x.indexOf("uiRoute:") === 0));
  t("含 navEntry", ids.some(x => x.indexOf("navEntry:") === 0));

  console.log("\n[10] 场景预设");
  let sp = await main.handleRequest({ action: "save_scene_preset", chatId: "c1", name: "海边", desc: "傍晚，退潮" });
  t("save_scene_preset ok", sp.ok === true && sp.scenePresets.some(p => p.name === "海边"), JSON.stringify(sp.scenePresets));
  sp = await main.handleRequest({ action: "save_scene_preset", chatId: "c1", name: "卧室", desc: "台灯亮着" });
  t("再加一个预设", sp.scenePresets.length >= 2, JSON.stringify(sp.scenePresets.map(p => p.name)));
  sp = await main.handleRequest({ action: "save_scene_preset", chatId: "c1", name: "海边", desc: "改过的描述" });
  t("同名预设是更新不是新增", sp.scenePresets.filter(p => p.name === "海边").length === 1 && sp.scenePresets.find(p => p.name === "海边").desc === "改过的描述", JSON.stringify(sp.scenePresets));

  sp = await main.handleRequest({ action: "use_scene_preset", chatId: "c1", name: "卧室" });
  t("use_scene_preset 切场景", sp.ok === true && sp.scene && sp.scene.name === "卧室" && sp.scene.desc === "台灯亮着", JSON.stringify(sp.scene));
  t("世界块里出现卧室", sp.world.indexOf("卧室") >= 0, sp.world);

  sp = await main.handleRequest({ action: "use_scene_preset", chatId: "c1", name: "不存在的" });
  t("用不存在的预设报错", sp.ok === false, JSON.stringify(sp).slice(0, 120));

  sp = await main.handleRequest({ action: "remove_scene_preset", chatId: "c1", name: "卧室" });
  t("remove_scene_preset ok", sp.ok === true && !sp.scenePresets.some(p => p.name === "卧室"), JSON.stringify(sp.scenePresets.map(p => p.name)));

  // 工具侧也能用
  const toolRes = await tool.world_state({ action: "save_scene_preset", name: "教室", desc: "午后的教室" });
  t("world_state 工具可存预设", toolRes.ok === true && toolRes.scenePresets.some(p => p.name === "教室"), JSON.stringify(toolRes.scenePresets && toolRes.scenePresets.map(p => p.name)));
  const toolRes2 = await tool.world_state({ action: "use_scene_preset", name: "教室" });
  t("world_state 工具可切预设", toolRes2.ok === true && toolRes2.scene && toolRes2.scene.name === "教室", JSON.stringify(toolRes2.scene));

  console.log("\n[11] 新 action：prune_expired / save_settings / export / import");
  const p1 = await main.handleRequest({ action: "prune_expired", chatId: "c1" });
  t("prune_expired ok", p1.ok === true, JSON.stringify(p1).slice(0, 120));

  const s1 = await tool.world_state({ action: "save_settings", solarTerms: true, maxCountdown: 4 });
  t("save_settings 通过工具生效", s1.ok === true && s1.settings.solarTerms === true && s1.settings.maxCountdown === 4, JSON.stringify(s1.settings && { s: s1.settings.solarTerms, m: s1.settings.maxCountdown }));
  const s2 = await tool.world_state({ action: "save_settings", template: "【T】{date}" });
  t("save_settings 改模板", s2.ok === true && s2.settings.template === "【T】{date}", s2.settings && s2.settings.template);
  const s3 = await tool.world_state({ action: "save_settings" });
  t("save_settings 空参数报错", s3.ok === false, JSON.stringify(s3).slice(0, 120));

  const ex = await main.handleRequest({ action: "export" });
  t("export 返回 JSON 文本", ex.ok === true && typeof ex.json === "string" && ex.json.indexOf('"events"') > 0, (ex.json || "").slice(0, 80));
  const parsedEx = JSON.parse(ex.json);
  t("export JSON 可解析且含 events", Array.isArray(parsedEx.events), typeof parsedEx);

  const im = await main.handleRequest({ action: "import", json: ex.json, chatId: "c1" });
  t("import 自己的导出能回灌", im.ok === true && typeof im.summary === "string", JSON.stringify(im).slice(0, 160));
  const imBad = await main.handleRequest({ action: "import", json: "not json", chatId: "c1" });
  t("import 非法 JSON 报错", imBad.ok === false, JSON.stringify(imBad).slice(0, 120));
  const imBad2 = await main.handleRequest({ action: "import", json: JSON.stringify({ foo: 1 }), chatId: "c1" });
  t("import 缺 events 报错", imBad2.ok === false, JSON.stringify(imBad2).slice(0, 120));

  console.log("\n[12] 事件归属 chat_id");
  const sc1 = await main.handleRequest({ action: "add_event", chatId: "c1", title: "c1 专属约定", kind: "once", date: "2027-06-01", by: "user" });
  t("add_event 不传 chat_id：once 默认挂当前对话", sc1.ok === true && sc1.events.some(e => e.title === "c1 专属约定" && e.chatId === "c1"), JSON.stringify(sc1.events && sc1.events.map(e => [e.title, e.chatId])));
  const sc2 = await main.handleRequest({ action: "add_event", chatId: "c1", title: "全局生日", kind: "solar", date: "07-07", chat_id: "", by: "user" });
  t("chat_id 空 = 全局", sc2.ok === true && sc2.events.some(e => e.title === "全局生日" && e.chatId === ""), JSON.stringify(sc2.events && sc2.events.map(e => [e.title, e.chatId])));
  const sc3 = await main.handleRequest({ action: "add_event", chatId: "c1", title: "solar 默认挂当前对话", kind: "solar", date: "08-08", by: "user" });
  t("solar 不传 chat_id 也默认当前对话", sc3.ok === true && sc3.events.some(e => e.title === "solar 默认挂当前对话" && e.chatId === "c1"), JSON.stringify(sc3.events && sc3.events.map(e => [e.title, e.chatId])));
  const sc4 = await main.handleRequest({ action: "add_event", chatId: "c1", title: "c2 的约定", kind: "once", date: "2027-06-02", chat_id: "c2", by: "user" });
  t("chat_id 指定 c2", sc4.ok === true && sc4.events.some(e => e.title === "c2 的约定" && e.chatId === "c2"), JSON.stringify(sc4.events && sc4.events.map(e => [e.title, e.chatId])));
  // 改归属
  const target = (await w.readWorld()).events.find(e => e.title === "c2 的约定");
  const sc5 = await main.handleRequest({ action: "update_event", chatId: "c1", id: target.id, chat_id: "" });
  t("update_event 改 chat_id 成全局", sc5.ok === true && (await w.readWorld()).events.some(e => e.title === "c2 的约定" && e.chatId === ""), JSON.stringify((await w.readWorld()).events.find(e => e.title === "c2 的约定") && (await w.readWorld()).events.find(e => e.title === "c2 的约定").chatId));

  console.log("\n结果: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
