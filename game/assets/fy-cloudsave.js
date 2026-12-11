/* fy-cloudsave.js — 云存档（全屏 · 原版 UI · 账号级跨设备）
 * ---------------------------------------------------------------
 * 数据落在权威机 /api/cloud-save/*（见 runtime/cloudsave.js），
 * 同一个账号在任何设备登录都能看到自己的云端存档。
 *
 * 槽位随账号等级解锁：Lv1=4 / Lv3=5 / Lv5=7 / Lv8=8 / Lv10=10。
 * 入口：
 *   1. 标题屏「更多选项…」→「云存档」
 *   2. 单人游戏 → 选择世界 → 底部「上传到云存档」
 * 依赖 entry-v2.js 暴露的 window.__fyWorldIO（导出 / 导入 / 世界列表）。
 */
(function () {
  "use strict";
  var W = window, D = document;
  var $ = function (s, r) { return (r || D).querySelector(s); };
  function el(tag, cls, html) {
    var e = D.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function pad(n) { return n < 10 ? "0" + n : "" + n; }
  function timeText(ts) {
    if (!ts) return "—";
    var d = new Date(Number(ts));
    if (isNaN(d.getTime())) return "—";
    var now = new Date();
    var sameYear = d.getFullYear() === now.getFullYear();
    return (sameYear ? "" : d.getFullYear() + "-") + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) +
      " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }
  function sizeText(n) {
    n = Number(n) || 0;
    if (n >= 1073741824) return (n / 1073741824).toFixed(2) + " GB";
    if (n >= 1048576) return (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + " MB";
    if (n >= 1024) return Math.round(n / 1024) + " KB";
    return n + " B";
  }
  function hoursText(sec) {
    var h = (Number(sec) || 0) / 3600;
    if (h < 1) return Math.round(h * 60) + " 分钟";
    return (h >= 10 ? Math.round(h) : h.toFixed(1)) + " 小时";
  }

  /* ---------------- 状态 ---------------- */
  var panel = null, gridEl = null, statEl = null, footEl = null, toastEl = null, layerEl = null;
  var st = {
    built: false, loading: false, loaded: false, data: null, error: "",
    busy: false, editingSlot: 0, pickerOpen: false
  };

  /* ---------------- 样式 ---------------- */
  var CSS = [
    "#fyc-panel{position:fixed;inset:0;z-index:205;display:none;flex-direction:column;background:#1b1b1b;",
    "font-family:'Game CJK',ui-monospace,monospace;color:#e8e8e8;font-size:12px;-webkit-tap-highlight-color:transparent}",
    "#fyc-panel.open{display:flex}",
    ".fyc-win{flex:1;min-height:0;display:flex;flex-direction:column;position:relative}",
    ".fyc-head{display:flex;align-items:center;gap:8px;padding:7px max(14px,calc((100% - 1040px)/2));",
    "background:#232323;border-bottom:2px solid #0e0e0e;box-shadow:inset 0 -2px 0 #333;flex:0 0 auto}",
    ".fyc-head h3{margin:0;font-size:15px;font-weight:400;letter-spacing:2px}",
    ".fyc-head .fyc-sub{color:#8f8f8f;font-size:11px;letter-spacing:.5px}",
    ".fyc-head .spacer{flex:1}",
    ".fyc-badge{display:inline-flex;align-items:center;gap:5px;border:2px solid #0d0d0d;background:#2e2e2e;",
    "box-shadow:inset 2px 2px 0 #3c3c3c,inset -2px -2px 0 #1a1a1a;padding:2px 8px;font-size:11px;color:#dcdcdc}",
    ".fyc-badge b{color:#ffd75e;font-weight:400}",
    ".fyc-badge.green{color:#9fe08f}",
    ".fyc-btn{font-family:inherit;font-size:12px;color:#fff;background:#6f6e6f;border:2px solid #101010;",
    "box-shadow:inset 2px 2px 0 #8b8b8b,inset -2px -2px 0 #3c3c3c;padding:3px 10px;cursor:pointer;outline:none;",
    "white-space:nowrap;text-shadow:1px 1px 0 #1a1a1a;line-height:16px}",
    ".fyc-btn:hover{background:#8b8b8b}",
    ".fyc-btn:active{box-shadow:inset -2px -2px 0 #8b8b8b,inset 2px 2px 0 #3c3c3c}",
    ".fyc-btn:disabled{background:#2c2c2c;color:#a0a0a0;cursor:not-allowed;box-shadow:inset 2px 2px 0 #353535,inset -2px -2px 0 #232323}",
    ".fyc-btn.primary{background:#63795a}.fyc-btn.primary:hover{background:#74896a}",
    ".fyc-btn.danger{background:#7a5454}.fyc-btn.danger:hover{background:#8a6262}",
    ".fyc-btn.blue{background:#4f6285}.fyc-btn.blue:hover{background:#5d7196}",
    ".fyc-btn.mini{padding:1px 7px;font-size:11px;line-height:15px}",
    ".fyc-body{flex:1;min-height:0;overflow-y:auto;",
    "background:linear-gradient(rgba(0,0,0,.10),rgba(0,0,0,.10)),repeating-linear-gradient(0deg,#222 0 2px,#202020 2px 4px);",
    "padding:12px max(12px,calc((100% - 1040px)/2)) 16px}",
    ".fyc-stat{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#262626;border:2px solid #0e0e0e;",
    "box-shadow:inset 0 2px 0 #333;padding:7px 10px;margin-bottom:10px}",
    ".fyc-stat .k{color:#9a9a9a}.fyc-stat .v{color:#e8e8e8}",
    ".fyc-meter{flex:1;min-width:90px;height:8px;background:#141414;border:1px solid #0a0a0a;box-shadow:inset 1px 1px 0 #000;position:relative}",
    ".fyc-meter i{display:block;height:100%;background:linear-gradient(90deg,#5f8a4f,#8fbf6a);width:0}",
    ".fyc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(248px,1fr));gap:9px}",
    ".fyc-card{border:2px solid #0f0f0f;background:#262626;box-shadow:inset 2px 2px 0 #333,inset -2px -2px 0 #1c1c1c;",
    "padding:8px 9px 9px;display:flex;flex-direction:column;gap:5px;min-height:132px;position:relative}",
    ".fyc-card.empty{background:#212121;border:2px dashed #3c3c3c;box-shadow:none}",
    ".fyc-card.locked{background:#1e1e1e;border:2px solid #191919;box-shadow:none;opacity:.72;justify-content:center;gap:6px}",
    ".fyc-card .top{display:flex;align-items:center;gap:6px}",
    ".fyc-card .slot{font-size:10px;color:#8a8a8a;letter-spacing:1px}",
    ".fyc-card .tag{margin-left:auto;font-size:10px;color:#9fe08f;border:1px solid #2f4a2a;background:#1d2a1a;padding:0 5px;line-height:15px}",
    ".fyc-card .tag.gray{color:#8c8c8c;border-color:#3a3a3a;background:#232323}",
    ".fyc-card .name{color:#fff;font-size:13px;line-height:1.3;word-break:break-all;min-height:17px}",
    ".fyc-card .meta{color:#9a9a9a;font-size:11px;line-height:1.5}",
    ".fyc-card .meta b{color:#c9c9c9;font-weight:400}",
    ".fyc-card .ops{display:flex;gap:5px;flex-wrap:wrap;margin-top:auto;padding-top:4px}",
    ".fyc-card .hint{color:#7c7c7c;font-size:10.5px;line-height:1.5}",
    ".fyc-empty-center{flex:1;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:6px;color:#8a8a8a;min-height:110px}",
    ".fyc-empty-center .big{font-size:13px;color:#c9c9c9}",
    ".fyc-lock{color:#8a8a8a;font-size:11px}",
    ".fyc-lock b{color:#ffd75e;font-weight:400}",
    ".fyc-name-edit{display:flex;gap:4px;align-items:center}",
    ".fyc-name-edit input{flex:1;min-width:0;font-family:inherit;font-size:12px;color:#e8e8e8;background:#1b1b1b;",
    "border:2px solid #0d0d0d;box-shadow:inset 2px 2px 0 #111;padding:2px 5px;outline:none}",
    ".fyc-name-edit input:focus{border-color:#4a6a4a}",
    ".fyc-foot{flex:0 0 auto;border-top:2px solid #0e0e0e;box-shadow:inset 0 2px 0 #333;background:#262626;",
    "padding:7px max(12px,calc((100% - 1040px)/2));display:flex;align-items:center;gap:8px;flex-wrap:wrap;color:#9a9a9a;font-size:11px}",
    ".fyc-foot .spacer{flex:1}",
    ".fyc-foot .lv-next{color:#ffd75e}",
    /* 登录引导 */
    ".fyc-login{grid-column:1/-1;width:min(560px,100%);margin:34px auto;border:2px solid #0e0e0e;background:#232323;",
    "box-shadow:inset 2px 2px 0 #333;padding:18px 20px;display:flex;flex-direction:column;gap:9px;align-items:flex-start}",
    ".fyc-login h4{margin:0;font-size:15px;font-weight:400;letter-spacing:1px}",
    ".fyc-login p{margin:0;color:#9a9a9a;line-height:1.6}",
    ".fyc-login .btnrow{display:flex;gap:7px;margin-top:3px}",
    /* 遮罩层（进度 / 选择世界 / 确认） */
    ".fyc-layer{position:absolute;inset:0;background:rgba(0,0,0,.62);display:none;align-items:center;justify-content:center;padding:16px;z-index:5}",
    ".fyc-layer.open{display:flex}",
    ".fyc-box{width:min(460px,100%);background:#262626;border:2px solid #0b0b0b;box-shadow:inset 2px 2px 0 #3a3a3a,0 10px 30px rgba(0,0,0,.5);padding:13px 14px}",
    ".fyc-box h4{margin:0 0 8px;font-size:14px;font-weight:400;letter-spacing:1px}",
    ".fyc-box .txt{color:#b9b9b9;line-height:1.55;margin-bottom:10px;word-break:break-word}",
    ".fyc-box .ops{display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap}",
    ".fyc-bar{height:12px;background:#141414;border:2px solid #0b0b0b;box-shadow:inset 1px 1px 0 #000;margin:8px 0 5px;overflow:hidden}",
    ".fyc-bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#5f8a4f,#9fce7a);transition:width .18s linear}",
    ".fyc-prog-sub{color:#9a9a9a;font-size:11px;min-height:15px}",
    ".fyc-wlist{max-height:min(46vh,320px);overflow-y:auto;border:2px solid #0d0d0d;background:#1e1e1e;margin-bottom:9px}",
    ".fyc-wrow{display:flex;align-items:center;gap:8px;padding:6px 8px;border-bottom:1px solid #2b2b2b;cursor:pointer}",
    ".fyc-wrow:last-child{border-bottom:0}",
    ".fyc-wrow:hover{background:#2b2b2b}",
    ".fyc-wrow .wn{color:#e8e8e8}",
    ".fyc-wrow .wm{color:#8a8a8a;font-size:10.5px;margin-left:auto;white-space:nowrap}",
    ".fyc-wrow.sel{background:#2f3f2a;outline:1px solid #5f8a4f;outline-offset:-1px}",
    /* 提示条 */
    "#fyc-toast{position:fixed;left:50%;bottom:56px;transform:translateX(-50%) translateY(8px);z-index:95;",
    "background:#2d2d2d;border:2px solid #0c0c0c;box-shadow:inset 2px 2px 0 #3d3d3d,0 6px 18px rgba(0,0,0,.45);",
    "color:#e8e8e8;padding:7px 13px;font-size:12px;opacity:0;pointer-events:none;transition:opacity .16s,transform .16s;max-width:min(560px,86vw)}",
    "#fyc-toast.show{opacity:1;transform:translateX(-50%) translateY(0)}",
    "#fyc-toast.err{color:#ff9b9b}",
    "@media (max-width:560px){.fyc-head h3{font-size:13px}.fyc-head .fyc-sub{display:none}.fyc-grid{grid-template-columns:1fr}}"
  ].join("\n");

  function ensureStyle() {
    if (D.getElementById("fyc-style")) return;
    var s = el("style");
    s.id = "fyc-style";
    s.textContent = CSS;
    D.head.appendChild(s);
  }

  /* ---------------- 会话 ---------------- */
  function token() {
    try { return localStorage.getItem("mpx-token") || ""; } catch (e) { return ""; }
  }
  function account() {
    try { return JSON.parse(localStorage.getItem("mpx-account") || "null"); } catch (e) { return null; }
  }
  function api(path, opts) {
    opts = opts || {};
    opts.headers = opts.headers || {};
    var t = token();
    if (t) opts.headers["x-token"] = t;
    return fetch(path, opts).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: "服务端响应异常" }; });
    }).catch(function () {
      return { ok: false, error: "无法连接服务器" };
    });
  }

  /* ---------------- 提示 ---------------- */
  var toastTimer = 0;
  function toast(msg, isErr) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.className = "show" + (isErr ? " err" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.className = ""; }, 3200);
  }

  /* ---------------- 构建 ---------------- */
  function build() {
    if (st.built) return;
    st.built = true;
    ensureStyle();

    panel = el("div");
    panel.id = "fyc-panel";
    panel.innerHTML =
      '<div class="fyc-win">' +
      '  <div class="fyc-head">' +
      '    <button class="fyc-btn" id="fyc-close">← 返回主界面</button>' +
      '    <h3>云存档</h3>' +
      '    <span class="fyc-sub">账号云端备份 · 换设备登录即可取回</span>' +
      '    <span class="spacer"></span>' +
      '    <span class="fyc-badge" id="fyc-lv">Lv.<b>1</b></span>' +
      '    <span class="fyc-badge green" id="fyc-slots">槽位 0/0</span>' +
      '  </div>' +
      '  <div class="fyc-body">' +
      '    <div class="fyc-stat" id="fyc-stat" style="display:none">' +
      '      <span class="k">已用空间</span><span class="v" id="fyc-used">0 B</span>' +
      '      <div class="fyc-meter"><i id="fyc-meter"></i></div>' +
      '      <span class="v" id="fyc-pct" style="color:#9fe08f;min-width:34px;text-align:right">0%</span>' +
      '      <span class="k" id="fyc-quota">上限 512 MB</span>' +
      '    </div>' +
      '    <div class="fyc-grid" id="fyc-grid"></div>' +
      '  </div>' +
      '  <div class="fyc-foot">' +
      '    <span>云存档保存在本站服务器，只属于你的账号；同一账号在任何设备登录都能看到。</span>' +
      '    <span class="spacer"></span>' +
      '    <span class="lv-next" id="fyc-next"></span>' +
      '  </div>' +
      '  <div class="fyc-layer" id="fyc-layer"><div id="fyc-layer-box"></div></div>' +
      '</div>';
    D.body.appendChild(panel);

    gridEl = $("#fyc-grid", panel);
    statEl = $("#fyc-stat", panel);
    footEl = $("#fyc-next", panel);

    toastEl = el("div");
    toastEl.id = "fyc-toast";
    D.body.appendChild(toastEl);

    $("#fyc-close", panel).addEventListener("click", close);
    $("#fyc-layer", panel).addEventListener("click", function (e) {
      if (!st.busy && e.target === this && !st.pickerOpen) closeLayer();
    });
    D.addEventListener("keydown", function (e) {
      if (!st.open) return;
      if (e.key !== "Escape" || st.busy) return;
      e.stopPropagation();
      var layer = $("#fyc-layer", panel);
      if (layer && layer.classList.contains("open")) closeLayer();
      else close();
    }, true);
  }

  /* ---------------- 渲染 ---------------- */
  function renderLogin() {
    gridEl.innerHTML =
      '<div class="fyc-login">' +
      '  <h4>登录后使用云存档</h4>' +
      '  <p>云存档跟账号走：登录同一个账号，在任何设备、任何浏览器都能取回你的世界。</p>' +
      '  <p>每个账号默认 4 个槽位，账号等级越高槽位越多（Lv5 解锁 7 格，Lv10 解锁 10 格）。</p>' +
      '  <div class="btnrow">' +
      '    <button class="fyc-btn primary" id="fyc-go-login">登录 / 注册账号</button>' +
      '    <button class="fyc-btn" id="fyc-go-back">先返回游戏</button>' +
      '  </div>' +
      '</div>';
    $("#fyc-go-login", gridEl).addEventListener("click", function () {
      close();
      try { W.__openAccount && W.__openAccount(); } catch (e) {}
    });
    $("#fyc-go-back", gridEl).addEventListener("click", close);
    $("#fyc-lv", panel).innerHTML = "Lv.<b>—</b>";
    $("#fyc-slots", panel).textContent = "未登录";
    statEl.style.display = "none";
    footEl.textContent = "";
  }

  function renderError(msg) {
    gridEl.innerHTML = '<div class="fyc-empty-center"><div class="big">云存档暂时不可用</div><div>' + esc(msg || "") + '</div>' +
      '<button class="fyc-btn" id="fyc-retry" style="margin-top:6px">重试</button></div>';
    var b = $("#fyc-retry", gridEl);
    if (b) b.addEventListener("click", function () { st.loaded = false; load(true); });
  }

  function renderData() {
    var d = st.data;
    if (!d) return;
    var lv = Number(d.level) || 1;
    var slots = Number(d.slots) || 4;
    var saves = Array.isArray(d.saves) ? d.saves : [];
    var bySlot = {};
    saves.forEach(function (s) { bySlot[Number(s.slot)] = s; });

    $("#fyc-lv", panel).innerHTML = "Lv.<b>" + lv + "</b>";
    $("#fyc-slots", panel).textContent = "槽位 " + saves.length + "/" + slots;

    statEl.style.display = "flex";
    var maxB = Number(d.maxBytes) || 536870912;
    var used = Number(d.usedBytes) || 0;
    $("#fyc-used", panel).textContent = sizeText(used);
    $("#fyc-quota", panel).textContent = "上限 " + sizeText(maxB);
    var pct = Math.max(0.6, Math.min(100, used / maxB * 100));
    $("#fyc-meter", panel).style.width = pct + "%";
    $("#fyc-pct", panel).textContent = (used / maxB * 100 < 0.1 && used > 0 ? "<0.1" : (used / maxB * 100).toFixed(1)) + "%";

    function slotsOfLevel(L) {
      if (L >= 10) return 10;
      if (L >= 8) return 8;
      if (L >= 5) return 7;
      if (L >= 3) return 5;
      return 4;
    }
    if (d.nextLevelHours != null) {
      var need = Math.max(0, Number(d.nextLevelHours) * 3600 - (Number(d.playSeconds) || 0));
      var nextLv = lv + 1;
      var nextS = slotsOfLevel(nextLv);
      var unlockLv = 0;
      for (var L = nextLv; L <= 10; L++) { if (slotsOfLevel(L) > slots) { unlockLv = L; break; } }
      var msg = "已游玩 " + hoursText(d.playSeconds) + " · 再玩 " + hoursText(need) + " 升到 Lv." + nextLv;
      if (nextS > slots) msg += "（+" + (nextS - slots) + " 格）";
      else if (unlockLv) msg += " · Lv." + unlockLv + " 解锁第 " + (slots + 1) + " 格";
      footEl.textContent = msg;
    } else {
      footEl.textContent = "已满级 Lv." + lv + " · 全部 " + slots + " 个云存档槽位已解锁";
    }

    var html = "";
    var maxShow = Math.max(10, slots);
    for (var i = 1; i <= maxShow; i++) {
      var s = bySlot[i];
      if (i <= slots) {
        if (s) html += cardHTML(s);
        else html += emptyCardHTML(i);
      } else {
        html += lockedCardHTML(i, slots);
      }
    }
    gridEl.innerHTML = html;
    bindCards();
  }

  function cardHTML(s) {
    var mode = s.gameMode ? String(s.gameMode) : "";
    var modeText = mode === "creative" ? "创造模式" : mode === "survival" ? "生存模式" :
      mode === "adventure" ? "冒险模式" : mode === "spectator" ? "旁观模式" : (mode || "世界");
    var ver = s.version ? " · 版本 " + esc(s.version) : "";
    return '<div class="fyc-card" data-slot="' + s.slot + '">' +
      '<div class="top"><span class="slot">槽位 ' + s.slot + '</span><span class="tag">已备份</span></div>' +
      '<div class="name" data-name="' + esc(s.world) + '">' + esc(s.world) + '</div>' +
      '<div class="meta"><b>' + sizeText(s.size) + '</b> · ' + timeText(s.ts) + '</div>' +
      '<div class="meta">' + modeText + ver + '</div>' +
      '<div class="ops">' +
      '  <button class="fyc-btn primary mini" data-act="download">下载到本机</button>' +
      '  <button class="fyc-btn mini" data-act="rename">改名</button>' +
      '  <button class="fyc-btn danger mini" data-act="delete">删除</button>' +
      '</div></div>';
  }
  function emptyCardHTML(slot) {
    return '<div class="fyc-card empty" data-slot="' + slot + '">' +
      '<div class="top"><span class="slot">槽位 ' + slot + '</span><span class="tag gray">空</span></div>' +
      '<div class="hint">空槽位 · 上传本机世界备份</div>' +
      '<div class="ops"><button class="fyc-btn blue mini" data-act="upload">上传到此处</button></div>' +
      '</div>';
  }
  function lockedCardHTML(slot, slots) {
    var need = slot <= 5 ? 3 : slot <= 7 ? 5 : slot <= 8 ? 8 : 10;
    return '<div class="fyc-card locked">' +
      '<div class="top"><span class="slot">槽位 ' + slot + '</span><span class="tag gray">未解锁</span></div>' +
      '<div class="fyc-lock">账号 <b>Lv.' + need + '</b> 解锁（当前可用 ' + slots + ' 格）</div>' +
      '</div>';
  }

  function bindCards() {
    Array.prototype.forEach.call(gridEl.querySelectorAll(".fyc-card"), function (card) {
      var slot = Number(card.getAttribute("data-slot"));
      var act = function (a) {
        var b = card.querySelector('[data-act="' + a + '"]');
        if (b) b.click();
      };
      card.addEventListener("click", function (e) {
        var t = e.target;
        if (!t || !t.getAttribute) return;
        var a = t.getAttribute("data-act");
        if (!a) return;
        if (a === "download") downloadSlot(slot);
        else if (a === "upload") pickWorldForSlot(slot);
        else if (a === "delete") confirmDelete(slot);
        else if (a === "rename") startRename(card, slot);
      });
    });
  }

  function startRename(card, slot) {
    var nameEl = card.querySelector(".name");
    if (!nameEl || card.querySelector(".fyc-name-edit")) return;
    var cur = nameEl.getAttribute("data-name") || nameEl.textContent || "";
    nameEl.innerHTML = '<div class="fyc-name-edit">' +
      '<input type="text" maxlength="64" value="' + esc(cur) + '">' +
      '<button class="fyc-btn mini primary" data-k="ok">保存</button>' +
      '<button class="fyc-btn mini" data-k="no">取消</button></div>';
    var inp = nameEl.querySelector("input");
    inp.focus();
    inp.select();
    function done(save) {
      if (!save) { nameEl.textContent = cur; return; }
      var v = inp.value.trim();
      if (!v) { toast("名字不能为空", true); return; }
      api("/api/cloud-save/rename", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slot: slot, world: v })
      }).then(function (j) {
        if (!j || !j.ok) { toast((j && j.error) || "改名失败", true); return; }
        toast("已改名为「" + v + "」");
        load(true);
      });
    }
    nameEl.querySelector('[data-k="ok"]').addEventListener("click", function (e) { e.stopPropagation(); done(true); });
    nameEl.querySelector('[data-k="no"]').addEventListener("click", function (e) { e.stopPropagation(); done(false); });
    inp.addEventListener("keydown", function (e) {
      e.stopPropagation();
      if (e.key === "Enter") done(true);
      else if (e.key === "Escape") done(false);
    });
  }

  /* ---------------- 数据加载 ---------------- */
  function load(force) {
    if (!token()) { st.data = null; st.loaded = true; renderLogin(); return Promise.resolve(); }
    if (st.loading) return Promise.resolve();
    if (st.loaded && !force) return Promise.resolve();
    st.loading = true;
    if (!st.data) gridEl.innerHTML = '<div class="fyc-empty-center"><div class="big">正在读取云端存档…</div></div>';
    return api("/api/cloud-save/list").then(function (j) {
      st.loading = false;
      if (j && j.ok) {
        st.data = j; st.loaded = true; st.error = "";
        renderData();
      } else if (j && j.error === "请先登录账号") {
        st.data = null; st.loaded = true; renderLogin();
      } else {
        st.error = (j && j.error) || "读取失败";
        renderError(st.error);
      }
    });
  }

  /* ---------------- 遮罩 / 进度 ---------------- */
  function showLayer(html) {
    var layer = $("#fyc-layer", panel), box = $("#fyc-layer-box", panel);
    box.innerHTML = html;
    layer.classList.add("open");
    return box;
  }
  function closeLayer() {
    var layer = $("#fyc-layer", panel);
    if (layer) layer.classList.remove("open");
    st.pickerOpen = false;
  }
  function progressBox(title, sub) {
    return showLayer(
      '<div class="fyc-box">' +
      '  <h4>' + esc(title) + '</h4>' +
      '  <div class="txt" style="margin-bottom:2px">' + esc(sub || "") + '</div>' +
      '  <div class="fyc-bar"><i id="fyc-bar"></i></div>' +
      '  <div class="fyc-prog-sub" id="fyc-prog-sub">0%</div>' +
      '</div>'
    );
  }
  function setProgress(p, text) {
    var bar = $("#fyc-bar", panel), sub = $("#fyc-prog-sub", panel);
    var pct = Math.max(0, Math.min(1, Number(p) || 0));
    if (bar) bar.style.width = (pct * 100).toFixed(1) + "%";
    if (sub && text != null) sub.textContent = text;
  }
  function setTitle(t) {
    var h = $("#fyc-layer-box h4", panel);
    if (h) h.textContent = t;
  }

  /* ---------------- 上传 ---------------- */
  function chooseSlotForUpload() {
    var d = st.data;
    if (!d) return 0;
    var used = {};
    (d.saves || []).forEach(function (s) { used[Number(s.slot)] = 1; });
    for (var i = 1; i <= d.slots; i++) if (!used[i]) return i;
    return 0;   // 无空槽
  }

  function uploadWorld(world, screen) {
    build();
    // 从存档界面点进来：只把面板亮出来，数据交给下面的 load 统一拉，避免重复请求
    if (!st.open) {
      st.open = true;
      panel.classList.add("open");
      try { if (D.pointerLockElement) D.exitPointerLock(); } catch (e) {}
    }
    if (!token()) {
      st.data = null; st.loaded = true;
      renderLogin();
      toast("请先登录账号再使用云存档", true);
      return;
    }
    if (!world || !world.id) { toast("没有选中世界", true); return; }
    if (!W.__fyWorldIO || !W.__fyWorldIO.exportWorld) { toast("云存档组件未就绪，请刷新页面", true); return; }
    var ready = (st.data && st.loaded) ? Promise.resolve() : load(true);
    ready.then(function () {
      if (!st.data) { toast("读取云端存档失败，请重试", true); return; }
      var slot = chooseSlotForUpload();
      if (!slot) {
        // 槽位已满：让用户选一个覆盖
        pickSlotToOverwrite(world);
        return;
      }
      doUpload(world, slot);
    });
  }

  function pickSlotToOverwrite(world) {
    var d = st.data;
    var rows = "";
    (d.saves || []).forEach(function (s) {
      rows += '<div class="fyc-wrow" data-slot="' + s.slot + '">' +
        '<span class="wn">槽位 ' + s.slot + ' · ' + esc(s.world) + '</span>' +
        '<span class="wm">' + sizeText(s.size) + ' · ' + timeText(s.ts) + '</span></div>';
    });
    var box = showLayer(
      '<div class="fyc-box">' +
      '  <h4>云存档槽位已满</h4>' +
      '  <div class="txt">当前 ' + d.slots + ' 个槽位都已有存档。选择要覆盖的槽位，或先删除一个旧存档。</div>' +
      '  <div class="fyc-wlist">' + rows + '</div>' +
      '  <div class="ops"><button class="fyc-btn" data-k="cancel">取消</button></div>' +
      '</div>'
    );
    st.pickerOpen = true;
    box.querySelector('[data-k="cancel"]').addEventListener("click", closeLayer);
    Array.prototype.forEach.call(box.querySelectorAll(".fyc-wrow"), function (row) {
      row.addEventListener("click", function () {
        var slot = Number(row.getAttribute("data-slot"));
        closeLayer();
        confirmBox("覆盖槽位 " + slot + "？", "槽位 " + slot + " 里已有的云存档会被「" + (world.name || "所选世界") + "」覆盖，无法恢复。", "覆盖并上传", function () {
          doUpload(world, slot);
        });
      });
    });
  }

  function doUpload(world, slot) {
    if (st.busy) return;
    st.busy = true;
    progressBox("正在上传云存档", "准备导出世界「" + (world.name || "") + "」…");
    var t0 = performance.now();
    setProgress(0.01, "正在导出世界数据…");
    W.__fyWorldIO.exportWorld(world.id, function (p) {
      setProgress(0.05 + Math.min(1, Number(p) || 0) * 0.5, "正在导出世界数据… " + Math.round(Math.min(1, Number(p) || 0) * 100) + "%");
    }).then(function (blob) {
      if (!blob || !blob.size) throw new Error("导出失败：世界数据为空");
      setProgress(0.58, "正在上传到服务器… " + sizeText(blob.size));
      return uploadBlob(blob, slot, world, function (p) {
        setProgress(0.58 + p * 0.4, "正在上传到服务器… " + Math.round(p * 100) + "%");
      });
    }).then(function (j) {
      if (!j || !j.ok) throw new Error((j && j.error) || "上传失败");
      setProgress(1, "完成 · " + sizeText(j.save && j.save.size));
      st.busy = false;
      setTimeout(function () {
        closeLayer();
        toast("已备份到云存档 · 槽位 " + slot + "（" + sizeText(j.save && j.save.size) + "）");
        st.loaded = false;
        load(true);
      }, 420);
    }).catch(function (e) {
      st.busy = false;
      closeLayer();
      toast((e && e.message) || "上传失败，请重试", true);
    });
  }

  function uploadBlob(blob, slot, world, onProgress) {
    return new Promise(function (resolve, reject) {
      var q = "/api/cloud-save/upload?slot=" + slot +
        "&world=" + encodeURIComponent(world.name || "") +
        "&mode=" + encodeURIComponent(world.gameMode || "") +
        "&version=" + encodeURIComponent((W.__fyWorldIO && W.__fyWorldIO.version) || "");
      var xhr = new XMLHttpRequest();
      xhr.open("POST", q, true);
      try { xhr.setRequestHeader("x-token", token()); } catch (e) {}
      xhr.setRequestHeader("Content-Type", "application/octet-stream");
      xhr.upload.onprogress = function (e) {
        if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
      };
      xhr.onload = function () {
        var j = null;
        try { j = JSON.parse(xhr.responseText); } catch (e) {}
        if (j && j.ok) resolve(j);
        else reject(new Error((j && j.error) || ("上传失败（HTTP " + xhr.status + "）")));
      };
      xhr.onerror = function () { reject(new Error("网络中断，上传失败")); };
      xhr.ontimeout = function () { reject(new Error("上传超时，请检查网络")); };
      xhr.timeout = 0;
      st.busy = true;
      // 允许长时间上传（世界可能有几百 MB）
      xhr.send(blob);
    });
  }

  /* ---------------- 下载 / 导入 ---------------- */
  function downloadSlot(slot) {
    if (st.busy) return;
    var d = st.data;
    var save = (d && d.saves || []).filter(function (s) { return Number(s.slot) === slot; })[0];
    if (!save) { toast("该槽位没有云存档", true); return; }
    st.busy = true;
    progressBox("正在下载云存档", "槽位 " + slot + " · " + save.world + " · " + sizeText(save.size));
    setProgress(0.02, "正在连接服务器…");
    var url = "/api/cloud-save/download?slot=" + slot;
    fetch(url, { headers: { "x-token": token() } }).then(function (r) {
      if (!r.ok) {
        return r.json().catch(function () { return { error: "下载失败" }; }).then(function (j) {
          throw new Error(j.error || "下载失败");
        });
      }
      var total = Number(r.headers.get("content-length")) || save.size || 0;
      var reader = r.body && r.body.getReader ? r.body.getReader() : null;
      if (!reader) return r.blob();
      var chunks = [], got = 0;
      function pump() {
        return reader.read().then(function (res) {
          if (res.done) return new Blob(chunks, { type: "application/octet-stream" });
          chunks.push(res.value);
          got += res.value.length;
          if (total) setProgress(0.02 + (got / total) * 0.48, "正在下载… " + sizeText(got) + " / " + sizeText(total));
          return pump();
        });
      }
      return pump();
    }).then(function (blob) {
      if (!blob || !blob.size) throw new Error("下载内容为空");
      setProgress(0.52, "正在写入本机存档…");
      var fileName = (save.world || "cloud-save") + ".world";
      var file = new File([blob], fileName, { type: "application/octet-stream" });
      if (!W.__fyWorldIO || !W.__fyWorldIO.importWorld) throw new Error("云存档组件未就绪，请刷新页面");
      return W.__fyWorldIO.importWorld(file, function (p) {
        setProgress(0.52 + Math.min(1, Number(p) || 0) * 0.46, "正在写入本机存档… " + Math.round(Math.min(1, Number(p) || 0) * 100) + "%");
      });
    }).then(function (world) {
      setProgress(1, "完成");
      st.busy = false;
      setTimeout(function () {
        closeLayer();
        toast("已下载到本机" + (world && world.name ? "：" + world.name : "") + "，可在单人游戏中打开");
        if (W.__fyWorldIO && W.__fyWorldIO.refreshList) {
          try { W.__fyWorldIO.refreshList(world && world.id); } catch (e) {}
        }
        close();
      }, 520);
    }).catch(function (e) {
      st.busy = false;
      closeLayer();
      toast((e && e.message) || "下载失败，请重试", true);
    });
  }

  /* ---------------- 删除 ---------------- */
  function confirmDelete(slot) {
    var d = st.data;
    var save = (d && d.saves || []).filter(function (s) { return Number(s.slot) === slot; })[0];
    if (!save) return;
    confirmBox("删除云存档？", "槽位 " + slot + " 的「" + save.world + "」会从云端永久删除（本机存档不受影响）。", "删除", function () {
      api("/api/cloud-save/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slot: slot })
      }).then(function (j) {
        if (!j || !j.ok) { toast((j && j.error) || "删除失败", true); return; }
        toast("已删除槽位 " + slot + " 的云存档");
        st.loaded = false;
        load(true);
      });
    });
  }

  function confirmBox(title, text, okText, cb) {
    var box = showLayer(
      '<div class="fyc-box">' +
      '  <h4>' + esc(title) + '</h4>' +
      '  <div class="txt">' + esc(text) + '</div>' +
      '  <div class="ops"><button class="fyc-btn" data-k="no">取消</button>' +
      '  <button class="fyc-btn danger" data-k="yes">' + esc(okText) + '</button></div>' +
      '</div>'
    );
    st.pickerOpen = true;
    box.querySelector('[data-k="no"]').addEventListener("click", closeLayer);
    box.querySelector('[data-k="yes"]').addEventListener("click", function () { closeLayer(); cb(); });
  }

  /* ---------------- 选择本机世界 ---------------- */
  function pickWorldForSlot(slot) {
    if (!W.__fyWorldIO || !W.__fyWorldIO.listWorlds) { toast("云存档组件未就绪，请刷新页面", true); return; }
    showLayer('<div class="fyc-box"><h4>读取本机世界…</h4><div class="txt">请稍候</div></div>');
    st.pickerOpen = true;
    W.__fyWorldIO.listWorlds().then(function (list) {
      list = (list || []).slice().sort(function (a, b) { return (b.lastPlayed || 0) - (a.lastPlayed || 0); });
      if (!list.length) {
        showLayer('<div class="fyc-box"><h4>还没有本机世界</h4><div class="txt">先去单人游戏创建一个世界，再回来上传。</div>' +
          '<div class="ops"><button class="fyc-btn" data-k="cancel">知道了</button></div></div>');
        var c = $("#fyc-layer-box [data-k=cancel]", panel);
        if (c) c.addEventListener("click", closeLayer);
        return;
      }
      var rows = "";
      list.forEach(function (w, i) {
        var mode = w.gameMode === "creative" ? "创造" : w.gameMode === "adventure" ? "冒险" : w.gameMode === "spectator" ? "旁观" : "生存";
        rows += '<div class="fyc-wrow" data-i="' + i + '"><span class="wn">' + esc(w.name || "未命名世界") + '</span>' +
          '<span class="wm">' + mode + ' · ' + timeText(w.lastPlayed) + '</span></div>';
      });
      var box = showLayer(
        '<div class="fyc-box">' +
        '  <h4>选择要上传的世界</h4>' +
        '  <div class="txt">上传到槽位 ' + slot + '。世界越大，导出和上传越久。</div>' +
        '  <div class="fyc-wlist">' + rows + '</div>' +
        '  <div class="ops"><button class="fyc-btn" data-k="cancel">取消</button></div>' +
        '</div>'
      );
      box.querySelector('[data-k="cancel"]').addEventListener("click", closeLayer);
      Array.prototype.forEach.call(box.querySelectorAll(".fyc-wrow"), function (row) {
        row.addEventListener("click", function () {
          var w = list[Number(row.getAttribute("data-i"))];
          closeLayer();
          doUpload(w, slot);
        });
      });
    }).catch(function () {
      closeLayer();
      toast("读取本机世界失败，请重试", true);
    });
  }

  /* ---------------- 打开 / 关闭 ---------------- */
  function open() {
    build();
    st.open = true;
    panel.classList.add("open");
    try { if (D.pointerLockElement) D.exitPointerLock(); } catch (e) {}
    setTimeout(function () { try { D.activeElement && D.activeElement.blur && D.activeElement.blur(); } catch (e) {} }, 0);
    // 每次打开都刷新（切账号 / 别的设备刚上传）
    st.loaded = false;
    st.data = null;
    load(true);
  }
  function close() {
    if (!panel) return;
    st.open = false;
    panel.classList.remove("open");
    closeLayer();
  }

  W.__fyCloudSave = {
    open: open,
    close: close,
    refresh: function () { st.loaded = false; return load(true); },
    uploadWorld: uploadWorld,
    get open_() { return !!(panel && panel.classList.contains("open")); }
  };
})();
