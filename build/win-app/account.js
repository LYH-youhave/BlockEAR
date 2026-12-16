"use strict";
/* 方域纪元 · 账号 / 好友 / 邀请（服务端）
 * - 账号：用户名 + 密码（scrypt 哈希），注册即分配 6 位编号；登录发 token（内存会话）
 * - 好友：双向关系；按编号（精确）或用户名（精确）添加；搜索支持用户名子串 + 编号
 * - 聊天：好友一对一聊天，服务端存储（每对上限 200 条），在线方经 WS 实时送达
 * - 邀请：开房方邀请在线好友；WS 实时弹窗 + 聊天记录双通道；好友可接受/拒绝
 * - 在线状态：role=friend 的 WS 连接即在线
 * 数据落盘：DATA_DIR/accounts.json（防抖写入 + 原子替换）
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DATA_DIR = process.env.FANGYU_DATA_DIR || path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "accounts.json");
const MAX_CHAT_PER_PAIR = 200;
const MAX_TEXT = 500;
const AUTH_WINDOW_MS = 10000;
const AUTH_MAX = 30; // 每 IP 每窗口 auth 请求上限
const CHAT_MAX_PER_10S = 12;

/* ---------- 作者管理员（唯一判据：账号编号白名单） ----------
 * 用户名不参与判定——只有白名单里的编号是作者/管理员账号，其他任何账号
 * （包括名字里带"作者"的）都不是。所有管理接口都在这里用 token 复核，
 * 前端 localStorage 伪造无效。
 *   109972 = 站点作者；889697 = 管理；632068 = 作者管理员（用户指定）；
 *   208556 = 作者管理员（用户指定的朋友） */
const AUTHOR_CODES = ["109972", "889697", "632068", "208556"];
const AUTHOR_CODE = AUTHOR_CODES[0];
/*__FY_COMMUNITY_SRV__ 签到 / 装饰目录：奖励与帽子由服务端下发，前端不硬编码顺序 */
const BJ_OFFSET = 8 * 3600e3;                 // 北京时间 UTC+8
const HAT_CATALOG = [
  { id: "hat:straw",  name: "苔岩兜帽", kind: "hat" },
  { id: "hat:tophat", name: "紫檀礼冠", kind: "hat" },
  { id: "hat:cap",    name: "晶目护额", kind: "hat" },
  { id: "hat:beanie", name: "绒雪角帽", kind: "hat" },
  { id: "hat:witch",  name: "星穹罗盘", kind: "hat" },
  { id: "hat:halo",   name: "晶轨环",   kind: "hat" },
  { id: "hat:crown",  name: "界碑之冠", kind: "hat" },
  { id: "hat:tide",   name: "潮汐贝冠", kind: "hat" },
  { id: "hat:ember",  name: "赤焰角盔", kind: "hat" },
  { id: "hat:veil",   name: "星纱兜帽", kind: "hat" },
  { id: "hat:bloom",  name: "苔晶花环", kind: "hat" }
];
/* 签到奖励固定为前 7 顶：七日签到结构与奖励顺序保持稳定 */
const CHECKIN_REWARDS = HAT_CATALOG.slice(0, 7).map(function (h) { return h.id; });
/* 后 4 顶为登录即赠基础款：所有登录账号自动拥有、随时可穿戴 */
const GIFT_HATS = HAT_CATALOG.slice(7).map(function (h) { return h.id; });
const CHECKIN_EVENT = {
  id: "fangyu-checkin-v1", title: "探险签到",
  desc: "每天随机一处群系营地，连续七日走完这条探险路线",
  days: CHECKIN_REWARDS.length,
  rewards: CHECKIN_REWARDS,
  rewardNames: HAT_CATALOG.slice(0, 7).map(function (h) { return h.name; })
};
const hooks = { broadcast: null, onlineCount: null };
const lastBeat = new Map(); // id -> 上次心跳时间戳（仅内存，不落盘）
function setHooks(h) { if (h && typeof h === "object") Object.assign(hooks, h); }
function isAuthor(a) { return !!a && AUTHOR_CODES.indexOf(String(a.code)) >= 0; }

/* ---------- 账号等级 / 云存档槽位 ----------
 * 等级按「累计游玩时长」计算（心跳每 30s 累加，服务端权威，前端伪造无效）。
 * 曲线：1 级 0h，2 级 0.5h，3 级 2h，4 级 4.5h，5 级 8h，
 *       6 级 12.5h，7 级 18h，8 级 24.5h，9 级 32h，10 级 40.5h
 * 云存档槽位：1 级 4 格；3 级 5 格；5 级 7 格；8 级 8 格；10 级 10 格。
 * 作者/管理员账号直接按 10 级满配处理。 */
const LEVEL_HOURS = [0, 0.5, 2, 4.5, 8, 12.5, 18, 24.5, 32, 40.5];
const MAX_LEVEL = LEVEL_HOURS.length;
function levelOf(a) {
  if (!a) return 1;
  if (isAuthor(a)) return MAX_LEVEL;
  const h = (Number(a.playSeconds) || 0) / 3600;
  let lv = 1;
  for (let i = 1; i < LEVEL_HOURS.length; i++) if (h + 1e-9 >= LEVEL_HOURS[i]) lv = i + 1;
  return lv;
}
function cloudSlotsOf(a) {
  const lv = levelOf(a);
  if (lv >= 10) return 10;
  if (lv >= 8) return 8;
  if (lv >= 5) return 7;
  if (lv >= 3) return 5;
  return 4;
}

/* ---------- 数据 ---------- */
let db = { v: 1, accounts: [], friendships: [], chats: [], sessions: [] };
const byId = new Map();      // id -> account
const byName = new Map();    // lower(username) -> id
const byCode = new Map();    // "123456" -> id

/* ---------- 账号名唯一 ----------
 * 一个名字只能对应一个账号：注册、B站 一键建号都先查这张表。
 * 保留名用于防冒充（作者/管理员/官方等），任何人都不能占用；
 * 大小写与全角空格在比较前统一（中文没有大小写，英文按 lower 判）。 */
const RESERVED_NAMES = ["作者", "管理员", "官方", "系统", "客服", "admin", "administrator", "gm", "system", "root"];
function normName(v) { return String(v || "").normalize("NFKC").trim().toLowerCase(); }
function nameReserved(lower) { return RESERVED_NAMES.indexOf(normName(lower)) >= 0; }
function nameTaken(lower) { return byName.has(normName(lower)); }
const byToken = new Map();   // token -> id
const presence = new Map();  // id -> Set<ws>
const pairKey = (a, b) => (a < b ? a + "|" + b : b + "|" + a);
const chatKey = pairKey;

