/* 方域纪元 · 联机桥接层（独立服务器版，无任何第三方平台依赖）
 * ------------------------------------------------------------------
 * 职责（仅此三件）：
 *   1) 声明联机中继地址：__FY_RELAY_HOST__ / __FY_RELAY_ORIGIN__ / __FY_RELAY_INFO__
 *   2) 给发往本服务器的 /api/* 与 WebSocket 请求补齐 sharecode 查询参数
 *   3) 保持与旧版桥接层相同的全局变量名，引擎无需改动
 *
 * 不含账户同步、不含任何平台 SDK、不含关注门禁。
 * 账号体系完全由本服务器 /api/account 提供。
 */
(function () {
  'use strict';
  var W = window, D = document;

  /* ---------- 1) 联机中继：网页端同源；Toy 端由 toy-env.js 预先指向自有服务器 ---------- */
  var DEFAULT_RELAY = (location.host || 'localhost');
  var q = '';
  try { q = new URLSearchParams(W.location.search).get('relay') || ''; } catch (e) {}
  var pre = String(W.__FY_RELAY_HOST__ || '');
  var relay = (/^[A-Za-z0-9._-]+(:\d+)?$/.test(pre) ? pre
             : /^[A-Za-z0-9._-]+(:\d+)?$/.test(q) ? q : DEFAULT_RELAY);
  W.__FY_RELAY_HOST__ = relay;
  var ORIGIN = location.protocol + '//' + relay;
  W.__FY_RELAY_ORIGIN__ = ORIGIN;

  /* ---------- 2) sharecode：可选的网关入口参数 ----------
   * 只从当前页面 URL 透传（?sharecode=xxx），本仓库不内置任何平台凭证。
   * 直接同源部署时留空即可，withCode() 原样返回。 */
  var SHARECODE = '';
  try { SHARECODE = new URLSearchParams(W.location.search).get('sharecode') || ''; } catch (e) {}

  function withCode(u) {
    var s = String(u);
    if (!SHARECODE) return s;
    try {
      var x = new URL(s, ORIGIN);
      if (x.host !== relay) return s;                        /* 只处理发往本服务器的 */
      if (/(?:^|[?&])sharecode=/.test(x.search)) return s;   /* 幂等：已有则不重复 */
      x.searchParams.set('sharecode', SHARECODE);
      return x.toString();
    } catch (e) { return s; }
  }
  W.__fyWithCode = withCode;

  /*__FY_TOY_MP_OFFLINE__ B站端联机总闸：平台未授予后台权限，联机类 WS/房间好友 API 不出网（账号 API 放行） */
  var MP_OFF = !!W.__FY_TOY__;
  var MP_WS_RE = /\/__(?:mp|voice|music)\b/;
  var MP_API_RE = /^\/(?:api\/(?:rooms|friends)\b)/;
  function offlineWS() {
    return { readyState: 3, CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3,
      bufferedAmount: 0, protocol: '', extensions: '', url: '', binaryType: 'blob',
      send: function () {}, close: function () {},
      addEventListener: function () {}, removeEventListener: function () {},
      dispatchEvent: function () { return true; },
      onopen: null, onmessage: null, onclose: null, onerror: null };
  }
  W.__FY_MP_OFFLINE__ = MP_OFF;
  /* WebSocket：Toy 端先把主机名搬回自有服务器，再统一补码
     （覆盖引擎里所有拼接点：联机 / 语音 / 好友 / 音乐同听） */
  function repoint(u) {
    if (!W.__FY_TOY__) return u;
    try {
      var x = new URL(String(u), ORIGIN);
      if (x.host === relay || !/^wss?:$/.test(x.protocol)) return u;
      x.protocol = 'wss:';
      x.host = relay;
      return x.toString();
    } catch (e) { return u; }
  }
  W.__fyRepointWs = repoint;
  try {
    var NativeWS = W.WebSocket;
    function FyWS(url, protocols) {
      var u = withCode(repoint(url));
      /*__FY_TOY_MP_OFFLINE__ B站端联机/语音/音乐 WS 静默降级为空桩（不弹窗，后台探测不打扰） */
      if (MP_OFF && MP_WS_RE.test(String(url))) return offlineWS();
      return protocols === undefined ? new NativeWS(u) : new NativeWS(u, protocols);
    }
    FyWS.prototype = NativeWS.prototype;
    ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(function (k) {
      try { Object.defineProperty(FyWS, k, { get: function () { return NativeWS[k]; } }); } catch (e) {}
    });
    W.WebSocket = FyWS;
    W.__FY_SHARECODE_WS__ = true;
  } catch (e) {}

  W.__FY_RELAY_INFO__ = {
    host: relay, origin: ORIGIN, ws: (location.protocol === 'https:' ? 'wss://' : 'ws://') + relay + '/__mp',
    note: '联机服务器：当前服务器（同源）'
  };

  /* ---------- 3) fetch：把根绝对路径的 /api/* 请求补齐 sharecode ---------- */
  var API_PREFIX = /^\/(?:api\/|qr(?:\?|$)|gate\/)/;
  var rawFetch = W.fetch ? W.fetch.bind(W) : null;
  W.__fyApiUrl = function (u) { return API_PREFIX.test(u) ? withCode(ORIGIN + u) : u; };
  if (rawFetch) {
    W.fetch = function (input, init) {
      /*__FY_TOY_MP_OFFLINE__ B站端零后台请求：所有 /api/* 一律本地降级，绝不出网。
         账号数据本就在服务端，玩家去网页端用「昵称+编号」认领；B站端只读本地缓存显示编号。
         必须在改写绝对 URL 之前判定原始 path，否则绝对 URL 匹配不到 */
      if (MP_OFF) {
        var raw = (typeof input === 'string') ? input : (input && input.url) || '';
        var pn = raw;
        try { pn = new URL(raw, ORIGIN).pathname; } catch (e) {}
        /*__FY_TOY_CLOUDSAVE_KEEP__ 云存档是零后台总闸的唯一例外：保留上传/下载，数据不丢 */
        if (/^\/api\/cloud-save\//.test(pn)) {
          try { input = withCode(W.__FY_API_BASE__ + raw); } catch (e) {}
          return rawFetch(input, init);
        }
        if (/^\/api\//.test(pn)) {
          var localAcc = null;
          try { localAcc = JSON.parse(localStorage.getItem('mpx-account') || 'null'); } catch (e) {}
          var offlineBody;
          if (/^\/api\/account\/me$/.test(pn)) {
            offlineBody = localAcc ? { ok: true, account: localAcc, offline: true }
                                   : { ok: false, error: '请在网页端登录', offline: true };
          } else if (/^\/api\/toy\/login$/.test(pn)) {
            offlineBody = localAcc ? { ok: true, token: (function(){try{return localStorage.getItem('mpx-token')||''}catch(e){return''}})(),
                                        account: localAcc, offline: true }
                                   : { ok: false, error: 'B站端暂不支持建号，请到网页端注册', offline: true };
          } else {
            offlineBody = { ok: true, rooms: [], friends: [], list: [], requests: [], offline: true };
          }
          return Promise.resolve(new Response(JSON.stringify(offlineBody),
            { status: 200, headers: { 'Content-Type': 'application/json' } }));
        }
      }
      try {
        if (typeof input === 'string' && API_PREFIX.test(input)) input = withCode(ORIGIN + input);
        else if (input && typeof input.url === 'string' && API_PREFIX.test(input.url))
          input = new Request(withCode(ORIGIN + input.url), input);
      } catch (e) {}
      return rawFetch(input, init);
    };
  }
  /*__FY_TOY_CLOUDSAVE_KEEP__ XHR：云存档上传走 XMLHttpRequest，B站端 repoint 到服务器+补sharecode */
  if (MP_OFF && W.XMLHttpRequest) {
    try {
      var NativeXHR = W.XMLHttpRequest, XhrOpen = NativeXHR.prototype.open;
      NativeXHR.prototype.open = function (method, url) {
        try { var u = String(url); if (/^\/api\/cloud-save\//.test(u)) arguments[1] = withCode(W.__FY_API_BASE__ + u); } catch (e) {}
        return XhrOpen.apply(this, arguments);
      };
      W.__FY_CLOUDSAVE_XHR_OK__ = true;
    } catch (e) {}
  }
})();
