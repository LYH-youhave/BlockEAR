/* fy-gamepad.js — 方域纪元 · 全端手柄输入层
 * ------------------------------------------------------------------
 * 与端类型无关：网页 / 桌面 / 手机 / 电视只要浏览器提供了 Gamepad API，
 * 本模块就把手柄翻译成两类事件，不画 HUD、不做模式切换、不劫持 DOM 焦点：
 *
 *   onAction(action, down)      按钮按下 / 抬起
 *   onAxes(mx, my, lx, ly)      左摇杆移动量 / 右摇杆视角量（已过死区）
 *
 * 默认动作映射、摇杆编号、死区、视角速度均来自「控制设置」的 pad 配置。
 * 电脑 / 网页端直接使用本模块的默认处理器：左摇杆移动、右摇杆转视角、
 * A 确定（短按放置 / 互动 / 攻击、长按挖掘 / 使用）、B 返回、X 放置、
 * Y 跳跃、Start 菜单、十字键在界面中导航 / 游戏中按方向移动。
 * 电视端由 fy-tv.js 订阅 onAction 接管语义，遥控器 HUD 与模式 1/2 仍归电视层。
 *
 * 未连接手柄时不做任何输入写入，零开销；热插拔自动识别。
 */
(function () {
  'use strict';

  var W = window;
  var LOOK_DEFAULT = 7.2;

  var cfg = null;
  var padPrev = {};
  var axisPrev = { mx: 0, my: 0, lx: 0, ly: 0 };
  var connected = false, lastConnected = null;
  var actionHandlers = [], axesHandlers = [];
  var longTimer = 0, centerDownAt = 0, centerLong = false;
  var rafId = 0, started = false;

  function defaultPad() {
    return {
      enabled: true, deadzone: 0.18, lookSpeed: LOOK_DEFAULT,
      buttons: { center: 0, back: 1, place: 2, jump: 3, menu: 9,
                 up: 12, down: 13, left: 14, right: 15 },
      axisMoveX: 0, axisMoveY: 1, axisLookX: 2, axisLookY: 3
    };
  }
  function reload() {
    try {
      cfg = (W.__fyControls && W.__fyControls.getPadMap) ? W.__fyControls.getPadMap() : null;
    } catch (e) { cfg = null; }
    if (!cfg || !cfg.buttons) cfg = defaultPad();
    return cfg;
  }
  function game() { return W.__game || null; }
  function inWorld() {
    var g = game();
    return !!(g && g.inWorld && !g.screen);
  }
  function inUi() {
    var g = game();
    return !!(g && g.screen);
  }

  function onAction(fn) { if (typeof fn === 'function') actionHandlers.push(fn); }
  function onAxes(fn) { if (typeof fn === 'function') axesHandlers.push(fn); }
  function emitAction(a, down, fromPad) {
    for (var i = 0; i < actionHandlers.length; i++) {
      try { actionHandlers[i](a, down, fromPad); } catch (e) {}
    }
  }
  function emitAxes(mx, my, lx, ly) {
    for (var i = 0; i < axesHandlers.length; i++) {
      try { axesHandlers[i](mx, my, lx, ly); } catch (e) {}
    }
  }

  function dead(v, dz) {
    var a = Math.abs(v || 0);
    if (a < dz) return 0;
    var n = (a - dz) / Math.max(0.001, 1 - dz);
    return v > 0 ? n : -n;
  }

  /* ---------------- 默认处理器（电脑 / 网页 / 非电视端） ---------------- */
  var held = {};
  function setMove(dir, on) {
    var g = game();
    if (!g || !g.input || !g.input.down) return;
    var map = { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' };
    var keys = (g.opts && g.opts.keys) || {};
    var code = keys[dir] || map[dir];
    if (!code) return;
    if (on) g.input.down.add(code); else g.input.down.delete(code);
  }
  function clearMoves() {
    for (var k in held) if (Object.prototype.hasOwnProperty.call(held, k)) { held[k] = false; setMove(k, false); }
  }
  function clickOnce(btn) {
    var g = game();
    if (!g || !g.input) return;
    if (typeof g.input.clickOnce === 'function') { try { g.input.clickOnce(btn); return; } catch (e) {} }
    try {
      if (g.input.setButton) { g.input.setButton(btn, true); setTimeout(function () { g.input.setButton(btn, false); }, 90); }
      else if (g.input.buttons) { g.input.buttons[btn] = true; setTimeout(function () { g.input.buttons[btn] = false; }, 90); }
      if (g.input.clicks) g.input.clicks.push(btn);
    } catch (e) {}
  }
  function setButton(btn, on) {
    var g = game();
    if (!g || !g.input) return;
    try {
      if (g.input.setButton) g.input.setButton(btn, on);
      else if (g.input.buttons) g.input.buttons[btn] = on;
    } catch (e) {}
  }
  function jumpOnce() {
    var g = game();
    if (!g || !g.input || !g.input.down) return;
    var code = (g.opts && g.opts.keys && g.opts.keys.jump) || 'Space';
    g.input.down.add(code);
    setTimeout(function () { try { g.input.down.delete(code); } catch (e) {} }, 180);
  }
  function ensureLook() {
    var g = game();
    if (g && g.input) { if (typeof g.input.mouseDX !== 'number') g.input.mouseDX = 0; if (typeof g.input.mouseDY !== 'number') g.input.mouseDY = 0; }
  }

  /* 界面导航：交给 fy-nav（引擎 canvas 菜单 + DOM 面板 + 滑块）。
     电视层（fy-tv）自己有一套，isTvLayer() 时本处理器整体让位，不会双触发。 */
  function uiNav(a, down) {
    var N = W.__fyNav;
    if (!N || typeof N.active !== 'function' || !N.active()) return false;
    if (a === 'up' || a === 'down' || a === 'left' || a === 'right') {
      if (down) N.navigate(a === 'left' ? -1 : a === 'right' ? 1 : 0,
                           a === 'up' ? -1 : a === 'down' ? 1 : 0);
      return true;
    }
    if (a === 'center') { if (down) N.activate(); return true; }
    if (a === 'back') { if (down) N.back(); return true; }
    return false;
  }

  var lastDispatch = {};
  function defaultActionHandler(a, down) {
    /* 电视层有自己的 dispatch（模式 1/2、HUD、遥控器语义）；
       运行时判断而不是启动时判断，避免脚本加载顺序导致双触发。 */
    if (isTvLayer()) return;
    if (!a) return;
    if (down) {
      var now = Date.now();
      if (lastDispatch[a] && now - lastDispatch[a] < 60) return;
      lastDispatch[a] = now;
    }
    /* 界面打开时，方向键 / 确定 / 返回先交给导航层，避免掉进「游戏内移动」分支 */
    if (uiNav(a, down)) return;
    if (a === 'center') {
      if (down) {
        centerDownAt = Date.now(); centerLong = false;
        clearTimeout(longTimer);
        longTimer = setTimeout(function () {
          if (!centerDownAt) return;
          centerLong = true; setButton(0, true);
        }, 420);
      } else {
        clearTimeout(longTimer);
        if (centerLong) setButton(0, false);
        else { clickOnce(2); clickOnce(0); }
        centerDownAt = 0; centerLong = false;
      }
      return;
    }
    if (a === 'place') { if (down) clickOnce(2); return; }
    if (a === 'jump') { if (down && inWorld()) jumpOnce(); return; }
    if (a === 'back') {
      if (down) {
        var g = game();
        if (g && g.screen) { try { g.setScreen(g.screen.parent || null); } catch (e) {} }
        else if (inWorld() && typeof g.openPause === 'function') { try { g.openPause(); } catch (e) {} }
      }
      return;
    }
    if (a === 'menu') {
      if (down && inWorld()) {
        var g2 = game();
        if (g2 && typeof g2.openPause === 'function') { try { g2.openPause(); } catch (e) {} }
      }
      return;
    }
    /* 方向键：界面中交给引擎焦点导航；游戏中按方向移动 */
    if (down) {
      if (inWorld()) { held[a] = true; setMove(a, true); }
    } else {
      held[a] = false; setMove(a, false);
    }
  }
  function defaultAxesHandler(mx, my, lx, ly) {
    if (isTvLayer()) return;
    var g = game();
    if (!g || !g.input) return;
    if (inWorld()) {
      setMove('left', mx < -0.35); setMove('right', mx > 0.35);
      setMove('up', my < -0.35); setMove('down', my > 0.35);
    }
    if (lx || ly) {
      ensureLook();
      var sp = (cfg && cfg.lookSpeed) || LOOK_DEFAULT;
      g.input.mouseDX = (g.input.mouseDX || 0) + lx * sp;
      g.input.mouseDY = (g.input.mouseDY || 0) + ly * sp;
    }
  }

  /* ---------------- 轮询 ---------------- */
  function snapshot() {
    if (!W.navigator.getGamepads) return null;
    try { return W.navigator.getGamepads(); } catch (e) { return null; }
  }
  function poll() {
    if (!cfg) reload();
    if (!cfg || cfg.enabled === false) { connected = false; return; }
    var ps = snapshot(), p = null;
    if (ps) for (var i = 0; i < ps.length; i++) if (ps[i]) { p = ps[i]; break; }
    connected = !!p;
    if (connected !== lastConnected) { lastConnected = connected; if (!connected) { clearMoves(); padPrev = {}; } }
    if (!p) return;

    var bm = cfg.buttons || {};
    for (var a in bm) if (Object.prototype.hasOwnProperty.call(bm, a)) {
      var b = p.buttons[bm[a]];
      var pressed = !!(b && (b.pressed || (typeof b.value === 'number' && b.value > 0.5)));
      if (pressed !== !!padPrev[a]) { padPrev[a] = pressed; emitAction(a, pressed, true); }
    }
    var dz = typeof cfg.deadzone === 'number' ? cfg.deadzone : 0.18;
    var mx = dead(p.axes[cfg.axisMoveX] || 0, dz);
    var my = dead(p.axes[cfg.axisMoveY] || 0, dz);
    var lx = dead(p.axes[cfg.axisLookX] || 0, dz);
    var ly = dead(p.axes[cfg.axisLookY] || 0, dz);
    if (mx !== axisPrev.mx || my !== axisPrev.my || lx || ly) emitAxes(mx, my, lx, ly);
    axisPrev.mx = mx; axisPrev.my = my; axisPrev.lx = lx; axisPrev.ly = ly;
  }
  function tick() {
    poll();
    rafId = requestAnimationFrame(tick);
  }

  /* 电视层会把遥控器 / 手柄语义接管走，此处不注册默认处理器 */
  function isTvLayer() { return !!(W.__fyTV && W.__fyTV.isActive && W.__fyTV.isActive()); }

  function start() {
    if (started) return;
    started = true;
    reload();
    /* 默认处理器始终注册，内部按 isTvLayer() 运行时让位给电视层，
       与 fy-tv.js 的加载先后无关，也不会双触发。 */
    onAction(defaultActionHandler);
    onAxes(defaultAxesHandler);
    W.addEventListener('gamepadconnected', reload);
    W.addEventListener('gamepaddisconnected', function () { clearMoves(); padPrev = {}; });
    W.addEventListener('blur', function () {
      clearMoves(); setButton(0, false);
      centerDownAt = 0; centerLong = false; clearTimeout(longTimer);
    });
    tick();

    W.__fyGamepad = {
      reload: reload,
      onAction: onAction,
      onAxes: onAxes,
      emitAction: emitAction,       /* 供电视层复用 / 测试注入 */
      emitAxes: emitAxes,
      isTvLayer: isTvLayer,
      get connected() { return connected; },
      get status() {
        return { connected: connected, enabled: !!(cfg && cfg.enabled !== false),
                 handlers: actionHandlers.length, tv: isTvLayer() };
      }
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