function load() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const j = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
      if (j && Array.isArray(j.accounts)) db = j;
    }
  } catch (e) { /* 损坏则重建 */ }
  if (!Array.isArray(db.sessions)) db.sessions = [];
  if (!Array.isArray(db.requests)) db.requests = [];
  for (const a of db.accounts) {
    byId.set(a.id, a);
    byName.set(a.lower, a.id);
    byCode.set(a.code, a.id);
  }
  for (const s of db.sessions) {
    if (s && s.token && byId.has(s.id)) byToken.set(s.token, s.id);
  }
}
let saveTimer = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = DATA_FILE + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(db));
      fs.renameSync(tmp, DATA_FILE);
    } catch (e) { /* 磁盘不可写时仅内存 */ }
  }, 400);
}
load();

/* ---------- 工具 ---------- */
function hashPass(pass, salt) {
  return crypto.scryptSync(String(pass), salt, 64).toString("hex");
}
function newId() {
  for (;;) {
    const id = crypto.randomBytes(6).toString("hex");
    if (!byId.has(id)) return id;
  }
}
function genCode() {
  for (;;) {
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
    if (!byCode.has(code)) return code;
  }
}
function publicAccount(a) {
  return { id: a.id, username: a.username, code: a.code, createdAt: a.createdAt,
           isAuthor: isAuthor(a), owned: ownedOf(a), look: lookOf(a), ownsAll: isAuthor(a),
           level: levelOf(a), playSeconds: Math.floor(Number(a.playSeconds) || 0),
           cloudSlots: cloudSlotsOf(a),
           levelHours: LEVEL_HOURS.slice(),
           nextLevelHours: levelOf(a) < MAX_LEVEL ? LEVEL_HOURS[levelOf(a)] : null,
           /* B站端：头像与绑定态（openId 不外泄，仅给当前客户端自己的绑定信息） */
           avatar: a.toyAvatar || null,
           toy: a.toyOpenId ? { nick: a.toyNick || "", since: a.toySince || 0 } : null };
}
function friendsOf(id) {
  const out = [];
  for (const f of db.friendships) {
    if (f.a === id) out.push(f.b);
    else if (f.b === id) out.push(f.a);
  }
  return out;
}
function isFriend(a, b) {
  return db.friendships.some((f) => (f.a === a && f.b === b) || (f.a === b && f.b === a));
}
function chatOf(a, b) {
  const k = chatKey(a, b);
  return db.chats.filter((m) => chatKey(m.a, m.b) === k).sort((x, y) => x.ts - y.ts || x.id - y.id);
}
function pushChat(a, b, from, text, extra) {
  const m = { id: Date.now() + "" + crypto.randomInt(0, 1000), a, b, from, text: String(text).slice(0, MAX_TEXT), ts: Date.now() };
  if (extra) Object.assign(m, extra);
  db.chats.push(m);
  // 裁剪该 pair 的旧消息
  const k = chatKey(a, b);
  const mine = db.chats.filter((x) => chatKey(x.a, x.b) === k);
  if (mine.length > MAX_CHAT_PER_PAIR) {
    const drop = new Set(mine.slice(0, mine.length - MAX_CHAT_PER_PAIR).map((x) => x.id));
    db.chats = db.chats.filter((x) => !drop.has(x.id));
  }
  save();
  return m;
}
function onlineIds() {
  const s = new Set();
  for (const [id, set] of presence) if (set.size > 0) s.add(id);
  return s;
}
function sendTo(ws, obj) {
  try { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); } catch {}
}
function deliver(id, obj) {
  const set = presence.get(id);
  if (set) for (const ws of set) sendTo(ws, obj);
}

/* ---------- 限流 ---------- */
const authRl = new Map(); // ip -> {start,count}
const chatRl = new Map();
function limited(map, ip, max) {
  const now = Date.now();
  let r = map.get(ip);
  if (!r || now - r.start > (map === authRl ? AUTH_WINDOW_MS : 10000)) {
    r = { start: now, count: 0 };
    map.set(ip, r);
  }
  if (++r.count > max) return true;
  return false;
}

