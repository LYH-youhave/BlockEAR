/* fy-toy.js — B站 Toy 专有功能层
 * ------------------------------------------------------------------
 * 只在 Toy 容器（bilibili.com / ?toy=1）里显示入口，网页端零影响。
 * 提供四件事：
 *   1) 用 B站 身份一键建号：getUserProfile 取昵称/头像/toyOpenId，
 *      getIdentityToken 取 JWT 交服务端验签，服务端没有绑定就建号，有就复用
 *   2) 游玩时长：服务端心跳累计（playSeconds），面板展示累计/本次/等级进度
 *   3) B站排行榜：把累计分钟数 submitScore 到榜位 1，读 getRankInfo / getMyRank
 *   4) 登录网页端账号：直接打开原有账号面板（账号体系统一）
 *
 * 依赖：bridge.js 已把 /api/* 与 WebSocket 指回自有服务器。
 */
(function () {
  'use strict';
  var W = window, D = document;
  var BOARD = 1;                       // 榜位 1 = 游玩时长榜（分钟）
  var SESSION_START = Date.now();
  var panel = null, tab = 'time', period = 'all', busy = false;
  var lastMe = null, lastRank = null, ticker = 0;

  function enabled() { return !!W.__FY_TOY__; }
  function sdk() { return W.toy || null; }
  function acc() {
    try { return JSON.parse(localStorage.getItem('mpx-account') || 'null'); } catch (e) { return null; }
  }
  function tk() {
    try { return localStorage.getItem('mpx-token') || ''; } catch (e) { return ''; }
  }
  function logged() { return !!tk() && !!acc(); }
  function isBound() { var a = acc(); return !!(a && a.toy); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function avatarUrl(u) {
    u = String(u || '');
    if (!u) return '';
    if (u.indexOf('//') === 0) return 'https:' + u;
    return u;
  }
  function fmtMinutes(m) {
    m = Math.max(0, Math.floor(Number(m) || 0));
    if (m < 60) return m + ' 分钟';
    var h = Math.floor(m / 60), r = m % 60;
    return r ? h + ' 小时 ' + r + ' 分' : h + ' 小时';
  }
  function fmtHours(sec) {
    var h = (Number(sec) || 0) / 3600;
    if (h < 1) return Math.round(h * 60) + ' 分钟';
    return h.toFixed(1).replace(/\.0$/, '') + ' 小时';
  }

  /* ---------------- 样式 ---------------- */
  var CSS = [
    '#fyt-mask{position:fixed;inset:0;z-index:206;display:none;align-items:center;justify-content:center;',
    'background:rgba(6,12,10,.72);font-family:"Game CJK",system-ui,sans-serif;color:#eaf5ef}',
    '#fyt-mask.open{display:flex}',
    '.fyt-win{width:min(680px,95vw);max-height:90vh;display:flex;flex-direction:column;background:#121c19;',
    'border:2px solid #c9a227;border-radius:14px;box-shadow:0 18px 54px rgba(0,0,0,.7);overflow:hidden}',
    '.fyt-head{display:flex;align-items:center;gap:9px;padding:12px 15px;border-bottom:1px solid #33503f;',
    'background:linear-gradient(100deg,#243a30,#151f1c)}',
    '.fyt-head h3{margin:0;font-size:16px;color:#ffd700;flex:1;letter-spacing:.5px}',
    '.fyt-bili{font:700 11px/1 system-ui;color:#121c19;background:#fb7299;border-radius:4px;padding:4px 6px;letter-spacing:.5px}',
    '.fyt-x{cursor:pointer;font:13px "Game CJK",system-ui;color:#eaf5ef;background:#2b4a3b;border:1px solid #4d7a60;border-radius:6px;padding:5px 12px}',
    '.fyt-tabs{display:flex;gap:6px;padding:10px 14px 0}',
    '.fyt-tab{cursor:pointer;font:13px "Game CJK",system-ui;color:#a9c9b5;background:#1a2a24;border:1px solid #2f4a3c;',
    'border-radius:7px;padding:7px 15px}',
    '.fyt-tab.sel{color:#121c19;background:#ffd700;border-color:#ffd700;font-weight:700}',
    '.fyt-body{padding:12px 14px 15px;overflow:auto;flex:1}',
    '.fyt-card{background:#0e1714;border:1px solid #2e463a;border-radius:10px;padding:12px 13px;margin-bottom:10px}',
    '.fyt-who{display:flex;align-items:center;gap:11px}',
    '.fyt-ava{position:relative;width:46px;height:46px;border-radius:50%;border:2px solid #c9a227;background:#1d2f27;',
    'display:flex;align-items:center;justify-content:center;font-size:19px;color:#ffd700;flex:none;overflow:hidden}',
    '.fyt-ava img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}',
    '.fyt-rv{position:relative;width:24px;height:24px;border-radius:50%;background:#22362c;flex:none;overflow:hidden;',
    'display:flex;align-items:center;justify-content:center;font-size:10px;color:#8fb09c}',
    '.fyt-rv img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}',
    '.fyt-name{font-size:15px;font-weight:700;color:#fff}',
    '.fyt-sub{font-size:11.5px;color:#9dbdaa;margin-top:3px;line-height:1.6}',
    '.fyt-lv{display:inline-block;font:700 10.5px/1 system-ui;color:#121c19;background:#c9a227;border-radius:3px;',
    'padding:3px 5px;margin-left:6px;vertical-align:2px}',
    '.fyt-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:11px}',
    '.fyt-kv{background:#121e19;border:1px solid #284136;border-radius:8px;padding:8px 9px}',
    '.fyt-kv b{display:block;font-size:16px;color:#ffd700;font-weight:700;line-height:1.25}',
    '.fyt-kv span{display:block;font-size:10.5px;color:#8fb09c;margin-top:3px}',
    '.fyt-bar{height:9px;background:#0a120f;border:1px solid #2b4538;border-radius:5px;overflow:hidden;margin-top:9px}',
    '.fyt-bar i{display:block;height:100%;background:linear-gradient(90deg,#3f8f63,#8ed26a,#ffd700);min-width:0}',
    '.fyt-note{font-size:11.5px;color:#a9c9b5;line-height:1.75;margin-top:8px}',
    '.fyt-note b{color:#ffd700}',
    '.fyt-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:11px}',
    '.fyt-btn{cursor:pointer;font:13px "Game CJK",system-ui;color:#eaf5ef;background:#2b4a3b;border:1px solid #4d7a60;',
    'border-radius:7px;padding:8px 15px}',
    '.fyt-btn:hover{background:#356048}',
    '.fyt-btn.pri{background:#c9a227;border-color:#e6c455;color:#121c19;font-weight:700}',
    '.fyt-btn.pri:hover{background:#e0b93a}',
    '.fyt-btn[disabled]{opacity:.55;cursor:default}',
    '.fyt-empty{text-align:center;padding:22px 10px;color:#a9c9b5;font-size:12.5px;line-height:1.9}',
    '.fyt-empty b{color:#ffd700;font-size:14px}',
    '.fyt-rank{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:8px;border:1px solid transparent}',
    '.fyt-rank.me{background:#1d2c22;border-color:#c9a227}',
    '.fyt-rank+.fyt-rank{margin-top:3px}',
    '.fyt-rk{width:26px;text-align:center;font:700 13px/1 system-ui;color:#9dbdaa;flex:none}',
    '.fyt-rk.g1{color:#ffd700}.fyt-rk.g2{color:#d8e2e8}.fyt-rk.g3{color:#e2a06a}',
    '.fyt-rk img{width:26px;height:26px;border-radius:50%;object-fit:cover}',
    '.fyt-rn{flex:1;font-size:12.5px;color:#eaf5ef;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.fyt-rs{font:700 12.5px/1 system-ui;color:#ffd700;flex:none}',
    '.fyt-total{display:flex;align-items:center;justify-content:space-between;font-size:11.5px;color:#9dbdaa;padding:2px 2px 9px}',
    '.fyt-toast{position:fixed;left:50%;bottom:9%;transform:translateX(-50%);z-index:260;background:rgba(12,22,18,.96);',
    'border:1px solid #c9a227;border-radius:9px;color:#eaf5ef;font:13px "Game CJK",system-ui;padding:10px 16px;',
    'box-shadow:0 8px 26px rgba(0,0,0,.6);max-width:86vw;display:none}',
    '.fyt-toast.on{display:block}',
    '@media(max-width:560px){.fyt-grid{grid-template-columns:repeat(2,1fr)}}'
  ].join('');
  function ensureStyle() {
    if (D.getElementById('fyt-css')) return;
    var s = D.createElement('style');
    s.id = 'fyt-css'; s.textContent = CSS;
    (D.head || D.documentElement).appendChild(s);
  }

  /* ---------------- 轻提示 ---------------- */
  var toastEl = null, toastTimer = 0;
  function toast(msg, ms) {
    ensureStyle();
    if (!toastEl) {
      toastEl = D.createElement('div');
      toastEl.className = 'fyt-toast';
      D.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('on'); }, ms || 2600);
  }

  /* ---------------- 服务端 ---------------- */
  function api(path, opts) {
    opts = opts || {};
    opts.headers = opts.headers || {};
    var t = tk();
    if (t) opts.headers['x-token'] = t;
    if (opts.body && typeof opts.body !== 'string') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
      opts.method = opts.method || 'POST';
    }
    opts.cache = 'no-store';
    return fetch(path, opts).then(function (r) { return r.json(); });
  }

  /* ---------------- 一键建号 ---------------- */
  function localId() {
    try {
      var k = localStorage.getItem('fy-toy-local');
      if (!k) {
        k = 'local-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
        localStorage.setItem('fy-toy-local', k);
      }
      return k;
    } catch (e) { return ''; }
  }
  function ensureSdk() {
    if (sdk()) return Promise.resolve(sdk());
    return new Promise(function (res, rej) {
      var n = 0;
      var t = setInterval(function () {
        if (sdk()) { clearInterval(t); res(sdk()); }
        else if (n++ > 40) { clearInterval(t); rej(new Error('B站组件加载超时')); }
      }, 100);
    });
  }
  function sdkErr(e) {
    var t = (e && (e.type || e.message)) || '';
    if (/user_denied|cancel/i.test(t)) return '已取消 B站 授权';
    if (/not_logged_in/i.test(t)) return '当前未登录 B站，请先在 B站 登录后再试';
    if (/unsupported/i.test(t)) return '当前 B站 版本不支持该能力，请升级 App 后重试';
    return '获取 B站 身份失败：' + (t || '未知错误');
  }
  var switchAt = 0;
  function bindAccount(auto) {
    if (busy) return;
    if (!enabled()) { if (!auto) toast('B站 功能仅在 B站 端可用'); return; }
    /* 已登录网页端账号时，二次确认再切换，避免误把存档账号顶掉 */
    if (!auto && logged() && !isBound()) {
      if (Date.now() - switchAt > 6000) {
        switchAt = Date.now();
        var cur = (acc() && acc().username) || '当前账号';
        toast('已登录「' + cur + '」。再点一次将把 B站 身份绑定到这个账号，不会新建小号', 4200);
        return;
      }
    }
    busy = true;
    if (auto) toast('正在自动登录 B站 账号…', 1800);
    else toast('正在读取 B站 账号…');
    ensureSdk().then(function (T) {
      return T.getUserProfile().then(function (p) {
        var tokenP = null;
        try {
          if (!T.isSupport || T.isSupport('getIdentityToken')) tokenP = T.getIdentityToken().catch(function () { return null; });
        } catch (e) { tokenP = null; }
        return Promise.resolve(tokenP).then(function (idt) {
          var body = {
              openId: (p && p.toyOpenId) || (function () {
                var k = localId();
                try { localStorage.setItem('fy-toy-local-used', k ? '1' : '0'); } catch (e) {}
                return k;
              })(),
              nickname: p && p.nickname,
              avatar: p && p.avatar,
              level: p && p.level,
              toyToken: idt && idt.token
          };
          /* 已登录网页账号且尚未绑定：把会话 token 一起带上，服务端把 B站 身份
             挂到当前账号（不新建、不改名）；未登录才走建号。 */
          if (logged() && !isBound()) body.bindToken = tk();
          return api('/api/toy/login', { body: body }).then(function (j) {
            if (!j || !j.ok) { var er = new Error((j && j.error) || '建号失败'); er.biz = true; throw er; }
            try {
              localStorage.setItem('mpx-token', j.token);
              localStorage.setItem('mpx-account', JSON.stringify(j.account));
            } catch (e) {}
            var name = (j.account && j.account.username) || '玩家';
            toast((j.bound ? '已绑定 B站 身份：' : (j.created ? '已创建账号：' : '已登录：')) +
              name + '（编号 ' + (j.account && j.account.code) + '）', 2600);
            setTimeout(function () { try { location.reload(); } catch (e) {} }, 900);
          });
        });
      });
    }).catch(function (e) {
      /* 业务错误（重名、保留名、已绑定别的账号）原样展示，SDK 错误再翻译；
         自动登录时 SDK 失败不打扰（保留手动入口），业务错误仍然提示。 */
      if (e && e.biz) toast(e.message, 5600);
      else if (!auto) toast(sdkErr(e), 3200);
    }).then(function () { busy = false; });
  }

  /* ---------------- 进入即自动登录 ----------------
   * B站 端每次进入游戏都直接用 B站 身份登录，不再要求手动点「一键创建」。
   * 每个页面会话只尝试一次；用户主动退出登录后本次会话不再自动顶回去。 */
  function autoLogin() {
    /*__FY_TOY_ZERO_BACKEND__ B站端零后台请求：不自动建号/登录，账号数据留在服务端，
       玩家去网页端用「B站昵称+编号」认领。本地已有缓存则照常显示，不发请求。 */
    if (W.__FY_MP_OFFLINE__) return;
    if (!enabled() || logged()) return;
    var k = 'fy-toy-auto-login';
    try {
      if (sessionStorage.getItem(k) === '1') return;
      if (sessionStorage.getItem('fy-toy-auto-off') === '1') return;
      sessionStorage.setItem(k, '1');
    } catch (e) { }
    setTimeout(function () {
      if (!enabled() || logged() || busy) return;
      bindAccount(true);
    }, 600);
    /* 少数 B站 版本要求「有用户手势」才给身份：首次点屏幕时再补一次，
       仍然不需要玩家去点「一键创建」。 */
    var once = function () {
      D.removeEventListener('pointerdown', once, true);
      setTimeout(function () {
        if (!enabled() || logged() || busy) return;
        bindAccount(true);
      }, 120);
    };
    D.addEventListener('pointerdown', once, true);
  }

  /* ---------------- 评分同步 ---------------- */
  function submitScore(manual) {
    if (!enabled() || !logged()) {
      if (manual) toast('请先绑定 B站 账号');
      return Promise.resolve(false);
    }
    var last = Number(localStorage.getItem('fy-toy-score-ts') || 0);
    if (!manual && Date.now() - last < 4 * 60 * 1000) return Promise.resolve(false);
    return ensureSdk().then(function (T) {
      return api('/api/account/me').then(function (j) {
        if (!j || !j.ok) throw new Error('未登录');
        var minutes = Math.floor((j.account.playSeconds || 0) / 60);
        if (minutes <= 0) { if (manual) toast('还没有累计时长，先玩一会儿吧'); return false; }
        return T.submitScore({ board: BOARD, score: minutes }).then(function (r) {
          localStorage.setItem('fy-toy-score-ts', String(Date.now()));
          if (manual) toast('已同步：' + fmtMinutes(minutes) + '，榜单总分 ' + fmtMinutes(r && r.score != null ? r.score : minutes), 3200);
          return true;
        });
      });
    }).catch(function (e) {
      var m = (e && (e.type || e.message)) || '';
      if (manual) toast(/307044|频繁/.test(m) ? '上报太频繁，稍后再试' : '同步失败：' + (m || '网络异常'));
      return false;
    });
  }

  /* ---------------- 面板 ---------------- */
  function meHtml() {
    var a = acc();
    if (!logged()) {
      return '<div class="fyt-empty"><b>还没有账号</b><br>用 B站 身份一键创建，无需填用户名密码；' +
        '已有网页端账号也可以直接登录。</div>' +
        '<div class="fyt-acts" style="justify-content:center">' +
        '<button class="fyt-btn pri" id="fyt-bind">一键创建B站账号</button>' +
        '<button class="fyt-btn" id="fyt-weblogin">登录网页端账号</button></div>';
    }
    var av = avatarUrl(a.avatar);
    var lv = a.level || 1;
    var hours = (a.playSeconds || 0) / 3600;
    var next = a.nextLevelHours;
    var curBase = a.levelHours && a.levelHours[lv - 1] != null ? a.levelHours[lv - 1] : 0;
    var pct = next != null ? Math.max(0, Math.min(100, (hours - curBase) / Math.max(0.01, next - curBase) * 100)) : 100;
    var sessionMin = Math.floor((Date.now() - SESSION_START) / 60000);
    var bindTip = '网页端账号';
    if (isBound()) {
      var lb = '';
      try { lb = localStorage.getItem('fy-toy-local-used') || ''; } catch (e) {}
      bindTip = lb === '1' ? '本机绑定 · B站 未下发稳定标识，换设备需重新绑定' : 'B站 身份已绑定 · 跨设备登录同一 B站 账号可找回';
    }
    return '<div class="fyt-card"><div class="fyt-who">' +
      '<div class="fyt-ava"><span>' + esc((a.username || '?').slice(0, 1)) + '</span>' +
      (av ? '<img src="' + esc(av) + '" alt="" onerror="this.remove()">' : '') + '</div>' +
      '<div><div class="fyt-name">' + esc(a.username) + '<span class="fyt-lv">Lv.' + lv + '</span></div>' +
      '<div class="fyt-sub">编号 ' + esc(a.code) + ' · ' + bindTip + '</div></div></div>' +
      '<div class="fyt-grid">' +
      '<div class="fyt-kv"><b>' + fmtHours(a.playSeconds) + '</b><span>累计游玩</span></div>' +
      '<div class="fyt-kv"><b id="fyt-session">' + sessionMin + ' 分</b><span>本次会话</span></div>' +
      '<div class="fyt-kv"><b>' + (a.cloudSlots || 4) + ' 格</b><span>云存档槽位</span></div>' +
      '<div class="fyt-kv"><b>' + (next == null ? '满级' : Math.max(0, (next - hours)).toFixed(1) + ' h') + '</b><span>' +
      (next == null ? '已达 Lv.10' : '距 Lv.' + (lv + 1)) + '</span></div></div>' +
      '<div class="fyt-bar"><i style="width:' + pct.toFixed(1) + '%"></i></div>' +
      '<div class="fyt-note">时长由服务端心跳累计（每 30 秒 +30 秒），换设备登录同一 B站 账号继续累计。' +
      '榜单分数 = <b>累计游玩分钟数</b>。</div>' +
      '<div class="fyt-acts"><button class="fyt-btn pri" id="fyt-sync">同步到 B站 排行榜</button>' +
      '<button class="fyt-btn" id="fyt-rank">查看排行榜</button>' +
      '<button class="fyt-btn" id="fyt-switch">切换 / 登录其他账号</button>' +
      /*__FY_TOY_BIND_PASS__*/'<button class="fyt-btn" id="fyt-bindpass">绑定网页端账号（设密码）</button></div></div>';
  }
  function rankRows(list) {
    var myName = (acc() && acc().username) || '';
    return list.map(function (it) {
      var av = avatarUrl(it.avatar);
      var cls = 'fyt-rk' + (it.rank <= 3 ? ' g' + it.rank : '');
      var me = it.nickname && it.nickname === myName ? ' me' : '';
      return '<div class="fyt-rank' + me + '">' +
        '<div class="' + cls + '">' + it.rank + '</div>' +
        '<div class="fyt-rv">' + esc((it.nickname || '?').slice(0, 1)) +
        (av ? '<img src="' + esc(av) + '" alt="" onerror="this.remove()">' : '') + '</div>' +
        '<div class="fyt-rn">' + esc(it.nickname || '匿名玩家') + '</div>' +
        '<div class="fyt-rs">' + fmtMinutes(it.score) + '</div></div>';
    }).join('');
  }
  function rankHtml() {
    if (!logged()) {
      return '<div class="fyt-empty"><b>绑定账号后参与排行</b><br>榜单按累计游玩时长排序，游客只能查看。</div>' +
        '<div class="fyt-acts" style="justify-content:center"><button class="fyt-btn pri" id="fyt-bind2">一键创建B站账号</button></div>';
    }
    if (!lastRank) return '<div class="fyt-empty">正在读取 B站 排行榜…</div>';
    if (lastRank.error) {
      return '<div class="fyt-empty"><b>排行榜暂不可用</b><br>' + esc(lastRank.error) + '</div>' +
        '<div class="fyt-acts" style="justify-content:center"><button class="fyt-btn" id="fyt-reload">重试</button></div>';
    }
    var list = lastRank.list || [];
    var mine = lastRank.mine;
    var html = '<div class="fyt-total"><span>' + (period === 'all' ? '总榜' : period === 'week' ? '本周榜' : '今日榜') +
      ' · 共 ' + (lastRank.total || list.length) + ' 人参与</span>' +
      '<span>我的：' + (mine && mine.ranked ? '第 ' + mine.rank + ' 名 · ' + fmtMinutes(mine.score) : '未上榜') + '</span></div>';
    if (!list.length) {
      html += '<div class="fyt-empty"><b>榜单还是空的</b><br>' +
        (mine && mine.ranked ? '' : '同步一次时长，你就是第一名。') + '</div>';
    } else html += '<div class="fyt-card" style="padding:6px 4px">' + rankRows(list) + '</div>';
    html += '<div class="fyt-acts"><button class="fyt-btn pri" id="fyt-sync2">同步我的时长</button>' +
      '<button class="fyt-btn" id="fyt-reload">刷新榜单</button></div>' +
      '<div class="fyt-note">榜单由 B站 Toy 排行榜提供（榜位 1，口径：累计游玩分钟）。同分先达成者靠前；' +
      '日/周/月榜按北京时间切期，总榜永久累计。</div>';
    return html;
  }
  function bodyHtml() {
    if (tab === 'time') return meHtml();
    return '<div class="fyt-tabs" style="padding:0 0 9px">' +
      ['all', 'week', 'day'].map(function (p) {
        return '<button class="fyt-tab' + (period === p ? ' sel' : '') + '" data-period="' + p + '">' +
          (p === 'all' ? '总榜' : p === 'week' ? '本周' : '今日') + '</button>';
      }).join('') + '</div>' + rankHtml();
  }
  function render() {
    if (!panel) return;
    var body = panel.querySelector('.fyt-body');
    if (body) body.innerHTML = bodyHtml();
    panel.querySelectorAll('.fyt-tab[data-tab]').forEach(function (b) {
      b.classList.toggle('sel', b.getAttribute('data-tab') === tab);
    });
    bindPanelEvents();
    if (tab === 'time' && logged()) loadMe();
  }
  function bindPanelEvents() {
    var q = function (s) { return panel.querySelector(s); };
    var on = function (s, fn) { var el = q(s); if (el) el.onclick = fn; };
    on('#fyt-bind', bindAccount); on('#fyt-bind2', bindAccount);
    on('#fyt-weblogin', openWebLogin);
    on('#fyt-switch', openWebLogin);
    /*__FY_TOY_BIND_PASS__*/
    on('#fyt-bindpass', function () {
      if (W.__fyToyBindPassword) W.__fyToyBindPassword();
      else toast('绑定功能未加载，请刷新页面');
    });
    on('#fyt-sync', function () { submitScore(true); });
    on('#fyt-sync2', function () { submitScore(true).then(function (ok) { if (ok) loadRank(); }); });
    on('#fyt-rank', function () { setTab('rank'); });
    on('#fyt-reload', function () { lastRank = null; render(); loadRank(); });
    panel.querySelectorAll('[data-period]').forEach(function (b) {
      b.onclick = function () { period = b.getAttribute('data-period'); lastRank = null; render(); loadRank(); };
    });
  }
  function setTab(t) {
    tab = t;
    render();
    if (t === 'rank') loadRank();
  }
  function openWebLogin() {
    close();
    try {
      /* 只有这里进入原版账号界面（注册 / 登录 / 账号资料） */
      var fn = W.__openAccountWeb || W.__openAccount;
      if (fn) { fn(); return; }
    } catch (e) {}
    toast('账号面板未加载，请刷新页面重试');
  }
  function loadMe() {
    return api('/api/account/me').then(function (j) {
      if (j && j.ok && j.account) {
        lastMe = j.account;
        try { localStorage.setItem('mpx-account', JSON.stringify(j.account)); } catch (e) {}
        if (tab === 'time') render();
        submitScore(false);
      } else if (j && !j.ok) {
        try { localStorage.removeItem('mpx-token'); localStorage.removeItem('mpx-account'); } catch (e) {}
        if (tab === 'time') render();
      }
    }).catch(function () {});
  }
  function loadRank() {
    return ensureSdk().then(function (T) {
      var req = T.getRankInfo ? T.getRankInfo({ board: BOARD, period: period, limit: 20 }) : T.getRankList({ board: BOARD, period: period, limit: 20 }).then(function (l) { return { total: l.length, list: l }; });
      return Promise.all([req, logged() ? T.getMyRank({ board: BOARD, period: period }).catch(function () { return null; }) : Promise.resolve(null)])
        .then(function (r) {
          lastRank = { total: r[0] && r[0].total, list: (r[0] && r[0].list) || [], mine: r[1] };
          if (tab === 'rank') render();
        });
    }).catch(function (e) {
      lastRank = { error: /unsupported/i.test(String(e && (e.type || e.message))) ? '当前 B站 版本不支持排行榜' : '榜单读取失败，请稍后再试' };
      if (tab === 'rank') render();
    });
  }
  function open(t) {
    ensureStyle();
    if (!panel) {
      panel = D.createElement('div');
      panel.id = 'fyt-mask';
      panel.innerHTML = '<div class="fyt-win" role="dialog" aria-label="B站相关功能">' +
        '<div class="fyt-head"><span class="fyt-bili">B站</span><h3>B站相关功能</h3>' +
        '<button class="fyt-x" id="fyt-close">关闭</button></div>' +
        '<div class="fyt-tabs"><button class="fyt-tab sel" data-tab="time">账号与时长</button>' +
        '<button class="fyt-tab" data-tab="rank">B站排行榜</button></div>' +
        '<div class="fyt-body"></div></div>';
      D.body.appendChild(panel);
      panel.addEventListener('click', function (e) { if (e.target === panel) close(); });
      panel.querySelector('#fyt-close').onclick = close;
      panel.querySelectorAll('.fyt-tab[data-tab]').forEach(function (b) {
        b.onclick = function () { setTab(b.getAttribute('data-tab')); };
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && panel && panel.classList.contains('open')) { e.stopPropagation(); close(); }
      }, true);
    }
    panel.classList.add('open');
    tab = t === 'rank' ? 'rank' : 'time';
    lastRank = null;
    render();
    if (tab === 'rank') loadRank();
    clearInterval(ticker);
    ticker = setInterval(function () {
      var el = panel && panel.querySelector('#fyt-session');
      if (el) el.textContent = Math.floor((Date.now() - SESSION_START) / 60000) + ' 分';
    }, 20000);
    return panel;
  }
  function close() {
    if (panel) panel.classList.remove('open');
    clearInterval(ticker);
  }

  /* ---------------- 账号入口 ----------------
   * B站端：「账号」等所有账号入口都打开这个 SDK 面板（头像/昵称/等级/时长/排行），
   * 原版注册登录界面只保留在面板里的「登录网页端账号」按钮后面。
   * 网页端不接管，保持原样。 */
  function hookAccountEntry(tries) {
    if (W.__openAccount && !W.__openAccount.__fyToyEntry) {
      W.__openAccountWeb = W.__openAccountWeb || W.__openAccount;
      var orig = W.__openAccount;
      var wrapped = function () {
        try { if (enabled()) { open('time'); return; } } catch (e) {}
        return orig.apply(W, arguments);
      };
      wrapped.__fyToyEntry = true;
      W.__openAccount = wrapped;
      return;
    }
    if ((tries || 0) < 20) setTimeout(function () { hookAccountEntry((tries || 0) + 1); }, 150);
  }

  /* ---------------- 进入游戏自动横屏（B站容器能力） ----------------
   * toy.setContainerMode({orientation:'landscape', immersive:true}) 是原子更新，
   * 手机上横屏必须同时开沉浸；回标题恢复竖屏。Web 端 / 旧客户端调用会抛错，
   * 全部静默。用 onContainerChange 确认生效（文档建议先挂监听再请求）。 */
  var oriPending = null;
  function requestMode(mode) {
    var s = sdk();
    if (!s || typeof s.setContainerMode !== 'function') return;
    oriPending = mode;
    try {
      var p = s.setContainerMode(mode);
      if (p && p.catch) p.catch(function () { oriPending = null; });
    } catch (e) { oriPending = null; }
  }
  var lastInWorld = null;
  function watchOrientation() {
    setInterval(function () {
      var g = W.__game;
      var inWorld = !!(g && g.inWorld);
      if (inWorld === lastInWorld) return;
      lastInWorld = inWorld;
      if (inWorld) {
        requestMode({ orientation: 'landscape', immersive: true });
      } else if (lastInWorld === true) {
        /* 刚从世界退回标题：恢复竖屏、退出沉浸（进游戏前多半是竖屏） */
        requestMode({ orientation: 'portrait', immersive: false });
      }
    }, 1000);
    var s = sdk();
    if (s && typeof s.onContainerChange === 'function') {
      try {
        s.onContainerChange(function (state) {
          if (oriPending && state && state.orientation === oriPending.orientation) oriPending = null;
        });
      } catch (e) {}
    }
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    if (!enabled()) return;
    hookAccountEntry(0);
    watchOrientation();
    ensureStyle();
    if (!logged()) { autoLogin(); return; }
    loadMe();
    setTimeout(function () { submitScore(false); }, 8000);
    setInterval(function () { submitScore(false); }, 10 * 60 * 1000);
    D.addEventListener('visibilitychange', function () {
      if (D.visibilityState === 'hidden') submitScore(false);
    });
    /* 关闭/退出前补一次心跳，减少最后一段游玩时长丢失（B站 App 内有 onPageClose） */
    (function () {
      var tries = 0;
      var timer = setInterval(function () {
        var s = sdk();
        if (!s || typeof s.onPageClose !== 'function') {
          if (++tries > 40) clearInterval(timer);
          return;
        }
        clearInterval(timer);
        try {
          s.onPageClose(function () {
            var t = tk();
            if (!t) return;
            try {
              fetch((W.__FY_API_BASE__ || '') + '/api/account/heartbeat', {
                method: 'POST',
                keepalive: true,
                headers: { 'content-type': 'application/json', 'x-token': t },
                body: '{}'
              }).catch(function () {});
            } catch (e) {}
          });
        } catch (e) {}
      }, 300);
    })();
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot);
  else boot();

  W.__fyToy = {
    enabled: enabled,
    bound: isBound,
    account: acc,
    bindAccount: bindAccount,
    openTime: function () { return open('time'); },
    openRank: function () { return open('rank'); },
    open: open,
    close: close,
    syncScore: submitScore,
    sessionSeconds: function () { return Math.floor((Date.now() - SESSION_START) / 1000); },
    sdkReady: function () { return !!sdk(); }
  };
})();
