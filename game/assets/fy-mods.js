/* fy-mods.js — 方域纪元 · 模组广场（全服共享 + 审核 + 原版UI + 安装进模组列表）
 * ------------------------------------------------------------------
 * 入口：创世界屏「模组」标签页底部的原版按钮「模组广场」（引擎 widgets 注入）。
 * 面板：全屏论坛大厅同款材质（#mpx-* 深色 / 九宫格灰钮 / 条纹列表 / 绿调卡片），搜索 / 最热 / 最新。
 * 安装：下载已审核模组 JS → localStorage 存档 → 注入模组选择列表（可勾选）。
 * 审核：管理员 token 进入可审待审模组（approve/reject）。
 * 服务端：/api/mods（列表/上传）、/api/mods/code（源码+热度）、
 *         /api/mods/pending（待审）、/api/mods/review（审核）、/api/mods DELETE（删除）。
 * 存储：服务端 ROOT/assets/mods/<id>.js + DATA_DIR/mods.json（含 status/downloads）。
 * 本地已装：localStorage['fy.mods.installed'] = {id:{code,name,version,author,at}}。
 */
(function () {
  "use strict";
  var W = window, D = document;
  var $ = function (s, r) { return (r || D).querySelector(s); };
  var KEY_INSTALLED = "fy.mods.installed";
  var KEY_TOKEN = "fy.token";
  var CSS_ID = "fymod-css";

  /* ---------- 论坛大厅材质（色值与 mp-ui.css 的 #mpx-* 完全一致） ----------
     顶栏 #232323 / 面板 #1b1b1b / 底栏 #262626 / 条纹列表 / 绿调卡片 /
     按钮 .mpx-btn 同款九宫格灰钮（#6f6e6f + 内斜面 + 白字像素字体）。
     所有色值写死，不依赖 mp-ui.css 是否加载，保证 11 端一致。 */
  var CSS = [
    "#fymod-root{position:fixed;inset:0;z-index:460;display:none;flex-direction:column;",
    "background:#1b1b1b;font-family:'Game CJK',monospace;color:#e8e8e8}",
    "#fymod-root.open{display:flex}",
    ".fymod-win{flex:1;min-height:0;display:flex;flex-direction:column;background:#1b1b1b}",
    /* 顶栏：与 .mpx-head 一致 */
    ".fymod-title{flex:0 0 auto;display:flex;align-items:center;gap:8px;",
    "padding:7px max(14px,calc((100% - 900px) / 2));background:#232323;",
    "border-bottom:2px solid #0e0e0e;box-shadow:inset 0 -2px 0 #333;font-size:15px;letter-spacing:2px}",
    ".fymod-title .sp{flex:1}",
    /* 按钮：与 .mpx-btn 完全一致 */
    ".fymod-btn{font-family:'Game CJK',monospace;font-size:12px;color:#ffffff;background:#6f6e6f;",
    "border:2px solid #101010;box-shadow:inset 2px 2px 0 #8b8b8b,inset -2px -2px 0 #3c3c3c;",
    "padding:3px 10px;cursor:pointer;outline:none;white-space:nowrap;text-shadow:1px 1px 0 #1a1a1a}",
    ".fymod-btn:hover{background:#8b8b8b}",
    ".fymod-btn:active{box-shadow:inset -2px -2px 0 #8b8b8b,inset 2px 2px 0 #3c3c3c}",
    ".fymod-btn.on,.fymod-btn.primary{background:#63795a}",
    ".fymod-btn.on:hover,.fymod-btn.primary:hover{background:#74896a}",
    ".fymod-btn.warn{background:#7a5454}",
    ".fymod-btn.warn:hover{background:#8a6262}",
    ".fymod-btn:disabled{background:#2c2c2c;color:#a0a0a0;cursor:not-allowed}",
    /* 搜索栏：与 .mpx-form 一致 */
    ".fymod-bar{flex:0 0 auto;display:flex;gap:6px;align-items:center;",
    "padding:8px max(12px,calc((100% - 900px) / 2));background:#262626;",
    "border-bottom:2px solid #0e0e0e;box-shadow:inset 0 -2px 0 #333}",
    ".fymod-search{flex:1;min-width:120px;box-sizing:border-box;font-family:'Game CJK',monospace;",
    "font-size:12px;color:#e8e8e8;background:#1b1b1b;border:2px solid #0d0d0d;",
    "box-shadow:inset 2px 2px 0 #111;padding:4px 6px;outline:none}",
    ".fymod-search:focus{border-color:#4a6a4a}",
    /* 列表：与 .mpx-list 一致的条纹背景 */
    ".fymod-list{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:6px;",
    "padding:10px max(12px,calc((100% - 900px) / 2));",
    "background:linear-gradient(rgba(0,0,0,.10),rgba(0,0,0,.10)),repeating-linear-gradient(0deg,#222 0 2px,#202020 2px 4px)}",
    /* 卡片：与 .mpx-card 一致的绿调 */
    ".fymod-card{display:flex;align-items:center;gap:9px;border:2px solid #123d1f;",
    "background:rgba(60,110,60,.18);padding:7px 9px;font-size:12px}",
    ".fymod-icon{width:40px;height:40px;flex:0 0 auto;background:#2c2c2c;border:2px solid #000;",
    "box-shadow:inset 2px 2px 0 #3d3d3d,inset -2px -2px 0 #1d1d1d;",
    "display:flex;align-items:center;justify-content:center;color:#9fe08f;font-size:20px}",
    ".fymod-info{flex:1;min-width:0}",
    ".fymod-name{font-size:13px;color:#9fe08f;margin-bottom:3px}",
    ".fymod-meta{font-size:11px;color:#9a9a9a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".fymod-desc{font-size:11px;color:#e8e8e8;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".fymod-actions{display:flex;gap:6px;flex:0 0 auto}",
    ".fymod-badge{font-size:10px;padding:0 5px;border:1px solid #444;background:#111;color:#ffd75e;letter-spacing:1px}",
    ".fymod-badge.pending{background:#4a3c10;border-color:#8a7420;color:#ffd75e}",
    ".fymod-empty{text-align:center;color:#9a9a9a;padding:50px 10px;font-size:13px;line-height:1.8}",
    /* 底栏：与 .mpx-form 一致 */
    ".fymod-foot{flex:0 0 auto;display:flex;gap:8px;align-items:center;",
    "border-top:2px solid #0e0e0e;box-shadow:inset 0 2px 0 #333;",
    "padding:8px max(12px,calc((100% - 900px) / 2)) 10px;background:#262626}",
    ".fymod-hint{flex:1;font-size:11px;color:#9a9a9a}",
    ".fymod-msg{font-size:11px;color:#8bdc7a;min-height:16px}",
    ".fymod-msg.err{color:#ff8080}",
    "#fymod-admin{display:none}"
  ].join("");

  function ensureStyle() {
    if ($("#" + CSS_ID)) return;
    var st = D.createElement("style"); st.id = CSS_ID; st.textContent = CSS; D.head.appendChild(st);
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); }
  function readInstalled() {
    try { var j = JSON.parse(localStorage.getItem(KEY_INSTALLED) || "{}"); return j && typeof j === "object" ? j : {}; }
    catch (e) { return {}; }
  }
  function writeInstalled(o) { try { localStorage.setItem(KEY_INSTALLED, JSON.stringify(o)); } catch (e) {} }
  function getToken() { try { return localStorage.getItem(KEY_TOKEN) || ""; } catch (e) { return ""; } }
  function setToken(t) { try { localStorage.setItem(KEY_TOKEN, t || ""); } catch (e) {} }
  /* 玩家登录态（个人模组空间用），与管理员审核 token 分开 */
  function getPlayerToken() { try { return localStorage.getItem("mpx-token") || ""; } catch (e) { return ""; } }

  /* ---------- 服务端 API ---------- */
  function api(path, opt, cb) {
    fetch(path, opt).then(function (r) { return r.json().catch(function () { return {}; }); })
      .then(function (j) { cb(j || {}, (opt && opt.method) || "GET"); })
      .catch(function (e) { cb({ ok: false, error: String(e) }, (opt && opt.method) || "GET"); });
  }
  var listMods = function (cb) { api("/api/mods" + (getToken() ? "?token=" + encodeURIComponent(getToken()) + "&all=1" : ""), { method: "GET" }, cb); };
  var listPending = function (cb) { api("/api/mods/pending?token=" + encodeURIComponent(getToken()), { method: "GET" }, cb); };
  function reviewMod(id, action, cb) {
    api("/api/mods/review", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: id, action: action, token: getToken() }) }, cb);
  }
  function deleteMod(id, cb) {
    api("/api/mods?id=" + encodeURIComponent(id) + "&token=" + encodeURIComponent(getToken()), { method: "DELETE" }, cb);
  }
  function fetchCode(id, cb) {
    var url = "/api/mods/code?id=" + encodeURIComponent(id) + (getToken() ? "&token=" + encodeURIComponent(getToken()) : "");
    fetch(url).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { cb(null, j); });
      return r.text().then(function (t) { cb(t, null); });
    }).catch(function (e) { cb(null, { error: String(e) }); });
  }

  /* ---------- 个人私有模组空间（按账号隔离，不进广场） ---------- */
  function myList(cb) {
    var tk = getPlayerToken();
    if (!tk) return cb({ ok: false, error: "尚未登录游戏账号，请先在游戏中登录。" });
    api("/api/mymods?token=" + encodeURIComponent(tk), { method: "GET" }, cb);
  }
  function myUpload(meta, cb) {
    var tk = getPlayerToken();
    if (!tk) return cb({ ok: false, error: "尚未登录游戏账号，请先在游戏中登录。" });
    api("/api/mymods", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: tk, id: meta.id, name: meta.name, version: meta.version,
        desc: meta.desc, shared: meta.shared, code: meta.code }) }, cb);
  }
  function myDelete(id, cb) {
    var tk = getPlayerToken();
    api("/api/mymods?id=" + encodeURIComponent(id) + "&token=" + encodeURIComponent(tk), { method: "DELETE" }, cb);
  }
  function myFetchCode(id, owner, cb) {
    var tk = getPlayerToken();
    var url = "/api/mymods/code?id=" + encodeURIComponent(id) + "&token=" + encodeURIComponent(tk) +
      (owner ? "&owner=" + encodeURIComponent(owner) : "");
    fetch(url).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { cb(null, j); });
      return r.text().then(function (t) { cb(t, null); });
    }).catch(function (e) { cb(null, { error: String(e) }); });
  }

  /* ---------- 注入模组列表（安装后在模组选择界面显示） ---------- */
  // 模组列表控件 YTt 每次构造都从模块内常量 x_ 深拷贝一份 entries，
  // 所以往控件实例上 push 只会临时生效、重进界面就没了 —— 必须写回注册表本身。
  function syncRegistry() {
    var reg = W.__fyModRegistry;
    if (!reg || !reg.length) return false;
    var inst = readInstalled();
    Object.keys(inst).forEach(function (id) {
      var e = inst[id], hit = null;
      for (var i = 0; i < reg.length; i++) if (reg[i].id === id) { hit = reg[i]; break; }
      if (!hit) {
        reg.push({ id: id, name: e.name || id,
                   reference: e.version ? "v" + e.version : "本地安装",
                   summary: e.desc || "来自模组广场 / 我的模组（本机安装）",
                   __fyInstalled: true });
      } else if (hit.__fyInstalled) {          // 已装模组改名/改简介后同步
        hit.name = e.name || id;
        if (e.desc) hit.summary = e.desc;
      }
    });
    for (var j = reg.length - 1; j >= 0; j--) {  // 卸载后从列表移除
      if (reg[j].__fyInstalled && !inst[reg[j].id]) reg.splice(j, 1);
    }
    return true;
  }
  // 粗判「创世界 / 选模组」屏：不依赖混淆类名（constructor.name 会随构建变）
  function isWorldCreateScreen(sc) {
    return !!(sc && (sc.modDraft || (sc.modList && sc.modList.entries)));
  }
  function injectInstalledInto(bg) {
    if (!bg) return;
    syncRegistry();
    if (bg.modList && bg.modList.entries) {      // 当前开着模组页：顺手刷新这一份拷贝
      var inst = readInstalled();
      Object.keys(inst).forEach(function (id) {
        var e = inst[id];
        if (!bg.modList.entries.some(function (x) { return x.id === id; })) {
          bg.modList.entries.push({ id: id, name: e.name || id, reference: (e.version ? "v" + e.version : "本地安装"),
                                    summary: e.desc || "来自模组广场 / 我的模组（本机安装）" });
        }
        if (bg.modList.flags && !(id in bg.modList.flags)) bg.modList.flags[id] = false;
        if (bg.modDraft && bg.modDraft.enabled && !(id in bg.modDraft.enabled)) bg.modDraft.enabled[id] = false;
        if (!loaded[id]) loadScript(id, e.code);
      });
      return;
    }
    if (bg.modDraft && bg.modDraft.enabled) {
      Object.keys(readInstalled()).forEach(function (id) {
        if (!(id in bg.modDraft.enabled)) bg.modDraft.enabled[id] = false;
      });
    }
  }
  var loaded = {};
  function loadScript(id, inlineCode) {
    if (loaded[id]) return;
    loaded[id] = true;
    if (inlineCode) {
      try { (new Function(inlineCode))(); } catch (e) { console.warn("[fyMods] 运行模组 " + id + " 失败:", e); }
    } else {
      var s = D.createElement("script");
      s.src = "./assets/mods/" + encodeURIComponent(id) + ".js";
      s.onerror = function () { console.warn("[fyMods] 模组脚本加载失败:", id); };
      (D.head || D.body).appendChild(s);
    }
  }
  function loadAllInstalled() {
    var inst = readInstalled();
    Object.keys(inst).forEach(function (id) { loadScript(id, inst[id].code); });
  }

  /* ---------- 入口说明 ---------- */
  // 模组广场入口已迁移到「论坛大厅」顶部工具栏（见 mp-ui.js 的 mpx-head），
  // 不再占用创世界屏的底部按钮行。面板与安装逻辑保持不变。