/* ---------- 账号 ---------- */
const NAME_RE = /^[\w\u4e00-\u9fa5.-]{2,16}$/; // 中英文/数字/下划线/点/连字符
function register(body, ip) {
  if (limited(authRl, ip, AUTH_MAX)) return { status: 429, json: { ok: false, error: "操作过于频繁，请稍后再试" } };
  const username = String(body.username || "").trim();
  const pass = String(body.password || "");
  if (!NAME_RE.test(username)) return { status: 400, json: { ok: false, error: "用户名需 2-16 位中英文、数字、_ . -" } };
  if (pass.length < 4 || pass.length > 64) return { status: 400, json: { ok: false, error: "密码需 4-64 位" } };
  const lower = normName(username);
  if (!lower) return { status: 400, json: { ok: false, error: "用户名不能为空" } };
  if (nameReserved(lower)) return { status: 403, json: { ok: false, error: "该用户名为保留名，请换一个" } };
  if (nameTaken(lower)) return { status: 409, json: { ok: false, error: "用户名已被注册" } };
  const salt = crypto.randomBytes(16).toString("hex");
  const acc = {
    id: newId(), username, lower, salt,
    hash: hashPass(pass, salt),
    code: genCode(),
    createdAt: Date.now(),
  };
  db.accounts.push(acc);
  byId.set(acc.id, acc);
  byName.set(lower, acc.id);
  byCode.set(acc.code, acc.id);
  save();
  const token = crypto.randomBytes(24).toString("hex");
  byToken.set(token, acc.id);
  addSession(token, acc.id);
  return { json: { ok: true, token, account: publicAccount(acc) } };
}
function login(body, ip) {
  if (limited(authRl, ip, AUTH_MAX)) return { status: 429, json: { ok: false, error: "操作过于频繁，请稍后再试" } };
  const username = String(body.username || "").trim();
  const pass = String(body.password || "");
  const acc = byId.get(byName.get(normName(username)) || "");
  if (!acc) return { status: 401, json: { ok: false, error: "用户名或密码错误" } };
  const hash = hashPass(pass, acc.salt);
  const a = Buffer.from(hash, "hex"), b = Buffer.from(acc.hash, "hex");
  var okPass = a.length === b.length && crypto.timingSafeEqual(a, b);
  /*__FY_TOY_CODE_PASS__ B站账号没设密码时，专属编号就是初始密码（网页端凭此登录并提示改密码）。
     一旦设过自己的密码(passChanged)则编号不再能登录。 */
  var viaToyCode = false;
  if (!okPass && acc.toyOpenId && !acc.passChanged && pass && pass === String(acc.code)) {
    okPass = true; viaToyCode = true;
  }
  if (!okPass) return { status: 401, json: { ok: false, error: "用户名或密码错误" } };
  const token = crypto.randomBytes(24).toString("hex");
  byToken.set(token, acc.id);
  addSession(token, acc.id);
  return { json: { ok: true, token, account: publicAccount(acc), viaToyCode: viaToyCode } };
}
/*__FY_TOY_SETPASS__*/
function setPassword(body, ip) {
  if (limited(authRl, ip, AUTH_MAX)) return { status: 429, json: { ok: false, error: "操作过于频繁，请稍后再试" } };
  const acc = auth(String(body.token || ""));
  if (!acc) return { status: 401, json: { ok: false, error: "请先登录后再绑定" } };
  const pass = String(body.password || "");
  if (pass.length < 4 || pass.length > 64) return { status: 400, json: { ok: false, error: "密码需 4-64 位" } };
  /* 用户名：留空则沿用当前用户名（B站账号已有合法用户名）；填了则做唯一性/保留名校验 */
  let username = String(body.username || "").trim();
  if (username) {
    if (!NAME_RE.test(username)) return { status: 400, json: { ok: false, error: "用户名需 2-16 位中英文、数字、_ . -" } };
    const lower = normName(username);
    if (nameReserved(lower)) return { status: 403, json: { ok: false, error: "该用户名为保留名，请换一个" } };
    if (lower !== acc.lower && nameTaken(lower)) return { status: 409, json: { ok: false, error: "用户名已被注册" } };
    byName.delete(acc.lower);
    acc.username = username; acc.lower = lower; byName.set(lower, acc.id);
  }
  /* 重设盐与哈希：之后即可在网页端用用户名+密码登录（原随机密码失效） */
  const salt = crypto.randomBytes(16).toString("hex");
  acc.salt = salt; acc.hash = hashPass(pass, salt);
  /*__FY_TOY_CODE_PASS__ 设过密码后，编号不再作为初始密码 */
  acc.passChanged = true;
  save();
  return { json: { ok: true, account: publicAccount(acc),
                   note: "已设置用户名密码，可在网页端用此账号登录" } };
}
function addSession(token, id) {
  if (!Array.isArray(db.sessions)) db.sessions = [];
  db.sessions.push({ token: token, id: id, ts: Date.now() });
  if (db.sessions.length > 200) db.sessions.splice(0, db.sessions.length - 200);
  save();
}
function logout(token) {
  const t = String(token || "");
  byToken.delete(t);
  if (Array.isArray(db.sessions)) {
    const i = db.sessions.findIndex((s) => s && s.token === t);
    if (i >= 0) { db.sessions.splice(i, 1); save(); }
  }
  return { json: { ok: true } };
}
function auth(token) {
  const id = byToken.get(String(token || ""));
  return id ? byId.get(id) : null;
}
function me(token) {
  const acc = auth(token);
  if (!acc) return { status: 401, json: { ok: false, error: "未登录" } };
  const online = onlineIds();
  const friends = friendsOf(acc.id).map((fid) => {
    const f = byId.get(fid);
    if (!f) return null;
    const last = chatOf(acc.id, fid).slice(-1)[0];
    return {
      id: f.id, username: f.username, code: f.code,
      online: online.has(f.id),
      lastChat: last ? { from: last.from, text: last.text, ts: last.ts } : null,
    };
  }).filter(Boolean);
  friends.sort((x, y) => (y.online ? 1 : 0) - (x.online ? 1 : 0));
  return { json: { ok: true, account: publicAccount(acc), friends } };
}

/* ---------- 好友 ---------- */
function resolveUser(q) {
  q = String(q || "").trim();
  if (!q) return null;
  if (/^\d{6}$/.test(q)) {
    const id = byCode.get(q);
    return id ? byId.get(id) : null;
  }
  return byId.get(byName.get(normName(q)) || "") || null;
}
function addFriend(token, body) {
  const acc = auth(token);
  if (!acc) return { status: 401, json: { ok: false, error: "未登录" } };
  const target = resolveUser(body.query);
  if (!target) return { status: 404, json: { ok: false, error: "未找到该编号或用户名的用户" } };
  if (target.id === acc.id) return { status: 400, json: { ok: false, error: "不能添加自己为好友" } };
  if (isFriend(acc.id, target.id)) return { status: 409, json: { ok: false, error: "已经是好友了" } };
  db.friendships.push({ a: acc.id, b: target.id, since: Date.now() });
  save();
  // 让对方的好友列表实时刷新
  deliver(target.id, { t: "friend-added", by: publicAccount(acc) });
  return { json: { ok: true, friend: publicAccount(target) } };
}
/**
 * 发起好友申请（需对方同意）。
 *
 * 与 addFriend 的区别：addFriend 直接建立双向关系（网页端沿用该语义），
 * 本接口走「申请 → 对方确认」流程，Java 端使用它，
 * 以便对方能弹出申请确认框（见 FriendRequestPopup）。
 */
function friendRequest(token, body) {
  const acc = auth(token);
  if (!acc) return { status: 401, json: { ok: false, error: "未登录" } };
  const target = resolveUser(body.query);
  if (!target) return { status: 404, json: { ok: false, error: "未找到该编号或用户名的用户" } };
  if (target.id === acc.id) return { status: 400, json: { ok: false, error: "不能添加自己为好友" } };
  if (isFriend(acc.id, target.id)) return { status: 409, json: { ok: false, error: "已经是好友了" } };
  if (!Array.isArray(db.requests)) db.requests = [];
  // 已有待处理申请则不重复发
  if (db.requests.some((r) => r.from === acc.id && r.to === target.id)) {
    return { status: 409, json: { ok: false, error: "已发送过申请，等待对方确认" } };
  }
  const req = { id: "req_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
                from: acc.id, to: target.id, ts: Date.now() };
  db.requests.push(req);
  // 只保留最近的申请，避免无限增长
  if (db.requests.length > 200) db.requests.splice(0, db.requests.length - 200);
  save();
  // 实时弹窗通道：对方立刻收到申请
  deliver(target.id, { t: "friend-request", from: acc.id, fromName: acc.username, msgId: req.id });
  return { json: { ok: true, msgId: req.id } };
}

