# world-info · 世界信息插件 设计文档

- 状态：设计定稿（2026-12-31），待开工
- 包 ID：`com.viya.world_info`，显示名「世界信息」
- 路线：自建薄插件；节日/农历/节气数据借 `chinese-days`（MIT，24KB），**不 fork 环境信息注入**（其 Operit2 版未声明许可）
- 内置「额外信息注入」保持开启，只带时间；本插件只发「世界块」，日期粒度，不含时分秒

---

## 1. 目标

1. 按天注入世界信息：日期、农历、场景、今日节日、临近倒计时、约定提醒
2. 同一天只注入一次；内容变了立刻补一条
3. AI 通过一个工具改世界：换场景、增删改事件
4. 高度自定义：节日开关、备注、事件提前天数、当天提示语、模板

非目标（v1 不做）：真实定位/天气（内置插件已有）、按角色卡分档案、跨对话共享场景。

---

## 2. 数据模型

两份 JSON，放插件配置目录（`getPluginConfigDir()`），文件式读写（同 context-compressor 的做法，跨 main/sandbox 共享）。

### world.json — 世界状态

```json
{
  "version": 1,
  "scenes": {
    "<chatId>": { "name": "海边", "desc": "傍晚，退潮，海风咸咸的", "at": 1798650000000 }
  },
  "events": [
    {
      "id": "ev_1798650000000_1",
      "title": "我的生日",
      "kind": "solar",
      "date": "06-15",
      "remindDays": 7,
      "todayText": "今天是我的生日",
      "reminder": "",
      "enabled": true,
      "by": "user",
      "createdAt": 0,
      "updatedAt": 0
    },
    {
      "id": "ev_1798650000001_2",
      "title": "圣诞节",
      "kind": "festival",
      "date": "圣诞节",
      "remindDays": 0,
      "todayText": "",
      "reminder": "圣诞节到了，记得给重要的人准备一份礼物。",
      "enabled": true,
      "by": "user",
      "createdAt": 0,
      "updatedAt": 0
    }
  ],
  "settings": {
    "masterEnabled": true,
    "injectDate": true,
    "injectLunar": true,
    "injectScene": true,
    "injectFestival": true,
    "injectCountdown": true,
    "injectEvents": true,
    "injectReminders": true,
    "injectLegalHoliday": false,
    "solarTerms": false,
    "maxCountdown": 3,
    "countdownHorizonDays": 60,
    "festivals": { "圣诞节": true, "春节": true },
    "template": "【世界】{date} {weekday} · 农历{lunar}\n场景：{scene}\n今日：{today}\n倒计时：{countdown}\n约定：{events}\n{reminders}"
  }
}
```

- `kind`: `solar`（`MM-DD`）| `lunar`（`M-D`，非闰月）| `once`（`YYYY-MM-DD`）| `festival`（`date` 写节日名，跟内置节日表走）
- `remindDays`: 0 = 仅当天；提前 N 天开始进倒计时（`festival` 事件忽略此字段：节日倒计时由节日开关管）
- `todayText`: 当天那行替换文案；空则用 `今天是{title}`
- `reminder`: **当天整段提示语**，原样进「提醒」行（可多句、可带指令）；空则不显示。与 `todayText` 分开：`todayText` 是短标签（进「今日」行），`reminder` 是完整提示（单独成行）
- `by`: `user` | `ai`（设置页建 = user，工具建 = ai）
- `festivals`: 开关表；缺省用内置默认（见 §4）

### runtime.json — 去重与日志

```json
{
  "version": 1,
  "baseline": { "<chatId>": { "fp": "a1b2c3d4", "date": "2026-12-31", "id": "world_state_1798650000000", "at": 0 } },
  "pending":  { "<chatId>": [ { "id": "world_state_…", "fp": "…", "at": 0 } ] },
  "log": [ { "ts": 0, "action": "set_scene", "before": {}, "after": {} } ]
}
```

- `baseline` 最多 128 个对话（LRU 淘汰）
- `pending` 每对话最多 8 条
- `log` 最多 200 条（环形）
- 写入一律 临时文件 → 回读校验 → move（原子）

---

## 3. 去重：指纹 + 落盘回执

**核心：指纹只算正文，不算 attachment 包装。**

