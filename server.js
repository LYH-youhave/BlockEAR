/* 方块世界 · 联机中继服务器（静态托管 + /__mp WebSocket 中继，单端口） */
const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");
const { WebSocketServer, WebSocket } = require("ws");
const { spawn } = require("child_process");
const forum = require("./forum.js");
/* 同一份 server.js 会放在 5 个不同深度的目录里（主目录 / win-app /
   electron app / 两处技能包 runtime）。account.js 与 gate-tunnel.js 在
   各副本的相对位置不同，按候选路径探测，保证任一副本都能独立启动。 */
function requireAny(list, fallback) {
  for (const p of list) { try { return require(p); } catch (e) {} }
  if (fallback !== undefined) return fallback;
  throw new Error("module not found: " + list.join(" / "));
}
const account = requireAny(["./build/win-app/account.js", "./account.js"]);
/* 社区功能（音乐 / 模组广场 / 反馈 / 皮肤代理 / 房间同听）——独立权威机本地实现 */
const community = requireAny(["./community.js"], null);

/* 账号数据目录兜底：直接 `node server.js` 启动时不带 FANGYU_DATA_DIR，
 * account.js 会退回 build/win-app/data，进程重启后容易写出"分身"数据。
 * 统一固定为服务端同级的 data 目录；显式传入的环境变量仍然优先。 */
if (!process.env.FANGYU_DATA_DIR) process.env.FANGYU_DATA_DIR = path.join(__dirname, "data");
if (community && typeof community.setAccount === "function") community.setAccount(account);
/* 云存档（账号级云端世界备份） */
const cloudsave = requireAny(["./cloudsave.js"], null);
if (cloudsave && typeof cloudsave.setAccount === "function") cloudsave.setAccount(account);
const gate = requireAny(["./bridge/gate-tunnel.js", "./gate-tunnel.js"], {
  attachGateTunnel: function () { return Promise.resolve(); },
  gateHealth: function () { return Promise.resolve({ ok: false }); }
});
const { attachGateTunnel, gateHealth } = gate;
const QRCode = require("qrcode");

/* ---------- 门面模式（一个世界两个门）----------
 * 服务器二（门面机）在 runtime/data/upstream.json 写 {"upstream":"https://权威域名"}
 * 即进入门面模式：所有 /api/* 与 /__mp、/__voice 流量透明转发到权威机，
 * 两个网址共享同一个世界（账号/好友/论坛/房间/大厅天然互通）。
 * 权威机不放该文件 → UPSTREAM="" → 下面所有分支直接跳过，行为与改动前完全一致。
 * data/ 在源码更新时被保留（scripts/server.py 的 keep 白名单），平台自启动直接
 * node server.js 也读得到该文件，故开关无需改启动命令。 */
function loadUpstream() {
  const candidates = [];
  if (process.env.FANGYU_DATA_DIR) candidates.push(path.join(process.env.FANGYU_DATA_DIR, "upstream.json"));
  candidates.push(path.join(__dirname, "data", "upstream.json"));
  for (const f of candidates) {
    try {
      const j = JSON.parse(fs.readFileSync(f, "utf8"));
      let u = String((j && j.upstream) || "").trim().replace(/\/+$/, "");
      if (!/^https?:\/\/[^\/]+/i.test(u)) continue;
      // 防环：目标就是本机对外域名时忽略，避免请求打回自己形成死循环
      let selfHost = String(process.env.FANGYU_PUBLIC_HOST || "").toLowerCase();
      let uHost = new URL(u).host.toLowerCase();
      if (selfHost && selfHost === uHost) continue;
      return u;
    } catch (e) {}
  }
  return "";
}
const UPSTREAM = loadUpstream();
if (UPSTREAM) console.log("[门面模式] 业务请求将转发到权威机：" + UPSTREAM);

const PORT = Number(process.env.PORT) || 3000;
const ROOT = process.env.FANGYU_GAME_ROOT ? path.resolve(process.env.FANGYU_GAME_ROOT) : path.join(__dirname, "game");

/* ---------- 反套用防护（自建可配置） ----------
 * 1) Host 白名单：别人把自己的域名解析/反代到这台机器，会直接 403
 * 2) /api、/qr 与 WebSocket 校验 Origin/Referer：只允许本域与允许的第三方容器
 * 3) HTML 响应加 frame-ancestors：禁止第三方站点 iframe 套壳
 * 空 Origin（curl、健康检查、服务端互调）放行，不影响正常联机与调试。
 *
 * 环境变量：
 *   FY_ALLOWED_HOSTS    逗号分隔；支持 ".example.com" 后缀通配。
 *                       留空 = 不限制 Host（本地开发 / 任意反代自建）。
 *   FY_ALLOWED_ORIGINS  额外放行的跨源站点；默认放行 B站 Toy 容器。
 *   FY_FRAME_ANCESTORS  覆盖默认的 iframe 白名单（'self' + B站）。
 */
function fyList(name) {
  return String(process.env[name] || "").split(",")
    .map(function (s) { return s.trim().toLowerCase(); })
    .filter(Boolean);
}
const FY_HOST_LIST = fyList("FY_ALLOWED_HOSTS");
const FY_ORIGIN_LIST = fyList("FY_ALLOWED_ORIGINS");
const FY_FRAME_ANCESTORS = String(process.env.FY_FRAME_ANCESTORS || "").trim() ||
  "'self' https://*.bilibili.com https://*.bilibilitoy.com";
/* 内置永久放行的公开容器域（与任何私有服务器无关） */
const FY_PUBLIC_ORIGINS = ["bilibili.com", ".bilibilitoy.com"];
function fyMatchList(host, list) {
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (it === host) return true;
    if (it[0] === "." && (host === it.slice(1) || host.slice(-it.length) === it)) return true;
  }
  return false;
}
function fyHostName(v) {
  v = String(v || "").trim().toLowerCase();
  if (!v) return "";
  if (v[0] === "[") return v.slice(0, v.indexOf("]") + 1);
  return v.split(":")[0];
}
function fyLocalHost(h) {
  return h === "localhost" || h === "::1" || h === "[::1]" ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || /^\[[0-9a-f:]+\]$/i.test(h);
}
function fyHostAllowed(req) {
  const h = fyHostName(req.headers.host);
  if (!h) return true;
  if (fyLocalHost(h)) return true;
  if (!FY_HOST_LIST.length) return true;            /* 未配置白名单：自建任意域名可用 */
  return fyMatchList(h, FY_HOST_LIST);
}
function fyOriginHost(v) {
  try { return fyHostName(new URL(String(v)).host); } catch (e) { return ""; }
}
function fyOriginAllowed(req) {
  const h = fyHostName(req.headers.host);
  const o = String(req.headers.origin || "");
  const r = String(req.headers.referer || "");
  let ohost = o && o !== "null" ? fyOriginHost(o) : "";
  if (!ohost && r) ohost = fyOriginHost(r);
  if (!ohost) return true;
  if (h && ohost === h) return true;                /* 同源永远放行 */
  if (fyLocalHost(ohost)) return true;
  if (fyMatchList(ohost, FY_PUBLIC_ORIGINS)) return true;
  if (fyMatchList(ohost, FY_ORIGIN_LIST)) return true;
  return false;
}
/* 引擎把 build 当严格门禁（Cx: protocol===10 && build===Vk），
 * 但 build 只是打包标记——同一协议下不同打包（网页 / 旧 APK / 桌面版）
 * 会在房间列表里显示「版本不兼容！请重新加载。」，实际却能正常联机。
 * 这里从部署的引擎 bundle 里读出当前 build，对外统一使用它：
 * 旧客户端开房也会被标记成本端 build，列表不再误报。 */