/**
 * 回应好友申请：同意则建立好友关系，拒绝则丢弃。
 */
function friendRequestReply(token, body) {
  const acc = auth(token);
  if (!acc) return { status: 401, json: { ok: false, error: "未登录" } };
  const msgId = String(body.msgId || "");
  const accept = !!body.accept;
  if (!Array.isArray(db.requests)) db.requests = [];
  const idx = db.requests.findIndex((r) => r.id === msgId && r.to === acc.id);
  if (idx < 0) return { status: 404, json: { ok: false, error: "申请不存在或已处理" } };
  const req = db.requests.splice(idx, 1)[0];
  const from = byId.get(req.from);
  if (accept && from && !isFriend(acc.id, from.id)) {
    db.friendships.push({ a: acc.id, b: from.id, since: Date.now() });
    // 双方好友列表都刷新
    deliver(from.id, { t: "friend-added", by: publicAccount(acc) });
    deliver(acc.id, { t: "friend-added", by: publicAccount(from) });
  }
  save();
  // 通知申请方结果（对方能看到「已同意/已拒绝」）
  if (from) {
    deliver(req.from, { t: "friend-request-reply", from: acc.id, fromName: acc.username, accept, msgId: req.id });
  }
  return { json: { ok: true, accept } };
}

/** 待处理的好友申请列表（发给我的）。 */
function friendRequests(token) {
  const acc = auth(token);
  if (!acc) return { status: 401, json: { ok: false, error: "未登录" } };
  if (!Array.isArray(db.requests)) db.requests = [];
  const out = [];
  for (const r of db.requests) {
    if (r.to !== acc.id) continue;
    const f = byId.get(r.from);
    out.push({ id: r.id, from: r.from, username: f ? f.username : "未知用户",
               code: f ? f.code : "", ts: r.ts });
  }
  return { json: { ok: true, requests: out } };
}

function removeFriend(token, body) {
  const acc = auth(token);
  if (!acc) return { status: 401, json: { ok: false, error: "未登录" } };
  const before = db.friendships.length;
  db.friendships = db.friendships.filter((f) => !((f.a === acc.id && f.b === body.id) || (f.a === body.id && f.b === acc.id)));
  if (db.friendships.length === before) return { status: 404, json: { ok: false, error: "不是好友关系" } };
  save();
  const target = byId.get(String(body.id || ""));
  if (target) deliver(target.id, { t: "friend-removed", by: acc.id });
  return { json: { ok: true } };
}
function search(token, q) {
  const acc = auth(token);
  if (!acc) return { status: 401, json: { ok: false, error: "未登录" } };
  const query = String(q || "").trim().slice(0, 32);
  if (query.length < 1) return { json: { ok: true, results: [] } };
  const online = onlineIds();
  const out = [];
  if (/^\d{1,6}$/.test(query)) {
    for (const [code, id] of byCode) {
      if (code.startsWith(query) && out.length < 20) {
        const a = byId.get(id);
        out.push({ id: a.id, username: a.username, code: a.code, online: online.has(a.id), isFriend: isFriend(acc.id, a.id) });
      }
    }
  }
  const lower = normName(query);
  for (const a of db.accounts) {
    if (out.length >= 20) break;
    if (a.lower.includes(lower) && !out.some((x) => x.id === a.id)) {
      out.push({ id: a.id, username: a.username, code: a.code, online: online.has(a.id), isFriend: isFriend(acc.id, a.id) });
    }
  }
  return { json: { ok: true, results: out } };
}

/* ---------- 聊天 ---------- */
function sendChat(token, body) {
  const acc = auth(token);
  if (!acc) return { status: 401, json: { ok: false, error: "未登录" } };
  if (limited(chatRl, acc.id, CHAT_MAX_PER_10S)) return { status: 429, json: { ok: false, error: "发言太频繁" } };
  const to = byId.get(String(body.to || ""));
  const text = String(body.text || "").trim();
  if (!to) return { status: 404, json: { ok: false, error: "对方不存在" } };
  if (!isFriend(acc.id, to.id)) return { status: 403, json: { ok: false, error: "对方不是你的好友" } };
  if (!text) return { status: 400, json: { ok: false, error: "内容不能为空" } };
  const m = pushChat(acc.id, to.id, acc.id, text);
  deliver(to.id, { t: "friend-chat", from: acc.id, fromName: acc.username, id: m.id, text: m.text, ts: m.ts });
  return { json: { ok: true, msg: m } };
}
function chatHistory(token, withId, since) {
  const acc = auth(token);
  if (!acc) return { status: 401, json: { ok: false, error: "未登录" } };
  const other = byId.get(String(withId || ""));
  if (!other || !isFriend(acc.id, other.id)) return { status: 403, json: { ok: false, error: "不是好友关系" } };
  let msgs = chatOf(acc.id, other.id);
  const s = Number(since || 0);
  if (s > 0) msgs = msgs.filter((m) => m.ts > s);
  return { json: { ok: true, msgs: msgs.slice(-200) } };
}

/* ---------- 邀请 ---------- */
function invite(token, body) {
  const acc = auth(token);
  if (!acc) return { status: 401, json: { ok: false, error: "未登录" } };
  const to = byId.get(String(body.to || ""));
  const code = String(body.code || "").replace(/[^0-9A-Za-z]/g, "").slice(0, 32);
  if (!to) return { status: 404, json: { ok: false, error: "对方不存在" } };
  if (!isFriend(acc.id, to.id)) return { status: 403, json: { ok: false, error: "对方不是你的好友" } };
  if (!code) return { status: 400, json: { ok: false, error: "房间邀请码无效" } };
  if (!presence.get(to.id) || presence.get(to.id).size === 0) {
    return { status: 409, json: { ok: false, error: "对方不在线" } };
  }
  const world = String(body.world || "").slice(0, 64);
  const ts = Date.now();
  // 聊天记录（双通道之一）
  const m = pushChat(acc.id, to.id, acc.id, "", { kind: "invite", code, world });
  // 实时弹窗（双通道之二）
  deliver(to.id, { t: "friend-invite", from: acc.id, fromName: acc.username, code, world, ts, msgId: m.id });
  return { json: { ok: true, msgId: m.id } };
}
function inviteReply(token, body) {
  const acc = auth(token);
  if (!acc) return { status: 401, json: { ok: false, error: "未登录" } };
  const from = byId.get(String(body.from || ""));
  if (!from) return { status: 404, json: { ok: false, error: "邀请方不存在" } };
  const accept = !!body.accept;
  const m = pushChat(from.id, acc.id, acc.id, "", { kind: accept ? "invite-ok" : "invite-no", refId: String(body.msgId || "") });
  deliver(from.id, { t: "friend-invite-reply", from: acc.id, fromName: acc.username, accept, msgId: m.id });
  return { json: { ok: true } };
}

