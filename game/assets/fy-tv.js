/* fy-tv.js — 方域纪元 · 电视遥控器输入层
 * ------------------------------------------------------------------
 * 按 Android TV 遥控器规范设计（DPAD / MENU / BACK / CENTER）：
 *
 *   模式 1「移动」  方向键 = 前进/后退/左移/右移（W/S/A/D）
 *   菜单键 MENU     切换 模式1 / 模式2
 *   模式 2「视角」  方向键 = 上下左右转动视角（写入 input.mouseDX/DY）
 *   确定键 短按     放置 / 互动 / 攻击（右键单击 + 左键单击）
 *   确定键 长按     挖掘 / 使用（持续按住左键，直到松开）
 *   返回键 BACK     打开暂停界面；界面已打开时逐级返回
 *   界面导航        方向键在按钮间移动焦点（高亮），确定键触发
 *
 * 键值同时兼容 Android KeyEvent（19-23/66/82/4）与浏览器 KeyboardEvent：
 *   DPAD_UP=19 / DOWN=20 / LEFT=21 / RIGHT=22 / CENTER=23 / ENTER=66
 *   MENU=82 / BACK=4 / Escape=27 / Space=32
 *
 * 启用条件（满足任一）：
 *   1) URL 带 ?tv=1 / ?tv=true
 *   2) Java 宿主注入 window.__FY_TV__ = true
 *   3) UA 含 leanback / Android TV / AFT / SmartTV
 * 不启用时本模块完全不监听、不绘制、不改任何输入 —— 网页/桌面端零影响。
 *
 * 界面导航同时覆盖两套 UI：
 *   A) 引擎 canvas 菜单（screen.widgets，带 focused / onPress）
 *   B) DOM 面板（论坛/皮肤库/签到/画质引导等，button / [tabindex]）
 */
