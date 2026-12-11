/* fy-controls.js — 方域纪元 · 全端控制配置核心
 * ------------------------------------------------------------------
 * 本模块只负责「配置数据 + 触屏布局 hook + 遥控器/手柄映射 + 按键捕获」。
 * 界面由引擎原生控件屏呈现（FyCtlTouchScreen / FyCtlPadScreen，见 entry-v2.js），
 * 与「视频设置 / 控制设置 / 按键绑定」使用同一套 Vs / ob / DCt / Ht / ia 控件，
 * 因此观感、焦点导航、遥控器操作都与游戏内既有设置界面一致。
 *
 * 配置保存在 localStorage["mc.controls.v1"]，各端独立保存、互不影响。
 * 键盘改绑交回引擎原有「按键绑定」屏（AFe），此处不再重复实现。
 */
(function () {
  'use strict';

  var W = window;
  var STORE = 'mc.controls.v1';

  /* ---------------- 默认配置 ---------------- */
  var TOUCH_KEYS = ['stick', 'jump', 'sneak', 'pause', 'close', 'hotbar', 'more', 'debug', 'digBtn', 'placeBtn'];/*__FY_SPLIT_KEYS__*/
  var TOUCH_LABEL = {
    stick: '移动摇杆', jump: '跳跃 / 上升', sneak: '潜行 / 下降',
    pause: '暂停', close: '关闭', hotbar: '快捷栏', more: '背包', debug: 'F3 调试屏', digBtn: '挖掘键', placeBtn: '放置键'
  };
  var REMOTE_ACTIONS = [
    ['up', '上'], ['down', '下'], ['left', '左'], ['right', '右'],
    ['center', '确定'], ['menu', '菜单 / 切换模式'], ['back', '返回']
  ];
  var PAD_ACTIONS = [
    ['center', '确定（A）'], ['back', '返回（B）'], ['place', '放置（X）'],
    ['jump', '跳跃（Y）'], ['menu', '菜单（Start）'],
    ['up', '十字键 上'], ['down', '十字键 下'],
    ['left', '十字键 左'], ['right', '十字键 右']
  ];

  function touchDefaults() {
    var o = {};
    for (var i = 0; i < TOUCH_KEYS.length; i++) {
      o[TOUCH_KEYS[i]] = { dx: 0, dy: 0, scale: 1, alpha: 1, show: true };
    }
    return o;
  }

  function defaults() {
    return {
      v: 1,
      splitActions: false,/*__FY_SPLIT_CFG__*/
      touch: touchDefaults(),
      remote: {
        up: [19], down: [20], left: [21], right: [22],
        center: [23, 66, 160, 32], menu: [82, 165, 176], back: [4, 8, 27]
      },
      pad: {
        enabled: true, deadzone: 0.18, lookSpeed: 7.2,
        buttons: {
          center: 0, back: 1, place: 2, jump: 3, menu: 9,
          up: 12, down: 13, left: 14, right: 15
        },
        axisMoveX: 0, axisMoveY: 1, axisLookX: 2, axisLookY: 3
      }
    };
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function merge(dst, src) {
    if (!src || typeof src !== 'object') return dst;
    for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k)) {
      var v = src[k];
      if (v && typeof v === 'object' && !Array.isArray(v) &&
          dst[k] && typeof dst[k] === 'object' && !Array.isArray(dst[k])) merge(dst[k], v);
      else dst[k] = v;
    }
    return dst;
  }

  var cfg = defaults();
  function load() {
    cfg = defaults();
    try {
      var raw = localStorage.getItem(STORE);
      if (raw) merge(cfg, JSON.parse(raw));
    } catch (e) {}
    return cfg;
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(cfg)); } catch (e) {}
  }
  load();

  /* ---------------- 端类型 ---------------- */
  function isTv() {
    try {
      if (W.__FY_TV__ === true) return true;
      var q = new URLSearchParams(W.location.search);
      var v = (q.get('tv') || '').toLowerCase();
      if (v && v !== '0' && v !== 'false') return true;
      var ua = (W.navigator.userAgent || '').toLowerCase();
      if (/leanback|android tv|androidtv|aft[nms]|smarttv|smart-tv|googletv|appletv|tizen|webos/.test(ua)) return true;
    } catch (e) {}
    return false;
  }
  function hasTouch() {
    try {
      if ((W.navigator.maxTouchPoints || 0) > 0) return true;
      if ('ontouchstart' in W) return true;
      var g = W.__game;
      if (g && g.input && g.input.touch) return true;
    } catch (e) {}
    return false;
  }
  function kind() {
    if (isTv()) return 'tv';
    if (hasTouch()) return 'touch';
    return 'keyboard';
  }

  /* ---------------- 对外读取 ---------------- */
  function isSplit() { return cfg.splitActions === true; }/*__FY_SPLIT_ISFUNC__*/
  function getRemoteMap() { return clone(cfg.remote); }
  function getPadMap() { return clone(cfg.pad); }
  function getTouchCfg() { return clone(cfg.touch); }
  function touchLabels() { return clone(TOUCH_LABEL); }
  function touchKeys() { return TOUCH_KEYS.slice(); }
  function remoteActions() { return clone(REMOTE_ACTIONS); }
  function padActions() { return clone(PAD_ACTIONS); }

  function game() { return W.__game || null; }

  /* ---------------- 触屏布局 hook ----------------
     layout() 同时被绘制与命中检测使用，改返回值即可同时改变显示与可点区域。
     sprite() 仅在触屏控件渲染期间包装，按纹理名套用该按键的透明度。 */
  var touchHooked = false;
  var spriteOwner = { stick: ['touch_stick', 'touch_knob', 'touch_knob_lit'],
                      jump: ['touch_jump', 'touch_ascend', 'touch_jump_lit', 'touch_ascend_lit'],
                      sneak: ['touch_sneak', 'touch_descend', 'touch_sneak_lit', 'touch_descend_lit'],
                      pause: ['touch_pause', 'touch_pause_lit'],
                      close: ['touch_close', 'touch_close_lit'] };

  function alphaFor(name) {
    if (name === 'hotbar') return cfg.touch.more ? cfg.touch.more.alpha : 1;
    for (var k in spriteOwner) if (Object.prototype.hasOwnProperty.call(spriteOwner, k)) {
      var list = spriteOwner[k];
      for (var i = 0; i < list.length; i++) if (list[i] === name) {
        return cfg.touch[k] ? cfg.touch[k].alpha : 1;
      }
    }
    return 1;
  }

  function patchLayout(L, gw, gh) {
    if (!L) return L;
    for (var i = 0; i < TOUCH_KEYS.length; i++) {
      var key = TOUCH_KEYS[i], c = cfg.touch[key], r = L[key];
      if (!c || !r || typeof r.x !== 'number') continue;
      if (c.show === false) {
        r.x = -100000; r.y = -100000; r.w = 0; r.h = 0;
        continue;
      }
      var w0 = r.w, h0 = r.h;
      r.w = Math.max(0, w0 * c.scale);
      r.h = Math.max(0, h0 * c.scale);
      r.x += c.dx * gw - (r.w - w0) / 2;
      r.y += c.dy * gh - (r.h - h0) / 2;
    }
    if (cfg.splitActions !== true) {
      var sk = ['digBtn', 'placeBtn'];
      for (var j = 0; j < sk.length; j++) {
        var sr = L[sk[j]];
        if (sr) { sr.x = -100000; sr.y = -100000; sr.w = 0; sr.h = 0; }
      }
    }/*__FY_SPLIT_PATCH__*/
    if (typeof L.hotbarScale === 'number' && cfg.touch.hotbar) {
      L.hotbarScale = L.hotbarScale * cfg.touch.hotbar.scale;
    }
    if (L.more && cfg.touch.more && cfg.touch.more.show === false) {
      L.more.x = -100000; L.more.y = -100000; L.more.w = 0; L.more.h = 0;
    }
    return L;
  }

  function installTouchHooks() {
    if (touchHooked) return true;
    var g = game();
    if (!g || !g.touch || typeof g.touch.layout !== 'function') return false;
    var t = g.touch;
    if (t.__fyCtlInstalled) { touchHooked = true; return true; }

    var origLayout = t.layout;
    t.__fyCtlOrigLayout = origLayout;
    t.layout = function () {
      var L = origLayout.call(this);
      var gw = (g.gui && g.gui.width) || W.innerWidth || 1280;
      var gh = (g.gui && g.gui.height) || W.innerHeight || 720;
      return patchLayout(L, gw, gh);
    };

    var origRender = t.render;
    t.render = function (gui, e) {
      var need = false;
      for (var i = 0; i < TOUCH_KEYS.length; i++) {
        if (cfg.touch[TOUCH_KEYS[i]] && cfg.touch[TOUCH_KEYS[i]].alpha < 0.999) { need = true; break; }
      }
      if (!need) return origRender.call(this, gui, e);
      var origSprite = gui.sprite;
      gui.sprite = function (name) {
        var a = alphaFor(name);
        if (a >= 0.999) return origSprite.apply(gui, arguments);
        var args = Array.prototype.slice.call(arguments);
        if (typeof name === 'string' && name.indexOf('touch_') === 0 &&
            args.length >= 10 && typeof args[9] === 'number') {
          args[9] = args[9] * a;
        } else if (name === 'hotbar' && args.length === 9) {
          args.push(a);
        } else {
          return origSprite.apply(gui, arguments);
        }
        return origSprite.apply(gui, args);
      };
      try { return origRender.call(this, gui, e); }
      finally { gui.sprite = origSprite; }
    };

    t.__fyCtlInstalled = true;
    touchHooked = true;
    return true;
  }

  /* ---------------- 遥控器 / 手柄映射 ---------------- */
  function notifyTv() {
    if (W.__fyTV && typeof W.__fyTV.reload === 'function') {
      try { W.__fyTV.reload(); } catch (e) {}
    }
    if (W.__fyGamepad && typeof W.__fyGamepad.reload === 'function') {
      try { W.__fyGamepad.reload(); } catch (e) {}
    }
  }
  function notifyChange() { if (onCaptureEndFn) { try { onCaptureEndFn(); } catch (e) {} } }

  function bindRemote(action, code) {
    if (!action || !cfg.remote[action]) return false;
    var c = Number(code);
    if (!isFinite(c) || c <= 0) return false;
    var a = cfg.remote[action];
    if (a.indexOf(c) < 0) a.push(c);
    save(); notifyTv();
    return true;
  }
  function clearRemote(action) {
    if (!action || !cfg.remote[action]) return false;
    cfg.remote[action] = [];
    save(); notifyTv();
    return true;
  }
  function bindPad(action, idx) {
    if (!action || !cfg.pad.buttons || !(action in cfg.pad.buttons)) return false;
    var n = Number(idx);
    if (!isFinite(n) || n < 0) return false;
    cfg.pad.buttons[action] = n;
    save(); notifyTv();
    return true;
  }
  function resetItem(group, key) {
    var d = defaults();
    if (group === 'touch' && cfg.touch[key] && d.touch[key]) {
      cfg.touch[key] = d.touch[key]; save(); apply(); return true;
    }
    if (group === 'remote' && cfg.remote[key] && d.remote[key]) {
      cfg.remote[key] = d.remote[key]; save(); notifyTv(); return true;
    }
    return false;
  }
  function resetTouch() { cfg.touch = touchDefaults(); save(); apply(); return true; }
  function resetMaps() {
    var d = defaults(); cfg.remote = d.remote; cfg.pad = d.pad;
    save(); notifyTv(); return true;
  }

  function set(patch) {
    if (patch && typeof patch === 'object') merge(cfg, patch);
    save(); apply();
    return clone(cfg);
  }
  /* 拖动改键位时每帧调用：只改内存，不写 localStorage、不广播，
     松手时再 commit() 落盘，避免高频写入卡顿。 */
  function setLive(patch) {
    if (patch && typeof patch === 'object') merge(cfg, patch);
    return clone(cfg);
  }
  function commit() { save(); notifyTv(); }
  function reset() {
    cfg = defaults();
    save(); apply();
    return clone(cfg);
  }
  function apply() {
    installTouchHooks();
    notifyTv();
  }

  /* 引擎就绪后自动装 hook（游戏启动晚于本脚本） */
  var hookTimer = 0, hookTries = 0;
  function waitHooks() {
    if (touchHooked) return;
    if (installTouchHooks() || ++hookTries > 150) { clearInterval(hookTimer); return; }
  }
  hookTimer = setInterval(waitHooks, 200);
  apply();

  /* ---------------- 按键 / 手柄捕获 ---------------- */
  var capture = null, capTargets = null, onCaptureEndFn = null;
  function onCaptureEnd(fn) { onCaptureEndFn = (typeof fn === 'function') ? fn : null; }
  function startCapture(type, action) {
    capture = { type: type, action: action };
    if (type === 'pad') capTargets = { at: Date.now() };
    else capTargets = null;
  }
  function endCapture() {
    var had = !!capture;
    capture = null; capTargets = null;
    if (had) notifyChange();
  }
  /* 电视宿主经 __fyTV.onKey() 送来键码：捕获态下优先交给映射编辑器 */
  function captureRemoteCode(code, action) {
    if (!capture || capture.type !== 'remote') return false;
    if (action === 1) return true;
    var c = Number(code);
    if (isFinite(c) && c > 0) bindRemote(capture.action, c);
    endCapture();
    return true;
  }
  function onCaptureKey(e) {
    if (!capture || capture.type !== 'remote') return;
    e.preventDefault(); e.stopPropagation();
    var c = e.keyCode || e.which || 0;
    if (c) bindRemote(capture.action, c);
    endCapture();
  }
  W.addEventListener('keydown', onCaptureKey, true);

  function padSnapshot() {
    if (!W.navigator.getGamepads) return null;
    try { return W.navigator.getGamepads(); } catch (e) { return null; }
  }
  function pollCapturePad() {
    if (!capture || capture.type !== 'pad' || !capTargets) return;
    var ps = padSnapshot(); if (!ps) return;
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i]; if (!p) continue;
      for (var j = 0; j < p.buttons.length; j++) {
        var b = p.buttons[j];
        if (b && (b.pressed || (typeof b.value === 'number' && b.value > 0.5))) {
          bindPad(capture.action, j);
          endCapture();
          return;
        }
      }
    }
  }
  setInterval(pollCapturePad, 90);

  /* ---------------- 原生屏开关（兼容壳） ---------------- */
  function open(section) {
    var g = game(), S = W.__fyCtlScreens;
    if (!g || !S || typeof g.setScreen !== 'function') return false;
    try {
      var s = section || (kind() === 'tv' ? 'pad' : kind() === 'touch' ? 'touch' : 'pad');
      if (s === 'tv') s = 'pad';
      var K = (s === 'pad' || s === 'keys') ? S.pad : S.touch;
      if (!K) return false;
      g.setScreen(new K(g, g.screen));
      return true;
    } catch (e) { return false; }
  }
  function isOpen() {
    var g = game();
    return !!(g && g.screen && g.screen.fyCtlScreen);
  }
  function close() {
    var g = game();
    if (!g || !isOpen()) return false;
    try { g.setScreen(g.screen.parent || null); return true; } catch (e) { return false; }
  }

  /* ---------------- 对外接口 ---------------- */
  W.__fyControls = {
    open: open, close: close, isOpen: isOpen,
    get: function () { return clone(cfg); },
    set: set, setLive: setLive, commit: commit, reset: reset, apply: apply,
    resetItem: resetItem, resetTouch: resetTouch, resetMaps: resetMaps,
    getRemoteMap: getRemoteMap, getPadMap: getPadMap, getTouchCfg: getTouchCfg,
    touchKeys: touchKeys, touchLabels: touchLabels,
    remoteActions: remoteActions, padActions: padActions,
    kind: kind, isTv: isTv, hasTouch: hasTouch,
    isSplit: isSplit,/*__FY_SPLIT_EXPORT__*/
    bindRemote: bindRemote, clearRemote: clearRemote, bindPad: bindPad,
    captureRemoteCode: captureRemoteCode,
    patchLayout: patchLayout, alphaFor: alphaFor,
    startCapture: startCapture, endCapture: endCapture, onCaptureEnd: onCaptureEnd,
    get capture() { return capture ? clone(capture) : null; },
    get status() {
      return {
        kind: kind(), open: isOpen(), touchHooked: touchHooked,
        capture: capture ? capture.type : null,
        screen: isOpen() ? 'native' : ''
      };
    }
  };
})();