function detectEngineBuild() {
  try {
    const dir = path.join(ROOT, "assets");
    /* 只认运行时真正加载的那条链路：index.html -> assets/index-*.js -> import("./entry-*.js")。
     * assets/ 里可能残留已废弃的旧入口（如 entry-BnTeGC8A.js），它不是运行时加载的，
     * 其 build 与当前客户端要求的 Vk 不同；拿它归一会让**所有**房间都显示「版本不兼容」。 */
    const chain = [];
    try {
      const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
      const reIdx = /src="[^"]*?assets\/(index-[A-Za-z0-9_-]+\.js)"/g;
      let hi;
      while ((hi = reIdx.exec(html))) {
        const p = path.join(dir, hi[1]);
        if (!fs.existsSync(p)) continue;
        const idx = fs.readFileSync(p, "utf8");
        const reEnt = /import\("\.\/(entry-[A-Za-z0-9_-]+\.js)"\)/g;
        let ei;
        while ((ei = reEnt.exec(idx))) {
          if (chain.indexOf(ei[1]) < 0) chain.push(ei[1]);
        }
      }
    } catch (e) {}
    const files = chain.length ? chain : fs.readdirSync(dir).filter(function (f) {
      return /^entry-.*\.js$/.test(f);
    });
    for (const f of files) {
      let src;
      try { src = fs.readFileSync(path.join(dir, f), "utf8"); } catch (e) { continue; }
      /* Vk 有两种写法：hex 指纹（旧包 f16989d6a380eae3）与点分版本号（2026.10.24.7）。
       * 原来只匹配 hex，读不到当前入口的 Vk，反而命中旧包的错误值。 */
      const m = src.match(/\bVk="([^"]{4,64})"/);
      if (m) return m[1];
    }
  } catch (e) {}
  return "";
}
const WORLD_BUILD = String(process.env.WORLD_BUILD || detectEngineBuild() || "").trim();
const MAX_ROOMS = 64;
const MAX_GUESTS_PER_ROOM = 8;
// 房间生命周期 = 房主 WebSocket 连接生命周期（房主页面关闭/断线即销毁，见 hostAlive）

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

/* ---------- 房间注册表 ---------- */
const rooms = new Map(); // code -> {code,id,world,host,guests:Map,updatedAt}
const listClients = new Set();
let nextGid = 1;

/* ---------- 统一房间目录（网页版 + Java 版双向互见） ----------
 * 两类房间共用一份对外视图（room directory），但存储分开：
 *   · web  房间 —— role=host 注册，生命周期跟房主 WebSocket 走（见 hostAlive/dropRoom）
 *   · java 房间 —— Java 端通过 HTTP 上报的局域网房间，生命周期靠心跳维持
 * 分开存是因为两者生死条件完全不同；对外统一出口是为了让网页端和 Java 端看到同一份列表。
 */
const javaRooms = new Map(); // code -> java 房间（同一 code 重复上报 = 更新，不是新增）
const MAX_JAVA_ROOMS = 64;
// Java 房间靠心跳续命：超过这个时长没再上报就认为 Java 端已掉线，下线即从目录移除
const JAVA_ROOM_TTL = Math.max(15, Number(process.env.JAVA_ROOM_TTL) || 90) * 1000;
// 网页房间对外的可直连地址由 javagate 门面暴露 TCP 端口；没配就只给 code + 空 addr，让 Java 端自己拼
const WEB_GATE_HOST = (process.env.WEB_GATE_HOST || "").trim();
const WEB_GATE_PORT = Number(process.env.WEB_GATE_PORT) || 25565;
// 可选的管理口令：配置后 Java 端必须带 x-room-token 头，避免公网被匿名灌入假房间
const ROOM_TOKEN = (process.env.ROOM_TOKEN || "").trim();

