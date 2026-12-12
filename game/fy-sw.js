/* fy-sw.js — 方域纪元 · 离线缓存（Service Worker）
 * ------------------------------------------------------------------
 * 目标：第二 次起打开游戏几乎不下载静态资源，弱网/地铁里也能进。
 *
 * 缓存策略（都是同源，跨域一律不碰）：
 *   · /api/*            → 永不缓存，直连（账号、房间、存档必须实时）
 *   · HTML 文档          → 网络优先，失败才回缓存；不写缓存（保留分享码门槛）
 *   · assets/ public/   → stale-while-revalidate：先给缓存，同时后台更新
 *   · 其他               → 直连
 *
 * 版本更新：本文件内容一变（CACHE 名带日期），install 时旧缓存会在 activate 清掉。
 * 注意：不要在这里做「忽略查询串」的匹配，?v= 就是版本号，忽略它会让玩家一直看旧脚本。
 */
"use strict";

var VERSION = "20261212-1";
var CACHE = "fy-static-" + VERSION;
var MAX_ENTRIES = 220;          // 上限，防止长期积累撑爆配额
var CORE = ["./public/icon-192.png", "./public/icon-512.png"];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(CORE.map(function (u) {
        return c.add(new Request(u, { cache: "reload" })).catch(function () { });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("message", function (e) {
  var d = e.data || {};
  if (d.type === "skip") { self.skipWaiting(); return; }
  /* 首次访问时 SW 还没接管，页面已经下完的资源没进过缓存；
     页面把这份清单递过来，这里补齐，做到「装好即离线可玩」 */
  if (d.type === "warm" && Array.isArray(d.urls)) {
    e.waitUntil(caches.open(CACHE).then(function (cache) {
      return Promise.all(d.urls.slice(0, 120).map(function (u) {
        return cache.match(u).then(function (hit) {
          if (hit) return null;
          return fetch(u, { credentials: "same-origin" }).then(function (res) {
            if (res && res.ok && res.type === "basic") return cache.put(u, res.clone());
          }).catch(function () { });
        });
      })).then(function () { return trim(cache); });
    }));
  }
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE && k.indexOf("fy-static-") === 0) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
      .then(function () {
        /* 首次访问时 HTML 是 SW 接管前发出的，没机会进缓存；
           接管后补一份，这样「装好就能离线进」 */
        return self.clients.matchAll({ type: "window" });
      })
      .then(function (list) {
        return Promise.all((list || []).map(function (c) {
          var u;
          try { u = new URL(c.url); } catch (err) { return null; }
          if (!u.searchParams.has("sharecode")) return null;
          return fetch(u.href, { cache: "reload" }).then(function (res) {
            if (res && res.ok) return caches.open(CACHE).then(function (cc) { return cc.put(u.href, res.clone()); });
          }).catch(function () { });
        }));
      })
  );
});

function isStatic(url) {
  return /\/assets\//.test(url.pathname) || /\/public\//.test(url.pathname) ||
         /\.(js|css|png|jpe?g|webp|gif|svg|ttf|woff2?|mp3|ogg|wav)$/i.test(url.pathname);
}
function isDoc(req, url) {
  return req.mode === "navigate" || (req.headers.get("accept") || "").indexOf("text/html") >= 0 ||
         /\/$|\.html$/.test(url.pathname);
}

async function trim(cache) {
  var keys = await cache.keys();
  if (keys.length <= MAX_ENTRIES) return;
  for (var i = 0; i < keys.length - MAX_ENTRIES; i++) await cache.delete(keys[i]);
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;

  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;      // 跨域（B站、阿里图标）不接管
  if (url.pathname.indexOf("/api/") === 0) return;      // 接口直连

  /* 文档：网络优先，2.5 秒拿不到就用缓存兜底（离线也能进游戏）
     只缓存带分享码的那份，裸域访问依旧由服务器 403，不会绕过门槛 */
  if (isDoc(req, url)) {
    var hasCode = url.searchParams.has("sharecode");
    e.respondWith(
      new Promise(function (resolve) {
        var done = false;
        var timer = setTimeout(function () {
          if (done || !hasCode) return;
          caches.match(req, { ignoreSearch: true }).then(function (hit) {
            if (hit && !done) { done = true; resolve(hit); }
          });
        }, 2500);
        fetch(req).then(function (res) {
          if (hasCode && res && res.status === 200 && res.type === "basic") {
            caches.open(CACHE).then(function (c) { c.put(req, res.clone()).catch(function () { }); });
          }
          if (done) return;
          done = true; clearTimeout(timer); resolve(res);
        }).catch(function () {
          if (done) return;
          if (!hasCode) {
            done = true; clearTimeout(timer);
            resolve(new Response("", { status: 403, statusText: "need sharecode" }));
            return;
          }
          caches.match(req, { ignoreSearch: true }).then(function (hit) {
            done = true; clearTimeout(timer);
            resolve(hit || new Response("", { status: 504, statusText: "offline" }));
          });
        });
      })
    );
    return;
  }

  /* 静态资源：先缓存后网络 */
  if (isStatic(url)) {
    e.respondWith(
      caches.open(CACHE).then(function (cache) {
        return cache.match(req).then(function (hit) {
          var net = fetch(req).then(function (res) {
            if (res && res.status === 200 && res.type === "basic") {
              cache.put(req, res.clone()).then(function () { trim(cache); }).catch(function () { });
            }
            return res;
          }).catch(function () { return hit; });
          return hit || net;
        });
      })
    );
  }
});
