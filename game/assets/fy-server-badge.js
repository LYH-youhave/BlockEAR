/* fy-server-badge.js — 暂停菜单底部「当前服务器」标签
 * ------------------------------------------------------------------
 * 只做一件事：设置 window.__FY_SERVER_BADGE__ 文本。
 * 引擎 entry-v2.js 的暂停菜单 render() 会读取它，用原版字体画在邀请码行下方。
 *
 * 独立服务器版：只区分「本机开发」与「联机服务器」两种，不再有任何外部站点判定。
 */
(function () {
  'use strict';
  var W = window;
  if (typeof W.__FY_SERVER_BADGE_OVERRIDE__ === 'string' && W.__FY_SERVER_BADGE_OVERRIDE__) {
    W.__FY_SERVER_BADGE__ = W.__FY_SERVER_BADGE_OVERRIDE__;
    return;
  }
  var host = '';
  try { host = (W.location && W.location.hostname) || ''; } catch (e) {}
  host = String(host).toLowerCase();

  var label;
  if (host === 'localhost' || host === '127.0.0.1' || host === '') {
    label = '本地服务器';
  } else {
    label = '联机服务器 · 在线';
  }
  W.__FY_SERVER_BADGE__ = label;

  // 暴露一个读取接口，便于测试与控制台核对
  W.__fyServerBadge = {
    get label() { return W.__FY_SERVER_BADGE__; },
    host: host
  };
})();
