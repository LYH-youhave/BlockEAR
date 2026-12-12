/* fy-perf.js — 画质自适应 + 移动端适配增强
 * ------------------------------------------------------------------
 * 自适应画质按本项目的
 * __ssTuner（6 档 ladder / 45 帧目标）重写，保持「独立附加层、默认可关、
 * 不改一行引擎源码」：
 *
 *  ① 设备检测 detectPreset 思想：GPU 名（软件/独显）、核心数、内存、
 *     触摸设备分类（phone/tablet/touchpc/pc）、DPR → 推荐档位。
 *  ② DynRes 动态分辨率：包装 __ssTuner.inject，在档位标称分辨率上
 *     叠加 0.5~1.0 的系数；连续慢窗才降、降后无效则回滚（trial）、
 *     连续快窗才升、升温/升档有冷却，避免来回抖动。
 *  ③ FramePacer 思想：采样屏幕刷新率；高刷手机默认 60 帧上限；
 *     无操作 >60s 降到 30、>600s 降到 10、暂停/切后台降到 30；
 *     手机持续跟不上时一次性回退 60（发热保护）。
 *     临时帧率上限只改内存 opts，包装 saveOptions 保证不写进存档。
 *  ④ TouchDevice 思想：精确的触摸设备分类，手机默认不超过 4 档，
 *     未设置的移动端自动打开 mobileOpt。
 *
 * 所有能力默认开启但只在「超级流畅」自动档生效；自定义画质 / 0.5 档 /
 * WebGPU 后端下自动让位，绝不干扰原有渲染方式。
 */
