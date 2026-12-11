/* 方域纪元 · 网页端「邀请/直入房间」增强
 * 1) URL 直入房间：打开 https://<host>/?room=CODE（或 ?code= / ?invite=）时，
 *    页面加载完成后自动走游戏自带的「多人游戏 → 加入服务器」流程进入该房间。
 *    手机扫码即走这条路径，无需安装 Java、无需手动输码。
 * 2) 房主邀请二维码：开房后右下角出现「📲 邀请」按钮，点开即用服务端 /qr 生成
 *    入房二维码，好友/手机扫码即可进同一房间。
 * 纯前端增强，不改动游戏引擎与 mp-ui 逻辑；所有 API 均复用既有 window.__mpJoinRoom。
 */
(function () {
  "use strict";

  /* ---------- 小工具 ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  function getParam(name) {
    try {
      var v = new URLSearchParams(location.search).get(name);
      return v ? v.trim() : "";
    } catch (e) { return ""; }
  }
  function ensureStyle(css) {
    if (document.getElementById("rdl-style")) return;
    var s = document.createElement("style");
    s.id = "rdl-style";
    s.textContent = css;
    document.head.appendChild(s);
  }

  /* ---------- 1) URL 直入房间 ---------- */
  var deepCode = (getParam("room") || getParam("code") || getParam("invite") || "")
    .toUpperCase().replace(/[^0-9A-Z]/g, "");
  var deepName = getParam("name");
  var deepTried = false;

  function banner(text) {
    var b = $("#rdl-banner");
    if (!b) {
      b = el("div");
      b.id = "rdl-banner";
      b.style.cssText = "position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:320;" +
        "font-family:'Game CJK',system-ui,sans-serif;font-size:14px;color:#eafff0;" +
        "background:rgba(18,40,34,.92);border:1.5px solid #2f6f54;padding:9px 16px;border-radius:10px;" +
        "box-shadow:0 4px 16px rgba(0,0,0,.4);max-width:90vw;text-align:center;pointer-events:none";
      document.body.appendChild(b);
    }
    b.textContent = text;
    b.style.display = "block";
  }
  function hideBanner() { var b = $("#rdl-banner"); if (b) b.style.display = "none"; }

  function tryDeepJoin() {
    if (deepTried || !deepCode) return;
    var g = window.__game;
    var join = window.__mpJoinRoom;
    if (!g || !join) return; // 还没就绪，继续等
    deepTried = true;

    // 确保昵称：手机首访通常没有昵称，joinRoom 会拒绝。这里兜底填充。
    var nameOk = false;
    try {
      var stored = localStorage.getItem("mpx-name") || "";
      if (stored && /^[\w一-龥.-]{2,16}$/.test(stored)) nameOk = true;
      else if (deepName && /^[\w一-龥.-]{2,16}$/.test(deepName)) {
        localStorage.setItem("mpx-name", deepName); nameOk = true;
      }
      if (!nameOk) {
        // 生成游客昵称并落库，保证 joinRoom 的昵称校验通过
        var guest = "游客" + Math.floor(1000 + Math.random() * 9000);
        localStorage.setItem("mpx-name", guest);
      }
    } catch (e) {}

    banner("正在通过邀请码 " + deepCode + " 加入房间…");
    // 延迟一点，等主菜单 widget 就绪
    setTimeout(function () {
      try { join(deepCode); }
      catch (e) { banner("自动加入失败，请手动输入邀请码 " + deepCode); }
    }, 600);
  }

  /* ---------- 2) 房主邀请二维码 ---------- */
  var inviteBtn = null, inviteModal = null;

  function buildInviteUI() {
    if (inviteBtn) return;
    inviteBtn = el("button");
    inviteBtn.id = "rdl-invite-btn";
    inviteBtn.textContent = "📲 邀请";
    inviteBtn.style.cssText = "position:fixed;right:14px;bottom:14px;z-index:310;display:none;" +
      "font-family:'Game CJK',system-ui,sans-serif;font-size:14px;color:#eafff0;cursor:pointer;" +
      "background:linear-gradient(180deg,#2f8f64,#1f6b49);border:1.5px solid #3fae7d;border-radius:22px;" +
      "padding:10px 18px;box-shadow:0 4px 14px rgba(0,0,0,.45)";
    inviteBtn.addEventListener("click", openInviteModal);
    document.body.appendChild(inviteBtn);
  }

  function openInviteModal() {
    var g = window.__game;
    var code = g && g.lanShare && g.lanShare.code;
    if (!code) { if (window.__mpxTip) window.__mpxTip("请先在「多人游戏」里开房，再邀请"); return; }
    var joinUrl = location.href.split(/[?#]/)[0] + "?room=" + encodeURIComponent(code);

    if (!inviteModal) {
      inviteModal = el("div");
      inviteModal.id = "rdl-modal";
      inviteModal.style.cssText = "position:fixed;inset:0;z-index:330;display:none;" +
        "background:rgba(0,0,0,.6);align-items:center;justify-content:center;font-family:'Game CJK',system-ui,sans-serif";
      inviteModal.addEventListener("click", function (ev) {
        if (ev.target === inviteModal) inviteModal.style.display = "none";
      });
      document.body.appendChild(inviteModal);
    }
    inviteModal.innerHTML = "";
    var card = el("div");
    card.style.cssText = "background:#10201b;border:2px solid #2f6f54;border-radius:16px;padding:20px 22px;" +
      "max-width:90vw;width:320px;color:#eafff0;text-align:center;box-shadow:0 8px 30px rgba(0,0,0,.5)";
    card.appendChild(el("div", "", "扫码加入我的房间")).style.cssText = "font-size:17px;font-weight:700;margin-bottom:4px";
    var codeLine = el("div", "", "房间码 " + code);
    codeLine.style.cssText = "font-size:13px;color:#9fd9bf;margin-bottom:12px;letter-spacing:1px";
    card.appendChild(codeLine);

    var img = el("img");
    img.alt = "入房二维码";
    img.style.cssText = "width:220px;height:220px;background:#fff;border-radius:10px;display:block;margin:0 auto 12px";
    img.src = (window.__FY_RELAY_ORIGIN__||"") + "/qr?size=320&text=" + encodeURIComponent(joinUrl);
    card.appendChild(img);

    card.appendChild(el("div", "", "手机扫码即可进入此房间（无需安装 Java）")).style.cssText =
      "font-size:12px;color:#9fd9bf;margin-bottom:14px;line-height:1.5";

    var row = el("div");
    row.style.cssText = "display:flex;gap:10px;justify-content:center";
    var copyBtn = el("button", "", "复制入房链接");
    copyBtn.style.cssText = "flex:1;font-size:13px;color:#eafff0;background:#234; border:1px solid #3fae7d;border-radius:8px;padding:9px 0;cursor:pointer";
    copyBtn.addEventListener("click", function () {
      var done = function () { copyBtn.textContent = "已复制 ✓"; setTimeout(function(){copyBtn.textContent="复制入房链接";},1500); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(joinUrl).then(done, function(){ fallbackCopy(joinUrl, done); });
      } else { fallbackCopy(joinUrl, done); }
    });
    var closeBtn = el("button", "", "关闭");
    closeBtn.style.cssText = "flex:1;font-size:13px;color:#eafff0;background:#3a2230;border:1px solid #8a4a5a;border-radius:8px;padding:9px 0;cursor:pointer";
    closeBtn.addEventListener("click", function () { inviteModal.style.display = "none"; });
    row.appendChild(copyBtn); row.appendChild(closeBtn);
    card.appendChild(row);

    inviteModal.appendChild(card);
    inviteModal.style.display = "flex";
  }

  function fallbackCopy(text, done) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      document.execCommand("copy"); document.body.removeChild(ta); done();
    } catch (e) {}
  }

  /* ---------- 轮询就绪 + 房主态 ---------- */
  function tick() {
    if (window.__game && !deepTried) tryDeepJoin();
    if (inviteBtn) {
      var g = window.__game;
      var hosting = !!(g && g.lanShare && g.lanShare.code);
      inviteBtn.style.display = hosting ? "block" : "none";
    }
  }

  function init() {
    ensureStyle("");
    buildInviteUI();
    var n = 0;
    var iv = setInterval(function () {
      tick();
      if (++n > 240) { clearInterval(iv); if (deepCode && !deepTried) banner("未能自动加入，请手动输入邀请码 " + deepCode); }
    }, 250);
    // 游戏内提示封装（若 mp-ui 已暴露则复用）
    if (!window.__mpxTip) {
      window.__mpxTip = function (t) { banner(t); setTimeout(hideBanner, 2600); };
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else { init(); }
})();
