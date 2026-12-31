# world-info · 世界信息

Operit2 ToolPkg 插件。按天给对话注入一份「世界块」：日期、农历、场景（地点）、今日、此刻、倒计时、约定与当天提醒。同一天只注入一次；内容一变立刻补一条。AI 用 `world_state` 工具改场景、增删事件、改设置。

- 包 ID：`com.viya.world_info`
- 版本：`0.9.1`，`api_version: 2.0.1`
- 入口：`main.js`（main 上下文，钩子 + IPC）+ `packages/world_state.js`（sandbox 上下文，1 个工具）
- 共享：`shared/world.js`（状态、指纹、日期、渲染）+ `shared/ops.js`（工具与 IPC 共用的操作层）
- 设置页：`ui/index.ui.js`（Compose DSL）
- 数据：`vendor/chinese-days.min.js`（MIT，农历/节气/节假日）

## 世界块长什么样

```
【世界】2026-12-31 星期四 · 农历冬月廿三
场景：海边 · 傍晚，退潮，海风咸咸的
今日：跨年夜
此刻：清晨散步（06:00-09:00）
倒计时：元旦 1 天 · 腊八节 15 天 · 除夕 36 天
约定：去海边 2027-01-15（还有 15 天）
提醒：圣诞节到了，记得给重要的人准备一份礼物。
```

- 空行整行省略；模板可改（`settings.template`）
- 模板占位符：`{date} {weekday} {lunar} {scene} {today} {active} {countdown} {events} {reminders}`
- 事件文案（`todayText` / `reminder`）里还能用：`{title} {date} {md} {days} {weekday} {lunar}`

## 去重：指纹 + 落盘回执

1. 拼出正文 `body`，`fp = fnv1a32(body)`
2. `baseline[chatId].fp === fp` → 跳过
3. 否则拼 `<attachment id="world_state_<ts>" filename="世界信息">…</attachment>`，先记 `pending[chatId]`（带 `PENDING_TTL_MS` 10 分钟）
4. 消息落盘后 `message_persisted` 回执到达 → 把 `pending` 里那条写成 `baseline`

- 跨日 → 正文第一行日期变了 → fp 变 → 一天一次自然成立
- 同一天改场景 / 加事件 / 场景切了 → fp 变 → 下一条消息立刻补发
- 回执没到（发送失败/未落盘）→ 10 分钟后 pending 过期，允许重发
- `baseline` 最多 128 个对话；`pending` 每对话最多 8 条

## 事件模型

| kind | date 写法 | 说明 |
|---|---|---|
| `solar` | `06-15` | 每年公历；`02-29` 平年落 02-28 |
| `lunar` | `1-1` | 每年农历（非闰月） |
| `once` | `2027-01-15` | 一次性约定，过期后进「已过期」列表（不注入） |
| `festival` | `圣诞节` | 节日名 / `MM-DD` / `M-D` / `YYYY-MM-DD` |
| `daily` | 空 | 每天（可配 window） |
| `weekly` | `1,3,5` | 每周几（1=周一 … 7=周日） |
| `monthly` | `15` | 每月几号（1-31，小月落月末） |
| `custom` | `2027-01-01` + `every` | 从起始日每 N 天 |
| `random` | 空 + `chance` | 每天按 chance%（1-100）抽签，同日结果固定 |

字段：

- `remindDays`：提前几天开始进倒计时（0 = 仅当天）
- `window`：`{ from, to }`，HH:MM；留空 = 全天；可跨午夜（22:00 → 02:00）
- `todayText`：当天「今日」行的短文案
- `reminder`：当天整段提示语，原样进「提醒」行（最多 400 字）
- `scene`：`{ name, desc }`——事件触发那天自动把场景切过去（优先于常驻场景）
- `chatId`：归属。空 = 所有对话生效；对话 id = 只在该对话生效（不传时默认当前对话）
- `every`（custom）、`chance`（random）
- `enabled`、`by`（user / ai）

## 工具 `world_state`

| action | 参数 | 说明 |
|---|---|---|
| `view` | — | 场景 + 事件（含 next / daysUntil）+ 当前世界块 |
| `set_scene` / `clear_scene` | `name`、`desc` | 当前对话的场景 |
| `save_scene_preset` / `use_scene_preset` / `remove_scene_preset` | `name`、`desc` | 场景预设（上限 40，同名视为更新） |
| `add_event` | `title`、`kind`、`date`、`every`、`chance`、`window`/`from`/`to`、`remind_days`、`today_text`、`reminder`、`scene_name`、`scene_desc`、`chat_id`、`enabled` | 校验日期；不传 `chat_id` 默认当前对话 |
| `update_event` | `id` + 任意字段 | 只改传入的 |
| `remove_event` | `id` | 删除 |
| `set_festival_note` | `festival`、`note` | 便捷入口：找/建 `kind=festival` 事件写 `reminder` |
| `save_settings` | `template`、`maxCountdown`、`countdownHorizonDays`、8 个 `inject*` / `solarTerms` | 改设置 |
| `prune_expired` | — | 清掉过期的一次性事件 |
| `undo` | `steps` 默认 1 | 回滚最近 N 次改动 |

- 每次写操作 push 一条 log（before/after 快照），`undo` 靠它回滚
- 返回 `{ ok, chatId, scene, scenePresets, events, expired, settings, today, world }`

## 设置页（Compose DSL）

- 顶部：**世界信息总开关**（常驻）
- **月历** 6×7（周日起）：每格 = 公历数字 + 一行小字（事件名蓝 / 节气绿 / 农历）；今天实心圆，选中描边
- 点日期 → 下方展开这天的面板：农历 / 节气、当天事件（改 ✎ / 删 🗑 图标）、「＋ 给这天加一条」表单
- 表单：标题 → 频率 chip（9 种）→ 日期（按频率变）→ 时段 from/to → 切到场景 → 生效范围 → 提醒什么
- 生效范围：当前对话 / 所有对话 / 指定对话（弹窗滚动选择，最近的排最前）
- 场景卡片：预设胶囊（点一下切换）+ 右上 `+` 展开编辑区
- 注入内容（8 个开关）、数量、模板（含草稿预览）、备份与迁移（导出 / 导入）、已过期、最近改动（撤销）

## 钩子

| 钩子 | 用途 |
|---|---|
| `registerPromptInputHook` | `before_process` → 注入世界块（持久化） |
| `registerChatMessageHook` | `message_persisted` → 确认回执，写 baseline |
| `registerInputMenuTogglePlugin` | 菜单开关（`settings.masterEnabled`） |

## 文件

```
manifest.json
main.js
shared/world.js
shared/ops.js
packages/world_state.js
ui/index.ui.js
vendor/chinese-days.min.js
vendor/chinese-days.LICENSE
resources/logo.svg
tests/test.js        假宿主单测：node tests/test.js
tests/ui-test.js     假 ctx 渲染设置页：node tests/ui-test.js
build.py             打包到 dist/world-info-v0.9.1.toolpkg
```

## 测试

```bash
node tests/test.js
node tests/ui-test.js
```

## 未做

- 临时注入模式（promptFinalize，不落盘）
- 跨对话共享场景
- 重复事件「跳过这一次」
- 事件优先级（多条事件都带 scene 时目前按数组顺序）