(function () {
  "use strict";
  var W = window;
  var KEY = "fy.perf.v1";
  var TARGET_MS = 1000 / 45;          // 与 __ssTuner 的 45 帧目标一致

  var cfg = { enabled: true, dynRes: true, frameCap: true };
  try {
    var o = JSON.parse(localStorage.getItem(KEY) || "null");
    if (o && typeof o === "object") {
      if (typeof o.enabled === "boolean") cfg.enabled = o.enabled;
      if (typeof o.dynRes === "boolean") cfg.dynRes = o.dynRes;
      if (typeof o.frameCap === "boolean") cfg.frameCap = o.frameCap;
    }
  } catch (e) { }
  function saveCfg() { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { } }

  /* ---------------- ① 设备检测 ---------------- */
  var devCache = null;
  function device() {
    if (devCache) return devCache;
    var ua = navigator.userAgent || "", pts = navigator.maxTouchPoints || 0;
    var uad = navigator.userAgentData;
    var mobile = !!(uad && uad.mobile) || /Android|iPhone|iPod|Mobile|HarmonyOS|OpenHarmony/i.test(ua);
    var tablet = /iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) ||
      (/Macintosh/.test(ua) && pts > 1);
    var kind = mobile ? (tablet ? "tablet" : "phone") : (pts > 0 || "ontouchstart" in W ? "touchpc" : "pc");
    var gpu = "";
    try {
      var gl = W.__game && W.__game.gl;
      if (gl) {
        var ext = gl.getExtension && gl.getExtension("WEBGL_debug_renderer_info");
        gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || "") :
          String((gl.getParameter && gl.getParameter(gl.RENDERER)) || "");
      }
    } catch (e) { }
    var g = gpu.toLowerCase();
    devCache = {
      kind: kind, mobile: kind === "phone" || kind === "tablet",
      cores: navigator.hardwareConcurrency || 4,
      mem: navigator.deviceMemory || 0,
      dpr: W.devicePixelRatio || 1,
      gpu: gpu || "未知显卡",
      software: /swiftshader|llvmpipe|software|basic render|microsoft basic|angle \(google/i.test(g),
      discrete: /nvidia|geforce|rtx|gtx|quadro|radeon (rx|pro)|rx \d{3,4}|arc\(tm\)|apple m\d/i.test(g)
    };
    return devCache;
  }

  /** 推荐档位（0..5），供主界面「画质引导」与首次进入使用。 */
  function recommend() {
    var d = device(), s = 0;
    s += d.cores >= 8 ? 2 : d.cores >= 5 ? 1 : 0;
    s += d.mem >= 8 ? 2 : d.mem >= 4 ? 1 : 0;
    s += d.dpr <= 1.5 ? 1 : d.dpr >= 2.5 ? -1 : 0;
    if (d.software) s -= 3;
    if (d.discrete) s += 2;
    if (d.kind === "phone") s -= 2;
    else if (d.kind === "tablet") s -= 1;
    var tuner = W.__ssTuner;
    var ema = tuner && tuner.active ? tuner.ema : 0;
    if (ema > 30) s -= 2; else if (ema > 0 && ema < 17) s += 1;
    var tier = s >= 6 ? 5 : s >= 4 ? 4 : s >= 2 ? 3 : s >= 0 ? 2 : s >= -2 ? 1 : 0;
    if (d.kind === "phone") tier = Math.min(tier, 3);   // 手机绝不默认极高
    if (d.software) tier = Math.min(tier, 1);           // 软件渲染直接最低
    return { tier: tier, score: s, ema: ema, device: d };
  }

  /** 一次性应用推荐：只动「超级流畅」自动档，不覆盖手动画质。 */
  function applyRecommendation(tier, half) {
    var g = W.__game, tuner = W.__ssTuner;
    if (!g || !g.opts) return false;
    try {
      var o = g.opts;
      o.customQuality = false;
      o.halfTier = !!half;
      o.superSmooth = !half;
      o.mobileOpt = o.mobileOpt !== false;
      if (half) { if (W.__fyBackend) W.__fyBackend.apply(o); }
      else if (tuner) { tuner.force(Math.max(0, Math.min(5, tier | 0))); }
      g.applyVideoOptions(false);
      g.resizePending = true;
      if (g.saveOptions) g.saveOptions();
      return true;
    } catch (e) { return false; }
  }

  /* ---------------- ② DynRes 动态分辨率 ---------------- */
  var dyn = {
    scale: 1, n: 0, sum: 0, miss: 0, slow: 0, good: 0,
    last: 0, lastChange: 0, trial: null, hz: 60, frames: 0
  };
  function tuner() { return W.__ssTuner; }
  function autoMode() {
    var g = W.__game, o = g && g.opts;
    return !!(o && o.superSmooth && !o.customQuality && !o.halfTier);
  }
  function applyVideo() {
    try {
      var g = W.__game;
      if (g) { g.applyVideoOptions(false); g.resizePending = true; }
    } catch (e) { }
  }
  function setScale(v) {
    v = Math.max(0.5, Math.min(1, Math.round(v * 100) / 100));
    if (v === dyn.scale) return;
    dyn.scale = v;
    dyn.lastChange = performance.now();
    applyVideo();
  }
  function dynFrame(dt) {
    if (!cfg.enabled || !cfg.dynRes || !autoMode()) {
      if (dyn.scale !== 1) setScale(1);
      return;
    }
    dyn.n++; dyn.sum += dt;
    if (dt > TARGET_MS * 1.3) dyn.miss++;
    var now = performance.now();
    if (now - dyn.last < 1200) return;
    if (dyn.n < 12) { dyn.last = now; return; }
    var mean = dyn.sum / dyn.n, miss = dyn.miss / dyn.n;
    dyn.n = 0; dyn.sum = 0; dyn.miss = 0; dyn.last = now;
    var slow = mean > TARGET_MS * 1.12 || miss > 0.12;
    var fast = mean < TARGET_MS * 0.74 && miss < 0.03;

    /* 试探回滚：降分辨率后两个窗口没有明显变快，说明瓶颈不在像素，还原 */
    if (dyn.trial) {
      dyn.trial.n++;
      if (dyn.trial.n >= 2) {
        if (mean >= dyn.trial.before * 0.93) {
          setScale(dyn.trial.from);
          dyn.noRaiseUntil = now + 20000;
        }
        dyn.trial = null;
        dyn.slow = dyn.good = 0;
        return;
      }
    }
    if (slow) {
      dyn.slow++; dyn.good = 0;
      if (dyn.slow >= 2 && dyn.scale > 0.5 && now - dyn.lastChange > 2500) {
        dyn.trial = { from: dyn.scale, before: mean, n: 0 };
        dyn.slow = 0;
        setScale(dyn.scale - 0.1);
      }
    } else if (fast) {
      dyn.good++; dyn.slow = 0;
      if (dyn.good >= 3 && dyn.scale < 1 && now - dyn.lastChange > 4000 &&
          (!dyn.noRaiseUntil || now > dyn.noRaiseUntil)) {
        dyn.good = 0;
        setScale(dyn.scale + 0.05);
      }
    } else { dyn.slow = 0; dyn.good = 0; }
  }
  dyn.noRaiseUntil = 0;

  /* 包装 inject：只在自动档叠加系数，且每次从档位标称值重算，不累积污染存档 */
  function installInject() {
    var t = tuner();
    if (!t || t.__fyPerfWrapped) return false;
    var orig = t.inject;
    t.inject = function (e) {
      var r = orig.apply(this, arguments);
      if (!r || !cfg.enabled || !cfg.dynRes || dyn.scale === 1) return r;
      if (r.customQuality || !r.superSmooth || r.halfTier) return r;
      var ladder = t.ladder && t.ladder[t.tier];
      var base = ladder && typeof ladder.resolutionScale === "number" ? ladder.resolutionScale : null;
      if (base == null) return r;
      r.resolutionScale = Math.max(0.35, Math.min(1, Math.round(base * dyn.scale * 100) / 100));
      return r;
    };
    t.__fyPerfWrapped = true;
    return true;
  }

  /* ---------------- ③ 帧率上限 / AFK / 发热 ---------------- */
  var cap = {
    base: null, applied: null, lastInput: Date.now(),
    hz: 60, thermalLow: 0, thermalDone: false, sampled: 0, gaps: []
  };
  ["pointerdown", "pointermove", "keydown", "touchstart", "wheel"].forEach(function (ev) {
    W.addEventListener(ev, function () { cap.lastInput = Date.now(); }, { passive: true });
  });
  function idleLevel() {
    var idle = Date.now() - cap.lastInput;
    return idle > 600000 ? 2 : idle > 60000 ? 1 : 0;
  }
  function desiredCap() {
    var g = W.__game, o = g && g.opts;
    if (!o) return null;
    var user = cap.base == null ? (o.maxFps | 0) : cap.base;
    if (cap.base == null) cap.base = user;
    if (document.hidden) return Math.min(user, 30);
    var lv = idleLevel();
    if (lv === 2) return Math.min(user, 10);
    if (lv === 1) return Math.min(user, 30);
    var scr = g.screen;
    if (scr && typeof scr.isPauseScreen === "function" && scr.isPauseScreen())
      return Math.min(user, 30);
    /* 手机端一律按 60 帧跑：120Hz 屏上渲染 120 帧方块世界只会换来发热，
       热降频后反而更卡。存档里的用户设置不动（saveGuard 只改运行期值）。 */
    if (device().mobile && (user === 0 || user > 60)) return 60;
    return user;
  }
  function applyCap() {
    if (!cfg.enabled || !cfg.frameCap) { restoreCap(); return; }
    var g = W.__game, o = g && g.opts;
    if (!o || !cfg.frameCap) return;
    var want = desiredCap();
    if (want == null) return;
    if (cap.applied === want) return;
    cap.applied = want;
    o.maxFps = want;
  }
  function restoreCap() {
    var g = W.__game, o = g && g.opts;
    if (o && cap.base != null && cap.applied != null) o.maxFps = cap.base;
    cap.applied = null;
  }
  /* 存档里必须保留用户设定的帧率，不能把 AFK 临时降帧写进去 */
  function installSaveGuard() {
    var g = W.__game;
    if (!g || g.__fyPerfSaveGuard || typeof g.saveOptions !== "function") return;
    var orig = g.saveOptions;
    g.saveOptions = function () {
      var cur = this.opts && this.opts.maxFps;
      if (cap.applied != null && cap.base != null && this.opts) this.opts.maxFps = cap.base;
      try { return orig.apply(this, arguments); }
      finally { if (cap.applied != null && this.opts) this.opts.maxFps = cur; }
    };
    g.__fyPerfSaveGuard = true;
  }
  function thermalCheck(fps) {
    if (!cfg.enabled || !cfg.frameCap || cap.thermalDone || !device().mobile) return;
    var g = W.__game, o = g && g.opts;
    if (!o || (o.maxFps | 0) <= 60) return;
    if (fps > 0 && fps < 48) cap.thermalLow += 1.2;
    else cap.thermalLow = 0;
    if (cap.thermalLow > 30) {
      cap.thermalDone = true;
      cap.base = 60;
      o.maxFps = 60;
      try { if (g.saveOptions) g.saveOptions(); } catch (e) { }
      try { W.__fyCommunity && W.__fyCommunity.toast("手机有点热，帧率上限降到 60 帧"); } catch (e) { }
    }
  }

  /* ---------------- 主循环（独立 rAF 采样，零引擎耦合） ---------------- */
  var prevTs = 0, warmup = 0, started = false;
  function loop(ts) {
    W.requestAnimationFrame(loop);
    if (!started) { started = true; prevTs = ts; return; }
    var dt = ts - prevTs;
    prevTs = ts;
    if (!(dt > 0 && dt < 500)) return;

    /* 屏幕刷新率采样：取前 50 个间隔的中位数，映射到常见档 */
    if (cap.sampled < 50) {
      cap.gaps.push(dt);
      cap.sampled++;
      if (cap.sampled === 50) {
        var a = cap.gaps.slice().sort(function (x, y) { return x - y; });
        var med = a[Math.floor(a.length / 2)];
        var raw = med > 0 ? 1000 / med : 60;
        var std = [60, 75, 90, 120, 144, 165];
        cap.hz = std.reduce(function (p, c) { return Math.abs(c - raw) < Math.abs(p - raw) ? c : p; }, 60);
      }
    }
    warmup += dt;
    if (warmup < 5000) return;                       // 预热：世界还没建好不测量

    var g = W.__game;
    installInject();
    installSaveGuard();
    if (!g || !g.inWorld) return;
    dynFrame(dt);
    applyCap();
    thermalCheck(dt > 0 ? 1000 / dt : 0);
  }

  /* 移动端首次进入：未设置过就打开 mobileOpt，并把高刷屏默认帧率压到 60。
     参考 mobile.js「60 fps on high refresh phones unless 90/120 chosen」。
     只做一次（写独立标记），用户之后在设置里改不会被覆盖。 */
  function mobileDefaults() {
    if (!device().mobile) return;
    var g = W.__game, o = g && g.opts;
    if (!o) return;
    try {
      var raw = JSON.parse(localStorage.getItem("mc.options") || "null");
      if (!raw || raw.mobileOpt === undefined) o.mobileOpt = true;
      var doneKey = "fy.perf.mobileFpsDone";
      if (!localStorage.getItem(doneKey)) {
        localStorage.setItem(doneKey, "1");
        if (!raw || raw.maxFps === undefined) o.maxFps = 60;
      }
    } catch (e) { }
  }

  W.__fyPerf = {
    cfg: cfg,
    device: device,
    recommend: recommend,
    applyRecommendation: applyRecommendation,
    idleLevel: idleLevel,
    get scale() { return dyn.scale; },
    get hz() { return cap.hz; },
    get cap() { return cap.applied; },
    status: function () {
      var r = recommend();
      return {
        enabled: cfg.enabled, dynRes: cfg.dynRes, frameCap: cfg.frameCap,
        scale: dyn.scale, hz: cap.hz, cap: cap.applied, idle: idleLevel(),
        tier: r.tier, score: r.score, device: r.device
      };
    },
    setCfg: function (patch) {
      if (!patch || typeof patch !== "object") return cfg;
      ["enabled", "dynRes", "frameCap"].forEach(function (k) {
        if (typeof patch[k] === "boolean") cfg[k] = patch[k];
      });
      if (!cfg.enabled || !cfg.frameCap) restoreCap();
      if (!cfg.enabled || !cfg.dynRes) { setScale(1); dyn.trial = null; }
      saveCfg();
      return cfg;
    },
    /** 供测试：直接推进一帧 */
    _frame: dynFrame,
    _setScale: setScale
  };

  mobileDefaults();
  W.requestAnimationFrame(loop);
})();