```
正文 body = render(world, chatId, today)
fp = fnv1a32(body)  // 8 位十六进制

注入前：
  baseline[chatId]?.fp === fp  →  跳过
  否则：
    tag = <attachment id="world_state_<now>" filename="世界信息" type="text/plain" size="N">escaped(body)</attachment>
    pending[chatId].push({id, fp, at})   // 先记 pending，不记 baseline
    return text + " " + tag

落盘回执（registerChatMessageHook / message_persisted）：
  sender === "user" && content 含 id="world_state_"
  且该 id 在 pending[chatId] 里
    → baseline[chatId] = { fp, date, id, at }
    → 从 pending 移除该条及更早的
```

为什么不直接记 baseline：发送失败/被编辑/宿主没落盘时，记了 baseline 就永久漏发。有回执才确认。

**为什么「一天一次」自然成立**：正文第一行带日期，跨日 fp 必变。同一天里：
- 改了场景 / 加了事件 / 节日备注变了 → fp 变 → 下一条消息立刻补发
- 什么都没变 → fp 相同 → 不发

**跨日边界**：`date` 用本地 `YYYY-MM-DD`，`Date` 取 `new Date()` 本地时区（宿主本地时钟）。

**持久化注入模式**（v1 只做这个）：走 `registerPromptInputHook` 的 `before_process`，返回 `processedInput`。探针已实测宿主不会改写返回内容。

**临时注入模式**（v2）：走 `registerPromptFinalizeHook` 的 `before_send_to_model`，无落盘回执 → 只能在发送时直接写 baseline，失败无法感知。v1 不做，留字段 `persistInjectedContent` 固定为 true。

---

## 4. 节日与农历

**v0.3.0 起：内置节日表不再自动注入**（原来 19 个节日开关太多、不够自定义）。节日全靠用户自己加的事件（`kind: "festival"`），加号 → 选节日 / 写名字 → 写当天提醒。

数据源 `vendor/chinese-days.min.js`（MIT，1.5.10，24KB，纯 JS 无依赖）。仍用来算节日日期和农历。

**已实测的 API**（都在包里）：
- `getLunarDate('YYYY-MM-DD')` → `{lunarYear, lunarMon, lunarDay, isLeap, lunarMonCN, lunarDayCN, zodiac, yearCyl}`
- `getSolarDateFromLunar('YYYY-M-D')` → `{date:'YYYY-MM-DD'}`（入参是农历日期字符串；`'2027-01-01'` → `'2027-02-06'`）
- `getSolarTerms(start, end)` → `[{date, term, name, index}]`，每年 24 条
- `getLunarFestivals(start, end)` → `[{date, name:[…]}]`（含大量冷门条目，必须白名单过滤）
- `getDayDetail('YYYY-MM-DD')` → `{date, work, name}`（`name` 形如 `"Spring Festival,春节"`）
- `getYearLeapMonth(year)` → `{leapMonth, leapMonthCN, days}`

**已知坑**：
- `getSolarDateFromLunar(2027, 1, 1)` 三参数调用返回 1970 年 → **只用单字符串参数**
- 越界日期不报错而是乱算（`'2026-02-30'` → `'2026-04-18'`）→ 入参先自行校验
- `getLunarFestivals('2026')`（单年数字）返回 `[]` → **必须传日期区间**
- 1900-01-01 之前、2100 年之后的农历数据不可靠（`lunarMon:0` 之类）→ 越界时隐藏农历行，不报错
- `getSolarDateFromLunar` 对闰月不区分 → v1 只支持非闰月

**内置节日白名单**（默认开）：

| 类型 | 名称 |
|---|---|
| 公历 | 元旦 01-01、情人节 02-14、妇女节 03-08、劳动节 05-01、儿童节 06-01、国庆节 10-01、平安夜 12-24、圣诞节 12-25、跨年夜 12-31 |
| 农历 | 春节 正月初一、元宵节 正月十五、龙抬头 二月初二、端午节 五月初五、七夕 七月初七、中元节 七月十五、中秋节 八月十五、重阳节 九月初九、腊八节 腊月初八、除夕（农历年最后一天） |
| 节气 | 24 个，单独开关 `solarTerms`，默认关；清明、冬至默认算节气，不算节日 |

**除夕**：`getSolarDateFromLunar('{Y+1}-1-1')` 减 1 天。

