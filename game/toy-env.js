/* fy-toy-env.js — B站 Toy 环境探测（必须最先执行，早于 bridge.js）
 * ------------------------------------------------------------------
 * 1) 判断是否运行在 B站 Toy 容器：bilibili.com 域名 / ?toy=1 / referrer / 顶层窗口
 * 2) Toy 端的静态包由 bilibili.com 托管，账号与联机必须回到自己的服务器：
 *    这里提前写 __FY_RELAY_HOST__，bridge.js 会据此改写 /api 与 WebSocket
 * 3) Toy 环境预加载官方 SDK（必须在用户点击时已就绪，否则手势激活会过期）
 */
(function () {
  'use strict';
  var W = window, D = document;
  var q = {};
  try { new URLSearchParams(W.location.search).forEach(function (v, k) { q[k] = v; }); } catch (e) {}

  var host = String(W.location.hostname || '');
  var ref = String(D.referrer || '');
  var inFrame = false;
  try { inFrame = W.top !== W.self; } catch (e) { inFrame = true; }

  var isToy = q.toy === '1' || /(^|\.)(bilibili|bilibilitoy)\.com$/i.test(host) || /(bilibili|bilibilitoy)\.com/i.test(ref);
  W.__FY_TOY__ = isToy;
  W.__FY_TOY_QUERY__ = q;

  /* 自有服务器地址：默认同源（把后端和静态包部署在同一域名即可）。
     Toy 包托管在 bilibili.com 时，用 ?server=your-domain.com 或预先设置
     window.__FY_SERVER_HOST__ 指定接口/联机服务器；本仓库不含任何具体域名。 */
  W.__FY_SERVER_HOST__ = q.server || W.__FY_SERVER_HOST__ || location.host;
  /* 网页端完整入口（含分享参数），供 B站端公告复制用；本仓库不内置具体域名/sharecode。
     实际部署时由发布环境注入 window.__FY_WEB_URL__，或由 ?web= 参数指定。 */
  W.__FY_WEB_URL__ = q.web || W.__FY_WEB_URL__ || (location.origin + '/?from=toy');

  if (isToy) {
    var relay = String(q.relay || W.__FY_SERVER_HOST__);
    W.__FY_RELAY_HOST__ = relay;
    W.__FY_API_BASE__ = (W.location.protocol === 'https:' ? 'https://' : 'http://') + relay;
    /* 占位：引擎可能在 fy-toy.js 之前构建标题屏，先给出同步可用的判定与入口 */
    W.__fyToy = {
      enabled: function () { return true; },
      bound: function () { return false; },
      bindAccount: function () {}, openTime: function () {}, openRank: function () {},
      open: function () {}, close: function () {}
    };
  }

  /* 预加载 Toy JS SDK：只在 Toy 环境注入，网页端保持零外部依赖 */
  if (isToy && !W.__FY_TOY_MOCK__) {
    try {
      var s = D.createElement('script');
      s.src = 'https://s1.hdslb.com/bfs/seed/toy/app/sdk/toy-sdk.js';
      s.async = true;
      s.onerror = function () { W.__FY_TOY_SDK_ERROR__ = true; };
      (D.head || D.documentElement).appendChild(s);
    } catch (e) {}
  }
})();
