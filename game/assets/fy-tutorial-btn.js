/* fy-tutorial-btn.js — 标题界面上方的「教程」按钮
 * ------------------------------------------------------------------
 * 素材：assets/tut-btn-normal.webp（常态）/ tut-btn-hover.webp（悬停发光）。
 * 只在标题界面显示，进世界后隐藏（不挡 HUD）。
 * 点击 → mp-ui 的全屏教程容器里放新手引导（tutorial-intro.js）。
 * 悬停换图；触摸设备上按下时短暂切换，松手复原。
 */
(function () {
  "use strict";
  var W = window, D = document;
  var NORMAL = "./assets/tut-btn-normal.webp";
  var HOVER = "./assets/tut-btn-hover.webp";
  var btn = null, img = null, hoverOn = false;

  function build() {
    if (btn) return btn;
    btn = D.createElement("div");
    btn.id = "fytb";
    img = D.createElement("img");
    img.src = NORMAL;
    img.alt = "新手教程";
    img.draggable = false;
    btn.appendChild(img);

    var st = D.createElement("style");
    st.textContent =
      "#fytb{position:fixed;top:2px;left:50%;transform:translateX(-50%);z-index:320;" +
      "width:72px;height:72px;cursor:pointer;user-select:none;-webkit-tap-highlight-color:transparent;" +
      "transition:transform .12s ease, filter .12s ease;}" +
      "#fytb img{width:100%;height:100%;display:block;pointer-events:none;image-rendering:auto;}" +
      "#fytb:hover{transform:translateX(-50%) scale(1.06);}" +
      "#fytb:active{transform:translateX(-50%) scale(0.97);}" +
      "#fytb.fytb-hide{display:none;}" +
      "/* 手机竖屏：标题顶到屏幕上方，按钮收紧一点，别压住 Logo */" +
      "@media (max-width:640px){#fytb{width:56px;height:56px;top:1px;}}" +
      "@media (max-height:520px){#fytb{width:58px;height:58px;top:1px;}}" +
      ".tsimple-actions{margin:18px 0 8px;display:flex;gap:10px;flex-wrap:wrap;}" +
      ".tsimple-btn{font:inherit;font-size:15px;padding:9px 16px;border-radius:8px;cursor:pointer;" +
      "border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.10);color:#fff;}" +
      ".tsimple-btn:hover{background:rgba(255,255,255,.20);}";
    D.head.appendChild(st);

    function setHover(on) {
      hoverOn = on;
      img.src = on ? HOVER : NORMAL;
    }
    btn.addEventListener("mouseenter", function () { setHover(true); });
    btn.addEventListener("mouseleave", function () { setHover(false); });
    btn.addEventListener("touchstart", function () { setHover(true); }, { passive: true });
    btn.addEventListener("touchend", function () { setTimeout(function () { setHover(false); }, 120); });
    btn.addEventListener("click", openIntro);
    D.body.appendChild(btn);
    return btn;
  }

  function openIntro() {
    try { if (D.pointerLockElement) D.exitPointerLock(); } catch (e) { }
    var html = (typeof W.__TUTORIAL_INTRO_HTML === "string") ? W.__TUTORIAL_INTRO_HTML : "";
    if (!W.__openTutorialHtml) return;
    W.__openTutorialHtml("新手引导", html || '<div class="ttut-empty">新手引导内容加载失败</div>', function (root) {
      var goLink = root.querySelector("#tintro-goto-link");
      var close = root.querySelector("#tintro-close");
      if (goLink) goLink.addEventListener("click", function () {
        if (W.__openTutorialSimple) W.__openTutorialSimple();
      });
      if (close) close.addEventListener("click", function () {
        var b = D.getElementById("ttut-close");
        if (b) b.click();
      });
    });
  }

  /* 只在标题界面露出：进世界、暂停菜单、教程面板打开时都收起来 */
  function sync() {
    var g = W.__game;
    var inWorld = !!(g && g.inWorld);
    var tutOpen = !!(D.getElementById("ttut") && D.getElementById("ttut").classList.contains("open"));
    var show = !!g && !inWorld && !tutOpen;
    build();
    if (show) btn.classList.remove("fytb-hide");
    else btn.classList.add("fytb-hide");
  }

  setInterval(sync, 400);
  W.addEventListener("load", sync);
})();
