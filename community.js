"use strict";
/* 方域纪元 · 社区功能服务端（独立权威机版）
 * 覆盖前端 fy-music / fy-mods / fy-feedback / 皮肤代理 所需的全部接口。
 * 所有数据落本机 DATA_DIR，音乐与皮肤通过官方公开源代理，绝不连接作者主服务器。
 *
 * 提供的 HTTP 接口：
 *   POST /api/music/search      {name,limit}       -> {ok,songs:[{id,name,artists,album,duration,picUrl}]}
 *   POST /api/music/url         {id,level}         -> {ok,url,name,artist,album,pic,lyric}
 *   POST /api/feedback          {type,text,player,token,page,ts} -> {ok}
 *   GET  /api/mods              ?token=&all=1      -> {ok,mods:[...]}
 *   POST /api/mods              {id,name,version,desc,author,code,token} -> {ok}   （上传/新建）
 *   DELETE /api/mods            ?id=&token=        -> {ok}
 *   GET  /api/mods/code         ?id=&token=        -> 模组 JS 源码文本（text/javascript）
 *   GET  /api/mods/pending      ?token=            -> {ok,mods:[...]}（待审，仅作者）
 *   POST /api/mods/review       {id,action,token}  -> {ok}
 *   GET  /api/skin/query        ?name=             -> {ok,rgba,name} 或 {error}
 *
 * 提供的 WebSocket：
 *   /__music?role=music&room=CODE&name=NAME  -> 房间同听中继（welcome/promote/state）
 */

const fs = require("fs");
const path = require("path");
const https = require("https");
const http = require("http");
const zlib = require("zlib");
const { PNG } = (() => { try { return require("pngjs"); } catch { return { PNG: null }; } })();

const DATA_DIR = process.env.FANGYU_DATA_DIR || path.join(__dirname, "data");
const MODS_DIR = path.join(__dirname, "game", "assets", "mods");
const FEEDBACK_FILE = path.join(DATA_DIR, "feedback.json");
const MODS_FILE = path.join(DATA_DIR, "mods.json");
const PERSONAL_MODS_FILE = path.join(DATA_DIR, "personal-mods.json");
const PERSONAL_MODS_DIR = path.join(__dirname, "game", "assets", "personal-mods");

/* account 模块：复用其 auth / isAuthor 做管理员鉴权（可选注入） */
let account = null;
function setAccount(mod) { account = mod; }
function isAdmin(token) {
  if (!account) return false;
  try { return !!account.isAuthor(account.auth(token)); } catch { return false; }
}

/* 令牌取值统一：x-token 头 → ?token= → body.token（三处等价，避免各接口各认一种） */
function tokenOf(req, url, body) {
  let t = "";
  try {
    const h = req && req.headers ? (req.headers["x-token"] || req.headers["x-author-token"] || "") : "";
    t = String(Array.isArray(h) ? h[0] : (h || "")).replace(/^Bearer\s+/i, "").trim();
  } catch (e) { t = ""; }
  if (!t && url) t = String(url.searchParams.get("token") || "").trim();
  if (!t && body) t = String(body.token || "").trim();
  return t;
}
/* 版本号比较：按数字段比，1.0.10 > 1.0.9；非数字段按字符串兜底 */
function verParts(v) {
  return String(v || "0").split(/[.\-+_]/).map(function (x) { return parseInt(x, 10) || 0; });
}
function verCmp(a, b) {
  const x = verParts(a), y = verParts(b), n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) {
    const p = x[i] || 0, q = y[i] || 0;
    if (p !== q) return p < q ? -1 : 1;
  }
  return 0;
}

