/* METADATA
{
    "name": "world_state",
    "api_version": "2.0.1",
    "display_name": {
        "zh": "世界状态",
        "en": "World State"
    },
    "description": {
        "zh": "管理当前对话的场景与日程提醒。",
        "en": "Manage this chat's scene and schedule reminders."
    },
    "enabledByDefault": true,
    "tools": [
        {
            "name": "world_state",
            "description": {
                "zh": "管理当前对话的场景与日程提醒（生日 / 纪念日 / 约定 / 节日）。用 action 分发，kind 决定事件类型。",
                "en": "Manage this chat's scene and schedule reminders (birthdays / anniversaries / appointments / festivals). Dispatch by action; kind selects the event type."
            },
            "parameters": [
                {
                    "name": "action",
                    "description": {"zh": "view | set_scene | clear_scene | add_event | update_event | remove_event | save_settings | undo | save_scene_preset | use_scene_preset | remove_scene_preset | set_festival_note | prune_expired", "en": "view | set_scene | clear_scene | add_event | update_event | remove_event | save_settings | undo | save_scene_preset | use_scene_preset | remove_scene_preset | set_festival_note | prune_expired"},
                    "type": "string",
                    "required": true
                },
                {
                    "name": "name",
                    "description": {"zh": "场景名 / 预设名", "en": "scene / preset name"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "desc",
                    "description": {"zh": "场景描述", "en": "scene description"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "id",
                    "description": {"zh": "事件 id", "en": "event id"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "title",
                    "description": {"zh": "事件标题", "en": "event title"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "kind",
                    "description": {"zh": "事件类型：solar | lunar | once | festival | daily | weekly | monthly | custom | random", "en": "event kind: solar | lunar | once | festival | daily | weekly | monthly | custom | random"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "date",
                    "description": {"zh": "按 kind 写：solar MM-DD / lunar M-D / once YYYY-MM-DD / festival 节日名 / weekly 1-7 / monthly 几号 / custom 起始日", "en": "per kind: solar MM-DD / lunar M-D / once YYYY-MM-DD / festival name / weekly 1-7 / monthly day / custom start"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "every",
                    "description": {"zh": "custom 每几天", "en": "custom: every N days"},
                    "type": "integer",
                    "required": false
                },
                {
                    "name": "chance",
                    "description": {"zh": "random 触发概率 1-100", "en": "random: chance 1-100"},
                    "type": "integer",
                    "required": false
                },
                {
                    "name": "scene_name",
                    "description": {"zh": "那天自动切到的场景", "en": "scene to switch to on that day"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "scene_desc",
                    "description": {"zh": "场景描述", "en": "scene description"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "from",
                    "description": {"zh": "时段开始 HH:MM（留空=全天）", "en": "window start HH:MM (empty = all day)"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "to",
                    "description": {"zh": "时段结束 HH:MM（可跨午夜）", "en": "window end HH:MM (may cross midnight)"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "remind_days",
                    "description": {"zh": "提前几天提醒，0=仅当天", "en": "days ahead, 0 = day only"},
                    "type": "integer",
                    "required": false
                },
                {
                    "name": "today_text",
                    "description": {"zh": "当天短文案", "en": "short text for today"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "reminder",
                    "description": {"zh": "当天提示语（原样进「提醒」行）", "en": "day-of reminder text"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "enabled",
                    "description": {"zh": "是否启用", "en": "enabled"},
                    "type": "boolean",
                    "required": false
                },
                {
                    "name": "chat_id",
                    "description": {"zh": "归属：空串 = 所有对话都生效；填对话 id = 只在该对话生效。不传 = 当前对话", "en": "scope: empty = all chats; a chat id = only that chat. Omitted = current chat"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "festival",
                    "description": {"zh": "节日名", "en": "festival name"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "note",
                    "description": {"zh": "提示语，空=清除", "en": "reminder text, empty = clear"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "steps",
                    "description": {"zh": "回滚步数", "en": "steps to undo"},
                    "type": "integer",
                    "required": false
                },
                {
                    "name": "template",
                    "description": {"zh": "世界块模板，占位符 {date} {weekday} {lunar} {scene} {today} {active} {countdown} {events} {reminders}", "en": "world block template"},
                    "type": "string",
                    "required": false
                },
                {
                    "name": "maxCountdown",
                    "description": {"zh": "倒计时最多几条 1-5", "en": "max countdown entries 1-5"},
                    "type": "integer",
                    "required": false
                },
                {
                    "name": "countdownHorizonDays",
                    "description": {"zh": "倒计时窗口天数 1-365", "en": "countdown horizon days 1-365"},
                    "type": "integer",
                    "required": false
                },
                {
                    "name": "masterEnabled",
                    "description": {"zh": "总开关", "en": "master switch"},
                    "type": "boolean",
                    "required": false
                },
                {
                    "name": "injectDate",
                    "description": {"zh": "注入日期与星期", "en": "inject date"},
                    "type": "boolean",
                    "required": false
                },
                {
                    "name": "injectLunar",
                    "description": {"zh": "注入农历", "en": "inject lunar"},
                    "type": "boolean",
                    "required": false
                },
                {
                    "name": "injectScene",
                    "description": {"zh": "注入场景", "en": "inject scene"},
                    "type": "boolean",
                    "required": false
                },
                {
                    "name": "injectCountdown",
                    "description": {"zh": "注入倒计时", "en": "inject countdown"},
                    "type": "boolean",
                    "required": false
                },
                {
                    "name": "injectEvents",
                    "description": {"zh": "注入约定", "en": "inject events"},
                    "type": "boolean",
                    "required": false
                },
                {
                    "name": "injectReminders",
                    "description": {"zh": "注入当天提醒", "en": "inject reminders"},
                    "type": "boolean",
                    "required": false
                },
                {
                    "name": "injectActive",
                    "description": {"zh": "注入此刻", "en": "inject active line"},
                    "type": "boolean",
                    "required": false
                },
                {
                    "name": "solarTerms",
                    "description": {"zh": "节气", "en": "solar terms"},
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