function sanitize(v, n) {
  return typeof v === "string" ? v.replace(/\u00a7[\s\S]?/g, "").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, n) : "";
}
function intOr(v, dflt) {
  return typeof v === "number" && Number.isFinite(v) ? Math.floor(v) : dflt;
}
function parseWorld(w) {
  if (!w || typeof w !== "object") return null;
  const id = sanitize(w.id, 64);
  if (!/^[0-9a-f-]{8,64}$/.test(id)) return null;
  let code = typeof w.code === "string" ? w.code.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 32) : "";
  if (!/^[0-9A-Z]{1,32}$/.test(code)) code = "";
  const world = {
    id,
    code,
    name: sanitize(w.name, 64) || "方块世界",
    host: sanitize(w.host, 16) || "Host",
    players: Math.max(1, intOr(w.players, 1)),
    max: Math.max(1, intOr(w.max, 4)),
    protocol: intOr(w.protocol, 0),
    build: sanitize(w.build, 64),
    // 可选的 javagate 门面地址：这个网页房间对应的 TCP 门面（host 或 host:port）。
    // 网页客户端目前不会带这个字段，留着是为了让部署方/后续版本能给每个房间配独立门面。
    gate: sanitize(w.gate, 64),
  };
  if (!world.protocol) return null;
  /* 同协议不同打包：以本端 build 为准，避免访客端把房间标成「版本不兼容」 */
  if (WORLD_BUILD) world.build = WORLD_BUILD;
  return world;
}
function publicBase(req) {
  const proto = (req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
  const host = (req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  return proto + "://" + host;
}
function hostAlive(r) {
  return !!(r.host && r.host.readyState === 1);
}
/* 引擎侧 Xpt() 要求 id 形如 /^[0-9a-f-]{8,64}$/，Java 房间没有原生世界 UUID，
 * 所以用 code 派生一个稳定 id：同一 code 重复上报时 id 不变，列表项不会每次心跳都闪一下 */
function javaRoomId(code) {
  const h = crypto.createHash("sha1").update("fangyu-java:" + code).digest("hex").slice(0, 32);
  return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20, 32);
}
/* 直连地址归一：允许 "host" 或 "host:port"，端口越界/非法一律拒 */
function splitHostPort(raw, dfltPort) {
  const s = String(raw || "").trim();
  const i = s.lastIndexOf(":");
  if (i <= 0) return { host: s, port: dfltPort };
  const p = Number(s.slice(i + 1));
  if (!Number.isInteger(p) || p < 1 || p > 65535) return { host: "", port: 0 };
  return { host: s.slice(0, i), port: p };
}
function webEntry(r) {
  const w = r.world;
  // 房间自带 gate 优先（每个网页房间可以挂不同的 javagate 门面），否则用部署级环境变量
  const gate = w.gate || (WEB_GATE_HOST ? WEB_GATE_HOST + ":" + WEB_GATE_PORT : "");
  const hp = splitHostPort(gate, WEB_GATE_PORT);
  return {
    kind: "web",
    id: w.id,
    // 用 w.code 而不是房间键：w.code 才是访客加入时真正能用的邀请码，
    // 且和改动前广播给引擎的字段完全一致（引擎侧 Xpt 会按同一套规则取 code）
    code: w.code,
    name: w.name,
    host: w.host,
    players: w.players,
    max: w.max,
    protocol: w.protocol,
    build: w.build,
    // 没配门面地址时给空 addr，让 Java 端按自己的部署信息拼；port 仍给默认端口作为参考
    addr: hp.host ? hp.host + ":" + hp.port : "",
    port: hp.port,
  };
}
function javaEntry(r) {
  return {
    kind: "java",
    id: r.id,
    code: r.code,
    name: r.name,
    host: r.host,
    players: r.players,
    max: r.max,
    protocol: r.protocol,
    build: r.build,
    addr: r.addr,
    port: r.port,
  };
}
/* 统一房间目录：web 在前、同类按创建时间升序。
 * 两类都按 createdAt 升序：web 房间的 createdAt = 房主登记时刻，
 * 房主换 code 重新登记时房间对象复用、createdAt 不变，位置也就不会乱跳。
 *
 * includeJava=false 时只返回 web 房间 —— 用于引擎原生列表的 list 广播。
 * 原因：引擎的 Cx() 门禁要求 protocol===10 && build===<引擎版本>，
 * 而 Java 房间是标准 MC 协议（769），进了原生列表只会被标成
 * 「版本不兼容！请重新加载。」误导用户；而且引擎 jpt 只取 worlds.slice(0,4)，
 * Java 房间占位还会把真正的 web 房间挤掉。
 * Java 房间改由 GET /api/rooms 提供给 Java 模组与网页端「Java 房间」面板。 */
function directoryEntries(includeJava) {
  const web = [];
  for (const r of rooms.values()) {
    /* 宽限期内房主正在重连：列表先保留这一项，避免房间「闪一下消失」 */
    if (!hostAlive(r) && !r.dropTimer) continue;
    web.push({ at: r.createdAt || 0, e: webEntry(r) });
  }
  const java = [];
  if (includeJava) {
    for (const r of javaRooms.values()) java.push({ at: r.createdAt || 0, e: javaEntry(r) });
  }
  web.sort((a, b) => a.at - b.at);
  java.sort((a, b) => a.at - b.at);
  return web.map((x) => x.e).concat(java.map((x) => x.e));
}
function listPayload() {
  // 引擎侧 jpt 收到超过 16384 字符的整包会直接丢弃，超预算时从尾部裁剪（web 在前，优先保住）
  const entries = directoryEntries(false);
  let msg = JSON.stringify({ t: "worlds", worlds: entries });
  while (msg.length > 16000 && entries.length > 1) {
    entries.pop();
    msg = JSON.stringify({ t: "worlds", worlds: entries });
  }
  return msg;
}
let listDirty = false;
function broadcastList() {
  listDirty = true;
}
setInterval(() => {
  if (!listDirty || listClients.size === 0) return;
  listDirty = false;
  const msg = listPayload();
  for (const c of listClients) {
    if (c.readyState === 1) c.send(msg);
  }
}, 600).unref();

// 房主保活：定期 ping 防止中间反代掐断空闲 WebSocket；顺手清理房主已断开的房间。
// 注意不因丢 pong 而杀连接——部分反代会吞掉 WS 控制帧，真实断连由 close 事件负责。
setInterval(() => {
  for (const r of rooms.values()) {
    if (!hostAlive(r)) {
      if (r.dropTimer) continue;      /* 宽限期内等房主重连 */
      dropRoom(r);
      continue;
    }
    try { r.host.ping(); } catch {}
  }
}, 30000).unref();

function dropRoom(room, why) {
  if (!room) return;
  if (rooms.get(room.code) === room) rooms.delete(room.code);
  if (room.dropTimer) { clearTimeout(room.dropTimer); room.dropTimer = null; }
  for (const g of room.guests.values()) {
    try { g.ws.close(4001, "host-gone"); } catch {}
  }
  room.guests.clear();
  broadcastList();
}
function findRoomByCode(code) {
  const c = String(code || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (!c) return null;
  const r = rooms.get(c);
  if (!r) return null;
  // 房间存活判定看房主连接：客户端对相同的世界信息有发送去重（开房后只广播一次），
  // 不能用广播 TTL 判定房间过期，否则空闲房间会被误杀、远程加入报"无房间"。
  if (!hostAlive(r)) {
    /* 房主正在重连：先不让加入，但别把房间拆掉 */
    if (r.dropTimer) return null;
    dropRoom(r);
    return null;
  }
  return r;
}

/* ---------- Java 房间：HTTP 上报 + 心跳维持 ---------- */
// Java 端的局域网房间没有房主 WebSocket，生命周期完全靠心跳续命：
// register 会刷新 updatedAt，超过 TTL 没再上报就判定房主已退出并从目录移除。
function normJavaCode(raw) {
  const c = String(raw || "").trim().toUpperCase();
  // 邀请码式 code：6-12 位大写字母数字。不做静默改写，非法直接拒，
  // 否则 Java 端以为注册成功、网页端却拿着另一个 code，永远对不上。
  return /^[0-9A-Z]{6,12}$/.test(c) ? c : "";
}
function validHostName(h) {
  if (typeof h !== "string" || !h || h.length > 64) return false;
  if (/[\s/\\@:]/.test(h)) return false;
  const v4 = h.split(".");
  if (v4.length === 4 && v4.every((o) => /^\d{1,3}$/.test(o) && Number(o) <= 255)) return true;
  return /^[A-Za-z0-9][A-Za-z0-9-]*(\.[A-Za-z0-9][A-Za-z0-9-]*)*$/.test(h);
}
/* 解析 "host" / "host:port"，端口越界视为非法（而不是悄悄回退默认值） */
function parseJavaAddr(raw, dfltPort) {
  const s = String(raw || "").trim();
  if (!s || s.length > 80) return null;
  const i = s.lastIndexOf(":");
  let host = s;
  let port = dfltPort;
  if (i > 0) {
    host = s.slice(0, i);
    const p = Number(s.slice(i + 1));
    if (!Number.isInteger(p) || p < 1 || p > 65535) return null;
    port = p;
  }
  if (!validHostName(host)) return null;
  return { host, port };
}
/* 上报/更新一个 Java 房间。同一 code 重复上报 = 更新（心跳），不是新增。 */
function registerJavaRoom(body) {
  const code = normJavaCode(body.code);
  if (!code) return { ok: false, error: "code 必须是 6-12 位大写字母或数字" };
  // 长度超限一律拒绝而不是截断：截断后的 addr/name 指向错误目标，
  // 宁可让 Java 端报错重发，也不要让目录里躺着一个半截的坏房间
  if (typeof body.name === "string" && body.name.length > 64) return { ok: false, error: "name 过长（最多 64 字）" };
  if (typeof body.host === "string" && body.host.length > 16) return { ok: false, error: "host 过长（最多 16 字）" };
  if (typeof body.build === "string" && body.build.length > 64) return { ok: false, error: "build 过长（最多 64 字）" };
  const addrRaw = String(body.addr || "").trim();
  if (!addrRaw) return { ok: false, error: "缺少 addr" };
  if (addrRaw.length > 80) return { ok: false, error: "addr 过长" };
  const parsed = parseJavaAddr(addrRaw, 0);
  if (!parsed) return { ok: false, error: "addr 非法（应为 host 或 host:port，端口 1-65535）" };
  // body.port 与 addr 内嵌端口冲突时以 addr 为准：addr 才是真正能连上的那个地址
  let port = parsed.port;
  if (!port) {
    const bp = intOr(body.port, 0);
    if (body.port !== undefined && body.port !== null && (!Number.isInteger(bp) || bp < 1 || bp > 65535)) {
      return { ok: false, error: "port 必须在 1-65535" };
    }
    port = bp || 25565;
  }
  const name = sanitize(body.name, 64) || "Java 房间";
  const host = sanitize(body.host, 16) || "Host";
  const players = Math.max(0, Math.min(1000, intOr(body.players, 0)));
  const max = Math.max(1, Math.min(1000, intOr(body.max, 20)));
  const protocol = Math.max(0, Math.min(2147483647, intOr(body.protocol, 769)));
  const build = sanitize(body.build, 64);
  const now = Date.now();
  const old = javaRooms.get(code);
  if (!old && javaRooms.size >= MAX_JAVA_ROOMS) {
    return { ok: false, error: "房间数量已达上限" };
  }
  // id 由 code 派生：心跳更新时 id 不变，网页端列表不会因为心跳而整表刷新
  const rec = {
    kind: "java",
    code,
    id: old ? old.id : javaRoomId(code),
    name,
    host,
    players,
    max,
    protocol,
    build,
    addr: parsed.host + ":" + port,
    port,
    createdAt: old ? old.createdAt : now,
    updatedAt: now,
  };
  javaRooms.set(code, rec);
  broadcastList();
  return { ok: true, code, total: javaRooms.size };
}
function unregisterJavaRoom(code) {
  const c = normJavaCode(code);
  if (!c) return { ok: false, error: "code 必须是 6-12 位大写字母或数字" };
  const had = javaRooms.delete(c);
  if (had) broadcastList();
  return { ok: true, code: c, removed: had, total: javaRooms.size };
}
// 心跳清理：超过 TTL 没上报的 Java 房间视为已下线，踢出统一目录。
// 定时器必须 unref()，否则光挂着一个没人用的 Java 房间就能让进程退不出来。
setInterval(() => {
  const now = Date.now();
  let changed = false;
  for (const [code, r] of javaRooms) {
    if (now - r.updatedAt > JAVA_ROOM_TTL) { javaRooms.delete(code); changed = true; }
  }
  if (changed) broadcastList();
}, 30000).unref();

/* ---------- WebSocket 中继 ---------- */
/* ---------- 作者广播通道（role=radio） ----------
 * 每个页面一条连接：接收实时广播与「网站作者进房了！」专属横幅。
 * 连接带 acct token，服务端标记是否作者本人（进房横幅不推给本人）。
 * ws.radioRoom 由客户端定时上报，用于把进房横幅限定在该房间内。 */
const radioClients = new Set();
function broadcastRadio(msg) {
  const payload = JSON.stringify(msg);
  for (const c of radioClients) {
    if (c.readyState === 1) { try { c.send(payload); } catch (e) {} }
  }
}
function broadcastAuthorJoin(rawCode, name) {
  const code = String(rawCode || "").toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 32);
  const msg = JSON.stringify({ t: "author-join", name: String(name || "zuozhe").slice(0, 32),
                               room: code, ts: Date.now() });
  let hit = 0;
  for (const c of radioClients) {
    if (c.readyState !== 1 || c.radioAuthor) continue;
    if (code && c.radioRoom && c.radioRoom !== code) continue;
    try { c.send(msg); hit++; } catch (e) {}
  }
  // 兜底：房间码尚未上报时向全部在线玩家推送，保证横幅一定可见
  if (!hit) {
    for (const c of radioClients) {
      if (c.readyState !== 1 || c.radioAuthor) continue;
      try { c.send(msg); } catch (e) {}
    }
  }
}
/* 单帧上限与引擎的读缓冲对齐（16MB）：区块包在压缩前可以到几百 KB 甚至更多，
   原来卡在 1MB，超大区块会让 ws 直接以 1009 关闭房主连接，表现为「毫无征兆地断线」。 */
const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });

