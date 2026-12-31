/* METADATA
{
    "name": "world_state",
    "api_version": "2.0.1",
    "display_name": {
        "zh": "世界状态",
        "en": "World State"
    },
    "description": {
        "zh": "查看和修改当前对话的世界信息：场景（地点）、事件（生日/纪念日/约定）、节日提醒。改完立即返回新的世界块。",
        "en": "View and edit the current chat's world state: scene (place), events (birthdays/anniversaries/appointments), festival reminders. Returns the freshly rendered world block after each change."
    },
    "enabledByDefault": true,
    "tools": [
        {
            "name": "world_state",
            "description": {
                "zh": "用 action 分发：view 查看全部；set_scene / clear_scene 改当前对话的场景（地点）；save_scene_preset / use_scene_preset / remove_scene_preset 管理场景预设；add_event / update_event / remove_event 增删改事件；set_festival_note 设置某节日当天的提示语；save_settings 改注入开关 / 模板 / 数量；prune_expired 清掉过期的一次性事件；undo 回滚最近改动。事件 kind 可为 solar(MM-DD 每年公历)、lunar(M-D 每年农历)、once(YYYY-MM-DD 一次性)、festival(date 写节日名)、daily(每天)、weekly(date 写星期几 1-7)、monthly(date 写几号 1-31)、custom(date 写起始日 + every 每几天)、random(每天按 chance 概率触发，1-100)。时段型事件可带 window {from,to}（HH:MM，留空=全天），在时间窗内出现在世界块的「此刻」行。事件可带 scene_name/scene_desc：那天触发时自动把场景切过去（比如约定某天去海边，那天世界块场景就变成海边）。reminder 是当天整段提示语，会原样出现在世界块的「提醒」行；reminder / today_text 里可用 {title} {date} {md} {days} {weekday} {lunar} 变量。",
                "en": "Dispatch by action: view; set_scene / clear_scene; add_event / update_event / remove_event; set_festival_note; undo. Event kind: solar (MM-DD yearly), lunar (M-D yearly lunar), once (YYYY-MM-DD), festival (name), daily, weekly (date = weekday 1-7), monthly (date = day 1-31), custom (date = start date + every = N days), random (fires each day with chance 1-100). Time-based kinds accept window {from,to} (HH:MM, empty = all day) and show up on the 'now' line while inside the window. Events may carry scene_name/scene_desc: when the event fires that day, the scene is switched to it automatically. reminder is the full text shown on the 'reminder' line on that day."
            },
            "parameters": [
                {
                    "name": "action",
                    "description": {"zh": "view | set_scene | clear_scene | save_scene_preset | remove_scene_preset | use_scene_preset | add_event | update_event | remove_event | set_festival_note | save_settings | prune_expired | undo", "en": "view | set_scene | clear_scene | save_scene_preset | remove_scene_preset | use_scene_preset | add_event | update_event | remove_event | set_festival_note | save_settings | prune_expired | undo"},
                    "type": "string",
                    "required": true
                },
                {
                    "name": "name",
                    "description": {"zh": "set_scene / save_scene_preset / use_scene_preset / remove_scene_preset：场景名（预设名）", "en": "set_scene / save_scene_preset / use_scene_preset / remove_scene_preset: scene (preset) name"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "desc",
                    "description": {"zh": "set_scene / save_scene_preset：场景描述", "en": "set_scene / save_scene_preset: scene description"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "id",
                    "description": {"zh": "update_event / remove_event：事件 id", "en": "update_event / remove_event: event id"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "title",
                    "description": {"zh": "add_event：事件标题", "en": "add_event: event title"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "kind",
                    "description": {"zh": "add_event：solar | lunar | once | festival | daily | weekly | monthly | custom | random", "en": "add_event: solar | lunar | once | festival | daily | weekly | monthly | custom | random"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "date",
                    "description": {"zh": "add_event：solar 写 MM-DD；lunar 写 M-D；once 写 YYYY-MM-DD；festival 写节日名；weekly 写星期几 1-7（逗号分隔）；monthly 写几号；custom 写起始日 YYYY-MM-DD；daily 留空", "en": "add_event: solar MM-DD; lunar M-D; once YYYY-MM-DD; festival name; weekly weekday 1-7 csv; monthly day of month; custom start YYYY-MM-DD; daily empty"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "every",
                    "description": {"zh": "custom：每几天一次（默认 1）", "en": "custom: repeat every N days"},
                    "type": "integer",
                    "required": false
                },
                {
                    "name": "chance",
                    "description": {"zh": "random：每天触发概率 1-100（默认 30）", "en": "random: daily trigger probability 1-100 (default 30)"},
                    "type": "integer",
                    "required": false
                },
                {
                    "name": "scene_name",
                    "description": {"zh": "add_event / update_event：这条事件触发那天自动切到的场景名（留空 = 不切）", "en": "add_event / update_event: scene name to switch to on the day this event fires (empty = no switch)"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "scene_desc",
                    "description": {"zh": "add_event / update_event：配合 scene_name 的场景描述", "en": "add_event / update_event: scene description paired with scene_name"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "from",
                    "description": {"zh": "时段型事件：起始时间 HH:MM（留空 = 全天）", "en": "time-based events: window start HH:MM (empty = all day)"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "to",
                    "description": {"zh": "时段型事件：结束时间 HH:MM（可跨午夜）", "en": "time-based events: window end HH:MM (may cross midnight)"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "remind_days",
                    "description": {"zh": "add_event / update_event：提前几天开始提醒，0 = 仅当天", "en": "add_event / update_event: days ahead to start reminding, 0 = day only"},
                    "type": "integer",
                    "required": false
                },
                {
                    "name": "today_text",
                    "description": {"zh": "add_event / update_event：当天「今日」行的短文案", "en": "add_event / update_event: short text for the today line"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "reminder",
                    "description": {"zh": "add_event / update_event：当天整段提示语（原样进「提醒」行）", "en": "add_event / update_event: full reminder text for the day"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "enabled",
                    "description": {"zh": "add_event / update_event：是否启用", "en": "add_event / update_event: enabled"},
                    "type": "boolean",
                    "required": false
                },
                {
                    "name": "festival",
                    "description": {"zh": "set_festival_note：节日名", "en": "set_festival_note: festival name"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "note",
                    "description": {"zh": "set_festival_note：提示语，空字符串 = 清除", "en": "set_festival_note: reminder text, empty = clear"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "steps",
                    "description": {"zh": "undo：回滚步数，默认 1", "en": "undo: number of steps, default 1"},
                    "type": "integer",
                    "required": false
                },
                {
                    "name": "template",
                    "description": {"zh": "save_settings：世界块模板（占位符 {date} {weekday} {lunar} {scene} {today} {active} {countdown} {events} {reminders}）", "en": "save_settings: world block template"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "maxCountdown",
                    "description": {"zh": "save_settings：倒计时最多显示几条（1-5）", "en": "save_settings: max countdown entries (1-5)"},
                    "type": "integer",
                    "required": false
                },
                {
                    "name": "countdownHorizonDays",
                    "description": {"zh": "save_settings：倒计时窗口天数（1-365）", "en": "save_settings: countdown horizon days (1-365)"},
                    "type": "integer",
                    "required": false
                },
                {
                    "name": "masterEnabled",
                    "description": {"zh": "save_settings：总开关", "en": "save_settings: master switch"},
                    "type": "boolean",
                    "required": false
                },
                {
                    "name": "injectDate",
                    "description": {"zh": "save_settings：注入日期与星期", "en": "save_settings: inject date"},
                    "type": "boolean",
                    "required": false
                },
                {
                    "name": "injectLunar",
                    "description": {"zh": "save_settings：注入农历", "en": "save_settings: inject lunar"},
                    "type": "boolean",
                    "required": false
                },
                {
                    "name": "injectScene",
                    "description": {"zh": "save_settings：注入场景", "en": "save_settings: inject scene"},
                    "type": "boolean",
                    "required": false
                },
                {
                    "name": "injectCountdown",
                    "description": {"zh": "save_settings：注入倒计时", "en": "save_settings: inject countdown"},
                    "type": "boolean",
                    "required": false
                },
                {
                    "name": "injectEvents",
                    "description": {"zh": "save_settings：注入约定（一次性事件）", "en": "save_settings: inject events"},
                    "type": "boolean",
                    "required": false
                },
                {
                    "name": "injectReminders",
                    "description": {"zh": "save_settings：注入当天提醒", "en": "save_settings: inject reminders"},
                    "type": "boolean",
                    "required": false
                },
                {
                    "name": "injectActive",
                    "description": {"zh": "save_settings：注入此刻（时段/随机事件）", "en": "save_settings: inject active line"},
                    "type": "boolean",
                    "required": false
                },
                {
                    "name": "solarTerms",
                    "description": {"zh": "save_settings：节气也进今日/倒计时", "en": "save_settings: include solar terms"},
                    "type": "boolean",
                    "required": false
                }
            ]
        }
    ]
}
*/

"use strict";

const w = require("../shared/world.js");
const ops = require("../shared/ops.js");

function finish(promise) {
  return promise.then(function (res) {
    try { complete(res); } catch (_) {}
    return res;
  }).catch(function (e) {
    const r = { ok: false, error: w.errText(e) };
    try { complete(r); } catch (_) {}
    return r;
  });
}

function currentChatId() {
  try {
    const id = typeof getChatId === "function" ? getChatId() : "";
    if (id) return String(id);
  } catch (_) {}
  return "";
}

function world_state(params) {
  return finish(ops.doWorldState(currentChatId(), params || {}));
}

exports.world_state = world_state;