(function () {
  'use strict';

  var W = window;

  /* ---------------- 启用判定 ---------------- */
  function detect() {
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
  if (!detect()) return;

  /* ---------------- 常量 ---------------- */
  var K = {
    UP: 19, DOWN: 20, LEFT: 21, RIGHT: 22, CENTER: 23,
    ENTER: 66, NUMPAD_ENTER: 160, MENU: 82, BACK: 4,
    ESC: 27, SPACE: 32, BACKSPACE: 8,
    MEDIA_PLAY: 85, INFO: 165, SETTINGS: 176
  };
  var LONG_MS = 420;          // 长按阈值
  var LOOK_SPEED = 7.2;       // 视角每帧增量
  var MOVE_CODES = { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' };

  /*__FY_PAD_V2__*/ /* __FY_PAD_V1__ 遥控器 / 手柄映射由「控制设置」提供，未加载时回退内置默认表 */
  var remoteMap = null, padCfg = null;
  var padPrev = {}, padMove = { up: false, down: false, left: false, right: false };
  function reload() {
    try {
      remoteMap = (W.__fyControls && W.__fyControls.getRemoteMap) ? W.__fyControls.getRemoteMap() : null;
      padCfg = (W.__fyControls && W.__fyControls.getPadMap) ? W.__fyControls.getPadMap() : null;
    } catch (e) { remoteMap = null; padCfg = null; }
    if (!remoteMap || !remoteMap.up) remoteMap = {
      up: [K.UP], down: [K.DOWN], left: [K.LEFT], right: [K.RIGHT],
      center: [K.CENTER, K.ENTER, K.NUMPAD_ENTER, K.SPACE],
      menu: [K.MENU, K.INFO, K.SETTINGS], back: [K.BACK, K.BACKSPACE, K.ESC]
    };
    if (!padCfg || !padCfg.buttons) padCfg = {
      enabled: true, deadzone: 0.18, lookSpeed: 7.2,
      buttons: { center: 0, back: 1, place: 2, jump: 3, menu: 9,
                 up: 12, down: 13, left: 14, right: 15 },
      axisMoveX: 0, axisMoveY: 1, axisLookX: 2, axisLookY: 3
    };
    return true;
  }

  /* ---------------- 状态 ---------------- */
  var mode = 1;               // 1=移动 2=视角
  var held = {};              // 方向键按住状态
  var centerDownAt = 0;       // 确定键按下时刻
  var centerLong = false;     // 是否已进入长按（挖掘）
  var focusIdx = 0;           // canvas 菜单焦点
  var domFocusIdx = 0;        // DOM 面板焦点
  var started = false;
  var game = null;
  var hud = null;
  var rafId = 0;

  /* ---------------- HUD ---------------- */
  function ensureHud() {
    if (hud && hud.parentNode) return hud;
    hud = document.createElement('div');
    hud.id = 'fy-tv-hud';
    hud.setAttribute('data-fy-tv', '1');
    hud.style.cssText = [
      'position:fixed', 'right:22px', 'top:18px', 'z-index:2147483000',
      'pointer-events:none', 'user-select:none',
      'font:600 20px/1.35 system-ui,"Noto Sans CJK SC",sans-serif',
      'color:#EAF4FF', 'padding:12px 18px', 'border-radius:14px',
      'background:linear-gradient(135deg,rgba(9,17,27,.90),rgba(14,26,40,.84))',
      'border:1px solid rgba(91,227,172,.42)',
      'box-shadow:0 8px 30px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.06)',
      'letter-spacing:.5px', 'transition:opacity .2s', 'min-width:196px'
    ].join(';');
    hud.innerHTML =
      '<div style="font-size:12px;color:#7FD8B4;letter-spacing:2px;margin-bottom:3px">遥控器 / REMOTE</div>' +
      '<div id="fy-tv-mode" style="font-size:23px;font-weight:800"></div>' +
      '<div id="fy-tv-hint" style="font-size:13px;color:#9FB3C8;margin-top:4px"></div>' +
      '<div id="fy-tv-pad" style="font-size:12px;color:#7FD8B4;margin-top:5px">手柄：未连接</div>';
    (document.body || document.documentElement).appendChild(hud);
    paintHud();
    return hud;
  }

  function paintHud(activeHint) {
    if (!hud) return;
    var m = hud.querySelector('#fy-tv-mode');
    var h = hud.querySelector('#fy-tv-hint');
    if (m) m.innerHTML = mode === 1
      ? '<span style="color:#5BE3AC">模式 1</span> · 移动'
      : '<span style="color:#7CD8FF">模式 2</span> · 视角';
    if (h) h.textContent = activeHint || (mode === 1
      ? '方向键移动　菜单键切换模式'
      : '方向键转视角　菜单键切换模式');
  }

  function pulse(text) { paintHud(text); }

  /* ---------------- 引擎取用 ---------------- */
  function getGame() {
    if (game && game.input) return game;
    game = W.__game || null;
    return game;
  }

  function inWorld() {
    var g = getGame();
    return !!(g && g.inWorld && g.spawned && !g.screen);
  }

  function hasScreen() {
    var g = getGame();
    return !!(g && g.screen);
  }

  /* 社区/签到/控制台/论坛等 DOM 面板是否打开（.open 类或显式 display） */
  var PANEL_IDS = ['fyc-mask', 'fyc2-mask', 'fy-admin-panel', 'fy-admin', 'mpx-panel',
                   'mpx-friends', 'mpx-account', 'mpx-ask', 'ttut', 'fy-sign',
                   'fyctl-mask', 'skinPicker', 'fy-checkin', 'fy-hats', 'fybw-shop'];
  /* 通用面板探测：任何覆盖视口、z-index 够高的浮层都算「界面上下文」。
     皮肤库 / 控制台 / 签到 / 起床战争商店等后加的面板不必再逐个登记 id。 */
  var PANEL_SKIP = { 'fy-tv-hud': 1, 'fy-voice': 1, 'gl': 1, 'ui': 1, 'root': 1 };
  function visiblePanel() {
    var best = null, bestZ = -1;
    var scan = [];
    var kids = document.body ? document.body.children : [];
    for (var i = 0; i < kids.length; i++) {
      scan.push(kids[i]);
      var sub = kids[i].children || [];
      for (var j = 0; j < sub.length; j++) scan.push(sub[j]);
    }
    for (var k = 0; k < scan.length; k++) {
      var el = scan[k];
      if (!el || !el.tagName || !el.id) continue;
      if (PANEL_SKIP[el.id]) continue;
      var st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || +st.opacity === 0) continue;
      if (st.position !== 'fixed' && st.position !== 'absolute') continue;
      var z = parseInt(st.zIndex, 10);
      if (!(z >= 150)) continue;
      var r = el.getBoundingClientRect();
      if (r.width * r.height < innerWidth * innerHeight * 0.18) continue;
      if (z > bestZ) { bestZ = z; best = el; }
    }
    return best;
  }
  function domPanelOpen() {
    if (visiblePanel()) return true;
    for (var i = 0; i < PANEL_IDS.length; i++) {
      var el = document.getElementById(PANEL_IDS[i]);
      if (!el) continue;
      if (el.classList && el.classList.contains('open')) return true;
      var st = getComputedStyle(el);
      if (st.display !== 'none' && st.visibility !== 'hidden') {
        var r = el.getBoundingClientRect();
        if (r.width > 200 && r.height > 120) return true;
      }
    }
    return false;
  }

  /* 是否处于「界面导航」上下文：引擎菜单 或 已打开的 DOM 面板 */
  function inUi() {
    return hasScreen() || domPanelOpen();
  }

  /* ---------------- 输入注入 ---------------- */
  function setMove(dir, on) {
    var g = getGame();
    if (!g || !g.input) return;
    var code = MOVE_CODES[dir];
    if (!code) return;
    if (on) g.input.down.add(code);
    else g.input.down.delete(code);
  }

  function clearMoves() {
    var g = getGame();
    if (!g || !g.input) return;
    for (var k in MOVE_CODES) g.input.down.delete(MOVE_CODES[k]);
  }

  /* 视角：写入 mouseDX/DY，由引擎 handleFrameInput 消费。
     需要 locked 才生效，forceLocked 不影响鼠标/触摸正常使用（仅 TV 模式启用）。 */
  function ensureLook() {
    var g = getGame();
    if (!g || !g.input) return;
    if (!g.input.locked) g.input.forceLocked = true;
  }

  function applyLook() {
    var g = getGame();
    if (!g || !g.input) return;
    var dx = 0, dy = 0;
    if (held.left) dx -= LOOK_SPEED;
    if (held.right) dx += LOOK_SPEED;
    if (held.up) dy -= LOOK_SPEED;
    if (held.down) dy += LOOK_SPEED;
    if (!dx && !dy) return;
    ensureLook();
    g.input.mouseDX += dx;
    g.input.mouseDY += dy;
  }

  /* 点击注入：button 0=左键（攻击/挖掘） 2=右键（放置/使用） */
  function clickOnce(button) {
    var g = getGame();
    if (!g || !g.input) return;
    ensureLook();
    g.input.clicks.push(button);
  }

  function setButton(button, on) {
    var g = getGame();
    if (!g || !g.input) return;
    ensureLook();
    g.input.buttons[button] = !!on;
    if (on) g.input.clicks.push(button);
  }

  /* ---------------- 确定键：短按 / 长按 ---------------- */
  function centerDown() {
    if (domPanelOpen()) { centerDownAt = Date.now(); centerLong = false; return; }
    if (hasScreen()) { activateFocused(); return; }
    if (inUi()) {
      // DOM 面板：按下即准备，抬起时触发（与短按语义一致）
      centerDownAt = Date.now();
      centerLong = false;
      return;
    }
    centerDownAt = Date.now();
    centerLong = false;
    pulse('确定键…（长按挖掘 / 短按放置）');
    // 长按判定：到阈值仍未松开 → 开始持续挖掘
    setTimeout(function () {
      if (centerDownAt && !centerLong && Date.now() - centerDownAt >= LONG_MS) {
        centerLong = true;
        setButton(0, true);            // 持续按住左键 = 挖掘 / 使用
        pulse('挖掘中…（松开停止）');
      }
    }, LONG_MS);
  }

  function centerUp() {
    if (!centerDownAt) return;
    var dur = Date.now() - centerDownAt;
    centerDownAt = 0;
    if (centerLong) {
      setButton(0, false);            // 结束挖掘
      centerLong = false;
      pulse('');
    } else if (dur < LONG_MS) {
      if (inUi()) { activate(); }
      else {
        // 短按 = 放置 / 互动 / 攻击：右键放置 + 左键单击攻击
        clickOnce(2);
        clickOnce(0);
        pulse('放置 / 互动 / 攻击');
        setTimeout(function () { pulse(''); }, 900);
      }
    }
  }

  /* ---------------- 引擎 canvas 菜单导航 ---------------- */
  function isSliderWidget(w) {
    return !!(w && typeof w.value === 'number' && typeof w.setFromMouse === 'function');
  }
  /* 可交互控件 = 按钮（onPress）或滑块（value + setFromMouse）。
     旧实现只认 onPress，导致设置界面里的滑块 / 档位条根本进不了焦点列表，
     方向键在它们身上直接跳过 —— 这就是「部分设置选项框选不了」的根因。 */
  function screenWidgets() {
    var g = getGame();
    if (!g || !g.screen || !g.screen.widgets) return [];
    return g.screen.widgets.filter(function (w) {
      return w && w.visible !== false && w.active !== false &&
             (typeof w.onPress === 'function' || isSliderWidget(w)) &&
             Number.isFinite(w.x) && Number.isFinite(w.y) &&
             Number.isFinite(w.w) && Number.isFinite(w.h) &&
             w.w > 4 && w.h > 4;
    });
  }

  /* 焦点框：引擎 canvas 自绘界面里没有 DOM 焦点，用一层覆盖框告诉用户「现在选的是谁」 */
  var navBox = null;
  function ensureNavBox() {
    if (navBox && navBox.parentNode) return navBox;
    navBox = document.createElement('div');
    navBox.id = 'fy-tv-focus';
    navBox.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483200;display:none;' +
      'border:2px solid #fff;box-shadow:0 0 0 2px #000,0 0 12px rgba(255,255,255,.45)';
    (document.body || document.documentElement).appendChild(navBox);
    return navBox;
  }
  function paintNavBox(w) {
    if (!w) { if (navBox) navBox.style.display = 'none'; return; }
    var g = getGame();
    if (!g) { if (navBox) navBox.style.display = 'none'; return; }
    var box = ensureNavBox();
    var sc = 1, ins = { left: 0, top: 0 };
    try { sc = g.cssPx ? g.cssPx() : 1; } catch (e) { sc = 1; }
    try { ins = g.insets ? g.insets() : ins; } catch (e) {}
    box.style.left = ((w.x || 0) * sc + (ins.left || 0)) + 'px';
    box.style.top = ((w.y || 0) * sc + (ins.top || 0)) + 'px';
    box.style.width = (w.w * sc) + 'px';
    box.style.height = (w.h * sc) + 'px';
    box.style.display = domPanelOpen() ? 'none' : 'block';
  }

  function paintFocus(list) {
    var g = getGame();
    if (!g || !g.screen || !g.screen.widgets) return;
    g.screen.widgets.forEach(function (w) { if (w) w.focused = false; });
    var w = list[focusIdx];
    if (w) {
      w.focused = true;
      paintNavBox(w);
      pulse('▸ ' + (w.label || (isSliderWidget(w) ? '滑块 ' + Math.round((w.value || 0) * 100) + '%' : '按钮')) +
            '　确定键选择');
    } else {
      paintNavBox(null);
    }
  }

  function moveScreenFocus(dx, dy) {
    var list = screenWidgets();
    if (!list.length) return false;
    // 按几何位置排序：先 y（行），再 x（列）
    var sorted = list.slice().sort(function (a, b) {
      var rowA = Math.round(a.y / 24), rowB = Math.round(b.y / 24);
      if (rowA !== rowB) return rowA - rowB;
      return a.x - b.x;
    });
    var i = sorted.findIndex(function (w) { return w.focused; });
    if (i < 0) i = 0;
    if (dy !== 0) {
      // 上/下：优先找同列上一行/下一行
      var cur = sorted[i];
      var best = -1, bestD = 1e9;
      for (var j = 0; j < sorted.length; j++) {
        if (j === i) continue;
        var w = sorted[j];
        var vd = (w.y - cur.y) * dy;
        if (vd <= 2) continue;
        var d = vd + Math.abs(w.x - cur.x) * 0.35;
        if (d < bestD) { bestD = d; best = j; }
      }
      if (best < 0) best = Math.max(0, Math.min(sorted.length - 1, i + dy));
      i = best;
    } else if (dx !== 0) {
      // 左/右：焦点在滑块上 → 直接调值（不用先点进去再拖）
      var curS = sorted[i];
      if (isSliderWidget(curS)) {
        var nv = Math.max(0, Math.min(1, (curS.value || 0) + dx * 0.05));
        try {
          curS.setFromMouse(curS.x + 4 + (curS.w - 8) * nv);
          if (typeof curS.value !== 'number') curS.value = nv;
        } catch (e) { curS.value = nv; }
        try { curS.onChange && curS.onChange(curS.value); } catch (e) {}
        try { curS.onRelease && curS.onRelease(curS.value); } catch (e) {}
        paintNavBox(curS);
        pulse('◂ ' + Math.round((curS.value || nv) * 100) + '% ▸　左右调节');
        return true;
      }
      // 左/右：同一行内移动
      var cur2 = sorted[i], best2 = -1, bestD2 = 1e9;
      for (var j2 = 0; j2 < sorted.length; j2++) {
        if (j2 === i) continue;
        var w2 = sorted[j2];
        if (Math.abs(w2.y - cur2.y) > 18) continue;
        var hd = (w2.x - cur2.x) * dx;
        if (hd <= 2) continue;
        if (hd < bestD2) { bestD2 = hd; best2 = j2; }
      }
      if (best2 < 0) best2 = Math.max(0, Math.min(sorted.length - 1, i + dx));
      i = best2;
    }
    focusIdx = Math.max(0, Math.min(sorted.length - 1, i));
    paintFocus(sorted);
    return true;
  }

  function activateFocused() {
    var g = getGame();
    if (!g || !g.screen) return false;
    var list = screenWidgets();
    if (!list.length) return false;
    var w = list.find(function (x) { return x.focused; }) || list[0];
    if (isSliderWidget(w)) {
      var lv = Math.round((w.value || 0) * 20) / 20;
      var nv2 = lv >= 1 ? 0 : Math.min(1, lv + 0.05);
      try { w.setFromMouse(w.x + 4 + (w.w - 8) * nv2); } catch (e) { w.value = nv2; }
      try { w.onChange && w.onChange(w.value); } catch (e) {}
      try { w.onRelease && w.onRelease(w.value); } catch (e) {}
      paintNavBox(w);
      pulse('已调整 ' + Math.round((w.value || nv2) * 100) + '%');
      return true;
    }
    try { w.onPress(w); pulse('已选择：' + (w.label || '按钮')); }
    catch (e) { }
    return true;
  }

  /* ---------------- DOM 面板导航 ---------------- */
  var DOM_SEL = 'button:not([disabled]),[role="button"],[tabindex]:not([tabindex="-1"]),' +
                'a[href],input:not([disabled]),select:not([disabled]),' +
                '.sk-card,.sk-tab,.sk-btn,.mpx-btn,.fy-btn,.fy-nav-item,[data-click],[data-act]';

  function domFocusables() {
    // 界面上下文：优先只取已打开面板内的可聚焦元素，避免 HUD/背景按钮干扰
    var scope = visiblePanel();
    if (!scope) {
      for (var i = 0; i < PANEL_IDS.length; i++) {
        var p = document.getElementById(PANEL_IDS[i]);
        if (!p) continue;
        var visible = (p.classList && p.classList.contains('open')) ||
                      (getComputedStyle(p).display !== 'none' &&
                       p.getBoundingClientRect().width > 200);
        if (visible) { scope = p; break; }
      }
    }
    var root = scope || document;
    var all = Array.prototype.slice.call(root.querySelectorAll(DOM_SEL));
    return all.filter(function (el) {
      if (el.closest && el.closest('#fy-tv-hud,#fy-bw-hud,#fy-voice')) return false;
      var r = el.getBoundingClientRect();
      var st = getComputedStyle(el);
      return r.width > 2 && r.height > 2 && st.visibility !== 'hidden' &&
             st.display !== 'none' && r.left < innerWidth && r.top < innerHeight;
    });
  }

  function paintDomFocus(list) {
    list.forEach(function (el, i) {
      el.style.outline = i === domFocusIdx ? '3px solid #5BE3AC' : '';
      el.style.outlineOffset = i === domFocusIdx ? '3px' : '';
      el.style.boxShadow = i === domFocusIdx ? '0 0 0 6px rgba(91,227,172,.22)' : '';
    });
    var el = list[domFocusIdx];
    if (el) {
      try { el.focus({ preventScroll: false }); } catch (e) {}
      try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {}
      pulse('▸ ' + ((el.textContent || el.getAttribute('aria-label') || '按钮').trim().slice(0, 16)) + '　确定键选择');
    }
  }

  function moveDomFocus(dx, dy) {
    var list = domFocusables();
    if (!list.length) return false;
    var i = Math.max(0, Math.min(list.length - 1, domFocusIdx));
    var cur = list[i].getBoundingClientRect();
    var best = -1, bestD = 1e9;
    for (var j = 0; j < list.length; j++) {
      if (j === i) continue;
      var r = list[j].getBoundingClientRect();
      var vx = (r.left + r.width / 2) - (cur.left + cur.width / 2);
      var vy = (r.top + r.height / 2) - (cur.top + cur.height / 2);
      var main = dy !== 0 ? vy * dy : vx * dx;
      if (main <= 3) continue;
      var cross = dy !== 0 ? Math.abs(vx) : Math.abs(vy);
      var d = main + cross * 1.6;
      if (d < bestD) { bestD = d; best = j; }
    }
    if (best < 0) best = Math.max(0, Math.min(list.length - 1, i + (dx || dy)));
    domFocusIdx = best;
    paintDomFocus(list);
    return true;
  }

  function activateDomFocused() {
    var list = domFocusables();
    var el = list[domFocusIdx];
    if (!el) return false;
    try { el.click(); pulse('已选择'); } catch (e) {}
    return true;
  }

  /* ---------------- 界面统一导航分发 ---------------- */
  function navigate(dx, dy) {
    /* DOM 覆盖层打开时，方向键优先在面板内移动（控制设置等）。
       统一交给 fy-nav：它按「投影优先」走，皮肤库这种左栏+网格不会乱跳。 */
    if (domPanelOpen()) {
      if (W.__fyNav && W.__fyNav.navigate(dx, dy)) return;
      if (moveDomFocus(dx, dy)) return;
    }
    if (hasScreen() && moveScreenFocus(dx, dy)) return;
    if (moveDomFocus(dx, dy)) return;
  }

  function activate() {
    if (domPanelOpen()) {
      if (W.__fyNav && W.__fyNav.activate()) return;
      if (activateDomFocused()) return;
    }
    if (hasScreen()) { if (activateFocused()) return; }
    if (activateDomFocused()) return;
  }

  /* ---------------- 模式 / 返回 ---------------- */
  function toggleMode() {
    mode = mode === 1 ? 2 : 1;
    clearMoves();
    Object.keys(held).forEach(function (k) { held[k] = false; });
    paintHud();
    pulse(mode === 1 ? '已切换：模式 1 移动' : '已切换：模式 2 视角');
    setTimeout(function () { pulse(''); }, 1100);
  }

  function back() {
    var g = getGame();
    if (!g) return;
    clearMoves();
    if (W.__fyControls && W.__fyControls.isOpen && W.__fyControls.isOpen()) {
      try { W.__fyControls.close(); pulse('返回'); } catch (e) {}
      setTimeout(function () { pulse(''); }, 900);
      return;
    }
    if (g.screen) {
      // 界面已打开 → 关闭回到游戏
      try { g.setScreen(null); pulse('返回游戏'); } catch (e) {}
    } else {
      // 游戏中 → 打开暂停界面（用户要求：返回键 = 暂停界面）
      try {
        if (typeof g.openPause === 'function') g.openPause();
        else if (g.pauseScreenFactory) g.setScreen(g.pauseScreenFactory());
        pulse('暂停');
      } catch (e) {}
    }
    setTimeout(function () { pulse(''); }, 1100);
  }

  /* ---------------- 按键归一化 ---------------- */
  /* 返回 'up'|'down'|'left'|'right'|'center'|'menu'|'back'|null */
  function classify(e) {
    var c = e.keyCode || e.which || 0;
    var k = e.key || '';
    if (!remoteMap) reload();
    for (var a in remoteMap) if (Object.prototype.hasOwnProperty.call(remoteMap, a)) {
      var list = remoteMap[a];
      if (list && list.length) for (var i = 0; i < list.length; i++) {
        if (list[i] === c) return a;
      }
    }
    if (k === 'ArrowUp') return 'up';
    if (k === 'ArrowDown') return 'down';
    if (k === 'ArrowLeft') return 'left';
    if (k === 'ArrowRight') return 'right';
    if (k === 'Enter' || k === 'NumpadEnter' || k === ' ' || k === 'Spacebar') return 'center';
    if (k === 'ContextMenu' || k === 'Menu') return 'menu';
    if (k === 'Escape' || k === 'Backspace' || k === 'GoBack' || k === 'BrowserBack') return 'back';
    return null;
  }

  function isEditable(el) {
    if (!el) return false;
    var t = (el.tagName || '').toLowerCase();
    return t === 'input' || t === 'textarea' || el.isContentEditable;
  }

  /* ---------------- 事件处理 ---------------- */
  function jumpOnce() {
    var g = getGame();
    if (!g || !g.input) return;
    var code = (g.opts && g.opts.keys && g.opts.keys.jump) || 'Space';
    g.input.down.add(code);
    setTimeout(function () { g.input.down.delete(code); }, 180);
  }

  /* 统一动作分发：遥控器与手柄共用同一套语义。
     KeyEvent 与 Gamepad API 可能同时上报同一个按钮，做短时去重避免双触发。 */
  var lastDispatch = {};
  function dispatch(a, down, fromPad) {
    if (!a) return;
    if (down) {
      var now = Date.now();
      if (lastDispatch[a] && now - lastDispatch[a] < 60) return;
      lastDispatch[a] = now;
    }
    if (a === 'menu') { if (down) toggleMode(); return; }
    if (a === 'back') { if (down) back(); return; }
    if (a === 'center') { if (down) centerDown(); else centerUp(); return; }
    if (a === 'place') { if (down) clickOnce(2); return; }
    if (a === 'jump') { if (down && inWorld()) jumpOnce(); return; }
    if (down) {
      if (inUi()) {
        navigate(a === 'left' ? -1 : a === 'right' ? 1 : 0,
                 a === 'up' ? -1 : a === 'down' ? 1 : 0);
        return;
      }
      if (inWorld() && mode === 1) { held[a] = true; setMove(a, true); }
      else if (inWorld() && mode === 2) { held[a] = true; }
    } else {
      held[a] = false;
      setMove(a, false);
    }
  }

  function onKeyDown(e) {
    // 文本框输入时不劫持（除返回键）
    if (isEditable(e.target) && classify(e) !== 'back') return;
    var a = classify(e);
    if (!a) return;
    if (e.preventDefault) e.preventDefault();
    if (e.stopPropagation) e.stopPropagation();
    if (e.repeat) return;                    // 长按由我们的计时器处理，忽略系统重复
    dispatch(a, true);
  }

  function onKeyUp(e) {
    var a = classify(e);
    if (!a) return;
    if (e.preventDefault) e.preventDefault();
    if (e.stopPropagation) e.stopPropagation();
    dispatch(a, false);
  }

  /* ---------------- 手柄（Gamepad API） ----------------
     左摇杆移动、右摇杆转视角；A 确定 / B 返回 / X 放置 / Y 跳跃 /
     Start 菜单 / 十字键导航。按钮编号与死区均可在「控制设置」里调整。 */
  /* ---------------- 手柄（委托全端手柄层） ----------------
     轮询 / 死区 / 按钮边沿检测统一由 fy-gamepad.js 负责，本层只订阅事件，
     再按电视语义（模式 1/2、HUD、确定键长短按、界面导航）分发。 */
  function setPadMove(dir, on) {
    if (padMove[dir] === on) return;
    padMove[dir] = on;
    if (inWorld() && mode === 1) setMove(dir, on);
  }
  function clearPadMove() {
    setPadMove('up', false); setPadMove('down', false);
    setPadMove('left', false); setPadMove('right', false);
  }
  function setPadLabel(connected) {
    if (!hud) return;
    var e = hud.querySelector('#fy-tv-pad');
    if (e) e.textContent = connected ? '手柄已连接' : '手柄：未连接';
  }
  function onPadAction(a, down) { dispatch(a, down, true); }
  /* mx/my 左摇杆，lx/ly 右摇杆（均已过死区） */
  function onPadAxes(mx, my, lx, ly) {
    if (!inWorld()) { clearPadMove(); return; }
    if (mode === 1) {
      setPadMove('left', mx < -0.35); setPadMove('right', mx > 0.35);
      setPadMove('up', my < -0.35); setPadMove('down', my > 0.35);
    } else clearPadMove();
    if (lx || ly) {
      var g = getGame();
      if (g && g.input) {
        ensureLook();
        var sp = (padCfg && padCfg.lookSpeed) || LOOK_SPEED;
        g.input.mouseDX += lx * sp;
        g.input.mouseDY += ly * sp;
      }
    }
  }
  function bindPadEvents() {
    var P = W.__fyGamepad;
    if (!P || typeof P.onAction !== 'function') return false;
    P.onAction(onPadAction);
    P.onAxes(onPadAxes);
    return true;
  }

  /* ---------------- 帧循环：模式2 持续转视角 + 手柄轮询 ---------------- */
  function tick() {
    if (mode === 2 && inWorld()) applyLook();
    if (W.__fyGamepad) setPadLabel(!!W.__fyGamepad.connected);
    /* 焦点框跟随：引擎界面没了或 DOM 面板盖上来就收起，避免白框浮在游戏画面上 */
    if (navBox && navBox.style.display !== 'none') {
      if (domPanelOpen() || !hasScreen()) navBox.style.display = 'none';
      else {
        var fw = screenWidgets().filter(function (w) { return w.focused; })[0];
        if (fw) paintNavBox(fw); else navBox.style.display = 'none';
      }
    }
    rafId = requestAnimationFrame(tick);
  }

  /* ---------------- 启动 ---------------- */
  function start() {
    if (started) return;
    started = true;
    reload();
    if (!bindPadEvents()) {
      var tries = 0;
      var t = setInterval(function () {
        if (bindPadEvents() || ++tries > 20) clearInterval(t);
      }, 100);
    }
    ensureHud();
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    // 失焦时清理，避免卡住移动
    window.addEventListener('blur', function () {
      clearMoves();
      Object.keys(held).forEach(function (k) { held[k] = false; });
      setButton(0, false);
      centerDownAt = 0; centerLong = false;
    });
    tick();

    /* 对外接口：Java 宿主可直接调用（无需伪造 KeyboardEvent） */
    W.__fyTV = {
      onKey: function (code, action) {
        // 控制设置处于遥控器捕获态时，把键码交给映射编辑器
        if (W.__fyControls && W.__fyControls.captureRemoteCode &&
            W.__fyControls.captureRemoteCode(code, action)) return;
        // action: 0=down 1=up
        var fake = { keyCode: code, which: code, key: '', repeat: false,
                     preventDefault: function () {}, stopPropagation: function () {} };
        if (action === 1) onKeyUp(fake); else onKeyDown(fake);
      },
      reload: reload,
      setMode: function (m) { mode = m === 2 ? 2 : 1; clearMoves(); clearPadMove(); paintHud(); },
      getMode: function () { return mode; },
      toggleMode: toggleMode,
      back: back,
      isActive: function () { return true; },
      /* 排障出口：面板识别 / 可聚焦元素 / 当前焦点，供自动化测试与控制台检查 */
      debug: {
        panel: visiblePanel,
        panelOpen: domPanelOpen,
        focusables: domFocusables,
        screenWidgets: screenWidgets,
        navigate: function (dx, dy) { navigate(dx || 0, dy || 0); },
        activate: activate,
        state: function () {
          return { screen: hasScreen(), dom: domPanelOpen(), domFocusIdx: domFocusIdx,
                   focusIdx: focusIdx, mode: mode };
        }
      },
      get status() {
        return { mode: mode, long: centerLong, screen: hasScreen(),
                 inWorld: inWorld(), padEnabled: !!(padCfg && padCfg.enabled !== false) };
      }
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