/* ---------- 作者管理员：游玩时长心跳 / 统计 / 实时广播 ---------- */
/* 客户端每 30 秒上报一次；按两次心跳的真实间隔累加，单次最多计 120 秒，
   防止改系统时间或疯狂刷接口把时长刷爆。 */
function heartbeat(token) {
  const acc = auth(token);
  if (!acc) return { status: 401, json: { ok: false, error: "未登录" } };
  const now = Date.now();
  const prev = lastBeat.get(acc.id);
  const delta = prev ? Math.min(Math.max(now - prev, 0), 120000) : 0;
  acc.playSeconds = (Number(acc.playSeconds) || 0) + delta / 1000;
  lastBeat.set(acc.id, now);
  save();
  return { json: { ok: true, playSeconds: Math.floor(acc.playSeconds) } };
}
/* ---------- B站 Toy：用平台身份一键建号 ----------
 * 流程：客户端 toy.getUserProfile() 拿昵称/头像/toyOpenId，同时尽量取 getIdentityToken()
 * 的 JWT 交给这里验签；验签通过则以 token 里的 toy_open_id 为准（可信），
 * 验签不可用（未开通「外部服务访问」/ 网络失败）时退回客户端声明的 toyOpenId。
 * 已有绑定直接复用账号（跨设备同账号），不重复建号。 */
const TOY_ID = process.env.FY_TOY_ID || "60940896704512";
const TOY_VERIFY = "https://api.bilibili.com/x/toy/open/identity/verify";

function toyUsername(raw) {
  let s = String(raw || "").trim().replace(/[^\w\u4e00-\u9fa5.-]/g, "").slice(0, 16);
  if (s.length < 2) s = "B站玩家";
  return s;
}
async function toyVerify(token) {
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(String(token || ""))) return null;
  try {
    const ctl = typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(6000) : undefined;
    const r = await fetch(TOY_VERIFY + "?id=" + encodeURIComponent(TOY_ID) + "&token=" + encodeURIComponent(token), { signal: ctl });
    const j = await r.json();
    const d = (j && (j.data || j)) || {};
    const ok = d.valid === true || d.valid === 1;
    const oid = d.toy_open_id || d.toyOpenId || d.open_id || "";
    if (ok && oid) return String(oid);
  } catch (e) { /* 验签不可用时降级 */ }
  return null;
}
async function toyLogin(body, ip) {
  if (limited(authRl, ip, AUTH_MAX)) return { status: 429, json: { ok: false, error: "操作过于频繁，请稍后再试" } };
  const verifiedId = await toyVerify(body.toyToken || body.token || "");
  const claimed = String(body.openId || body.toyOpenId || "").trim().slice(0, 128);
  const key = verifiedId || claimed;
  if (!key) return { status: 400, json: { ok: false, error: "未取得 B站 身份标识，请重试" } };
  const nick = String(body.nickname || "").slice(0, 40);
  const avatar = String(body.avatar || "").slice(0, 300);
  let acc = null;
  for (const a of db.accounts) if (a.toyOpenId === key) { acc = a; break; }
  let bound = false;
  /* 网页账号主动绑定：请求里带自己的登录 token（密码登录才有），
     把 B站 身份挂到当前账号上，不新建、不改名。 */
  if (!acc && body.bindToken) {
    const mine = auth(body.bindToken);
    if (mine) {
      const other = db.accounts.find((a) => a.toyOpenId === key && a.id !== mine.id);
      if (other) return { status: 409, json: { ok: false, error: "该 B站 账号已绑定其他玩家账号" } };
      if (mine.toyOpenId && mine.toyOpenId !== key) {
        return { status: 409, json: { ok: false, error: "当前账号已绑定另一个 B站 账号" } };
      }
      acc = mine;
      bound = true;
    }
  }
  const existed = !!acc;
  if (acc && bound) {
    acc.toyOpenId = key;
    acc.toyNick = nick || acc.toyNick || "";
    if (avatar) acc.toyAvatar = avatar;
    acc.toySince = acc.toySince || Date.now();
    acc.toyVerified = !!verifiedId;
  } else if (!acc) {
    /* 名字必须唯一：B站 昵称与已有账号重名时不再自动建号，也不再追加随机数字，
       直接返回冲突，避免出现「同名不同人」。若重名的正是玩家自己的网页账号，
       先用网页账号登录，再到「B站相关功能」里绑定 B站 身份即可合并。 */
    const username = toyUsername(nick);
    const lower = normName(username);
    if (nameReserved(lower)) {
      return { status: 403, json: { ok: false, error: "昵称「" + username + "」是保留名，请在 B站 修改昵称后再试" } };
    }
    if (nameTaken(lower)) {
      return { status: 409, json: { ok: false, error: "昵称「" + username + "」已被占用。若这是你的网页账号，请先登录它，再到「B站相关功能」绑定 B站 身份" } };
    }
    const salt = crypto.randomBytes(16).toString("hex");
    /* 随机密码：该账号只能凭 B站 身份进入，不暴露可猜的口令 */
    acc = { id: newId(), username, lower, salt,
            hash: hashPass(crypto.randomBytes(24).toString("hex"), salt),
            code: genCode(), createdAt: Date.now(),
            toyOpenId: key, toyNick: nick, toyAvatar: avatar, toySince: Date.now(), toyVerified: !!verifiedId };
    db.accounts.push(acc);
    byId.set(acc.id, acc); byName.set(acc.lower, acc.id); byCode.set(acc.code, acc.id);
  } else {
    if (nick) acc.toyNick = nick;
    if (avatar) acc.toyAvatar = avatar;
    if (verifiedId) { acc.toyVerified = true; acc.toyOpenId = verifiedId; }
  }
  save();
  const token = crypto.randomBytes(24).toString("hex");
  byToken.set(token, acc.id);
  addSession(token, acc.id);
  return { json: { ok: true, token, created: !existed, bound, verified: !!verifiedId, account: publicAccount(acc) } };
}

