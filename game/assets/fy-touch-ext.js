/* fy-touch-ext.js — 方域纪元 · 拓展按键层
 * ------------------------------------------------------------------
 * 给「触屏按键」加一层可扩展能力：
 *   1) 自定义按键：贴图（PNG/WebP/SVG/dataURL/emoji）、类型（点按/长按/切换/连发/热键）、
 *      位置（归一化）、大小、透明度、显隐，全部可在原生「控制设置」里改
 *   2) 电脑端键位映射：每个自定义按键可绑一个 KeyboardEvent.code，
 *      按下键盘等价于按下该虚拟按钮（鼠标侧不显示按钮，不会重蹈 DOM 浮层挡按钮的坑）
 *   3) 模组注册：window.__modAPI.registerTouchButton({...}) / __fyTouchExt.register()
 *
 * 设计原则（重要）：
 *   - 视觉层是 pointer-events:none 的 DOM，只负责画；触摸判定仍走引擎 canvas 的
 *     触摸链（包装 touch.start / move / end），因此不会出现「DOM 浮层吃掉点击」的问题。
 *   - 只在「游戏中且没有打开任何界面」时显示；标题界面、背包、暂停菜单一律隐藏。
 *   - 位置/大小以 gui 逻辑坐标（gui.width/height）为基准，自动适配任意分辨率。
 */