**节日当天**：取 `getLunarDate(today)` 的 `lunarMon/lunarDay` 对表；公历直接对 `MM-DD`。

**节日事件**：`kind: "festival"` 的事件 `date` 写节日名，nextDate 直接复用内置节日表算出的该节日的下一次日期。它和「节日开关」的区别：节日开关控制「今日/倒计时」行里显不显示这个节日，`festival` 事件控制「提醒」行要不要出那段完整提示语。倒计时池按 `nextDate` 去重：同一天已有节日项时，`festival` 事件不再重复进倒计时（只出提醒行）。

**下个节日**：对每个开着的节日，算 nextDate（公历/农历同 §5 的算法，节气直接查 `getSolarTerms` 今年+明年），取 ≥ 今天的最小值，进倒计时池。

**法定节假日/调休**（可选，默认关）：`getDayDetail(today)` 的 `work` 与 `name`，`work=false` 且有名字 → 「今日放假：春节」，`work=true` 且有名字 → 「今日调休上班」。

---

## 5. 事件下次日期

```
nextDate(ev, today):
  solar:  cand = YYYY-MM-DD(today.year, MM, DD)
          若 cand < today → 取 today.year+1
          02-29 且目标年非闰年 → 02-28（标 adjusted）
  lunar:  对 Y = lunarYear(today), lunarYear(today)+1:
            d = getSolarDateFromLunar(`${Y}-${M}-${D}`)
            if d >= today → 返回
          （若 Y 的闰月 == M 且未声明 leap，跳过该闰月日）
  once:   date 本身；< today → expired
```

`daysUntil = dateDiff(today, nextDate)`（按本地日期，UTC 零点差除 86400000 取整）。

注入条件：`0 ≤ daysUntil ≤ remindDays`。`daysUntil === 0` 用 `todayText`。

---

## 6. 渲染

```
body 行：
L1  【世界】2026-12-31 星期四 · 农历冬月廿三
L2  场景：海边 · 傍晚，退潮，海风咸咸的
L3  今日：跨年夜 · 记得送礼物哦
L4  倒计时：元旦 1 天 · 春节 54 天 · 腊八 26 天
L5  约定：去海边 2027-01-15（还有 15 天）
L6  提醒：圣诞节到了，记得给重要的人准备一份礼物。
```

- 空行整行省略
- 倒计时池 = 节日（窗口内）+ 事件（`remindDays` 内、非 once、非 festival）合并按 daysUntil 升序，截 `maxCountdown`（默认 3）；「我的生日 06-15（还有 104 天）」这种长期事件落在这里
- `约定` 行 = 所有在提醒窗口内的 `once` 事件（不受 maxCountdown 限制，最多 5 条）
- `提醒` 行 = 当天 `daysUntil === 0` 且 `reminder` 非空的事件，逐条成行（多条时每条一行 `提醒：…`），**原样输出，不截断**（上限 400 字）
- `提醒` 行不设上限条数，但同一天全量提醒总长截 800 字
- 模板占位符：`{date} {weekday} {lunar} {scene} {today} {countdown} {events} {reminders}`
- 模板默认值加一行 `{reminders}`：
  ```
  【世界】{date} {weekday} · 农历{lunar}
  场景：{scene}
  今日：{today}
  倒计时：{countdown}
  约定：{events}
  {reminders}
  ```
- 模板里某行渲染后为空 → 该行删除（含换行）
- 模板可改；默认值见 §2

**转义**：正文进 attachment 前做 XML 转义（`& < > " '`），同内置插件做法。

---

## 7. 工具：world_state

子包 `packages/world_state.js`，单工具，`action` 分发。取当前对话用 `getChatId()`。

| action | 参数 | 说明 |
|---|---|---|
| `view` | — | 返回当前对话场景 + 全部事件（含 id、下次日期、daysUntil）+ 当前渲染出的世界块 |
| `set_scene` | `name` 必填，`desc` 可选 | 设当前对话场景 |
| `clear_scene` | — | 清当前对话场景 |
| `add_event` | `title`、`kind`、`date` 必填；`remind_days`、`today_text`、`reminder` 可选 | 校验日期格式，`kind=once` 且已过期 → 拒绝并提示 |
| `update_event` | `id` 必填；其余任意字段 | 只改传入的字段 |
| `remove_event` | `id` 必填 | 删除 |
| `set_festival_note` | `festival`、`note` | 设某节日当天提示语（`note` 空 = 清除） |
| `undo` | `steps` 默认 1 | 回滚最近 N 条 log |