/* ---------- 语音信令（/__voice，role=voice） ----------
 * 只转发 SDP / ICE，媒体走浏览器之间的 P2P，服务器不碰音频。
 * 与游戏二进制中继完全隔离：独立房间表、独立 id、JSON 帧。 */
const voiceRooms = new Map(); // code -> Map(vid -> {ws, name})
let voiceSeq = 0;
const VOICE_MAX = 12;

/* ---------- 离线中文语音识别（可选能力） ----------
 * 浏览器 SpeechRecognition 在国产安卓 WebView / APK 里大多不可用，
 * 把 PCM 送到独立工作进程用本地模型识别，结果原路回给客户端。
 * 没装依赖或没放模型时整块能力自动关闭，不影响房间语音。 */
const asrClients = new Map();          // vid -> { ws }
let asrChild = null, asrReady = false;
function broadcastVoiceCaps() {
  for (const [, room] of voiceRooms) {
    for (const [, p] of room) voiceSend(p.ws, { t: "caps", asr: asrReady });
  }
}
function startAsr() {
  try {
    const wp = path.join(__dirname, "tools", "asr", "worker.js");
    const mp = path.join(__dirname, "tools", "asr", "model", "model.int8.onnx");
    if (!fs.existsSync(wp) || !fs.existsSync(mp)) return;
    asrChild = spawn(process.execPath, [wp], { stdio: ["ignore", "ignore", "ignore", "ipc"] });
    asrChild.on("message", (m) => {
      if (!m) return;
      if (m.t === "ready") {
        asrReady = !!m.ok;
        if (!asrReady) { try { asrChild.kill(); } catch {} asrChild = null; }
        else broadcastVoiceCaps();
      } else if (m.t === "text") {
        const c = asrClients.get(m.id);
        if (c) voiceSend(c.ws, { t: "stt", text: m.text, final: !!m.final });
      }
    });
    asrChild.on("exit", () => { asrChild = null; asrReady = false; broadcastVoiceCaps(); });
    asrChild.on("error", () => {});
    try { asrChild.unref(); } catch (_) {}
    process.on("exit", () => { try { if (asrChild) asrChild.kill(); } catch (_) {} });
  } catch (e) {}
}
startAsr();

function voiceSend(ws, obj) {
  try { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); } catch {}
}
function voicePeers(room, except) {
  const out = [];
  for (const [id, p] of room) if (id !== except) out.push({ id, name: p.name });
  return out;
}

