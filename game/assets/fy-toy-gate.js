/* fy-toy-gate.js — B站端（Toy）专属：联机引导 / 账号密码绑定 / 入游公告
 * ------------------------------------------------------------------
 * 背景：B站端「外部服务访问」能力未获批，联机中继无法跨源回自有服务器。
 * 1) 拦截引擎预留的 window.__fyMultiplayerGate：B站端点「多人游戏」→ 弹窗引导去网页端联机，
 *    给出「完整链接（含 sharecode）」+ 复制到浏览器打开；阻止进入引擎联机界面。
 * 2) B站账号一键建号用的是随机密码，网页端登不进去。这里提供「设置用户名+密码」，
 *    调 /api/account/setpassword 后即可在网页端用同一账号密码登录。
 * 3) B站用户进游戏自动弹公告（同上说明），可选「以后不显示」「本次关闭」。
 * 非 B站端：本文件不做任何事（toy-env.js 已定义 window.__FY_TOY__）。
 */
(function () {
  'use strict';
  var W = window, D = document;
  if (!W.__FY_TOY__) return;                    /* 网页端完全不生效 */

  var WEB_URL = W.__FY_WEB_URL__ || location.origin + '/?from=toy';
  var HIDE_KEY = 'fy.toy.notice.hide';
  var STYLE_ID = 'fyt-gate-style';
  var BOX_ID = 'fyt-gate-box';

  function css() {
    if (D.getElementById(STYLE_ID)) return;
    var el = D.createElement('style'); el.id = STYLE_ID;
    el.textContent =
      '#fyt-gate-mask{position:fixed;inset:0;z-index:230;display:none;align-items:center;justify-content:center;' +
      'background:rgba(0,0,0,.72);padding:18px;font-family:"Game CJK",system-ui,sans-serif}' +
      '#fyt-gate-mask.on{display:flex}' +
      '#fyt-gate-box{width:min(440px,94vw);max-height:88vh;overflow:auto;background:#c6c6c6;' +
      'border:2px solid #000;box-shadow:inset 1px 1px 0 #fff,inset -1px -1px 0 #555,0 8px 32px rgba(0,0,0,.6);' +
      'color:#202020;padding:0}' +
      '.fyt-gate-hd{padding:9px 14px;background:linear-gradient(#6b8f3a,#4d6b28);color:#fff;' +
      'font-weight:bold;font-size:15px;border-bottom:2px solid #000;text-shadow:1px 1px 0 #000}' +
      '.fyt-gate-bd{padding:14px;font-size:13px;line-height:1.7}' +
      '.fyt-gate-bd p{margin:0 0 10px}' +
      '.fyt-gate-url{display:block;word-break:break-all;background:#e8e8e8;border:2px inset #fff;' +
      'padding:8px;font-size:12px;margin:8px 0;user-select:all;font-family:monospace}' +
      '.fyt-gate-acts{display:flex;flex-wrap:wrap;gap:8px;padding:0 14px 14px}' +
      '.fyt-gate-btn{padding:7px 12px;background:linear-gradient(#fff,#c6c6c6);border:2px solid #000;' +
      'box-shadow:inset 1px 1px 0 #fff,inset -1px -1px 0 #888;cursor:pointer;font-size:13px;color:#202020;' +
      'font-family:inherit;min-width:88px}' +
      '.fyt-gate-btn:active{box-shadow:inset -1px -1px 0 #fff,inset 1px 1px 0 #888}' +
      '.fyt-gate-btn.pri{background:linear-gradient(#7fa847,#567a2c);color:#fff;text-shadow:1px 1px 0 #000}' +
      '.fyt-gate-field{display:block;margin:8px 0 4px;font-weight:bold}' +
      '.fyt-gate-input{width:100%;box-sizing:border-box;padding:7px;border:2px inset #fff;background:#fff;' +
      'font-size:13px;font-family:inherit}' +
      '.fyt-gate-msg{min-height:18px;font-size:12px;color:#8a2b1b;margin-top:6px}';
    D.head.appendChild(el);
  }

  function ensureBox() {
    css();
    var mask = D.getElementById('fyt-gate-mask');
    if (!mask) {
      mask = D.createElement('div'); mask.id = 'fyt-gate-mask';
      mask.innerHTML = '<div id="' + BOX_ID + '" role="dialog" aria-modal="true">' +
        '<div class="fyt-gate-hd" id="fyt-gate-title"></div>' +
        '<div class="fyt-gate-bd" id="fyt-gate-body"></div>' +
        '<div class="fyt-gate-acts" id="fyt-gate-acts"></div></div>';
      D.body.appendChild(mask);
    }
    return mask;
  }

  function close() {
    var m = D.getElementById('fyt-gate-mask');
    if (m) m.classList.remove('on');
  }

  function btn(label, primary, fn) {
    var b = D.createElement('button');
    b.className = 'fyt-gate-btn' + (primary ? ' pri' : '');
    b.textContent = label;
    b.onclick = fn;
    return b;
  }

  /* ---------- 1) 联机引导弹窗 ---------- */
  function showMultiplayerNotice() {
    var mask = ensureBox();
    D.getElementById('fyt-gate-title').textContent = '联机功能提示';
    D.getElementById('fyt-gate-body').innerHTML =
      '<p>受 B站平台限制，<b>B站端暂时无法使用联机服务器</b>（多人游戏 / 加入房间）。</p>' +
      '<p>想和好友一起玩，请复制下面<b>完整链接</b>，在浏览器打开网页端联机：</p>' +
      '<code class="fyt-gate-url" id="fyt-gate-url">' + WEB_URL + '</code>';
    var acts = D.getElementById('fyt-gate-acts'); acts.innerHTML = '';
    acts.appendChild(btn('复制链接', true, function () {
      var text = WEB_URL, done = function () {
        var m = D.getElementById('fyt-gate-msg');
        if (m) m.textContent = '已复制，请粘贴到浏览器打开';
      };
      if (W.navigator && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () { fallback(); });
      } else fallback();
      function fallback() {
        try {
          var ta = D.createElement('textarea'); ta.value = text;
          ta.style.position = 'fixed'; ta.style.opacity = '0';
          D.body.appendChild(ta); ta.select(); D.execCommand('copy'); D.body.removeChild(ta);
          done();
        } catch (e) {
          var m = D.getElementById('fyt-gate-msg');
          if (m) m.textContent = '复制失败，请长按上面的链接手动复制';
        }
      }
    }));
    acts.appendChild(btn('关闭', false, close));
    var msg = D.createElement('div'); msg.className = 'fyt-gate-msg'; msg.id = 'fyt-gate-msg';
    D.getElementById('fyt-gate-body').appendChild(msg);
    mask.classList.add('on');
  }

  /* 引擎预留钩子：返回 true 表示已拦截，不再进入引擎联机界面 */
  W.__fyMultiplayerGate = function (open) {
    showMultiplayerNotice();
    return true;
  };

  /* ---------- 2) 账号绑定用户名密码 ---------- */
  function token() {
    try { return localStorage.getItem('mpx-token') || ''; } catch (e) { return ''; }
  }
  function account() {
    try { return JSON.parse(localStorage.getItem('mpx-account') || 'null'); } catch (e) { return null; }
  }
  function api(path, opts) {
    opts = opts || {};
    opts.headers = opts.headers || {};
    var t = token(); if (t) opts.headers['x-token'] = t;
    if (opts.body && typeof opts.body !== 'string') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body); opts.method = opts.method || 'POST';
    }
    opts.cache = 'no-store';
    return fetch(path, opts).then(function (r) { return r.json(); });
  }

  function showBindPassword() {
    var mask = ensureBox();
    var a = account() || {};
    D.getElementById('fyt-gate-title').textContent = '绑定网页端账号';
    D.getElementById('fyt-gate-body').innerHTML =
      '<p>设置用户名和密码后，就能在网页端用这个账号登录，继续玩你的存档（B站 身份也不会丢）。</p>' +
      '<label class="fyt-gate-field">用户名（已登录账号可留空，沿用当前名）</label>' +
      '<input class="fyt-gate-input" id="fyt-gate-user" value="' + String(a.username || '').replace(/"/g, '&quot;') + '" placeholder="2-16 位中英文/数字">' +
      '<label class="fyt-gate-field">密码（4-64 位）</label>' +
      '<input class="fyt-gate-input" id="fyt-gate-pass" type="password" placeholder="设置一个密码">' +
      '<div class="fyt-gate-msg" id="fyt-gate-msg"></div>';
    var acts = D.getElementById('fyt-gate-acts'); acts.innerHTML = '';
    acts.appendChild(btn('确认绑定', true, function () {
      var u = (D.getElementById('fyt-gate-user') || {}).value || '';
      var p = (D.getElementById('fyt-gate-pass') || {}).value || '';
      var m = D.getElementById('fyt-gate-msg');
      if (p.length < 4 || p.length > 64) { m.textContent = '密码需 4-64 位'; return; }
      m.textContent = '提交中…';
      api('/api/account/setpassword', { body: { username: u, password: p } })
        .then(function (j) {
          if (!j || !j.ok) { m.textContent = (j && j.error) || '绑定失败'; return; }
          if (j.account) {
            try { localStorage.setItem('mpx-account', JSON.stringify(j.account)); } catch (e) {}
          }
          m.textContent = '绑定成功！网页端用「' + (j.account ? j.account.username : u || a.username) + '」+ 刚设的密码登录即可。';
          setTimeout(close, 1800);
        })
        .catch(function () { m.textContent = '网络异常，请稍后重试'; });
    }));
    acts.appendChild(btn('取消', false, close));
    mask.classList.add('on');
  }
  W.__fyToyBindPassword = showBindPassword;   /* 供 fy-toy 面板按钮调用 */

  /* ---------- 3) 入游公告 ---------- */
  function showLaunchNotice() {
    var mask = ensureBox();
    D.getElementById('fyt-gate-title').textContent = '公告 · 关于联机与账号';
    D.getElementById('fyt-gate-body').innerHTML =
      '<p>欢迎来到方域纪元！</p>' +
      '<p>⚠️ 受 B站平台限制，<b>B站端暂不支持联机与账号联网</b>。你的账号与游戏数据都已安全保存在服务器，不会丢失。</p>' +
      '<p>请在浏览器打开网页端继续游玩、和好友联机：</p>' +
      '<code class="fyt-gate-url" id="fyt-gate-url">' + WEB_URL + '</code>' +
      '<p>💡 网页端登录：<b>用户名 = 你的 B站昵称，密码 = 你的 6 位编号</b>（编号可在「B站相关功能」面板查看）。登录后系统会提示你改成自己的密码。新玩家直接在网页端注册即可。</p>';
    var acts = D.getElementById('fyt-gate-acts'); acts.innerHTML = '';
    acts.appendChild(btn('复制链接', true, function () {
      if (navigator && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(WEB_URL).then(function () {
          var m = D.getElementById('fyt-gate-msg'); if (m) m.textContent = '链接已复制';
        }, function () {});
      } else {
        try {
          var ta = D.createElement('textarea'); ta.value = WEB_URL; D.body.appendChild(ta);
          ta.select(); D.execCommand('copy'); D.body.removeChild(ta);
          var m = D.getElementById('fyt-gate-msg'); if (m) m.textContent = '链接已复制';
        } catch (e) {}
      }
    }));
    acts.appendChild(btn('以后不显示', false, function () {
      try { localStorage.setItem(HIDE_KEY, '1'); } catch (e) {}
      close();
    }));
    acts.appendChild(btn('本次关闭', false, close));
    var msg = D.createElement('div'); msg.className = 'fyt-gate-msg'; msg.id = 'fyt-gate-msg';
    D.getElementById('fyt-gate-body').appendChild(msg);
    mask.classList.add('on');
  }
  W.__fyToyLaunchNotice = showLaunchNotice;

  /* 进游戏后延时弹一次公告（等标题屏起来，避免被加载遮罩盖住） */
  function bootNotice() {
    var hidden = false;
    try { hidden = localStorage.getItem(HIDE_KEY) === '1'; } catch (e) {}
    if (hidden) return;
    setTimeout(showLaunchNotice, 1500);
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', bootNotice);
  else bootNotice();
})();
