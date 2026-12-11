/* fy-turbo.js — 「画质三 · 稳 60 帧」性能调速器
 * ------------------------------------------------------------------
 * 目标：在「画质三」（渲染距离 6 / 图形 1 / 云 1 / 粒子 1 / 材质 1 /
 * 光照贴图 mip2）这一套**固定画质参数**下，把帧率闭环到 60。
 *
 * 设计原则（为什么不靠“降画质”换帧率）：
 *  ① 画质三的所有档位参数（renderDistance / graphics / clouds /
 *     particles / smoothLighting / mipmap / 水面 / 实体距离）**一帧都不动**；
 *  ② 唯一连续可调的是渲染缓冲分辨率乘子 0.50~1.00（引擎 resize 里直接
 *     乘在最终画布尺寸上），像素量随乘子平方变化，是唯一无损可伸缩维度；
 *  ③ 只有在分辨率触底仍不达标时，才逐级关闭"后处理级"开销
 *     （图像重建 → 锐化 → 粒子生成），并在 HUD 标注，恢复后自动升回；
 *  ④ 区块网格上传按上一帧耗时让路：大帧当帧 0ms 预算，平稳时最多 6ms，
 *     避免「上传 2MB 网格」把 16.7ms 预算吃掉一半。
 *  ⑤ 调速判定用 EMA 平滑 + 尖峰隔离：孤立的 GC / 上传长帧不再误触发降档；
 *     升档比降档更保守（连续稳定窗口翻倍），消除「升上去又掉下来」的
 *     分辨率锯齿——那正是体感上一阵流畅一阵卡的主因。
 *
 * 与既有层的关系：
 *  · __ssTuner —— 自动 45 帧（超级流畅）。本模块在 customQuality 模式下工作，
 *    通过包装 __ssTuner.inject 在档位标称值上叠加分辨率系数，不改它的表；
 *  · fy-perf.js —— DynRes 只在 superSmooth 自动档生效，本模式与其互不干扰；
 *  · 关闭本模块（localStorage fy.turbo.v1.on=false）→ 立即还原用户分辨率为 1.0。
 */