wss.on("connection", (ws, req) => {
  const url = new URL(req.url, "http://x");
  const role = url.searchParams.get("role") ||
               ((req.url || "").indexOf("/__voice") === 0 ? "voice" : "");
  ws.isAlive = true;
  ws.on("pong", () => { ws.isAlive = true; });

  if (role === "list") {
    listClients.add(ws);
    try { ws.send(listPayload()); } catch {}
    ws.on("close", () => listClients.delete(ws));
    return;
  }

  if (role === "voice") {
    const vcode = (url.searchParams.get("room") || "").trim().slice(0, 32);
    const vname = (url.searchParams.get("name") || "玩家").trim().slice(0, 16) || "玩家";
    if (!vcode) { try { ws.close(4000, "no-room"); } catch {} return; }
    let vroom = voiceRooms.get(vcode);
    if (!vroom) { vroom = new Map(); voiceRooms.set(vcode, vroom); }
    if (vroom.size >= VOICE_MAX) { try { ws.close(4011, "voice-full"); } catch {} return; }
    const vid = "v" + (++voiceSeq).toString(36) + Math.random().toString(36).slice(2, 5);
    vroom.set(vid, { ws, name: vname });
    asrClients.set(vid, { ws });
    voiceSend(ws, { t: "welcome", id: vid, peers: voicePeers(vroom, vid), asr: asrReady });
    for (const [id, p] of vroom) {
      if (id !== vid) voiceSend(p.ws, { t: "peer-join", id: vid, name: vname });
    }
    let pcmBudget = 20, pcmReset = Date.now();
    ws.on("message", (raw) => {
      let m;
      try { m = JSON.parse(String(raw)); } catch { return; }
      if (!m) return;
      if (m.t === "sig") {
        if (!m.to) return;
        const to = vroom.get(m.to);
        if (!to) return;
        voiceSend(to.ws, { t: "sig", from: vid, data: m.data });
        return;
      }
      if (m.t !== "pcm" || typeof m.p !== "string" || m.p.length > 12000) return;
      const now = Date.now();
      if (now - pcmReset > 1000) { pcmReset = now; pcmBudget = 20; }
      if (pcmBudget-- <= 0) return;
      /* m=1 才转发给队友：只开「语音转文字」时麦克风不会外放。
         这条 PCM 通道同时是 P2P 打不通时的音频兜底，不依赖 ICE / NAT。 */
      if (m.m === 1) {
        for (const [oid, op] of vroom) {
          if (oid !== vid) voiceSend(op.ws, { t: "pcm", from: vid, p: m.p });
        }
      }
      if (m.s === 1 && asrReady && asrChild) {
        try { asrChild.send({ t: "feed", id: vid, pcm: m.p }); } catch {}
      }
    });
    ws.on("close", () => {
      vroom.delete(vid);
      asrClients.delete(vid);
      if (asrReady && asrChild) { try { asrChild.send({ t: "drop", id: vid }); } catch {} }
      for (const [, p] of vroom) voiceSend(p.ws, { t: "peer-leave", id: vid });
      if (!vroom.size) voiceRooms.delete(vcode);
    });
    ws.on("error", () => {});
    return;
  }

  if (role === "host") {
    let room = null;
    try {
      ws.send(JSON.stringify({ t: "relay", lan: [publicBase(req)], tunnel: false }));
    } catch {}
    ws.on("message", (raw, isBinary) => {
      if (ws.readyState !== 1) return;
      if (!isBinary) {
        let msg;
        try { msg = JSON.parse(String(raw)); } catch { return; }
        if (!msg || msg.t !== "world") return;
        const world = parseWorld(msg.world);
        if (!world) return;
        const now = Date.now();
        if (room && rooms.get(room.code) === room) {
          const sameCode = room.code === (world.code || room.code);
          if (sameCode) {
            room.world = world;
            room.updatedAt = now;
            if (world.code && world.code !== room.code) {
              rooms.delete(room.code);
              room.code = world.code;
              rooms.set(room.code, room);
            }
            broadcastList();
            return;
          }
          dropRoom(room);
          room = null;
        }
        const code = world.code || world.id;
        const exist = rooms.get(code);
        if (exist && exist.host !== ws) {
          /* 旧连接在服务端看起来可能仍是「活着」——手机切网 / 切后台后
             TCP 半开，要等很久才会触发 close。只看 readyState 会把房主的
             自动重连误判成「另一个页面已开房」（4009），而客户端把 4009
             当终态不再重试，结果就是房主被迫关房、房间从列表消失、访客全掉。
             同一个 world.id 只可能来自同一个房主进程（每次开房随机生成），
             所以同 id 的新连接一律视为重连并接管。 */
          const sameOwner = !!(exist.world && world.id && exist.world.id === world.id);
          if (exist.host && exist.host.readyState === 1 && !sameOwner) {
            try { ws.close(4009, "code-taken"); } catch {}
            return;
          }
          try { if (exist.host) exist.host.terminate(); } catch {}
          exist.host = ws;
          exist.world = world;
          exist.id = world.id;
          exist.updatedAt = now;
          if (exist.dropTimer) { clearTimeout(exist.dropTimer); exist.dropTimer = null; }
          room = exist;
          ws._room = room;
          broadcastList();
          return;
        }
        room = { code, id: world.id, world, host: ws, guests: new Map(), updatedAt: now, createdAt: now, dropTimer: null };
        rooms.set(code, room);
        ws._room = room;
        broadcastList();
        return;
      }
      // 二进制帧：[type:1][guestId:u32 BE][payload]
      const buf = raw;
      if (!Buffer.isBuffer(buf) || buf.length < 5 || !room) return;
      const type = buf[0];
      const gid = buf.readUInt32BE(1);
      const g = room.guests.get(gid);
      if (type === 2) {
        // 只转发合法数据帧：[flag:1][payload...]；flag 必须是 0(原始) 或 1(deflate)。
        // 房主端按自身 CompressionStream 能力决定是否压缩，但访客端未必支持
        // DecompressionStream（不少国产浏览器内核 / 老 WebView 都没有）。
        // 这类访客会把 flag=1 的帧解成空包，握手首帧就不是 Login，
        // 客户端随即报 "expected to be let in first" 并断开。
        // 中继统一把压缩帧解压成原始帧再下发，访客不再需要任何压缩 API。
        if (buf.length < 7 || (buf[5] !== 0 && buf[5] !== 1)) return;
        if (!g || g.ws.readyState !== 1) return;
        let out = buf.subarray(5);
        if (buf[5] === 1) {
          try {
            const raw = zlib.inflateRawSync(buf.subarray(6), { maxOutputLength: 8 << 20 });
            out = Buffer.concat([Buffer.from([0]), raw]);
          } catch (e) { /* 解压失败保持原帧，交回客户端原有逻辑 */ }
        }
        /* 慢客户端积压过多：断开它，别让一个卡顿的访客把房主的上行队列堵死 */
        if (g.ws.bufferedAmount > 4 * 1024 * 1024) {
          room.guests.delete(gid);
          try { g.ws.close(4008, "too-slow"); } catch (e) {}
          return;
        }
        g.ws.send(out);
      } else if (type === 4) {
        if (g) {
          room.guests.delete(gid);
          try { g.ws.close(1000, "kicked"); } catch {}
        }
      }
      room.updatedAt = Date.now();
    });
    ws.on("close", (code) => {
      const r = room;
      room = null;
      /* 已被新连接接管：旧连接的 close 不能把新房间删掉 */
      if (!r || r.host !== ws || rooms.get(r.code) !== r) return;
      /* 主动关房 / 页面刷新都带正常关闭码：立刻销毁，列表里不该留一个点不进去的房间。
         只有 1006（TCP 直接断开，没有关闭帧）才是网络切换 / 切后台，才给宽限期。 */
      if (code !== 1006) { dropRoom(r); return; }
      /* 宽限期：手机切网 / 短暂丢包很常见，给房主 20 秒重连窗口。
         期间房间不从列表消失，访客也不会被立刻踢掉；
         房主重连成功会在注册分支直接接管同一个房间。 */
      if (r.dropTimer) clearTimeout(r.dropTimer);
      r.dropTimer = setTimeout(() => {
        r.dropTimer = null;
        if (r.host === ws && rooms.get(r.code) === r) dropRoom(r);
      }, 20000);
      try { r.dropTimer.unref(); } catch (e) {}
    });
    ws.on("error", () => {});
    return;
  }

  if (role === "guest") {
    const code = url.searchParams.get("code") || "";
    const room = findRoomByCode(code);
    if (!room) { try { ws.close(4004, "no-room"); } catch {}; return; }
    // 房主连接已断开：直接拒绝，避免访客停在"连接中"等待一个不会有的响应
    if (!room.host || room.host.readyState !== 1) { try { ws.close(4004, "no-host"); } catch {}; return; }
    if (room.world.players >= room.world.max || room.guests.size >= MAX_GUESTS_PER_ROOM) {
      try { ws.close(4010, "full"); } catch {}
      return;
    }
    const gid = nextGid = (nextGid + 1) % 0xffffffff || 1;
    const addr = (req.socket.remoteAddress || "guest").replace(/^::ffff:/, "").slice(0, 64);
    const rec = { ws, addr };
    room.guests.set(gid, rec);
    /* 作者（服务端 FY_AUTHOR_CODES 白名单内的账号）进入别人开的房间 → 房间内玩家收到专属横幅。
       账号身份由服务端用 token 复核，URL 里带编号也没用。 */
    {
      const ga = account.auth(url.searchParams.get("acct") || "");
      if (ga && account.isAuthor(ga)) broadcastAuthorJoin(url.searchParams.get("code"), ga.username);
    }
    {
      const head = Buffer.alloc(5);
      head[0] = 1;
      head.writeUInt32BE(gid, 1);
      room.host.send(Buffer.concat([head, Buffer.from(addr, "utf8")]));
    }
    room.updatedAt = Date.now();
    ws.on("message", (raw, isBinary) => {
      if (ws.readyState !== 1 || !isBinary) return;
      if (!room.host || room.host.readyState !== 1) return;
      const head = Buffer.alloc(5);
      head[0] = 2;
      head.writeUInt32BE(gid, 1);
      /* 房主端积压过多时丢这一帧：宁可短暂卡顿，也不要内存无限增长导致整房卡死 */
      if (room.host.bufferedAmount > 8 * 1024 * 1024) return;
      room.host.send(Buffer.concat([head, raw]));
      room.updatedAt = Date.now();
    });
    ws.on("close", () => {
      if (room.guests.get(gid) === rec) {
        room.guests.delete(gid);
        if (room.host && room.host.readyState === 1) {
          const head = Buffer.alloc(5);
          head[0] = 3;
          head.writeUInt32BE(gid, 1);
          room.host.send(head);
        }
      }
    });
    ws.on("error", () => {});
    return;
  }

  if (role === "radio") {
    const acc = account.auth(url.searchParams.get("acct") || "");
    ws.radioAuthor = !!(acc && account.isAuthor(acc));
    ws.radioRoom = "";
    radioClients.add(ws);
    ws.on("message", (raw, isBinary) => {
      if (isBinary) return;
      let m; try { m = JSON.parse(String(raw)); } catch { return; }
      if (m && m.t === "room") {
        ws.radioRoom = String(m.code || "").toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 32);
      }
    });
    ws.on("close", () => radioClients.delete(ws));
    ws.on("error", () => {});
    return;
  }

  if (role === "friend") {
    account.handleFriendSocket(ws, req, url);
    return;
  }

  try { ws.close(4000, "bad-role"); } catch {}
});

