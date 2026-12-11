/* fy-fps.js — 方域纪元 · 实时帧率
 * ------------------------------------------------------------------
 * 视频设置里的「帧率显示」开关（opts.showFps）打开后，在画面左上角
 * 显示实时 FPS 与单帧耗时。关闭时元素隐藏、rAF 循环停止，零开销。
 * 颜色分档：≥50 绿白 / 30~49 黄 / <30 红。
 * 由 entry-v2.js 的 bFe.addOptions 调用 window.__fyFps.set(v)，
 * 冷启动时自己读取 game.opts.showFps 恢复上次状态。
 */
(function () {
  "use strict";
  var W = window, D = document;
  var el = null, raf = 0, frames = 0, t0 = 0, on = false;

  function ensure() {
    if (el && el.parentNode) return el;
    el = D.getElementById("fy-fps");
    if (el) return el;
    el = D.createElement("div");
    el.id = "fy-fps";
    el.innerHTML = "<b>0</b> FPS<span>0.0 ms</span>";
    var st = D.createElement("style");
    st.id = "fy-fps-css";
    st.textContent =
      "#fy-fps{position:fixed;left:6px;top:6px;z-index:132;display:none;" +
      "font:600 12px/1.25 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;" +
      "color:#fff;text-shadow:1px 1px 0 rgba(0,0,0,.9);background:rgba(0,0,0,.42);" +
      "border:1px solid rgba(255,255,255,.16);border-radius:3px;padding:4px 7px;" +
      "pointer-events:none;letter-spacing:.2px;-webkit-user-select:none;user-select:none}" +
      "#fy-fps b{font-size:16px;font-weight:700;color:#9FE870}" +
      "#fy-fps span{display:block;font-size:10px;opacity:.72;font-weight:400}";
    D.head.appendChild(st);
    D.body.appendChild(el);
    return el;
  }

  function paint(fps, ms) {
    var e = ensure(), b = e.firstChild, s = e.lastChild;
    b.textContent = fps;
    b.style.color = fps >= 50 ? "#9FE870" : fps >= 30 ? "#FFD24A" : "#FF7A6A";
    s.textContent = ms + " ms";
  }

  function frame(t) {
    if (!on) { raf = 0; return; }
    if (!t0) t0 = t;
    frames++;
    var dt = t - t0;
    if (dt >= 500) {
      paint(Math.round(frames * 1000 / dt), (dt / frames).toFixed(1));
      frames = 0; t0 = t;
    }
    raf = W.requestAnimationFrame(frame);
  }

  function set(v) {
    on = !!v;
    var e = ensure();
    e.style.display = on ? "block" : "none";
    if (on) {
      if (!raf) { frames = 0; t0 = 0; raf = W.requestAnimationFrame(frame); }
    } else if (raf) {
      W.cancelAnimationFrame(raf); raf = 0;
    }
  }

  W.__fyFps = {
    set: set,
    get on() { return on; }
  };

  /* 引擎启动晚于本脚本：轮询到 opts 出现后按存档恢复 */
  var tries = 0;
  var timer = setInterval(function () {
    var g = W.__game;
    if (g && g.opts) { clearInterval(timer); set(g.opts.showFps === true); }
    else if (++tries > 240) clearInterval(timer);
  }, 250);

  D.addEventListener("visibilitychange", function () {
    if (D.hidden && raf) { W.cancelAnimationFrame(raf); raf = 0; }
    else if (!D.hidden && on && !raf) { frames = 0; t0 = 0; raf = W.requestAnimationFrame(frame); }
  });
})();