> 注：`festivalNotes` 已合并进 `events`（`kind: "festival"`），`set_festival_note` 保留为便捷入口：等价于查找/新建一条 `kind=festival` 的事件并写 `reminder`。

- 每次写操作 push 一条 log（before/after 快照）
- 返回：`{ ok, action, world: <新渲染的正文>, events: [...], scene: {...} }`，同一轮就能看到改完的结果
- 日期校验：`solar` `^\d{2}-\d{2}$` 且月日合法；`lunar` `^\d{1,2}-\d{1,2}$` 且 `1≤M≤12, 1≤D≤30`；`once` `^\d{4}-\d{2}-\d{2}$` 且真实存在
- 长度上限：`title` 60、`todayText` 120、`reminder` 400，去控制字符（保留换行）

**权限（已定 A）**：全开放 + 留痕。AI 可改可删任何事件，但每次留 log，设置页能看能回滚。

---

## 8. 钩子与运行时

| 钩子 | 用途 |
|---|---|
| `registerPromptInputHook` | `before_process` → 注入世界块（持久化） |
| `registerChatMessageHook` | `message_persisted` → 确认回执，写 baseline |
| `registerPromptFinalizeHook` | v2 预留（临时注入） |
| `registerInputMenuTogglePlugin` | 快捷开关（总开关） |
| `registerToolboxUiModule` + `registerUiRoute` + `registerNavigationEntry` | 设置页（二期） |

- 所有 hook 函数必须从模块 `exports` 导出（否则注册被拒）
- 时间预算：全本地计算，目标 < 200ms；宿主 pre-hook 默认 4s，留足余量
- 无网络请求
- chatId 取法：`payload.chatId` → `payload.metadata.executionContext.chatId`；空则跳过
- 当前用户消息不在 `preparedHistory` 里（历史探针结论），所以注入只能走 `processedInput`

---

## 9. 设置页（二期）

Compose DSL 屏（`runtime: "compose_dsl"`，`withContext("main", …)` 读写，同环境信息注入插件做法）：

- 总开关 / 各区块开关（日期、农历、场景、节日、倒计时、约定、提醒、调休、节气）
- 节日白名单开关表 + 每个节日的备注输入（= `kind=festival` 事件的 `reminder`）
- 事件列表：增 / 改 / 删 / 启停 / 排序；显示下次日期与 daysUntil；`reminder` 多行输入框
- 模板编辑 + 实时预览（用「更新预览」按钮，不自动发消息）
- 改动日志列表 + 撤销按钮
- 场景：只读展示当前对话（写操作走工具）

---

## 10. 文件结构

```
projects/world-info/
  DESIGN.md            ← 本文
  manifest.json        toolpkg_id / api_version 2.0.1 / subpackages: [world_state]
  main.js              钩子注册（main 上下文）
  shared/world.js      状态读写、指纹、渲染、日期算法（main + sandbox 共用）
  packages/world_state.js   工具（sandbox 上下文）
  vendor/chinese-days.min.js
  vendor/chinese-days.LICENSE
  tests/               node 直跑的单测（日期算法、指纹、渲染）
```

`manifest.json` 关键字段：`schema_version: 1`、`api_version: "2.0.1"`、`enabled_by_default: false`、`subpackages: [{id:"world_state", entry:"packages/world_state.js", enabled_by_default: true, …}]`。不需要 `requires`（不依赖角色卡）。

---

## 11. 分期与验收

### 一期：核心 ✅ 已完成（2026-12-31）
- [x] `shared/world.js`：读写（原子）、指纹、日期算法、渲染（含 `reminders` 行）
- [x] `main.js`：`promptInputHook` + `chatMessageHook` + 菜单开关
- [x] `packages/world_state.js`：view / set_scene / clear_scene / add_event / update_event / remove_event / undo
- [x] `tests/`：日期算法、闰年 02-29、农历换算、除夕、指纹稳定性、festival 事件、reminder 行（46 pass）
- [x] 打包 `dist/world-info-v0.1.0.toolpkg`（24.9KB），已导入并启用（device scope）