(function (W, D) {
  'use strict';

  var STORE = 'mc.toutext.v1';
  var BASE_H = 720;                 // size 基准高度：gui 高 720 时 1 size = 1 gui px
  var ID_RE = /^[A-Za-z0-9_.:\-]{1,64}$/;
  var TYPES = { tap: 1, hold: 1, toggle: 1, repeat: 1, hotkey: 1, js: 1 };

  var regs = Object.create(null);   // id -> 定义
  var order = [];                   // 绘制 / 命中顺序（后注册在上）
  var saved = Object.create(null);  // id -> 玩家改动 {nx,ny,size,alpha,show,key,type}
  var els = Object.create(null);    // id -> DOM
  var downIds = Object.create(null); // id -> true（当前按下）
  var toggleOn = Object.create(null); // id -> true（切换型当前为开）
  var repeatTimers = Object.create(null);
  var layer = null, raf = 0, lastPaint = '';

  /* ---------------- 存储 ---------------- */
  function loadSaved() {
    try {
      var raw = localStorage.getItem(STORE);
      if (raw) {
        var o = JSON.parse(raw);
        if (o && typeof o === 'object') saved = o;
      }
    } catch (e) {}
  }
  function persist() {
    try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch (e) {}
  }
  loadSaved();

  /* ---------------- 工具 ---------------- */
  function game() { return W.__game || null; }
  function num(v, d) { v = Number(v); return isFinite(v) ? v : d; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  function playing(g) {
    if (!g) return false;
    try {
      if (g.screen) return false;
      if (typeof g.playing === 'function') return !!g.playing();
      return !!(g.level && g.input);
    } catch (e) { return false; }
  }

  function guiSize() {
    var g = game();
    var w = g && g.gui && g.gui.width, h = g && g.gui && g.gui.height;
    if (!(w > 0 && h > 0)) { w = W.innerWidth || 1280; h = W.innerHeight || 720; }
    return { w: w, h: h };
  }

  function touchInst() {
    var g = game();
    return g && g.touch ? g.touch : null;
  }

  /* ---------------- 定义归一化 ---------------- */
  function normIcon(icon, label) {
    if (icon == null) return { type: 'text', value: (label || '?').slice(0, 2) };
    if (typeof icon === 'string') {
      var s = icon.trim();
      if (/^(https?:\/\/|data:image\/|blob:)/i.test(s)) return { type: 'image', value: s };
      if (/^[A-Za-z0-9_\-]+$/.test(s) && /\.(png|webp|jpe?g|gif|svg)$/i.test(s)) return { type: 'image', value: s };
      return { type: 'text', value: s.slice(0, 8) };
    }
    if (typeof icon === 'object') {
      var t = String(icon.type || '').toLowerCase();
      var v = icon.value != null ? icon.value : icon.src != null ? icon.src
            : icon.url != null ? icon.url : icon.text;
      v = v == null ? '' : String(v);
      if (t === 'image' && /^(https?:\/\/|data:image\/|blob:|\/|\.\/)/i.test(v)) return { type: 'image', value: v };
      if (t === 'sprite') return { type: 'text', value: v.slice(0, 8) };
      if (t === 'text' || t === 'emoji') return { type: 'text', value: v.slice(0, 8) };
      /* 未指明类型：按内容猜 */
      if (/^(https?:\/\/|data:image\/|blob:)/i.test(v)) return { type: 'image', value: v };
      return { type: 'text', value: v.slice(0, 8) };
    }
    return { type: 'text', value: '?' };
  }

  function normAction(a, type) {
    if (!a || typeof a !== 'object') {
      if (type === 'hotkey') return { kind: 'hotkey', code: '' };
      if (type === 'js') return { kind: 'js' };
      return { kind: 'key', code: '' };
    }
    var kind = String(a.kind || '').toLowerCase();
    if (kind === 'js' || kind === 'callback') return { kind: 'js' };
    if (kind === 'hotkey') return { kind: 'hotkey', code: String(a.code || '') };
    if (kind === 'key') return { kind: 'key', code: String(a.code || '') };
    return { kind: type === 'hotkey' ? 'hotkey' : 'key', code: String(a.code || '') };
  }

  function normKey(k) {
    var s = k == null ? '' : String(k).trim();
    return s ? s : '';
  }

  function normDef(input) {
    if (!input || typeof input !== 'object') return null;
    var id = String(input.id || '').trim();
    if (!ID_RE.test(id)) return null;
    var type = String(input.type || 'tap').toLowerCase();
    if (!TYPES[type]) type = 'tap';
    var label = String(input.label || input.title || id).slice(0, 16);
    var pos = input.pos || input.position || {};
    var d = {
      id: id,
      label: label,
      type: type,
      icon: normIcon(input.icon != null ? input.icon : input.img, label),
      shape: (String(input.shape || 'circle').toLowerCase() === 'square') ? 'square' :
             (String(input.shape || '').toLowerCase() === 'none' ? 'none' : 'circle'),
      action: normAction(input.action, type),
      onDown: typeof input.onDown === 'function' ? input.onDown : null,
      onUp: typeof input.onUp === 'function' ? input.onUp : null,
      onClick: typeof input.onClick === 'function' ? input.onClick : null,
      onHold: typeof input.onHold === 'function' ? input.onHold : null,
      onRelease: typeof input.onRelease === 'function' ? input.onRelease : null,
      group: input.group ? String(input.group).slice(0, 24) : '',
      repeatMs: clamp(num(input.repeatMs, 160), 40, 4000),
      nx: clamp01(num(pos.nx != null ? pos.nx : pos.x, 0.86)),
      ny: clamp01(num(pos.ny != null ? pos.ny : pos.y, 0.52)),
      size: clamp(num(input.size, 48), 20, 200),
      alpha: clamp(num(input.alpha, 0.92), 0.15, 1),
      show: input.show !== false,
      key: normKey(input.key || input.bindKey),
      mobileOnly: input.mobileOnly !== false,
      source: String(input.source || 'mod').slice(0, 32)
    };
    if (d.group) {
      /* 同组按键默认叠在同一位置：由模组用 setGroupActive 切换谁可见 */
      if (input.pos == null && input.position == null) {
        for (var gi = 0; gi < order.length; gi++) {
          var g = regs[order[gi]];
          if (g && g.group === d.group) { d.nx = g.nx; d.ny = g.ny; d.size = g.size; break; }
        }
      }
    }
    if (!d.action.code && type !== 'js') {
      /* 没有显式动作：若给了 key 就绑同一个键，否则视为 js 回调 */
      if (d.key) d.action = { kind: type === 'hotkey' ? 'hotkey' : 'key', code: d.key };
      else if (d.onClick || d.onDown || d.onUp) d.action = { kind: 'js' };
    }
    return d;
  }

  /* 合并玩家改动后的实际布局 */
  function layoutOf(def) {
    if (!def) return null;
    var s = saved[def.id] || {};
    return {
      nx: s.nx != null ? clamp01(num(s.nx, def.nx)) : def.nx,
      ny: s.ny != null ? clamp01(num(s.ny, def.ny)) : def.ny,
      size: s.size != null ? clamp(num(s.size, 20, 200), 20, 200) : def.size,
      alpha: s.alpha != null ? clamp(num(s.alpha, 0.15, 1), 0.15, 1) : def.alpha,
      show: s.show != null ? !!s.show : def.show,
      key: s.key != null ? normKey(s.key) : def.key,
      type: s.type != null && TYPES[s.type] ? s.type : def.type
    };
  }

  /* ---------------- 视觉层 ---------------- */
  function ensureLayer() {
    if (layer && layer.parentNode) return layer;
    if (!D.body) return null;
    layer = D.getElementById('fy-te-layer');
    if (!layer) {
      layer = D.createElement('div');
      layer.id = 'fy-te-layer';
      layer.setAttribute('aria-hidden', 'true');
      layer.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;pointer-events:none;' +
        'z-index:6;overflow:hidden;contain:layout style;';
      var st = D.createElement('style');
      st.textContent =
        '#fy-te-layer .fy-te{position:absolute;left:0;top:0;box-sizing:border-box;display:flex;' +
        'align-items:center;justify-content:center;border-radius:50%;pointer-events:none;' +
        'background:rgba(10,20,16,.52);border:2px solid rgba(226,244,234,.62);' +
        'box-shadow:0 2px 10px rgba(0,0,0,.45),inset 0 0 14px rgba(120,200,160,.16);' +
        'color:#eaf5ef;font:700 16px/1 "Game CJK","Apple Color Emoji","Segoe UI Emoji",' +
        '"Noto Color Emoji",system-ui,sans-serif;overflow:hidden;' +
        'will-change:transform,opacity;transition:filter .08s,box-shadow .12s}' +
        '#fy-te-layer .fy-te.sq{border-radius:14%}' +
        '#fy-te-layer .fy-te.plain{background:transparent;border-color:transparent;box-shadow:none}' +
        '#fy-te-layer .fy-te.on{filter:brightness(1.28);border-color:#ffd700;' +
        'box-shadow:0 0 14px rgba(255,215,0,.55),inset 0 0 16px rgba(255,215,0,.28)}' +
        '#fy-te-layer .fy-te>img{width:100%;height:100%;object-fit:contain;display:block;' +
        '-webkit-user-drag:none;user-select:none;pointer-events:none}' +
        '#fy-te-layer .fy-te>span{display:block;white-space:nowrap;line-height:1;' +
        'text-shadow:0 1px 3px rgba(0,0,0,.6);pointer-events:none}' +
        '#fy-te-layer .fy-te.empty{opacity:.35;border-style:dashed}';
      (D.head || D.documentElement).appendChild(st);
      D.body.appendChild(layer);
    }
    return layer;
  }

  function makeEl(def) {
    var d = D.createElement('div');
    d.className = 'fy-te' + (def.shape === 'square' ? ' sq' : '') + (def.shape === 'none' ? ' plain' : '');
    d.setAttribute('data-id', def.id);
    var ic = def.icon || { type: 'text', value: '?' };
    if (ic.type === 'image') {
      var img = D.createElement('img');
      img.src = ic.value;
      img.alt = '';
      img.draggable = false;
      img.onerror = function () {
        if (!d.classList.contains('empty')) { d.classList.add('empty'); img.remove(); }
      };
      d.appendChild(img);
    } else {
      var sp = D.createElement('span');
      sp.textContent = ic.value || '?';
      d.appendChild(sp);
    }
    return d;
  }

  function syncEls() {
    var L = ensureLayer();
    if (!L) return;
    var alive = Object.create(null);
    for (var i = 0; i < order.length; i++) {
      var def = regs[order[i]];
      if (!def) continue;
      alive[def.id] = 1;
      if (!els[def.id]) { els[def.id] = makeEl(def); L.appendChild(els[def.id]); }
    }
    for (var id in els) if (!alive[id]) { try { els[id].remove(); } catch (e) {} delete els[id]; }
  }

  function paint() {
    var g = game();
    var shown = playing(g) && !D.hidden;
    var gwgh = guiSize();
    var iw = W.innerWidth || gwgh.w, ih = W.innerHeight || gwgh.h;
    var sx = iw / gwgh.w, sy = ih / gwgh.h;
    var touchy = hasTouch();

    for (var i = 0; i < order.length; i++) {
      var def = regs[order[i]];
      if (!def) continue;
      var el = els[def.id];
      if (!el) continue;
      var L = layoutOf(def);
      var visible = shown && L.show !== false && (!def.mobileOnly || touchy);
      if (!visible) {
        if (el.style.display !== 'none') el.style.display = 'none';
        continue;
      }
      if (el.style.display === 'none') el.style.display = '';
      var wGui = L.size * (gwgh.h / BASE_H);
      var cx = L.nx * gwgh.w, cy = L.ny * gwgh.h;
      var px = wGui * sx, py = wGui * sy;
      var x = (cx - wGui / 2) * sx, y = (cy - wGui / 2) * sy;
      var sig = Math.round(x * 10) + ',' + Math.round(y * 10) + ',' + Math.round(px * 10) + ',' +
                Math.round(py * 10) + ',' + Math.round(L.alpha * 100) + ',' +
                ((downIds[def.id] || toggleOn[def.id]) ? 1 : 0);
      if (el.__sig === sig) continue;
      el.__sig = sig;
      el.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
      el.style.width = px.toFixed(1) + 'px';
      el.style.height = py.toFixed(1) + 'px';
      el.style.opacity = String(L.alpha);
      var fs = Math.max(9, Math.round(py * 0.46));
      var sp = el.firstChild;
      if (sp && sp.tagName === 'SPAN') sp.style.fontSize = fs + 'px';
      el.classList.toggle('on', !!(downIds[def.id] || toggleOn[def.id]));
    }
  }

  function tick() {
    raf = W.requestAnimationFrame ? W.requestAnimationFrame(tick) : W.setTimeout(tick, 40);
    try { paint(); } catch (e) {}
  }
  function startPaint() {
    if (raf) return;
    ensureLayer();
    syncEls();
    tick();
  }
  function stopPaint() {
    if (!raf) return;
    try { (W.cancelAnimationFrame || W.clearTimeout)(raf); } catch (e) {}
    raf = 0;
  }

  /* ---------------- 动作执行 ---------------- */
  /* 按住计时：引擎侧统一 120ms 回调一次，松开给总时长，模组不用自己算 Date.now */
  var holdTimers = Object.create(null), holdStarts = Object.create(null);
  function nowMs() { return W.performance && W.performance.now ? W.performance.now() : Date.now(); }
  function startHold(def, time) {
    if (typeof def.onHold !== 'function' && typeof def.onRelease !== 'function') return;
    var t0 = time || nowMs();
    holdStarts[def.id] = t0;
    if (typeof def.onHold === 'function') {
      holdTimers[def.id] = W.setInterval(function () {
        try { def.onHold({ id: def.id, ms: nowMs() - t0 }); } catch (e) { }
      }, 120);
    }
  }
  function stopHold(id, time) {
    var t0 = holdStarts[id]; delete holdStarts[id];
    if (holdTimers[id]) { W.clearInterval(holdTimers[id]); delete holdTimers[id]; }
    var def = regs[id];
    if (def && typeof def.onRelease === 'function' && t0 != null) {
      var ms = (time || nowMs()) - t0;
      try { def.onRelease({ id: id, ms: ms }); } catch (e) { }
    }
  }

  function fire(def, kind) {
    try {
      if (kind === 'down' && typeof def.onDown === 'function') def.onDown(def);
      if (kind === 'up' && typeof def.onUp === 'function') def.onUp(def);
      if (kind === 'tap' && typeof def.onClick === 'function') def.onClick(def);
    } catch (e) { try { console.warn('[fy-touch-ext] callback', e); } catch (_) {} }
  }

  function actionCode(def) {
    var L = layoutOf(def), a = def.action || {};
    return a.code || L.key || '';
  }

  function press(id, time) {
    var def = regs[id];
    if (!def || downIds[id]) return false;
    var L = layoutOf(def), type = L.type, t = touchInst(), code = actionCode(def), a = def.action || {};
    downIds[id] = 1;
    paint();
    startHold(def, time);

    if (a.kind === 'js' || type === 'js') {
      fire(def, 'down'); fire(def, 'tap');
      if (type === 'repeat') startRepeat(def);
      return true;
    }
    if (!code) return true;

    if (a.kind === 'hotkey' || type === 'hotkey') {
      var g = game();
      var hostTap = g && typeof g.tapKey === 'function' ? g.tapKey : null;
      if (hostTap) hostTap.call(g, code);
      else if (t && t.host && t.host.tapKey) t.host.tapKey(code);
      return true;
    }

    if (type === 'toggle') {
      /* 切换型：点一次开，再点一次关。点按即生效，不等抬起。 */
      if (toggleOn[id]) {
        delete toggleOn[id];
        if (t && t.keyUp) t.keyUp(code, 9e15); else holdUp(code);
        fire(def, 'up');
      } else {
        toggleOn[id] = 1;
        if (t && t.keyDown) t.keyDown(code, time + 1e9); else holdDown(code);
        fire(def, 'down');
      }
      return true;
    }

    if (type === 'tap') {
      if (t && t.keyDown) t.keyDown(code, time + 90);
      else pulse(code, 90);
    } else if (type === 'repeat') {
      if (t && t.keyDown) t.keyDown(code, time + 1e9);
      else holdDown(code);
      startRepeat(def);
    } else {
      /* hold */
      if (t && t.keyDown) t.keyDown(code, time + 1e9);
      else holdDown(code);
      fire(def, 'down');
    }
    return true;
  }

  function release(id, time) {
    var def = regs[id];
    if (!def || !downIds[id]) return false;
    delete downIds[id];
    stopHold(id, time);
    var L = layoutOf(def), type = L.type, t = touchInst(), code = actionCode(def), a = def.action || {};
    stopRepeat(id);
    paint();

    if (a.kind === 'js' || type === 'js') { fire(def, 'up'); return true; }
    if (!code) return true;

    if (type === 'toggle') return true;      // 状态已在 press 切换
    if (type === 'hotkey' || a.kind === 'hotkey') return true; // 一次即完
    if (type === 'tap') return true;         // 交给 keyUntil 自动松开
    if (type === 'hold' || type === 'repeat') {
      if (t && t.keyUp) t.keyUp(code, 9e15); else holdUp(code);
      fire(def, 'up');
      return true;
    }
    return true;
  }

  function pulse(code, ms) {
    var g = game();
    if (g && g.input && g.input.down) {
      g.input.down.add(code);
      W.setTimeout(function () { try { g.input.down.delete(code); } catch (e) {} }, ms || 90);
    }
  }
  function holdDown(code) {
    var g = game();
    if (g && g.input && g.input.down) g.input.down.add(code);
  }
  function holdUp(code) {
    var g = game();
    if (g && g.input && g.input.down) g.input.down.delete(code);
  }

  function startRepeat(def) {
    stopRepeat(def.id);
    var ms = clamp(num(layoutOf(def).repeatMs, def.repeatMs), 40, 4000);
    repeatTimers[def.id] = W.setInterval(function () {
      if (!downIds[def.id]) { stopRepeat(def.id); return; }
      var a = def.action || {}, code = actionCode(def);
      if (a.kind === 'js' || layoutOf(def).type === 'js') { fire(def, 'tap'); return; }
      if (!code) return;
      if (a.kind === 'hotkey') { var g = game(); if (g && g.tapKey) g.tapKey(code); return; }
      var t = touchInst();
      if (t && t.keyDown) t.keyDown(code, performance.now() + 70);
      else pulse(code, 70);
    }, ms);
  }
  function stopRepeat(id) {
    if (repeatTimers[id]) { W.clearInterval(repeatTimers[id]); delete repeatTimers[id]; }
  }

  /* ---------------- 触屏接管 ---------------- */
  function touchHit(x, y) {
    var g = game();
    if (!playing(g)) return null;
    var gs = guiSize(), gw = gs.w, gh = gs.h;
    for (var i = order.length - 1; i >= 0; i--) {
      var def = regs[order[i]];
      if (!def) continue;
      var L = layoutOf(def);
      if (L.show === false) continue;
      var w = L.size * (gh / BASE_H);
      var cx = L.nx * gw, cy = L.ny * gh;
      if (def.shape === 'circle') {
        var dx = x - cx, dy = y - cy, r = w / 2 + 2;
        if (dx * dx + dy * dy <= r * r) return def;
      } else {
        var h = w / 2 + 2;
        if (x >= cx - h && x <= cx + h && y >= cy - h && y <= cy + h) return def;
      }
    }
    return null;
  }

  var hooked = false, hookTries = 0, hookTimer = 0;
  function installTouchHook() {
    if (hooked) return true;
    var t = touchInst();
    if (!t || typeof t.start !== 'function') return false;
    if (t.__fyTeInstalled) { hooked = true; return true; }

    var origStart = t.start, origMove = t.move, origEnd = t.end;

    t.start = function (id, x, y, time) {
      var def = null;
      try { def = touchHit(x, y); } catch (e) {}
      if (def) {
        var prev = this.fingers.get(id);
        if (prev) this.end(id, prev.x, prev.y, time, true);
        var rec = {
          role: 'fytouch', x0: x, y0: y, x: x, y: y, t0: time, moved: false,
          holding: '', slot: 0, dropped: false, taken: false, scroll: 0,
          useFirst: false, __fyBtn: def.id
        };
        this.fingers.set(id, rec);
        try {
          var inp = this.host && this.host.input;
          if (inp) { inp.touch = true; inp.touchAt = time; }
        } catch (e) {}
        press(def.id, (time || 0) + 0);
        return;
      }
      return origStart.apply(this, arguments);
    };

    t.move = function (id, x, y, time) {
      var rec = this.fingers.get(id);
      if (rec && rec.role === 'fytouch') {
        rec.x = x; rec.y = y;
        if (!rec.moved) rec.moved = Math.hypot(x - rec.x0, y - rec.y0) > 8;
        return;
      }
      return origMove.apply(this, arguments);
    };

    t.end = function (id, x, y, time, cancel) {
      var rec = this.fingers.get(id);
      if (rec && rec.role === 'fytouch') {
        try { release(rec.__fyBtn, time || 0); } catch (e) {}
        this.fingers.delete(id);
        return;
      }
      return origEnd.apply(this, arguments);
    };

    t.__fyTeOrig = { start: origStart, move: origMove, end: origEnd };
    t.__fyTeInstalled = true;
    hooked = true;
    return true;
  }

  function waitHook() {
    if (installTouchHook() || ++hookTries > 200) { clearInterval(hookTimer); hookTimer = 0; }
  }
  hookTimer = W.setInterval(waitHook, 250);
  waitHook();

  /* ---------------- 键盘映射 ---------------- */
  function typing(e) {
    var t = e && e.target;
    if (!t || t === D.body) return false;
    var tag = String(t.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return !!t.isContentEditable;
  }

  function findKeys(code) {
    var out = [];
    for (var i = 0; i < order.length; i++) {
      var def = regs[order[i]];
      if (!def) continue;
      if (layoutOf(def).key === code) out.push(def);
    }
    return out;
  }

  function isGameKey() {
    var g = game();
    return playing(g);
  }

  W.addEventListener('keydown', function (e) {
    if (!e || e.repeat || typing(e)) return;
    if (!isGameKey()) return;
    var list = findKeys(e.code);
    for (var i = 0; i < list.length; i++) press(list[i].id, performance.now());
  }, false);

  W.addEventListener('keyup', function (e) {
    if (!e || typing(e)) return;
    var list = findKeys(e.code);
    for (var i = 0; i < list.length; i++) release(list[i].id, performance.now());
  }, false);

  /* 失焦 / 切后台：松开所有按键，避免长按卡住 */
  function releaseAll() {
    for (var id in downIds) if (id.charAt(0) !== '#') release(id, performance.now());
    for (var t in toggleOn) {
      var d = regs[t];
      if (d) {
        var code = actionCode(d), ti = touchInst();
        if (code) { if (ti && ti.keyUp) ti.keyUp(code, 9e15); else holdUp(code); }
      }
      delete toggleOn[t];
    }
    for (var k in repeatTimers) stopRepeat(k);
  }
  W.addEventListener('blur', releaseAll);
  D.addEventListener('visibilitychange', function () { if (D.hidden) releaseAll(); });

  /* ---------------- 对外 API ---------------- */
  function register(input) {
    var def = normDef(input);
    if (!def) return null;
    if (!regs[def.id]) order.push(def.id);
    regs[def.id] = def;
    /* 图标可能变了：重建 DOM，避免显示旧贴图 */
    if (els[def.id]) { try { els[def.id].remove(); } catch (e) {} delete els[def.id]; }
    syncEls();
    startPaint();
    return listOne(def.id);
  }

  function unregister(id) {
    if (!regs[id]) return false;
    stopRepeat(id);
    stopHold(id);
    delete downIds[id];
    delete toggleOn[id];
    delete regs[id];
    var i = order.indexOf(id);
    if (i >= 0) order.splice(i, 1);
    if (els[id]) { try { els[id].remove(); } catch (e) {} delete els[id]; }
    if (saved[id]) { delete saved[id]; persist(); }
    return true;
  }

  function listOne(id) {
    var def = regs[id];
    if (!def) return null;
    var L = layoutOf(def);
    return {
      id: def.id, label: def.label, type: L.type, icon: def.icon, shape: def.shape,
      nx: L.nx, ny: L.ny, size: L.size, alpha: L.alpha, show: L.show, key: L.key,
      source: def.source, action: { kind: (def.action || {}).kind || 'key', code: (def.action || {}).code || '' }
    };
  }

  function list() {
    var out = [];
    for (var i = 0; i < order.length; i++) { var o = listOne(order[i]); if (o) out.push(o); }
    return out;
  }

  /* 同组互斥显示：把 group 内除 id 外的按键隐藏，id 可见（常用于「开火/装弹」共用一个位置） */
  function setGroupActive(group, id) {
    if (!group) return false;
    var hit = false;
    for (var i = 0; i < order.length; i++) {
      var def = regs[order[i]];
      if (!def || def.group !== group) continue;
      var on = def.id === id;
      saved[def.id] = saved[def.id] || {};
      saved[def.id].show = on;
      hit = true;
    }
    if (hit) { persist(); syncEls(); paint(); }
    return hit;
  }

  function setLayout(id, patch) {
    if (!regs[id] || !patch || typeof patch !== 'object') return false;
    var s = saved[id] || (saved[id] = {});
    if (patch.nx != null) s.nx = clamp01(num(patch.nx, 0.5));
    if (patch.ny != null) s.ny = clamp01(num(patch.ny, 0.5));
    if (patch.size != null) s.size = clamp(num(patch.size, 20, 200), 20, 200);
    if (patch.alpha != null) s.alpha = clamp(num(patch.alpha, 0.9), 0.15, 1);
    if (patch.show != null) s.show = !!patch.show;
    if (patch.key != null) s.key = normKey(patch.key);
    if (patch.type != null && TYPES[patch.type]) s.type = patch.type;
    persist();
    return true;
  }

  function resetOne(id) {
    if (!regs[id]) return false;
    delete saved[id];
    persist();
    return true;
  }

  function resetAll() {
    saved = Object.create(null);
    persist();
    return true;
  }

  function hasTouch() {
    try {
      if ((W.navigator.maxTouchPoints || 0) > 0) return true;
      if ('ontouchstart' in W) return true;
      var g = game();
      if (g && g.input && g.input.touch) return true;
    } catch (e) {}
    return false;
  }

  function status() {
    return {
      version: '1.0',
      registered: order.length,
      saved: Object.keys(saved).length,
      hooked: hooked,
      visible: playing(game()) && !D.hidden && hasTouch(),
      hasTouch: hasTouch(),
      down: Object.keys(downIds).filter(function (k) { return k.charAt(0) !== '#'; })
    };
  }

  W.__fyTouchExt = {
    version: '1.0',
    register: register,
    unregister: unregister,
    list: list,
    get: listOne,
    setLayout: setLayout,
    setGroupActive: setGroupActive,
    reset: resetOne,
    resetAll: resetAll,
    status: status,
    press: function (id) { return press(id, performance.now()); },
    release: function (id) { return release(id, performance.now()); },
    hit: touchHit,
    keys: function () {
      var m = {};
      for (var i = 0; i < order.length; i++) {
        var d = regs[order[i]], L = layoutOf(d);
        if (L.key) m[L.key] = d.id;
      }
      return m;
    }
  };

  /* 启动 */
  startPaint();
  /* 游戏对象晚到：hook 靠轮询装，DOM 层先建好 */
})(window, document);
