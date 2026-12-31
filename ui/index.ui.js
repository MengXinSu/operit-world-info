"use strict";

/**
 * world-info · 设置页（Compose DSL / compose_dsl 运行时）
 * 与 main 通过 IPC 通道 "world_info.request" 通信。
 * 所有读写都经 withContext("main", …) 落到 shared/ops.js。
 *
 * 布局：日历（点日期 → 下方展开这天的面板）→ 折叠的「更多设置」
 */

function Screen(ctx) {
  var UI = ctx.UI;
  var M = ctx.Modifier;
  var colors = ctx.MaterialTheme.colorScheme;

  var stateRef = ctx.useState("wi_state", {
    loaded: false,
    busy: false,
    error: "",
    notice: "",
    chatId: "",
    chatTitle: "",
    chats: [],
    chatsLoaded: false,
    chatPickFor: null,
    chatPickOpen: false,
    settings: {},
    events: [],
    scene: null,
    scenePresets: [],
    expired: [],
    today: "",
    preview: "",
    draftPreview: "",
    templateDraft: "",
    log: [],
    year: 0,
    month: 0,
    cells: [],
    selDate: "",
    editingId: "",
    draft: null,
    addOpen: false,
    addDraft: null,
    sceneEdit: false,
    presetEdit: false,
    nums: {}
  });
  var st = stateRef[0];
  var setSt = stateRef[1];
  var live = ctx.useRef("wi_live", st);
  live.current = st;

  var alive = ctx.useRef("wi_alive", true);
  ctx.useEffect("wi_life", function () {
    alive.current = true;
    return function () { alive.current = false; };
  }, []);

  function patch(p) {
    var next = {};
    for (var k in live.current) next[k] = live.current[k];
    for (var k2 in p) next[k2] = p[k2];
    live.current = next;
    setSt(next);
  }

  function errText(e) {
    return String(e && e.message ? e.message : e);
  }

  async function request(action, payload) {
    var body = { action: action };
    if (payload) for (var k in payload) body[k] = payload[k];
    return await ToolPkg.ipc.call("world_info.request", body, { targetRuntime: "main" });
  }

  /* 导出配置：读当前 world.json 全文，交给系统保存对话框 */
  async function exportConfig() {
    try {
      var res = await request("export");
      if (!res || !res.ok) { patch({ error: (res && res.error) || "导出失败" }); return; }
      if (typeof ctx.saveFile !== "function") {
        patch({ error: "当前环境不支持保存文件，可以把这段复制走：\n" + res.json.slice(0, 400) });
        return;
      }
      var name = "world-info-" + (live.current.today || "config") + ".json";
      var r = await ctx.saveFile({
        suggestedName: name,
        content: res.json,
        mimeType: "application/json",
        extensions: ["json"]
      });
      if (r && r.cancelled) return;
      patch({ notice: "已导出 " + (r && r.path ? r.path : name) });
    } catch (e) {
      patch({ error: errText(e) });
    }
  }

  /* 导入配置：系统选文件 → 读 JSON → 交给 main 校验并覆盖 */
  async function importConfig() {
    try {
      if (typeof ctx.openFilePicker !== "function") { patch({ error: "当前环境不支持选文件" }); return; }
      var picked = await ctx.openFilePicker({ picker: "document", allowMultiple: false, mimeTypes: ["application/json"], maxContentBytes: 262144 });
      if (!picked || picked.cancelled || !picked.files || !picked.files.length) return;
      var f = picked.files[0];
      var b64 = f.contentBase64 || "";
      if (!b64) { patch({ error: "读不到文件内容" }); return; }
      var text = atob(b64);
      var res = await request("import", { json: text });
      if (!res || !res.ok) { patch({ error: (res && res.error) || "导入失败" }); return; }
      patch({ notice: "已导入：" + (res.summary || "") });
      void load();
    } catch (e) {
      patch({ error: errText(e) });
    }
  }

  function applyState(res, extra) {
    var p = { loaded: true };
    if (res.world !== undefined) p.world = res.world;
    if (res.settings !== undefined) p.settings = res.settings || {};
    if (res.events !== undefined) p.events = res.events || [];
    if (res.expired !== undefined) p.expired = res.expired || [];
    if (res.scene !== undefined) p.scene = res.scene || null;
    if (res.scenePresets !== undefined) p.scenePresets = res.scenePresets || [];
    if (res.today !== undefined) p.today = res.today || "";
    if (res.chatId !== undefined) p.chatId = res.chatId || "";
    if (res.chatTitle !== undefined) p.chatTitle = res.chatTitle || "";
    if (res.preview !== undefined) p.preview = res.preview || "";
    if (res.log !== undefined) p.log = res.log || [];
    if (res.year) p.year = res.year;
    if (res.month) p.month = res.month;
    if (extra) for (var k in extra) p[k] = extra[k];
    patch(p);
  }

  async function loadMonth(y, m) {
    try {
      var g = await request("month", { year: y, month: m });
      if (!alive.current) return;
      if (g && g.ok) patch({ cells: g.cells || [], year: g.year, month: g.month, today: g.today || live.current.today });
      else if (g && g.error) patch({ error: g.error });
    } catch (e) {
      if (alive.current) patch({ error: errText(e) });
    }
  }

  async function load() {
    patch({ busy: true, error: "" });
    try {
      var res = await request("load");
      if (!alive.current) return;
      applyState(res, {
        busy: false,
        templateDraft: (res.world && res.world.settings && res.world.settings.template) || "",
        selDate: res.today || ""
      });
      if (res.year && res.month) await loadMonth(res.year, res.month);
    } catch (e) {
      if (!alive.current) return;
      patch({ busy: false, error: errText(e) });
    }
  }

  ctx.useEffect("wi_load", function () {
    void load();
    return function () {};
  }, []);

  async function send(action, payload, okNote) {
    patch({ busy: true, error: "", notice: "" });
    try {
      var res = await request(action, payload);
      if (!alive.current) return null;
      applyState(res, { busy: false, notice: okNote || "" });
      return res;
    } catch (e) {
      if (!alive.current) return null;
      patch({ busy: false, error: errText(e) });
      return null;
    }
  }

  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  function patchSetting(patchObj, okNote) {
    var s = live.current.settings || {};
    for (var k in patchObj) s[k] = patchObj[k];
    patch({ settings: s });
    send("saveSettings", { patch: patchObj }, okNote || "");
  }

  /* ---------- 数值输入：保留原始文本，保存时才夹紧 ---------- */

  function numVal(raw, fallback, lo, hi) {
    var s = String(raw == null ? "" : raw).trim();
    if (s === "") return fallback;
    var n = Math.floor(Number(s));
    if (!isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, n));
  }

  function numRawText(v, fallback) {
    if (v === undefined || v === null) return String(fallback);
    return String(v);
  }

  function numFieldText(key, actual) {
    var nums = live.current.nums || {};
    if (Object.prototype.hasOwnProperty.call(nums, key)) return nums[key];
    return String(actual);
  }

  function setNumField(key, v) {
    var nums = clone(live.current.nums || {});
    nums[key] = v;
    patch({ nums: nums });
  }

  /* ---------- UI 小件 ---------- */

  function compact(list) {
    var out = [];
    for (var i = 0; i < list.length; i++) if (list[i] !== null && list[i] !== undefined) out.push(list[i]);
    return out;
  }

  function card(children, variant) {
    var bg = colors.surfaceContainerLow;
    var bd = { color: colors.outlineVariant, width: 1 };
    if (variant === "form") { bg = colors.surfaceContainerHigh; bd = null; }
    if (variant === "plain") { bg = colors.surfaceContainer; bd = null; }
    var props = {
      fillMaxWidth: true,
      shape: { cornerRadius: 18 },
      elevation: 0,
      containerColor: bg
    };
    if (bd) props.border = bd;
    return UI.Card(props, UI.Column({ fillMaxWidth: true, modifier: M.padding(14), spacing: 10 }, compact(children)));
  }

  function note(text) {
    return UI.Text({ text: text, style: "bodySmall", color: colors.onSurfaceVariant });
  }

  function label(text) {
    return UI.Text({ text: text, style: "labelMedium", color: colors.onSurfaceVariant });
  }

  function divider() {
    return UI.Box({ modifier: M.fillMaxWidth().height(1).background(colors.outlineVariant, { cornerRadius: 1 }) });
  }

  function heading(icon, text) {
    return UI.Row({ fillMaxWidth: true, spacing: 8, verticalAlignment: "center" }, [
      UI.Icon({ name: icon, tint: colors.primary, size: 20 }),
      UI.Text({ text: text, style: "titleMedium", color: colors.primary })
    ]);
  }

  function button(text, onClick, enabled) {
    return UI.FilledTonalButton({ text: text, enabled: enabled !== false && !st.busy, onClick: onClick });
  }

  function textButton(text, onClick, enabled) {
    return UI.TextButton({ text: text, enabled: enabled !== false && !st.busy, onClick: onClick });
  }

  function field(key, value, onChange, lines, placeholder) {
    var props = {
      key: key,
      fillMaxWidth: true,
      value: value,
      onValueChange: onChange,
      placeholder: placeholder,
      style: { color: colors.onSurface, fontSize: 15 },
      decoration: {
        filled: true,
        fillColor: colors.surfaceContainerLow,
        cornerRadius: 12,
        borderColor: colors.outlineVariant,
        focusedBorderColor: colors.primary,
        contentPadding: { horizontal: 14, vertical: 13 },
        hintStyle: { color: colors.onSurfaceVariant, fontSize: 14 }
      }
    };
    if (lines === 1) props.singleLine = true;
    else { props.minLines = lines; props.maxLines = lines; }
    return UI.TextField(props);
  }

  function switchRow(labelText, desc, checked, onChange) {
    return UI.Row({ fillMaxWidth: true, spacing: 8, verticalAlignment: "center" }, [
      UI.Column({ weight: 1, spacing: 2 }, [
        UI.Text({ text: labelText, style: "titleSmall", color: colors.onSurface }),
        desc ? note(desc) : null
      ].filter(Boolean)),
      UI.Switch({ checked: !!checked, onCheckedChange: onChange })
    ]);
  }

  function chip(label, on, onClick) {
    return UI.FilterChip({
      selected: !!on,
      label: UI.Text({ text: label, fontSize: 13 }),
      onClick: onClick
    });
  }

  /* 圆角胶囊（预设用）：选中 = 浅主色 + 描边，未选 = 灰底 */
  function pill(text, on, onClick) {
    var mod = M.border(on ? 1 : 0.5, on ? colors.primary : colors.outlineVariant, { cornerRadius: 999 });
    return UI.Surface({
      shape: { cornerRadius: 999 },
      containerColor: on ? colors.primaryContainer : colors.surfaceContainerHigh,
      modifier: mod,
      onClick: onClick
    }, UI.Box({ modifier: M.padding(12, 5) }, UI.Text({
      text: text,
      style: "labelMedium",
      color: on ? colors.onPrimaryContainer : colors.onSurfaceVariant
    })));
  }

  /* 字段带小标题的输入框 */
  function labeled(text, node) {
    return UI.Column({ fillMaxWidth: true, spacing: 5 }, [label(text), node]);
  }

  /* ---------- 归属选择器：所有对话 / 当前对话 / 选别的对话 ---------- */

  function chatNameOf(id) {
    if (!id) return "";
    var list = live.current.chats || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].title || "";
    if (id === live.current.chatId) return live.current.chatTitle || "";
    return "";
  }

  function scopeLabel(scope) {
    if (scope === "global" || scope === "") return "所有对话";
    var t = chatNameOf(scope);
    return t || ("对话 " + String(scope).slice(0, 8));
  }

  function loadChats() {
    if (live.current.chatsLoaded) return;
    request("chats", {}).then(function (r) {
      if (!alive.current) return;
      if (r && r.ok) patch({ chats: r.chats || [], chatsLoaded: true });
    }).catch(function () {});
  }

  function scopePicker(scope, onPick) {
    var cur = live.current.chatId || "";
    var isGlobal = scope === "global" || scope === "";
    var isCur = !isGlobal && scope === cur;
    var isOther = !isGlobal && !isCur;

    var kids = [];
    kids.push(UI.FlowRow({ fillMaxWidth: true, spacing: 6, runSpacing: 6 }, [
      chip("当前对话", isCur, function () { onPick(cur || ""); }),
      chip("所有对话", isGlobal, function () { onPick("global"); }),
      chip(isOther ? scopeLabel(scope) : "指定对话", isOther, function () {
        loadChats();
        patch({ chatPickOpen: true, chatPickFor: "scope" });
      })
    ]));

    kids.push(note("生效范围：" + scopeLabel(scope)));
    return labeled("生效范围", UI.Column({ fillMaxWidth: true, spacing: 6 }, kids));
  }

  /* 选择对话弹窗：可滚动，最近的排最前 */
  function chatPickerDialog() {
    if (!st.chatPickOpen) return null;
    var list = live.current.chats || [];
    var cur = live.current.chatId || "";
    var rows = [];

    if (!live.current.chatsLoaded) {
      rows.push(UI.Box({ fillMaxWidth: true, padding: 16 }, note("正在读取对话列表…")));
    } else if (!list.length) {
      rows.push(UI.Box({ fillMaxWidth: true, padding: 16 }, note("读不到对话列表（可能没有权限）")));
    } else {
      for (var i = 0; i < list.length; i++) {
        (function (c) {
          var isCur = c.id === cur;
          var title = c.title || ("对话 " + String(c.id).slice(0, 8));
          var sub = (isCur ? "当前对话" : "") + (c.messageCount ? (isCur ? " · " : "") + c.messageCount + " 条" : "");
          rows.push(UI.Row({
            fillMaxWidth: true,
            spacing: 10,
            verticalAlignment: "center",
            padding: { horizontal: 14, vertical: 10 },
            onClick: function () { applyChatPick(c.id); }
          }, compact([
            UI.Icon({
              name: isCur ? "radio_button_checked" : "chat_bubble_outline",
              tint: isCur ? colors.primary : colors.onSurfaceVariant,
              size: 18
            }),
            UI.Column({ weight: 1, spacing: 1 }, compact([
              UI.Text({ text: title, style: "bodyMedium", color: isCur ? colors.primary : colors.onSurface, maxLines: 1, overflow: "ellipsis" }),
              sub ? note(sub) : null
            ]))
          ])));
        })(list[i]);
      }
    }

    return UI.Dialog({
      onDismissRequest: function () { patch({ chatPickOpen: false }); },
      properties: { dismissOnClickOutside: true, dismissOnBackPress: true, usePlatformDefaultWidth: false },
      containerColor: colors.surfaceContainerHigh,
      shape: { cornerRadius: 20 }
    }, UI.Column({ modifier: M.padding(6), spacing: 0 }, [
      UI.Row({ fillMaxWidth: true, spacing: 8, verticalAlignment: "center", padding: { horizontal: 12, vertical: 10 } }, [
        UI.Text({ text: "选择对话", style: "titleMedium", color: colors.onSurface, weight: 1 }),
        UI.IconButton({ name: "chatPickClose", icon: "close", onClick: function () { patch({ chatPickOpen: false }); }, shape: "circle" })
      ]),
      UI.ScrollArea({
        key: "chat_pick_scroll",
        modifier: M.fillMaxWidth().height(420),
        thumbVisibility: true,
        trackVisibility: true
      }, UI.Column({ fillMaxWidth: true, spacing: 0 }, rows))
    ]));
  }

  /* 选中某个对话 → 写回当前编辑中的 draft / addDraft */
  function applyChatPick(chatId) {
    patch({ chatPickOpen: false });
    if (live.current.editingId && live.current.draft) {
      patchDraft({ scope: chatId });
    } else if (live.current.addDraft) {
      patchAdd({ scope: chatId });
    }
  }

  /* ---------- 文案 ---------- */

  var KIND_LABEL = {
    solar: "每年公历", lunar: "每年农历", once: "只这一次", festival: "节日",
    daily: "每天", weekly: "每周", monthly: "每月", custom: "自定义", random: "随机"
  };
  var DOW_CN = ["", "一", "二", "三", "四", "五", "六", "日"];

  function kindLabel(k) { return KIND_LABEL[k] || k; }

  function isTimeKind(k) {
    return k === "daily" || k === "weekly" || k === "monthly" || k === "custom" || k === "random";
  }

  function dateLabel(kind) {
    if (kind === "solar") return "哪一天（公历）";
    if (kind === "lunar") return "哪一天（农历）";
    if (kind === "once") return "日期";
    if (kind === "festival") return "哪个节日";
    if (kind === "monthly") return "每月几号";
    if (kind === "custom") return "从哪天开始";
    return "日期";
  }

  function dateHint(kind) {
    if (kind === "solar") return "MM-DD，例如 06-15";
    if (kind === "lunar") return "M-D，例如 8-15";
    if (kind === "once") return "YYYY-MM-DD，例如 2027-01-15";
    if (kind === "festival") return "节日名，例如 圣诞节";
    if (kind === "weekly") return "星期几 1-7（1=周一，逗号分隔），例如 1,3,5";
    if (kind === "monthly") return "几号 1-31";
    if (kind === "custom") return "起始日 YYYY-MM-DD，例如 2027-01-01";
    return "每天，不用填日期";
  }

  function repeatLabel(ev) {
    var k = ev.kind;
    if (k === "daily") return "每天";
    if (k === "weekly") {
      var parts = String(ev.date || "").split(",");
      var out = [];
      for (var i = 0; i < parts.length; i++) {
        var n = +String(parts[i]).trim();
        if (n >= 1 && n <= 7) out.push("周" + DOW_CN[n]);
      }
      return "每周 " + out.join("、");
    }
    if (k === "monthly") return "每月 " + ev.date + " 号";
    if (k === "custom") return "每 " + (ev.every || 1) + " 天（自 " + ev.date + "）";
    if (k === "random") return "随机 · " + (ev.chance || 30) + "%";
    return kindLabel(k) + " " + ev.date;
  }

  function windowLabel(ev) {
    var win = ev && ev.window;
    if (!win || !win.from || !win.to) return "";
    return win.from + "-" + win.to;
  }

  /* ---------- 选中日期 ---------- */

  function cellOf(date) {
    var cells = live.current.cells || [];
    for (var i = 0; i < cells.length; i++) if (cells[i].date === date) return cells[i];
    return null;
  }

  function selectDate(date) {
    patch({ selDate: date, addOpen: false, addDraft: null, editingId: "", draft: null });
  }

  function goMonth(delta) {
    var y = live.current.year, m = live.current.month;
    if (!y || !m) return;
    m += delta;
    if (m < 1) { m = 12; y -= 1; }
    if (m > 12) { m = 1; y += 1; }
    patch({ year: y, month: m, cells: [], editingId: "", draft: null, addOpen: false, addDraft: null });
    void loadMonth(y, m);
  }

  /* ---------- 事件编辑 ---------- */

  function beginEdit(ev) {
    patch({
      editingId: ev.id,
      addOpen: false,
      addDraft: null,
      draft: {
        id: ev.id, title: ev.title, kind: ev.kind, date: ev.date || "",
        every: ev.every || 0,
        chance: ev.chance || 0,
        scope: ev.chatId || "",
        scopePick: false,
        scene_name: (ev.scene && ev.scene.name) || "",
        scene_desc: (ev.scene && ev.scene.desc) || "",
        from: (ev.window && ev.window.from) || "",
        to: (ev.window && ev.window.to) || "",
        reminder: ev.reminder || ""
      }
    });
  }

  function patchDraft(p) {
    var d = clone(live.current.draft || {});
    for (var k in p) d[k] = p[k];
    patch({ draft: d });
  }

  function saveDraft() {
    var d = live.current.draft;
    if (!d) return;
    var payload = {
      id: d.id, title: d.title, kind: d.kind, date: d.date,
      reminder: d.reminder
    };
    if (isTimeKind(d.kind)) {
      payload.window = { from: d.from || "", to: d.to || "" };
      if (d.kind === "custom") payload.every = numVal(d.every, 1, 1, 366);
      if (d.kind === "random") payload.chance = numVal(d.chance, 30, 1, 100);
    }
    payload.scene_name = d.scene_name || "";
    payload.scene_desc = d.scene_desc || "";
    payload.chat_id = d.scope === "global" ? "" : (d.scope || live.current.chatId || "");
    send("update_event", payload, "已保存").then(function (r) {
      if (!r) return;
      patch({ editingId: "", draft: null });
      void loadMonth(live.current.year, live.current.month);
    });
  }

  function beginAdd() {
    patch({
      addOpen: true,
      editingId: "",
      draft: null,
      addDraft: { title: "", kind: "once", date: live.current.selDate || "", every: 1, chance: 30, scene_name: "", scene_desc: "", from: "", to: "", reminder: "", scope: live.current.chatId || "", scopePick: false }
    });
  }

  function patchAdd(p) {
    var d = clone(live.current.addDraft || {});
    for (var k in p) d[k] = p[k];
    patch({ addDraft: d });
  }

  /* 按选中的日期把 date 预填成合适格式 */
  function presetDate(kind, selDate, cell) {
    if (kind === "once") return selDate;
    if (kind === "solar") return selDate.slice(5);
    if (kind === "lunar") {
      /* 由农历信息反推 M-D 太绕，交给用户填；先用提示 */
      return "";
    }
    if (kind === "weekly") {
      var p = selDate.split("-");
      var dow = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay();
      return String(dow === 0 ? 7 : dow);
    }
    if (kind === "monthly") return String(+selDate.slice(8, 10));
    if (kind === "custom") return selDate;
    if (kind === "daily") return "";
    if (kind === "festival") return "";
    return "";
  }

  function setKind(kind) {
    var d = live.current.addDraft || {};
    var cell = cellOf(live.current.selDate);
    patchAdd({ kind: kind, date: presetDate(kind, live.current.selDate, cell) });
  }

  function toggleDow(n) {
    var d = live.current.addDraft || {};
    var parts = String(d.date || "").split(",").filter(function (x) { return String(x).trim() !== ""; });
    var out = [];
    var found = false;
    for (var i = 0; i < parts.length; i++) {
      var v = String(parts[i]).trim();
      if (v === String(n)) { found = true; continue; }
      out.push(v);
    }
    if (!found) out.push(String(n));
    out.sort();
    patchAdd({ date: out.join(",") });
  }

  function submitAdd() {
    var d = live.current.addDraft;
    if (!d) return;
    var payload = {
      title: d.title, kind: d.kind, date: d.date,
      reminder: d.reminder, by: "user"
    };
    if (isTimeKind(d.kind)) {
      payload.window = { from: d.from || "", to: d.to || "" };
      if (d.kind === "custom") payload.every = numVal(d.every, 1, 1, 366);
      if (d.kind === "random") payload.chance = numVal(d.chance, 30, 1, 100);
    }
    payload.scene_name = d.scene_name || "";
    payload.scene_desc = d.scene_desc || "";
    payload.chat_id = d.scope === "global" ? "" : (d.scope || live.current.chatId || "");
    send("add_event", payload, "已添加").then(function (r) {
      if (!r) return;
      patch({ addOpen: false, addDraft: null });
      void loadMonth(live.current.year, live.current.month);
    });
  }

  function removeEvent(id) {
    send("remove_event", { id: id }, "已删除").then(function (r) {
      if (!r) return;
      patch({ editingId: "", draft: null });
      void loadMonth(live.current.year, live.current.month);
    });
  }

  /* ---------- 渲染 ---------- */

  var content = [];

  if (!st.loaded) {
    content.push(note(st.error ? ("加载失败：" + st.error) : "正在加载…"));
    if (st.error) content.push(button("重新加载", load));
    return UI.Box({ modifier: M.fillMaxSize().background(colors.surface) }, [
      UI.ScrollArea({ key: "wi_scroll", modifier: M.fillMaxSize(), thumbVisibility: true },
        UI.Box({ contentAlignment: "topCenter", modifier: M.fillMaxWidth().padding(16, 16, 16, 24) },
          UI.Column({ modifier: M.widthIn(0, 720).fillMaxWidth(), spacing: 16 }, content)))
    ]);
  }

  if (st.error) content.push(UI.Text({ text: st.error, style: "bodyMedium", color: colors.error }));
  if (st.notice) content.push(UI.Text({ text: st.notice, style: "bodySmall", color: colors.primary }));

  var settings = st.settings || {};
  var isOn = settings.masterEnabled !== false;

  /* ---------- 总开关（最上面，常驻） ---------- */

  content.push(card([
    UI.Row({ fillMaxWidth: true, spacing: 8, verticalAlignment: "center" }, [
      UI.Column({ weight: 1, spacing: 3 }, [
        UI.Text({ text: "世界信息", style: "titleMedium", color: colors.onSurface }),
        note(isOn ? "已开启 · 按天注入世界块" : "已关闭 · 不再注入世界块")
      ]),
      UI.Switch({ checked: isOn, onCheckedChange: function (v) {
        patchSetting({ masterEnabled: !!v }, v ? "已开启" : "已关闭");
      } })
    ])
  ], "plain"));

  /* ---------- 日历 ---------- */

  var calKids = [];

  calKids.push(UI.Row({ fillMaxWidth: true, spacing: 6, verticalAlignment: "center" }, [
    UI.Text({
      text: st.year + " 年 " + st.month + " 月",
      style: "titleMedium",
      color: colors.onSurface,
      weight: 1
    }),
    UI.IconButton({ name: "prev", icon: "chevron_left", onClick: function () { goMonth(-1); }, shape: "circle", variant: "tertiary" }),
    UI.IconButton({ name: "next", icon: "chevron_right", onClick: function () { goMonth(1); }, shape: "circle", variant: "tertiary" })
  ]));

  /* 星期行 */
  var wkRow = [];
  var WK = ["日", "一", "二", "三", "四", "五", "六"];
  for (var wi = 0; wi < 7; wi++) {
    wkRow.push(UI.Box({
      weight: 1,
      contentAlignment: "center"
    }, UI.Text({ text: WK[wi], style: "labelSmall", color: colors.onSurfaceVariant })));
  }
  calKids.push(UI.Row({ fillMaxWidth: true, spacing: 3, verticalAlignment: "center" }, wkRow));

  /* 6 行 × 7 列 */
  var cells = st.cells || [];
  if (!cells.length) {
    calKids.push(note("正在加载日历…"));
  } else {
    for (var row = 0; row < 6; row++) {
      var rowKids = [];
      for (var col = 0; col < 7; col++) {
        var c = cells[row * 7 + col];
        if (!c) {
          rowKids.push(UI.Box({ weight: 1, height: 46 }));
          continue;
        }
        var isToday = c.date === st.today;
        var isSel = c.date === st.selDate;
        var hasEv = c.events && c.events.length > 0;
        var sub = "";
        if (hasEv) sub = c.events[0].title;
        else if (c.term) sub = c.term;
        else sub = c.lunar || "";

        var dayColor = c.inMonth ? (isToday ? colors.onPrimary : colors.onSurface) : colors.outline;
        var subColor = hasEv ? colors.primary : (c.term ? colors.tertiary : colors.onSurfaceVariant);
        if (!c.inMonth) subColor = colors.outline;

        var cellBg = colors.surfaceContainerHigh;
        if (isToday) cellBg = colors.primary;
        else if (isSel) cellBg = colors.primaryContainer;
        else if (!c.inMonth) cellBg = colors.surface;

        var cellProps = {
          key: "cell_" + c.date,
          shape: { cornerRadius: 12 },
          containerColor: cellBg,
          onClick: (function (date) { return function () { selectDate(date); }; })(c.date)
        };
        var cellMod = M.height(48).fillMaxWidth();
        if (isSel && !isToday) cellMod = M.height(48).fillMaxWidth().border(1.5, colors.primary, { cornerRadius: 12 });
        cellProps.modifier = cellMod;

        rowKids.push(UI.Surface(cellProps, UI.Column({
          horizontalAlignment: "center",
          verticalArrangement: "center",
          spacing: 2,
          modifier: M.fillMaxSize()
        }, compact([
          UI.Text({ text: String(c.day), style: "labelLarge", color: dayColor }),
          sub ? UI.Text({
            text: sub,
            style: "labelSmall",
            fontSize: 9,
            color: subColor,
            maxLines: 1,
            overflow: "ellipsis"
          }) : null
        ]))));
      }
      calKids.push(UI.Row({ fillMaxWidth: true, spacing: 3, verticalAlignment: "center" }, rowKids));
    }
  }

  content.push(card(calKids));

  /* ---------- 选中日期的面板 ---------- */

  var sel = st.selDate || st.today || "";
  if (sel) {
    var cell = cellOf(sel);
    var selParts = sel.split("-");
    var selDate = new Date(Date.UTC(+selParts[0], +selParts[1] - 1, +selParts[2]));
    var WK_FULL = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
    var wdText = WK_FULL[selDate.getUTCDay()];

    var subParts = [];
    if (cell && cell.lunar) subParts.push("农历" + cell.lunar);
    if (cell && cell.term) subParts.push(cell.term);

    var sheetKids = [];
    sheetKids.push(UI.Row({ fillMaxWidth: true, spacing: 8, verticalAlignment: "center" }, [
      UI.Column({ weight: 1, spacing: 3 }, compact([
        UI.Text({
          text: (+selParts[1]) + " 月 " + (+selParts[2]) + " 日 · " + wdText,
          style: "titleMedium",
          color: colors.onSurface
        }),
        subParts.length ? note(subParts.join(" · ")) : null
      ])),
      UI.IconButton({ name: "goToday", icon: "today", onClick: function () { selectDate(st.today); }, shape: "circle", variant: "tertiary" })
    ]));

    var dayEvents = (cell && cell.events) || [];

    if (!dayEvents.length) {
      sheetKids.push(note("这天还没有安排。"));
    }

    for (var di = 0; di < dayEvents.length; di++) {
      (function (ev) {
        var editing = st.editingId === ev.id && st.draft;
        var d = st.draft || {};
        var lines = [];
        lines.push(UI.Row({ fillMaxWidth: true, spacing: 8, verticalAlignment: "center" }, [
          UI.Column({ weight: 1, spacing: 3 }, compact([
            UI.Text({ text: ev.title, style: "titleSmall", color: colors.onSurface }),
            note(repeatLabel(ev) + (windowLabel(ev) ? " · " + windowLabel(ev) : "") + (ev.chatId ? " · 只这个对话" : " · 所有对话")),
            ev.reminder ? note(ev.reminder) : null
          ])),
          UI.IconButton({ name: "evEdit_" + ev.id, icon: "edit", onClick: function () {
            if (editing) patch({ editingId: "", draft: null });
            else beginEdit(ev);
          }, shape: "circle" }),
          UI.IconButton({ name: "evDel_" + ev.id, icon: "delete", onClick: function () { removeEvent(ev.id); }, shape: "circle" })
        ]));

        if (editing) {
          lines.push(divider());
          lines.push(labeled("标题", field("wi_ev_title_" + ev.id, d.title || "", function (v) { patchDraft({ title: v }); }, 1, "标题")));
          if (!isTimeKind(d.kind)) {
            lines.push(labeled(repeatLabel({ kind: d.kind, date: d.date || "", every: d.every, chance: d.chance }), field("wi_ev_date_" + ev.id, d.date || "", function (v) { patchDraft({ date: v }); }, 1, dateHint(d.kind))));
          }
          if (isTimeKind(d.kind)) {
            lines.push(UI.Row({ fillMaxWidth: true, spacing: 8, verticalAlignment: "bottom" }, [
              UI.Box({ weight: 1 }, labeled("从", field("wi_ev_from_" + ev.id, d.from || "", function (v) { patchDraft({ from: v }); }, 1, "06:00"))),
              UI.Box({ weight: 1 }, labeled("到", field("wi_ev_to_" + ev.id, d.to || "", function (v) { patchDraft({ to: v }); }, 1, "09:00")))
            ]));
            lines.push(note("留空 = 全天；可以跨午夜，比如 22:00 到 02:00。"));
            if (d.kind === "custom") {
              lines.push(labeled("每几天", field("wi_ev_every_" + ev.id, String(d.every), function (v) {
                patchDraft({ every: v });
              }, 1, "每几天")));
            }
            if (d.kind === "random") {
              lines.push(labeled("今天触发概率", field("wi_ev_chance_" + ev.id, String(d.chance), function (v) {
                patchDraft({ chance: v });
              }, 1, "1-100")));
            }
          }
          lines.push(labeled("切到场景（可选）", UI.Column({ fillMaxWidth: true, spacing: 6 }, [
            field("wi_ev_scene_name_" + ev.id, d.scene_name || "", function (v) { patchDraft({ scene_name: v }); }, 1, "那天自动切到，例如 海边"),
            field("wi_ev_scene_desc_" + ev.id, d.scene_desc || "", function (v) { patchDraft({ scene_desc: v }); }, 1, "场景描述（可空）")
          ])));
          lines.push(scopePicker(d.scope, function (v) { patchDraft({ scope: v }); }));
          lines.push(labeled("提醒什么", field("wi_ev_rm_" + ev.id, d.reminder || "", function (v) { patchDraft({ reminder: v }); }, 3, "当天原样进世界块")));
          lines.push(UI.Row({ fillMaxWidth: true, spacing: 8, horizontalArrangement: "end", verticalAlignment: "center" }, [
            textButton("取消", function () { patch({ editingId: "", draft: null }); }),
            button("保存", saveDraft)
          ]));
        }

        sheetKids.push(card(lines, editing ? "form" : "plain"));
      })(dayEvents[di]);
    }

    sheetKids.push(textButton("＋ 给这天加一条", beginAdd));

    /* 添加表单 */
    if (st.addOpen && st.addDraft) {
      var a = st.addDraft;
      var formKids = [];
      formKids.push(UI.Text({ text: "加到 " + (+selParts[1]) + " 月 " + (+selParts[2]) + " 日", style: "titleSmall", color: colors.primary }));
      formKids.push(labeled("什么日子", field("wi_add_title", a.title || "", function (v) { patchAdd({ title: v }); }, 1, "例如 我的生日")));

      formKids.push(labeled("多久一次", UI.FlowRow({ fillMaxWidth: true, spacing: 6, runSpacing: 6 }, (function () {
        var kinds = ["once", "solar", "lunar", "festival", "daily", "weekly", "monthly", "custom", "random"];
        var kindChips = [];
        for (var ki = 0; ki < kinds.length; ki++) {
          (function (kk) {
            kindChips.push(chip(kindLabel(kk), a.kind === kk, function () { setKind(kk); }));
          })(kinds[ki]);
        }
        return kindChips;
      })())));

      if (a.kind !== "daily" && a.kind !== "random") {
        if (a.kind === "weekly") {
          formKids.push(labeled("哪几天", UI.FlowRow({ fillMaxWidth: true, spacing: 6, runSpacing: 6 }, (function () {
            var dowChips = [];
            var chosen = String(a.date || "").split(",");
            for (var dn = 1; dn <= 7; dn++) {
              (function (n) {
                var on = false;
                for (var x = 0; x < chosen.length; x++) if (String(chosen[x]).trim() === String(n)) on = true;
                dowChips.push(chip("周" + DOW_CN[n], on, function () { toggleDow(n); }));
              })(dn);
            }
            return dowChips;
          })())));
        } else {
          formKids.push(labeled(dateLabel(a.kind), field("wi_add_date", a.date || "", function (v) { patchAdd({ date: v }); }, 1, dateHint(a.kind))));
        }
      }

      if (a.kind === "custom") {
        formKids.push(labeled("每几天", field("wi_add_every", String(a.every), function (v) {
          patchAdd({ every: v });
        }, 1, "例如 3")));
      }

      if (a.kind === "random") {
        formKids.push(labeled("今天触发概率", field("wi_add_chance", String(a.chance), function (v) {
          patchAdd({ chance: v });
        }, 1, "1-100，例如 30")));
        formKids.push(note("每天按这个概率抽签，同一天结果固定，不会一会儿生效一会儿不生效。"));
      }

      if (isTimeKind(a.kind)) {
        formKids.push(UI.Row({ fillMaxWidth: true, spacing: 8, verticalAlignment: "bottom" }, [
          UI.Box({ weight: 1 }, labeled("从", field("wi_add_from", a.from || "", function (v) { patchAdd({ from: v }); }, 1, "06:00"))),
          UI.Box({ weight: 1 }, labeled("到", field("wi_add_to", a.to || "", function (v) { patchAdd({ to: v }); }, 1, "09:00")))
        ]));
        formKids.push(note("留空 = 全天；可以跨午夜，比如 22:00 到 02:00。"));
      }

      formKids.push(labeled("切到场景（可选）", UI.Column({ fillMaxWidth: true, spacing: 6 }, [
        field("wi_add_scene_name", a.scene_name || "", function (v) { patchAdd({ scene_name: v }); }, 1, "那天自动切到，例如 海边"),
        field("wi_add_scene_desc", a.scene_desc || "", function (v) { patchAdd({ scene_desc: v }); }, 1, "场景描述（可空）")
      ])));
      formKids.push(note("填了就会在那天把场景自动换成这个，不用手动改。留空则不动场景。"));

      formKids.push(scopePicker(a.scope, function (v) { patchAdd({ scope: v }); }));
      formKids.push(note("默认只对当前对话生效；要所有对话都有就选「所有对话」。"));

      formKids.push(labeled("提醒什么", field("wi_add_rm", a.reminder || "", function (v) { patchAdd({ reminder: v }); }, 3, "当天原样进世界块")));
      formKids.push(UI.Row({ fillMaxWidth: true, spacing: 8, horizontalArrangement: "end", verticalAlignment: "center" }, [
        textButton("取消", function () { patch({ addOpen: false, addDraft: null }); }),
        button("加进这天", submitAdd)
      ]));

      sheetKids.push(card(formKids, "form"));
    }

    content.push(card(sheetKids));
  }

  /* ---------- 设置（直接展开，不再折叠） ---------- */

  {
    content.push(card([
      heading("public", "当前世界块"),
      UI.Text({ text: st.preview || "（空）", style: "bodyMedium", color: colors.onSurface }),
      note("真正发给 AI 的样子 · 今天 " + (st.today || "-") + (st.chatTitle ? " · " + st.chatTitle : (st.chatId ? " · 对话 " + st.chatId.slice(0, 8) : ""))),
      button("刷新", function () { void load(); })
    ]));

    content.push(card([
      UI.Row({ fillMaxWidth: true, spacing: 6, verticalAlignment: "center" }, [
        UI.Icon({ name: "place", tint: colors.primary, size: 20 }),
        UI.Text({ text: "场景", style: "titleMedium", color: colors.primary, weight: 1 }),
        UI.IconButton({ name: "editScene", icon: st.sceneEdit ? "expand_less" : "add", onClick: function () { patch({ sceneEdit: !live.current.sceneEdit }); }, shape: "circle" })
      ]),
      st.scene
        ? UI.Text({ text: st.scene.name + (st.scene.desc ? " · " + st.scene.desc : ""), style: "bodyMedium", color: colors.onSurface })
        : note("还没设场景"),

      /* 预设：点一下就用 */
      (st.scenePresets && st.scenePresets.length)
        ? UI.FlowRow({ fillMaxWidth: true, spacing: 6, runSpacing: 6 }, (function () {
            var out = [];
            for (var spi = 0; spi < st.scenePresets.length; spi++) {
              (function (pr) {
                var cur = st.scene && st.scene.name === pr.name;
                out.push(pill(pr.name, cur, function () {
                  if (cur) return;
                  send("use_scene_preset", { name: pr.name }, "已切到 " + pr.name).then(function (r) { if (r) void load(); });
                }));
              })(st.scenePresets[spi]);
            }
            return out;
          })())
        : note("还没有预设。点右上 + 号，填好场景后点「存为预设」，以后一键切换。"),

      /* 编辑区 */
      st.sceneEdit ? UI.Column({ fillMaxWidth: true, spacing: 8 }, compact([
        divider(),
        field("wi_scene_name", (st.scene && st.scene.name) || "", function (v) {
          var sc = live.current.scene ? clone(live.current.scene) : { name: "", desc: "" };
          sc.name = v;
          patch({ scene: sc });
        }, 1, "场景名（地点），例如 海边"),
        field("wi_scene_desc", (st.scene && st.scene.desc) || "", function (v) {
          var sc = live.current.scene ? clone(live.current.scene) : { name: "", desc: "" };
          sc.desc = v;
          patch({ scene: sc });
        }, 1, "场景描述，例如 傍晚，退潮"),
        UI.FlowRow({ fillMaxWidth: true, spacing: 8, runSpacing: 4 }, [
          button("保存场景", function () {
            var sc = live.current.scene || {};
            if (!String(sc.name || "").trim()) { patch({ error: "场景名不能为空" }); return; }
            send("set_scene", { name: sc.name, desc: sc.desc || "" }, "已保存场景").then(function (r) { if (r) patch({ sceneEdit: false }); });
          }),
          textButton("存为预设", function () {
            var sc = live.current.scene || {};
            if (!String(sc.name || "").trim()) { patch({ error: "场景名不能为空" }); return; }
            send("save_scene_preset", { name: sc.name, desc: sc.desc || "" }, "已存为预设").then(function (r) { if (r) void load(); });
          }),
          textButton("清除场景", function () { send("clear_scene", {}, "已清除场景"); })
        ]),
        (st.scenePresets && st.scenePresets.length) ? UI.Column({ fillMaxWidth: true, spacing: 4 }, compact([
          divider(),
          label("管理预设"),
          (function () {
            var rows = [];
            for (var pj = 0; pj < st.scenePresets.length; pj++) {
              (function (pr) {
                rows.push(UI.Row({ fillMaxWidth: true, spacing: 8, verticalAlignment: "center" }, [
                  UI.Column({ weight: 1, spacing: 2 }, compact([
                    UI.Text({ text: pr.name, style: "titleSmall", color: colors.onSurface }),
                    pr.desc ? note(pr.desc) : null
                  ])),
                  UI.IconButton({ name: "prDel_" + pj, icon: "delete", onClick: function () {
                    send("remove_scene_preset", { name: pr.name }, "已删除预设").then(function (r) { if (r) void load(); });
                  }, shape: "circle" })
                ]));
              })(st.scenePresets[pj]);
            }
            return UI.Column({ fillMaxWidth: true, spacing: 4 }, rows);
          })()
        ])) : null
      ])) : null
    ]));

    content.push(card([
      heading("tune", "注入内容"),
      switchRow("日期与星期", "首行的 YYYY-MM-DD 与星期", settings.injectDate !== false, function (v) { patchSetting({ injectDate: !!v }); }),
      switchRow("农历", "如 农历冬月廿三", settings.injectLunar !== false, function (v) { patchSetting({ injectLunar: !!v }); }),
      switchRow("场景", "场景：海边 · …", settings.injectScene !== false, function (v) { patchSetting({ injectScene: !!v }); }),
      switchRow("此刻（时段事件）", "此刻：清晨散步（06:00-09:00）", settings.injectActive !== false, function (v) { patchSetting({ injectActive: !!v }); }),
      switchRow("倒计时", "倒计时：元旦 1 天 · …", settings.injectCountdown !== false, function (v) { patchSetting({ injectCountdown: !!v }); }),
      switchRow("约定（一次性事件）", "约定：去海边 2027-01-15（还有 15 天）", settings.injectEvents !== false, function (v) { patchSetting({ injectEvents: !!v }); }),
      switchRow("当天提醒", "提醒：…（reminder 原样输出）", settings.injectReminders !== false, function (v) { patchSetting({ injectReminders: !!v }); }),
      switchRow("节气", "24 节气也进今日 / 倒计时", settings.solarTerms === true, function (v) { patchSetting({ solarTerms: !!v }); })
    ]));

    content.push(card([
      heading("numbers", "数量"),
      labeled("倒计时最多显示几条", field("wi_maxcd", numFieldText("maxcd", settings.maxCountdown || 3), function (v) {
        setNumField("maxcd", v);
      }, 1, "1-5，例如 3")),
      labeled("只看多少天以内的倒计时", field("wi_horizon", numFieldText("horizon", settings.countdownHorizonDays || 60), function (v) {
        setNumField("horizon", v);
      }, 1, "1-365，例如 60 天")),
      note("超过这个天数的事件不进「倒计时」行。比如设 60，60 天以外的生日不会出现在倒计时里。"),
      button("保存数量", function () {
        var nums = live.current.nums || {};
        var s = live.current.settings || {};
        send("saveSettings", {
          patch: {
            maxCountdown: numVal(nums.maxcd, s.maxCountdown || 3, 1, 5),
            countdownHorizonDays: numVal(nums.horizon, s.countdownHorizonDays || 60, 1, 365)
          }
        }, "已保存");
        var n2 = clone(live.current.nums || {});
        delete n2.maxcd; delete n2.horizon;
        patch({ nums: n2 });
      })
    ]));

    content.push(card([
      heading("article", "模板"),
      note("占位符：{date} {weekday} {lunar} {scene} {today} {active} {countdown} {events} {reminders}。渲染后为空的行自动删除。"),
      note("事件的今日文案 / 提醒语里还能用：{title} {date} {md} {days} {weekday} {lunar}。"),
      field("wi_template", st.templateDraft || "", function (v) { patch({ templateDraft: v }); }, 7, "【世界】{date} {weekday}{lunar}…"),
      UI.FlowRow({ fillMaxWidth: true, spacing: 8, runSpacing: 4 }, [
        button("保存模板", function () { send("saveSettings", { patch: { template: live.current.templateDraft || "" } }, "已保存模板"); }),
        textButton("恢复默认", function () {
          patch({ templateDraft: "" });
          send("saveSettings", { patch: { template: "" } }, "已恢复默认模板").then(function (r) {
            if (r && r.world && r.world.settings) patch({ templateDraft: r.world.settings.template });
          });
        })
      ]),
      UI.FlowRow({ fillMaxWidth: true, spacing: 8, runSpacing: 4 }, [
        button("用草稿预览", function () {
          request("preview", { template: live.current.templateDraft || "" }).then(function (r) {
            if (!alive.current) return;
            if (r && r.preview !== undefined) patch({ draftPreview: r.preview || "（空）" });
          }).catch(function (e) { patch({ error: errText(e) }); });
        }),
        textButton("收起预览", function () { patch({ draftPreview: "" }); })
      ]),
      st.draftPreview ? UI.Card({
        fillMaxWidth: true,
        shape: { cornerRadius: 12 },
        elevation: 0,
        containerColor: colors.surfaceContainerHigh
      }, UI.Column({ fillMaxWidth: true, modifier: M.padding(12), spacing: 6 }, [
        UI.Text({ text: "草稿预览（还没保存）", style: "labelMedium", color: colors.onSurfaceVariant }),
        UI.Text({ text: st.draftPreview, style: "bodyMedium", color: colors.onSurface })
      ])) : null
    ]));

    /* 导出 / 导入 */
    content.push(card([
      heading("swap_horiz", "备份与迁移"),
      note("导出把 world.json 存成文件；导入会用文件覆盖事件、场景预设和设置（场景不动）。"),
      UI.FlowRow({ fillMaxWidth: true, spacing: 8, runSpacing: 4 }, [
        button("导出配置", function () { void exportConfig(); }),
        textButton("导入配置", function () { void importConfig(); })
      ])
    ], "plain"));

    /* 过期的一次性事件 */
    if (st.expired && st.expired.length) {
      var expKids = [
        UI.Row({ fillMaxWidth: true, spacing: 8, verticalAlignment: "center" }, [
          UI.Column({ weight: 1, spacing: 2 }, [
            UI.Text({ text: "已过期", style: "titleSmall", color: colors.onSurfaceVariant }),
            note(st.expired.length + " 条一次性事件已经过日期了")
          ]),
          textButton("清掉", function () { send("prune_expired", {}, "已清掉过期事件").then(function (r) { if (r) void load(); }); })
        ])
      ];
      for (var xi = 0; xi < Math.min(st.expired.length, 6); xi++) {
        var xe = st.expired[xi];
        expKids.push(note(xe.title + " · " + (xe.date || "")));
      }
      if (st.expired.length > 6) expKids.push(note("… 还有 " + (st.expired.length - 6) + " 条"));
      content.push(card(expKids, "plain"));
    }

    var logList = (st.log || []).slice(-10).reverse();
    var logKids = [heading("history", "最近改动"), note("共 " + (st.log || []).length + " 条，最多保留 200 条。")];
    for (var li = 0; li < logList.length; li++) {
      var lg = logList[li];
      logKids.push(note((new Date(lg.ts).toLocaleString()) + " · " + (lg.action || "")));
    }
    logKids.push(UI.FlowRow({ fillMaxWidth: true, spacing: 8, runSpacing: 4 }, [
      textButton("撤销最近 1 次", function () { send("undo", { steps: 1 }, "已撤销 1 次"); }),
      textButton("撤销 3 次", function () { send("undo", { steps: 3 }, "已撤销 3 次"); })
    ]));
    content.push(card(logKids));
  }

  var dlg = chatPickerDialog();

  return UI.Box({ modifier: M.fillMaxSize().background(colors.surface) }, compact([
    UI.ScrollArea({ key: "wi_scroll", modifier: M.fillMaxSize(), thumbVisibility: true },
      UI.Box({ contentAlignment: "topCenter", modifier: M.fillMaxWidth().padding(16, 16, 16, 24) },
        UI.Column({ modifier: M.widthIn(0, 720).fillMaxWidth(), spacing: 16 }, compact(content)))),
    dlg
  ]));
}

exports.default = Screen;
