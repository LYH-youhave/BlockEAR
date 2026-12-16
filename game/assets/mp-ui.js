/* 论坛大厅 + 加入审批 + 房间招募（纯前端，配合 /api/forum） */
(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function game() { return window.__game; }

  /* ---------------- 通用小提示 ---------------- */
  var tipEl = null, tipTimer = 0;
  function tip(text) {
    if (!tipEl) {
      tipEl = el("div", "", "");
      tipEl.id = "mpx-tip";
      // z-index 必须高于全屏界面（#mpx-jr / #ttut 均为 200），
      // 否则在独立界面里点「复制」后的提示会被界面本体盖住，看不到反馈
      tipEl.style.cssText = "position:fixed;left:50%;bottom:9%;transform:translateX(-50%);z-index:300;font-family:'Game CJK',monospace;font-size:13px;color:#fff;background:rgba(0,0,0,.78);border:2px solid #000;padding:8px 14px;text-shadow:2px 2px #202020;display:none;max-width:80vw;text-align:center";
      document.body.appendChild(tipEl);
    }
    tipEl.textContent = text;
    tipEl.style.display = "block";
    clearTimeout(tipTimer);
    tipTimer = setTimeout(function () { tipEl.style.display = "none"; }, 2600);
  }

  function storedName() {
    try { return localStorage.getItem("mpx-name") || ""; } catch (e) { return ""; }
  }
  function defaultName() {
    var g = game();
    return storedName() || (g && (g.playerName || (g.player && g.player.profileName))) || "";
  }

  /* ---------------- 加入审批 ---------------- */
  var askBox = null, pending = null, askTimer = 0, askNameEl = null;

  function ensureAsk() {
    if (askBox) return askBox;
    askBox = el("div", "");
    askBox.id = "mpx-ask";
    askBox.innerHTML =
      '<div class="t">加入申请</div>' +
      '<div class="n" id="mpx-ask-name"></div>' +
      '<div class="b"><button class="mpx-btn primary" id="mpx-ask-ok">同意 (Y)</button>' +
      '<button class="mpx-btn danger" id="mpx-ask-no">拒绝 (N)</button></div>' +
      '<div class="hint">按 Y 同意 / N 拒绝</div>';
    document.body.appendChild(askBox);
    askNameEl = $("#mpx-ask-name", askBox);
    $("#mpx-ask-ok", askBox).addEventListener("click", function () { decide(true); });
    $("#mpx-ask-no", askBox).addEventListener("click", function () { decide(false); });
    return askBox;
  }

  function hideAsk() {
    if (askBox) askBox.classList.remove("show");
    clearTimeout(askTimer);
  }

  window.__mpAskApprove = function (session, name) {
    ensureAsk();
    if (window.__mpAutoApprove) { // 自动化测试用
      session.__apOK = true; session.__apWait = false;
      try { session.hello.apply(session, session.__apArgs || []); } catch (e) {}
      return;
    }
    pending = { session: session, name: String(name || "玩家") };
    askNameEl.textContent = pending.name + " 想加入你的房间";
    askBox.classList.add("show");
    clearTimeout(askTimer);
    askTimer = setTimeout(function () {
      if (pending) { tip("超时未处理，已自动拒绝"); decide(false); }
    }, 45000);
  };

  function decide(ok) {
    if (!pending) return;
    var p = pending;
    pending = null;
    hideAsk();
    var s = p.session;
    if (!s) return;
    if (ok) {
      s.__apOK = true;
      s.__apWait = false;
      try { s.hello.apply(s, s.__apArgs || []); } catch (e) {}
      tip("已同意 " + p.name + " 加入");
    } else {
      try { s.disconnect("房主拒绝了你的加入申请"); } catch (e) {}
      tip("已拒绝 " + p.name);
    }
  }

  document.addEventListener("keydown", function (e) {
    if (!pending) return;
    var t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    var k = (e.key || "").toLowerCase();
    if (k === "y") { e.preventDefault(); decide(true); }
    else if (k === "n") { e.preventDefault(); decide(false); }
  }, true);

  /* ---------------- 论坛面板 ---------------- */
  var panel = null, listEl = null, nameInput = null, textArea = null, errEl = null, okEl = null;
  var msgs = [], since = 0, pollTimer = 0, recruitMode = false;

  function timeStr(ts) {
    var d = new Date(ts);
    function p(n) { return n < 10 ? "0" + n : "" + n; }
    return p(d.getHours()) + ":" + p(d.getMinutes());
  }

  function ensurePanel() {
    if (panel) return panel;
    panel = el("div", "");
    panel.id = "mpx-panel";
    panel.innerHTML =
      '<div class="mpx-win">' +
      '  <div class="mpx-head">' +
      '    <button class="mpx-btn" id="mpx-close">← 返回主界面</button>' +
      '    <h3>论坛大厅</h3>' +
      '    <span class="mpx-tip" id="mpx-tip">聊天 · 房间招募（内容经智能审核）</span>' +
      '    <span class="spacer"></span><button class="mpx-btn" id="mpx-mods" title="打开模组广场">模组广场</button><span class="mpx-live" id="mpx-live">● 在线</span>' +
      '  </div>' +
      '  <div class="mpx-body">' +
      '    <div class="mpx-list" id="mpx-list"></div>' +
      '    <div class="mpx-form">' +
      '      <div class="line"><input class="name" id="mpx-name" type="text" maxlength="16" placeholder="昵称（2-16 位中英文/数字）">' +
      '        <span id="mpx-hint" class="mpx-hint-inline"></span>' +
      '        <span class="spacer"></span>' +
      '        <span class="mpx-count" id="mpx-count"></span></div>' +
      '      <div class="line"><textarea id="mpx-text" maxlength="160" placeholder="说点什么…（Enter 发送，Shift+Enter 换行）"></textarea>' +
      '        <button class="mpx-btn" id="mpx-send">发送聊天</button>' +
      '        <button class="mpx-btn primary" id="mpx-recruit">发布招募</button></div>' +
      '      <div class="line"><span class="err" id="mpx-err"></span></div>' +
      '    </div>' +
      '  </div>' +
      '</div>';
    document.body.appendChild(panel);
    listEl = $("#mpx-list", panel);
    nameInput = $("#mpx-name", panel);
    textArea = $("#mpx-text", panel);
    errEl = $("#mpx-err", panel);
    // 游戏在 window 上会 preventDefault 掉所有字母/空格键（只放行打了此标记的输入框），
    // 不加这个标记用户在论坛里根本打不出字。
    nameInput.setAttribute("data-gui-keyboard", "1");
    textArea.setAttribute("data-gui-keyboard", "1");

    $("#mpx-close", panel).addEventListener("click", closePanel);
    /* 模组广场入口：挂在论坛大厅顶部工具栏，点击打开全屏模组面板（fy-mods.js 提供） */
    var modsBtn = $("#mpx-mods", panel);
    if (modsBtn) modsBtn.addEventListener("click", function () {
      try { if (window.__fyMods && typeof window.__fyMods.open === "function") window.__fyMods.open(); } catch (e) {}
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && panel.classList.contains("open")) { e.preventDefault(); closePanel(); }
    });
    panel.addEventListener("mousedown", function (e) { if (e.target === panel) closePanel(); });
    $("#mpx-send", panel).addEventListener("click", function () { send("chat"); });
    $("#mpx-recruit", panel).addEventListener("click", function () { send("recruit"); });
    textArea.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send("chat"); }
    });
    var countEl = $("#mpx-count", panel);
    function syncCount() { if (countEl) countEl.textContent = textArea.value.length + " / 160"; }
    textArea.addEventListener("input", syncCount);
    syncCount();
    window.__mpxSyncCount = syncCount;
    return panel;
  }

  function render() {
    if (!listEl) return;
    var atBottom = listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 24;
    listEl.innerHTML = "";
    if (!msgs.length) {
      listEl.appendChild(el("div", "mpx-msg auto", "还没有人发言，来打个招呼吧～"));
    }
    msgs.forEach(function (m) {
      if (m.kind === "recruit") {
        var card = el("div", "mpx-card");
        var row = el("div", "row");
        var code = el("span", "code", m.code || "");
        var btn = el("button", "mpx-btn primary", "加入房间");
        btn.addEventListener("click", function () { joinRoom(m.code); });
        var copy = el("button", "mpx-btn", "复制邀请码");
        copy.addEventListener("click", function () {
          navigator.clipboard && navigator.clipboard.writeText(m.code).then(function () { tip("已复制 " + m.code); }, function () { tip(m.code); });
        });
        row.appendChild(code); row.appendChild(btn); row.appendChild(copy);
        card.innerHTML = '<div><span class="ttl">房间招募</span> <span class="who">' + esc(m.name) + '</span>' +
          '<span class="time">' + timeStr(m.ts) + '</span></div>' +
          '<div>' + esc(m.text) + '</div>' +
          '<div class="meta">' + (m.world ? "世界：" + esc(m.world) + " · " : "") + "点“加入房间”直接进</div>";
        card.appendChild(row);
        listEl.appendChild(card);
      } else {
        var d = el("div", "mpx-msg");
        d.innerHTML = '<span class="who">' + esc(m.name) + '</span>' + esc(m.text) +
          '<span class="time">' + timeStr(m.ts) + '</span>';
        listEl.appendChild(d);
      }
    });
    if (atBottom) listEl.scrollTop = listEl.scrollHeight;
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function setErr(msg, ok) {
    if (!errEl) return;
    errEl.textContent = msg || "";
    errEl.className = ok ? "ok" : "err";
  }

  function load() {
    fetch("/api/forum?since=" + since, { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.ok) return;
        if (j.msgs && j.msgs.length) {
          j.msgs.forEach(function (m) { if (!msgs.some(function (x) { return x.id === m.id; })) msgs.push(m); });
          msgs.sort(function (a, b) { return a.id - b.id; });
          if (msgs.length > 200) msgs = msgs.slice(-200);
          since = msgs[msgs.length - 1].id;
          render();
        }
      })
      .catch(function () {});
  }

  function openPanel(recruit) {
    ensurePanel();
    var fresh = !panel.classList.contains("open");
    recruitMode = !!recruit;
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    panel.classList.add("open");
    // 只有首次打开才填默认昵称，避免重复触发把用户清空/输入的内容覆盖掉
    if (fresh && !nameInput.value) nameInput.value = defaultName();
    var g = game();
    var code = g && g.lanShare && g.lanShare.code;
    var hint = $("#mpx-hint", panel);
    if (recruit) {
      hint.textContent = code ? "招募将附带邀请码 " + code : "当前未开房，无法发布招募";
      textArea.placeholder = "介绍一下你的房间，例如：生存开荒，来人一起挖矿";
      textArea.focus();
    } else {
      hint.textContent = code ? "你在开房（" + code + "），可发布招募" : "";
      textArea.placeholder = "说点什么…（Shift+Enter 换行）";
      // 电脑端 pointer lock 下用户点击输入框的那一下可能被 canvas 吞掉，
      // 主动 focus 才能让中文输入法正常唤起（引擎聊天框也是这么做的）。
      try { textArea.focus({ preventScroll: true }); } catch (e) { textArea.focus(); }
    }
    setErr("");
    load();
    clearInterval(pollTimer);
    pollTimer = setInterval(load, 2500);
    render();
  }

  function closePanel() {
    if (!panel) return;
    panel.classList.remove("open");
    clearInterval(pollTimer);
    pollTimer = 0;
  }

  function send(kind) {
    var name = (nameInput.value || "").trim();
    var text = (textArea.value || "").trim();
    var g = game();
    if (!name) { setErr("请先填写昵称"); return; }
    if (!text) { setErr("内容不能为空"); return; }
    var code = "";
    if (kind === "recruit") {
      code = (g && g.lanShare && g.lanShare.code) || "";
      if (!code) { setErr("请先在游戏里开房，再发布招募"); return; }
    }
    try { localStorage.setItem("mpx-name", name); } catch (e) {}

    fetch("/api/forum", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name, kind: kind, text: text, code: code, world: (g && g.meta && g.meta.name) || "" }),
    })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.ok) {
          textArea.value = "";
          setErr(kind === "recruit" ? "招募已发布" : "已发送", true);
          if (j.msg && !msgs.some(function (x) { return x.id === j.msg.id; })) {
            msgs.push(j.msg); since = j.msg.id; render();
          }
          setTimeout(function () { setErr(""); }, 1800);
        } else {
          setErr((j && j.error) || "发送失败");
        }
      })
      .catch(function () { setErr("网络错误，请稍后再试"); });
  }

  function joinRoom(code) {
    var g = game();
    if (!g) return;
    if (g.inWorld || g.client) { tip("请先退出当前世界再通过招募加入"); return; }
    var name = (nameInput && nameInput.value ? nameInput.value : defaultName()).trim();
    if (!name) { tip("请先在论坛面板填写昵称"); return; }
    if (!/^[\w\u4e00-\u9fa5.-]{2,16}$/.test(name)) { tip("游戏昵称需 2-16 位中英文、数字、_ . -"); return; }
    try { localStorage.setItem("mpx-name", name); } catch (e) {}
    closePanel();

    // 复用游戏自己的“多人游戏 → 加入服务器”流程：名称/邀请码已填好，UUID 由游戏自行派生
    var tw = ((g.screen && g.screen.widgets) || []).filter(function (w) { return w.label === "多人游戏"; })[0];
    if (!tw || !tw.onPress) { tip("请在多人游戏界面输入邀请码 " + code); return; }
    try { tw.onPress(); } catch (e) {}
    setTimeout(function () {
      var sc = g.screen;
      if (!sc || !sc.codeBox) { tip("请手动输入邀请码 " + code); return; }
      try {
        if (sc.nameBox) { sc.nameBox.value = name; sc.nameBox.cursor = name.length; if (sc.nameBox.onChange) sc.nameBox.onChange(name); }
        if (sc.codeBox) { sc.codeBox.value = code; sc.codeBox.cursor = code.length; if (sc.codeBox.onChange) sc.codeBox.onChange(code); }
        sc.name = name; sc.code = code;
        if (sc.updateButtons) sc.updateButtons();
      } catch (e) {}
      var btn = ((sc.widgets) || []).filter(function (w) { return w.label && w.label.indexOf("加入") >= 0; })[0];
      if (btn && btn.onPress) btn.onPress();
      else tip("邀请码已填好，请点“加入服务器”");
    }, 450);
  }

  window.__openRecruit = function () {
    var g = game();
    if (!g || !g.lanShare || !g.lanShare.code) { tip("请先在“多人游戏”里开房，再发布招募"); return; }
    openPanel(true);
  };
  window.__openForum = function () { openPanel(false); };

  /* ---------------- 全屏教程（并入网站，系统字体，可滚动） ---------------- */
  var tutBox = null, tutContent = null, tutNav = null, tutCur = null, tutScroll = null;

  function ensureTutorial() {
    if (tutBox) return tutBox;
    tutBox = el("div", "");
    tutBox.id = "ttut";
    tutBox.innerHTML =
      '<div class="ttut-panel">' +
      '  <div class="ttut-bar">' +
      '    <button class="ttut-btn" id="ttut-close">← 返回主界面</button>' +
      '    <span class="ttut-bar-title" id="ttut-title">教程</span>' +
      '    <span class="spacer"></span>' +
      '    <button class="ttut-btn" id="ttut-top" hidden>回到顶部</button>' +
      '  </div>' +
      '  <div class="ttut-host" id="ttut-host"></div>' +
      '</div>';
    document.body.appendChild(tutBox);
    tutContent = $("#ttut-host", tutBox);
    $("#ttut-close", tutBox).addEventListener("click", closeTutorial);
    // Esc 关闭：与「Java 局域网房间」独立界面行为保持一致
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && tutBox && tutBox.classList.contains("open")) {
        e.preventDefault();
        closeTutorial();
      }
    });
    $("#ttut-top", tutBox).addEventListener("click", function () {
      if (tutScroll) tutScroll.scrollTop = 0;
    });
    return tutBox;
  }

  function scrollToAnchor(id) {
    var t = document.getElementById(id);
    if (!t || !tutScroll) return;
    var y = t.getBoundingClientRect().top - tutScroll.getBoundingClientRect().top + tutScroll.scrollTop - 12;
    tutScroll.scrollTop = y;
  }

  function renderTutorialToc() {
    tutNav = $("#ttut-nav", tutBox);
    if (!tutNav) return;
    var links = tutNav.querySelectorAll("a[data-anchor]");
    links.forEach(function (a) {
      a.addEventListener("click", function (ev) {
        ev.preventDefault();
        scrollToAnchor(a.getAttribute("data-anchor"));
      });
    });
    // 滚动高亮当前章节
    tutCur = Array.prototype.map.call(links, function (a) {
      return { a: a, id: a.getAttribute("data-anchor") };
    });
  }

  function syncTutActive() {
    if (!tutCur || !tutScroll) return;
    var top = tutScroll.scrollTop + 24;
    var active = null;
    tutCur.forEach(function (it) {
      var t = document.getElementById(it.id);
      if (!t) return;
      var y = t.getBoundingClientRect().top - tutScroll.getBoundingClientRect().top + tutScroll.scrollTop;
      if (y <= top) active = it;
    });
    tutCur.forEach(function (it) {
      if (it === active) it.a.classList.add("active");
      else it.a.classList.remove("active");
    });
  }

  /* ---------------- 教程选择页 ----------------
   * 顶屏「教程」按钮先进到这里，再选「简洁教程」或「详细教程」：
   *   简洁教程 = 只有文字 + 图片，够用来把「怎样联机」讲清楚；
   *   详细教程 = 原有完整文档（含门面部署、协议细节、排错）。
   * 两者共用同一个全屏容器 #ttut，切换时只换内容与顶栏标题。 */
  var tutMode = "menu";

  function setTutTitle(t) {
    var el = $("#ttut-title", tutBox);
    if (el) el.textContent = t;
    var top = $("#ttut-top", tutBox);
    if (top) top.hidden = (tutMode === "menu");
  }

  /** 教程选择页：两张卡片。 */
  function renderTutorialMenu() {
    ensureTutorial();
    tutMode = "menu";
    if (tutScroll) { tutScroll.removeEventListener("scroll", syncTutActive); tutScroll = null; }
    tutNav = null; tutCur = null;
    tutContent.innerHTML =
      '<div class="tutmenu">' +
      '  <div class="tutmenu-head">选择教程</div>' +
      '  <div class="tutmenu-cards">' +
      '    <button class="tutcard" id="tutcard-simple">' +
      '      <div class="tt">简洁教程</div>' +
      '      <div class="td">只有文字和图片 · 5 分钟看懂怎样联机</div>' +
      '      <div class="tl">图文速览 ›</div>' +
      '    </button>' +
      '    <button class="tutcard" id="tutcard-full">' +
      '      <div class="tt">详细教程</div>' +
      '      <div class="td">完整文档 · 门面部署 / 协议细节 / 排错步骤</div>' +
      '      <div class="tl">完整文档 ›</div>' +
      '    </button>' +
      '  </div>' +
      '  <div class="tutmenu-note">简洁教程讲清「怎么连」，详细教程讲清「为什么能连」。</div>' +
      '</div>';
    $("#tutcard-simple", tutBox).addEventListener("click", openTutorialSimple);
    $("#tutcard-full", tutBox).addEventListener("click", openTutorialFull);
    setTutTitle("教程");
  }

  /** 简洁教程：文字 + 图片。 */
  function openTutorialSimple() {
    ensureTutorial();
    tutMode = "simple";
    var html = (typeof window.__TUTORIAL_SIMPLE_HTML === "string") ? window.__TUTORIAL_SIMPLE_HTML : "";
    if (!html) { html = '<div class="ttut-empty">简洁教程内容加载失败</div>'; }
    tutContent.innerHTML = html;
    // 简洁教程正文即滚动容器（.tsimple 自身 overflow-y:auto）
    tutScroll = tutContent.querySelector(".tsimple") || tutContent;
    setTutTitle("简洁教程 · 怎样联机");
    if (tutScroll) tutScroll.scrollTop = 0;
    tutBox.classList.add("open");
  }

  /** 详细教程：原有完整文档（带左侧目录）。 */
  function openTutorialFull() {
    ensureTutorial();
    tutMode = "full";
    var html = (typeof window.__TUTORIAL_HTML === "string") ? window.__TUTORIAL_HTML : "";
    if (!html) { html = '<div class="ttut-empty">教程内容加载失败</div>'; }
    tutContent.innerHTML = html;
    tutScroll = $("#ttut-content", tutBox);
    tutNav = $("#ttut-nav", tutBox);
    renderTutorialToc();
    if (tutScroll) {
      tutScroll.addEventListener("scroll", syncTutActive);
      syncTutActive();
    }
    setTutTitle("方域纪元 ↔ Java 互联版 互通 · 详细教程");
    tutBox.classList.add("open");
  }

  /** 「更多选项 → 教程」原生按钮入口：打开新手引导 + 联机教程附录的融合全文。 */
  window.__openTutorial = function () {
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    var intro = (typeof window.__TUTORIAL_INTRO_HTML === "string") ? window.__TUTORIAL_INTRO_HTML : "";
    var simple = (typeof window.__TUTORIAL_SIMPLE_HTML === "string") ? window.__TUTORIAL_SIMPLE_HTML : "";
    if (!intro && !simple) {
      /* 内容脚本还没就绪（弱网 defer 未跑完）：动态补一次再打开 */
      var s2 = document.createElement("script");
      s2.src = "./assets/tutorial-intro.js?v=20261212c";
      s2.onload = window.__openTutorial;
      document.head.appendChild(s2);
      return;
    }
    var html = intro;
    if (simple) html += '<div class="fy-tut-divider" id="fy-tut-link-section"><h1>附录 · 怎样联机（图文）</h1></div>' + simple;
    if (!window.__openTutorialHtml) return;
    window.__openTutorialHtml("新手引导", html, function (root) {
      var jump = root.querySelector("#tintro-goto-link");
      var close = root.querySelector("#tintro-close");
      var full = root.querySelector("#tintro-goto-full");
      if (jump) jump.addEventListener("click", function () {
        var sec = root.querySelector("#fy-tut-link-section");
        var sc = root.querySelector(".tsimple") || root;
        if (sec && sc) {
          var y = sec.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 8;
          if (sc.scrollTo) sc.scrollTo({ top: y, behavior: "smooth" }); else sc.scrollTop = y;
        }
      });
      if (close) close.addEventListener("click", function () { var b = document.getElementById("ttut-close"); if (b) b.click(); });
      if (full) full.addEventListener("click", function () { if (window.__openTutorialFull) window.__openTutorialFull(); });
    });
  };
  window.__openTutorialSimple = openTutorialSimple;
  window.__openTutorialFull = openTutorialFull;
  /** 通用入口：用同一个全屏容器显示任意 HTML（标题界面的新手引导等） */
  window.__openTutorialHtml = function (title, html, after) {
    ensureTutorial();
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    tutMode = "intro";
    if (tutScroll) { tutScroll.removeEventListener("scroll", syncTutActive); tutScroll = null; }
    tutNav = null; tutCur = null;
    tutContent.innerHTML = html || '<div class="ttut-empty">内容加载失败</div>';
    tutScroll = tutContent.querySelector(".tsimple") || tutContent;
    setTutTitle(title || "教程");
    if (tutScroll) tutScroll.scrollTop = 0;
    tutBox.classList.add("open");
    if (typeof after === "function") { try { after(tutContent); } catch (e) {} }
  };

  function closeTutorial() {
    if (!tutBox) return;
    tutBox.classList.remove("open");
    // 下次打开回到选择页
    tutMode = "menu";
    if (tutScroll) { tutScroll.removeEventListener("scroll", syncTutActive); tutScroll = null; }
  }

  /* ---------------- 供账号/好友模块复用 ---------------- */
  window.__mpxTip = tip;
  window.__mpxEsc = esc;
  window.__mpJoinRoom = joinRoom;

  /* ---------------- 入口 ---------------- */
  // 入口按钮改为标题屏（主界面）内的「论坛大厅」，与单人游戏/多人游戏同列；
  // 不再挂浮动按钮，避免在其它界面重复出现。
  function mount() {
    var fab = document.getElementById("mpx-fab");
    if (fab) fab.parentNode.removeChild(fab);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();

/* ================= 账号 / 好友 / 邀请 =================
 * 依赖服务端 /api/account 与 /api/friends（server.js → account.js）。
 * 账号完全可选：未登录时所有游戏功能照常可用。
 */
(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function game() { return window.__game; }
  function tip(t) { if (window.__mpxTip) window.__mpxTip(t); }
  function esc(s) { return window.__mpxEsc ? window.__mpxEsc(s) : String(s == null ? "" : s); }
  /* 复制文本（clipboard API + execCommand 降级） */
  function copyText(t) {
    var done = function () { tip("已复制：" + t); };
    function fallback() {
      try {
        var ta = document.createElement("textarea");
        ta.value = t;
        ta.style.position = "fixed"; ta.style.left = "-999px"; ta.style.top = "0";
        document.body.appendChild(ta);
        ta.focus(); ta.select();
        var ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (ok) done(); else tip("复制失败，请手动复制");
      } catch (e) { tip("复制失败，请手动复制"); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).then(done, fallback);
    } else fallback();
  }
  function kb(node) { try { node.setAttribute("data-gui-keyboard", "1"); } catch (e) {} return node; }

  /* ---------- 状态 ---------- */
  var token = "", account = null;
  try { token = localStorage.getItem("mpx-token") || ""; } catch (e) {}
  try { account = JSON.parse(localStorage.getItem("mpx-account") || "null"); } catch (e) {}
  var friends = [];        // [{id,username,code,online,lastChat}]
  var selId = "";          // 当前聊天好友 id
  var unread = {};         // id -> 未读数
  var chatMsgs = [];       // 当前会话消息
  var chatSince = 0;
  var pendingInvites = {}; // msgId -> {from,fromName,code,world,ts,done}
  var friendWs = null, wsTimer = 0, wsTries = 0;
  var pollTimer = 0;
  var acctMode = "login";  // login | register

  function saveSession(t, acc) {
    token = t || ""; account = acc || null;
    try {
      if (token) { localStorage.setItem("mpx-token", token); localStorage.setItem("mpx-account", JSON.stringify(account)); }
      else { localStorage.removeItem("mpx-token"); localStorage.removeItem("mpx-account"); }
    } catch (e) {}
    if (account) syncMpName();
    try { window.__fyAdmin && window.__fyAdmin.onAuth && window.__fyAdmin.onAuth(); } catch (e) {}
    try { window.__fyCommunity && window.__fyCommunity.onAuth && window.__fyCommunity.onAuth(); } catch (e) {}
  }
  /* #7：多人游戏玩家名默认取账号用户名。
   * 引擎加入屏通过 N9t("mc-mp-name")（sessionStorage 优先，再 localStorage）读默认名，
   * 且仅当通过名字正则才采用。这里在登录成功后把账号用户名写入两处存储。 */
  /* 管理员专属标识：作者/管理员编号（与服务端 AUTHOR_CODES 白名单一致）都加黄色星星 */
  var ADMIN_STARS = ["109972", "889697", "632068", "208556"];
  function starSpan(a) {
    return a && ADMIN_STARS.indexOf(String(a.code)) >= 0
      ? ' <span style="color:#ffd700;text-shadow:0 0 6px #ffb300;font-size:1.05em" title="网站作者 · 管理员">★</span>'
      : "";
  }
  var MP_NAME_KEY = "mc-mp-name";
  var MP_NAME_RE = /^[\w\u4e00-\u9fa5.-]{2,16}$/;
  function syncMpName() {
    try {
      var u = account && account.username;
      if (u && MP_NAME_RE.test(u)) {
        localStorage.setItem(MP_NAME_KEY, u);
        try { sessionStorage.setItem(MP_NAME_KEY, u); } catch (e) {}
      }
    } catch (e) {}
  }
  function api(path, opts) {
    opts = opts || {};
    opts.headers = opts.headers || {};
    if (token) opts.headers["x-token"] = token;
    return fetch(path, opts).then(function (r) {
      return r.json().catch(function () {
        // 响应不是 JSON：常见于服务器没有账号 API（旧版部署 / 静态页），
        // 此时请求会被 SPA 回退成 HTML 页面——给出可操作的提示而非技术黑话
        var ct = "";
        try { ct = r.headers.get("content-type") || ""; } catch (e) {}
        if (ct.indexOf("html") >= 0) {
          return { ok: false, error: "当前服务器未提供账号服务（服务端版本过旧或未正确部署），请更新至最新版本" };
        }
        return { ok: false, error: "服务端响应异常" };
      });
    }).then(function (j) {
      if (j && j.ok === false && j.error === "未登录") { saveSession("", null); }
      return j;
    }).catch(function () { return { ok: false, error: "联机服务不可用（需要游戏服务器支持）" }; });
  }
  function timeStr(ts) {
    var d = new Date(ts);
    function p(n) { return n < 10 ? "0" + n : "" + n; }
    return p(d.getHours()) + ":" + p(d.getMinutes());
  }

  /* ---------- 账号面板 ---------- */
  var acctBox = null, acctMsg = null, acctUser = null, acctPass = null, acctSubmit = null;

  function acctFormHTML() {
    return '<div class="mpx-acct-win">' +
      '<h3>账号</h3>' +
      '<div class="mpx-acct-tabs">' +
      '  <button class="mpx-btn sel" id="mpx-acct-tab-login">登录</button>' +
      '  <button class="mpx-btn" id="mpx-acct-tab-reg">注册</button>' +
      '</div>' +
      '<div class="mpx-acct-field">' + kb(el("input", "")).outerHTML.replace("<input", '<input id="mpx-acct-user" type="text" maxlength="16" placeholder="用户名（2-16 位中英文/数字/_ . -）"') + '</div>' +
      '<div class="mpx-acct-field"><input id="mpx-acct-pass" type="password" maxlength="64" placeholder="密码（4-64 位）"></div>' +
      '<div class="mpx-acct-msg" id="mpx-acct-msg"></div>' +
      '<div class="mpx-acct-ops">' +
      '  <button class="mpx-btn primary" id="mpx-acct-submit">登录</button>' +
      '  <button class="mpx-btn" id="mpx-acct-close">取消</button>' +
      '</div>' +
      '<div class="mpx-acct-note">账号是可选的：不登录也能玩单人 / 多人 / 论坛。<br>登录后可使用好友、在线状态与房间邀请。</div>' +
      '</div>';
  }
  function bindAcctForm() {
    acctMsg = $("#mpx-acct-msg", acctBox);
    acctUser = kb($("#mpx-acct-user", acctBox));
    acctPass = kb($("#mpx-acct-pass", acctBox));
    acctSubmit = $("#mpx-acct-submit", acctBox);
    $("#mpx-acct-tab-login", acctBox).addEventListener("click", function () { setAcctMode("login"); });
    $("#mpx-acct-tab-reg", acctBox).addEventListener("click", function () { setAcctMode("register"); });
    $("#mpx-acct-close", acctBox).addEventListener("click", closeAccount);
    acctSubmit.addEventListener("click", submitAccount);
    function enter(e) { if (e.key === "Enter") { e.preventDefault(); submitAccount(); } }
    acctUser.addEventListener("keydown", enter);
    acctPass.addEventListener("keydown", enter);
  }
  /* 重建登录/注册表单：退出登录后恢复面板用（此前会 location.reload 刷新整个游戏） */
  function restoreLoginForm() {
    ensureAccount();
    acctBox.innerHTML = acctFormHTML();
    bindAcctForm();
    setAcctMode(acctMode);
  }
  function ensureAccount() {
    if (acctBox) return acctBox;
    acctBox = el("div", "");
    acctBox.id = "mpx-account";
    acctBox.innerHTML = acctFormHTML();
    document.body.appendChild(acctBox);
    bindAcctForm();
    acctBox.addEventListener("mousedown", function (e) { if (e.target === acctBox) closeAccount(); });
    return acctBox;
  }
  function setAcctMsg(t, ok) {
    if (!acctMsg) return;
    acctMsg.textContent = t || "";
    acctMsg.className = "mpx-acct-msg" + (t ? (ok ? " ok" : " err") : "");
  }
  function setAcctMode(m) {
    acctMode = m;
    var win = $(".mpx-acct-win", acctBox);
    win.querySelectorAll(".mpx-acct-tabs .mpx-btn").forEach(function (b) {
      b.classList.toggle("sel", b.id === (m === "login" ? "mpx-acct-tab-login" : "mpx-acct-tab-reg"));
    });
    acctSubmit.textContent = m === "login" ? "登录" : "注册并登录";
    setAcctMsg("");
  }
  function submitAccount() {
    var u = (acctUser.value || "").trim(), p = acctPass.value || "";
    if (!u) { setAcctMsg("请输入用户名"); return; }
    if (!p) { setAcctMsg("请输入密码"); return; }
    setAcctMsg(acctMode === "login" ? "登录中…" : "注册中…", true);
    api("/api/account/" + acctMode, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: u, password: p }),
    }).then(function (j) {
      if (j && j.ok) {
        saveSession(j.token, j.account);
        acctPass.value = "";
        tip("欢迎，" + j.account.username + (ADMIN_STARS.indexOf(String(j.account.code)) >= 0 ? " ★" : "") + "（编号 " + j.account.code + "）");
        closeAccount();
        connectWs();
        refreshMe(true);
        /*__FY_CODE_PASS_TIP__ 用 B站编号登录的账号，提示尽快改密码 */
        if (j.viaToyCode) setTimeout(function () { showCodePassTip(); }, 400);
      } else {
        setAcctMsg((j && j.error) || "操作失败");
      }
    });
  }
  /*__FY_CODE_PASS_TIP__ 用 B站编号登录后的改密码提示 + 改密码表单（网页端） */
  function showCodePassTip() {
    try {
      var varbox = document.createElement("div");
      varbox.setAttribute("style", "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;padding:18px;font-family:inherit");
      varbox.innerHTML = '<div style="background:#c6c6c6;border:2px solid #000;box-shadow:inset 1px 1px 0 #fff,0 8px 30px rgba(0,0,0,.6);max-width:420px;width:100%;padding:0;color:#202020">' +
        '<div style="padding:9px 14px;background:#6b8f3a;color:#fff;font-weight:bold;border-bottom:2px solid #000">安全提示 · 建议修改密码</div>' +
        '<div style="padding:14px;font-size:13px;line-height:1.7">' +
        '你是用<b>专属编号</b>登录的（B站账号初始没有密码，编号即临时密码）。' +
        '编号好友可见，建议现在设置一个自己的密码，之后用「B站昵称 + 新密码」登录。</div>' +
        '<div style="padding:0 14px 14px;display:flex;gap:8px;flex-wrap:wrap">' +
        '<button class="mpx-btn primary" id="__fy_codepass_now">现在修改</button>' +
        '<button class="mpx-btn" id="__fy_codepass_later">稍后再说</button></div></div>';
      document.body.appendChild(varbox);
      $("#__fy_codepass_now", varbox).onclick = function () { if (varbox.parentNode) varbox.parentNode.removeChild(varbox); showChangePass(); };
      $("#__fy_codepass_later", varbox).onclick = function () { if (varbox.parentNode) varbox.parentNode.removeChild(varbox); };
    } catch (e) {}
  }
  function showChangePass() {
    try {
      var box = document.createElement("div");
      box.setAttribute("style", "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;padding:18px;font-family:inherit");
      box.innerHTML = '<div style="background:#c6c6c6;border:2px solid #000;box-shadow:inset 1px 1px 0 #fff;max-width:420px;width:100%;padding:0;color:#202020">' +
        '<div style="padding:9px 14px;background:#6b8f3a;color:#fff;font-weight:bold;border-bottom:2px solid #000">修改密码</div>' +
        '<div style="padding:14px;font-size:13px">' +
        '<div style="margin-bottom:8px">用户名（可留空沿用当前）：<input id="__fy_cp_user" style="width:100%;box-sizing:border-box;padding:6px;border:2px inset #fff" value="' + esc(account.username) + '"></div>' +
        '<div style="margin-bottom:8px">新密码（4-64 位）：<input id="__fy_cp_pass" type="password" style="width:100%;box-sizing:border-box;padding:6px;border:2px inset #fff"></div>' +
        '<div id="__fy_cp_msg" style="min-height:18px;color:#8a2b1b"></div></div>' +
        '<div style="padding:0 14px 14px;display:flex;gap:8px">' +
        '<button class="mpx-btn primary" id="__fy_cp_ok">确认修改</button>' +
        '<button class="mpx-btn" id="__fy_cp_cancel">取消</button></div></div>';
      document.body.appendChild(box);
      $("#__fy_cp_cancel", box).onclick = function () { if (box.parentNode) box.parentNode.removeChild(box); };
      $("#__fy_cp_ok", box).onclick = function () {
        var u = $("#__fy_cp_user", box).value || "", p = $("#__fy_cp_pass", box).value || "";
        var msg = $("#__fy_cp_msg", box);
        if (p.length < 4 || p.length > 64) { msg.textContent = "密码需 4-64 位"; return; }
        msg.textContent = "提交中…";
        api("/api/account/setpassword", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: u, password: p }) })
          .then(function (j) {
            if (!j || !j.ok) { msg.textContent = (j && j.error) || "修改失败"; return; }
            if (j.account) saveSession(token, j.account);
            msg.textContent = "修改成功！以后用新密码登录。";
            setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 1200);
          }).catch(function () { msg.textContent = "网络异常"; });
      };
    } catch (e) {}
  }

  function renderAccountMe() {
    var win = $(".mpx-acct-win", acctBox);
    win.innerHTML =
      '<h3>账号</h3>' +
      '<div class="mpx-acct-me">' +
      '  <div class="u">' + esc(account.username) + starSpan(account) + '</div>' +
      '  <div class="c">我的编号 <b>' + esc(account.code) + '</b> <button class="mpx-btn mini" id="mpx-acct-copy" title="复制编号">复制</button>（好友可通过编号找到你）</div>' +
      '</div>' +
      '<div class="mpx-acct-ops">' +
      '  <button class="mpx-btn primary" id="mpx-acct-gofr">打开好友面板</button>' +
      /*__FY_CODE_PASS_TIP__*/'  <button class="mpx-btn" id="mpx-acct-chpass">修改密码</button>' +
      '  <button class="mpx-btn danger" id="mpx-acct-logout">退出登录</button>' +
      '</div>' +
      '<div class="mpx-acct-note">存档与进度不受账号影响，退出后仍可正常游玩。</div>';
    $("#mpx-acct-gofr", win).addEventListener("click", function () { closeAccount(); openFriends(); });
    /*__FY_CODE_PASS_TIP__*/
    var chp = $("#mpx-acct-chpass", win);
    if (chp) chp.addEventListener("click", function () { closeAccount(); showChangePass(); });
    $("#mpx-acct-copy", win).addEventListener("click", function () { copyText(account.code); });
    $("#mpx-acct-logout", win).addEventListener("click", function () {
      /* 主动退出：本次会话不再自动用 B站 身份登回去（下次重新进入游戏恢复自动登录） */
      try { sessionStorage.setItem("fy-toy-auto-off", "1"); } catch (e) {}
      api("/api/account/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      saveSession("", null);
      closeWs();
      friends = []; selId = "";
      // 就地恢复登录表单并给出反馈，不再刷新页面（刷新会中断游戏/联机）
      acctMode = "login"; // 退出后回到登录模式（旧代码靠整页刷新重置，此处就地重置）
      restoreLoginForm();
      setAcctMsg("已退出登录", true);
      if (frBox && frBox.classList.contains("open")) renderFriends();
    });
  }
  function openAccount() {
    ensureAccount();
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    if (account) renderAccountMe();
    else {
      // 还原登录/注册表单
      var win = $(".mpx-acct-win", acctBox);
      if (!$("#mpx-acct-user", win)) restoreLoginForm(); // 表单被 me 视图替换过则重建，绝不刷新页面
      setAcctMode(acctMode);
      if (acctUser && !acctUser.value) acctUser.value = "";
      setAcctMsg("");
    }
    acctBox.classList.add("open");
    setTimeout(function () { if (acctUser && account === null) acctUser.focus(); }, 50);
  }
  function closeAccount() { if (acctBox) acctBox.classList.remove("open"); }
  window.__openAccount = openAccount;

  /* ---------- 好友面板 ---------- */
  var frBox = null, frList = null, frResults = null, frMsgs = null, frHead = null, frInput = null, frQ = null, frMe = null, frOnline = null, frCopy = null;

  function ensureFriends() {
    if (frBox) return frBox;
    frBox = el("div", "");
    frBox.id = "mpx-friends";
    frBox.innerHTML =
      '<div class="mpx-fr-head">' +
      '  <button class="mpx-btn" id="mpx-fr-close">← 返回主界面</button>' +
      '  <h3>好友</h3>' +
      '  <span class="mpx-me" id="mpx-fr-me"></span>' +
      '  <button class="mpx-btn mini" id="mpx-fr-copy" title="复制我的编号" style="display:none">复制编号</button>' +
      '  <span class="spacer"></span><span class="mpx-me" id="mpx-fr-online"></span>' +
      '</div>' +
      '<div class="mpx-fr-body">' +
      '  <div class="mpx-fr-side">' +
      '    <div class="mpx-fr-search"><div class="line">' +
           kb(el("input", "")).outerHTML.replace("<input", '<input id="mpx-fr-q" type="text" maxlength="32" placeholder="用户名 / 6 位编号"') +
      '      <button class="mpx-btn" id="mpx-fr-search-btn">搜索</button>' +
      '    </div><div class="mpx-fr-results" id="mpx-fr-results"></div></div>' +
      '    <div class="mpx-fr-reqs" id="mpx-fr-reqs" style="display:none;max-height:150px;overflow-y:auto;border-bottom:2px solid #0e0e0e;background:#263026">' +
      '      <div style="padding:5px 8px;color:#ffd75e;font-size:11px;letter-spacing:1px">收到的好友申请</div>' +
      '      <div id="mpx-fr-reqs-list"></div></div>' +
      '    <div class="mpx-fr-list" id="mpx-fr-list"></div>' +
      '  </div>' +
      '  <div class="mpx-fr-main">' +
      '    <div class="mpx-fr-chat-head" id="mpx-fr-chat-head"></div>' +
      '    <div class="mpx-fr-msgs" id="mpx-fr-msgs"></div>' +
      '    <div class="mpx-fr-form">' +
           kb(el("input", "")).outerHTML.replace("<input", '<input id="mpx-fr-input" type="text" maxlength="500" placeholder="说点什么…（Enter 发送）"') +
      '      <button class="mpx-btn" id="mpx-fr-send">发送</button>' +
      '      <button class="mpx-btn danger" id="mpx-fr-remove">删除好友</button>' +
      '    </div>' +
      '  </div>' +
      '</div>';
    document.body.appendChild(frBox);
    frList = $("#mpx-fr-list", frBox);
    frResults = $("#mpx-fr-results", frBox);
    frMsgs = $("#mpx-fr-msgs", frBox);
    frHead = $("#mpx-fr-chat-head", frBox);
    frInput = kb($("#mpx-fr-input", frBox));
    frQ = kb($("#mpx-fr-q", frBox));
    frMe = $("#mpx-fr-me", frBox);
    frCopy = $("#mpx-fr-copy", frBox);
    if (frCopy) frCopy.addEventListener("click", function () { if (account) copyText(account.code); });
    frOnline = $("#mpx-fr-online", frBox);
    $("#mpx-fr-close", frBox).addEventListener("click", closeFriends);
    $("#mpx-fr-send", frBox).addEventListener("click", sendChat);
    $("#mpx-fr-remove", frBox).addEventListener("click", removeSel);
    $("#mpx-fr-search-btn", frBox).addEventListener("click", doSearch);
    frQ.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); doSearch(); } });
    frInput.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); sendChat(); } });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && frBox.classList.contains("open")) { e.preventDefault(); closeFriends(); }
    });
    return frBox;
  }

  function onlineCount() { var n = 0; friends.forEach(function (f) { if (f.online) n++; }); return n; }

  function openFriends() {
    ensureFriends();
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    if (!account || !token) { renderFriendsLoginHint(); }
    else { refreshMe(true); /*__FY_FRIEND_REQ__*/ loadRequests(); }
    frBox.classList.add("open");
    startPoll();
  }
  function closeFriends() {
    if (!frBox) return;
    frBox.classList.remove("open");
    stopPoll();
  }
  window.__openFriends = openFriends;

  function renderFriendsLoginHint() {
    var main = $(".mpx-fr-main", frBox);
    // 用覆盖层显示登录提示，保留聊天区 DOM（登录后无需重建）
    var old = $(".mpx-fr-login-hint", main);
    if (old) old.parentNode.removeChild(old);
    if (frCopy) frCopy.style.display = "none";
    if (frMe) frMe.innerHTML = "";
    var hint = el("div", "mpx-fr-login-hint",
      '<div>登录账号后即可使用好友功能</div>' +
      '<button class="mpx-btn primary" id="mpx-fr-gologin">去登录 / 注册</button>');
    main.appendChild(hint);
    $("#mpx-fr-gologin", hint).addEventListener("click", function () { closeFriends(); openAccount(); });
    frList.innerHTML = "";
    frResults.innerHTML = "";
  }
  function hideLoginHint() {
    var h = $(".mpx-fr-login-hint", frBox);
    if (h && h.parentNode) h.parentNode.removeChild(h);
  }

  function friendItem(f, opts) {
    opts = opts || {};
    var d = el("div", "mpx-fr-item" + (f.id === selId && !opts.result ? " sel" : ""));
    var dot = el("span", "dot" + (f.online ? " on" : ""));
    var nm = el("span", "nm", esc(f.username));
    d.appendChild(dot); d.appendChild(nm);
    if (opts.result) {
      if (f.isFriend) d.appendChild(el("span", "cd", "已是好友"));
      else {
        var add = el("button", "mpx-btn add primary", "申请");
        add.addEventListener("click", function (ev) {
          ev.stopPropagation();
          add.disabled = true; add.textContent = "已申请";
          /*__FY_FRIEND_REQ__*/ api("/api/friends/request", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: f.code }) })
            .then(function (j) {
              if (j && j.ok) { tip("已向 " + f.username + " 发送好友申请，等待对方同意"); }
              else { add.disabled = false; add.textContent = "申请"; tip((j && j.error) || "申请失败"); }
            }).catch(function () { add.disabled = false; add.textContent = "申请"; tip("申请失败"); });
        });
        d.appendChild(add);
      }
    } else {
      d.appendChild(el("span", "cd", esc(f.code)));
      if (unread[f.id]) d.appendChild(el("span", "badge", String(unread[f.id] > 99 ? "99+" : unread[f.id])));
      d.addEventListener("click", function () { selectFriend(f.id); });
    }
    return d;
  }

  function renderFriends() {
    ensureFriends();
    if (!account || !token) { renderFriendsLoginHint(); return; }
    hideLoginHint();
    if (frMe) frMe.innerHTML = esc(account.username) + starSpan(account) + " · 编号 <b>" + esc(account.code) + "</b>";
    if (frCopy) frCopy.style.display = "";
    if (frOnline) frOnline.textContent = "好友 " + friends.length + " · 在线 " + onlineCount();
    frList.innerHTML = "";
    if (!friends.length) {
      frList.appendChild(el("div", "mpx-fr-empty", "还没有好友。<br>在上方搜索用户名或 6 位编号添加吧。"));
    } else {
      friends.forEach(function (f) { frList.appendChild(friendItem(f)); });
    }
    renderChatHead();
  }

  function renderChatHead() {
    var f = friends.filter(function (x) { return x.id === selId; })[0];
    if (!f) { frHead.innerHTML = '<span class="st">← 从左侧选择好友开始聊天</span>'; return; }
    frHead.innerHTML = '<span>' + esc(f.username) + ' <span class="cd" style="color:#777;font-size:10px">' + esc(f.code) + '</span></span>' +
      '<span class="st' + (f.online ? " on" : "") + '">' + (f.online ? "● 在线" : "○ 离线") + '</span>' +
      '<span class="spacer"></span>';
  }

  function mergeMsgs(list) {
    var seen = {}, out = [];
    list.forEach(function (m) {
      var k = (m.id || "") + "|" + m.from + "|" + (m.text || "") + "|" + m.ts;
      if (seen[k]) return;
      seen[k] = 1;
      out.push(m);
    });
    out.sort(function (a, b) { return (a.ts - b.ts) || (String(a.id) < String(b.id) ? -1 : 1); });
    return out;
  }

  function renderChat() {
    if (!frMsgs) return;
    var f = friends.filter(function (x) { return x.id === selId; })[0];
    if (!f) { frMsgs.innerHTML = ""; return; }
    var atBottom = frMsgs.scrollTop + frMsgs.clientHeight >= frMsgs.scrollHeight - 30;
    frMsgs.innerHTML = "";
    var all = mergeMsgs(chatMsgs);
    if (!all.length) {
      frMsgs.appendChild(el("div", "mpx-fr-empty", "还没有聊天记录，打个招呼吧～"));
    }
    all.forEach(function (m) {
      if (m.kind === "invite" || m.kind === "invite-ok" || m.kind === "invite-no") {
        frMsgs.appendChild(inviteRecord(m, f));
      } else {
        var me = m.from === account.id;
        var d = el("div", "mpx-fr-msg" + (me ? " me" : ""));
        d.innerHTML = '<span class="b">' + esc(m.text) + '</span><span class="t">' + (me ? "我" : esc(f.username)) + " · " + timeStr(m.ts) + "</span>";
        frMsgs.appendChild(d);
      }
    });
    if (atBottom) frMsgs.scrollTop = frMsgs.scrollHeight;
  }

  function inviteRecord(m, f) {
    var d = el("div", "mpx-fr-invite");
    // mine：对 invite 表示“我发的邀请”；对 invite-ok/no 表示“我做的回应”
    var mine = m.from === account.id;
    var head;
    if (m.kind === "invite") {
      head = (mine ? "我邀请 " + esc(f.username) : esc(f.username) + " 邀请我") +
        ' <span class="code">' + esc(m.code || "") + "</span>" +
        (m.world ? " · " + esc(m.world) : "");
    } else {
      head = mine ? "我回应了 " + esc(f.username) + " 的邀请" : esc(f.username) + " 回应了你的邀请";
    }
    var html = '<span class="ttl">房间邀请</span> · ' + head +
      ' <span style="color:#777;font-size:10px">' + timeStr(m.ts) + "</span>";
    var row = el("div", "row");
    if (m.kind === "invite") {
      if (!mine) {
        var pend = pendingInvites[m.id];
        if (pend && !pend.done) {
          var ok = el("button", "mpx-btn primary", "接受");
          ok.addEventListener("click", function () { acceptInvite(pend); });
          var no = el("button", "mpx-btn danger", "拒绝");
          no.addEventListener("click", function () { declineInvite(pend); });
          row.appendChild(ok); row.appendChild(no);
        } else {
          row.appendChild(el("span", "", pend && pend.done === "ok" ? "已接受" : pend && pend.done === "no" ? "已拒绝" : "已失效"));
        }
      } else {
        // 我发的邀请：若已有对方的回应记录（refId 关联），直接显示结果
        var rep = chatMsgs.filter(function (x) {
          return x.refId === m.id && (x.kind === "invite-ok" || x.kind === "invite-no");
        })[0];
        row.appendChild(el("span", "", rep ? (rep.kind === "invite-ok" ? "对方已接受邀请" : "对方已拒绝邀请") : "等待对方回应…"));
      }
    } else if (m.kind === "invite-ok") {
      row.appendChild(el("span", "", mine ? "我已接受邀请" : "对方已接受邀请"));
    } else {
      row.appendChild(el("span", "", mine ? "我已拒绝邀请" : "对方已拒绝邀请"));
    }
    d.innerHTML = html;
    d.appendChild(row);
    return d;
  }

  function selectFriend(id) {
    selId = id;
    unread[id] = 0;
    chatMsgs = []; chatSince = 0;
    renderFriends();
    loadChat(true);
    if (frInput) frInput.focus();
  }

  function loadChat(full) {
    if (!selId) return;
    api("/api/friends/chat?with=" + encodeURIComponent(selId) + (full ? "" : "&since=" + chatSince))
      .then(function (j) {
        if (!j || !j.ok) return;
        if (j.msgs && j.msgs.length) {
          chatMsgs = mergeMsgs(chatMsgs.concat(j.msgs));
          chatSince = Math.max.apply(null, j.msgs.map(function (m) { return m.ts; }).concat([chatSince]));
          // 邀请记录进入待处理表（用于弹窗/按钮态）
          j.msgs.forEach(function (m) {
            if (m.kind === "invite" && m.from !== account.id && !pendingInvites[m.id]) {
              var who = friends.filter(function (x) { return x.id === m.from; })[0];
              pendingInvites[m.id] = { msgId: m.id, from: m.from, fromName: who ? who.username : "好友", code: m.code, world: m.world, ts: m.ts };
            }
          });
        }
        renderChat();
      });
  }

  function sendChat() {
    var text = (frInput.value || "").trim();
    if (!selId) { tip("请先选择好友"); return; }
    if (!text) return;
    api("/api/friends/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to: selId, text: text }) })
      .then(function (j) {
        if (j && j.ok) {
          frInput.value = "";
          chatMsgs.push(j.msg);
          chatSince = Math.max(chatSince, j.msg.ts);
          renderChat();
        } else tip((j && j.error) || "发送失败");
      });
  }

  function removeSel() {
    if (!selId) return;
    var f = friends.filter(function (x) { return x.id === selId; })[0];
    if (!f) return;
    if (!window.confirm("确定删除好友 " + f.username + " ？（聊天记录将保留在服务端）")) return;
    api("/api/friends/remove", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: selId }) })
      .then(function (j) {
        if (j && j.ok) { tip("已删除 " + f.username); selId = ""; chatMsgs = []; refreshMe(true); }
        else tip((j && j.error) || "删除失败");
      });
  }

  /*__FY_FRIEND_REQ__*/ function loadRequests() {
    if (!account || !token) return;
    api("/api/friends/requests").then(function (j) {
      var box = $("#mpx-fr-reqs", frBox), list = $("#mpx-fr-reqs-list", frBox);
      if (!box || !list) return;
      var reqs = (j && j.ok && j.requests) ? j.requests : [];
      if (!reqs.length) { box.style.display = "none"; list.innerHTML = ""; return; }
      box.style.display = "";
      list.innerHTML = "";
      reqs.forEach(function (r) {
        var row = el("div", "mpx-fr-item");
        row.appendChild(el("span", "nm", esc(r.username) + "（" + esc(r.code) + "）"));
        var yes = el("button", "mpx-btn add primary", "同意");
        yes.addEventListener("click", function () { replyReq(r.id, true); });
        var no = el("button", "mpx-btn add", "拒绝");
        no.addEventListener("click", function () { replyReq(r.id, false); });
        row.appendChild(yes); row.appendChild(no);
        list.appendChild(row);
      });
    }).catch(function () {});
  }
  function replyReq(msgId, accept) {
    api("/api/friends/request-reply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ msgId: msgId, accept: accept }) })
      .then(function (j) { if (j && j.ok) { tip(accept ? "已同意好友申请" : "已拒绝"); loadRequests(); if (accept) refreshMe(true); } else tip((j && j.error) || "操作失败"); });
  }

  function doSearch() {
    var q = (frQ.value || "").trim();
    if (!q) { frResults.innerHTML = ""; return; }
    api("/api/friends/search?q=" + encodeURIComponent(q))
      .then(function (j) {
        if (!j || !j.ok) { tip((j && j.error) || "搜索失败"); return; }
        frResults.innerHTML = "";
        if (!j.results.length) frResults.appendChild(el("div", "mpx-fr-empty", "没有匹配的用户"));
        j.results.forEach(function (r) { frResults.appendChild(friendItem(r, { result: true })); });
      });
  }

  function refreshMe(render) {
    api("/api/friends").then(function (j) {
      if (!j || !j.ok) return;
      account = j.account;
      try { localStorage.setItem("mpx-account", JSON.stringify(account)); } catch (e) {}
      friends = j.friends || [];
      if (render) renderFriends();
      else if (frBox && frBox.classList.contains("open")) renderFriends();
      if (selId && !friends.some(function (f) { return f.id === selId; })) { selId = ""; chatMsgs = []; }
    });
  }

  function startPoll() {
    stopPoll();
    pollTimer = setInterval(function () {
      if (!account || !token) return;
      refreshMe(false);
      if (selId) loadChat(false);
    }, 3000);
  }
  function stopPoll() { if (pollTimer) { clearInterval(pollTimer); pollTimer = 0; } }

  /* ---------- 好友长连接（在线状态 + 实时消息） ---------- */
  function wsUrl() {
    var h=window.__FY_RELAY_HOST__||location.host;var p=(window.__FY_RELAY_HOST__||location.protocol === "https:")?"wss:":"ws:";return p + "//" + h + "/__mp?role=friend&token=" + encodeURIComponent(token);
  }
  function connectWs() {
    if (!token) return;
    closeWs();
    try {
      friendWs = new WebSocket(wsUrl());
    } catch (e) { scheduleWs(); return; }
    friendWs.onopen = function () { wsTries = 0; };
    friendWs.onmessage = function (ev) {
      var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      onWs(m);
    };
    friendWs.onclose = function () { friendWs = null; scheduleWs(); };
    friendWs.onerror = function () {};
  }
  function scheduleWs() {
    if (wsTimer || !token) return;
    wsTries++;
    if (wsTries > 30) return;
    wsTimer = setTimeout(function () { wsTimer = 0; connectWs(); }, 3000);
  }
  function closeWs() {
    if (wsTimer) { clearTimeout(wsTimer); wsTimer = 0; }
    if (friendWs) { try { friendWs.onclose = null; friendWs.close(); } catch (e) {} friendWs = null; }
  }

  function onWs(m) {
    if (m.t === "friend-chat") {
      var f = friends.filter(function (x) { return x.id === m.from; })[0];
      var rec = { id: m.id || ("ws" + m.ts + m.from), from: m.from, text: m.text, ts: m.ts };
      if (selId === m.from) { chatMsgs.push(rec); chatSince = Math.max(chatSince, m.ts); renderChat(); }
      else { unread[m.from] = (unread[m.from] || 0) + 1; }
      if (frBox && frBox.classList.contains("open")) renderFriends();
      else tip((f ? f.username : "好友") + " 发来消息");
      return;
    }
    if (m.t === "friend-invite") {
      var inv = { msgId: m.msgId, from: m.from, fromName: m.fromName, code: m.code, world: m.world, ts: m.ts };
      pendingInvites[m.msgId] = inv;
      if (selId === m.from) {
        chatMsgs.push({ id: m.msgId, from: m.from, text: "", kind: "invite", code: m.code, world: m.world, ts: m.ts });
        renderChat();
      } else {
        unread[m.from] = (unread[m.from] || 0) + 1;
      }
      showInvite(inv);
      return;
    }
    if (m.t === "friend-invite-reply") {
      var who = friends.filter(function (x) { return x.id === m.from; })[0];
      tip((who ? who.username : "好友") + (m.accept ? " 接受了你的邀请" : " 拒绝了你的邀请"));
      if (frBox && frBox.classList.contains("open")) loadChat(selId === m.from);
      return;
    }
    if (m.t === "friend-online" || m.t === "friend-offline") {
      friends.forEach(function (f) { if (f.id === m.id) f.online = (m.t === "friend-online"); });
      if (frBox && frBox.classList.contains("open")) renderFriends();
      return;
    }
    /*__FY_FRIEND_REQ__*/ if (m.t === "friend-request") {
      tip((m.fromName || "有人") + " 申请加你好友");
      if (frBox && frBox.classList.contains("open")) loadRequests();
      return;
    }
    if (m.t === "friend-request-reply") {
      tip((m.fromName || "对方") + (m.accept ? " 同意了你的好友申请" : " 拒绝了你的好友申请"));
      if (m.accept) refreshMe(true);
      return;
    }
    if (m.t === "friend-added" || m.t === "friend-removed") { refreshMe(true); return; }
  }

  /* ---------- 邀请弹窗 ---------- */
  var invBox = null, curInv = null;
  function ensureInvite() {
    if (invBox) return invBox;
    invBox = el("div", "");
    invBox.id = "mpx-invite";
    invBox.innerHTML =
      '<div class="t">房间邀请</div>' +
      '<div class="n" id="mpx-invite-name"></div>' +
      '<div>邀请码 <span class="code" id="mpx-invite-code"></span></div>' +
      '<div class="b">' +
      '  <button class="mpx-btn primary" id="mpx-invite-ok">接受</button>' +
      '  <button class="mpx-btn danger" id="mpx-invite-no">拒绝</button>' +
      '</div>' +
      '<div class="hint">也可在好友面板的聊天记录里处理</div>';
    document.body.appendChild(invBox);
    $("#mpx-invite-ok", invBox).addEventListener("click", function () { if (curInv) acceptInvite(curInv); });
    $("#mpx-invite-no", invBox).addEventListener("click", function () { if (curInv) declineInvite(curInv); });
    return invBox;
  }
  function showInvite(inv) {
    ensureInvite();
    curInv = inv;
    $("#mpx-invite-name", invBox).textContent = inv.fromName + " 邀请你加入房间";
    $("#mpx-invite-code", invBox).textContent = inv.code;
    invBox.classList.add("show");
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
  }
  function hideInvite() { if (invBox) invBox.classList.remove("show"); curInv = null; }
  function replyInvite(inv, accept) {
    api("/api/friends/invite-reply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from: inv.from, accept: accept, msgId: inv.msgId || "" }) })
      .then(function (j) {
        if (j && j.ok) { inv.done = accept ? "ok" : "no"; if (selId === inv.from) renderChat(); }
        else tip((j && j.error) || "回应失败");
      });
  }
  function acceptInvite(inv) {
    hideInvite();
    replyInvite(inv, true);
    if (window.__mpJoinRoom) window.__mpJoinRoom(inv.code);
    else tip("邀请码 " + inv.code + "：请在多人游戏 → 加入服务器输入");
  }
  function declineInvite(inv) {
    hideInvite();
    replyInvite(inv, false);
    tip("已拒绝 " + inv.fromName + " 的邀请");
  }

  /* ---------- 暂停菜单：邀请好友对话框 ---------- */
  var idlgBox = null;
  function ensureInviteDlg() {
    if (idlgBox) return idlgBox;
    idlgBox = el("div", "");
    idlgBox.id = "mpx-invite-dlg";
    idlgBox.innerHTML =
      '<div class="mpx-idlg-win">' +
      '  <h3>邀请好友</h3>' +
      '  <div class="sub">房间邀请码 <span class="code" id="mpx-idlg-code"></span> · 仅可邀请在线好友</div>' +
      '  <div class="mpx-idlg-list" id="mpx-idlg-list"></div>' +
      '  <div class="mpx-idlg-msg" id="mpx-idlg-msg"></div>' +
      '  <div class="mpx-acct-ops"><button class="mpx-btn" id="mpx-idlg-close">关闭</button></div>' +
      '</div>';
    document.body.appendChild(idlgBox);
    $("#mpx-idlg-close", idlgBox).addEventListener("click", closeInviteDlg);
    idlgBox.addEventListener("mousedown", function (e) { if (e.target === idlgBox) closeInviteDlg(); });
    return idlgBox;
  }
  function openInviteDlg() {
    ensureInviteDlg();
    var g = game();
    var code = g && g.lanShare && g.lanShare.code;
    if (!code) { tip("请先开房再邀请好友"); return; }
    $("#mpx-idlg-code", idlgBox).textContent = code;
    var msg = $("#mpx-idlg-msg", idlgBox);
    msg.textContent = ""; msg.className = "mpx-idlg-msg";
    var list = $("#mpx-idlg-list", idlgBox);
    if (!account || !token) {
      // 未登录：对话框内给出登录入口，避免只闪一下提示就消失
      list.innerHTML = "";
      var box = el("div", "mpx-idlg-login");
      box.appendChild(el("div", "t", "尚未登录账号"));
      box.appendChild(el("div", "d", "登录后即可把邀请码发送给在线好友"));
      var btn = el("button", "mpx-btn primary", "去登录 / 注册");
      btn.addEventListener("click", function () { closeInviteDlg(); openAccount(); });
      box.appendChild(btn);
      list.appendChild(box);
      idlgBox.classList.add("open");
      try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
      return;
    }
    list.innerHTML = '<div class="mpx-fr-empty">加载中…</div>';
    idlgBox.classList.add("open");
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    refreshMe(false);
    setTimeout(function () {
      list.innerHTML = "";
      var on = friends.filter(function (f) { return f.online; });
      if (!on.length) {
        list.appendChild(el("div", "mpx-fr-empty", "当前没有在线好友。<br>让好友也登录游戏并打开好友面板吧。"));
        return;
      }
      on.forEach(function (f) {
        var d = el("div", "mpx-fr-item");
        d.appendChild(el("span", "dot on"));
        d.appendChild(el("span", "nm", esc(f.username) + " " + esc(f.code)));
        var btn = el("button", "mpx-btn primary add", "邀请");
        btn.addEventListener("click", function () {
          btn.disabled = true; btn.textContent = "已邀请";
          api("/api/friends/invite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to: f.id, code: code, world: (g.meta && g.meta.name) || "" }) })
            .then(function (j) {
              if (j && j.ok) { msg.textContent = "已邀请 " + f.username + "，等待回应…"; msg.className = "mpx-idlg-msg"; }
              else { msg.textContent = (j && j.error) || "邀请失败"; msg.className = "mpx-idlg-msg err"; btn.disabled = false; btn.textContent = "邀请"; }
            });
        });
        d.appendChild(btn);
        list.appendChild(d);
      });
    }, 350);
  }
  function closeInviteDlg() { if (idlgBox) idlgBox.classList.remove("open"); }
  window.__openInviteFriends = openInviteDlg;

  /* ---------- 启动：恢复会话 ---------- */
  if (token && account) {
    refreshMe(false);
    connectWs();
  }

  /* ===================================================================
   * Java 局域网房间 —— 主界面独立入口 + 独立界面
   *
   * Java 版玩家在单人游戏里「开放到局域网」后，模组会把房间上报到中继服务端
   * （POST /api/rooms/java/register），网页端通过 GET /api/rooms 读到目录。
   *
   * 这里做成**标题屏上的独立按钮 + 独立全屏界面**（与「教程」「论坛大厅」同级），
   * 而不是往「多人游戏」界面里塞浮层：
   *   引擎的「多人游戏」界面把房间列表渲染成**全屏宽**的一列，任何常驻浮层都会
   *   压住列表行右端的「人数 / 加入图标」和顶部的名称·加入码输入框。
   *   独立入口彻底避开了这个问题 —— 主界面本来就没有别的内容会被挡。
   *
   * 关于「加入」：网页端讲的是方块世界自己的协议，不是 MC 协议，无法直接连
   * Java 房间。要让网页端真正进 Java 世界，需要一个**反向门面**（以 MC 客户端
   * 身份连 Java 房间、再把画面转译回网页端）；当前 bridge/javagate.js 只有
   * 正向（MC 服务端）模式。所以这里给出的操作是「复制地址 / 复制邀请码」，
   * 供玩家在 Java 版客户端或直接连接里使用，而不是一个点了没反应的按钮。
   * =================================================================== */
  var jrBox = null, jrListEl = null, jrTimer = 0, jrRooms = [], jrOpen = false;

  function jrApi(path) {
    return fetch(path, { cache: "no-store" }).then(function (r) { return r.json(); });
  }

  function ensureJrBox() {
    if (jrBox) return jrBox;
    jrBox = el("div", "");
    jrBox.id = "mpx-jr";
    jrBox.innerHTML =
      '<div class="mpx-jr-bar">' +
      '  <button class="mpx-jr-btn" id="mpx-jr-back">← 返回主界面</button>' +
      '  <span class="mpx-jr-title">Java 局域网房间</span>' +
      '  <span class="spacer"></span>' +
      '  <button class="mpx-jr-btn" id="mpx-jr-refresh">刷新</button>' +
      '</div>' +
      '<div class="mpx-jr-host" id="mpx-jr-host"></div>';
    document.body.appendChild(jrBox);
    jrListEl = $("#mpx-jr-host", jrBox);
    $("#mpx-jr-back", jrBox).addEventListener("click", closeJrBox);
    $("#mpx-jr-refresh", jrBox).addEventListener("click", function () { loadJrRooms(); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && jrOpen) { e.preventDefault(); closeJrBox(); }
    });
    return jrBox;
  }

  function openJrBox() {
    ensureJrBox();
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    jrBox.classList.add("open");
    jrOpen = true;
    loadJrRooms();
    if (!jrTimer) jrTimer = setInterval(loadJrRooms, 5000);
  }

  function closeJrBox() {
    if (jrBox) jrBox.classList.remove("open");
    jrOpen = false;
    if (jrTimer) { clearInterval(jrTimer); jrTimer = 0; }
  }

  /** 拉取 Java 房间并渲染。 */
  function loadJrRooms() {
    jrApi("/api/rooms").then(function (j) {
      if (!j || !j.ok || !Array.isArray(j.rooms)) return;
      jrRooms = j.rooms.filter(function (r) { return r && r.kind === "java"; });
      renderJrRooms();
    }).catch(function () { /* 网络抖动时保持上一次结果 */ });
  }

  function jrAddr(r) {
    var a = r.addr || "";
    if (a && a.indexOf(":") < 0 && r.port) a = a + ":" + r.port;
    return a;
  }

  function renderJrRooms() {
    if (!jrListEl) return;
    jrListEl.innerHTML = "";

    var intro = el("div", "mpx-jr-intro");
    intro.innerHTML = "Java 版玩家在单人游戏里点「开放到局域网」后，房间会自动出现在这里。" +
      "<br><span class=\"mpx-jr-dim\">当前共 " + jrRooms.length + " 个房间。网页端暂不能直接进入 Java 世界，" +
      "可用下面的地址或邀请码在 Java 版客户端加入。</span>";
    jrListEl.appendChild(intro);

    if (!jrRooms.length) {
      jrListEl.appendChild(el("div", "mpx-jr-empty",
        "暂无 Java 版局域网房间。<br>请确认 Java 端已安装模组、并在游戏中开放到局域网。"));
      return;
    }

    jrRooms.forEach(function (r) {
      var addr = jrAddr(r);
      var card = el("div", "mpx-jr-card");

      var row = el("div", "mpx-jr-row");
      var bAddr = el("button", "mpx-jr-btn", "复制地址");
      bAddr.addEventListener("click", function () {
        if (!addr) { tip("该房间没有可直连地址"); return; }
        copyText(addr);
      });
      var bCode = el("button", "mpx-jr-btn", "复制邀请码");
      bCode.addEventListener("click", function () {
        if (!r.code) { tip("该房间没有邀请码"); return; }
        copyText(r.code);
      });
      row.appendChild(bAddr);
      row.appendChild(bCode);

      card.innerHTML =
        '<div class="ttl">' + esc(r.name || "Java 房间") + '</div>' +
        '<div class="meta">房主 ' + esc(r.host || "") + ' · ' +
        (r.players || 1) + "/" + (r.max || 8) + ' 人 · ' +
        (r.build ? esc(r.build) : "版本未知") + '</div>' +
        '<div class="meta">' + (addr ? "地址：" + esc(addr) + " · " : "") +
        "邀请码 " + esc(r.code || "无") + '</div>';
      card.appendChild(row);
      jrListEl.appendChild(card);
    });
  }

  /* 对外暴露：标题屏按钮调用它 */
  window.__openJavaRooms = openJrBox;

  // Promise 形式便于自动化测试断言（同步返回旧快照对测试不可靠）
  window.__mpxJavaRooms = function () {
    return new Promise(function (resolve) {
      jrApi("/api/rooms").then(function (j) {
        jrRooms = (j && j.ok && Array.isArray(j.rooms))
          ? j.rooms.filter(function (r) { return r && r.kind === "java"; })
          : [];
        renderJrRooms();
        resolve(jrRooms);
      }).catch(function () { resolve(jrRooms); });
    });
  };

  /* 账号缓存自愈：账号合并/换编号后，localStorage 里缓存的编号可能过期，
     导致作者控制台按钮、金星、满级槽位等权限 UI 不显示。启动时用当前
     token 向服务端核对一次，编号不一致就写回缓存并刷新页面。 */
  (function fySyncAccount() {
    if (!token) return;
    var mark = "mpx-account-synced";
    try { if (sessionStorage.getItem(mark) === token) return; } catch (e) {}
    try { sessionStorage.setItem(mark, token); } catch (e) {}
    api("/api/account/me").then(function (j) {
      if (!j || !j.ok || !j.account) return;
      var oldCode = account && account.code;
      account = j.account;
      try { localStorage.setItem("mpx-account", JSON.stringify(account)); } catch (e) {}
      if (String(oldCode || "") !== String(j.account.code || "")) {
        try { location.reload(); } catch (e) {}
        return;
      }
      try { window.__fyAdmin && window.__fyAdmin.onAuth && window.__fyAdmin.onAuth(); } catch (e) {}
      try { window.__fyCommunity && window.__fyCommunity.onAuth && window.__fyCommunity.onAuth(); } catch (e) {}
    }).catch(function () {});
  })();

  /*__FY_TOY_TRANSFER__ B站端转网页端的转移提醒：从 B站端公告链接(?from=toy)进来时弹一次 */
  (function fyToyTransferNotice() {
    var fromToy = false;
    try { fromToy = /[?&]from=toy(?:&|$)/.test(location.search); } catch (e) {}
    if (!fromToy) return;
    var mark = 'fy.toy.transfer.seen';
    try { if (localStorage.getItem(mark) === '1') return; localStorage.setItem(mark, '1'); } catch (e) {}
    setTimeout(function () {
      try {
        var box = document.createElement("div");
        box.setAttribute("style", "position:fixed;inset:0;z-index:9998;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;padding:18px;font-family:inherit");
        box.innerHTML = '<div style="background:#c6c6c6;border:2px solid #000;box-shadow:inset 1px 1px 0 #fff,0 8px 30px rgba(0,0,0,.6);max-width:440px;width:100%;color:#202020">' +
          '<div style="padding:9px 14px;background:#6b8f3a;color:#fff;font-weight:bold;border-bottom:2px solid #000">欢迎来到网页端</div>' +
          '<div style="padding:14px;font-size:13px;line-height:1.7">' +
          '你已从 B站端转移过来。你的账号与游戏数据都还在，不会丢失。<br>' +
          '<b>如果你之前在 B站端玩过</b>：用「B站昵称 + 6 位编号」登录（编号即初始密码，登录后会提示改密码）。<br>' +
          '<b>新玩家</b>：点「注册」创建账号即可。网页端支持联机，可以和好友一起玩。</div>' +
          '<div style="padding:0 14px 14px"><button class="mpx-btn primary" id="__fy_transfer_ok" style="width:100%">知道了</button></div></div>';
        document.body.appendChild(box);
        var okb = $("#__fy_transfer_ok", box);
        if (okb) okb.onclick = function () { if (box.parentNode) box.parentNode.removeChild(box); };
      } catch (e) {}
    }, 700);
  })();

})();
