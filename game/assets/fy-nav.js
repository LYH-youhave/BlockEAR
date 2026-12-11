/* fy-nav.js — 方域纪元 · 通用界面焦点导航（手柄 / 遥控器 / 键盘方向键）
 * ------------------------------------------------------------------
 * 解决的问题：引擎的界面（Screen）本身只有鼠标/触摸命中测试，没有焦点系统；
 * 皮肤库 / 教程 / 控制台 / 签到等 DOM 面板更是各写各的。于是「用手柄或遥控器
 * 在界面里选不了东西」——方向键没反应、A 键点不动、滑块根本框不到。
 *
 * 本模块只做一件事：把 上/下/左/右 + 确定 + 返回 翻译成
 *   · 引擎 canvas 菜单：移动焦点（按钮 onPress / 滑块 value+setFromMouse）
 *   · DOM 面板：移动 outline 焦点并 click()
 * 并画一个像素风焦点框，让用户看得见「现在选的是谁」。
 *
 * 与 fy-tv.js 的分工：电视/遥控器环境由 fy-tv 接管（它有模式 1/2 与遥控器 HUD），
 * 本模块只在其余环境生效，二者不会双触发。
 */
(function () {
  'use strict';
  var W = window, D = document;

  var PANEL_IDS = ['skinPicker', 'fy-admin', 'fy-admin-panel', 'fy-checkin', 'fy-hats',
                   'ttut', 'fy-sign', 'fymod-css-host', 'mpx-panel', 'mpx-friends', 'mpx-account',
                   'mpx-ask', 'fyc-mask', 'fyc2-mask', 'fyctl-mask', 'fybw-shop'];
  var SKIP = { 'fy-tv-hud': 1, 'fy-voice': 1, 'gl': 1, 'ui': 1, 'root': 1, 'fy-tv-focus': 1 };

  var DOM_SEL = 'button:not([disabled]),[role="button"],[tabindex]:not([tabindex="-1"]),' +
                'a[href],input:not([disabled]),select:not([disabled]),' +
                '.sk-card,.sk-tab,.sk-btn,.mpx-btn,.fy-btn,.fy-nav-item,[data-click],[data-act]';

  var domIdx = 0, screenIdx = 0, navBox = null, lastPulse = '', focusEl = null;

  function game() { return W.__game || null; }
  function hasScreen() { var g = game(); return !!(g && g.screen); }
  function inWorld() { var g = game(); return !!(g && g.inWorld && g.spawned); }

  /* ---------------- 面板识别 ---------------- */
  function visiblePanel() {
    var best = null, bestZ = -1, scan = [], kids = D.body ? D.body.children : [];
    for (var i = 0; i < kids.length; i++) {
      scan.push(kids[i]);
      var sub = kids[i].children || [];
      for (var j = 0; j < sub.length; j++) scan.push(sub[j]);
    }
    for (var k = 0; k < scan.length; k++) {
      var el = scan[k];
      if (!el || !el.tagName || !el.id || SKIP[el.id]) continue;
      var st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || +st.opacity === 0) continue;
      if (st.position !== 'fixed' && st.position !== 'absolute') continue;
      var z = parseInt(st.zIndex, 10);
      if (!(z >= 150)) continue;
      var r = el.getBoundingClientRect();
      if (r.width * r.height < W.innerWidth * W.innerHeight * 0.18) continue;
      if (z > bestZ) { bestZ = z; best = el; }
    }
    return best;
  }
  function panelOpen() {
    if (visiblePanel()) return true;
    for (var i = 0; i < PANEL_IDS.length; i++) {
      var el = D.getElementById(PANEL_IDS[i]);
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
  function chatScreen() {
    var g = game();
    return !!(g && g.screen && g.screen.isChat);
  }
  function active() { return (panelOpen() || hasScreen()) && !chatScreen(); }

  /* ---------------- DOM 焦点 ---------------- */
  function focusables() {
    var scope = visiblePanel();
    if (!scope) {
      for (var i = 0; i < PANEL_IDS.length; i++) {
        var p = D.getElementById(PANEL_IDS[i]);
        if (!p) continue;
        var vis = (p.classList && p.classList.contains('open')) ||
                  (getComputedStyle(p).display !== 'none' && p.getBoundingClientRect().width > 200);
        if (vis) { scope = p; break; }
      }
    }
    var root = scope || D;
    var all = Array.prototype.slice.call(root.querySelectorAll(DOM_SEL));
    return all.filter(function (el) {
      if (el.closest && el.closest('#fy-tv-hud,#fy-bw-hud,#fy-voice,#fy-nav-box')) return false;
      var r = el.getBoundingClientRect();
      var st = getComputedStyle(el);
      return r.width > 2 && r.height > 2 && st.visibility !== 'hidden' &&
             st.display !== 'none' && r.left < W.innerWidth && r.top < W.innerHeight;
    });
  }
  /* 焦点用元素引用而不是下标：面板内容随时增删（切皮肤页、开子页签），
     用下标会在列表变化后指到别的控件上。 */
  function paintDom(list) {
    list.forEach(function (el) {
      if (el === focusEl) {
        el.style.outline = '3px solid #fff';
        el.style.outlineOffset = '2px';
        el.style.boxShadow = '0 0 0 2px #000,0 0 12px rgba(255,255,255,.35)';
        el.__fyNavMark = 1;
      } else if (el.__fyNavMark) {
        el.style.outline = ''; el.style.outlineOffset = ''; el.style.boxShadow = '';
        el.__fyNavMark = 0;
      }
    });
    var el = focusEl;
    if (!el) return;
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
    try { el.focus({ preventScroll: true }); } catch (e) {}
    try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {}
    pulse('▸ ' + ((el.textContent || el.getAttribute('aria-label') || '按钮').trim().slice(0, 16)));
  }

  /* 方向导航：投影优先（真正在目标方向上的元素才参选），
     用「主轴距离 + 交叉轴偏移」打分。行聚类在「左标签栏 + 右卡片网格」里
     会把两列强行并成一行，导致向下跳到隔壁栏，所以不用行模型。 */
  function moveDom(dx, dy) {
    var list = focusables();
    if (!list.length) return false;
    if (!focusEl || list.indexOf(focusEl) < 0) focusEl = list[0];
    var cur = focusEl.getBoundingClientRect();
    var best = null, bestKey = 1e9;
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (el === focusEl) continue;
      var r = el.getBoundingClientRect();
      var main, cross;
      if (dy !== 0) {
        main = dy > 0 ? (r.top - cur.bottom) : (cur.top - r.bottom);
        cross = Math.abs((r.left + r.width / 2) - (cur.left + cur.width / 2));
        if (main < -Math.min(26, cur.height * 0.55)) continue;
      } else {
        main = dx > 0 ? (r.left - cur.right) : (cur.left - r.right);
        cross = Math.abs((r.top + r.height / 2) - (cur.top + cur.height / 2));
        if (main < -Math.min(26, cur.width * 0.55)) continue;
      }
      var key = main + cross * (dy !== 0 ? 0.35 : 1.1);
      if (key < bestKey) { bestKey = key; best = el; }
    }
    if (best) focusEl = best;
    paintDom(list);
    return true;
  }

  function activateDom() {
    var list = focusables();
    if (!list.length) return false;
    if (!focusEl || list.indexOf(focusEl) < 0) focusEl = list[0];
    try { focusEl.click(); } catch (e) { return false; }
    return true;
  }

  /* ---------------- 引擎 canvas 菜单 ---------------- */
  function isSlider(w) {
    return !!(w && typeof w.value === 'number' && typeof w.setFromMouse === 'function');
  }
  function widgets() {
    var g = game();
    if (!g || !g.screen || !g.screen.widgets) return [];
    return g.screen.widgets.filter(function (w) {
      return w && w.visible !== false && w.active !== false &&
             (typeof w.onPress === 'function' || isSlider(w)) &&
             Number.isFinite(w.x) && Number.isFinite(w.y) &&
             Number.isFinite(w.w) && Number.isFinite(w.h) && w.w > 4 && w.h > 4;
    });
  }
  function ensureBox() {
    if (navBox && navBox.parentNode) return navBox;
    navBox = D.createElement('div');
    navBox.id = 'fy-nav-box';
    navBox.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483200;display:none;' +
      'border:2px solid #fff;box-shadow:0 0 0 2px #000,0 0 12px rgba(255,255,255,.45)';
    (D.body || D.documentElement).appendChild(navBox);
    return navBox;
  }
  function paintBox(w) {
    if (!w) { if (navBox) navBox.style.display = 'none'; return; }
    var g = game();
    if (!g) { if (navBox) navBox.style.display = 'none'; return; }
    var box = ensureBox(), sc = 1, ins = { left: 0, top: 0 };
    try { sc = g.cssPx ? g.cssPx() : 1; } catch (e) { sc = 1; }
    try { ins = g.insets ? g.insets() : ins; } catch (e) {}
    box.style.left = ((w.x || 0) * sc + (ins.left || 0)) + 'px';
    box.style.top = ((w.y || 0) * sc + (ins.top || 0)) + 'px';
    box.style.width = (w.w * sc) + 'px';
    box.style.height = (w.h * sc) + 'px';
    box.style.display = 'block';
  }
  function paintScreen(list) {
    var g = game();
    if (!g || !g.screen || !g.screen.widgets) return;
    g.screen.widgets.forEach(function (w) { if (w) w.focused = false; });
    var w = list[screenIdx];
    if (!w) return;
    w.focused = true;
    paintBox(w);
    var nm = (typeof w.label === 'string' && w.label) ? w.label : (isSlider(w) ? '滑块' : '控件');
    pulse('▸ ' + nm);
  }
  function moveScreen(dx, dy) {
    var list = widgets();
    if (!list.length) return false;
    var i = Math.max(0, Math.min(list.length - 1, screenIdx));
    var cur = list[i];
    if (dx !== 0 && isSlider(cur)) {
      var nv = Math.max(0, Math.min(1, (cur.value || 0) + dx * 0.05));
      try { cur.setFromMouse(cur.x + 4 + (cur.w - 8) * nv); } catch (e) { cur.value = nv; }
      try { cur.onChange && cur.onChange(cur.value); } catch (e) {}
      try { cur.onRelease && cur.onRelease(cur.value); } catch (e) {}
      paintBox(cur);
      pulse('◂ ' + Math.round((cur.value || nv) * 100) + '% ▸');
      return true;
    }
    var best = -1, bestD = 1e9;
    for (var j = 0; j < list.length; j++) {
      if (j === i) continue;
      var w = list[j];
      var main = dy !== 0 ? (w.y - cur.y) * dy : (w.x - cur.x) * dx;
      if (main <= 2) continue;
      var cross = dy !== 0 ? Math.abs(w.x - cur.x) : Math.abs(w.y - cur.y);
      var d = main + cross * (dy !== 0 ? 0.45 : 1.4);
      if (d < bestD) { bestD = d; best = j; }
    }
    if (best < 0) best = Math.max(0, Math.min(list.length - 1, i + (dx || dy)));
    screenIdx = best;
    paintScreen(list);
    return true;
  }
  function activateScreen() {
    var list = widgets();
    if (!list.length) return false;
    var w = list[Math.max(0, Math.min(list.length - 1, screenIdx))] || list[0];
    if (isSlider(w)) {
      var lv = Math.round((w.value || 0) * 20) / 20;
      var nv = lv >= 1 ? 0 : Math.min(1, lv + 0.05);
      try { w.setFromMouse(w.x + 4 + (w.w - 8) * nv); } catch (e) { w.value = nv; }
      try { w.onChange && w.onChange(w.value); } catch (e) {}
      try { w.onRelease && w.onRelease(w.value); } catch (e) {}
      paintBox(w);
      pulse('已调整 ' + Math.round((w.value || nv) * 100) + '%');
      return true;
    }
    try { w.onPress(w); pulse('已选择'); } catch (e) { return false; }
    return true;
  }

  /* ---------------- 提示条（原版黑底白字，贴在底部） ---------------- */
  var tipEl = null, tipT = 0;
  function pulse(text) {
    if (!text || text === lastPulse) return;
    lastPulse = text;
    if (!tipEl) {
      tipEl = D.createElement('div');
      tipEl.id = 'fy-nav-tip';
      tipEl.style.cssText = 'position:fixed;left:50%;bottom:8%;transform:translateX(-50%);' +
        'z-index:2147483300;pointer-events:none;display:none;padding:5px 12px;' +
        'background:rgba(0,0,0,.72);border:2px solid #000;color:#fff;' +
        'font-family:"Game CJK","Noto Sans CJK SC",monospace;font-size:13px;' +
        'text-shadow:1px 1px 0 #000;white-space:nowrap';
      (D.body || D.documentElement).appendChild(tipEl);
    }
    tipEl.textContent = text;
    tipEl.style.display = 'block';
    clearTimeout(tipT);
    tipT = setTimeout(function () { if (tipEl) tipEl.style.display = 'none'; lastPulse = ''; }, 1800);
  }

  /* ---------------- 对外 ---------------- */
  function navigate(dx, dy) {
    if (panelOpen()) { moveDom(dx, dy); return true; }
    if (hasScreen()) { moveScreen(dx, dy); return true; }
    return false;
  }
  function activate() {
    if (panelOpen()) return activateDom();
    if (hasScreen()) return activateScreen();
    return false;
  }
  function back() {
    if (panelOpen()) {
      var p = visiblePanel();
      var closers = ['[data-close]', '#skClose', '#fy-close', '#mpx-close', '.sk-cls', '.close'];
      var scope = p || D;
      for (var i = 0; i < closers.length; i++) {
        var c = scope.querySelector(closers[i]) || D.querySelector(closers[i]);
        if (c) { try { c.click(); return true; } catch (e) {} }
      }
      try {
        var ev = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true });
        (p || D.body).dispatchEvent(ev);
        return true;
      } catch (e) { return false; }
    }
    var g = game();
    if (g && g.screen) {
      try { g.setScreen(g.screen.parent || null); return true; } catch (e) {}
    }
    if (inWorld() && typeof g.openPause === 'function') {
      try { g.openPause(); return true; } catch (e) {}
    }
    return false;
  }

  /* 焦点框跟随：界面没了就收起 */
  function tick() {
    /* 面板刚打开时先把焦点落在第一个控件上，用户按下方向键就知道往哪走 */
    if (panelOpen()) {
      var ae = D.activeElement;
      var typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable);
      var list0 = focusables();
      if (!typing && list0.length && (!focusEl || list0.indexOf(focusEl) < 0 || !focusEl.__fyNavMark)) {
        if (list0.indexOf(focusEl) < 0) {
          /* 默认选中「当前已选项」（皮肤库的 .sel、页签的 .on），比落在「完成」上更符合意图 */
          var seed = null, q;
          for (q = 0; q < list0.length; q++) {
            if (list0[q].classList && list0[q].classList.contains('sel')) { seed = list0[q]; break; }
          }
          if (!seed) for (q = 0; q < list0.length; q++) {
            if (list0[q].classList && list0[q].classList.contains('on')) { seed = list0[q]; break; }
          }
          focusEl = seed || list0[0];
        }
        paintDom(list0);
      }
    }
    if (navBox && navBox.style.display !== 'none') {
      if (panelOpen() || !hasScreen()) navBox.style.display = 'none';
      else {
        var fw = widgets().filter(function (w) { return w.focused; })[0];
        if (fw) paintBox(fw); else navBox.style.display = 'none';
      }
    }
  }
  /* 8fps 足够跟住界面变化，又不会每帧遍历 DOM（面板扫描要读 computedStyle） */
  function startWatch() { setInterval(tick, 125); }

  W.__fyNav = {
    navigate: navigate, activate: activate, back: back,
    active: active, panelOpen: panelOpen, hasScreen: hasScreen,
    focusables: focusables, widgets: widgets,
    reset: function () { domIdx = 0; screenIdx = 0; focusEl = null; },
    get state() { return { domIdx: domIdx, screenIdx: screenIdx, panel: panelOpen(), screen: hasScreen() }; }
  };

  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', startWatch);
  else startWatch();
})();