(function () {
  "use strict";
  var W = window;
  var KEY = "fy.turbo.v1";
  var BASE_TIER = 2;            // 画质三（0-based 2）
  var TARGET = 60;
  var T_MS = 1000 / TARGET;
  var SLOW_MS = 17.2;           // 超过就降分辨率（留 0.5ms 余量给 vsync 抖动）
  var FAST_MS = 15.2;           // 低于就尝试升分辨率

  var cfg = { on: true, tier: BASE_TIER };
  try {
    var raw = JSON.parse(localStorage.getItem(KEY) || "null");
    if (raw && typeof raw === "object") {
      if (typeof raw.on === "boolean") cfg.on = raw.on;
      if (Number.isFinite(raw.tier)) cfg.tier = Math.max(0, Math.min(5, raw.tier | 0));
      if (typeof raw.base === "number") cfg.base = raw.base;
    }
  } catch (e) { }
  function saveCfg() { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { } }

  var st = {
    scale: 1,            // 分辨率系数（× 档位标称）
    level: 0,            // 0 正常 / 1 关图像重建 / 2 关锐化 / 3 停粒子生成
    ema: T_MS,
    win: [],
    lastDecision: 0,
    slow: 0, good: 0,
    fps: 60, frames: 0, secT: 0,
    scalePending: null,
    appliedTier: -1,
    active: false,
    lastFrameMs: T_MS,
    frameEma: T_MS   /*__FY_TURBO_SMOOTH__*/
  };
  function tuner() { return W.__ssTuner; }
  function game() { return W.__game; }
  function opts() { var g = game(); return g && g.opts; }

  function inGame() {
    var g = game();
    return !!(g && g.inWorld && g.spawned && !g.screen && !document.hidden);
  }

  /* ---------------- 分辨率系数 → opts ---------------- */
  function baseScale() {
    var t = tuner(), l = t && t.ladder && t.ladder[st.appliedTier >= 0 ? st.appliedTier : cfg.tier];
    var v = l && typeof l.resolutionScale === "number" ? l.resolutionScale : 0.7;
    return v;
  }
  function pushRes() {
    var g = game();
    if (!g || !g.opts) return;
    try {
      g.applyVideoOptions(false);
      g.resizePending = true;
    } catch (e) { }
  }
  function setScale(v) {
    v = Math.max(0.5, Math.min(1, Math.round(v * 100) / 100));
    if (v === st.scale) return;
    var now = performance.now();
    /* 改分辨率会重建 FBO / 上采样器，属于重操作：两次调整至少间隔 2.5s */
    if (st.lastScaleAt && now - st.lastScaleAt < 2500) return;
    st.scale = v;
    st.lastScaleAt = now;
    var g = game();
    if (g) g.resizePending = true;          // 只改渲染缓冲尺寸，不动画质选项
  }

  /* 包装 __ssTuner.inject：画质三参数照旧，只在分辨率上叠系数 + 兜底级联 */
  function installInject() {
    var t = tuner();
    if (!t || t.__fyTurboWrapped) return false;
    var orig = t.inject;
    t.inject = function (e) {
      var r = orig.apply(this, arguments);
      if (!r || !cfg.on || !r.customQuality) return r;
      var k = Math.max(0, Math.min(5, (r.customTier | 0)));
      st.appliedTier = k;
      /* 只接管「画质三」：用户手动选其它档位时完全尊重，不叠系数 */
      if (k !== cfg.tier) return r;
      /* 分辨率由 resMul 在引擎 resize 里统一叠加，这里不改 resolutionScale */
      /* 兜底级联：只动后处理，不动画质档位参数 */
      if (st.level >= 1) r.imageReconstruction = 0;
      if (st.level >= 2) r.sharpening = 0;
      if (st.level >= 3) r.particles = 0;
      return r;
    };
    t.__fyTurboWrapped = true;
    return true;
  }

  /* 让引擎在画质三档位上按 turbo 的系数走 */
  function activate() {
    var g = game(), o = opts();
    if (!g || !o) return false;
    if (o.halfTier) return false;
    if (!o.customQuality) {
      o.customQuality = true;
      o.customTier = cfg.tier;
      o.superSmooth = false;
      st.forcedCQ = true;
      try { g.saveOptions && g.saveOptions(); } catch (e) { }
    } else if (typeof o.customTier !== "number") {
      o.customTier = cfg.tier;
    }
    st.active = true;
    installInject();
    pushRes();
    return true;
  }

  /* ---------------- 帧时间闭环 ---------------- */
  function decide(now) {
    var w = st.win;
    if (w.length < 20) return;
    var sum = 0, worst = 0, miss = 0, spike = 0;
    for (var i = 0; i < w.length; i++) {
      sum += w[i];
      if (w[i] > worst) worst = w[i];
      if (w[i] > T_MS * 1.35) miss++;
      /* 尖峰：单帧超过 1.8×预算（GC / 区块上传 / 焦点切换），需隔离，
         否则一次 60ms 尖峰会把均值拉高，误判为持续慢帧而错误降档 */
      if (w[i] > T_MS * 1.8) spike++;
    }
    var mean = sum / w.length;
    var missRatio = miss / w.length;
    var spikeRatio = spike / w.length;
    w.length = 0;
    st.ema = st.ema * 0.5 + mean * 0.5;

    /* 主判据用 EMA（平滑掉单窗口抖动），不再用瞬时 mean。
       严重卡顿：EMA 远超预算 或 连续多帧 miss → 立即响应，不等 EMA 慢慢爬升。
       尖峰隔离：孤立尖峰（≤2 帧且 EMA 仍健康）不算慢帧。 */
    var severe = st.ema > SLOW_MS * 1.25 || missRatio > 0.30;
    var slow = severe || (st.ema > SLOW_MS && spikeRatio <= 0.10);
    var fast = !severe && st.ema < FAST_MS && missRatio < 0.05 && spikeRatio === 0;

    if (slow) {
      st.slow++; st.good = 0;
      /* 分辨率还有余量 → 先降分辨率 */
      if (st.scale > 0.551) {
        if (st.slow >= (severe ? 1 : 2)) { st.slow = 0; setScale(st.scale - 0.07); }
      } else if (st.slow >= (severe ? 2 : 3)) {
        /* 触底仍慢 → 關后处理级联 */
        st.slow = 0;
        if (st.level < 3) { st.level++; pushRes(); }
      }
    } else if (fast) {
      st.good++; st.slow = 0;
      /* 升档比降档更保守：升上去扛不住又降下来，会形成分辨率锯齿
         （体感=一阵流畅一阵卡）。连续稳定窗口翻倍才升，且升幅略收窄。 */
      if (st.good >= 8 && st.scale < 1) { st.good = 0; setScale(st.scale + 0.04); }
      else if (st.good >= 16 && st.level > 0) { st.good = 0; st.level--; pushRes(); }
    } else { st.slow = 0; st.good = 0; }
    st.lastDecision = now;
  }

  /* 由页面自己的 rAF 采样（与引擎主循环同源，不额外占用渲染预算） */
  var prev = 0, warm = 0, started = false;
  function loop(ts) {
    W.requestAnimationFrame(loop);
    if (!started) { started = true; prev = ts; return; }
    var dt = ts - prev; prev = ts;
    if (!(dt > 0 && dt < 500)) return;

    st.frames++; st.secT += dt;
    if (st.secT >= 1000) { st.fps = Math.round(st.frames * 1000 / st.secT); st.frames = 0; st.secT = 0; }

    var g = game(), o = opts();
    if (!cfg.on) { if (st.active) { st.active = false; setScale(1); } return; }
    if (!g || !g.opts) return;

    if (!o.customQuality) {
      warm = 0; st.win.length = 0; st.scale = 1; st.level = 0; st.active = false;
      return;
    }
    /* 用户切到「超级流畅」自动档：turbo 自动让位，不抢画质控制权 */
    if (o.superSmooth || o.halfTier) {
      warm = 0; st.win.length = 0; st.scale = 1; st.level = 0; st.active = false;
      if (st.forcedCQ && o.superSmooth) {
        st.forcedCQ = false;
        o.customQuality = false;
        pushRes();
      }
      return;
    }
    st.appliedTier = Math.max(0, Math.min(5, o.customTier | 0));
    if (st.appliedTier !== cfg.tier) { warm = 0; st.win.length = 0; return; }
    if (!installInject()) return;

    if (!inGame()) { warm = 0; st.win.length = 0; return; }
    warm += dt;
    if (warm < 4000) return;                 // 世界刚进来还在建区块，不测量

    st.win.push(dt);
    if (st.win.length > 120) st.win.shift();
    if (ts - st.lastDecision >= 900) decide(performance.now());
  }

  /* 区块网格上传预算：给主循环留出渲染时间 */
  function meshBudget() {
    if (!cfg.on || !st.active) return 4;
    /*__FY_TURBO_SMOOTH__*/ var ft = st.frameEma;   /* EMA 平滑：单帧尖峰不再让预算在 0↔7 间跳变 */
    if (ft > 24) return 0;       // 这一帧已经卡了，本帧不再上传
    if (ft > 19) return 2;
    if (ft < 11) return 7;       // 有余量，多补几块
    return 4;
  }

  /* 记录引擎每帧的实际耗时，供热预算与 HUD 使用 */
  function hookFrame() {
    var g = game();
    if (!g || g.__fyTurboFramed || typeof g.frame !== "function") return false;
    var orig = g.frame;
    g.frame = function (t) {
      var t0 = performance.now();
      var r = orig.apply(this, arguments);
      st.lastFrameMs = performance.now() - t0;
      /*__FY_TURBO_SMOOTH__*/ st.frameEma = st.frameEma * 0.65 + st.lastFrameMs * 0.35;
      return r;
    };
    g.__fyTurboFramed = true;
    return true;
  }

  function status() {
    return {
      on: cfg.on, active: st.active, tier: st.appliedTier, scale: st.scale,
      level: st.level, fps: st.fps, ema: Math.round(st.ema * 10) / 10,
      base: baseScale(), res: opts() ? opts().resolutionScale : 0,
      meshBudget: meshBudget()
    };
  }
  function badge() {
    if (!cfg.on) return "60 关";
    var lv = ["", "·R", "·RS", "·P"][st.level] || "";
    return "3档 60 " + Math.round(st.scale * 100) + "%" + lv;
  }

  W.__fyTurbo = {
    cfg: cfg,
    /** 引擎 resize 里调用：渲染缓冲线性乘子 */
    resMul: function () {
      return (cfg.on && st.active && st.appliedTier === cfg.tier) ? st.scale : 1;
    },
    status: status,
    badge: badge,
    meshBudget: meshBudget,
    get scale() { return st.scale; },
    get level() { return st.level; },
    get fps() { return st.fps; },
    set: function (on) {
      cfg.on = !!on; saveCfg();
      if (!cfg.on) {
        st.level = 0; st.scale = 1; st.lastScaleAt = 0; st.active = false;
        var g = game(), o = opts();
        if (g && o) {
          if (st.forcedCQ) { o.customQuality = false; st.forcedCQ = false; }
          try { g.applyVideoOptions(false); g.resizePending = true; g.saveOptions && g.saveOptions(); } catch (e) { }
        }
      } else {
        warm = 0;
        activate();
      }
      return cfg;
    },
    setTier: function (n) {
      n = Math.max(0, Math.min(5, n | 0));
      cfg.tier = n; saveCfg();
      var o = opts();
      if (o) { o.customTier = n; pushRes(); }
      return cfg;
    },
    /** 供测试：注入一帧耗时 */
    _feed: function (dt) { st.win.push(dt); decide(performance.now()); },
    /** 供测试：解除分辨率调整冷却 */
    _unlock: function () { st.lastScaleAt = 0; },
    _reset: function () {
      st.win.length = 0; st.slow = st.good = 0; st.scale = 1;
      st.level = 0; st.lastDecision = 0; st.lastScaleAt = 0;
      st.frameEma = T_MS;/*__FY_TURBO_SMOOTH__*/
    }
  };

  /* 引擎就绪后尽早挂钩 */
  var tries = 0;
  var timer = setInterval(function () {
    var g = game();
    if (g && g.opts) {
      hookFrame();
      installInject();
      if (cfg.on && !g.opts.halfTier && !g.opts.superSmooth &&
          !g.opts.customQuality) activate();
      clearInterval(timer);
    } else if (++tries > 400) clearInterval(timer);
  }, 200);

  W.requestAnimationFrame(loop);
  W.addEventListener("visibilitychange", function () {
    st.win.length = 0;
    if (!document.hidden) warm = 0;
  });
})();