const pingTimer = setInterval(() => {
  for (const c of wss.clients) {
    /* 部分反代会吞掉 WS 控制帧，单次没回 pong 不代表真的断线：
       连续 3 个周期（90 秒）都没有回应才强制断开，真实断连仍由 close 事件处理。
       旧实现 30 秒没 pong 就 terminate，移动网络抖一下就会掉线。 */
    if (c.isAlive === false) {
      c.missed = (c.missed || 0) + 1;
      if (c.missed >= 3) { try { c.terminate(); } catch {}; continue; }
    } else {
      c.missed = 0;
      c.isAlive = false;
    }
    try { c.ping(); } catch {}
  }
}, 30000);
pingTimer.unref();

/* ---------- 统一房间目录 HTTP 接口 ---------- */
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}
// 读 POST JSON 体：限长 8KB，超限直接掐断，避免有人往这个口子里灌大包
function readJsonBody(req, cb) {
  let raw = "";
  let done = false;
  const finish = (v) => { if (done) return; done = true; cb(v); };
  req.on("data", (c) => {
    if (done) return;
    raw += c;
    if (raw.length > 8 * 1024) {
      // 立刻回 413，但只把后续数据丢掉（req.resume）而不是 destroy：
      // destroy 会连 socket 一起掀掉，413 响应就发不出去了，客户端只看到连接重置。
      finish({ __tooBig: true });
      req.resume();
    }
  });
  req.on("end", () => {
    if (done) return;
    let body;
    try { body = JSON.parse(raw || "{}"); } catch { return finish({ __bad: true }); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return finish({ __bad: true });
    finish(body);
  });
  req.on("error", () => finish({ __bad: true }));
}
// 口令校验：配了 ROOM_TOKEN 就必须带上匹配的 x-room-token，没配则公开（局域网自用场景）
function tokenOk(req) {
  if (!ROOM_TOKEN) return true;
  const got = String(req.headers["x-room-token"] || "");
  const a = Buffer.from(got);
  const b = Buffer.from(ROOM_TOKEN);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
function handleRoomsApi(req, res, pathname) {
  if (pathname === "/api/rooms") {
    if (req.method !== "GET") return sendJson(res, 405, { ok: false, error: "方法不允许" });
    // 统一目录（含 Java 房间）：Java 模组与网页端「Java 房间」面板都读这个接口
    const list = directoryEntries(true);
    return sendJson(res, 200, { ok: true, rooms: list, total: list.length });
  }
  if (pathname === "/api/rooms/java/register") {
    if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "方法不允许" });
    if (!tokenOk(req)) return sendJson(res, 403, { ok: false, error: "口令不正确" });
    return readJsonBody(req, (body) => {
      if (!body) return sendJson(res, 400, { ok: false, error: "格式错误" });
      if (body.__tooBig) return sendJson(res, 413, { ok: false, error: "内容过大" });
      if (body.__bad) return sendJson(res, 400, { ok: false, error: "格式错误" });
      const r = registerJavaRoom(body);
      return sendJson(res, r.ok ? 200 : 400, r);
    });
  }
  if (pathname === "/api/rooms/java/unregister") {
    if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "方法不允许" });
    if (!tokenOk(req)) return sendJson(res, 403, { ok: false, error: "口令不正确" });
    return readJsonBody(req, (body) => {
      if (!body) return sendJson(res, 400, { ok: false, error: "格式错误" });
      if (body.__tooBig) return sendJson(res, 413, { ok: false, error: "内容过大" });
      if (body.__bad) return sendJson(res, 400, { ok: false, error: "格式错误" });
      const r = unregisterJavaRoom(body.code);
      return sendJson(res, r.ok ? 200 : 400, r);
    });
  }
  return sendJson(res, 404, { ok: false, error: "not found" });
}

/* ---------- 门面模式：HTTP 业务请求透明转发到权威机 ----------
 * 只转发 /api/* 与 /qr；游戏静态资源（assets/ 等）仍由门面机本地提供，
 * 这样页面能从门面域名正常打开，但所有数据读写都落到权威机。 */
function proxyHttp(req, res) {
  let target;
  try { target = new URL(req.url, UPSTREAM); }
  catch { res.writeHead(502); res.end("bad upstream"); return; }
  const lib = target.protocol === "https:" ? require("https") : require("http");
  const headers = {};
  for (const k in req.headers) {
    if (Object.prototype.hasOwnProperty.call(req.headers, k)) headers[k] = req.headers[k];
  }
  // host 头写权威域名（HTTPS SNI / 虚拟主机正确）；原始门面域名放 x-forwarded-host，
  // 让权威机 publicBase() 生成的邀请/relay 链接指向玩家实际进来的那个门。
  const origHost = String(req.headers.host || "");
  headers.host = target.host;
  if (origHost) headers["x-forwarded-host"] = origHost;
  headers["x-forwarded-proto"] = "https";
  let up;
  try {
    up = lib.request({
      hostname: target.hostname,
      port: target.port || undefined,
      method: req.method,
      path: target.pathname + target.search,
      headers,
      timeout: 30000,
    }, (ur) => {
      const out = {};
      for (const k in ur.headers) {
        if (k === "transfer-encoding" || k === "connection") continue; // 让 Node 自己管分块
        out[k] = ur.headers[k];
      }
      try { res.writeHead(ur.statusCode || 502, out); } catch (e) {}
      ur.pipe(res);
    });
  } catch (e) { res.writeHead(502); res.end("upstream error"); return; }
  up.on("timeout", () => up.destroy(new Error("上游超时")));
  up.on("error", (e) => {
    try {
      if (!res.headersSent) {
        res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: "上游服务器不可用" }));
      } else { res.end(); }
    } catch (_) {}
  });
  req.pipe(up); // POST body（限长由权威机负责，门面只搬运）
}

/* ---------- 门面模式：WebSocket 透明转发 ----------
 * 门面机本地接受客户端升级（wss.handleUpgrade），同时以客户端身份连权威机同路径，
 * 两条 WS 之间双向搬运消息；binary 世界帧不解析、Buffer 原样透传。
 * 每个客户端一条独立上游连接，不复用、不改 gid，权威机统一分配，故无需映射。 */
function proxyWs(req, socket, head) {
  let upUrl, wsUrl;
  try {
    upUrl = new URL(req.url, UPSTREAM);
    wsUrl = (upUrl.protocol === "https:" ? "wss:" : "ws:") + "//" + upUrl.host + upUrl.pathname + upUrl.search;
  } catch { socket.destroy(); return; }

  const headers = {};
  if (req.headers["x-token"]) headers["x-token"] = req.headers["x-token"];
  if (req.headers["x-room-token"]) headers["x-room-token"] = req.headers["x-room-token"];
  if (req.headers.host) headers["host"] = upUrl.host;
  // 让权威机的 publicBase() 看到玩家进来的门面域名
  headers["x-forwarded-host"] = String(req.headers.host || "");
  headers["x-forwarded-proto"] = "https";

  let upWs;
  try { upWs = new WebSocket(wsUrl, { headers, handshakeTimeout: 15000 }); }
  catch { socket.destroy(); return; }

  let client = null, closed = false;
  const queue = []; // 上游尚未就绪时，先缓存客户端发来的帧，连上后补发
  function shutdown(code, reason) {
    if (closed) return;
    closed = true;
    queue.length = 0;
    try { if (client) client.close(code || 1000, String(reason || "").slice(0, 100)); } catch (_) {}
    try { upWs.close(); } catch (_) {}
  }
  // 客户端 → 上游：上游未 open 时入队，就绪后补发（不能丢弃早期 world 帧）
  function sendUp(data, isBinary) {
    if (closed) return;
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    if (upWs.readyState === 1) {
      try { upWs.send(buf, { binary: isBinary }); }
      catch (e) { shutdown(1011, "转发到上游失败"); }
    } else if (queue.length < 4096) {
      queue.push({ b: buf, bin: isBinary });
    }
  }
  upWs.on("open", () => {
    for (const item of queue) { try { upWs.send(item.b, { binary: item.bin }); } catch (_) {} }
    queue.length = 0;
  });
  // 上游 → 客户端
  upWs.on("message", (data, isBinary) => {
    if (closed || !client || client.readyState !== 1) return;
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    try { client.send(buf, { binary: isBinary }); }
    catch (e) { shutdown(1011, "转发到客户端失败"); }
  });
  upWs.on("close", (c, r) => shutdown(c || 1000, r));
  upWs.on("error", () => shutdown(1011, "上游 WS 异常"));

  // 本地接受客户端
  try {
    wss.handleUpgrade(req, socket, head, (ws) => {
      client = ws;
      if (closed) { try { ws.close(1011, "上游不可用"); } catch (_) {} return; }
      ws.on("message", (data, isBinary) => sendUp(data, isBinary));
      ws.on("close", (c, r) => shutdown(c || 1000, r));
      ws.on("error", () => shutdown(1011, "客户端 WS 异常"));
    });
  } catch (e) {
    try { upWs.close(); } catch (_) {}
    try { socket.destroy(); } catch (_) {}
  }
}

