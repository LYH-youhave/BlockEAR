/* fy-ime-fix.js — 方域纪元 · 电脑端中文输入法根治 (v3)
 * ------------------------------------------------------------------
 * 真正根因（v1/v2 都没治到）：
 *   引擎有两条输入路径，由 rp() 决定：
 *     - 触摸设备 rp()=true  -> lI() 创建真实 DOM <input class=gui-keyboard>，
 *        自带 compositionstart/end + tT() 把中文同步回游戏文本框 -> 输入法正常。
 *     - 电脑端 rp()=false   -> lI() 开头 `if(!rp())return` 直接返回，
 *        根本不创建 DOM 输入框，字符只能靠 window keydown 的 e.key.length===1
 *        传给游戏；中文拼音键是 Process/keyCode229，被排除 -> 只能输入英文。
 *   v1/v2 只是在 keydown 白名单/聚焦上打补丁，电脑端压根没有 DOM 输入框，
 *   所以永远修不好。
 *
 * v3 根治：
 *   1) 设 window.__FY_DESKTOP_IME__=true，配合引擎 __FY_IME_DESKTOP__ 补丁，
 *      让电脑端点击文本框时 lI() 也走引擎原生 DOM input 的 composition 路径；
 *   2) 给桌面端 input 加 .fy-ime-desktop 透明浮层样式（候选框可见、不挡游戏、
 *      字符经引擎 tT() 实时画进游戏自己的文本框）；
 *   3) 保留 v1/v2 的聚焦兜底 + 动态标记，兼容社区/论坛等普通 DOM 输入框。
 */
(function () {
  "use strict";
  var W = window, D = document;

  /* 关键开关：电脑端也启用引擎的 DOM 输入框 composition 路径 */
  W.__FY_DESKTOP_IME__ = true;

  /* 桌面端透明浮层 CSS：input 隐形但可聚焦，IME 候选框在其位置弹出；
     实际文字由引擎 tT()->onChange 画进游戏自己的 canvas 文本框。 */
  var CSS = ''
    + '.gui-keyboard-panel.fy-ime-desktop{position:fixed!important;left:50%!important;'
    + 'right:auto!important;bottom:8%!important;transform:translateX(-50%);'
    + 'width:min(70vw,520px)!important;height:40px!important;padding:0!important;'
    + 'border:0!important;background:transparent!important;box-shadow:none!important;'
    + 'gap:0!important;z-index:99999!important;pointer-events:none!important;}'
    + '.gui-keyboard-panel.fy-ime-desktop .gui-keyboard{width:100%!important;'
    + 'height:40px!important;min-height:0!important;max-height:none!important;'
    + 'padding:0 8px!important;border:0!important;border-radius:0!important;'
    + 'background:transparent!important;color:transparent!important;'
    + '-webkit-text-fill-color:transparent!important;caret-color:transparent!important;'
    + 'font-size:16px!important;box-sizing:border-box!important;pointer-events:auto!important;}'
    + '.gui-keyboard-panel.fy-ime-desktop button{display:none!important;}';
  try {
    var st = D.getElementById('fy-ime-desktop-style');
    if (!st) {
      st = D.createElement('style');
      st.id = 'fy-ime-desktop-style';
      st.type = 'text/css';
      (st.styleSheet ? st.styleSheet.cssText = CSS : st.appendChild(D.createTextNode(CSS)));
      (D.head || D.documentElement).appendChild(st);
    }
  } catch (e) {}

  var TEXT_SEL = 'input[type="text"],input:not([type]),input[type="search"],'
    + 'input[type="password"],input[type="email"],input[type="tel"],input[type="url"],textarea';

  function isText(el) {
    return !!(el && (el.tagName === "TEXTAREA" ||
      (el.tagName === "INPUT" && !/^(file|hidden|checkbox|radio|button|submit|color|range)$/i.test(el.type))));
  }
  function mark(el) {
    try { if (isText(el)) el.setAttribute("data-gui-keyboard", "1"); } catch (e) {}
  }
  function markAll(root) {
    try {
      var list = (root || D).querySelectorAll("input,textarea");
      for (var i = 0; i < list.length; i++) mark(list[i]);
    } catch (e) {}
  }
  function activeIsText() {
    var a = D.activeElement;
    return !!(a && isText(a) && (a.getBoundingClientRect().width > 0));
  }
  function unlock() {
    try { if (D.pointerLockElement && D.exitPointerLock) D.exitPointerLock(); } catch (e) {}
  }
  function focusFirst(root) {
    if (activeIsText()) return; // 用户已经在别处输入，不抢焦点
    unlock();                    // 先解除指针锁，否则点击/焦点会被 canvas 吞
    var attempt = function () {
      try {
        var list = (root || D).querySelectorAll(TEXT_SEL);
        for (var i = 0; i < list.length; i++) {
          var el = list[i], r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0 && !el.disabled) {
            mark(el);
            try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
            return true;
          }
        }
      } catch (e) {}
      return false;
    };
    attempt();
    setTimeout(attempt, 60);     // 兜住 exitPointerLock 的异步竞态
  }

  markAll(D);

  if (W.MutationObserver) {
    var mo = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var ms = muts[i].addedNodes;
        for (var j = 0; j < ms.length; j++) {
          var n = ms[j];
          if (n.nodeType !== 1) continue;
          if (isText(n)) mark(n);
          markAll(n);
          var cls = String(n.className || "");
          if (cls.indexOf("open") >= 0 || cls.indexOf("mask") >= 0 || cls.indexOf("panel") >= 0) {
            (function (node) { setTimeout(function () { focusFirst(node); }, 40); })(n);
          }
        }
      }
    });
    try { mo.observe(D.body || D.documentElement, { childList: true, subtree: true }); } catch (e) {}
  }

  if (W.MutationObserver) {
    var mo2 = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var el = muts[i].target;
        if (!el || el.nodeType !== 1 || !el.classList) continue;
        if (el.classList.contains("open")) {
          (function (node) { setTimeout(function () { focusFirst(node); }, 40); })(el);
        }
      }
    });
    try {
      mo2.observe(D.body || D.documentElement,
        { attributes: true, attributeFilter: ["class"], subtree: true });
    } catch (e) {}
  }

  W.addEventListener("keydown", function (e) {
    var t = e.target;
    if (isText(t)) {
      mark(t);
      if (e.isComposing || e.keyCode === 229) mark(t);
    }
  }, true);

  W.__fyImeFix = { markAll: markAll, focusFirst: focusFirst, isText: isText, unlock: unlock, version: 3 };
})();
