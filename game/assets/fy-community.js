/* fy-community.js — 签到 / 更新日志 / 帽子衣柜 / 画质引导
 * ------------------------------------------------------------------
 * 签到（7 天累计、红点、服务端时钟）、
 * 公告吊牌（本项目改为「更新日志」）、帽子衣柜、
 * 画质引导（设备检测 + 实测帧 + 推荐画质），用项目现有的
 * DOM 面板层实现，不改动引擎 canvas UI。
 *
 * 入口：主界面「皮肤」下方的「画质引导」，以及同一区域的
 *       「签到」「更新日志」「帽子」按钮（由 patch_community_ui.py 注入）。
 * 服务端：/api/event /api/checkin /api/checkin/claim /api/cosmetics
 *         /api/cosmetics/wear /api/changelog（由 bridge.js 统一补 sharecode）。
 */
(function () {
  "use strict";
  var W = window, D = document;
  var $ = function (s, r) { return (r || D).querySelector(s); };
  var token = "", account = null;

  function readSession() {
    try { token = localStorage.getItem("mpx-token") || ""; } catch (e) { token = ""; }
    try { account = JSON.parse(localStorage.getItem("mpx-account") || "null"); } catch (e) { account = null; }
  }
  function logged() { return !!token && !!account; }
  function api(path, opts) {
    opts = opts || {};
    opts.headers = opts.headers || {};
    if (token) opts.headers["x-token"] = token;
    if (opts.body && typeof opts.body !== "string") {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(opts.body);
      opts.method = opts.method || "POST";
    }
    return fetch(path, opts).then(function (r) { return r.json(); });
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function hats() { return W.__fyHats; }
  function perf() { return W.__fyPerf; }

  /* ---------------- 样式 ---------------- */
  var CSS = [
    "#fyc-mask{position:fixed;inset:0;z-index:430;display:none;align-items:center;justify-content:center;",
    "background:rgba(0,0,0,.66);font-family:'Game CJK',system-ui,sans-serif;color:#eaf5ef}",
    "#fyc-mask.open{display:flex}",
    ".fyc-win{width:min(620px,94vw);max-height:88vh;display:flex;flex-direction:column;background:#17211f;",
    "border:2px solid #c9a227;border-radius:12px;box-shadow:0 12px 42px rgba(0,0,0,.65)}",
    ".fyc-head{display:flex;align-items:center;gap:10px;padding:11px 15px;border-bottom:1px solid #34503f;",
    "background:linear-gradient(90deg,#20352c,#17211f);border-radius:10px 10px 0 0}",
    ".fyc-head h3{margin:0;font-size:17px;color:#ffd700;flex:1}",
    ".fyc-head .fyc-close{cursor:pointer;font:14px 'Game CJK',system-ui;color:#eaf5ef;background:#2b4a3b;",
    "border:1px solid #4d7a60;border-radius:6px;padding:4px 12px}",
    ".fyc-body{padding:14px 16px;overflow:auto;flex:1}",
    ".fyc-sub{font-size:12px;color:#a9c9b5;line-height:1.7;margin-bottom:12px}",
    ".fyc-note{font-size:12px;color:#cfe3d5;background:#101a17;border:1px solid #33503f;",
    "border-radius:8px;padding:9px 11px;line-height:1.7;margin:10px 0}",
    ".fyc-btn{cursor:pointer;font:13px 'Game CJK',system-ui;color:#eaf5ef;background:#2b4a3b;",
    "border:1px solid #4d7a60;border-radius:6px;padding:7px 14px}",
    ".fyc-btn:hover{background:#37634e}",
    ".fyc-btn.primary{background:#b8860b;border-color:#ffd700;color:#20160a;font-weight:700}",
    ".fyc-btn:disabled{opacity:.45;cursor:not-allowed}",
    ".fyc-row{display:flex;gap:9px;align-items:center;flex-wrap:wrap;margin-top:10px}",
    ".fyc-msg{min-height:18px;font-size:12px;color:#9fc2ae;margin-top:8px}",
    ".fyc-msg.err{color:#ff9a8a}.fyc-msg.ok{color:#8fe6a8}",
    /* 签到：7 个格子 */
    ".fyc-days{display:grid;grid-template-columns:repeat(7,1fr);gap:6px;margin:6px 0 4px}",
    ".fyc-day{background:#101a17;border:1px solid #33503f;border-radius:8px;padding:7px 3px;text-align:center;",
    "position:relative;min-width:0}",
    ".fyc-day.today{border-color:#ffd700;box-shadow:0 0 12px rgba(255,196,0,.35)}",
    ".fyc-day.got{background:#1b2d20;border-color:#4d7a60}",
    ".fyc-day canvas{width:44px;height:44px;image-rendering:pixelated;display:block;margin:0 auto 4px;",
    "background:rgba(0,0,0,.25);border:1px solid #2a4034;border-radius:4px}",
    ".fyc-day .d{font-size:10px;color:#9fc2ae}",
    ".fyc-day .n{font-size:11px;color:#eaf5ef;margin-top:2px;word-break:break-all;line-height:1.2}",
    ".fyc-day .s{font-size:10px;margin-top:3px;color:#8fe6a8;min-height:12px}",
    ".fyc-day.today .s{color:#ffd700}",
    ".fyc-day.got .s{color:#7fbf94}",
    ".fyc-day.locked{opacity:.5}",
    /* 更新日志 */
    ".fyc-log{border-left:2px solid #33503f;margin-left:6px;padding-left:14px}",
    ".fyc-item{position:relative;margin-bottom:14px}",
    ".fyc-item:before{content:'';position:absolute;left:-20px;top:5px;width:9px;height:9px;",
    "border-radius:50%;background:#4d7a60;border:2px solid #17211f}",
    ".fyc-item.latest:before{background:#ffd700;box-shadow:0 0 9px #ffb300}",
    ".fyc-item .v{font-size:14px;color:#ffd700;font-weight:700}",
    ".fyc-item .dt{font-size:11px;color:#9fc2ae;margin-left:8px}",
    ".fyc-item .tag{font-size:10px;color:#20160a;background:#ffd700;border-radius:3px;padding:1px 5px;margin-left:8px}",
    ".fyc-item .tx{font-size:12px;line-height:1.75;color:#cfe3d5;margin-top:5px;white-space:pre-wrap;word-break:break-word}",
    ".fyc-item .tx.fold{max-height:66px;overflow:hidden}",
    ".fyc-more{cursor:pointer;font-size:11px;color:#8fc3ff;background:none;border:0;padding:3px 0 0}",
    /* 帽子衣柜 */
    ".fyc-hats{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:9px}",
    ".fyc-hat{background:#101a17;border:1px solid #33503f;border-radius:8px;padding:8px 5px;text-align:center;",
    "cursor:pointer;position:relative}",
    ".fyc-hat:hover{border-color:#8ab6a0}",
    ".fyc-hat.worn{border-color:#ffd700;box-shadow:0 0 12px rgba(255,196,0,.3)}",
    ".fyc-hat.locked{opacity:.42;cursor:not-allowed}",
    ".fyc-hat canvas{width:56px;height:56px;image-rendering:pixelated;display:block;margin:0 auto 5px;",
    "background:rgba(0,0,0,.25);border:1px solid #2a4034;border-radius:4px}",
    ".fyc-hat .n{font-size:12px;color:#eaf5ef}",
    ".fyc-hat .s{font-size:10px;color:#9fc2ae;margin-top:3px;min-height:12px}",
    ".fyc-hat.worn .s{color:#ffd700}",
    /* 画质引导 */
    ".fyc-kv{display:grid;grid-template-columns:repeat(2,1fr);gap:7px;margin-bottom:10px}",
    ".fyc-kv div{background:#101a17;border:1px solid #33503f;border-radius:7px;padding:7px 10px;font-size:12px}",
    ".fyc-kv b{color:#ffd700;font-weight:600}",
    ".fyc-sec{margin-top:14px;border-top:1px solid #2c4437;padding-top:11px}",
    ".fyc-sec .t{font-size:13px;color:#ffd700;margin-bottom:8px}",
    ".fyc-tiers{display:grid;grid-template-columns:repeat(4,1fr);gap:7px}",
    ".fyc-tier{cursor:pointer;font:12px 'Game CJK',system-ui;color:#eaf5ef;background:#20352c;",
    "border:1px solid #4d7a60;border-radius:6px;padding:7px 4px;text-align:center}",
    ".fyc-tier:hover{background:#2b4a3b}.fyc-tier.sel{border-color:#ffd700;color:#ffd700;font-weight:700}",
    ".fyc-chk{display:flex;align-items:center;gap:7px;font-size:12px;color:#cfe3d5;margin:7px 0;cursor:pointer}",
    ".fyc-chk input{accent-color:#b8860b;width:15px;height:15px}",
    ".fyc-rec{background:linear-gradient(90deg,#20352c,#17211f);border:1px solid #b8860b;border-radius:8px;",
    "padding:11px 13px;font-size:13px;line-height:1.8;color:#eaf5ef}",
    ".fyc-rec b{color:#ffd700;font-size:16px}",
    "#fyc-toast{position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:450;pointer-events:none;",
    "max-width:88vw;text-align:center;font:14px/1.5 'Game CJK',system-ui,sans-serif;color:#fff;",
    "background:rgba(20,26,38,.93);border:1.5px solid #6f8bd8;padding:9px 17px;border-radius:9px;",
    "box-shadow:0 6px 22px rgba(0,0,0,.45);display:none}"
  ].join("");
  function ensureStyle() {
    if ($("#fyc-style")) return;
    var st = D.createElement("style");
    st.id = "fyc-style";
    st.textContent = CSS;
    D.head.appendChild(st);
  }

  /* ---------------- toast ---------------- */
  var toastEl = null, toastTimer = 0;
  function toast(msg, kind) {
    ensureStyle();
    if (!toastEl) {
      toastEl = D.createElement("div");
      toastEl.id = "fyc-toast";
      D.body.appendChild(toastEl);
    }
    toastEl.textContent = msg || "";
    toastEl.style.borderColor = kind === "err" ? "#e2766a" : kind === "ok" ? "#8fe6a8" : "#6f8bd8";
    toastEl.style.display = msg ? "block" : "none";
    clearTimeout(toastTimer);
    if (msg) toastTimer = setTimeout(function () { toastEl.style.display = "none"; }, 3200);
  }

  /* ---------------- 通用面板 ---------------- */
  var mask = null, winBody = null, titleEl = null, cur = "", lastFocus = null;
  function ensureModal() {
    if (mask) return mask;
    ensureStyle();
    mask = D.createElement("div");
    mask.id = "fyc-mask";
    mask.innerHTML =
      '<div class="fyc-win">' +
      '  <div class="fyc-head"><h3 id="fyc-title">…</h3>' +
      '    <button class="fyc-close" id="fyc-close" type="button">关闭</button></div>' +
      '  <div class="fyc-body" id="fyc-body"></div>' +
      '</div>';
    D.body.appendChild(mask);
    titleEl = $("#fyc-title", mask);
    winBody = $("#fyc-body", mask);
    $("#fyc-close", mask).addEventListener("click", close);
    mask.addEventListener("mousedown", function (e) { if (e.target === mask) close(); });
    D.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && mask.classList.contains("open")) {
        e.preventDefault(); e.stopPropagation(); close();
      }
    }, true);
    return mask;
  }
  function open(which) {
    ensureModal();
    readSession();
    cur = which;
    mask.classList.add("open");
    if (which === "checkin") { titleEl.textContent = "七日签到"; renderCheckin(); }
    else if (which === "log") { titleEl.textContent = "更新日志"; renderLog(); }
    else if (which === "hats") { titleEl.textContent = "帽子衣柜"; renderHats(); }
    else { titleEl.textContent = "画质引导"; renderGuide(); }
  }
  function close() { if (mask) mask.classList.remove("open"); }
  function setBody(html) { winBody.innerHTML = html; }
  function msg(text, kind) {
    var m = $("#fyc-msg", winBody);
    if (m) { m.textContent = text || ""; m.className = "fyc-msg" + (kind ? " " + kind : ""); }
  }

  /* ---------------- 数据 ---------------- */
  var info = null, logData = null, infoLoading = false;
  function loadInfo(force) {
    if (infoLoading) return Promise.resolve(info);
    if (info && !force) return Promise.resolve(info);
    infoLoading = true;
    return api("/api/checkin").then(function (r) {
      info = r && r.ok ? r : null;
      if (info && hats()) hats().applyServer(info);
      refreshBadges();
      return info;
    }).catch(function () { info = null; refreshBadges(); return null; })
      .then(function (v) { infoLoading = false; return v; });
  }
  function loadLog() {
    if (logData) return Promise.resolve(logData);
    return api("/api/changelog").catch(function () { return null; })
      .then(function (r) {
        if (r && r.ok && Array.isArray(r.entries) && r.entries.length) { logData = r; return logData; }
        return fetch("./changelog.json").then(function (x) { return x.json(); })
          .then(function (j) { logData = j; return logData; }).catch(function () { return null; });
      });
  }

  /* ---------------- ① 签到 ---------------- */
  function renderCheckin() {
    setBody('<div class="fyc-sub">正在读取签到状态…</div>');
    loadInfo(true).then(function (r) {
      if (cur !== "checkin") return;
      if (!r) { setBody('<div class="fyc-note">暂时连不上服务器，签到数据会在恢复后自动同步。</div>'); return; }
      var st = r.state, ev = r.event, days = ev.days;
      var cells = "";
      for (var i = 0; i < days; i++) {
        var reward = ev.rewards[i], nm = (ev.rewardNames && ev.rewardNames[i]) || (hats() ? hats().nameOf(reward) : reward);
        var cls = i < st.days ? "got" : (i === st.days && st.canClaim ? "today" : "locked");
        var label = i < st.days ? "已领取" : (i === st.days && st.canClaim ? "今日可领" : "未解锁");
        cells += '<div class="fyc-day ' + cls + '" data-day="' + (i + 1) + '" data-hat="' + esc(reward) + '">' +
          '<div class="d">第 ' + (i + 1) + ' 天</div><div class="n">' + esc(nm) + '</div>' +
          '<div class="s">' + label + '</div></div>';
      }
      /* 未登录 / 登录已失效时按钮【不能】禁用：禁用后点击毫无反应，
         用户只会觉得「签到坏了」。改为可点，点了直接去登录。 */
      var expired = !r.logged && logged();
      var btnText = !r.logged ? (expired ? "登录已失效 · 点击重新登录" : "登录后即可签到 · 点击登录")
        : st.today ? "今天已签到" :
        (st.days >= days ? "七日签到已完成" : st.canClaim ? "签到领取第 " + (st.days + 1) + " 天" : "暂不可签到");
      var can = !!(r.logged ? st.canClaim : true);
      setBody(
        '<div class="fyc-sub">' + esc(ev.desc) + '。按北京时间每天可签到一次，奖励会直接进「帽子衣柜」，' +
        '登录后换设备也能保留。</div>' +
        '<div class="fyc-days">' + cells + '</div>' +
        '<div class="fyc-row"><button class="fyc-btn primary" id="fyc-sign" type="button"' +
        (can ? "" : " disabled") + '>' + esc(btnText) + '</button>' +
        '<span class="fyc-sub" style="margin:0">已累计 <b style="color:#ffd700">' + st.days + '/' + days +
        '</b> 天 · 共签到 ' + st.total + ' 次</span></div>' +
        '<div class="fyc-msg" id="fyc-msg"></div>' +
        '<div class="fyc-note">帽子由服务端记录，联机时房间内其他玩家也能看到你戴的帽子。</div>');
      /* 帽子预览图 */
      var nodes = winBody.querySelectorAll(".fyc-day");
      for (var k = 0; k < nodes.length; k++) {
        var el = nodes[k], hatId = el.getAttribute("data-hat");
        if (hats() && hats().preview) {
          var cv = hats().preview(hatId, 44);
          el.insertBefore(cv, el.querySelector(".d"));
        }
      }
      var sign = $("#fyc-sign", winBody);
      if (sign) sign.addEventListener("click", doClaim);
    });
  }
  function doClaim() {
    if (!logged()) { gotoLogin(); return; }
    var b = $("#fyc-sign", winBody);
    if (b) { b.disabled = true; b.textContent = "正在签到…"; }
    api("/api/checkin/claim", { method: "POST", body: {} }).then(function (r) {
      if (!r || !r.ok) {
        var err = (r && r.error) || "签到失败，请稍后再试";
        /* 401 / 「请先登录」：多半是服务端重启后 token 失效，
           本地却还留着旧 token → 必须清干净再引导重新登录，否则永远签不上 */
        if (/登录/.test(err)) {
          try {
            localStorage.removeItem("mpx-token"); localStorage.removeItem("mpx-account");
          } catch (e) { }
          token = ""; account = null; info = null;
          msg(err + "，正在打开登录…", "err");
          setTimeout(gotoLogin, 700);
          return;
        }
        msg(err, "err"); if (b) b.disabled = false; return;
      }
      var prev = info; info = null;
      if (hats() && r.owned) hats().applyServer({
        logged: true, owned: r.owned, look: r.look, catalog: prev && prev.catalog,
        ownsAll: r.account && r.account.ownsAll
      });
      toast("签到成功，获得「" + (r.rewardName || "帽子") + "」！", "ok");
      loadInfo(true).then(function () { if (cur === "checkin") renderCheckin(); });
      refreshBadges();
    }).catch(function () { msg("网络异常，请稍后再试", "err"); if (b) b.disabled = false; });
  }
  function gotoLogin() {
    close();
    setTimeout(function () { try { W.__openAccount && W.__openAccount(); } catch (e) { } }, 60);
  }

  /* ---------------- ② 更新日志（原「公告牌」） ---------------- */
  function renderLog() {
    setBody('<div class="fyc-sub">正在读取版本历史…</div>');
    loadLog().then(function (r) {
      if (cur !== "log") return;
      if (!r || !r.entries || !r.entries.length) {
        setBody('<div class="fyc-note">暂时没有读取到更新日志。</div>'); return;
      }
      var html = '<div class="fyc-sub">' + esc(r.subtitle || "方域纪元 · 版本历史") +
        ' —— 共 ' + r.entries.length + ' 次更新，最新在最上面。点击长内容可展开。</div><div class="fyc-log">';
      for (var i = 0; i < r.entries.length; i++) {
        var e = r.entries[i], latest = e.version === r.latest || i === 0;
        html += '<div class="fyc-item' + (latest ? " latest" : "") + '">' +
          '<span class="v">' + esc(e.version) + '</span><span class="dt">' + esc(e.date || "") + '</span>' +
          (latest ? '<span class="tag">当前版本</span>' : "") +
          '<div class="tx' + (latest ? "" : " fold") + '">' + esc(e.text) + '</div>' +
          (latest ? "" : '<button class="fyc-more" type="button">展开全文</button>') +
          '</div>';
      }
      html += "</div>";
      setBody(html);
      var more = winBody.querySelectorAll(".fyc-more");
      for (var k = 0; k < more.length; k++) {
        more[k].addEventListener("click", function () {
          var tx = this.parentNode.querySelector(".tx");
          var folded = tx.classList.toggle("fold");
          this.textContent = folded ? "展开全文" : "收起";
        });
      }
    });
  }

  /* ---------------- ③ 帽子衣柜 ---------------- */
  function renderHats() {
    setBody('<div class="fyc-sub">正在读取衣柜…</div>');
    loadInfo(true).then(function (r) {
      if (cur !== "hats") return;
      var H = hats();
      var cat = (r && r.catalog) || (H ? H.catalog() : []);
      var owned = (r && r.owned) || (H ? H.owned() : []);
      var ownsAll = !!(r && r.ownsAll) || (H && H.ownsAll());
      var worn = (r && r.look && r.look.hat) || (H ? H.currentShort() : null);
      var html = '<div class="fyc-sub">签到获得的帽子会戴在 3D 人物头上，联机时房间内其他玩家也能看到。' +
        '点一顶已拥有的帽子即可穿戴，再点一次卸下。</div>' +
        '<div class="fyc-hats">';
      for (var i = 0; i < cat.length; i++) {
        var id = cat[i].id, short = String(id).replace(/^hat:/, ""), nm = cat[i].name || short;
        var has = ownsAll || owned.indexOf(id) >= 0;
        var isWorn = worn && short === String(worn).replace(/^hat:/, "");
        html += '<div class="fyc-hat ' + (isWorn ? "worn" : "") + (has ? "" : " locked") +
          '" data-hat="' + esc(short) + '" data-has="' + (has ? "1" : "0") + '">' +
          '<div class="n">' + esc(nm) + '</div>' +
          '<div class="s">' + (isWorn ? "穿戴中" : has ? "点击穿戴" : "签到第 " + (i + 1) + " 天") + '</div></div>';
      }
      html += '</div><div class="fyc-row">' +
        '<button class="fyc-btn" id="fyc-takeoff" type="button">卸下帽子</button>' +
        '<span class="fyc-sub" style="margin:0">当前：<b style="color:#ffd700" id="fyc-current-hat">' +
        esc(worn ? (H ? H.nameOf(worn) : worn) : "未戴帽子") + '</b></span></div>' +
        '<div class="fyc-msg" id="fyc-msg"></div>' +
        '<div class="fyc-note">帽子像素画在皮肤的第二层头部纹理上，会跟着你的皮肤一起同步，' +
        '不需要额外的联机协议；戴帽子时会自动开启引擎的「帽子层」显示。</div>';
      setBody(html);
      var nodes = winBody.querySelectorAll(".fyc-hat");
      for (var k = 0; k < nodes.length; k++) {
        var el = nodes[k];
        if (H && H.preview) el.insertBefore(H.preview(el.getAttribute("data-hat"), 56), el.querySelector(".n"));
        el.addEventListener("click", function () {
          if (this.getAttribute("data-has") !== "1") { msg("还没有这顶帽子，去「签到」领取吧", "err"); return; }
          var id = this.getAttribute("data-hat");
          var now = H && H.currentShort();
          wearHat(now === id ? null : id);
        });
      }
      var off = $("#fyc-takeoff", winBody);
      if (off) off.addEventListener("click", function () { wearHat(null); });
    });
  }
  /** 穿戴后立即给出视觉反馈，不等服务端刷新往返（随后 loadInfo 再校准）。 */
  function markWorn(id) {
    if (!winBody) return;
    var short = id ? String(id).replace(/^hat:/, "") : null;
    var cards = winBody.querySelectorAll(".fyc-hat");
    for (var i = 0; i < cards.length; i++) {
      var el = cards[i], on = !!short && el.getAttribute("data-hat") === short;
      if (on) el.classList.add("worn"); else el.classList.remove("worn");
      var s = el.querySelector(".s");
      if (s) s.textContent = on ? "穿戴中" :
        (el.getAttribute("data-has") === "1" ? "点击穿戴" : "签到第 " + (i + 1) + " 天");
    }
    var b = $("#fyc-current-hat", winBody);
    if (b) b.textContent = id ? (hats() ? hats().nameOf(id) : id) : "未戴帽子";
  }
  function wearHat(id) {
    if (!logged()) { close(); try { W.__openAccount && W.__openAccount(); } catch (e) { } return; }
    msg("正在保存…");
    api("/api/cosmetics/wear", { method: "POST", body: { hat: id || null } }).then(function (r) {
      if (!r || !r.ok) {
        msg((r && r.error) || "保存失败", "err");
        if (id && hats()) hats().set(null);
        return;
      }
      if (hats()) hats().set(id);
      markWorn(id);
      info = null;
      toast(id ? "已戴上「" + (hats() ? hats().nameOf(id) : id) + "」" : "已卸下帽子", "ok");
      loadInfo(true);
    }).catch(function () { msg("网络异常，请稍后再试", "err"); });
  }

  /* ---------------- ④ 画质引导 ---------------- */
  var fpsTest = { running: false, frames: [], t0: 0, result: null };
  function renderGuide() {
    var P = perf();
    var d = P ? P.device() : { kind: "pc", cores: 0, mem: 0, gpu: "未知", dpr: 1, mobile: false };
    var st = P ? P.status() : { scale: 1, hz: 60, cap: null, idle: 0, tier: 2 };
    var rec = P ? P.recommend() : { tier: 2, score: 0 };
    var tierName = ["1 极速", "2 流畅", "3 均衡", "4 清晰", "5 精细", "6 极致"];
    var kindName = { phone: "手机", tablet: "平板", touchpc: "触屏电脑", pc: "电脑" };
    var kv = [
      ["设备类型", (kindName[d.kind] || d.kind) + (d.mobile ? "（移动端）" : "")],
      ["处理器", (d.cores || "?") + " 线程" + (d.mem ? " · 内存 " + d.mem + " GB+" : "")],
      ["显卡", d.gpu.length > 34 ? d.gpu.slice(0, 34) + "…" : d.gpu],
      ["屏幕", (d.dpr || 1) + "× 像素比 · 约 " + (st.hz || 60) + " Hz"]
    ];
    var kvHtml = "";
    for (var i = 0; i < kv.length; i++)
      kvHtml += '<div>' + esc(kv[i][0]) + '：<b>' + esc(String(kv[i][1])) + '</b></div>';
    var tiers = "";
    for (var t = 0; t < 6; t++)
      tiers += '<button class="fyc-tier" type="button" data-tier="' + t + '">' + tierName[t] + '</button>';
    tiers += '<button class="fyc-tier" type="button" data-half="1">0.5 极速</button>';
    var recText = fpsTest.result ? recFromFps(fpsTest.result, rec.tier) :
      { tier: rec.tier, half: false, why: "按硬件检测推荐；点「测一下这台设备」可结合实际帧率更准。" };
    setBody(
      '<div class="fyc-sub">先看设备能跑多快，再帮你选画质。开着「超级流畅」时会在此之上继续自动微调，' +
      '随时可以回到设置里手动锁定。</div>' +
      '<div class="fyc-kv">' + kvHtml + '</div>' +
      '<div class="fyc-row"><button class="fyc-btn" id="fyc-test" type="button">测一下这台设备（3 秒）</button>' +
      '<span class="fyc-sub" style="margin:0" id="fyc-testout">' +
      (fpsTest.result ? "实测 " + fpsTest.result.fps + " 帧 / p95 " + fpsTest.result.p95 + " ms" : "未测帧") + '</span></div>' +
      '<div class="fyc-sec"><div class="t">推荐设置</div>' +
      '<div class="fyc-rec">推荐 <b>' + (recText.half ? "0.5 档（极速）" : tierName[recText.tier]) + '</b><br>' +
      '<span style="font-size:12px;color:#cfe3d5">' + esc(recText.why) + '</span></div>' +
      '<div class="fyc-row"><button class="fyc-btn primary" id="fyc-apply" type="button">应用推荐</button>' +
      '<span class="fyc-sub" style="margin:0">当前自动档 ' + (st.tier + 1) + '/6 · 分辨率系数 ' +
      st.scale.toFixed(2) + (st.cap ? " · 帧率上限 " + st.cap : "") + '</span></div></div>' +
      '<div class="fyc-sec"><div class="t">手动锁定画质</div><div class="fyc-tiers">' + tiers + '</div>' +
      '<div class="fyc-msg" id="fyc-msg"></div></div>' +
      '<div class="fyc-sec"><div class="t">自动优化（自适应画质与移动端适配）</div>' +
      '<label class="fyc-chk"><input type="checkbox" id="fyc-dyn"' + (st.dynRes ? " checked" : "") +
      '> 动态分辨率：卡了自动降清晰度、流畅了再升回来</label>' +
      '<label class="fyc-chk"><input type="checkbox" id="fyc-cap"' + (st.frameCap ? " checked" : "") +
      '> 智能帧率上限：无操作 / 暂停 / 手机发热时自动降帧省电</label>' +
      '<label class="fyc-chk"><input type="checkbox" id="fyc-all"' + (st.enabled ? " checked" : "") +
      '> 启用以上全部自动优化</label>' +
      '<div class="fyc-note" style="margin-bottom:0">移动端：手机默认不超过 4 档、高刷屏默认 60 帧、' +
      '软件渲染直接最低档；横屏游玩提示与触控摇杆保持原样。自定义画质 / 0.5 档 / WebGPU 下自动让位。</div></div>');
    var testBtn = $("#fyc-test", winBody);
    if (testBtn) testBtn.addEventListener("click", runFpsTest);
    var apply = $("#fyc-apply", winBody);
    if (apply) apply.addEventListener("click", function () {
      var r = fpsTest.result ? recFromFps(fpsTest.result, rec.tier) : recText;
      if (P && P.applyRecommendation(r.tier, r.half)) { toast("已应用推荐画质", "ok"); msg("已应用，回游戏看看效果吧", "ok"); }
      else msg("应用失败，请进入世界后再试", "err");
    });
    var tb = winBody.querySelectorAll(".fyc-tier");
    for (var q = 0; q < tb.length; q++) tb[q].addEventListener("click", function () {
      var half = this.getAttribute("data-half") === "1";
      var tier = parseInt(this.getAttribute("data-tier") || "2", 10);
      if (P && P.applyRecommendation(tier, half)) { toast("已锁定 " + (half ? "0.5 档" : tierName[tier]), "ok"); msg("已应用", "ok"); }
      else msg("应用失败", "err");
    });
    [["fyc-dyn", "dynRes"], ["fyc-cap", "frameCap"], ["fyc-all", "enabled"]].forEach(function (pair) {
      var cb = $("#" + pair[0], winBody);
      if (cb) cb.addEventListener("change", function () {
        if (P) { var p = {}; p[pair[1]] = this.checked; P.setCfg(p); }
      });
    });
  }
  function recFromFps(res, base) {
    var tier = base, half = false, why = "";
    if (res.fps >= 55) { tier = Math.min(5, base + 1); why = "实测约 " + res.fps + " 帧，跑得很轻松，可以再清晰一点。"; }
    else if (res.fps >= 38) { tier = base; why = "实测约 " + res.fps + " 帧，这个档位刚好稳。"; }
    else if (res.fps >= 26) { tier = Math.max(0, base - 1); why = "实测约 " + res.fps + " 帧，略吃力，降一档更稳。"; }
    else { half = true; why = "实测仅 " + res.fps + " 帧，建议用 0.5 档（锁 30 帧、低分辨率）保流畅。"; }
    return { tier: tier, half: half, why: why };
  }
  function runFpsTest() {
    if (fpsTest.running) return;
    fpsTest.running = true; fpsTest.frames = []; fpsTest.t0 = 0;
    var b = $("#fyc-test", winBody), out = $("#fyc-testout", winBody);
    if (b) b.disabled = true;
    if (out) out.textContent = "测量中…";
    function step(ts) {
      if (!fpsTest.t0) fpsTest.t0 = ts;
      var dt = ts - (fpsTest.last || ts);
      fpsTest.last = ts;
      if (dt > 0 && dt < 500) fpsTest.frames.push(dt);
      if (ts - fpsTest.t0 < 3000) { W.requestAnimationFrame(step); return; }
      var a = fpsTest.frames.slice().sort(function (x, y) { return x - y; });
      var sum = 0;
      for (var i = 0; i < a.length; i++) sum += a[i];
      var mean = a.length ? sum / a.length : 0;
      fpsTest.result = {
        fps: mean ? Math.round(1000 / mean) : 0,
        p95: a.length ? Math.round(a[Math.min(a.length - 1, Math.floor(a.length * 0.95))]) : 0
      };
      fpsTest.running = false; fpsTest.last = 0;
      if (cur === "guide") renderGuide();
    }
    W.requestAnimationFrame(step);
  }

  /* ---------------- 标题屏按钮 / 红点 ---------------- */
  var btns = {};
  function regBtn(name, btn) {
    if (!btn) return;
    btns[name] = btn;
    if (name === "checkin") refreshBadges();
  }
  function refreshBadges() {
    var b = btns.checkin;
    if (!b) return;
    var can = !!(info && info.state && info.state.canClaim);
    b.label = can ? "签到 ●" : "签到";
  }
  function onAuth() {
    readSession();
    info = null;
    loadInfo(true);
  }

  /* ---------------- 初始化 ---------------- */
  readSession();
  loadInfo();
  /* 定时同步：跨北京时间零点后红点自动出现；登录态变化也能自愈 */
  setInterval(function () {
    var old = token;
    readSession();
    if (old !== token) { info = null; loadInfo(true); }
    else if (!info) loadInfo(true);
  }, 20000);
  setInterval(function () { if (info) loadInfo(true); }, 60000);

  W.__fyCommunity = {
    open: open,
    close: close,
    toast: toast,
    regBtn: regBtn,
    onAuth: onAuth,
    refreshBadges: refreshBadges,
    get info() { return info; },
    get open_() { return !!(mask && mask.classList.contains("open")); },
    get current() { return cur; },
    _loadLog: loadLog,
    _loadInfo: loadInfo
  };
})();