/* ---------- 静态文件 ---------- */
/* 控制台性能面板用的请求统计（进程启动以来累计） */
let reqCount = 0, reqMsSum = 0, reqMsN = 0;

function serveStatic(req, res) {
  /* 反套用：非本游戏域名（他人域名反代）直接拒绝 */
  if (!fyHostAllowed(req)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("403 该服务器仅供《方域纪元》使用，禁止通过其他域名反代访问");
    return;
  }
  const _fyBadOrigin = !fyOriginAllowed(req);
  /*__FY_TOY_CORS__*/
  /* B站 Toy 接入：Toy 页面把业务 API 重写到本站后，浏览器会先发 CORS 预检。
     fetch 不带 credentials（账号 token 走 x-token 请求头而非 Cookie），
     故 Allow-Origin 用 * 是安全的。OPTIONS 直接 204，不进入任何业务分支。
     这些头是纯附加：setHeader 设置的头在后续 writeHead 时会被合并保留。 */
  try {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-token, x-room-token");
    res.setHeader("Access-Control-Max-Age", "600");
    if (req.method === "OPTIONS") {
      if (_fyBadOrigin) { res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" }); res.end("origin not allowed"); return; }
      res.writeHead(204); res.end(); return;
    }
  } catch (_) {}
  try {
    reqCount++;
    const _t0 = process.hrtime.bigint();
    res.on("finish", function () {
      reqMsSum += Number(process.hrtime.bigint() - _t0) / 1e6;
      reqMsN++;
    });
  } catch (e) {}
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://x").pathname);
  } catch {
    res.writeHead(400); res.end("bad request"); return;
  }
  // 门面模式：所有业务 HTTP 请求转发到权威机；静态资源继续本地提供
  if (_fyBadOrigin && (pathname.startsWith("/api/") || pathname === "/qr")) {
    res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, error: "来源不被允许：该服务器仅供《方域纪元》使用" }));
    return;
  }
  if (UPSTREAM && (pathname.startsWith("/api/") || pathname === "/qr")) return proxyHttp(req, res);
  // 社区功能：音乐 / 模组广场 / 反馈 / 皮肤代理（独立权威机本地处理）
  if (community && typeof community.handle === "function") {
    try { if (community.handle(req, res, new URL(req.url, "http://x"))) return; }
    catch (e) { console.error("[community] 处理异常:", e.message); }
  }
  /* 云存档：账号级云端备份（跨设备同账号），按等级解锁槽位 */
  if (pathname.startsWith("/api/cloud-save")) {
    try { return cloudsave.handle(req, res, new URL(req.url, "http://x")); }
    catch (e) { console.error("[cloudsave] 处理异常:", e.stack || e); res.writeHead(500, { "Content-Type": "application/json" }); res.end(JSON.stringify({ ok: false, error: "服务器内部错误" })); return; }
  }
  if (pathname.startsWith("/api/forum")) {
    try { return forum.handle(req, res, new URL(req.url, "http://x")); }
    catch { res.writeHead(500); res.end("forum error"); return; }
  }
  /*__FY_COMMUNITY_SRV_ROUTE__ 签到 / 装饰 / 更新日志同源路由 */
  if (pathname.startsWith("/api/event") || pathname.startsWith("/api/checkin") ||
      pathname.startsWith("/api/cosmetics") || pathname.startsWith("/api/changelog")) {
    try { return account.handle(req, res, new URL(req.url, "http://x")); }
    catch { res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: false, error: "服务器内部错误" })); return; }
  }
  if (pathname.startsWith("/api/admin")) {
    try { return account.handle(req, res, new URL(req.url, "http://x")); }
    catch { res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: false, error: "服务器内部错误" })); return; }
  }
  if (pathname.startsWith("/api/account") || pathname.startsWith("/api/friends") || pathname.startsWith("/api/toy")) {
    try { return account.handle(req, res, new URL(req.url, "http://x")); }
    catch { res.writeHead(500, { "Content-Type": "application/json" }); res.end(JSON.stringify({ ok: false, error: "服务器内部错误" })); return; }
  }
  if (pathname === "/api/rooms" || pathname.startsWith("/api/rooms/")) {
    try { return handleRoomsApi(req, res, pathname); }
    catch { res.writeHead(500, { "Content-Type": "application/json" }); res.end(JSON.stringify({ ok: false, error: "服务器内部错误" })); return; }
  }
  if (pathname === "/api/gate/status") {
    gateHealth().then((h) => sendJson(res, 200, { ok: !!h.ok, engine: h }))
      .catch((e) => sendJson(res, 200, { ok: false, error: e.message }));
    return;
  }
  if (pathname === "/api/gate/open" && req.method === "POST") {
    readJsonBody(req, (body) => {
      const code = String((body && body.code) || "").trim().toUpperCase();
      if (!/^[A-Z0-9]{4,16}$/.test(code)) return sendJson(res, 400, { ok: false, error: "房间码无效" });
      const payload = Buffer.from(JSON.stringify({ code }));
      const r = http.request({
        hostname: "127.0.0.1", port: Number(process.env.GATE_CTRL_PORT) || 8766,
        path: "/gate/open", method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": payload.length },
        timeout: 25000,
      }, (up) => {
        let buf = "";
        up.setEncoding("utf8");
        up.on("data", (c) => { buf += c; });
        up.on("end", () => { res.writeHead(up.statusCode || 500, { "Content-Type": "application/json" }); res.end(buf || "{}"); });
      });
      r.on("error", (e) => sendJson(res, 503, { ok: false, error: "门面引擎不可用：" + e.message }));
      r.on("timeout", () => r.destroy(new Error("门面引擎超时")));
      r.write(payload);
      r.end();
    });
    return;
  }
  // 邀请二维码：把任意文本（通常是本站的 ?room=CODE 入房链接）编码成 PNG。
  // 仅本服务自用，限制长度、不做重定向，避免被当成开放短链/钓鱼服务。
  /* AI 技能包下载：文件放在 game/ 之外，避免被打进 Toy 包（平台白名单不含 zip） */
  if (pathname === "/download/fangyu-ai-skills-2.0.zip") {
    fs.readFile(path.join(__dirname, "downloads", "fangyu-ai-skills-2.0.zip"), (e, buf) => {
      if (e) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); res.end("404 技能包文件不存在"); return; }
      res.writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Length": buf.length,
        "Content-Disposition": "attachment; filename=\"fangyu-ai-skills-2.0.zip\"; filename*=UTF-8''%E6%96%B9%E5%9F%9F%E7%BA%AA%E5%85%83-%E6%8A%80%E8%83%BD%E5%8C%852.0.zip",
        "Cache-Control": "public, max-age=3600"
      });
      res.end(buf);
    });
    return;
  }
  if (pathname === "/qr") {
    const u = new URL(req.url, "http://x");
    const text = (u.searchParams.get("text") || "").slice(0, 2000);
    let size = parseInt(u.searchParams.get("size") || "256", 10);
    if (!Number.isFinite(size)) size = 256;
    size = Math.max(64, Math.min(1024, size));
    if (!text) { res.writeHead(400); res.end("bad qr"); return; }
    QRCode.toBuffer(text, { type: "png", width: size, margin: 2, errorCorrectionLevel: "M" })
      .then((buf) => {
        res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "public, max-age=300" });
        res.end(buf);
      })
      .catch(() => { res.writeHead(500); res.end("qr error"); });
    return;
  }
  if (pathname === "/" || pathname.endsWith("/")) pathname += "index.html";
  const file = path.normalize(path.join(ROOT, pathname));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end("forbidden"); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      // SPA 回退
      const idx = path.join(ROOT, "index.html");
      fs.readFile(idx, (e2, html) => {
        if (e2) { res.writeHead(404); res.end("not found"); return; }
        sendFile(req, res, idx, html, "text/html; charset=utf-8", false, 0);
      });
      return;
    }
    fs.readFile(file, (e3, data) => {
      if (e3) { res.writeHead(404); res.end("not found"); return; }
      sendFile(req, res, file, data, MIME[path.extname(file).toLowerCase()] || "application/octet-stream", file.includes(`${path.sep}assets${path.sep}`), st.mtimeMs);
    });
  });
}
function sendFile(req, res, file, data, type, immutable, mtimeMs) {
  const headers = { "Content-Type": type };
  const ext = path.extname(file).toLowerCase();
  // JS/CSS 会被原地更新（文件名哈希不变），必须每次校验；字体/图片可长期缓存
  const revalidate = !immutable || ext === ".js" || ext === ".css" || ext === ".html";
  const etag = '"' + data.length.toString(16) + "-" + Math.floor(mtimeMs || 0).toString(16) + '"';
  headers["ETag"] = etag;
  if (mtimeMs) headers["Last-Modified"] = new Date(mtimeMs).toUTCString();
  headers["Cache-Control"] = revalidate ? "no-cache" : "public, max-age=31536000, immutable";
  /* 明确允许同源页面使用麦克风：默认策略就是 self，但显式声明可避免被反代/网关加上的
     Permissions-Policy: microphone=() 覆盖，导致 getUserMedia 直接 NotAllowedError。 */
  headers["Permissions-Policy"] = 'microphone=(self), camera=(), geolocation=(self)';
  /* 禁止第三方站点 iframe 套壳；默认放行本域与 B站 Toy 容器，
     自建可用 FY_FRAME_ANCESTORS 覆盖（见文件头部说明） */
  if (/^text\/html/i.test(type)) {
    headers["Content-Security-Policy"] = "frame-ancestors " + FY_FRAME_ANCESTORS;
  }
  if (revalidate && req.headers["if-none-match"] === etag) { res.writeHead(304, headers); res.end(); return; }
  const accept = String(req.headers["accept-encoding"] || "");
  const compressible = /^(text\/|application\/(json|javascript)|image\/svg|font\/(ttf|otf))/i.test(type) && data.length > 512;
  if (compressible && accept.includes("gzip")) {
    headers["Content-Encoding"] = "gzip";
    headers["Vary"] = "Accept-Encoding";
    zlib.gzip(data, (e, gz) => {
      if (e) { res.writeHead(200, headers); res.end(data); return; }
      headers["Content-Length"] = gz.length;
      res.writeHead(200, headers);
      res.end(gz);
    });
    return;
  }
  headers["Content-Length"] = data.length;
  res.writeHead(200, headers);
  res.end(data);
}