/* ---------- 通用小工具 ---------- */
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  if (res.writableEnded) return;
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}
function readBody(req, limit, cb) {
  limit = limit || 256 * 1024;
  let raw = "", done = false;
  const finish = (v) => { if (!done) { done = true; cb(v); } };
  req.on("data", (c) => {
    if (done) return;
    raw += c;
    if (raw.length > limit) { finish({ __tooBig: true }); req.resume(); }
  });
  req.on("end", () => {
    if (done) return;
    let b; try { b = JSON.parse(raw || "{}"); } catch { return finish({ __bad: true }); }
    finish(b && typeof b === "object" ? b : { __bad: true });
  });
  req.on("error", () => finish({ __bad: true }));
}
function loadJson(file, def) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return def; }
}
function saveJson(file, obj) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
    fs.renameSync(tmp, file);
    return true;
  } catch (e) { console.error("[community] 写盘失败:", file, e.message); return false; }
}
function safeId(id) {
  return String(id || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
}
function httpGet(url, headers, timeout, cb) {
  const u = new URL(url);
  const mod = u.protocol === "https:" ? https : http;
  const req = mod.get(url, {
    headers: Object.assign({ "User-Agent": "Mozilla/5.0", "Accept": "*/*" }, headers || {}),
    timeout: timeout || 12000,
  }, (r) => {
    const chunks = [];
    r.on("data", (c) => chunks.push(c));
    r.on("end", () => cb(null, Buffer.concat(chunks), r.statusCode, r.headers));
  });
  req.on("error", (e) => cb(e));
  req.on("timeout", () => { req.destroy(new Error("timeout")); });
}
function httpPost(url, body, headers, timeout, cb) {
  const u = new URL(url);
  const mod = u.protocol === "https:" ? https : http;
  const data = typeof body === "string" ? body : new URLSearchParams(body).toString();
  const req = mod.request(url, {
    method: "POST",
    headers: Object.assign({
      "User-Agent": "Mozilla/5.0",
      "Content-Type": "application/x-www-form-urlencoded",
      "Content-Length": Buffer.byteLength(data),
    }, headers || {}),
    timeout: timeout || 12000,
  }, (r) => {
    const chunks = [];
    r.on("data", (c) => chunks.push(c));
    r.on("end", () => cb(null, Buffer.concat(chunks), r.statusCode, r.headers));
  });
  req.on("error", (e) => cb(e));
  req.on("timeout", () => { req.destroy(new Error("timeout")); });
  req.write(data); req.end();
}

/* ================= 音乐 ================= */
// 内置曲目（与前端 BUILTIN 对齐，保证服务端也认得）
const BUILTIN = [{
  id: "builtin-yuai", name: "治愈 · 内置曲目", artists: "方域纪元",
  album: "内置", duration: "", picUrl: "", local: true,
  url: "./assets/music/builtin-yuai.mp3",
}];

function musicSearch(res, body) {
  const name = String((body && body.name) || "").trim().slice(0, 80);
  const limit = Math.min(20, Math.max(1, parseInt((body && body.limit) || 8, 10) || 8));
  if (!name) return sendJson(res, 200, { ok: true, songs: [] });
  const url = "https://music.163.com/api/search/get?" + new URLSearchParams({
    s: name, limit: String(limit), type: "1", offset: "0",
  }).toString();
  httpGet(url, { "Referer": "https://music.163.com" }, 12000, (err, buf, status) => {
    if (err || !buf) return sendJson(res, 200, { ok: false, error: "解析服务暂时不可用" });
    try {
      const j = JSON.parse(buf.toString("utf8"));
      const rows = ((j.result || {}).songs || []).map((s) => ({
        id: String(s.id),
        name: s.name || "",
        artists: (s.artists || []).map((a) => a.name).filter(Boolean).join(" / "),
        album: (s.album && s.album.name) || "",
        duration: s.duration ? String(Math.round(s.duration / 1000)) : "",
        picUrl: (s.album && s.album.picUrl) || "",
      }));
      sendJson(res, 200, { ok: true, songs: rows });
    } catch { sendJson(res, 200, { ok: false, error: "解析结果异常" }); }
  });
}

function musicUrl(res, body) {
  const id = String((body && body.id) || "").replace(/[^0-9]/g, "").slice(0, 20);
  if (!id) return sendJson(res, 200, { ok: false, error: "歌曲 id 无效" });
  const builtin = BUILTIN.find((b) => b.id === String((body && body.id) || ""));
  if (builtin) return sendJson(res, 200, {
    ok: true, url: builtin.url, name: builtin.name, artist: builtin.artists,
    album: builtin.album, pic: "", lyric: "",
  });
  httpPost("https://music.163.com/api/song/enhance/player/url", {
    ids: "[" + id + "]", br: "128000",
  }, { "Referer": "https://music.163.com" }, 12000, (err, buf, status) => {
    if (err || !buf) return sendJson(res, 200, { ok: false, error: "音频解析失败" });
    try {
      const j = JSON.parse(buf.toString("utf8"));
      const d = ((j.data || [])[0]) || {};
      if (!d.url) return sendJson(res, 200, { ok: false, error: "这首歌拿不到音频（版权/VIP 限制）" });
      sendJson(res, 200, {
        ok: true, url: d.url,
        name: String(body.name || ""), artist: String(body.artist || ""),
        album: String(body.album || ""), pic: String(body.pic || ""), lyric: "",
      });
    } catch { sendJson(res, 200, { ok: false, error: "音频解析异常" }); }
  });
}

/* ================= 反馈 ================= */
function feedback(res, body) {
  if (!body || body.__bad || body.__tooBig) return sendJson(res, 200, { ok: false, error: "请求无效" });
  const text = String(body.text || "").trim().slice(0, 2000);
  if (text.length < 4) return sendJson(res, 200, { ok: false, error: "内容过短" });
  const db = loadJson(FEEDBACK_FILE, { items: [] });
  if (!Array.isArray(db.items)) db.items = [];
  db.items.push({
    type: String(body.type || "other").slice(0, 32),
    text, player: String(body.player || "").slice(0, 40),
    page: String(body.page || "").slice(0, 120),
    ts: Number(body.ts) || Date.now(), at: Date.now(),
  });
  if (db.items.length > 2000) db.items = db.items.slice(-2000);
  saveJson(FEEDBACK_FILE, db);
  sendJson(res, 200, { ok: true });
}

/* ================= 模组广场 ================= */
function readMods() {
  const db = loadJson(MODS_FILE, { mods: {} });
  if (!db.mods || typeof db.mods !== "object") db.mods = {};
  return db;
}
function modsList(res, url) {
  const q = url.searchParams;
  const admin = isAdmin(q.get("token") || "");
  const all = admin && q.get("all") === "1";
  const db = readMods();
  const mods = Object.keys(db.mods).map((id) => Object.assign({ id }, db.mods[id]))
    .filter((m) => all || m.status === "approved")
    .map((m) => ({
      id: m.id, name: m.name || m.id, version: m.version || "1.0.0",
      desc: m.desc || "", author: m.author || "",
      downloads: m.downloads || 0, updatedAt: m.updatedAt || 0,
      status: m.status || "pending",
    }))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  sendJson(res, 200, { ok: true, mods });
}
function modsPending(res, url, req) {
  if (!isAdmin(tokenOf(req, url)))
    return sendJson(res, 200, { ok: false, error: "无权限" });
  const db = readMods();
  const mods = Object.keys(db.mods).map((id) => Object.assign({ id }, db.mods[id]))
    .filter((m) => (m.status || "pending") === "pending")
    .map((m) => ({ id: m.id, name: m.name || m.id, version: m.version || "1.0.0",
      desc: m.desc || "", author: m.author || "", status: m.status || "pending",
      updatedAt: m.updatedAt || 0 }));
  sendJson(res, 200, { ok: true, mods });
}
function modsUpload(res, body, req, url) {
  if (!body || body.__bad) return sendJson(res, 200, { ok: false, error: "请求无效" });
  if (body.__tooBig) return sendJson(res, 200, { ok: false, error: "请求体过大（服务端上限 256KB，公网 WAF 约 30KB，超大请用 codeGz 压缩上传）" });
  const id = safeId(body.id);
  if (!id) return sendJson(res, 200, { ok: false, error: "模组 id 无效" });
  /* 源码支持两种传法：code（明文）或 codeGz（gzip 后 base64），后者用于绕开公网 WAF 的体积上限 */
  let code = String(body.code || "");
  if (!code && body.codeGz) {
    try { code = zlib.gunzipSync(Buffer.from(String(body.codeGz), "base64")).toString("utf8"); }
    catch (e) { return sendJson(res, 200, { ok: false, error: "codeGz 解压失败：" + e.message }); }
  }
  code = code.slice(0, 200000);
  if (!code.trim()) return sendJson(res, 200, { ok: false, error: "模组源码为空" });

  const tok = tokenOf(req, url, body);
  const adm = isAdmin(tok);
  const ver = String(body.version || "1.0.0").slice(0, 20);
  const db = readMods();
  const prev = db.mods[id];
  const force = body.force === true && String(body.confirm || "") === id;

  /* 覆盖保护：已上架模组只允许作者更新，且默认要求版本递增、体积不骤降 */
  if (prev && (prev.status || "") === "approved") {
    if (!adm) return sendJson(res, 200, { ok: false, error: "该模组已上架，只有作者可覆盖更新" });
    if (!force) {
      if (verCmp(ver, prev.version) <= 0) {
        return sendJson(res, 200, { ok: false, error:
          "版本号必须递增（线上 " + prev.version + "，本次 " + ver + "）。确认覆盖请传 force:true 且 confirm:\"" + id + "\"" });
      }
      if (prev.bytes >= 2048 && code.length < prev.bytes * 0.25) {
        return sendJson(res, 200, { ok: false, error:
          "代码体积骤降（" + prev.bytes + " → " + code.length + " 字节），疑似误覆盖。确认覆盖请传 force:true 且 confirm:\"" + id + "\"" });
      }
    }
  }
  /* 管理员上传默认做一次语法检查，坏代码不进线上（force 可跳过） */
  if (adm && !force) {
    try { new Function(code); }
    catch (e) { return sendJson(res, 200, { ok: false, error: "代码有语法错误：" + e.message }); }
  }

  db.mods[id] = {
    name: String(body.name || id).slice(0, 60),
    version: ver,
    desc: String(body.desc || "").slice(0, 200),
    author: String(body.author || "").slice(0, 40),
    status: adm ? "approved" : "pending",
    bytes: code.length,
    downloads: (db.mods[id] && db.mods[id].downloads) || 0,
    updatedAt: Date.now(),
  };
  saveJson(MODS_FILE, db);
  try {
    fs.mkdirSync(MODS_DIR, { recursive: true });
    fs.writeFileSync(path.join(MODS_DIR, id + ".js"), code);
  } catch (e) { return sendJson(res, 200, { ok: false, error: "源码保存失败" }); }
  sendJson(res, 200, { ok: true, id, status: db.mods[id].status });
}
function modsDelete(res, url, req) {
  const id = safeId(url.searchParams.get("id") || "");
  if (!isAdmin(tokenOf(req, url)))
    return sendJson(res, 200, { ok: false, error: "无权限" });
  const db = readMods();
  delete db.mods[id];
  saveJson(MODS_FILE, db);
  try { fs.unlinkSync(path.join(MODS_DIR, id + ".js")); } catch {}
  sendJson(res, 200, { ok: true });
}
function modsReview(res, body, req, url) {
  if (!isAdmin(tokenOf(req, url, body))) return sendJson(res, 200, { ok: false, error: "无权限" });
  const id = safeId(body && body.id || "");
  const action = String(body && body.action || "");
  const db = readMods();
  if (!db.mods[id]) return sendJson(res, 200, { ok: false, error: "模组不存在" });
  if (action === "approve") db.mods[id].status = "approved";
  else if (action === "reject") db.mods[id].status = "rejected";
  else return sendJson(res, 200, { ok: false, error: "审核动作无效" });
  db.mods[id].updatedAt = Date.now();
  saveJson(MODS_FILE, db);
  sendJson(res, 200, { ok: true });
}
function modsCode(res, url, req) {
  const id = safeId(url.searchParams.get("id") || "");
  const db = readMods();
  const m = db.mods[id];
  if (!m || m.status !== "approved") {
    if (!isAdmin(tokenOf(req, url)) || !m)
      return sendJson(res, 404, { ok: false, error: "模组不存在或未审核" });
  }
  const f = path.join(MODS_DIR, id + ".js");
  let code;
  try { code = fs.readFileSync(f, "utf8"); } catch { return sendJson(res, 404, { ok: false, error: "源码丢失" }); }
  // 累加下载热度
  m.downloads = (m.downloads || 0) + 1;
  saveJson(MODS_FILE, db);
  if (res.writableEnded) return;
  res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
  res.end(code);
}

/* ================= 个人私有 Mod 空间 =================
 * 每个玩家把自己的 mod JS 存在账号私有空间，不进公共广场、不经管理员审核。
 * 隔离键用账号 code（玩家唯一编号）；文件落 game/assets/personal-mods/<code>__<id>.js。
 * shared=1 的 mod 允许同房间其他人按 code+id 读取，用于联机时分享自己做的 mod。
 */
function acctOf(token) {
  if (!account) return null;
  try {
    const a = account.auth(String(token || ""));
    if (!a) return null;
    return { code: String(a.code || a.id || ""), username: String(a.username || "") };
  } catch (e) { return null; }
}
function readPersonal() {
  const db = loadJson(PERSONAL_MODS_FILE, { owners: {} });
  if (!db.owners || typeof db.owners !== "object") db.owners = {};
  return db;
}
function personalFileName(code, id) {
  return safeId(code) + "__" + safeId(id) + ".js";
}
function personalList(res, url) {
  const who = acctOf(url.searchParams.get("token") || "");
  if (!who) return sendJson(res, 200, { ok: false, error: "未登录" });
  const db = readPersonal();
  const arr = db.owners[who.code] || [];
  const mods = arr.map((m) => ({
    id: m.id, name: m.name || m.id, version: m.version || "1.0.0",
    desc: m.desc || "", shared: !!m.shared, updatedAt: m.updatedAt || 0,
  })).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  sendJson(res, 200, { ok: true, account: who, mods });
}
function personalUpload(res, body) {
  if (!body || body.__bad || body.__tooBig) return sendJson(res, 200, { ok: false, error: "请求无效" });
  const who = acctOf(body.token || "");
  if (!who) return sendJson(res, 200, { ok: false, error: "未登录" });
  const id = safeId(body.id);
  if (!id) return sendJson(res, 200, { ok: false, error: "mod id 无效" });
  const code = String(body.code || "").slice(0, 200000);
  if (!code.trim()) return sendJson(res, 200, { ok: false, error: "mod 源码为空" });
  const db = readPersonal();
  if (!Array.isArray(db.owners[who.code])) db.owners[who.code] = [];
  const arr = db.owners[who.code];
  const meta = {
    id, name: String(body.name || id).slice(0, 60),
    version: String(body.version || "1.0.0").slice(0, 20),
    desc: String(body.desc || "").slice(0, 200),
    shared: !!body.shared, updatedAt: Date.now(),
  };
  const at = arr.findIndex((m) => m && m.id === id);
  if (at >= 0) arr[at] = meta; else arr.push(meta);
  saveJson(PERSONAL_MODS_FILE, db);
  try {
    fs.mkdirSync(PERSONAL_MODS_DIR, { recursive: true });
    fs.writeFileSync(path.join(PERSONAL_MODS_DIR, personalFileName(who.code, id)), code);
  } catch (e) { return sendJson(res, 200, { ok: false, error: "源码保存失败" }); }
  sendJson(res, 200, { ok: true, id, shared: meta.shared });
}
function personalDelete(res, url) {
  const who = acctOf(url.searchParams.get("token") || "");
  if (!who) return sendJson(res, 200, { ok: false, error: "未登录" });
  const id = safeId(url.searchParams.get("id") || "");
  if (!id) return sendJson(res, 200, { ok: false, error: "mod id 无效" });
  const db = readPersonal();
  const arr = db.owners[who.code] || [];
  db.owners[who.code] = arr.filter((m) => m && m.id !== id);
  saveJson(PERSONAL_MODS_FILE, db);
  try { fs.unlinkSync(path.join(PERSONAL_MODS_DIR, personalFileName(who.code, id))); } catch (e) {}
  sendJson(res, 200, { ok: true });
}
function personalCode(res, url) {
  const who = acctOf(url.searchParams.get("token") || "");
  if (!who) return sendJson(res, 200, { ok: false, error: "未登录" });
  const owner = safeId(url.searchParams.get("owner") || who.code);
  const id = safeId(url.searchParams.get("id") || "");
  if (!id) return sendJson(res, 200, { ok: false, error: "mod id 无效" });
  const db = readPersonal();
  const arr = db.owners[owner] || [];
  const m = arr.find((x) => x && x.id === id);
  if (!m) return sendJson(res, 404, { ok: false, error: "mod 不存在" });
  if (owner !== safeId(who.code) && !m.shared)
    return sendJson(res, 403, { ok: false, error: "该 mod 未分享" });
  let code;
  try { code = fs.readFileSync(path.join(PERSONAL_MODS_DIR, personalFileName(owner, id)), "utf8"); }
  catch (e) { return sendJson(res, 404, { ok: false, error: "源码丢失" }); }
  res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
  res.end(code);
}

/* ================= 皮肤查询代理 ================= */
// playerdb.co -> uuid -> crafatar.com 取 PNG -> pngjs 解码 -> 64x64 RGBA base64
function skinQuery(res, url) {
  const name = String(url.searchParams.get("name") || "").trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) return sendJson(res, 200, { error: "玩家名不合法" });
  const uuidUrl = "https://playerdb.co/api/player/minecraft/" + encodeURIComponent(name);
  httpGet(uuidUrl, {}, 10000, (err, buf, status) => {
    if (err || !buf) return sendJson(res, 200, { error: "查询玩家失败" });
    let uuid, pname = name;
    try {
      const j = JSON.parse(buf.toString("utf8"));
      const p = j && j.data && j.data.player;
      if (!p || !p.id) return sendJson(res, 200, { error: "未找到该玩家" });
      uuid = String(p.id).replace(/-/g, ""); pname = p.username || name;
    } catch { return sendJson(res, 200, { error: "玩家数据异常" }); }
    const skinUrl = "https://crafatar.com/skins/" + uuid;
    httpGet(skinUrl, {}, 12000, (err2, png, status2) => {
      if (err2 || !png || !PNG) return sendJson(res, 200, { error: "皮肤获取失败" });
      try {
        const image = PNG.sync.read(png);
        // 归一到 64x64
        const size = 64;
        const out = Buffer.alloc(size * size * 4);
        const w = image.width, h = image.height;
        /*__FY_SKIN_NORM_FIX__*/const sx = Math.max(1, (w / size) | 0), sy = Math.max(1, (h / size) | 0);
        /* 64x32 老式皮肤：下半 32 行在源图里不存在，留透明（与前端 drawImage 一致） */
        for (let y = 0; y < size; y++) {
          const srcY = y * sy;
          if (srcY >= h) continue;
          for (let x = 0; x < size; x++) {
            const srcX = Math.min(w - 1, x * sx);
            const si = (image.width * srcY + srcX) * 4;
            const di = (y * size + x) * 4;
            out[di] = image.data[si]; out[di + 1] = image.data[si + 1];
            out[di + 2] = image.data[si + 2]; out[di + 3] = image.data[si + 3];
          }
        }
        sendJson(res, 200, { ok: true, name: pname, rgba: out.toString("base64") });
      } catch (e) { sendJson(res, 200, { error: "皮肤解码失败" }); }
    });
  });
}

