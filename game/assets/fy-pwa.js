/* fy-pwa.js — 方域纪元 · 安装与离线
 * ------------------------------------------------------------------
 * 做三件事：
 *   ① 注册 fy-sw.js（只在 https / localhost 下；B站 Toy 容器里跨域 iframe
 *      注册会失败，静默跳过，不影响游戏）；
 *   ② 把「安装到手机桌面 / 电脑」的入口挂到 window.__fyPWA，设置面板或
 *      地址栏出现安装条件时可直接调用；
 *   ③ 暴露 __fyPWA.state 给自检和性能面板看（sw / 安装能力 / 是否离线条）。
 */
(function () {
  "use strict";
  var W = window, N = navigator, D = document;
  var state = W.__fyPWA = {
    sw: "unsupported", installed: false, canInstall: false, offlineReady: false, prompt: null
  };

  var secure = location.protocol === "https:" || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  if (!("serviceWorker" in N) || !secure) return;

  /* B站 Toy 容器：包体由 bilibili.com 托管、跑在跨域 iframe 里。
     这里不做 SW（注册必然失败）、也摘掉 web 版清单，免得和 Toy 自己的
     app-manifest 打架。 */
  if (W.__FY_TOY__) {
    state.sw = "skipped:toy";
    try {
      var ml = D.querySelector('link[rel="manifest"]');
      if (ml && ml.parentNode) ml.parentNode.removeChild(ml);
    } catch (e) { }
    return;
  }

  /* 已经在独立窗口里跑 = 从桌面图标/主屏启动 */
  state.installed = (W.matchMedia && W.matchMedia("(display-mode: standalone)").matches) ||
                    N.standalone === true;

  W.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    state.prompt = e;
    state.canInstall = true;
    try { D.dispatchEvent(new CustomEvent("fy-can-install")); } catch (err) { }
  });
  W.addEventListener("appinstalled", function () {
    state.installed = true; state.canInstall = false; state.prompt = null;
  });

  /* 供界面调用：返回 "accepted" / "dismissed" / "unavailable" */
  state.install = function () {
    if (!state.prompt) return Promise.resolve("unavailable");
    var p = state.prompt;
    state.prompt = null; state.canInstall = false;
    try {
      p.prompt();
      return p.userChoice.then(function (r) { return r && r.outcome || "dismissed"; })
        .catch(function () { return "dismissed"; });
    } catch (e) { return Promise.resolve("unavailable"); }
  };

  /* 首次访问时 SW 还没接管页面，已经下完的资源没进过它的 fetch 事件；
     这里把清单递回去补齐（只挑同源静态资源，接口不碰） */
  function warm(reg) {
    var sw = reg && (reg.active || reg.waiting || reg.installing);
    if (!sw) return;
    var urls = [];
    try {
      var rs = performance.getEntriesByType("resource") || [];
      for (var i = 0; i < rs.length; i++) {
        var name = rs[i].name;
        if (!name || name.indexOf(location.origin) !== 0) continue;
        if (name.indexOf("/api/") > -1) continue;
        if (!/\/assets\/|\/public\/|\.(js|css|png|jpe?g|webp|ttf|mp3)/i.test(name)) continue;
        if (urls.indexOf(name) < 0) urls.push(name);
      }
      urls.push(location.href.split("#")[0]);
    } catch (e) { }
    try { sw.postMessage({ type: "warm", urls: urls.slice(0, 120) }); } catch (e) { }
  }

  function reg() {
    N.serviceWorker.register("./fy-sw.js", { scope: "./", updateViaCache: "none" })
      .then(function (r) {
        state.sw = "registered";
        if (r && r.active) state.offlineReady = true;
        r && r.addEventListener && r.addEventListener("updatefound", function () {
          var w = r.installing;
          if (!w) return;
          w.addEventListener("statechange", function () {
            if (w.state === "activated") state.offlineReady = true;
          });
        });
        /* 让新版本尽快接管，避免老 SW 一直挡着 */
        if (r && r.waiting && N.serviceWorker.controller) {
          try { r.waiting.postMessage({ type: "skip" }); } catch (e) { }
        }
        /* 资源下完后补缓存 */
        N.serviceWorker.ready.then(function (rd) { setTimeout(function () { warm(rd); }, 1500); }).catch(function () { });
      })
      .catch(function (e) {
        state.sw = "failed:" + String(e && e.name || e).slice(0, 40);
      });
  }

  if (D.readyState === "complete") reg();
  else W.addEventListener("load", reg, { once: true });
})();