function adminStatus(token) {
  return { json: { ok: true, isAuthor: isAuthor(auth(token)) } };
}
function adminStats(token) {
  if (!isAuthor(auth(token))) return { status: 403, json: { ok: false, error: "仅作者管理员可用" } };
  let top = null;
  for (const a of db.accounts) {
    const sec = Number(a.playSeconds) || 0;
    if (!top || sec > top.sec) top = { username: a.username, code: a.code, sec: Math.floor(sec) };
  }
  let online = 0;
  try { online = hooks.onlineCount ? hooks.onlineCount() : 0; } catch (e) {}
  return { json: {
    ok: true,
    registeredAccounts: db.accounts.length,
    onlineNow: online,
    topPlayer: top && top.sec > 0
      ? { username: top.username, code: top.code, playSeconds: top.sec } : null,
  } };
}
/* 玩家列表：全站账号 + 在线状态（联机在线或 90 秒内有心跳） */
function adminPlayers(token) {
  if (!isAuthor(auth(token))) return { status: 403, json: { ok: false, error: "仅作者管理员可用" } };
  const live = onlineIds();
  const now = Date.now();
  const players = db.accounts.map((a) => ({
    username: a.username,
    code: a.code,
    playSeconds: Math.floor(Number(a.playSeconds) || 0),
    level: levelOf(a),
    createdAt: a.createdAt || 0,
    isAuthor: isAuthor(a),
    toy: a.toyOpenId ? String(a.toyNick || "B站用户") : "",
    online: live.has(a.id) || (lastBeat.has(a.id) && now - lastBeat.get(a.id) < 90000),
  }));
  players.sort((x, y) => y.playSeconds - x.playSeconds || String(x.username).localeCompare(String(y.username), "zh"));
  return { json: { ok: true, total: players.length, onlineNow: players.filter((p) => p.online).length, players } };
}
/* ---------- 服务器性能（作者控制台 ③） ----------
 * CPU 用进程 cpuUsage 的两次差值算，单核为 100%（多核可超过 100%）。
 * 首次调用没有基准，返回 0，之后每 5 秒刷新即为真实占用。 */
