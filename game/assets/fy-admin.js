/* fy-admin.js — 方域纪元 · 作者管理员控制台 + 全站实时广播
 * ------------------------------------------------------------------
 * 管理员身份以服务端返回的账号字段 isAuthor 为准（编号白名单由服务端
 * 环境变量 FY_AUTHOR_CODES 配置，前端不硬编码任何编号）。
 * 前端只负责"是否显示按钮"的乐观判断；所有管理接口与广播都在服务端
 * 用 token 重新校验，前端伪造 localStorage 无效。
 *
 * 功能：
 *  1. 标题屏「皮肤」右侧的「控制台」按钮（仅作者可见，登录/登出实时刷新）
 *  2. 控制台：注册账号数 / 实时人流量 / 游玩时间最长的账号 / 发布实时广播
 *  3. 所有玩家：10 秒自动消失、不阻挡游玩的实时广播弹窗
 *  4. 作者进入别人开的房间：房间内玩家收到「网站作者进房了！」金色专属横幅
 *  5. 登录用户心跳上报，供服务端累计"游玩时间最长"统计
 * 业务 API 由 bridge.js 统一补 sharecode，WebSocket 走 __FY_RELAY_INFO__.ws。
 */
(function () {
  "use strict";
  var W = window, D = document;
  var ADMIN_CODES = String(W.__FY_ADMIN_CODES__ || "").split(",")
    .map(function (v) { return v.trim(); }).filter(Boolean);
  var AUTHOR_CODE = ADMIN_CODES[0] || "";
  var $ = function (s, r) { return (r || D).querySelector(s); };
  var token = "", account = null, verified = null; // null=未验证 / true / false

  function readSession() {
    try { token = localStorage.getItem("mpx-token") || ""; } catch (e) { token = ""; }
    try { account = JSON.parse(localStorage.getItem("mpx-account") || "null"); } catch (e) { account = null; }
  }
  function isAuthor() {
    if (verified === true) return true;
    if (verified === false) return false;
    if (!account) return false;
    if (account.isAuthor === true) return true;
    return ADMIN_CODES.indexOf(String(account.code)) >= 0;
  }
  function api(path, opts) {
    opts = opts || {};
    opts.headers = opts.headers || {};
    if (token) opts.headers["x-token"] = token;
    return fetch(path, opts).then(function (r) { return r.json(); });
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* ---------------- 样式 ---------------- */
  function ensureStyle() {
    if ($("#fy-admin-style")) return;
    var st = D.createElement("style");
    st.id = "fy-admin-style";
    st.textContent = [
      "#fy-admin-toast{position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:420;",
      "max-width:88vw;text-align:center;pointer-events:none;font:14px/1.5 'Game CJK',system-ui,sans-serif;",
      "color:#fff;background:rgba(20,26,38,.92);border:1.5px solid #6f8bd8;padding:10px 18px;",
      "border-radius:10px;box-shadow:0 6px 22px rgba(0,0,0,.45);display:none}",
      "#fy-admin-toast.author{color:#3a2600;background:linear-gradient(90deg,#ffe9a8,#ffd04d,#ffe9a8);",
      "border:2px solid #b8860b;font-size:17px;font-weight:700;letter-spacing:1px;",
      "box-shadow:0 0 24px rgba(255,196,0,.55)}",
      "#fy-admin-toast .sub{display:block;font-size:11px;font-weight:400;opacity:.85;margin-top:3px}",
      "#fy-admin-panel{position:fixed;left:0;top:0;right:0;bottom:0;z-index:410;display:none;",
      "align-items:center;justify-content:center;background:rgba(0,0,0,.62);font-family:'Game CJK',system-ui,sans-serif}",
      "#fy-admin-panel.open{display:flex}",
      ".fy-win{width:min(600px,94vw);max-height:90vh;overflow:auto;background:#17211f;border:2px solid #c9a227;",
      "border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.6);color:#eaf5ef}",
      ".fy-head{display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid #34503f;",
      "background:linear-gradient(90deg,#20352c,#17211f)}",
      ".fy-head h3{margin:0;font-size:17px;color:#ffd700;flex:1}",
      ".fy-head .fy-star{color:#ffd700;text-shadow:0 0 8px #ffb300}",
      ".fy-btn{cursor:pointer;font:13px 'Game CJK',system-ui,sans-serif;color:#eaf5ef;background:#2b4a3b;",
      "border:1px solid #4d7a60;border-radius:6px;padding:5px 12px}",
      ".fy-btn:hover{background:#37634e}.fy-btn.primary{background:#b8860b;border-color:#ffd700;color:#20160a;font-weight:700}",
      ".fy-body{padding:14px 16px}",
      ".fy-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}",
      ".fy-card{background:#101a17;border:1px solid #33503f;border-radius:8px;padding:10px 12px}",
      ".fy-card .k{font-size:11px;color:#9fc2ae}",
      ".fy-card .v{font-size:22px;font-weight:700;color:#ffd700;margin-top:4px;word-break:break-all}",
      ".fy-card .v small{font-size:11px;color:#cfe3d5;font-weight:400}",
      ".fy-sec{margin-top:16px;border-top:1px solid #2c4437;padding-top:12px}",
      ".fy-sec .t{font-size:13px;color:#cfe3d5;margin-bottom:8px}",
      ".fy-row{display:flex;gap:8px;align-items:center}",
      ".fy-input{flex:1;min-width:0;font:13px 'Game CJK',system-ui,sans-serif;color:#eaf5ef;",
      "background:#0d1512;border:1px solid #3c5c49;border-radius:6px;padding:7px 10px;outline:none}",
      ".fy-input:focus{border-color:#ffd700}",
      ".fy-msg{margin-top:8px;font-size:12px;min-height:16px;color:#9fc2ae}",
      ".fy-msg.err{color:#ff9a8a}.fy-msg.ok{color:#8fe6a8}",
      ".fy-tabs{display:flex;gap:6px;margin-top:14px;border-bottom:1px solid #34503f}",
      ".fy-tab{cursor:pointer;font:13px 'Game CJK',system-ui,sans-serif;color:#9fc2ae;background:none;",
      "border:none;border-bottom:2px solid transparent;padding:7px 12px;outline:none}",
      ".fy-tab.on{color:#ffd700;border-bottom-color:#ffd700}",
      ".fy-tab:focus,.fy-tab:focus-visible{outline:none!important;box-shadow:none!important}",
      ".fy-pane{display:none}.fy-pane.on{display:block}",
      ".fy-plist{margin-top:10px;max-height:300px;overflow:auto;border:1px solid #33503f;border-radius:8px;background:#0d1512}",
      ".fy-prow{display:flex;align-items:center;gap:8px;padding:7px 10px;border-bottom:1px solid #1c2c23;font-size:12px}",
      ".fy-prow:last-child{border-bottom:none}",
      ".fy-kv{display:flex;justify-content:space-between;align-items:baseline;gap:12px;",
      "font-size:12px;color:#9fc2ae;margin:10px 0 8px;line-height:1.5}",
      ".fy-kv span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".fy-kv b{color:#ffd700;font-weight:700;font-variant-numeric:tabular-nums;flex:none;white-space:nowrap}",
      ".fy-meter{height:7px;background:#0d1512;border:1px solid #2c4437;border-radius:5px;overflow:hidden}",
      ".fy-meter i{display:block;height:100%;width:0;background:linear-gradient(90deg,#5fe08a,#ffd700);transition:width .45s ease}",
      ".fy-meter i.warn{background:linear-gradient(90deg,#ffd700,#ff9a4d)}",
      ".fy-meter i.bad{background:linear-gradient(90deg,#ff8a4d,#ff5d5d)}",
      ".fy-mini{font-size:11px;color:#7fa08c;line-height:1.7;margin-top:10px}",
      ".fy-mini b{color:#cfe3d5;font-weight:700}",
      "#fy-pane-perf .fy-card .v{font-size:19px}",
      "#fy-pane-perf .fy-sec{margin-top:12px;padding-top:10px}",
      "#fy-pane-perf .fy-kv{margin:7px 0 3px}",
      ".fy-pdot{width:8px;height:8px;border-radius:50%;flex:none;background:#3b4d42}",
      ".fy-pdot.on{background:#5fe08a;box-shadow:0 0 6px #5fe08a}",
      ".fy-pname{color:#eaf5ef;font-weight:700;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".fy-pcode{color:#7fa08c;font-size:11px;flex:none}",
      ".fy-ptime{color:#9fc2ae;font-size:11px;flex:none;min-width:52px;text-align:right}",
      ".fy-phead{position:sticky;top:0;background:#16221d;z-index:1;font-size:11px;color:#ffd700;padding:7px 10px;border-bottom:1px solid #34503f}",
      ".fy-pempty{padding:18px;text-align:center;color:#7fa08c;font-size:12px}",
      ".fy-foot{padding:0 16px 14px;font-size:11px;color:#7fa08c}",
      /*__FY_TAB_ROSTER__*/ ".fy-roster{position:fixed;left:50%;top:8%;transform:translateX(-50%);z-index:430;",
      "width:min(420px,92vw);max-height:70vh;overflow:auto;display:none;background:rgba(16,24,34,.94);",
      "border:2px solid #6f8bd8;border-radius:12px;box-shadow:0 10px 34px rgba(0,0,0,.6);color:#eaf5ef}",
      ".fy-roster.open{display:block}",
      ".fy-roster .rh{padding:9px 14px;border-bottom:1px solid #34503f;color:#ffd700;font-size:15px;",
      "font-weight:700;display:flex;justify-content:space-between;align-items:center}",
      ".fy-roster .rh small{font-size:11px;color:#9fc2ae;font-weight:400}",
      ".fy-roster .rr{display:flex;align-items:center;gap:8px;padding:6px 14px;font-size:13px;",
      "border-bottom:1px solid #1c2c23}",
      ".fy-roster .rr:last-child{border-bottom:none}",
      ".fy-roster .rn{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".fy-roster .rn .me{color:#ffd700;font-size:11px;margin-left:4px}",
      ".fy-roster .rt{font-variant-numeric:tabular-nums;font-weight:700;flex:none}",
      ".fy-roster .rt.good{color:#7fe6a0}.fy-roster .rt.mid{color:#ffd25a}.fy-roster .rt.bad{color:#ff8a7a}",
      ".fy-roster .rt.na{color:#7fa08c}",
      ".fy-roster .rempty{padding:18px;text-align:center;color:#7fa08c;font-size:12px}"
    ].join("");
    D.head.appendChild(st);
  }

  /* ---------------- 顶部提示：广播 / 作者进房横幅 ---------------- */
  var toast = null, toastTimer = 0;
  function showToast(text, kind, seconds, sub) {
    ensureStyle();
    if (!toast) {
      toast = D.createElement("div");
      toast.id = "fy-admin-toast";
      D.body.appendChild(toast);
    }
    toast.className = kind === "author" ? "author" : "";
    toast.innerHTML = "";
    var main = D.createElement("span");
    main.textContent = text;
    toast.appendChild(main);
    if (sub) {
      var s = D.createElement("span");
      s.className = "sub";
      s.textContent = sub;
      toast.appendChild(s);
    }
    toast.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { if (toast) toast.style.display = "none"; },
      (seconds || 10) * 1000);
  }

  /* ---------------- WebSocket：广播通道（所有玩家） ---------------- */
  var radio = null, radioTries = 0, roomTimer = 0;
  var roster = null, rosterPanel = null;/*__FY_TAB_ROSTER__*/
  function wsBase() {
    if (W.__FY_RELAY_INFO__ && W.__FY_RELAY_INFO__.ws) return W.__FY_RELAY_INFO__.ws;
    return (location.protocol === "https:" ? "wss:" : "ws:") + "//" + location.host + "/__mp";
  }
  function currentRoom() {
    var g = W.__game;
    if (!g || (!g.lanShare && !g.client)) return "";
    var c = (g.lanShare && g.lanShare.code) || W.__fyRoomCode || "";
    return String(c || "").toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 32);
  }
  function reportRoom() {
    if (radio && radio.readyState === 1) {
      try { radio.send(JSON.stringify({ t: "room", code: currentRoom() })); } catch (e) {}
    }
  }
  function handleMsg(m) {
    if (!m || !m.t) return;
    /*__FY_TAB_ROSTER__*/ if (m.t === "ping") { try { radio && radio.send(JSON.stringify({ t: "pong", ts: m.ts })); } catch (e) {} return; }
    /*__FY_TAB_ROSTER__*/ if (m.t === "roster") { roster = m; if (rosterPanel && rosterPanel.classList.contains("open")) renderRoster(); return; }
    if (m.t === "broadcast") {
      showToast("📢 " + m.text, "broadcast", 10, "作者广播 · 10 秒后自动消失");
    } else if (m.t === "author-join") {
      showToast("网站作者进房了！", "author", 6,
        "★ " + (m.name || "zuozhe") + " · 作者管理员");
    }
  }
  function connectRadio() {
    try {
      var u = wsBase() + "?role=radio&acct=" + encodeURIComponent(token || "");
      radio = new WebSocket(u);
    } catch (e) { setTimeout(connectRadio, 4000); return; }
    radio.onopen = function () { radioTries = 0; reportRoom(); };
    radio.onmessage = function (ev) {
      try { handleMsg(JSON.parse(ev.data)); } catch (e) {}
    };
    radio.onclose = function () {
      radio = null;
      radioTries = Math.min(radioTries + 1, 6);
      setTimeout(connectRadio, 1500 + radioTries * 1200);
    };
    radio.onerror = function () { try { radio && radio.close(); } catch (e) {} };
  }

  /* ---------------- 控制台面板 ---------------- */
  var panel = null, statsTimer = 0;
  function ensurePanel() {
    if (panel) return panel;
    ensureStyle();
    panel = D.createElement("div");
    panel.id = "fy-admin-panel";
    panel.innerHTML =
      '<div class="fy-win">' +
      '  <div class="fy-head"><span class="fy-star">★</span><h3>作者控制台</h3>' +
      '    <button class="fy-btn" id="fy-close">关闭</button></div>' +
      '  <div class="fy-body">' +
      '    <div class="fy-grid">' +
      '      <div class="fy-card"><div class="k">已有注册账号</div><div class="v" id="fy-stat-acc">—</div></div>' +
      '      <div class="fy-card"><div class="k">网站实时人流量</div><div class="v" id="fy-stat-online">—</div></div>' +
      '      <div class="fy-card"><div class="k">游玩时间最长</div><div class="v" id="fy-stat-top">—</div></div>' +
      '    </div>' +
      '    <div class="fy-tabs">' +
      '      <button class="fy-tab on" data-tab="players">玩家列表</button>' +
      '      <button class="fy-tab" data-tab="perf">服务器性能</button>' +
      '      <button class="fy-tab" data-tab="broadcast">发布广播</button>' +
      '    </div>' +
      '    <div class="fy-pane on" id="fy-pane-players">' +
      '      <div class="fy-row" style="margin-top:10px">' +
      '        <input class="fy-input" id="fy-pl-q" type="text" data-gui-keyboard="1" placeholder="搜索用户名 / 编号">' +
      '        <button class="fy-btn" id="fy-pl-refresh">刷新</button></div>' +
      '      <div class="fy-plist" id="fy-plist"><div class="fy-pempty">加载中…</div></div>' +
      '    </div>' +
      '    <div class="fy-pane" id="fy-pane-perf">' +
      '      <div class="fy-grid" style="margin-top:10px">' +
      '        <div class="fy-card"><div class="k">进程 CPU</div><div class="v" id="fy-pf-cpu">—</div></div>' +
      '        <div class="fy-card"><div class="k">常驻内存</div><div class="v" id="fy-pf-rss">—</div></div>' +
      '        <div class="fy-card"><div class="k">系统负载</div><div class="v" id="fy-pf-load">—</div></div>' +
      '      </div>' +
      '      <div class="fy-sec">' +
      '        <div class="fy-kv"><span>CPU 占用（按核数归一）</span><b id="fy-pf-cpu-t">—</b></div>' +
      '        <div class="fy-meter"><i id="fy-pf-cpu-b"></i></div>' +
      '        <div class="fy-kv"><span>内存占用（进程 RSS / 系统）</span><b id="fy-pf-mem-t">—</b></div>' +
      '        <div class="fy-meter"><i id="fy-pf-mem-b"></i></div>' +
      '        <div class="fy-kv"><span>磁盘占用 · 存档与数据</span><b id="fy-pf-disk-t">—</b></div>' +
      '        <div class="fy-meter"><i id="fy-pf-disk-b"></i></div>' +
      '        <div class="fy-kv"><span>系统负载（1 / 5 / 15 分钟）</span><b id="fy-pf-load-t">—</b></div>' +
      '        <div class="fy-meter"><i id="fy-pf-load-b"></i></div>' +
      '      </div>' +
      '      <div class="fy-sec"><div class="t">运行状态</div>' +
      '        <div class="fy-grid">' +
      '          <div class="fy-card"><div class="k">联机房间</div><div class="v" id="fy-pf-rooms">—</div></div>' +
      '          <div class="fy-card"><div class="k">游戏连接</div><div class="v" id="fy-pf-ws">—</div></div>' +
      '          <div class="fy-card"><div class="k">广播通道</div><div class="v" id="fy-pf-radio">—</div></div>' +
      '        </div>' +
      '        <div class="fy-mini">进程已运行 <b id="fy-pf-up">—</b>　系统已运行 <b id="fy-pf-sysup">—</b><br>' +
      '          累计请求 <b id="fy-pf-req">—</b>　平均响应 <b id="fy-pf-avg">—</b><br>' +
      '          堆内存 <b id="fy-pf-heap">—</b>　系统内存 <b id="fy-pf-sysmem">—</b>　Node <b id="fy-pf-node">—</b>　PID <b id="fy-pf-pid">—</b></div>' +
      '      </div>' +
      '    </div>' +
      '    <div class="fy-pane" id="fy-pane-broadcast">' +
      '      <div class="fy-sec" style="border-top:none;margin-top:10px;padding-top:0">' +
      '        <div class="t">发布实时广播（所有在线玩家可见，10 秒后自动消失，不影响游玩）</div>' +
      '        <div class="fy-row"><input class="fy-input" id="fy-bc-text" type="text" maxlength="200" ' +
      '          data-gui-keyboard="1" placeholder="输入广播内容，最多 200 字">' +
      '          <button class="fy-btn primary" id="fy-bc-send">发布广播</button></div>' +
      '        <div class="fy-msg" id="fy-bc-msg"></div>' +
      '      </div>' +
      '    </div>' +
      '  </div>' +
      '  <div class="fy-foot">作者 / 管理员可使用 · 数据每 5 秒自动刷新</div>' +
      '</div>';
    D.body.appendChild(panel);
    $("#fy-close", panel).addEventListener("click", close);
    panel.addEventListener("mousedown", function (e) { if (e.target === panel) close(); });
    D.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && panel.classList.contains("open")) { e.preventDefault(); close(); }
    });
    $("#fy-bc-send", panel).addEventListener("click", sendBroadcast);
    $("#fy-bc-text", panel).addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); sendBroadcast(); }
    });
    // 标签页切换
    var tabs = panel.querySelectorAll(".fy-tab");
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener("click", function () {
        for (var j = 0; j < tabs.length; j++) tabs[j].classList.remove("on");
        this.classList.add("on");
        var name = this.getAttribute("data-tab");
        var panes = panel.querySelectorAll(".fy-pane");
        for (var k = 0; k < panes.length; k++) {
          panes[k].classList.toggle("on", panes[k].id === "fy-pane-" + name);
        }
        if (name === "players") refreshPlayers();
        if (name === "perf") refreshPerf();
      });
    }
    $("#fy-pl-refresh", panel).addEventListener("click", refreshPlayers);
    $("#fy-pl-q", panel).addEventListener("input", renderPlayers);
    return panel;
  }
  function fmtDur(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
    if (h) return h + " 小时 " + m + " 分";
    if (m) return m + " 分钟";
    return sec + " 秒";
  }
  function refreshStats() {
    api("/api/admin/stats").then(function (j) {
      if (!j || !j.ok) return;
      var a = $("#fy-stat-acc", panel), o = $("#fy-stat-online", panel), t = $("#fy-stat-top", panel);
      if (a) a.textContent = j.registeredAccounts + " 个";
      if (o) o.innerHTML = j.onlineNow + " <small>人在线</small>";
      if (t) {
        var p = j.topPlayer;
        t.innerHTML = p
          ? '<small>' + esc(p.username) + " · " + esc(p.code) + "</small><br>" + fmtDur(p.playSeconds)
          : "—";
      }
    }).catch(function () {});
  }
  /* ---------------- 服务器性能 ---------------- */
  function fmtBytes(n) {
    if (n == null || isNaN(n)) return "—";
    var u = ["B", "KB", "MB", "GB", "TB"], i = 0, v = Number(n);
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (i ? v.toFixed(1) : Math.round(v)) + " " + u[i];
  }
  function setBar(id, pct) {
    var e = $("#" + id, panel);
    if (!e) return;
    var p = Math.max(0, Math.min(100, Number(pct) || 0));
    /* 极小值也留一点可见宽度，否则「0.1%」看起来像没数据 */
    e.style.width = (p > 0 ? Math.max(1.5, p) : 0) + "%";
    e.className = p >= 90 ? "bad" : p >= 70 ? "warn" : "";
  }
  function refreshPerf() {
    api("/api/admin/perf").then(function (j) {
      if (!j || !j.ok) return;
      var cores = (j.cpu && j.cpu.cores) || 1;
      var cpuPct = Number(j.cpu && j.cpu.pct) || 0;
      var load = j.load || {}, m1 = Number(load.m1) || 0;
      var mem = j.mem || {};
      var sysUsed = Math.max(0, (mem.sysTotal || 0) - (mem.sysFree || 0));
      var memPct = mem.sysTotal ? sysUsed / mem.sysTotal * 100 : 0;
      var disk = j.disk;
      var diskPct = disk && disk.total ? (disk.total - disk.free) / disk.total * 100 : 0;
      var net = j.net || {};

      var c1 = $("#fy-pf-cpu", panel), c2 = $("#fy-pf-rss", panel), c3 = $("#fy-pf-load", panel);
      if (c1) c1.textContent = cpuPct.toFixed(1) + "%";
      if (c2) c2.innerHTML = fmtBytes(mem.rss) + "<br><small>堆 " + fmtBytes(mem.heapUsed) + "</small>";
      if (c3) c3.innerHTML = m1.toFixed(2) + "<br><small>" + cores + " 核</small>";

      var t;
      t = $("#fy-pf-cpu-t", panel);
      if (t) t.textContent = cpuPct.toFixed(1) + "% · " + cores + " 核";
      setBar("fy-pf-cpu-b", cpuPct / cores);

      t = $("#fy-pf-mem-t", panel);
      if (t) t.textContent = fmtBytes(mem.rss) + " / " + (mem.sysTotal ? Math.round(memPct) + "%" : "—");
      setBar("fy-pf-mem-b", memPct);

      t = $("#fy-pf-disk-t", panel);
      if (t) t.textContent = disk ? (fmtBytes(disk.total - disk.free) + " / " + fmtBytes(disk.total)) : "不可用";
      setBar("fy-pf-disk-b", diskPct);

      t = $("#fy-pf-load-t", panel);
      if (t) t.textContent = Number(load.m1 || 0).toFixed(2) + " / " + Number(load.m5 || 0).toFixed(2) + " / " + Number(load.m15 || 0).toFixed(2);
      setBar("fy-pf-load-b", m1 / cores * 100);

      t = $("#fy-pf-rooms", panel); if (t) t.textContent = (net.rooms == null ? "—" : net.rooms) + " 个";
      t = $("#fy-pf-ws", panel); if (t) t.textContent = (net.ws == null ? "—" : net.ws) + " 条";
      t = $("#fy-pf-radio", panel); if (t) t.textContent = (net.radio == null ? "—" : net.radio) + " 条";
      t = $("#fy-pf-up", panel); if (t) t.textContent = fmtDur(j.uptime && j.uptime.proc);
      t = $("#fy-pf-sysup", panel); if (t) t.textContent = fmtDur(j.uptime && j.uptime.sys);
      t = $("#fy-pf-req", panel); if (t) t.textContent = (net.reqCount == null ? "—" : net.reqCount) + " 次";
      t = $("#fy-pf-avg", panel); if (t) t.textContent = (net.avgMs == null ? "—" : Number(net.avgMs).toFixed(1) + " ms");
      t = $("#fy-pf-heap", panel); if (t) t.textContent = fmtBytes(mem.heapUsed) + " / " + fmtBytes(mem.heapTotal);
      t = $("#fy-pf-sysmem", panel); if (t) t.textContent = fmtBytes(sysUsed) + " / " + fmtBytes(mem.sysTotal);
      t = $("#fy-pf-node", panel); if (t) t.textContent = (j.runtime && j.runtime.node) || "—";
      t = $("#fy-pf-pid", panel); if (t) t.textContent = (j.runtime && j.runtime.pid) || "—";
    }).catch(function () {});
  }

  /* 玩家列表：全站注册账号 + 在线状态（在线用户显示用户名）。 */
  var playersCache = [];
  function fmtDate(ms) {
    if (!ms) return "—";
    try {
      var d = new Date(ms);
      return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
    } catch (e) { return "—"; }
  }
  function renderPlayers() {
    var box = $("#fy-plist", panel);
    if (!box) return;
    var q = ($("#fy-pl-q", panel) && $("#fy-pl-q", panel).value || "").trim().toLowerCase();
    var list = playersCache.filter(function (p) {
      return !q || String(p.username).toLowerCase().indexOf(q) >= 0 || String(p.code).indexOf(q) >= 0;
    });
    if (!list.length) {
      box.innerHTML = '<div class="fy-pempty">' + (playersCache.length ? "没有匹配的用户" : "暂无玩家") + "</div>";
      return;
    }
    var html = '<div class="fy-phead">全站 ' + playersCache.length + " 名玩家 · 在线 " +
      playersCache.filter(function (p) { return p.online; }).length + " 人</div>";
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      html += '<div class="fy-prow">' +
        '<span class="fy-pdot' + (p.online ? " on" : "") + '"></span>' +
        '<span class="fy-pname">' + esc(p.username) + (p.online ? " <small style='color:#5fe08a'>在线</small>" : "") + "</span>" +
        '<span class="fy-pcode">#' + esc(p.code) + "</span>" +
        '<span class="fy-ptime" title="注册于 ' + fmtDate(p.createdAt) + '">' + fmtDur(p.playSeconds) + "</span>" +
        "</div>";
    }
    box.innerHTML = html;
  }
  function refreshPlayers() {
    var box = $("#fy-plist", panel);
    if (box && !playersCache.length) box.innerHTML = '<div class="fy-pempty">加载中…</div>';
    api("/api/admin/players").then(function (j) {
      if (!j || !j.ok) throw new Error((j && j.error) || "接口返回异常");
      playersCache = j.players || [];
      renderPlayers();
    }).catch(function (e) {
      if (box && !playersCache.length) {
        box.innerHTML = '<div class="fy-pempty">加载失败：' + esc((e && e.message) || "网络异常") +
          '<br><span style="opacity:.65">点右上「刷新」重试</span></div>';
      }
    });
  }
  function setMsg(text, ok) {
    var m = $("#fy-bc-msg", panel);
    if (!m) return;
    m.textContent = text || "";
    m.className = "fy-msg" + (ok ? " ok" : text ? " err" : "");
  }
  function sendBroadcast() {
    var inp = $("#fy-bc-text", panel);
    var text = (inp && inp.value || "").trim();
    if (!text) { setMsg("请先输入广播内容", false); return; }
    api("/api/admin/broadcast", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: text }),
    }).then(function (j) {
      if (j && j.ok) { if (inp) inp.value = ""; setMsg("广播已发布，所有在线玩家已收到", true); }
      else setMsg((j && j.error) || "发布失败", false);
    }).catch(function () { setMsg("网络错误，请稍后再试", false); });
  }
  function open() {
    if (!isAuthor()) return;
    ensurePanel();
    try { if (D.pointerLockElement) D.exitPointerLock(); } catch (e) {}
    panel.classList.add("open");
    setMsg("");
    refreshStats();
    refreshPlayers();
    refreshPerf();
    clearInterval(statsTimer);
    statsTimer = setInterval(function () { refreshStats(); refreshPlayers(); refreshPerf(); }, 5000);
  }
  function close() {
    if (panel) panel.classList.remove("open");
    clearInterval(statsTimer);
    statsTimer = 0;
  }

  /* ---------------- 标题屏按钮 / 会话状态 ---------------- */
  var btns = [];
  function regBtn(b) {
    if (b && btns.indexOf(b) < 0) btns.push(b);
    if (b) b.visible = isAuthor();
  }
  function refreshBtns() {
    var list = (W.__fyTitleBtns || []).concat(btns);
    for (var i = 0; i < list.length; i++) {
      if (list[i]) { try { list[i].visible = isAuthor(); } catch (e) {} }
    }
  }
  function onAuth() {
    readSession();
    verified = null;
    verify();
    refreshBtns();
    if (!isAuthor() && panel) close();
    // token 变化后重连广播通道（服务端据此排除作者本人接收进房横幅）
    try { if (radio) radio.close(); } catch (e) {}
  }
  function verify() {
    if (!token || !account || ADMIN_CODES.indexOf(String(account.code)) < 0) { verified = false; refreshBtns(); return; }
    api("/api/admin/status").then(function (j) {
      verified = !!(j && j.ok && j.isAuthor);
      refreshBtns();
      if (!verified && panel) close();
    }).catch(function () { /* 网络异常保持乐观显示，接口本身仍会拒绝越权 */ });
  }

  /* ---------------- 心跳：累计游玩时长 ---------------- */
  function beat() {
    if (!token) return;
    api("/api/account/heartbeat", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
    }).catch(function () {});
  }

  /* ---------------- 启动 ---------------- */
  readSession();
  ensureStyle();
  setTimeout(function () {
    refreshBtns();
    verify();
    connectRadio();
    clearInterval(roomTimer);
    roomTimer = setInterval(reportRoom, 4000);
    beat();
    setInterval(beat, 30000);
    // 会话可能在别的标签页登录，定期检查
    setInterval(function () {
      var t = "";
      try { t = localStorage.getItem("mpx-token") || ""; } catch (e) {}
      if (t !== token) onAuth();
    }, 5000);
  }, 600);

  /*__FY_TAB_ROSTER__ 房间内 Tab 玩家列表：按住显示、松开隐藏，仅联机房间有效 */
  function ensureRoster() {
    if (rosterPanel) return rosterPanel;
    ensureStyle();
    rosterPanel = D.createElement("div");
    rosterPanel.className = "fy-roster";
    D.body.appendChild(rosterPanel);
    return rosterPanel;
  }
  function renderRoster() {
    var box = ensureRoster();
    var players = (roster && roster.players) || [];
    var cnt = roster && typeof roster.count === "number" ? roster.count : players.length;
    var html = '<div class="rh"><span>在线玩家 · 联机房间</span><small>' + cnt + ' 人在线</small></div>';
    if (!players.length) html += '<div class="rempty">暂无玩家数据（仅在联机房间内显示）</div>';
    for (var i = 0; i < players.length; i++) {
      var p = players[i], nm = esc(p.name || "玩家"), rtt = Number(p.rtt);
      var cls = rtt < 0 ? "na" : rtt < 80 ? "good" : rtt < 150 ? "mid" : "bad";
      var txt = rtt < 0 ? "—" : (Math.round(rtt) + " ms");
      var isMe = !!(account && p.name && String(p.name) === String(account.username));/*__FY_TAB_ROSTER_ME__*/
      html += '<div class="rr"><span class="rn">' + nm + (isMe ? '<span class="me">★ 我</span>' : "") +
        '</span><span class="rt ' + cls + '">' + txt + "</span></div>";
    }
    box.innerHTML = html;
  }
  function showRoster() {
    var room = currentRoom();
    if (!room) return; // 单人世界不显示
    var box = ensureRoster();
    renderRoster();
    box.classList.add("open");
    try { radio && radio.send(JSON.stringify({ t: "room", code: room })); } catch (e) {}
  }
  function hideRoster() { if (rosterPanel) rosterPanel.classList.remove("open"); }
  function isTyping(t) { try { var g = (t && t.tagName) || ""; return g === "INPUT" || g === "TEXTAREA" || (t && t.isContentEditable); } catch (e) { return false; } }
  D.addEventListener("keydown", function (e) {
    if (e.key !== "Tab" || isTyping(e.target)) return;
    e.preventDefault(); // 阻止焦点切换；引擎 Tab 未实现，无冲突
    if (!e.repeat) showRoster();
  });
  D.addEventListener("keyup", function (e) { if (e.key === "Tab") hideRoster(); });
  W.addEventListener("blur", hideRoster);
  W.__fyAdmin = {
    AUTHOR_CODE: AUTHOR_CODE,
    ADMIN_CODES: ADMIN_CODES,
    isAuthor: isAuthor,
    regBtn: regBtn,
    onAuth: onAuth,
    open: open,
    close: close,
    showToast: showToast,
    status: function () {
      return { code: account && account.code, verified: verified, author: isAuthor(),
               radio: !!(radio && radio.readyState === 1), room: currentRoom() };
    },
  };
})();