/* ================= HTTP 路由入口 ================= */
// 返回 true 表示已处理
/* ================= OAuth 设备授权流程（供 AI 模组 CLI 登录）=================
 * 参考 OAuth 2.0 Device Authorization Grant：
 *   1) CLI 请求 /api/oauth/device 拿到 user_code + device_code；
 *   2) 用户在浏览器打开 verification_uri，用已登录的管理员账号输入 user_code 授权；
 *   3) CLI 轮询 /api/oauth/token，授权成功后拿到该管理员的 account token。
 * 全程 CLI 不接触管理员密码；token 仅内存态，进程重启即失效（需重新授权）。
 */
const OAUTH_TTL = 10 * 60 * 1000;             // 授权请求 10 分钟有效
const OAUTH_POLL_MIN = 2000;                  // CLI 轮询间隔下限（毫秒）
const oauthDevices = new Map();               // device_code -> {user_code,status,token,account,exp}
const oauthByUser = new Map();                // user_code -> device_code
function randCode(n) {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let s = "";
  const b = require("crypto").randomBytes(n);
  for (let i = 0; i < n; i++) s += A[b[i] % A.length];
  return s;
}
function oauthCleanup() {
  const now = Date.now();
  for (const [dc, d] of oauthDevices) if (d.exp < now) {
    oauthDevices.delete(dc);
    if (d.user_code) oauthByUser.delete(d.user_code);
  }
}
function oauthDevice(res) {
  oauthCleanup();
  const device_code = require("crypto").randomBytes(24).toString("hex");
  let user_code = randCode(8);
  while (oauthByUser.has(user_code)) user_code = randCode(8);
  const rec = { user_code, status: "pending", token: null, account: null, exp: Date.now() + OAUTH_TTL };
  oauthDevices.set(device_code, rec);
  oauthByUser.set(user_code, device_code);
  const base = OAUTH_BASE_URL || "";
  sendJson(res, 200, {
    ok: true, device_code, user_code,
    verification_uri: base + "/oauth.html?user_code=" + encodeURIComponent(user_code),
    expires_in: Math.floor(OAUTH_TTL / 1000), interval: OAUTH_POLL_MIN,
  });
}
function oauthApprove(res, body) {
  const uc = String((body && body.user_code) || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  const token = String((body && body.token) || "");
  if (!uc || !token) return sendJson(res, 200, { ok: false, error: "缺少授权码或登录态" });
  const acc = account && account.auth ? account.auth(token) : null;
  if (!acc || !account.isAuthor(acc)) return sendJson(res, 200, { ok: false, error: "需要用管理员账号授权" });
  oauthCleanup();
  const dc = oauthByUser.get(uc);
  if (!dc) return sendJson(res, 200, { ok: false, error: "授权码无效或已过期" });
  const rec = oauthDevices.get(dc);
  if (!rec) return sendJson(res, 200, { ok: false, error: "授权请求已失效" });
  rec.status = "approved"; rec.token = token;
  rec.account = { code: acc.code, username: acc.username, isAuthor: true };
  return sendJson(res, 200, { ok: true, username: acc.username, code: acc.code });
}
/* 授权页/CLI 需要拼出可点击的完整地址；由 server 注入公网前缀（可选）。 */
let OAUTH_BASE_URL = "";
function setOAuthBase(base) { OAUTH_BASE_URL = String(base || "").replace(/\/$/, ""); }

function handle(req, res, url) {
  const p = url.pathname;
  const m = req.method;
  if (p === "/api/music/search" && m === "POST")
    return readBody(req, 8 * 1024, (b) => musicSearch(res, b)), true;
  if (p === "/api/music/url" && m === "POST")
    return readBody(req, 8 * 1024, (b) => musicUrl(res, b)), true;
  if (p === "/api/feedback" && m === "POST")
    return readBody(req, 16 * 1024, (b) => feedback(res, b)), true;
  if (p === "/api/mods" && m === "GET") return modsList(res, url), true;
  if (p === "/api/mods" && m === "POST")
    return readBody(req, 256 * 1024, (b) => modsUpload(res, b, req, url)), true;
  if (p === "/api/mods" && m === "DELETE") return modsDelete(res, url, req), true;
  if (p === "/api/mods/code" && m === "GET") return modsCode(res, url, req), true;
  if (p === "/api/mods/pending" && m === "GET") return modsPending(res, url, req), true;
  if (p === "/api/mods/review" && m === "POST")
    return readBody(req, 8 * 1024, (b) => modsReview(res, b, req, url)), true;
  if (p === "/api/mymods" && m === "GET") return personalList(res, url), true;
  if (p === "/api/mymods" && m === "POST")
    return readBody(req, 256 * 1024, (b) => personalUpload(res, b)), true;
  if (p === "/api/mymods" && m === "DELETE") return personalDelete(res, url), true;
  if (p === "/api/mymods/code" && m === "GET") return personalCode(res, url), true;
  if (p === "/api/oauth/device" && m === "POST") return oauthDevice(res), true;
  if (p === "/api/oauth/approve" && m === "POST")
    return readBody(req, 8 * 1024, (b) => oauthApprove(res, b)), true;
  if (p === "/api/oauth/token" && m === "POST")
    return readBody(req, 8 * 1024, (b) => oauthToken(res, b)), true;
  if (p === "/api/skin/query" && m === "GET") return skinQuery(res, url), true;
  return false;
}
function oauthToken(res, body) {
  const dc = String((body && body.device_code) || "");
  const rec = oauthDevices.get(dc);
  if (!rec) return sendJson(res, 200, { ok: false, error: "expired", error_description: "授权请求不存在或已过期，请重新登录" });
  if (rec.exp < Date.now()) {
    oauthDevices.delete(dc); if (rec.user_code) oauthByUser.delete(rec.user_code);
    return sendJson(res, 200, { ok: false, error: "expired", error_description: "授权已过期，请重新登录" });
  }
  if (rec.status === "pending") return sendJson(res, 200, { ok: false, error: "authorization_pending", error_description: "等待用户在浏览器授权…" });
  if (rec.status === "denied") return sendJson(res, 200, { ok: false, error: "access_denied", error_description: "用户拒绝了授权" });
  /* approved：一次性交出 token 后失效，避免长期暴露在轮询接口 */
  const out = { ok: true, token: rec.token, account: rec.account };
  oauthDevices.delete(dc); if (rec.user_code) oauthByUser.delete(rec.user_code);
  return sendJson(res, 200, out);
}

/* ================= 房间同听 WebSocket（/__music）================= */
const { WebSocketServer } = (() => { try { return require("ws"); } catch { return {}; } })();
let musicWss = null;
function initMusicWs() {
  if (!WebSocketServer || musicWss) return musicWss;
  musicWss = new WebSocketServer({ noServer: true });
  const rooms = new Map(); // code -> { state, sentAt, members:Set<ws> }
  musicWss.on("connection", (ws, req) => {
    const u = new URL(req.url, "http://x");
    const code = String(u.searchParams.get("room") || "").trim().toUpperCase().slice(0, 16);
    const name = String(u.searchParams.get("name") || "").slice(0, 32);
    if (!code) { try { ws.close(); } catch {} return; }
    let room = rooms.get(code);
    if (!room) { room = { state: null, sentAt: 0, members: new Set() }; rooms.set(code, room); }
    const isHost = room.members.size === 0;
    ws.__code = code;
    room.members.add(ws);
    // 广播房主变更
    if (isHost) {
      try { ws.send(JSON.stringify({ t: "welcome", id: 1, isHost: true,
        state: room.state, sentAt: room.sentAt || Date.now() })); } catch {}
    } else {
      try { ws.send(JSON.stringify({ t: "welcome", id: room.members.size, isHost: false,
        state: room.state, sentAt: room.sentAt || Date.now() })); } catch {}
    }
    ws.on("message", (raw) => {
      let msg; try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (!msg || msg.t !== "state") return;
      // 仅房主可广播播放状态；服务端盖时间戳
      if (!isHost) return;
      room.state = msg.state || null;
      room.sentAt = Date.now();
      const out = JSON.stringify({ t: "state", state: room.state, sentAt: room.sentAt });
      for (const c of room.members) { try { if (c.readyState === 1) c.send(out); } catch {} }
    });
    ws.on("close", () => {
      room.members.delete(ws);
      if (!room.members.size) { rooms.delete(code); return; }
      // 推进下一位为房主
      let promoted = null;
      for (const c of room.members) { promoted = c; break; }
      // 让新房主重新以 host 身份 welcome
      for (const c of room.members) {
        if (c === promoted) { try { c.send(JSON.stringify({ t: "welcome", id: 1, isHost: true,
          state: room.state, sentAt: room.sentAt || Date.now() })); } catch {} }
      }
      // 通知其余 promote（前端收到 promote 也会把自己设为 host，这里只给新房主发 welcome）
    });
  });
  return musicWss;
}
function isMusicPath(pathname) { return pathname === "/__music"; }
function handleMusicUpgrade(req, socket, head) {
  initMusicWs();
  musicWss.handleUpgrade(req, socket, head, (ws) => musicWss.emit("connection", ws, req));
}

module.exports = {
  handle, setAccount, setOAuthBase,
  initMusicWs, isMusicPath, handleMusicUpgrade,
  _paths: ["/api/music/search", "/api/music/url", "/api/feedback", "/api/mods",
    "/api/mods/code", "/api/mods/pending", "/api/mods/review", "/api/skin/query",
    "/api/oauth/device", "/api/oauth/approve", "/api/oauth/token",
    "/api/mymods", "/api/mymods/code"],
};