验收：
1. 发一条消息 → 消息尾出现世界块（日期、农历、场景、今日、倒计时）
2. 同一天再发 → 不重复
3. 工具 `set_scene 海边` → 下一条消息世界块变化
4. 落盘回执后 baseline 更新（日志可见）
5. 改系统日期到次日（或临时改 today）→ 倒计时数字变 1 天 → 再发 → 新世界块
6. 工具 `add_event 我的生日 solar 06-15` → view 能看到下次日期
7. 工具 `add_event title=圣诞节 kind=festival date=圣诞节 reminder="圣诞节到了…"` → 12-25 当天世界块出现「提醒」行，且**当天第一次**消息就带（其余日子只有倒计时，由节日开关控制）
8. 同一天 reminder 已注入过 → 不再重复（指纹没变）

### 二期：设置页 ✅ 已完成（2026-12-31，v0.2.0）
- [x] Compose DSL 设置页 `ui/index.ui.js`（总开关 / 注入开关 / 数量 / 模板 / 事件增删改 / 日志撤销 / 场景）
- [x] 菜单开关、侧边栏入口（`world_info_sidebar`，icon `public`，order 168）
- [x] IPC 通道 `world_info.request`（load / saveSettings / preview / set_scene / add_event / update_event / remove_event / undo）
- [x] `shared/ops.js` 抽出来给工具和 IPC 共用
- [x] `tests/ui-test.js` 假 ctx 渲染 + 交互（25 pass）

### 二期修订（v0.3.0，2026-12-31）
- 去掉内置 19 个节日开关（截图反馈：太多、不够自定义）
- 节日改成「节日与提醒」卡片：**+ 按钮 → 选节日 chip / 写名字 → 填提醒 → 添加**
- 节日事件在卡片里直接列：开关 / 编辑 / 删除，显示下次日期与 daysUntil
- 渲染侧：今日/倒计时/提醒全部只来自用户事件（节气可选），不再遍历内置表
- 去掉 `injectFestival` / `injectLegalHoliday` 两个开关和 `settings.festivals` 字段

### 三期（可选）
- 临时注入模式（promptFinalize）
- 节气开关、调休开关默认值调整
- 跨对话场景模板

---

## 12. 待定 / 风险

- 设置页在 compose DSL 里能否拿到 chatId 未验证 → 场景编辑只走工具
- `chinese-days` 在 QuickJS 里的加载耗时未测 → 一期实测，>500ms 就改为按需懒加载
- 农历 2100 年边界 → 越界隐藏农历行
- 工具与钩子并发写同一文件 → 共用同一把锁（同 context-compressor 的 `withStateLock`）

## 13. 实测记录（2026-12-31）

- 导入：`operit2 package import …/world-info-v0.1.0.toolpkg` → `com.viya.world_info`，落在 **device** scope
- 配置目录：`…/runtime/identities/<id>/extensions/device/plugins/configs/com.viya.world_info/`（`world.json` + `runtime.json`）
- `world_state view` 真机返回正常：`today 2026-12-31`、农历「冬月廿三」、倒计时「元旦 1 天 · 腊八节 15 天 · 除夕 36 天」
- `add_event`（我的生日 06-15，remind_days 7）→ `next 2027-06-15, daysUntil 104`，写入 world.json 成功
- `set_scene`（海边）→ 世界块立刻出现「场景：海边 · 傍晚，退潮，海风咸咸的」
- `runtime.json` 的 `log` 记了两条 before/after 快照
- 注：容器内 `date` 是 UTC，真机 `getChatId()` 是对话 id；测试时注意本地时区差异（工具内 `new Date()` 走宿主本地时区）
- ⚠️ `package exec com.viya.world_info:world_state` 找不到工具；要用子包名 **`world_state:world_state`** 调用
- v0.2.0 已导入（`world-info-v0.1.0.toolpkg` 文件名没跟着版本走，因为 Operit 导入时用旧名存盘；包内 manifest 是 0.2.0）
- 日志确认 `registerToolPkg` 返回 `true`，注册过程无异常；`ui/index.ui.js` require 成功
- ⚠️ 设置页 UI 还没在真机上打开过（侧边栏入口/工具箱入口需要手动点一下验证）
