/* fy-voice.js — 方域纪元 · 房间实时语音
 * ------------------------------------------------------------------
 * 需求落地：
 *   · 聊天按钮正下方一个半透明圆形麦克风按钮：默认关闭，点一下开麦 / 再点关麦
 *   · 麦克风下方一个圆形半透明扬声器按钮：默认打开，关掉就听不到别人说话
 *   · 聊天界面里一个「语音转文字」开关：说的话自动作为聊天消息发出去
 *
 * 技术路线：
 *   · 媒体走 WebRTC P2P（房间内 mesh，最多 12 人），服务器只转发 SDP / ICE
 *   · 信令复用同源 WebSocket：/__voice?room=CODE&name=NAME（见 server.js role=voice）
 *   · 语音转文字用浏览器自带 SpeechRecognition，本地识别，不上传音频
 *
 * 不影响游玩：
 *   · 不开麦时完全不建连、不占带宽；按钮只吃掉自身区域的指针事件
 *   · 不劫持键盘、不画全屏蒙层，按钮跟随聊天按钮布局自动避让
 */
(function () {
  'use strict';
  var W = window, D = document;
  var STT_ONLY = true;/*__FY_STT_ONLY__*/

  var KEY = { mic: 'fy.voice.mic', spk: 'fy.voice.spk', stt: 'fy.voice.stt' };
  var CFG_KEY = 'fy.voice.cfg.v1';
  var CFG = { micKey: 'KeyV', spkKey: 'KeyB', pos: null, show: true };
  function loadCfg() {
    try {
      var o = JSON.parse(localStorage.getItem(CFG_KEY) || '{}');
      if (!o || typeof o !== 'object') return;
      if (typeof o.micKey === 'string' && o.micKey) CFG.micKey = o.micKey.slice(0, 24);
      if (typeof o.spkKey === 'string' && o.spkKey) CFG.spkKey = o.spkKey.slice(0, 24);
      if (o.pos && typeof o.pos.x === 'number' && typeof o.pos.y === 'number' &&
          isFinite(o.pos.x) && isFinite(o.pos.y)) CFG.pos = { x: o.pos.x, y: o.pos.y };
      if (typeof o.show === 'boolean') CFG.show = o.show;
    } catch (e) {}
  }
  function saveCfg() { try { localStorage.setItem(CFG_KEY, JSON.stringify(CFG)); } catch (e) {} }
  function keyLabel(c) {
    if (!c) return '未设置';
    if (/^Key[A-Z]$/.test(c)) return c.slice(3);
    if (/^Digit[0-9]$/.test(c)) return c.slice(5);
    if (/^Numpad[0-9]$/.test(c)) return '小键盘' + c.slice(6);
    var m = { Space: '空格', Enter: '回车', NumpadEnter: '小键盘回车', Escape: 'ESC',
              Tab: 'Tab', ShiftLeft: '左Shift', ShiftRight: '右Shift',
              ControlLeft: '左Ctrl', ControlRight: '右Ctrl', AltLeft: '左Alt', AltRight: '右Alt',
              ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
              Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
              Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\' };
    return m[c] || c;
  }
  /* 电视端：宿主注入 __FY_TV__ / URL ?tv=1 / UA 三条判据，与 fy-controls、fy-tv 保持一致 */
  function isTvDevice() {
    try {
      if (W.__FY_TV__ === true) return true;
      var C = W.__fyControls;
      if (C && typeof C.isTv === 'function' && C.isTv()) return true;
      var q = new URLSearchParams(W.location.search), v = (q.get('tv') || '').toLowerCase();
      if (v && v !== '0' && v !== 'false') return true;
      var ua = (navigator.userAgent || '').toLowerCase();
      if (/leanback|android tv|androidtv|aft[nms]|smarttv|smart-tv|googletv|appletv|tizen|webos/.test(ua)) return true;
    } catch (e) {}
    return false;
  }
  /* STUN 只能打通锥型 NAT；手机蜂窝网 / 对称 NAT 下两端常常连不上，
     补一条公共 TURN 中继。连不上时服务端 PCM 转发还会兜底。 */
  var ICE = [
    { urls: 'stun:stun.mi.com:3478' },
    { urls: 'stun:stun.qq.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
    { urls: 'turn:openrelay.metered.ca:443?transport=tcp', username: 'openrelayproject', credential: 'openrelayproject' }
  ];
  var BTN = 42, GAP = 8;

  /* base.js（快应用运行时）会把 getUserMedia 换成「向宿主 App 发 postMessage 等授权」的版本。
     浏览器里没有宿主，那条消息没人应答，Promise 会永久 pending——
     这正是「其他网站都能申请、只有本站点了没反应」的原因。
     index.html 在任何脚本之前把原生实现存进 __FY_NATIVE_GUM__，这里优先用它。 */
  function gum(c) {
    var f = W.__FY_NATIVE_GUM__;
    if (typeof f === 'function') {
      try { return f(c); } catch (e) { return Promise.reject(e); }
    }
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      return navigator.mediaDevices.getUserMedia(c);
    }
    return Promise.reject(new Error('MediaDevicesUnavailable'));
  }

  var micOn = false, spkOn = true, sttOn = false;
  var ws = null, myId = '', localStream = null;
  var pcs = {}, audios = {}, peers = {}, senders = {};
  var joining = false, retry = 0, retryT = 0;
  /* PCM 中继：开麦后把同一路音频压缩成 16k 单声道 PCM 经 WebSocket 上行，
     既供服务端识别（语音转文字），也在 P2P 打不通时由服务端转发给队友。
     这条链路不依赖 ICE / NAT，只要 WebSocket 通就一定能听到。 */
  var PCM_RATE = 16000, PCM_CHUNK = 1600;           /* 100ms / 帧 */
  var pcmCtx = null, pcmSrcNode = null, pcmProcNode = null, pcmBuf = [];
  var pcmUpOn = false, asrCap = false, sttEngine = 'browser', sttServer = false;
  var relayCtx = null, relays = {}, lastRoom = '', roomT = 0, rxBytes = {}, txBytes = 0;
  var connSince = {}, needPlay = {}, statsT = 0, audioLocked = false;
  var box = null, micBtn = null, spkBtn = null, sttBar = null, tipEl = null;
  var placeT = 0, watchT = 0, stt = null, sttRunning = false;
  var adjusting = false, drag = null, captureAction = null, tvDisabled = false;
  var listenersBound = false, entryT = 0;

  /* ---------------- 偏好 ---------------- */
  function loadPrefs() {
    try {
      /* 麦克风状态不跨刷新恢复：页面重载后没有真实音频流，
         若把上一次的「开」恢复成绿色，用户点一下只是关麦（stopMic），
         会误以为「点了没反应、唤不醒麦克风」。扬声器/语音转文字恢复无副作用。 */
      micOn = false;
      spkOn = localStorage.getItem(KEY.spk) !== '0';
      sttOn = localStorage.getItem(KEY.stt) === '1';
    } catch (e) { micOn = false; spkOn = true; sttOn = false; }
  }
  function savePref(k, v) { try { localStorage.setItem(k, v ? '1' : '0'); } catch (e) {} }

  /* ---------------- 房间码 ---------------- */
  function roomCode() {
    var g = W.__game;
    /* 优先用引擎里真实在线的房间码，避免和「邀请码 / 单机」互相串味 */
    try {
      if (g) {
        if (g.client && (g.client.code || g.client.roomCode)) return String(g.client.code || g.client.roomCode).toUpperCase();
        if (g.server && (g.server.code || g.server.roomCode)) return String(g.server.code || g.server.roomCode).toUpperCase();
        if (g.roomCode) return String(g.roomCode).toUpperCase();
      }
    } catch (e) {}
    try {
      var q = new URLSearchParams(W.location.search);
      var c = q.get('vroom') || q.get('room') || q.get('code') || q.get('roomCode');
      if (c) return String(c).trim().toUpperCase();
    } catch (e) {}
    try {
      var r = localStorage.getItem('mpx-room') || localStorage.getItem('fy-room');
      if (r) return String(r).trim().toUpperCase();
    } catch (e) {}
    return '';
  }
  function myName() {
    var g = W.__game;
    try {
      if (g && g.player && (g.player.profileName || g.player.name)) {
        return String(g.player.profileName || g.player.name).slice(0, 16);
      }
      if (g && g.playerName) return String(g.playerName).slice(0, 16);
      var n = localStorage.getItem('mpx-name');
      if (n) return String(n).slice(0, 16);
    } catch (e) {}
    return '玩家';
  }

  /* ---------------- 提示 ---------------- */
  function tip(text, ms) {
    if (!tipEl) {
      tipEl = D.createElement('div');
      tipEl.id = 'fy-voice-tip';
      tipEl.style.cssText = 'position:fixed;left:50%;bottom:22%;transform:translateX(-50%);' +
        'z-index:2147483400;pointer-events:none;display:none;padding:5px 12px;' +
        'background:rgba(0,0,0,.78);border:2px solid #000;color:#fff;' +
        'font-family:"Game CJK","Noto Sans CJK SC",monospace;font-size:13px;' +
        'text-shadow:1px 1px 0 #000;white-space:nowrap;max-width:86vw;overflow:hidden;' +
        'text-overflow:ellipsis';
      (D.body || D.documentElement).appendChild(tipEl);
    }
    tipEl.textContent = text;
    tipEl.style.display = 'block';
    clearTimeout(tip._t);
    tip._t = setTimeout(function () { tipEl.style.display = 'none'; }, ms || 2200);
  }

  /* ---------------- 失败诊断 ----------------
     麦克风打不开的原因很多（非 https、iframe 权限策略、系统未授权、设备被占用），
     光给一句「无法开麦」用户没法自救。这里把关键环境一次性列出来，可复制。 */
  var diagEl = null;
  var DBTN = 'font-family:inherit;font-size:12px;color:#fff;background:#6f6e6f;border:2px solid #000;' +
    'box-shadow:inset 2px 2px 0 #a8a8a8,inset -2px -2px 0 #3c3c3c;padding:3px 9px;cursor:pointer;' +
    'text-shadow:1px 1px 0 #1a1a1a';

  function esc(t) {
    return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function diagLines(errName, hint) {
    var md = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    var out = ['错误：' + (errName || '未知')];
    if (hint) out.push('说明：' + hint);
    out.push('地址：' + W.location.origin);
    out.push('安全上下文：' + (W.isSecureContext ? '是' : '否（必须 https 或 localhost）'));
    out.push('媒体接口：' + (md ? '可用' : '不可用'));
    out.push('窗口嵌套：' + (W.self === W.top ? '否' : '是（父页面可能禁止麦克风）'));
    out.push('浏览器：' + String(navigator.userAgent || '').slice(0, 96));
    return out;
  }
  function showDiag(errName, hint) {
    if (!diagEl) {
      diagEl = D.createElement('div');
      diagEl.id = 'fy-voice-diag';
      diagEl.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);' +
        'z-index:2147483500;width:min(440px,92vw);background:#c6c6c6;border:2px solid #000;' +
        'box-shadow:inset 2px 2px 0 #fff,inset -2px -2px 0 #555,0 0 0 6px rgba(0,0,0,.4);' +
        'padding:10px 12px 12px;font-family:"Game CJK","Noto Sans CJK SC",monospace;' +
        'font-size:12px;line-height:1.65;color:#2b2b2b;display:none';
      /* 面板内的点击不要漏给游戏引擎（否则会顺手挖一格方块） */
      diagEl.addEventListener('pointerdown', function (e) { e.stopPropagation(); }, true);
      diagEl.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true });
      (D.body || D.documentElement).appendChild(diagEl);
    }
    var rows = diagLines(errName, hint).map(function (t) {
      return '<div style="word-break:break-all">' + esc(t) + '</div>';
    }).join('');
    var extra = (W.self !== W.top)
      ? '<button data-d="open" style="' + DBTN + '">在新窗口打开</button>' : '';
    diagEl.innerHTML =
      '<div style="font-weight:700;font-size:13px;margin-bottom:6px;color:#1d1d1d">麦克风无法开启</div>' +
      '<div style="background:#8b8b8b;box-shadow:inset 2px 2px 0 #373737,inset -2px -2px 0 #fff;' +
      'padding:6px 8px;margin-bottom:8px">' + rows + '</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">' +
        '<button data-d="copy" style="' + DBTN + '">复制诊断</button>' + extra +
        '<button data-d="close" style="' + DBTN + '">关闭</button>' +
      '</div>';
    diagEl.style.display = 'block';
    var bs = diagEl.querySelectorAll('button');
    for (var i = 0; i < bs.length; i++) {
      (function (b) {
        b.onclick = function (e) {
          if (e) { e.preventDefault(); e.stopPropagation(); }
          var k = b.getAttribute('data-d');
          if (k === 'close') { diagEl.style.display = 'none'; }
          else if (k === 'open') { try { W.open(W.location.href, '_blank'); } catch (er) {} }
          else if (k === 'copy') {
            var txt = diagLines(errName, hint).join('\n');
            try {
              if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt);
              else {
                var ta = D.createElement('textarea');
                ta.value = txt;
                (D.body || D.documentElement).appendChild(ta);
                ta.select(); D.execCommand('copy'); ta.remove();
              }
              b.textContent = '已复制';
            } catch (er) { b.textContent = '复制失败'; }
          }
        };
      })(bs[i]);
    }
  }

  /* ---------------- 按钮 ---------------- */
  var MIC_SVG = '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/>' +
    '<path d="M12 17.5V21"/></svg>';
  var SPK_SVG = '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M4 9.5v5h3.5L13 19V5L7.5 9.5H4z"/><path d="M16.5 9a4.5 4.5 0 0 1 0 6"/>' +
    '<path d="M19 6.5a8 8 0 0 1 0 11"/></svg>';
  var SPK_OFF = '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M4 9.5v5h3.5L13 19V5L7.5 9.5H4z"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5"/></svg>';
  var SLASH = '<svg viewBox="0 0 24 24" width="30" height="30" style="position:absolute;inset:0;margin:auto;' +
    'pointer-events:none" fill="none" stroke="#ff8a8a" stroke-width="2.4" stroke-linecap="round">' +
    '<path d="M5 19L19 5"/></svg>';

  /* 同一次手势里 pointerdown 已处理过，就别让 click 再来一次 */
  var lastHit = 0;
  function inRect(el, x, y) {
    if (!el) return false;
    var r = el.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }
  var hitLog = [];
  function hitMark(btn, what) {
    hitLog.push(Date.now() + ':' + what);
    if (hitLog.length > 12) hitLog.shift();
    W.__fyVoiceLog = hitLog;
    if (btn) {
      btn.style.transform = 'scale(.86)';
      setTimeout(function () { btn.style.transform = ''; }, 130);
    }
  }
  function hitMic() {
    if (adjusting) return;
    var t = Date.now();
    if (t - lastHit < 260) return;
    lastHit = t;
    hitMark(micBtn, 'mic');
    toggleMic();
  }
  function hitSpk() {
    if (adjusting) return;
    var t = Date.now();
    if (t - lastHit < 260) return;
    lastHit = t;
    hitMark(spkBtn, 'spk');
    toggleSpk();
  }
  function onGlobalDown(e) {
    if (adjusting) return;
    /* 不依赖闭包里的 shown 快照：直接看 DOM 是否真的画着，避免状态不同步导致点击被吞 */
    if (!box || box.style.display === 'none') return;
    var x, y;
    if (e.touches && e.touches.length) { x = e.touches[0].clientX; y = e.touches[0].clientY; }
    else { x = e.clientX; y = e.clientY; }
    if (x == null || y == null) return;
    if (inRect(micBtn, x, y)) {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      hitMic();
    } else if (inRect(spkBtn, x, y)) {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      hitSpk();
    }
  }

  /* 指针锁定时鼠标光标被隐藏、clientX/Y 固定为 0，左上角按钮在物理上点不到
     （实测 document.pointerLockElement === canvas #gl）。
     引擎占用了 W/A/S/D/X/T/Q/P/L/F/E/C，没占 V 和 B，所以给一对快捷键，
     保证「鼠标被锁在画面里」时也能开麦。 */
  function isTyping(e) {
    var t = e && e.target;
    if (t) {
      var tag = String(t.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || t.isContentEditable) return true;
    }
    var g = W.__game;
    return !!(g && g.screen && g.screen.isChat);
  }
  function onKey(e) {
    /* 设置面板正在等一个按键：无论当前是否在游戏里都要能捕获到 */
    if (captureAction) {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      var cc = e.code || '';
      if (cc && cc !== 'Escape') {
        if (captureAction === 'mic') CFG.micKey = cc; else CFG.spkKey = cc;
        saveCfg();
      }
      captureAction = null;
      renderCfgPanel();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (tvDisabled) return;
    if (!box || box.style.display === 'none') return;
    if (isTyping(e)) return;
    if (STT_ONLY) return;/*__FY_STT_ONLY__*/
    var k = e.code || '';
    if (k === CFG.micKey) {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      hitMic();
    } else if (k === CFG.spkKey) {
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      hitSpk();
    }
  }

  function ensureUI() {
    if (box && box.parentNode) return box;
    box = D.createElement('div');
    box.id = 'fy-voice';
    /* 容器只有两个按钮那么大，自身吃事件也不会挡到游戏画面；
       早先给容器设 pointer-events:none 想让点击穿透到引擎，结果按钮一直收不到 click
       （引擎在捕获阶段就把 pointerdown 吃掉了），表现为「点了没反应、也不弹麦克风授权」。 */
    box.style.cssText = 'position:fixed;left:0;top:0;z-index:900;pointer-events:auto;' +
      'display:flex;flex-direction:column;gap:' + GAP + 'px;align-items:center;' +
      'transition:opacity .18s';
    /*__FY_STT_ONLY__*/ box.innerHTML = '';   /* 仅保留语音转文字：不再创建麦克风/扬声器按钮 */
    (D.body || D.documentElement).appendChild(box);
    /* 引擎在 window 捕获阶段就把 pointerdown 收走了（还会 preventDefault 掉后续 click），
       DOM 按钮在部分环境里根本收不到事件。这里按坐标自己判定，绕开 hit-test：
       只要屏上画着按钮，点那个矩形就一定生效。 */
    /* window 级监听只绑一次：容器若被别的脚本抹掉后重建，重复注册会让一次点击触发多次 */
    if (!listenersBound) {
      listenersBound = true;
      W.addEventListener('pointerdown', onGlobalDown, true);
      W.addEventListener('keydown', onKey, true);
      W.addEventListener('touchstart', onGlobalDown, { capture: true, passive: false });
      /* 音频上下文 / <audio> 自动播放都需要一次真实手势，
         借每次点击解锁，避免安卓 WebView 静默挂起 */
      W.addEventListener('pointerdown', function () { unlockAudio(); retryPlay(); }, true);
      installDrag();
    }
    /* 阻止点击穿透到游戏（否则点按钮会顺手挖一格方块） */
    box.addEventListener('pointerdown', function (e) { e.stopPropagation(); }, true);
    box.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true });
    injectCss();
    paint();
    return box;
  }

  function injectCss() {
    if (D.getElementById('fyv-css')) return;
    var st = D.createElement('style');
    st.id = 'fyv-css';
    st.textContent = [
      '#fy-voice .fyv-btn{position:relative;width:' + BTN + 'px;height:' + BTN + 'px;border-radius:50%;',
      'display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer;',
      'background:rgba(10,16,24,.44);border:2px solid rgba(255,255,255,.34);color:#e8f2ff;',
      'box-shadow:0 2px 10px rgba(0,0,0,.35);backdrop-filter:blur(4px);',
      '-webkit-backdrop-filter:blur(4px);pointer-events:auto;transition:background .15s,border-color .15s,transform .1s}',
      '#fy-voice .fyv-btn:hover{background:rgba(20,32,46,.62)}',
      '#fy-voice .fyv-btn:active{transform:scale(.93)}',
      '#fy-voice .fyv-btn.on{background:rgba(36,120,82,.66);border-color:rgba(140,240,190,.85);color:#e6fff2}',
      '#fy-voice .fyv-btn.off{color:#c3d0dc;background:rgba(8,12,18,.30);border-color:rgba(255,255,255,.22)}',
      '#fy-voice .fyv-btn .dot{position:absolute;right:2px;top:2px;width:7px;height:7px;border-radius:50%;',
      'background:#5be3ac;box-shadow:0 0 6px #5be3ac;display:none}',
      '#fy-voice .fyv-btn.on .dot{display:block;animation:fyvPulse 1.6s infinite}',
      '@keyframes fyvPulse{0%,100%{opacity:.45}50%{opacity:1}}',
      /* 聊天界面里的「语音转文字」选项条 */
      '#fy-stt{position:fixed;right:10px;top:10px;z-index:901;',
      'display:none;pointer-events:none}',
      '#fy-stt .in{display:flex;align-items:center;gap:10px;padding:5px 8px;',
      'background:rgba(0,0,0,.55);border:2px solid #000;',
      'box-shadow:inset 1px 1px 0 rgba(255,255,255,.16);pointer-events:auto}',
      '#fy-stt .lb{font-family:"Game CJK","Noto Sans CJK SC",monospace;font-size:12px;color:#dfe9f3;',
      'text-shadow:1px 1px 0 #000}',
      '#fy-stt button{font-family:"Game CJK","Noto Sans CJK SC",monospace;font-size:12px;color:#fff;',
      'min-width:44px;',
      'background:#6f6e6f;border:2px solid #000;box-shadow:inset 2px 2px 0 #a8a8a8,inset -2px -2px 0 #3c3c3c;',
      'padding:3px 10px;cursor:pointer;text-shadow:1px 1px 0 #1a1a1a;pointer-events:auto}',
      '#fy-stt button.on{background:#4f7a3f}',
      '#fy-stt button.na{background:#4a4a4a;opacity:.7}',
      '#fy-stt button:hover{background:#8b8b8b}',
      '#fy-stt .st{font-size:11px;color:#9fd8b4;max-width:170px;overflow:hidden;',
      'text-overflow:ellipsis;white-space:nowrap;text-shadow:1px 1px 0 #000}',
      '#fy-stt .st.bad{color:#ffb3a0}',
      '@media(max-width:520px){#fy-stt .lb{font-size:11px}#fy-stt .st{max-width:96px}}'
    ].join('');
    (D.head || D.documentElement).appendChild(st);
  }

  function paint() {
    if (!micBtn) return;
    micBtn.classList.toggle('on', micOn);
    micBtn.classList.toggle('off', !micOn);
    micBtn.innerHTML = MIC_SVG + (micOn ? '<i class="dot"></i>' : SLASH);
    micBtn.title = (micOn ? '麦克风已开 · 点击关闭' : '麦克风已关 · 点击开麦') +
      '（快捷键 ' + keyLabel(CFG.micKey) + '）';
    spkBtn.classList.toggle('on', spkOn);
    spkBtn.classList.toggle('off', !spkOn);
    spkBtn.innerHTML = (spkOn ? SPK_SVG : SPK_OFF + SLASH);
    spkBtn.title = (spkOn ? '扬声器已开 · 点击静音别人' : '扬声器已关 · 点击收听') +
      '（快捷键 ' + keyLabel(CFG.spkKey) + '）';
    for (var k in audios) if (audios[k]) audios[k].muted = !spkOn;
  }

  /* 跟随聊天按钮：触屏端贴聊天图标正下方，键鼠端放右上角空白处 */
  function isTouchDev() {
    try { return (navigator.maxTouchPoints || 0) > 0; } catch (e) { return false; }
  }
  function place() {
    if (STT_ONLY || !box || adjusting) return;/*__FY_STT_ONLY__*/
    /* 按钮已移除，不再读取 offsetWidth / chatBounds，避免每 400ms 强制同步布局 */
    var x = W.innerWidth - BTN - 14, y = 96;
    var g = W.__game;
    if (CFG.pos) { x = CFG.pos.x; y = CFG.pos.y; }
    try {
      if (CFG.pos) throw 0;
      /* 桌面端引擎不绘制聊天图标，chatBounds 仍会给出一个贴左上角的默认矩形，
         照着摆会把按钮丢到画面左上角的空白里，所以只让触屏端跟随 */
      if (isTouchDev() && g && g.touch && typeof g.touch.chatBounds === 'function') {
        var b = g.touch.chatBounds();
        if (b && b.w > 4) {
          /* 聊天按钮的实际绘制高度常大于 chatBounds 给的 h（引擎按图标算），
             用 max(w,h) 兜住，避免麦克风压住聊天按钮 */
          var bh = Math.max(b.h || 0, b.w || 0);
          var bw = (micBtn && micBtn.offsetWidth) || BTN;
          x = b.x + b.w / 2 - bw / 2;
          y = b.y + bh + GAP + 2;
        }
      }
    } catch (e) {}
    var bw2 = (micBtn && micBtn.offsetWidth) || BTN;
    x = Math.max(4, Math.min(W.innerWidth - bw2 - 4, x));
    y = Math.max(4, Math.min(W.innerHeight - bw2 * 2 - GAP - 4, y));
    box.style.left = Math.round(x) + 'px';
    box.style.top = Math.round(y) + 'px';
  }

  /* ---------------- 语音链路 ---------------- */
  function sig(to, data) {
    if (!ws || ws.readyState !== 1) return;
    try { ws.send(JSON.stringify({ t: 'sig', to: to, data: data })); } catch (e) {}
  }

  function pcFor(id) {
    if (pcs[id]) return pcs[id];
    var pc = new W.RTCPeerConnection({ iceServers: ICE, bundlePolicy: 'max-bundle' });
    pcs[id] = pc;
    /* 关键：没开麦时也要预留一条 audio m-line。
       旧代码只在「开麦之后新建连接」时 addTrack，先连上再开麦的队友
       永远拿不到音轨；换成本地流后用 replaceTrack 填入，无需重新协商。 */
    try {
      if (localStream && micOn) {
        var tr = localStream.getAudioTracks()[0];
        if (tr) senders[id] = pc.addTrack(tr, localStream);
      }
      if (!senders[id]) senders[id] = pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
    } catch (e) {}
    pc.onicecandidate = function (e) {
      if (e.candidate) sig(id, { type: 'candidate', candidate: e.candidate });
    };
    pc.ontrack = function (e) {
      var stream = (e.streams && e.streams[0]) ? e.streams[0] :
                   new W.MediaStream([e.track]);
      attach(id, stream);
    };
    pc.onconnectionstatechange = function () {
      if (pc.connectionState === 'connected') connSince[id] = Date.now();
      else if (pc.connectionState === 'failed') {
        /* 不删 pc：留着给 ICE 重启，音频同时由服务端 PCM 转发兜底 */
        try { pc.restartIce(); } catch (e) {}
        connSince[id] = 0;
      }
    };
    return pc;
  }

  /* 开麦 / 关麦 / 切换房间后，把真实麦克风音轨灌进所有已建立的连接 */
  function updateSenders() {
    var tr = (micOn && localStream) ? (localStream.getAudioTracks()[0] || null) : null;
    for (var id in senders) {
      try {
        var p = senders[id].replaceTrack(tr);
        if (p && p.catch) p.catch(function () {});
      } catch (e) {}
    }
  }

  function attach(id, stream) {
    var a = audios[id];
    if (!a) {
      a = new W.Audio();
      a.autoplay = true;
      a.setAttribute('playsinline', '');
      /* 部分安卓 WebView 对脱离 DOM 的 audio 元素不真正播放，
         挂一个 1px 的隐藏节点，并在用户手势里补一次 play()。 */
      a.style.cssText = 'position:fixed;left:-2px;top:-2px;width:1px;height:1px;opacity:0;pointer-events:none';
      (D.body || D.documentElement).appendChild(a);
      audios[id] = a;
    }
    a.srcObject = stream;
    a.muted = true;/*__FY_STT_ONLY__*/
    try {
      var p = a.play();
      if (p && p.catch) p.catch(function () { needPlay[id] = true; });
    } catch (e) { needPlay[id] = true; }
  }

  function retryPlay() {
    for (var id in needPlay) {
      if (!needPlay[id] || !audios[id]) continue;
      try {
        var p = audios[id].play();
        needPlay[id] = false;
        if (p && p.catch) p.catch(function () {});
      } catch (e) {}
    }
  }

  function closePeer(id) {
    if (pcs[id]) { try { pcs[id].close(); } catch (e) {} delete pcs[id]; }
    if (audios[id]) { try { audios[id].srcObject = null; } catch (e) {} delete audios[id]; }
    delete peers[id]; delete senders[id]; delete rxBytes[id]; delete needPlay[id];
  }

  function closeAll() {
    for (var id in pcs) closePeer(id);
    pcs = {}; audios = {}; peers = {}; senders = {}; rxBytes = {}; needPlay = {};
    if (ws) { try { ws.close(); } catch (e) {} ws = null; }
    myId = '';
    joining = false;
  }

  /* 单人模式没有联机房间码，但「语音转文字」的识别在服务端：
     给这个标签页开一个只有自己的临时房间，只用来传 PCM / 收文字，不打扰任何人。 */
  var soloRoom = '';
  function sttRoomCode() {
    if (!soloRoom) {
      try { soloRoom = sessionStorage.getItem('fy.stt.room') || ''; } catch (e) {}
      if (!soloRoom) {
        soloRoom = 'STT-' + Math.random().toString(36).slice(2, 8).toUpperCase();
        try { sessionStorage.setItem('fy.stt.room', soloRoom); } catch (e) {}
      }
    }
    return soloRoom;
  }
  function voiceRoomCode() {
    return roomCode() || (sttOn ? sttRoomCode() : '');
  }

  function connect() {
    var code = voiceRoomCode();
    if (!code) return false;
    if (joining || (ws && (ws.readyState === 0 || ws.readyState === 1))) return false;
    joining = true;
    var proto = W.location.protocol === 'https:' ? 'wss' : 'ws';
    var url = proto + '://' + (W.__FY_RELAY_HOST__ || W.location.host) + '/__voice?role=voice&room=' +
              encodeURIComponent(code) + '&name=' + encodeURIComponent(myName());
    var sock = null;
    try { sock = new W.WebSocket(url); ws = sock; } catch (e) { joining = false; return false; }

    sock.onopen = function () { if (ws === sock) retry = 0; };
    sock.onmessage = function (ev) {
      if (ws !== sock) return;   /* 旧连接迟到的消息不能影响新连接 */
      var m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (!m) return;
      if (m.t === 'welcome') {
        myId = m.id;
        joining = false;
        if (typeof m.asr === 'boolean') asrCap = m.asr;
        (m.peers || []).forEach(function (p) { peers[p.id] = p.name; offerTo(p.id); });
        /* 收听不需要开麦：只要进了房间就把语音链路搭好。
           连上之后才知道服务器有没有识别能力：已开着识别就切到服务端引擎，
           否则会一直卡在浏览器 SpeechRecognition（国产 WebView 里通常不可用）。 */
        if (sttOn && asrCap && sttEngine !== 'server') switchToServerStt();
        else if (!sttOn) sttEngine = asrCap ? 'server' : 'browser';
        else if (!asrCap) sttEngine = 'browser';
        /* 离开世界时 PCM 上行会被停掉，重新进房间要接回来，
           否则「麦还开着」但中继兜底和识别都没声音了 */
        if (localStream && (micOn || (sttOn && sttEngine === 'server'))) startPcm();
      } else if (m.t === 'peer-join') {
        peers[m.id] = m.name;
        /* 新人负责发 offer（约定），老成员等 offer，避免同时 offer 冲突 */
      } else if (m.t === 'peer-leave') {
        closePeer(m.id);
      } else if (m.t === 'sig') {
        handleSig(m.from, m.data);
      } else if (m.t === 'stt') {
        onServerStt(m);
      } else if (m.t === 'pcm') {
        onRelayPcm(m);
      } else if (m.t === 'caps') {
        if (typeof m.asr === 'boolean') asrCap = m.asr;
        if (sttOn && asrCap && sttEngine !== 'server') switchToServerStt();
        else if (!sttOn) sttEngine = asrCap ? 'server' : 'browser';
      }
    };
    sock.onclose = function () {
      joining = false;
      /* 只清理自己：重连时旧 socket 的 close 事件晚到，
         若无条件 ws=null 会把刚建立的新连接标记成断开 */
      if (ws === sock) { ws = null; asrCap = false; }
    };
    sock.onerror = function () {};
    return true;
  }

  /* 进世界且有房间码就常驻语音信令：这样「只听不说」的队友也能收到声音。
     旧版只有开麦的人才连，导致「我开了麦、对面没开麦」时对面什么都听不到。 */
  function autoConnect(now) {
    /*__FY_STT_ONLY__*/ var code = (W.__game && W.__game.inWorld && W.__game.spawned) ? voiceRoomCode() : '';
    if (!code || !W.WebSocket) {
      if (ws || lastRoom) { closeAll(); lastRoom = ''; stopPcm(); }
      return;
    }
    if (code !== lastRoom) {
      lastRoom = code;
      closeAll();
      retry = 0;
      roomT = 0;
    }
    if (joining || (ws && (ws.readyState === 0 || ws.readyState === 1))) return;
    if (now - roomT < 1400) return;
    roomT = now;
    connect();
  }

  function offerTo(id) {
    if (STT_ONLY) return;/*__FY_STT_ONLY__*/
    var pc = pcFor(id);
    if (pc.signalingState && pc.signalingState !== 'stable') return;
    pc.createOffer({ offerToReceiveAudio: true }).then(function (d) {
      return pc.setLocalDescription(d);
    }).then(function () {
      sig(id, { type: 'offer', sdp: pc.localDescription });
    }).catch(function () {});
  }

  function handleSig(from, data) {
    if (STT_ONLY) return;/*__FY_STT_ONLY__*/
    if (!data || !from) return;
    var pc = pcs[from];
    if (data.type === 'offer') {
      pc = pcFor(from);
      pc.setRemoteDescription(new W.RTCSessionDescription(data.sdp)).then(function () {
        return pc.createAnswer();
      }).then(function (d) {
        return pc.setLocalDescription(d);
      }).then(function () {
        sig(from, { type: 'answer', sdp: pc.localDescription });
      }).catch(function () {});
    } else if (data.type === 'answer') {
      if (pc) pc.setRemoteDescription(new W.RTCSessionDescription(data.sdp)).catch(function () {});
    } else if (data.type === 'candidate') {
      if (pc) { try { pc.addIceCandidate(new W.RTCIceCandidate(data.candidate)).catch(function () {}); } catch (e) {} }
    }
  }

  /* ---------------- 麦克风 / 扬声器 ---------------- */
  var micReq = false;
  /* 请求前先摸清两件事：
     · 站点权限是不是已经被设成「阻止」——这时浏览器连弹框都不会弹，Promise 一直挂着
     · 系统到底有没有把音频输入设备交给浏览器
     知道这两点，超时后才能给一句能照着做的提示，而不是「未知错误」。 */
  function probeAudio(cb) {
    var res = { perm: '', inputs: -1 };
    var left = 2;
    function done() { if (--left === 0 && cb) cb(res); }
    try {
      if (navigator.permissions && navigator.permissions.query) {
        navigator.permissions.query({ name: 'microphone' }).then(function (p) {
          res.perm = (p && p.state) || '';
          done();
        }).catch(function () { done(); });
      } else { done(); }
    } catch (e) { done(); }
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
        navigator.mediaDevices.enumerateDevices().then(function (l) {
          var n = 0;
          for (var i = 0; i < l.length; i++) if (l[i].kind === 'audioinput') n++;
          res.inputs = n;
          done();
        }).catch(function () { done(); });
      } else { done(); }
    } catch (e) { done(); }
  }

  /* 统一的麦克风申请：开麦与「语音转文字」共用同一路音频流，
     避免两次 getUserMedia 在安卓 WebView 上互相抢占导致其中一路被静音。 */
  function acquireMic(onOk, onFail) {
    if (localStream && localStream.getAudioTracks().some(function (t) { return t.readyState === 'live'; })) {
      if (onOk) onOk(localStream);
      return;
    }
    if (micReq) { tip('正在等待麦克风授权…', 2000); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      tip(W.isSecureContext ? '当前浏览器不支持麦克风' : '需要 HTTPS 或 localhost 才能申请麦克风', 4000);
      if (onFail) onFail(new Error('MediaDevicesUnavailable'));
      return;
    }
    micReq = true;
    paint();
    tip('正在请求麦克风…', 2600);

    var pr = { perm: '', inputs: -1 };
    probeAudio(function (r) {
      pr = r;
      if (micReq && r.perm === 'denied') {
        clearTimeout(waitT); clearTimeout(fsT); clearTimeout(guardT);
        micReq = false; paint();
        tip('麦克风被浏览器阻止 · 点地址栏左侧图标 → 权限 → 麦克风 → 允许', 8000);
      }
    });
    var waitT = setTimeout(function () {
      if (micReq) tip('已请求麦克风 · 没看到弹窗就点地址栏左侧的锁图标', 5200);
    }, 3000);
    var fsT = setTimeout(function () {
      if (!micReq) return;
      var fs = D.fullscreenElement || D.webkitFullscreenElement;
      var locked = !!D.pointerLockElement;
      if (!fs && !locked) return;
      try { if (D.exitPointerLock && locked) D.exitPointerLock(); } catch (e) {}
      if (fs) {
        try {
          if (D.exitFullscreen) { var pf = D.exitFullscreen(); if (pf && pf.catch) pf.catch(function () {}); }
          else if (D.webkitExitFullscreen) D.webkitExitFullscreen();
        } catch (e) {}
      }
      tip('已退出全屏 · 请在授权框点「允许」', 7000);
    }, 8000);
    var guardT = setTimeout(function () {
      if (!micReq) return;
      micReq = false; paint();
      var msg = pr.perm === 'denied' ? '麦克风被阻止 · 点地址栏图标 → 权限 → 麦克风 → 允许'
              : pr.inputs === 0 ? '系统没给浏览器麦克风权限 · 到系统设置里打开'
              : '授权框没出现 · 点地址栏左侧图标改成允许，再点一次';
      tip(msg, 8000);
      if (onFail) onFail(new Error('Timeout'));
    }, 15000);

    function ok(stream) {
      clearTimeout(waitT); clearTimeout(fsT); clearTimeout(guardT);
      micReq = false;
      if (onOk) onOk(stream);
    }
    function fail(err) {
      clearTimeout(waitT); clearTimeout(fsT); clearTimeout(guardT);
      micReq = false;
      if (onFail) onFail(err);
    }
    var want = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false };
    gum(want).then(ok).catch(function (err) {
      var n = err && err.name;
      if (n === 'OverconstrainedError' || n === 'ConstraintNotSatisfiedError' || n === 'TypeError') {
        gum({ audio: true, video: false }).then(ok).catch(fail);
      } else fail(err);
    });
  }

  function micErrText(err) {
    var n = (err && err.name) || 'Error';
    if (n === 'NotAllowedError' || n === 'SecurityError') return '麦克风权限被拒 · 点地址栏图标允许后重试';
    if (n === 'NotFoundError' || n === 'DevicesNotFoundError') return '没有检测到麦克风设备';
    if (n === 'NotReadableError' || n === 'TrackStartError') return '麦克风被其它程序占用';
    if (n === 'OverconstrainedError' || n === 'ConstraintNotSatisfiedError') return '麦克风不支持当前音质参数';
    return '无法开麦';
  }

  function toggleMic() {
    if (micOn && localStream) { stopMic(); return; }
    unlockAudio();
    acquireMic(function (stream) {
      localStream = stream;
      micOn = true;
      savePref(KEY.mic, true);
      paint();
      updateSenders();
      if (!ws || ws.readyState !== 1) connect();
      startPcm();
      if (sttOn && sttEngine !== 'server') startSTT();
      var n = 0;
      for (var k in peers) n++;
      tip(!roomCode() ? '麦克风已开 · 进入房间后队友才能听到'
          : (n ? '麦克风已开 · 房间内 ' + n + ' 位队友能听到你'
               : '麦克风已开 · 房间里还没有其他玩家'), 4200);
    }, function (err) {
      micOn = false; paint();
      tip(micErrText(err), 5600);
    });
  }

  /* ---------------- PCM 上行 / 服务端中继 / 服务端识别 ---------------- */
  function unlockAudio() {
    try {
      var AC = W.AudioContext || W.webkitAudioContext;
      if (!AC) return;
      if (!relayCtx || relayCtx.state === 'closed') relayCtx = new AC();
      if (relayCtx.state === 'suspended' && relayCtx.resume) relayCtx.resume();
      audioLocked = true;
    } catch (e) {}
  }

  function sendPcm(a) {
    if (!ws || ws.readyState !== 1 || !W.btoa) return;
    var n = a.length, u8 = new Uint8Array(n * 2);
    for (var i = 0; i < n; i++) {
      var v = Math.max(-1, Math.min(1, a[i]));
      var s = v < 0 ? v * 0x8000 : v * 0x7FFF;
      u8[i * 2] = s & 255; u8[i * 2 + 1] = (s >> 8) & 255;
    }
    var bin = '';
    for (var j = 0; j < u8.length; j++) bin += String.fromCharCode(u8[j]);
    try {
      /* m=1 才允许服务端把这段声音转发给队友；s=1 才送去识别。
         只开「语音转文字」时麦克风不会被队友听到。 */
      ws.send(JSON.stringify({ t: 'pcm', p: W.btoa(bin),
                               m: micOn ? 1 : 0,
                               s: (sttOn && sttEngine === 'server') ? 1 : 0 }));
      txBytes += u8.length;
    } catch (e) {}
  }

  function startPcm() {
    if (pcmUpOn || !localStream) return;
    var AC = W.AudioContext || W.webkitAudioContext;
    if (!AC || !W.btoa || !AC.prototype.createScriptProcessor) {
      /* 老内核没有采集节点：P2P 语音照常，识别退回浏览器自带接口 */
      if (sttOn && sttEngine === 'server') { sttEngine = 'browser'; startSTT(); }
      return;
    }
    try {
      pcmCtx = new AC();
      if (pcmCtx.state === 'suspended' && pcmCtx.resume) pcmCtx.resume();
      pcmSrcNode = pcmCtx.createMediaStreamSource(localStream);
      pcmProcNode = pcmCtx.createScriptProcessor(2048, 1, 1);
      var mute = pcmCtx.createGain(); mute.gain.value = 0;
      var step = pcmCtx.sampleRate / PCM_RATE, carry = 0, acc = [];
      pcmProcNode.onaudioprocess = function (e) {
        if (!pcmUpOn) return;
        var inp = e.inputBuffer.getChannelData(0);
        for (var i = 0; i < inp.length; i++) {
          carry += 1;
          if (carry >= step) {
            carry -= step;
            acc.push(inp[i]);
            if (acc.length >= PCM_CHUNK) { sendPcm(acc); acc = []; }
          }
        }
      };
      pcmSrcNode.connect(pcmProcNode);
      pcmProcNode.connect(mute);
      mute.connect(pcmCtx.destination);
      pcmUpOn = true;
      if (sttOn && sttEngine === 'server') setSttState('listening', '服务端识别 · 请说话');
    } catch (e) {
      pcmUpOn = false;
      if (sttOn && sttEngine === 'server') { sttEngine = 'browser'; startSTT(); }
    }
  }

  function stopPcm() {
    pcmUpOn = false;
    try { if (pcmProcNode) pcmProcNode.onaudioprocess = null; } catch (e) {}
    try { if (pcmSrcNode) pcmSrcNode.disconnect(); } catch (e) {}
    try { if (pcmProcNode) pcmProcNode.disconnect(); } catch (e) {}
    pcmSrcNode = null; pcmProcNode = null;
    try { if (pcmCtx) pcmCtx.close(); } catch (e) {}
    pcmCtx = null;
  }

  function releaseStream() {
    if (!localStream) return;
    stopPcm();
    try { localStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    localStream = null;
  }

  function p2pHealthy(id) {
    var pc = pcs[id];
    if (!pc || pc.connectionState !== 'connected') return false;
    if ((rxBytes[id] || 0) > 0) return true;
    /* 刚连上时 getStats 还没采到第一份字节，给 2.5 秒宽限，
       否则 P2P 与中继会在这两秒里同时出声 */
    var t = connSince[id] || (connSince[id] = Date.now());
    return Date.now() - t < 2500;
  }

  function onRelayPcm(m) {
    if (STT_ONLY) return;/*__FY_STT_ONLY__*/
    if (!spkOn || !m || !m.p || !m.from || !W.atob) return;
    if (p2pHealthy(m.from)) return;   /* P2P 已在收声，忽略中继，避免两路重音 */
    var bin;
    try { bin = W.atob(m.p); } catch (e) { return; }
    var n = bin.length >> 1;
    if (!n || n > 4096) return;
    var f = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var lo = bin.charCodeAt(i * 2), hi = bin.charCodeAt(i * 2 + 1);
      var v = hi > 127 ? ((hi << 8) | lo) - 65536 : ((hi << 8) | lo);
      f[i] = v / 32768;
    }
    try {
      var AC = W.AudioContext || W.webkitAudioContext;
      if (!AC) return;
      if (!relayCtx || relayCtx.state === 'closed') relayCtx = new AC();
      if (relayCtx.state === 'suspended' && relayCtx.resume) relayCtx.resume();
      var r = relays[m.from] || (relays[m.from] = { q: [], next: 0 });
      var b = relayCtx.createBuffer(1, n, PCM_RATE);
      b.getChannelData(0).set(f);
      r.q.push(b);
      if (r.q.length > 24) r.q.shift();
      var now = relayCtx.currentTime;
      if (r.next < now) r.next = now + 0.14;   /* 抖动缓冲 */
      while (r.q.length && r.next < now + 0.5) {
        var src = relayCtx.createBufferSource();
        src.buffer = r.q.shift();
        src.connect(relayCtx.destination);
        try { src.start(r.next); } catch (e) {}
        r.next += src.buffer.duration;
      }
    } catch (e) {}
  }

  function onServerStt(m) {
    if (!sttOn || sttEngine !== 'server') return;
    var txt = String(m.text || '').trim();
    if (!txt) return;
    if (m.final) {
      var sent = sendChatText('[语音] ' + txt);
      flashStt(sent ? '已发送：' + txt.slice(0, 12) : '发送失败：' + txt.slice(0, 12));
    } else {
      flashStt('听到：' + txt.slice(0, 12));
    }
  }

  function pollStats(now) {
    if (now - statsT < 2000) return;
    statsT = now;
    for (var id in pcs) {
      (function (id) {
        var pc = pcs[id];
        if (!pc || !pc.getStats) return;
        try {
          var p = pc.getStats();
          if (!p || !p.then) return;
          p.then(function (r) {
            r.forEach(function (x) {
              if (x.type === 'inbound-rtp' && x.kind === 'audio') {
                var v = x.bytesReceived || 0;
                if (v > (rxBytes[id] || 0)) rxBytes[id] = v;
              }
            });
          }).catch(function () {});
        } catch (e) {}
      })(id);
    }
  }

  function stopMic() {
    micOn = false;
    savePref(KEY.mic, false);
    updateSenders();                 /* 立刻停止向队友推流，但保留房间连接继续收听 */
    if (!sttOn) releaseStream();
    paint();
    tip(sttOn ? '麦克风已关 · 语音转文字仍在运行' : '麦克风已关');
  }

  function toggleSpk() {
    spkOn = !spkOn;
    savePref(KEY.spk, spkOn);
    paint();
    tip(spkOn ? '扬声器开 · 能听到队友' : '扬声器关 · 静音队友');
  }

  /* ---------------- 语音转文字 ---------------- */
  function sendChatText(t) {
    var g = W.__game;
    if (g && typeof g.sendChat === 'function') {
      try { g.sendChat(t); return true; } catch (e) {}
    }
    return false;
  }
  var sttState = 'off', sttText = '', sttTextT = 0;
  var sttFatal = false, sttRestartT = 0, sttErrCount = 0;
  function setSttState(st, txt) {
    sttState = st;
    var map = { off: '', listening: '聆听中', connecting: '正在接入识别…',
                unsupported: '浏览器不支持',
                denied: '权限被拒', network: '识别服务不可用',
                nodevice: '没有麦克风', error: '识别已停止' };
    /* 记住自定义文字：syncSttBar 每 250ms 会重画一次，不能把「已发送：…」冲掉 */
    sttText = txt || (txt === '' ? '' : map[st] || '');
    var el = sttBar && sttBar.querySelector('#fy-stt-state');
    if (!el) return;
    /*__FY_STT_SMOOTH__*/ if (el.__txt === sttText && el.__st === st) return;
    el.__txt = sttText; el.__st = st;
    el.textContent = sttText;
    el.className = 'st' + (st !== 'off' && st !== 'listening' ? ' bad' : '');
    el.title = el.textContent;
  }
  function flashStt(txt) {
    setSttState('listening', txt);
    clearTimeout(sttTextT);
    sttTextT = setTimeout(function () {
      if (sttOn && !sttFatal) setSttState('listening');
    }, 2600);
  }
  function startSTT() {
    if (sttRunning || sttFatal) return;
    var SR = W.SpeechRecognition || W.webkitSpeechRecognition;
    /* 关键：语音转文字自己会申请麦克风，不必先点开麦。
       旧代码要求 sttOn && micOn，用户只开「语音转文字」时什么都不发生。 */
    if (!SR) { setSttState('unsupported'); return; }
    if (!stt) {
      stt = new SR();
      stt.lang = 'zh-CN';
      stt.continuous = true;
      stt.interimResults = true;
      stt.maxAlternatives = 1;
      stt.onresult = function (e) {
        var interim = '';
        for (var i = e.resultIndex; i < e.results.length; i++) {
          var r = e.results[i], txt = String(r[0].transcript || '').trim();
          if (!txt) continue;
          if (r.isFinal) {
            var sent = sendChatText('[语音] ' + txt);
            flashStt(sent ? '已发送：' + txt.slice(0, 12) : '发送失败：' + txt.slice(0, 12));
          } else interim = txt;
        }
        if (interim) flashStt('听到：' + interim.slice(0, 12));
      };
      stt.onerror = function (ev) {
        var code = (ev && ev.error) || 'unknown';
        if (code === 'no-speech' || code === 'aborted') return;
        sttErrCount++;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          sttFatal = true; setSttState('denied');
          tip('语音识别权限被拒 · 点地址栏图标允许麦克风后重试', 6500);
        } else if (code === 'network') {
          setSttState('network');
          tip('浏览器语音识别需要联网，当前网络不可用 · 可直接在聊天框输入', 7000);
        } else if (code === 'audio-capture') {
          sttFatal = true; setSttState('nodevice');
          tip('没有检测到麦克风，无法语音转文字', 6000);
        } else setSttState('error');
        /* 连续失败就停手，别让界面一直显示「聆听中」却始终没结果 */
        if (sttErrCount >= 3) sttFatal = true;
      };
      stt.onend = function () {
        sttRunning = false;
        if (sttOn && !sttFatal && sttEngine === 'browser') {
          clearTimeout(sttRestartT);
          sttRestartT = setTimeout(function () { if (sttOn && !sttFatal) startSTT(); }, 500);
        } else if (!sttFatal) setSttState('off');
      };
    }
    try {
      stt.start();
      sttRunning = true;
      sttErrCount = 0;
      setSttState('listening');
    } catch (e) {
      /* 实例已在跑时重复 start 会抛 InvalidStateError，交给 onend 接管 */
      sttRunning = false;
    }
  }
  function stopSTT() {
    clearTimeout(sttRestartT);
    clearTimeout(sttTextT);
    sttFatal = false; sttErrCount = 0;
    sttRunning = false;
    if (stt) { try { stt.stop(); } catch (e) {} }
    setSttState('off');
  }

  /* ---------------- 聊天界面里的选项条 ---------------- */
  function ensureSttBar() {
    if (sttBar && sttBar.parentNode) return sttBar;
    injectCss();
    sttBar = D.createElement('div');
    sttBar.id = 'fy-stt';
    sttBar.innerHTML = '<div class="in">' +
      '<span class="lb">语音转文字</span>' +
      '<span class="st" id="fy-stt-state"></span>' +
      '<button type="button" id="fy-stt-btn">关</button></div>';
    (D.body || D.documentElement).appendChild(sttBar);
    sttBar.querySelector('#fy-stt-btn').onclick = function (e) {
      e.preventDefault();
      e.stopPropagation();
      toggleStt();
    };
    return sttBar;
  }

  /* 从浏览器识别切到服务端识别：两条链路不能同时跑，否则一次说话会发两条 */
  function switchToServerStt() {
    sttEngine = 'server';
    sttFatal = false;
    stopSTT();
    setSttState('connecting');
    acquireMic(function (stream) {
      localStream = stream;
      startPcm();
      setSttState('listening', '服务端识别 · 请说话');
    }, function (err) {
      /* 拿不到麦克风就没有音频可识别，退回浏览器引擎（有总比没有强） */
      sttEngine = 'browser';
      startSTT();
      tip('服务端识别需要麦克风 · ' + micErrText(err), 6200);
    });
  }

  function toggleStt() {
    var SR = W.SpeechRecognition || W.webkitSpeechRecognition;
    var b = sttBar && sttBar.querySelector('#fy-stt-btn');
    if (!SR && !asrCap) {
      /* 浏览器不支持、服务端也没装识别模块：给一句能照着做的提示，别静默无反应 */
      if (b) { b.textContent = '不可用'; b.classList.add('na'); }
      setSttState('unsupported');
      tip('当前环境不支持语音识别 · 用 Chrome 官方版，或为服务器安装离线识别模块', 7000);
      return;
    }
    sttOn = !sttOn;
    savePref(KEY.stt, sttOn);
    if (b) { b.textContent = sttOn ? '开' : '关'; b.classList.toggle('on', sttOn); b.classList.remove('na'); }
    if (sttOn) {
      sttFatal = false;
      sttEngine = asrCap ? 'server' : 'browser';
      unlockAudio();
      if (sttEngine === 'server') {
        /* 服务端离线识别：不依赖浏览器的 SpeechRecognition（国产 WebView 普遍没有，
           或因为连不上识别服务直接报 network），音频经 WebSocket 送给服务器 */
        acquireMic(function (stream) {
          localStream = stream;
          startPcm();
          setSttState('listening', '服务端识别 · 请说话');
        }, function (err) { tip('无法开启语音转文字 · ' + micErrText(err), 6200); });
        tip('语音转文字已开 · 服务器离线识别，说话自动发到聊天', 4200);
      } else {
        startSTT();
        tip('语音转文字已开 · 浏览器识别，说话自动发到聊天', 4200);
      }
    } else {
      stopSTT();
      if (!micOn) releaseStream();
      setSttState('off');
      tip('语音转文字已关');
    }
  }

  function isChatScreen() {
    var g = W.__game, s = g && g.screen;
    if (!s) return false;
    if (s.isChat) return true;
    /* 引擎压缩后类名会变，补两条结构判据，避免整条开关消失 */
    var cn = String((s.constructor && s.constructor.name) || '');
    if (/chat/i.test(cn)) return true;
    return !!(s.input && typeof s.historyPos === 'number' && typeof s.draft === 'string');
  }

  function syncSttBar() {
    var on = isChatScreen();
    if (on) {
      ensureSttBar();
      /* 右上角常驻：聊天界面的输入框与按钮由 canvas 自绘，按 GUI 坐标换算
         会和实际绘制位置差一截；固定在空白角落既不挡输入也不挡历史。 */
      sttBar.style.display = 'block';
      var b = sttBar.querySelector('#fy-stt-btn');
      if (b) {
        var SR = W.SpeechRecognition || W.webkitSpeechRecognition;
        if (!SR && !asrCap && !sttOn) {
          b.textContent = '不可用'; b.classList.add('na');
          if (sttState === 'off') setSttState('unsupported');
        } else {
          b.textContent = sttOn ? '开' : '关';
          b.classList.toggle('on', sttOn); b.classList.remove('na');
        }
      }
      setSttState(sttState, sttText);
    } else if (sttBar && sttBar.style.display !== 'none') {
      sttBar.style.display = 'none';
    }
  }

  /* 只在「真的在游戏里、且没有全屏面板打开」时显示语音按钮。
     标题屏 / 主菜单 / 背包 / 设置 / 结算面板里一律隐藏——
     压暗后仍然可见但点不着是最糟的状态（用户会以为按钮坏了）。 */
  function shouldShow() {
    var g = W.__game;
    if (!g || !g.inWorld || !g.spawned) return false;
    /* 曾经用 __fyNav.panelOpen() / g.screen 判断「有没有打开面板」，这两个判据
       语义都不稳定（g.screen 进世界后常驻、panelOpen 会被任意 fixed 大浮层触发），
       多次导致「按钮又不见了」。现在只认一条：真的进世界了就显示。
       面板打开时按钮浮在右上角也能点，比整组消失好排查。 */
    if (!CFG.show && !/[?&]voice=1/.test(W.location.search)) return false;
    return true;
  }
  var showT = 0, shown = null, hinted = false;
  function syncShow() {
    if (tvDisabled) return;
    /* 容器可能被别的脚本/页面重建抹掉，发现不在 DOM 就重建，避免「按钮不见了」 */
    if (!box || !box.parentNode) { box = null; shown = null; ensureUI(); }
    if (!box) return;
    var on = shouldShow();
    if (on === shown) return;
    shown = on;
    box.style.display = on ? 'flex' : 'none';
    if (on) {
      place();
      /* 第一次进游戏提一句快捷键：指针锁定后鼠标根本点不到左上角，
         不给这句提示，玩家会以为语音坏了。只提示一次。 */
      if (!hinted) {
        hinted = true;
        var seen = false;
        try { seen = localStorage.getItem('fy.voice.hint') === '1'; } catch (e) {}
        if (!seen) {
          setTimeout(function () {
            /*__FY_STT_ONLY__*/ tip('语音转文字：聊天界面右上角开关，说话自动变文字发到聊天', 4200);
          }, 1200);
          try { localStorage.setItem('fy.voice.hint', '1'); } catch (e) {}
        }
      }
    }
  }

  /* ---------------- 主循环 ---------------- */
  function loop() {
    var now = Date.now();
    if (now - placeT > 400) { placeT = now; place(); }
    if (now - watchT > 250) { watchT = now; syncSttBar(); }
    if (now - showT > 200) { showT = now; syncShow(); }
    if (now - entryT > 300) { entryT = now; syncEntry(); }
    autoConnect(now);
    pollStats(now);
    requestAnimationFrame(loop);
  }

  /* ---------------- 独立自检页 ----------------
     手机上没有控制台，出问题只能靠肉眼。
     访问 ?voicetest=1 直接给一个大按钮，点一下就知道是权限、设备还是协议的问题。 */
  function renderVoiceTest() {
    var md = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    /* 页面策略可能把麦克风整个关掉（响应头 Permissions-Policy 或父页面 allow 属性），
       这种情况下 getUserMedia 不发请求，表现就是一直挂着。 */
    var fp = '未知';
    try {
      var P = D.permissionsPolicy || D.featurePolicy;
      if (P && P.allowsFeature) fp = P.allowsFeature('microphone') ? '允许 ✓' : '禁止 ✗（被页面策略拦截）';
    } catch (e) { fp = '读取失败'; }
    var rows = [
      '地址：' + String(W.location.href).slice(0, 88),
      '安全上下文：' + (W.isSecureContext ? '是 ✓' : '否 ✗（必须 https 或 localhost）'),
      '媒体接口：' + (md ? '可用 ✓' : '不可用 ✗'),
      '麦克风策略：' + fp,
      '窗口嵌套：' + (W.self === W.top ? '否' : '是（父页面可能禁止麦克风）'),
      '浏览器：' + String(navigator.userAgent || '').slice(0, 78)
    ];
    var d = D.createElement('div');
    d.id = 'fy-vt';
    d.style.cssText = 'position:fixed;inset:0;z-index:2147483600;background:#151515;' +
      'display:flex;align-items:center;justify-content:center;padding:14px;' +
      'font-family:"Game CJK","Noto Sans CJK SC",monospace;color:#2b2b2b';
    d.innerHTML = '<div style="width:min(440px,94vw);background:#c6c6c6;border:2px solid #000;' +
      'box-shadow:inset 2px 2px 0 #fff,inset -2px -2px 0 #555,0 0 0 6px rgba(0,0,0,.5);padding:14px">' +
      '<div style="font-size:16px;font-weight:700;margin-bottom:10px">麦克风自检</div>' +
      '<div style="background:#8b8b8b;box-shadow:inset 2px 2px 0 #373737,inset -2px -2px 0 #fff;' +
      'padding:8px 9px;font-size:12px;line-height:1.75;margin-bottom:12px">' +
      rows.map(function (t) { return '<div style="word-break:break-all">' + esc(t) + '</div>'; }).join('') +
      '<div id="fy-vt-info" style="margin-top:5px;border-top:1px solid #6f6f6f;padding-top:5px">正在读取设备…</div>' +
      '</div>' +
      '<button type="button" id="fy-vt-go" style="width:100%;padding:13px 10px;font-size:15px;' +
      'font-family:inherit;color:#fff;background:#6f6e6f;border:2px solid #000;' +
      'box-shadow:inset 2px 2px 0 #a8a8a8,inset -2px -2px 0 #3c3c3c;cursor:pointer;' +
      'text-shadow:1px 1px 0 #1a1a1a">点击测试麦克风</button>' +
      '<div id="fy-vt-out" style="margin-top:10px;font-size:13px;line-height:1.6;min-height:40px;' +
      'word-break:break-all"></div>' +
      '<div style="margin-top:10px;display:flex;gap:6px">' +
      '<button type="button" id="fy-vt-copy" style="flex:1;padding:8px;font-family:inherit;font-size:12px;' +
      'color:#fff;background:#6f6e6f;border:2px solid #000;box-shadow:inset 2px 2px 0 #a8a8a8,' +
      'inset -2px -2px 0 #3c3c3c;cursor:pointer;text-shadow:1px 1px 0 #1a1a1a">复制诊断</button>' +
      '<button type="button" id="fy-vt-reload" style="flex:1;padding:8px;font-family:inherit;font-size:12px;' +
      'color:#fff;background:#6f6e6f;border:2px solid #000;box-shadow:inset 2px 2px 0 #a8a8a8,' +
      'inset -2px -2px 0 #3c3c3c;cursor:pointer;text-shadow:1px 1px 0 #1a1a1a">重新检测</button>' +
      '</div>' +
      '<div style="margin-top:8px;font-size:11px;color:#5a5a5a;line-height:1.6">' +
      '失败时把上面这一屏截图发出来即可定位。</div>' +
      '</div>';
    (D.body || D.documentElement).appendChild(d);
    var out = d.querySelector('#fy-vt-out');
    var info = d.querySelector('#fy-vt-info');
    var btn = d.querySelector('#fy-vt-go');
    var lastInfo = '';
    /* 设备数 / 权限状态先摆出来：这两行能直接把「没设备」和「被阻止」区分开 */
    probeAudio(function (r) {
      var p = r.perm === 'granted' ? '已允许' : r.perm === 'denied' ? '已阻止 ✗'
            : r.perm === 'prompt' ? '尚未询问' : '未知';
      lastInfo = '音频输入设备：' + (r.inputs < 0 ? '读取失败' : r.inputs + ' 个' + (r.inputs === 0 ? ' ✗' : '')) +
        '；麦克风权限：' + p;
      info.innerHTML =
        '音频输入设备：' + (r.inputs < 0 ? '读取失败' : r.inputs + ' 个' + (r.inputs === 0 ? ' ✗' : '')) +
        '<br>麦克风权限：' + p;
    });

    d.querySelector('#fy-vt-reload').onclick = function () { try { W.location.reload(); } catch (e) {} };
    d.querySelector('#fy-vt-copy').onclick = function () {
      var txt = rows.concat([lastInfo, '结果：' + (out.innerText || '')]).join('\n');
      var self = this;
      function ok() { self.textContent = '已复制'; setTimeout(function () { self.textContent = '复制诊断'; }, 1600); }
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(txt).then(ok, ok); }
        else {
          var ta = D.createElement('textarea');
          ta.value = txt;
          (D.body || D.documentElement).appendChild(ta);
          ta.select(); D.execCommand('copy'); ta.remove(); ok();
        }
      } catch (e) { self.textContent = '复制失败'; }
    };

    var busy = false;
    btn.onclick = function () {
      if (busy) return;
      if (!md) {
        out.textContent = '✗ 没有麦克风接口 · ' +
          (W.isSecureContext ? '这个浏览器不支持 getUserMedia' : '请改用 https 或 localhost 打开本页');
        return;
      }
      busy = true;
      out.textContent = '正在请求…（如果系统弹窗出现，请点允许）';
      var t0 = Date.now();
      var tick = setInterval(function () {
        out.textContent = '正在请求… ' + Math.round((Date.now() - t0) / 1000) + ' 秒（弹窗出现请点允许）';
      }, 1000);
      function end() { busy = false; clearInterval(tick); clearTimeout(to); }
      /* 这里也加超时：Promise 悬挂时界面必须自己说话，否则看起来就是「点了没反应」 */
      var to = setTimeout(function () {
        end();
        out.innerHTML = '<b style="color:#8e2a1e">✗ 12 秒没有任何返回</b><br>' +
          '手机有麦克风、Chrome 也识别到了，但授权框没弹出来。<br>' +
          '按顺序做：<br>' +
          '1. Chrome 设置 → 网站设置 → 麦克风 → 确认不是「不允许」<br>' +
          '2. 地址栏左侧图标 → 权限 → 麦克风 → 允许<br>' +
          '3. 手机设置 → 应用 → Chrome → 权限 → 麦克风 → 允许<br>' +
          '4. 以上都做了还这样：换一个浏览器（Edge / 系统浏览器）打开本页，能成功就说明是 Chrome 这边的问题';
        btn.textContent = '再试一次';
      }, 12000);
      gum({ audio: true, video: false }).then(function (st) {
        end();
        var n = st.getAudioTracks().length;
        out.innerHTML = '<b style="color:#1f6b3a">✓ 成功：已拿到麦克风（' + n + ' 轨音频）</b>';
        btn.textContent = '再次测试';
        setTimeout(function () {
          try { st.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        }, 1800);
      }).catch(function (e) {
        end();
        var n = (e && e.name) || 'Error';
        var hint = '';
        if (n === 'NotAllowedError') hint = '权限被拒：点地址栏图标允许，或到系统设置里给浏览器开麦克风';
        else if (n === 'NotFoundError') hint = '没检测到麦克风设备';
        else if (n === 'NotReadableError') hint = '被其它应用占用';
        else if (n === 'OverconstrainedError') hint = '设备不支持请求的参数';
        out.innerHTML = '<b style="color:#8e2a1e">✗ 失败：' + esc(n) + '</b><br>' + esc(hint || (e && e.message) || '');
        btn.textContent = '再试一次';
      });
    };
  }

  /* ---------------- 可拖动定位（手机端「调位置」） ----------------
     调整模式下按钮不响应开麦/静音，直接用坐标搬动容器；结束时写入 CFG.pos。 */
  function installDrag() {
    function start(x, y, e) {
      if (!adjusting || !box) return;
      drag = { sx: x, sy: y, ox: parseFloat(box.style.left) || 0, oy: parseFloat(box.style.top) || 0 };
      if (e) {
        e.preventDefault(); e.stopPropagation();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      }
    }
    function move(x, y, e) {
      if (!adjusting || !drag || !box) return;
      var bw = (micBtn && micBtn.offsetWidth) || BTN;
      var nx = Math.max(4, Math.min(W.innerWidth - bw - 4, drag.ox + x - drag.sx));
      var ny = Math.max(4, Math.min(W.innerHeight - bw * 2 - GAP - 4, drag.oy + y - drag.sy));
      box.style.left = Math.round(nx) + 'px';
      box.style.top = Math.round(ny) + 'px';
      if (e) {
        e.preventDefault(); e.stopPropagation();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      }
    }
    function end(e) {
      if (!adjusting) return;
      drag = null;
      if (e) {
        e.preventDefault(); e.stopPropagation();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      }
    }
    W.addEventListener('touchstart', function (e) {
      if (!adjusting || !e.touches || !e.touches[0]) return;
      start(e.touches[0].clientX, e.touches[0].clientY, e);
    }, { capture: true, passive: false });
    W.addEventListener('touchmove', function (e) {
      if (!adjusting || !drag || !e.touches || !e.touches[0]) return;
      move(e.touches[0].clientX, e.touches[0].clientY, e);
    }, { capture: true, passive: false });
    W.addEventListener('touchend', function (e) { if (adjusting && drag) end(e); },
      { capture: true, passive: false });
    W.addEventListener('pointerdown', function (e) {
      if (!adjusting || e.pointerType === 'touch') return;
      start(e.clientX, e.clientY, e);
    }, true);
    W.addEventListener('pointermove', function (e) {
      if (!adjusting || !drag || e.pointerType === 'touch') return;
      move(e.clientX, e.clientY, e);
    }, true);
    W.addEventListener('pointerup', function (e) { if (adjusting && drag) end(e); }, true);
  }

  function injectCfgCss() {
    if (D.getElementById('fyv-cfg-css')) return;
    var st = D.createElement('style');
    st.id = 'fyv-cfg-css';
    st.textContent = [
      '#fy-voice-cfg{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:950;',
      'width:min(320px,88vw);padding:14px;background:rgba(16,26,36,.96);',
      'border:1px solid rgba(150,200,230,.6);border-radius:10px;color:#eaf4ff;',
      'font:13px/1.5 system-ui,-apple-system,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.6)}',
      '#fy-voice-cfg .hd{font-size:15px;font-weight:700;margin-bottom:10px;color:#fff}',
      '#fy-voice-cfg button{display:block;width:100%;margin:6px 0;padding:9px 10px;text-align:left;',
      'color:#eaf4ff;background:#2b4256;border:1px solid #4a6b86;border-radius:6px;cursor:pointer;font:inherit}',
      '#fy-voice-cfg button:hover{background:#3a5872}',
      '#fy-voice-cfg button.cl{text-align:center;background:#5a3a3a;border-color:#8a5a5a}',
      '#fy-voice-cfg .tx{margin-top:10px;font-size:11px;color:#9fb6c9}',
      '#fy-voice-cfg b{color:#8fe3b0}',
      '#fy-voice-adjust-bar{position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:970;',
      'display:flex;gap:10px;align-items:center;padding:8px 12px;background:rgba(16,26,36,.96);',
      'border:1px solid #7fd8ff;border-radius:8px;color:#eaf4ff;font:13px system-ui,sans-serif}',
      '#fy-voice-adjust-bar button{padding:6px 14px;color:#fff;background:#2f7f5b;',
      'border:0;border-radius:5px;cursor:pointer;font:inherit}'
    ].join('');
    (D.head || D.documentElement).appendChild(st);
  }

  /* 「调键位 / 控制设置」界面里浮出的入口：这些屏是引擎 canvas 绘制的，
     用 DOM 按钮叠在上面即可，不必改动 4MB 的引擎 bundle。 */
  function ctlScreenOpen() {
    var C = W.__fyControls;
    if (C && typeof C.isOpen === 'function') { try { if (C.isOpen()) return true; } catch (e) {} }
    var g = W.__game, sc = g && g.screen;
    if (!sc) return false;
    var t = ''; try { t = String(sc.title || ''); } catch (e) {}
    return /控制设置|按键绑定|键位|触屏|遥控器|手柄/.test(t);
  }
  function syncEntry() {
    if (tvDisabled) return;
    var on = ctlScreenOpen() && !D.getElementById('fy-voice-cfg') && !adjusting;
    var el = D.getElementById('fy-voice-ctl-entry');
    if (!on) { if (el) el.style.display = 'none'; return; }
    if (!el) {
      el = D.createElement('button');
      el.id = 'fy-voice-ctl-entry'; el.type = 'button';
      el.textContent = '语音按钮设置…';
      el.style.cssText = 'position:fixed;left:50%;top:6px;transform:translateX(-50%);z-index:960;' +
        'padding:7px 16px;font:13px/1.2 system-ui,sans-serif;color:#fff;background:rgba(24,38,52,.92);' +
        'border:1px solid rgba(150,200,230,.7);border-radius:6px;cursor:pointer;' +
        'box-shadow:0 2px 8px rgba(0,0,0,.4)';
      el.onclick = function (e) { e.preventDefault(); e.stopPropagation(); openSettings(); };
      el.addEventListener('pointerdown', function (e) { e.stopPropagation(); }, true);
      el.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true });
      (D.body || D.documentElement).appendChild(el);
    }
    el.style.display = 'block';
  }

  function openSettings() {
    if (tvDisabled) { tip('电视端已禁用语音功能', 2600); return; }
    injectCfgCss();
    var d = D.getElementById('fy-voice-cfg');
    if (!d) {
      d = D.createElement('div');
      d.id = 'fy-voice-cfg';
      d.addEventListener('pointerdown', function (e) { e.stopPropagation(); }, true);
      d.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true });
      (D.body || D.documentElement).appendChild(d);
    }
    d.style.display = 'block';
    renderCfgPanel();
  }
  function renderCfgPanel() {
    var d = D.getElementById('fy-voice-cfg');
    if (!d) return;
    var capMic = captureAction === 'mic', capSpk = captureAction === 'spk';
    d.innerHTML =
      '<div class="hd">语音按钮设置</div>' +
      '<button type="button" id="fy-cfg-mic">麦克风快捷键：<b>' + esc(keyLabel(CFG.micKey)) +
        '</b>　' + (capMic ? '请按任意键…' : '改键') + '</button>' +
      '<button type="button" id="fy-cfg-spk">扬声器快捷键：<b>' + esc(keyLabel(CFG.spkKey)) +
        '</b>　' + (capSpk ? '请按任意键…' : '改键') + '</button>' +
      '<button type="button" id="fy-cfg-pos">调整按钮位置（拖动）</button>' +
      '<button type="button" id="fy-cfg-reset">恢复默认位置</button>' +
      '<button type="button" id="fy-cfg-toggle">' + (CFG.show ? '暂时隐藏按钮' : '重新显示按钮') + '</button>' +
      '<div class="tx">改键立刻生效；位置保存在本机，换设备互不影响。<br>' +
        '手机端点「调整按钮位置」后可直接拖动按钮，点「完成」保存。</div>' +
      '<button type="button" id="fy-cfg-close" class="cl">关闭</button>';
    function bind(id, fn) { var b = d.querySelector('#' + id); if (b) b.onclick = fn; }
    function stop(e) { e.preventDefault(); e.stopPropagation(); }
    bind('fy-cfg-mic', function (e) { stop(e); captureAction = 'mic'; renderCfgPanel(); });
    bind('fy-cfg-spk', function (e) { stop(e); captureAction = 'spk'; renderCfgPanel(); });
    bind('fy-cfg-pos', function (e) { stop(e); beginAdjust(); });
    bind('fy-cfg-reset', function (e) {
      stop(e); CFG.pos = null; saveCfg(); place(); renderCfgPanel(); tip('已恢复默认位置', 2200);
    });
    bind('fy-cfg-toggle', function (e) {
      stop(e); CFG.show = !CFG.show; saveCfg(); renderCfgPanel();
      shown = null; syncShow();
      tip(CFG.show ? '语音按钮已显示' : '语音按钮已隐藏', 2200);
    });
    bind('fy-cfg-close', function (e) {
      stop(e); captureAction = null;
      var x = D.getElementById('fy-voice-cfg'); if (x) x.style.display = 'none';
    });
  }
  function beginAdjust() {
    adjusting = true; drag = null;
    var d = D.getElementById('fy-voice-cfg'); if (d) d.style.display = 'none';
    var b = D.getElementById('fy-voice-adjust-bar');
    if (!b) {
      b = D.createElement('div'); b.id = 'fy-voice-adjust-bar';
      b.innerHTML = '<span>拖动语音按钮到合适位置</span><button type="button" id="fy-adj-done">完成</button>';
      b.addEventListener('pointerdown', function (e) { e.stopPropagation(); }, true);
      b.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true });
      (D.body || D.documentElement).appendChild(b);
      b.querySelector('#fy-adj-done').onclick = function (e) {
        e.preventDefault(); e.stopPropagation(); endAdjust();
      };
    }
    b.style.display = 'flex';
    if (box) { box.style.outline = '2px dashed #7fd8ff'; box.style.outlineOffset = '3px'; }
    tip('拖动语音按钮到合适位置，点「完成」保存', 5200);
  }
  function endAdjust() {
    adjusting = false; drag = null;
    var b = D.getElementById('fy-voice-adjust-bar'); if (b) b.style.display = 'none';
    if (box) {
      box.style.outline = ''; box.style.outlineOffset = '';
      if (box.style.left) CFG.pos = { x: parseFloat(box.style.left), y: parseFloat(box.style.top) };
      saveCfg();
    }
    var d = D.getElementById('fy-voice-cfg');
    if (d) { d.style.display = 'block'; renderCfgPanel(); }
    tip('语音按钮位置已保存', 2200);
  }

  function boot() {
    if (/[?&]voicetest=1/.test(W.location.search)) { loadPrefs(); renderVoiceTest(); return; }
    /* 电视端没有麦克风、也不做房间语音：整套 UI 与信令都不初始化 */
    if (isTvDevice()) {
      tvDisabled = true;
      W.__fyVoice = {
        disabled: 'tv',
        mic: function () { return false; },
        speaker: function () { return false; },
        stt: function () { return false; },
        room: function () { return ''; },
        env: function () { return { disabled: 'tv' }; },
        diag: function () { return '电视端已禁用语音功能'; },
        panel: function () {},
        openSettings: function () {},
        config: function () { return { disabled: 'tv' }; },
        get status() { return { disabled: 'tv' }; }
      };
      return;
    }
    loadCfg();
    loadPrefs();
    if (!(micOn && navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) micOn = false;
    ensureUI();
    syncShow();
    paint();
    requestAnimationFrame(loop);
    /* 用户之前在别的页面开着麦：本页面需要一次手势才能拿到麦克风，先保持界面上的关 */
    if (micOn) { micOn = false; savePref(KEY.mic, false); paint(); }
    /* 上次开着语音转文字：刷新后自己续上，不需要再点一次开关 */
    if (sttOn) setTimeout(function () {
      if (!sttOn) return;
      if (asrCap) { sttEngine = 'server'; acquireMic(function (st) { localStream = st; startPcm(); }, null); }
      else startSTT();
    }, 800);

    W.__fyVoice = {
      mic: function (on) { if (on === undefined) return micOn; if (on) toggleMic(); else stopMic(); },
      speaker: function (on) { if (on === undefined) return spkOn; if (on !== spkOn) toggleSpk(); },
      stt: function (on) {
        if (on === undefined) return sttOn;
        if (on !== sttOn) toggleStt();
      },
      room: roomCode,
      /* 现场排查用：控制台执行 __fyVoice.env() / __fyVoice.diag() 就能看到卡在哪一步 */
      env: function () {
        return {
          origin: W.location.origin,
          secure: !!W.isSecureContext,
          mediaDevices: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
          framed: W.self !== W.top,
          micOn: micOn,
          hasStream: !!localStream,
          permission: (function () {
            try { return navigator.permissions && navigator.permissions.query({ name: 'microphone' }); }
            catch (e) { return null; }
          })()
        };
      },
      diag: function () {
        var st = W.__fyVoice && W.__fyVoice.status;
        return diagLines(micOn ? '麦克风已开' : '麦克风未开',
          '语音房间 ' + (roomCode() || '无') + ' · 连接 ' + (pcs && Object.keys(pcs).length) +
          ' 人 · 服务端识别 ' + (asrCap ? '可用' : '不可用')).join('\n');
      },
      panel: function (t, h) { showDiag(t || '手动查看', h || '控制台调出的诊断面板'); },
      openSettings: openSettings,
      config: function () {
        return { micKey: CFG.micKey, spkKey: CFG.spkKey,
                 pos: CFG.pos ? { x: CFG.pos.x, y: CFG.pos.y } : null,
                 show: CFG.show, adjusting: adjusting };
      },
      setKey: function (which, code) {
        if (which === 'mic') CFG.micKey = String(code).slice(0, 24);
        else if (which === 'spk') CFG.spkKey = String(code).slice(0, 24);
        else return false;
        saveCfg(); return true;
      },
      setPos: function (x, y) {
        CFG.pos = { x: Number(x), y: Number(y) }; saveCfg(); place(); return true;
      },
      resetLayout: function () { CFG.pos = null; saveCfg(); place(); return true; },
      adjust: function (on) { if (on) beginAdjust(); else endAdjust(); return adjusting; },
      get status() {
        var conn = {}, tracks = {}, rxb = {};
        for (var id in pcs) {
          try { conn[id] = pcs[id].connectionState || pcs[id].iceConnectionState || '?'; } catch (e) {}
        }
        for (var k in audios) {
          try { tracks[k] = audios[k].srcObject ? audios[k].srcObject.getAudioTracks().length : 0; } catch (e) {}
        }
        for (var q in rxBytes) rxb[q] = rxBytes[q];
        return { mic: micOn, speaker: spkOn, stt: sttOn, sttState: sttState, room: voiceRoomCode(),
                 micKey: CFG.micKey, spkKey: CFG.spkKey,
                 pos: CFG.pos ? { x: CFG.pos.x, y: CFG.pos.y } : null,
                 show: CFG.show, adjusting: adjusting, disabled: false,
                 peers: Object.keys(pcs).length, ws: ws ? ws.readyState : -1,
                 conn: conn, rx: tracks, rxBytes: rxb,
                 asr: asrCap, sttEngine: sttEngine, pcmUp: pcmUpOn, pcmTx: txBytes,
                 relayPeers: Object.keys(relays).length };
      }
    };
  }

  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
