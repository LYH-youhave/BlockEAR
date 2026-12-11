/* fy-feedback.js — 问题反馈（全屏弹窗 · 原版UI风格 · 定时汇总）
 * ------------------------------------------------------------------
 * 入口：标题屏「问题反馈」按钮（音乐播放器右侧），调用 window.__fyFeedback.open()。
 * 接口：POST /api/feedback {type,text,player,token,page} → {ok}
 * 反馈写入服务端 DATA_DIR/feedback.json，由每日定时任务汇总给维护者。
 * 不接 QQ 邮箱：用户提交后只显示"已收到"，不暴露任何邮箱/联系方式。
 * 风格：沿用 fy-music / fy-community 的原版配色（深绿 #17211f / 金 #ffd700）。
 */
(function () {
  "use strict";
  var W = window, D = document;
  var $ = function (s, r) { return (r || D).querySelector(s); };
  var CSS = [
    "#fyfb-css-host{position:fixed;inset:0;z-index:450;display:none;align-items:center;justify-content:center;",
    "background:rgba(4,8,7,.86);font-family:'Game CJK',system-ui,sans-serif;color:#eaf5ef}",
    "#fyfb-css-host.open{display:flex}",
    ".fyfb-panel{width:min(560px,92vw);max-height:90vh;overflow:auto;background:linear-gradient(180deg,#17211f,#0d1412);",
    "border:2px solid #c9a227;border-radius:12px;box-shadow:0 18px 60px rgba(0,0,0,.7);padding:0}",
    ".fyfb-head{display:flex;align-items:center;gap:10px;padding:13px 18px;background:#20352c;",
    "border-bottom:2px solid #c9a227}",
    ".fyfb-head h2{margin:0;font-size:19px;color:#ffd700;letter-spacing:1px;flex:1}",
    ".fyfb-btn{cursor:pointer;font:13px 'Game CJK',system-ui;color:#eaf5ef;background:#2b4a3b;",
    "border:1px solid #4d7a60;border-radius:6px;padding:6px 14px}",
    ".fyfb-btn:hover{background:#37634e}",
    ".fyfb-btn.primary{background:#b8860b;border-color:#ffd700;color:#20160a;font-weight:700}",
    ".fyfb-btn.primary:disabled{opacity:.5;cursor:not-allowed}",
    ".fyfb-body{padding:18px}",
    ".fyfb-tip{font-size:12px;color:#9fc2ae;line-height:1.7;margin:0 0 14px}",
    ".fyfb-row{display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap}",
    ".fyfb-type{cursor:pointer;font:13px 'Game CJK';color:#9fc2ae;background:#101a17;border:1px solid #4d7a60;",
    "border-radius:18px;padding:6px 15px}",
    ".fyfb-type.on{color:#ffd700;border-color:#b8860b;background:#1b2d20}",
    ".fyfb-ta{width:100%;box-sizing:border-box;min-height:150px;resize:vertical;background:#101a17;",
    "border:1px solid #4d7a60;border-radius:8px;padding:11px;color:#eaf5ef;font:14px/1.6 'Game CJK',system-ui}",
    ".fyfb-foot{display:flex;align-items:center;gap:10px;margin-top:12px}",
    ".fyfb-msg{flex:1;font-size:12px;color:#9fc2ae}.fyfb-msg.err{color:#ff9a8a}.fyfb-msg.ok{color:#8fe6a8}",
    ".fyfb-count{font-size:11px;color:#6f8f7d}",
    "#fyfb-toast{position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:470;pointer-events:none;",
    "max-width:88vw;text-align:center;font:14px/1.5 'Game CJK',system-ui,sans-serif;color:#fff;",
    "background:rgba(20,26,38,.96);border:1.5px solid #6f8bd8;padding:9px 17px;border-radius:9px;display:none}"
  ].join("");
  function ensureStyle() {
    if ($("#fyfb-css")) return;
    var st = D.createElement("style"); st.id = "fyfb-css"; st.textContent = CSS; D.head.appendChild(st);
  }
  function account() {
    try { return JSON.parse(localStorage.getItem("mpx-account") || "null"); } catch (e) { return null; }
  }
  function token() { try { return localStorage.getItem("mpx-token") || ""; } catch (e) { return ""; } }
  var types = [{ k: "bug", t: "问题反馈" }, { k: "idea", t: "功能建议" }, { k: "other", t: "其他" }];
  var curType = "bug", host = null, msgEl = null, taEl = null, countEl = null, submitBtn = null, sending = false;
  var toastTimer = 0;

  function toast(msg, kind) {
    ensureStyle();
    var t = $("#fyfb-toast");
    if (!t) { t = D.createElement("div"); t.id = "fyfb-toast"; D.body.appendChild(t); }
    t.textContent = msg || "";
    t.style.borderColor = kind === "err" ? "#e2766a" : "#6f8bd8";
    t.style.display = msg ? "block" : "none";
    clearTimeout(toastTimer);
    if (msg) toastTimer = setTimeout(function () { t.style.display = "none"; }, 3000);
  }
  function msg(text, kind) {
    if (!msgEl) return;
    msgEl.textContent = text || "";
    msgEl.className = "fyfb-msg" + (kind ? " " + kind : "");
  }
  function updateCount() {
    if (countEl) countEl.textContent = (taEl ? taEl.value.length : 0) + " / 2000";
  }
  function ensurePanel() {
    if (host) return;
    ensureStyle();
    host = D.createElement("div"); host.id = "fyfb-css-host";
    var panel = D.createElement("div"); panel.className = "fyfb-panel";
    var head = D.createElement("div"); head.className = "fyfb-head";
    var h2 = D.createElement("h2"); h2.textContent = "问题反馈";
    var close = D.createElement("button"); close.className = "fyfb-btn"; close.textContent = "关闭";
    close.addEventListener("click", close2);
    head.appendChild(h2); head.appendChild(close);
    var body = D.createElement("div"); body.className = "fyfb-body";
    var tip = D.createElement("p"); tip.className = "fyfb-tip";
    tip.textContent = "遇到问题或有建议？写下来发给维护者，我们会集中查看并修复。请尽量描述：做了什么、期望什么、实际发生了什么。";
    body.appendChild(tip);
    var row = D.createElement("div"); row.className = "fyfb-row";
    types.forEach(function (x) {
      var b = D.createElement("button");
      b.className = "fyfb-type" + (x.k === curType ? " on" : "");
      b.textContent = x.t; b.setAttribute("data-k", x.k);
      b.addEventListener("click", function () {
        curType = x.k;
        Array.prototype.forEach.call(row.children, function (c) { c.classList.toggle("on", c.getAttribute("data-k") === curType); });
      });
      row.appendChild(b);
    });
    body.appendChild(row);
    taEl = D.createElement("textarea"); taEl.className = "fyfb-ta"; taEl.maxLength = 2000;
    taEl.placeholder = "在这里描述你的问题或建议……";
    taEl.addEventListener("input", updateCount);
    body.appendChild(taEl);
    var foot = D.createElement("div"); foot.className = "fyfb-foot";
    msgEl = D.createElement("span"); msgEl.className = "fyfb-msg";
    countEl = D.createElement("span"); countEl.className = "fyfb-count";
    submitBtn = D.createElement("button"); submitBtn.className = "fyfb-btn primary"; submitBtn.textContent = "发送反馈";
    submitBtn.addEventListener("click", submit);
    foot.appendChild(msgEl); foot.appendChild(countEl); foot.appendChild(submitBtn);
    body.appendChild(foot);
    panel.appendChild(head); panel.appendChild(body);
    host.appendChild(panel);
    D.body.appendChild(host);
    host.addEventListener("click", function (e) { if (e.target === host) close2(); });
    updateCount();
  }
  function submit() {
    if (sending) return;
    var text = (taEl ? taEl.value : "").trim();
    if (text.length < 4) { msg("请至少输入几个字", "err"); return; }
    var acc = account();
    var payload = {
      type: curType, text: text, token: token(),
      player: (acc && acc.username) || "",
      page: String(location.pathname || "").slice(0, 120),
      ts: Date.now()
    };
    sending = true; submitBtn.disabled = true; msg("正在发送…");
    fetch("/api/feedback", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
    }).then(function (r) { return r.json().catch(function () { return {}; }); })
      .then(function (j) {
        if (j && j.ok) {
          taEl.value = ""; updateCount();
          msg("已收到，感谢反馈！", "ok"); toast("反馈已发送", "ok");
        } else {
          msg((j && j.error) || "发送失败，请稍后再试", "err");
        }
      })
      .catch(function () { msg("网络异常，请稍后再试", "err"); })
      .then(function () { sending = false; submitBtn.disabled = false; });
  }
  function open() {
    ensurePanel(); host.classList.add("open");
    try { if (W.__fyMusic && W.__fyMusic.close) W.__fyMusic.close(); } catch (e) {}
    try { if (W.__fyCommunity && W.__fyCommunity.close) W.__fyCommunity.close(); } catch (e) {}
    if (taEl) taEl.focus();
  }
  function close2() { if (host) host.classList.remove("open"); }
  D.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && host && host.classList.contains("open")) {
      e.preventDefault(); e.stopPropagation(); close2();
    }
  }, true);

  W.__fyFeedback = { open: open, close: close2, toast: toast,
    get state() { return { open: !!(host && host.classList.contains("open")) }; } };
})();