/* ---------- 全屏原版 UI ---------- */
  var root = null, listBox = null, msgEl = null, sortBy = "hot", query = "", view = "mods", cache = [];
  function build() {
    if (root) return;
    ensureStyle();
    root = D.createElement("div"); root.id = "fymod-root";
    var win = D.createElement("div"); win.className = "fymod-win";
    var title = D.createElement("div"); title.className = "fymod-title";
    title.innerHTML = '<span>模组广场 · 方域纪元</span><span class="sp"></span>' +
      '<button class="fymod-btn" data-act="view" data-v="mods">模组市场</button>' +
      '<button class="fymod-btn" id="fymod-my-btn" data-act="view" data-v="mine">我的模组</button>' +
      '<button class="fymod-btn" id="fymod-admin-btn" data-act="view" data-v="admin">审核管理</button>' +
      '<button class="fymod-btn" data-act="close">×</button>';
    var bar = D.createElement("div"); bar.className = "fymod-bar";
    bar.innerHTML = '<input class="fymod-search" id="fymod-q" placeholder="搜索模组名称 / 作者 / 简介">' +
      '<button class="fymod-btn" data-act="sort" data-s="hot">最热</button>' +
      '<button class="fymod-btn" data-act="sort" data-s="new">最新</button>' +
      '<button class="fymod-btn" data-act="refresh">刷新</button>';
    listBox = D.createElement("div"); listBox.className = "fymod-list";
    var foot = D.createElement("div"); foot.className = "fymod-foot";
    foot.innerHTML = '<span class="fymod-hint">模组广场全服共享；安装后到模组列表勾选启用。已安装模组保存在本机。</span>' +
      '<span class="fymod-msg" id="fymod-msg"></span>';
    win.appendChild(title); win.appendChild(bar); win.appendChild(listBox); win.appendChild(foot);
    root.appendChild(win); D.body.appendChild(root);
    msgEl = $("#fymod-msg");

    root.addEventListener("click", function (e) {
      if (e.target === root) { close(); return; }
      var b = e.target.closest("button[data-act]"); if (!b) return;
      var act = b.dataset.act;
      if (act === "close") close();
      else if (act === "sort") { sortBy = b.dataset.s; render(); }
      else if (act === "refresh") refresh();
      else if (act === "view") { view = b.dataset.v; refresh(); }
      else if (act === "install") installMod(b.dataset.id);
      else if (act === "installed") toggleInstalled(b.dataset.id);
      else if (act === "approve" || act === "reject") doReview(b.dataset.id, act);
      else if (act === "del") doDelete(b.dataset.id);
      else if (act === "my-add") showUploadDialog();
      else if (act === "my-install") myInstall(b.dataset.id, b.dataset.owner);
      else if (act === "my-del") myRemove(b.dataset.id);
      else if (act === "my-share") myToggleShare(b.dataset.id, b.dataset.cur);
      else if (act === "my-upload-do") doMyUpload();
      else if (act === "my-upload-cancel") hideUploadDialog();
    });
    var q = $("#fymod-q");
    if (q) q.addEventListener("input", function () { query = q.value.toLowerCase(); render(); });
  }
  function msg(t, err) { if (msgEl) { msgEl.textContent = t || ""; msgEl.className = "fymod-msg" + (err ? " err" : ""); } }
  function open() { build(); if (root) { root.classList.add("open"); refresh(); } }
  function close() { if (root) root.classList.remove("open"); }
  function refresh() {
    if (!build) return;
    var ab = $("#fymod-admin-btn"), mb = $("#fymod-my-btn");
    if (ab) ab.classList.toggle("on", view === "admin");
    if (mb) mb.classList.toggle("on", view === "mine");
    if (view === "admin") {
      if (!getToken()) { listBox.innerHTML = '<div class="fymod-empty">请在下方填入管理员 token 后审核。<br>（token 存本机 localStorage["fy.token"]）</div>'; return; }
      listPending(function (r) { cache = r.pending || []; renderAdmin(); });
    } else if (view === "mine") {
      var foot = $(".fymod-foot");
      if (foot && !$("#fymod-add-btn")) {
        var add = D.createElement("button"); add.id = "fymod-add-btn"; add.className = "fymod-btn primary";
        add.dataset.act = "my-add"; add.textContent = "+ 上传我的模组"; foot.insertBefore(add, foot.firstChild);
      }
      myList(function (r) {
        if (!r.ok) { listBox.innerHTML = '<div class="fymod-empty">' + esc(r.error || "读取失败") + '</div>'; return; }
        cache = r.mods || []; renderMine(r.account);
      });
    } else {
      listMods(function (r) { cache = r.mods || []; render(); });
    }
  }
  function filtered() {
    var arr = cache.slice();
    if (query) arr = arr.filter(function (m) {
      return ((m.name || "") + " " + (m.author || "") + " " + (m.desc || "")).toLowerCase().indexOf(query) >= 0; });
    if (sortBy === "hot") arr.sort(function (a, b) { return (b.downloads || 0) - (a.downloads || 0); });
    else arr.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    return arr;
  }
  function render() {
    var inst = readInstalled(), arr = filtered();
    if (!arr.length) { listBox.innerHTML = '<div class="fymod-empty">' +
      (query ? '没有匹配的模组。' : '市场还是空的。用「方域纪元-做模组」AI skill 做一个上传吧！') + '</div>'; return; }
    var html = "";
    arr.forEach(function (m) {
      var isInst = !!inst[m.id];
      html += '<div class="fymod-card"><div class="fymod-icon">' + esc((m.name || "?").charAt(0)) + '</div>' +
        '<div class="fymod-info"><div class="fymod-name">' + esc(m.name) +
        ' <span class="fymod-badge">' + esc(m.version || "1.0.0") + '</span></div>' +
        '<div class="fymod-meta">id=' + esc(m.id) + ' · by ' + esc(m.author || "anonymous") +
        ' · ' + (m.downloads || 0) + ' 次安装 · ' + (m.size || 0) + 'B</div>' +
        '<div class="fymod-desc">' + esc(m.desc || "（无简介）") + '</div></div>' +
        '<div class="fymod-actions">' +
        (isInst ? '<button class="fymod-btn on" data-act="installed" data-id="' + esc(m.id) + '">已安装</button>'
                : '<button class="fymod-btn primary" data-act="install" data-id="' + esc(m.id) + '">安装</button>') +
        '</div></div>';
    });
    listBox.innerHTML = html;
  }
  function renderAdmin() {
    if (!cache.length) { listBox.innerHTML = '<div class="fymod-empty">没有待审核的模组。</div>'; return; }
    var html = "";
    cache.forEach(function (m) {
      html += '<div class="fymod-card"><div class="fymod-icon">?</div><div class="fymod-info">' +
        '<div class="fymod-name">' + esc(m.name) + ' <span class="fymod-badge pending">待审核</span></div>' +
        '<div class="fymod-meta">id=' + esc(m.id) + ' · by ' + esc(m.author) + ' · ' + (m.size || 0) + 'B</div>' +
        '<div class="fymod-desc">' + esc(m.desc) + '</div></div>' +
        '<div class="fymod-actions">' +
        '<button class="fymod-btn primary" data-act="approve" data-id="' + esc(m.id) + '">通过</button>' +
        '<button class="fymod-btn warn" data-act="reject" data-id="' + esc(m.id) + '">拒绝</button>' +
        '<button class="fymod-btn" data-act="del" data-id="' + esc(m.id) + '">删除</button>' +
        '</div></div>';
    });
    listBox.innerHTML = html;
  }

  /* ---------- 安装 / 审核 ---------- */
  function installMod(id) {
    msg("正在安装 " + id + " …");
    fetchCode(id, function (code, err) {
      if (err || !code) { msg("安装失败：" + ((err && err.error) || "无源码"), true); return; }
      var meta = cache.find(function (m) { return m.id === id; }) || {};
      var inst = readInstalled();
      inst[id] = { code: code, name: meta.name || id, version: meta.version || "1.0.0",
                   desc: meta.desc || "", author: meta.author || "", at: Date.now() };
      writeInstalled(inst);
      loaded[id] = false; loadScript(id, code);
      syncRegistry();                       // 写回注册表：重进模组列表也在
      var sc = W.__game && W.__game.screen;
      if (isWorldCreateScreen(sc)) injectInstalledInto(sc);
      msg("已安装 " + id + "，请到模组列表勾选启用", false);
      render();
    });
  }
  function toggleInstalled(id) {
    if (!confirm("卸载本地模组 " + id + "？")) return;
    var inst = readInstalled(); delete inst[id]; writeInstalled(inst);
    syncRegistry();                        // 立即从模组列表注册表里摘掉
    if (loaded[id]) { delete loaded[id]; }
    msg("已卸载 " + id + "（已从模组列表移除）");
    render();
  }
  function doReview(id, action) {
    msg("审核中…");
    reviewMod(id, action, function (r) {
      if (r.ok) { msg("已" + (action === "approve" ? "通过" : "拒绝") + "：" + id); refresh(); }
      else msg(r.error || "审核失败", true);
    });
  }
  function doDelete(id) {
    if (!confirm("删除模组 " + id + "？")) return;
    deleteMod(id, function (r) { if (r.ok) { msg("已删除 " + id); refresh(); } else msg(r.error || "删除失败", true); });
  }

  /* ---------- 个人私有模组：渲染 / 上传 / 安装 / 分享 ---------- */
  function renderMine(account) {
    if (!cache.length) {
      listBox.innerHTML = '<div class="fymod-empty">你还没有自己的模组。<br>点上方「+ 上传我的模组」，把写好的 JS 存到账号私有空间。<br>（只有你能看到；开启分享后同房间玩家可加载）</div>';
      return;
    }
    var inst = readInstalled(), html = "";
    html += '<div class="fymod-empty" style="padding:8px 10px;text-align:left;color:#8ec">账号 ' +
      esc(account ? (account.username || account.code) : "我") + ' · 私有空间（不进广场）</div>';
    cache.forEach(function (m) {
      var key = m.id; // 用真实 mod id，保证 requiredMod 门控与模组列表 flag 一致
      var isInst = !!inst[key];
      html += '<div class="fymod-card"><div class="fymod-icon">' + esc((m.name || "?").charAt(0)) + '</div>' +
        '<div class="fymod-info"><div class="fymod-name">' + esc(m.name) +
        ' <span class="fymod-badge">' + esc(m.version || "1.0.0") + '</span>' +
        (m.shared ? ' <span class="fymod-badge">已分享</span>' : '') + '</div>' +
        '<div class="fymod-meta">id=' + esc(m.id) + ' · ' + new Date(m.updatedAt || 0).toLocaleString() + '</div>' +
        '<div class="fymod-desc">' + esc(m.desc || "（无简介）") + '</div></div>' +
        '<div class="fymod-actions">' +
        '<button class="fymod-btn ' + (isInst ? "on" : "primary") + '" data-act="my-install" data-id="' + esc(m.id) + '"' +
        (account ? ' data-owner="' + esc(account.code) + '"' : '') + '>' + (isInst ? "已装" : "安装") + '</button>' +
        '<button class="fymod-btn" data-act="my-share" data-id="' + esc(m.id) + '" data-cur="' + (m.shared ? "1" : "0") + '">' + (m.shared ? "取消分享" : "分享") + '</button>' +
        '<button class="fymod-btn warn" data-act="my-del" data-id="' + esc(m.id) + '">删除</button>' +
        '</div></div>';
    });
    listBox.innerHTML = html;
  }
  function myInstall(id, owner) {
    msg("正在加载 " + id + " …");
    myFetchCode(id, owner, function (code, err) {
      if (err || !code) { msg("加载失败：" + ((err && err.error) || "无源码"), true); return; }
      var meta = cache.find(function (m) { return m.id === id; }) || {};
      var inst = readInstalled();
      var key = id; // 真实 mod id：模组列表 flag / requiredMod 门控都按它
      inst[key] = { code: code, name: meta.name || id, version: meta.version || "1.0.0",
                    desc: meta.desc || "", src: "mine:" + (owner || "me") };
      writeInstalled(inst);
      loaded[key] = false; loadScript(key, code);
      syncRegistry();
      var sc = W.__game && W.__game.screen;
      if (isWorldCreateScreen(sc)) injectInstalledInto(sc);
      msg("已安装 " + id + "，到模组列表勾选启用", false);
      refresh();
    });
  }
  function myRemove(id) {
    if (!confirm("删除私有模组 " + id + "？（同时从本机卸载）")) return;
    myDelete(id, function (r) {
      if (!r.ok) { msg(r.error || "删除失败", true); return; }
      myList(function (rr) {
        var inst = readInstalled(); delete inst[id]; writeInstalled(inst);
        msg("已删除 " + id); refresh();
      });
    });
  }
  function myToggleShare(id, cur) {
    myUploadMeta(id, cur === "1" ? false : true, function (r) {
      if (!r.ok) { msg(r.error || "操作失败", true); return; }
      msg(r.shared ? "已开启分享（同房间玩家可加载）" : "已取消分享"); refresh();
    });
  }
  /* 只改分享标志：先取回源码再重传 */
  function myUploadMeta(id, shared, cb) {
    myFetchCode(id, null, function (code, err) {
      if (err || !code) return cb({ ok: false, error: "取回源码失败" });
      var tk = getPlayerToken();
      api("/api/mymods", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: tk, id: id, name: id, version: "1.0.0", shared: shared, code: code }) }, cb);
    });
  }
  function showUploadDialog() {
    hideUploadDialog();
    var d = D.createElement("div"); d.id = "fymod-upload"; d.className = "fymod-win";
    d.style.cssText = "position:fixed;inset:6% 12%;z-index:470;border:2px solid #123d1f;box-shadow:0 8px 40px #000";
    d.innerHTML = '<div class="fymod-title"><span>上传我的模组</span><span class="sp"></span>' +
      '<button class="fymod-btn" data-act="my-upload-cancel">×</button></div>' +
      '<div style="padding:10px;font-size:12px;color:#ddd;display:flex;flex-direction:column;gap:8px">' +
      '<label>id（英文/数字/-/_）：<input id="mu-id" class="fymod-search" placeholder="my_awesome_mod"></label>' +
      '<label>名称：<input id="mu-name" class="fymod-search" placeholder="我的模组"></label>' +
      '<label>版本：<input id="mu-ver" class="fymod-search" value="1.0.0"></label>' +
      '<label>简介：<input id="mu-desc" class="fymod-search" placeholder="一句话介绍"></label>' +
      '<label><input type="checkbox" id="mu-share"> 分享给同房间玩家</label>' +
      '<label style="flex:1;display:flex;flex-direction:column">JS 源码：<textarea id="mu-code" style="flex:1;min-height:180px;background:#111;color:#9fe08f;border:2px solid #123d1f;font-family:monospace;font-size:12px"></textarea></label>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      '<button class="fymod-btn" data-act="my-upload-cancel">取消</button>' +
      '<button class="fymod-btn primary" data-act="my-upload-do">上传</button></div></div>';
    D.body.appendChild(d);
  }
  function hideUploadDialog() { var d = $("#fymod-upload"); if (d) d.remove(); }
  function doMyUpload() {
    var id = ($("#mu-id") || {}).value || "";
    var meta = {
      id: id, name: ($("#mu-name") || {}).value || "", version: ($("#mu-ver") || {}).value || "1.0.0",
      desc: ($("#mu-desc") || {}).value || "", shared: !!($("#mu-share") && $("#mu-share").checked),
      code: ($("#mu-code") || {}).value || "",
    };
    if (!meta.id.trim()) { msg("请填写 id", true); return; }
    if (!meta.code.trim()) { msg("请填写 JS 源码", true); return; }
    msg("上传中…");
    myUpload(meta, function (r) {
      if (!r.ok) { msg(r.error || "上传失败", true); return; }
      hideUploadDialog(); msg("已上传 " + r.id + "（私有，到「我的模组」安装）"); refresh();
    });
  }

  /* ---------- token 输入（审核用） ---------- */
  function ensureTokenInput() {
    var foot = $(".fymod-foot"); if (!foot || $("#fymod-token")) return;
    var inp = D.createElement("input"); inp.id = "fymod-token"; inp.className = "fymod-search";
    inp.placeholder = "管理员 token（审核用）"; inp.style.maxWidth = "180px"; inp.value = getToken();
    inp.addEventListener("change", function () { setToken(inp.value.trim()); refresh(); });
    foot.insertBefore(inp, foot.firstChild);
  }

  // 启动：加载已安装模组
  function boot() {
    if (W.__game) { syncRegistry(); loadAllInstalled(); ensureTokenInput(); }
    else setTimeout(boot, 500);
  }
  boot();
  // 面板首次打开时补 token 输入框
  var _open = open;
  open = function () { _open(); setTimeout(ensureTokenInput, 0); };

  W.__fyMods = {
    open: open, close: close, refresh: refresh,
    list: listMods, pending: listPending, review: reviewMod, remove: deleteMod, fetchCode: fetchCode,
    installed: readInstalled, install: installMod, injectInto: injectInstalledInto,
    setToken: setToken,
    get view() { return view; }, get cache() { return cache; },
    get open_() { return !!(root && root.classList.contains("open")); }
  };
})();