let perfPrev = null, perfCpu = 0;
function adminPerf(token) {
  if (!isAuthor(auth(token))) return { status: 403, json: { ok: false, error: "仅作者管理员可用" } };
  const os = require("os");
  const cu = process.cpuUsage(), now = Date.now();
  if (perfPrev) {
    const dt = now - perfPrev.at;
    if (dt > 0) {
      const du = (cu.user - perfPrev.cu.user) + (cu.system - perfPrev.cu.system);
      perfCpu = Math.max(0, du / 1000 / dt * 100);
    }
  }
  perfPrev = { at: now, cu: cu };

  const mem = process.memoryUsage();
  const load = os.loadavg();
  let disk = null;
  try {
    const st = fs.statfsSync(__dirname);
    disk = { free: st.bavail * st.bsize, total: st.blocks * st.bsize };
  } catch (e) { /* 老内核无 statfs，忽略 */ }
  let extra = {};
  try { if (typeof hooks.perf === "function") extra = hooks.perf() || {}; } catch (e) {}

  return { json: {
    ok: true, ts: now,
    cpu: { pct: perfCpu, cores: (os.cpus() || []).length },
    mem: { rss: mem.rss, heapUsed: mem.heapUsed, heapTotal: mem.heapTotal,
           external: mem.external, sysTotal: os.totalmem(), sysFree: os.freemem() },
    load: { m1: load[0], m5: load[1], m15: load[2] },
    disk: disk,
    uptime: { proc: process.uptime(), sys: os.uptime() },
    runtime: { node: process.version, pid: process.pid, platform: process.platform, arch: process.arch },
    accounts: db.accounts.length,
    sessions: byToken.size,
    net: extra,
  } };
}
function adminBroadcast(token, body) {
  const acc = auth(token);
  if (!isAuthor(acc)) return { status: 403, json: { ok: false, error: "仅作者管理员可用" } };
  const text = String(body.text || "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200);
  if (!text) return { status: 400, json: { ok: false, error: "广播内容不能为空" } };
  if (typeof hooks.broadcast !== "function") {
    return { status: 503, json: { ok: false, error: "广播通道不可用" } };
  }
  const msg = { t: "broadcast", text, from: acc.username, ts: Date.now() };
  try { hooks.broadcast(msg); }
  catch (e) { return { status: 500, json: { ok: false, error: "广播发送失败" } }; }
  return { json: { ok: true, broadcast: msg } };
}


/* ---------- 签到 / 装饰 / 更新日志（__FY_COMMUNITY_FUNCS__） ---------- */
function bjDay(t) { return new Date(t + BJ_OFFSET).toISOString().slice(0, 10); }
function ownedOf(a) { return a && Array.isArray(a.owned) ? a.owned.slice() : []; }
function lookOf(a) {
  var h = a && a.look && typeof a.look === "object" ? a.look.hat : null;
  return { hat: typeof h === "string" ? h : null };
}
function ownsAll(a) { return isAuthor(a); }   // 作者账号拥有全部装饰
function owns(a, id) {
  return ownsAll(a) || ownedOf(a).indexOf(id) >= 0 ||
         (!!a && GIFT_HATS.indexOf(id) >= 0);
}
function effectiveOwned(a) {
  if (ownsAll(a)) return HAT_CATALOG.map(function (h) { return h.id; });
  var out = ownedOf(a);
  if (a) GIFT_HATS.forEach(function (id) { if (out.indexOf(id) < 0) out.push(id); });
  return out;
}
function checkinInfo(a) {
  /* 管理员签到恒为圆满：不占用每日签到、不写盘，直接按七日全签展示 */
  if (isAuthor(a)) {
    var _c = a.checkin && typeof a.checkin === "object" ? a.checkin : {};
    var _full = CHECKIN_REWARDS.length;
    return {
      days: _full, total: Math.max(_full, _c.total | 0), lastDay: bjDay(Date.now()),
      today: true, canClaim: false, full: true,
      nextReward: CHECKIN_REWARDS[_full - 1], dayKey: bjDay(Date.now())
    };
  }
  var c = a && a.checkin && typeof a.checkin === "object"
    ? a.checkin : { days: 0, lastDay: "", total: 0 };
  var days = Math.max(0, Math.min(CHECKIN_REWARDS.length, c.days | 0));
  var today = bjDay(Date.now());
  var signedToday = c.lastDay === today;
  return {
    days: days, total: Math.max(0, c.total | 0), lastDay: c.lastDay || "",
    today: signedToday,
    canClaim: !!a && !signedToday && days < CHECKIN_REWARDS.length,
    nextReward: CHECKIN_REWARDS[Math.min(days, CHECKIN_REWARDS.length - 1)],
    dayKey: today
  };
}
function communityInfo(a) {
  return {
    ok: true, event: CHECKIN_EVENT, catalog: HAT_CATALOG,
    logged: !!a, ownsAll: !!a && ownsAll(a), state: checkinInfo(a),
    owned: effectiveOwned(a), look: lookOf(a)
  };
}
function checkinClaim(token) {
  var a = auth(token);
  if (!a) return { status: 401, json: { ok: false, error: "请先登录账号" } };
  /* 管理员签到恒圆满：再点也只回一句提示，不改数据 */
  if (isAuthor(a)) {
    var _st = checkinInfo(a);
    return { json: { ok: true, full: true, days: _st.days, total: _st.total,
      reward: "", rewardName: "签到已圆满", state: _st,
      owned: effectiveOwned(a), look: lookOf(a), account: publicAccount(a) } };
  }
  var info = checkinInfo(a);
  if (info.today) return { status: 409, json: { ok: false, error: "今天已经签到过了，明天再来吧" } };
  if (info.days >= CHECKIN_REWARDS.length)
    return { status: 400, json: { ok: false, error: "七日签到已全部完成，帽子都拿到了" } };
  var reward = CHECKIN_REWARDS[info.days];
  var c = a.checkin && typeof a.checkin === "object" ? a.checkin
    : (a.checkin = { days: 0, lastDay: "", total: 0 });
  c.days = info.days + 1;
  c.total = (c.total | 0) + 1;
  c.lastDay = bjDay(Date.now());
  if (!Array.isArray(a.owned)) a.owned = [];
  if (a.owned.indexOf(reward) < 0) a.owned.push(reward);
  save();
  var hat = HAT_CATALOG.find(function (h) { return h.id === reward; });
  return { json: {
    ok: true, days: c.days, total: c.total, reward: reward,
    rewardName: hat ? hat.name : "帽子",
    state: checkinInfo(a), owned: effectiveOwned(a), look: lookOf(a),
    account: publicAccount(a)
  } };
}
function cosmeticWear(token, body) {
  var a = auth(token);
  if (!a) return { status: 401, json: { ok: false, error: "请先登录账号" } };
  var v = String((body && body.hat) || "").trim();
  if (!v || v === "none" || v === "null" || v === "off") {
    a.look = { hat: null }; save();
    return { json: { ok: true, look: lookOf(a) } };
  }
  var id = v.indexOf(":") >= 0 ? v : "hat:" + v;
  if (!HAT_CATALOG.some(function (h) { return h.id === id; }))
    return { status: 400, json: { ok: false, error: "没有这顶帽子" } };
  if (!owns(a, id))
    return { status: 403, json: { ok: false, error: "还没有这顶帽子，签到可获得" } };
  a.look = { hat: id.replace(/^hat:/, "") };
  save();
  return { json: { ok: true, look: lookOf(a) } };
}
function changelogData() {
  /*__FY_CHANGELOG_MULTI__ 静态数据源由 gen_changelog.py 从 VERSIONS.md 生成。
     不同副本的 __dirname 层级不同（主项目 build/win-app 需上两级，
     技能包 runtime/build/win-app 需上一级），逐个探测，读不到才用内置兜底。 */
  var candidates = [
    path.join(__dirname, "..", "game", "changelog.json"),
    path.join(__dirname, "..", "..", "game", "changelog.json"),
    path.join(process.cwd(), "game", "changelog.json"),
    path.join(__dirname, "changelog.json")
  ];
  for (var ci = 0; ci < candidates.length; ci++) {
    try {
      /* 兼容两种落盘：明文 JSON，或打包时被 gzip 过的 .json（1F 8B 开头）。
         以前只按 utf8 解析，压缩过的文件会一律解析失败，退回只有 1 条的内置兜底。 */
      var _raw = fs.readFileSync(candidates[ci]);
      var _txt = _raw;
      if (_raw.length > 2 && _raw[0] === 0x1f && _raw[1] === 0x8b) {
        try { _txt = require("zlib").gunzipSync(_raw); } catch (e) { }
      }
      var j = JSON.parse(_txt.toString("utf8"));
      if (j && Array.isArray(j.entries) && j.entries.length) {
        return { json: { ok: true, title: j.title, subtitle: j.subtitle,
                         latest: j.latest, count: j.count, entries: j.entries } };
      }
    } catch (e) { /* 换下一个候选 */ }
  }
  return { json: { ok: true, title: "更新日志", subtitle: "方域纪元 · 版本历史",
    latest: "2026.11.08.1", count: 1,
    entries: [{ version: "2026.11.08.1", date: "2026-11-08",
      text: "WebGPU 升级为可游玩的渲染引擎；新增七日签到、帽子、更新日志与画质引导。" }] } };
}

/* ---------- HTTP ---------- */
function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(body) });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > 64 * 1024) { reject(new Error("too-large")); req.destroy(); }
    });
    req.on("end", () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch (e) { reject(new Error("bad-json")); }
    });
    req.on("error", reject);
  });
}
function tokenOf(req, url) {
  const h = req.headers["x-token"] || url.searchParams.get("token") || "";
  return String(h || "");
}
async function handle(req, res, url) {
  const p = url.pathname;
  const ip = (req.socket.remoteAddress || "?").replace(/^::ffff:/, "");
  try {
    if (p === "/api/toy/login" && req.method === "POST") {
      const b = await readBody(req);
      const r = await toyLogin(b, ip); return json(res, r.status || 200, r.json);
    }
    if (p === "/api/account/register" && req.method === "POST") {
      const b = await readBody(req);
      const r = register(b, ip); return json(res, r.status || 200, r.json);
    }
    /*__FY_TOY_SETPASS__*/
    if (p === "/api/account/setpassword" && req.method === "POST") {
      const b = await readBody(req);
      const r = setPassword(b, ip); return json(res, r.status || 200, r.json);
    }
    if (p === "/api/account/login" && req.method === "POST") {
      const b = await readBody(req);
      const r = login(b, ip); return json(res, r.status || 200, r.json);
    }
    if (p === "/api/account/logout" && req.method === "POST") {
      const b = await readBody(req);
      return json(res, 200, logout(b.token || tokenOf(req, url)).json);
    }
    if (p === "/api/account/me" && req.method === "GET") {
      const r = me(tokenOf(req, url)); return json(res, r.status || 200, r.json);
    }
    if (p === "/api/account/heartbeat" && req.method === "POST") {
      const r = heartbeat(tokenOf(req, url)); return json(res, r.status || 200, r.json);
    }
    /*__FY_COMMUNITY_ROUTES__*/
    if (p === "/api/event" && req.method === "GET") {
      return json(res, 200, communityInfo(auth(tokenOf(req, url))));
    }
    if (p === "/api/checkin" && req.method === "GET") {
      return json(res, 200, communityInfo(auth(tokenOf(req, url))));
    }
    if (p === "/api/checkin/claim" && req.method === "POST") {
      var ccr = checkinClaim(tokenOf(req, url));
      return json(res, ccr.status || 200, ccr.json);
    }
    if (p === "/api/cosmetics" && req.method === "GET") {
      return json(res, 200, communityInfo(auth(tokenOf(req, url))));
    }
    if (p === "/api/cosmetics/wear" && req.method === "POST") {
      var cwb = await readBody(req);
      var cwr = cosmeticWear(cwb.token || tokenOf(req, url), cwb);
      return json(res, cwr.status || 200, cwr.json);
    }
    if (p === "/api/changelog" && req.method === "GET") {
      return json(res, 200, changelogData().json);
    }
    if (p === "/api/admin/status" && req.method === "GET") {
      return json(res, 200, adminStatus(tokenOf(req, url)).json);
    }
    if (p === "/api/admin/stats" && req.method === "GET") {
      const r = adminStats(tokenOf(req, url)); return json(res, r.status || 200, r.json);
    }
    if (p === "/api/admin/perf" && req.method === "GET") {
      const pr = adminPerf(tokenOf(req, url)); return json(res, pr.status || 200, pr.json);
    }
    if (p === "/api/admin/players" && req.method === "GET") {
      const pl = adminPlayers(tokenOf(req, url)); return json(res, pl.status || 200, pl.json);
    }
    if (p === "/api/admin/broadcast" && req.method === "POST") {
      const b = await readBody(req);
      const r = adminBroadcast(b.token || tokenOf(req, url), b);
      return json(res, r.status || 200, r.json);
    }
    if (p === "/api/friends" && req.method === "GET") {
      const r = me(tokenOf(req, url)); return json(res, r.status || 200, r.json);
    }
    if (p === "/api/friends/search" && req.method === "GET") {
      const r = search(tokenOf(req, url), url.searchParams.get("q")); return json(res, r.status || 200, r.json);
    }
    if (p === "/api/friends/add" && req.method === "POST") {
      const b = await readBody(req);
      const r = addFriend(b.token || tokenOf(req, url), b); return json(res, r.status || 200, r.json);
    }
    if (p === "/api/friends/request" && req.method === "POST") {
      const b = await readBody(req);
      const r = friendRequest(b.token || tokenOf(req, url), b); return json(res, r.status || 200, r.json);
    }
    if (p === "/api/friends/requests" && req.method === "GET") {
      const r = friendRequests(tokenOf(req, url)); return json(res, r.status || 200, r.json);
    }
    if (p === "/api/friends/request-reply" && req.method === "POST") {
      const b = await readBody(req);
      const r = friendRequestReply(b.token || tokenOf(req, url), b); return json(res, r.status || 200, r.json);
    }
    if (p === "/api/friends/remove" && req.method === "POST") {
      const b = await readBody(req);
      const r = removeFriend(b.token || tokenOf(req, url), b); return json(res, r.status || 200, r.json);
    }
    if (p === "/api/friends/chat" && req.method === "GET") {
      const r = chatHistory(tokenOf(req, url), url.searchParams.get("with"), url.searchParams.get("since"));
      return json(res, r.status || 200, r.json);
    }
    if (p === "/api/friends/chat" && req.method === "POST") {
      const b = await readBody(req);
      const r = sendChat(b.token || tokenOf(req, url), b); return json(res, r.status || 200, r.json);
    }
    if (p === "/api/friends/invite" && req.method === "POST") {
      const b = await readBody(req);
      const r = invite(b.token || tokenOf(req, url), b); return json(res, r.status || 200, r.json);
    }
    if (p === "/api/friends/invite-reply" && req.method === "POST") {
      const b = await readBody(req);
      const r = inviteReply(b.token || tokenOf(req, url), b); return json(res, r.status || 200, r.json);
    }
    return json(res, 404, { ok: false, error: "not found" });
  } catch (e) {
    console.error("account api error:", e.stack || e);
    return json(res, e.message === "bad-json" ? 400 : 500, { ok: false, error: e.message === "bad-json" ? "请求格式错误" : "服务器内部错误" });
  }
}

/* ---------- WebSocket（role=friend：在线状态 + 实时消息） ---------- */
function handleFriendSocket(ws, req, url) {
  const token = url.searchParams.get("token") || "";
  const acc = auth(token);
  if (!acc) { try { ws.close(4001, "bad-token"); } catch {} return; }
  let set = presence.get(acc.id);
  if (!set) { set = new Set(); presence.set(acc.id, set); }
  set.add(ws);
  // 上线通知其好友（客户端也会在打开面板时拉全量，这里仅作增量刷新提示）
  for (const fid of friendsOf(acc.id)) deliver(fid, { t: "friend-online", id: acc.id });
  ws.on("close", () => {
    set.delete(ws);
    if (set.size === 0) {
      presence.delete(acc.id);
      for (const fid of friendsOf(acc.id)) deliver(fid, { t: "friend-offline", id: acc.id });
    }
  });
  ws.on("error", () => {});
}

module.exports = { handle, handleFriendSocket, auth, isAuthor, setHooks,
                   publicAccount, AUTHOR_CODE, AUTHOR_CODES, adminStats, adminBroadcast,
                   levelOf, cloudSlotsOf, LEVEL_HOURS };