/* 把广播 / 在线人数能力注入账号模块；管理接口只认作者 token */
account.setHooks({
  broadcast: function (msg) { broadcastRadio(msg); },
  onlineCount: function () { return radioClients.size; },
  /* 控制台「服务器性能」用的运行时指标 */
  perf: function () {
    return {
      rooms: rooms.size,
      ws: wss.clients.size,
      radio: radioClients.size,
      reqCount: reqCount,
      avgMs: reqMsN ? reqMsSum / reqMsN : 0,
    };
  },
});
const server = http.createServer(serveStatic);

/* ---------- 服务器端 Java 门面（一键联机） ----------
 * 门面本来要跑在玩家电脑上（Node + minecraft-protocol），手机根本跑不了。
 * 这里把它作为独立子进程常驻在服务器，崩溃不牵连主服务；
 * 玩家客户端通过 /__gate 的 WebSocket 隧道把 MC 字节流送进来。
 */
const gateWss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024, perMessageDeflate: false });
let gateProc = null;

function startGateRunner() {
  if (gateProc && !gateProc.killed) return;
  const script = path.join(__dirname, "bridge", "gate-runner.js");
  if (!fs.existsSync(script)) {
    console.log("[gate] 未找到门面引擎，跳过启动");
    return;
  }
  gateProc = spawn(process.execPath, [script], {
    cwd: path.join(__dirname, "bridge"),
    env: { ...process.env, PORT: String(PORT), GATE_CTRL_PORT: process.env.GATE_CTRL_PORT || "8766" },
    stdio: "inherit",
  });
  gateProc.on("exit", (code, sig) => {
    console.log(`[gate] 门面引擎退出 code=${code} sig=${sig}，5 秒后重启`);
    gateProc = null;
    setTimeout(() => { if (!shuttingDown) startGateRunner(); }, 5000).unref?.();
  });
}

let shuttingDown = false;
process.on("SIGTERM", () => { shuttingDown = true; });
process.on("SIGINT", () => { shuttingDown = true; });

server.on("upgrade", (req, socket, head) => {
  /* 反套用：WebSocket 同样只认本域与 B站 Toy（/__gate 的 Java 客户端无 Origin，放行） */
  if (!fyHostAllowed(req) || !fyOriginAllowed(req)) { socket.destroy(); return; }
  let pathname = req.url || "";
  const qi = pathname.indexOf("?");
  if (qi >= 0) pathname = pathname.slice(0, qi);

  if (pathname === "/__gate") {
    const q = new URL(req.url || "/", "http://x").searchParams;
    const code = (q.get("code") || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{4,16}$/.test(code)) { socket.destroy(); return; }
    gateWss.handleUpgrade(req, socket, head, (ws) => {
      attachGateTunnel(ws, code).catch((e) => {
        console.log("[gate] 隧道异常:", e.message);
        try { ws.close(1011, "tunnel error"); } catch {}
      });
    });
    return;
  }

  // 门面模式：联机/语音 WS 转发到权威机；/__gate（Java 端门面）保持本地
  if (UPSTREAM && (pathname === "/__mp" || pathname === "/__voice")) return proxyWs(req, socket, head);

  // 房间同听音乐中继（本地社区功能）
  if (community && typeof community.isMusicPath === "function" && community.isMusicPath(pathname)) {
    return community.handleMusicUpgrade(req, socket, head);
  }

  if (pathname !== "/__mp" && pathname !== "/__voice") { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
});
/* 同一份服务既可以直接 `node server.js` 启动，也可以被 .debug_server.js /
   Electron 主进程 require 后调用 start(port)。只有直接运行时才自动监听。 */
function start(port) {
  const p = Number(port) || PORT;
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(p, "0.0.0.0", () => {
      server.removeListener("error", reject);
      console.log("blockworld lan relay listening on " + p);
      startGateRunner();
      resolve(p);
    });
  });
}
module.exports = { start: start, server: server, gateHealth: gateHealth };
if (require.main === module) {
  start(PORT).catch((e) => { console.error("listen failed:", e); process.exit(1); });
}
