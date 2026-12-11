"use strict";
/* 方域纪元 · 云存档（服务端）
 * ---------------------------------------------------------------
 * 账号级云端存档：同一个账号在任何设备登录都能看到自己的存档，
 * 存档只存在本服务器（权威机），不上传第三方。
 *
 *   GET  /api/cloud-save/list                        -> { ok, level, slots, usedBytes, saves[] }
 *   POST /api/cloud-save/upload?slot=1&world=名字      body = .world 原始字节（gzip）
 *   GET  /api/cloud-save/download?slot=1             -> .world 字节流
 *   POST /api/cloud-save/delete  { slot }
 *   POST /api/cloud-save/rename  { slot, world }
 *
 * 槽位数量随账号等级（见 account.js 的 cloudSlotsOf）：
 *   Lv1 = 4 格，Lv3 = 5 格，Lv5 = 7 格，Lv8 = 8 格，Lv10 = 10 格。
 * 数据落盘：DATA_DIR/cloudsaves/<accountId>/{index.json, slot-N.world}
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { pipeline, Transform } = require("stream");

const DATA_DIR = process.env.FANGYU_DATA_DIR || path.join(__dirname, "data");
const SAVE_ROOT = path.join(DATA_DIR, "cloudsaves");
const MAX_BYTES = 512 * 1024 * 1024;   // 单档 512MB 上限，防止磁盘被写满
const MAX_WORLD_NAME = 64;

let deps = { auth: null, slotsOf: null, levelOf: null, levelHours: null };
function setAccount(account) {
  if (!account) return;
  deps.auth = typeof account.auth === "function" ? account.auth : null;
  deps.slotsOf = typeof account.cloudSlotsOf === "function" ? account.cloudSlotsOf : null;
  deps.levelOf = typeof account.levelOf === "function" ? account.levelOf : null;
  deps.levelHours = Array.isArray(account.LEVEL_HOURS) ? account.LEVEL_HOURS : null;
}

/* ---------- 小工具 ---------- */
function sendJson(res, status, obj) {
  const buf = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": buf.length,
    "Cache-Control": "no-store",
  });
  res.end(buf);
}
function readJson(req, limit) {
  return new Promise((resolve) => {
    let buf = "";
    let over = false;
    req.on("data", (c) => {
      if (over) return;
      buf += c;
      if (buf.length > (limit || 64 * 1024)) { over = true; buf = ""; }
    });
    req.on("end", () => {
      if (over) return resolve(null);
      try { resolve(buf ? JSON.parse(buf) : {}); } catch (e) { resolve(null); }
    });
    req.on("error", () => resolve(null));
  });
}
function tokenOf(req, url) {
  return (req.headers["x-token"] || url.searchParams.get("token") || "").toString();
}
function auth(req, url) {
  if (!deps.auth) return null;
  try { return deps.auth(tokenOf(req, url)); } catch (e) { return null; }
}
function slotsOf(acc) {
  try {
    if (deps.slotsOf) return deps.slotsOf(acc);
  } catch (e) {}
  return 4;
}
function levelOf(acc) {
  try {
    if (deps.levelOf) return deps.levelOf(acc);
  } catch (e) {}
  return 1;
}
function acctDir(acc) {
  // acc.id 是服务端生成的 12 位 hex，这里再做一次白名单过滤，杜绝路径穿越
  const id = String(acc.id || "").replace(/[^a-f0-9]/gi, "");
  if (!id) throw new Error("bad-account-id");
  return path.join(SAVE_ROOT, id);
}
function safeName(s) {
  const t = String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, "").trim();
  return t.slice(0, MAX_WORLD_NAME) || "未命名世界";
}
function humanBytes(n) {
  n = Number(n) || 0;
  if (n >= 1073741824) return (n / 1073741824).toFixed(2) + " GB";
  if (n >= 1048576) return (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + " MB";
  if (n >= 1024) return Math.round(n / 1024) + " KB";
  return n + " B";
}

/* ---------- 索引 ---------- */
function indexPath(acc) { return path.join(acctDir(acc), "index.json"); }
function readIndex(acc) {
  const p = indexPath(acc);
  try {
    const j = JSON.parse(fs.readFileSync(p, "utf8"));
    if (j && Array.isArray(j.saves)) return j;
  } catch (e) {}
  return { v: 1, saves: [] };
}
function writeIndex(acc, idx) {
  const dir = acctDir(acc);
  fs.mkdirSync(dir, { recursive: true });
  const p = indexPath(acc);
  const tmp = p + ".tmp-" + crypto.randomBytes(4).toString("hex");
  fs.writeFileSync(tmp, JSON.stringify(idx, null, 2));
  try { fs.renameSync(tmp, p); }
  catch (e) { try { fs.unlinkSync(tmp); } catch (_) {} throw e; }
}
function slotFile(acc, slot) { return path.join(acctDir(acc), "slot-" + slot + ".world"); }
function pubSave(s) {
  return {
    slot: s.slot,
    world: s.world,
    size: s.size,
    sizeText: humanBytes(s.size),
    ts: s.ts,
    version: s.version || "",
    gameMode: s.gameMode || "",
    playSeconds: s.playSeconds || 0,
  };
}
function listSaves(acc) {
  const slots = slotsOf(acc);
  const idx = readIndex(acc);
  const out = [];
  let used = 0;
  for (const s of idx.saves) {
    const n = Number(s.slot);
    if (!(n >= 1 && n <= slots)) continue;   // 超出当前槽位上限的历史档不展示
    let st = null;
    try { st = fs.statSync(slotFile(acc, n)); } catch (e) {}
    if (!st) continue;                        // 索引有、文件没了：跳过（下次上传可覆盖）
    out.push(pubSave({ ...s, slot: n, size: st.size, ts: s.ts || st.mtimeMs }));
    used += st.size;
  }
  out.sort((a, b) => a.slot - b.slot);
  return { slots, level: levelOf(acc), saves: out, usedBytes: used, usedText: humanBytes(used) };
}

/* ---------- 上传 ---------- */
function upload(req, res, url, acc) {
  const slot = parseInt(url.searchParams.get("slot") || "0", 10);
  const slots = slotsOf(acc);
  if (!(slot >= 1 && slot <= slots)) {
    return sendJson(res, 400, { ok: false, error: "云存档槽位不可用（当前账号可用 " + slots + " 格）" });
  }
  const len = parseInt(req.headers["content-length"] || "0", 10);
  if (len && len > MAX_BYTES) {
    return sendJson(res, 413, { ok: false, error: "存档超过 512MB 上限，无法上传" });
  }
  const dir = acctDir(acc);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, ".up-" + crypto.randomBytes(6).toString("hex"));
  let total = 0;
  let tooBig = false;
  const limiter = new Transform({
    transform(chunk, _enc, cb) {
      total += chunk.length;
      if (total > MAX_BYTES) { tooBig = true; return cb(new Error("too-large")); }
      cb(null, chunk);
    },
  });
  const out = fs.createWriteStream(tmp);
  pipeline(req, limiter, out, (err) => {
    if (err || tooBig) {
      try { fs.unlinkSync(tmp); } catch (e) {}
      if (!res.headersSent) {
        sendJson(res, tooBig ? 413 : 400, { ok: false, error: tooBig ? "存档超过 512MB 上限" : "上传中断，请重试" });
      }
      return;
    }
    if (!total) {
      try { fs.unlinkSync(tmp); } catch (e) {}
      return sendJson(res, 400, { ok: false, error: "空存档，已忽略" });
    }
    // 文件头校验：世界备份是 gzip 流（1F 8B），或未压缩的 MCWORLD 归档（"MCWORLD\\0"）。
    // 不匹配的多半是把别的文件改了后缀，直接拒绝，避免云盘被当图床。
    try {
      const fd = fs.openSync(tmp, "r");
      const b = Buffer.alloc(8);
      const n = fs.readSync(fd, b, 0, 8, 0);
      fs.closeSync(fd);
      const gzip = n >= 2 && b[0] === 0x1f && b[1] === 0x8b;
      const magic = n >= 8 && b.toString("latin1") === "MCWORLD\u0000";
      if (!gzip && !magic) {
        try { fs.unlinkSync(tmp); } catch (e) {}
        return sendJson(res, 400, { ok: false, error: "不是有效的世界备份文件（.world）" });
      }
    } catch (e) { /* 校验失败不阻断，交给后续导入流程判断 */ }

    const world = safeName(url.searchParams.get("world") || "");
    const version = String(url.searchParams.get("version") || "").slice(0, 24);
    const gameMode = String(url.searchParams.get("mode") || "").slice(0, 24);
    const playSeconds = Math.max(0, Math.min(1e9, Number(url.searchParams.get("play") || 0) || 0));
    try {
      try { fs.unlinkSync(slotFile(acc, slot)); } catch (e) {}
      fs.renameSync(tmp, slotFile(acc, slot));
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch (_) {}
      return sendJson(res, 500, { ok: false, error: "存档写入失败，请稍后重试" });
    }
    const idx = readIndex(acc);
    idx.saves = idx.saves.filter((s) => Number(s.slot) !== slot);
    const rec = { slot, world, size: total, ts: Date.now(), version, gameMode, playSeconds };
    idx.saves.push(rec);
    try { writeIndex(acc, idx); }
    catch (e) { return sendJson(res, 500, { ok: false, error: "索引写入失败，请稍后重试" }); }
    sendJson(res, 200, { ok: true, save: pubSave(rec), slots, usedBytes: idx.saves.reduce((n, s) => n + (Number(s.size) || 0), 0) });
  });
}

/* ---------- 下载 ---------- */
function download(req, res, url, acc) {
  const slot = parseInt(url.searchParams.get("slot") || "0", 10);
  const slots = slotsOf(acc);
  if (!(slot >= 1 && slot <= slots)) return sendJson(res, 400, { ok: false, error: "槽位无效" });
  const f = slotFile(acc, slot);
  let st = null;
  try { st = fs.statSync(f); } catch (e) {}
  if (!st || !st.isFile()) return sendJson(res, 404, { ok: false, error: "该槽位还没有云存档" });
  const idx = readIndex(acc);
  const rec = idx.saves.find((s) => Number(s.slot) === slot) || {};
  const name = safeName(rec.world || "cloud-save") + ".world";
  const ascii = "cloud-save-" + slot + ".world";
  res.writeHead(200, {
    "Content-Type": "application/octet-stream",
    "Content-Length": st.size,
    "Content-Disposition": 'attachment; filename="' + ascii + '"; filename*=UTF-8\'\'' + encodeURIComponent(name),
    "Cache-Control": "no-store",
  });
  const rs = fs.createReadStream(f);
  rs.on("error", () => { try { res.destroy(); } catch (e) {} });
  rs.pipe(res);
}

/* ---------- 删除 / 重命名 ---------- */
async function remove(req, res, acc) {
  const b = await readJson(req);
  if (!b) return sendJson(res, 400, { ok: false, error: "请求格式错误" });
  const slot = parseInt(b.slot, 10);
  const slots = slotsOf(acc);
  if (!(slot >= 1 && slot <= slots)) return sendJson(res, 400, { ok: false, error: "槽位无效" });
  try { fs.unlinkSync(slotFile(acc, slot)); } catch (e) {}
  const idx = readIndex(acc);
  idx.saves = idx.saves.filter((s) => Number(s.slot) !== slot);
  writeIndex(acc, idx);
  return sendJson(res, 200, { ok: true, slots, ...listSaves(acc) });
}
async function rename(req, res, acc) {
  const b = await readJson(req);
  if (!b) return sendJson(res, 400, { ok: false, error: "请求格式错误" });
  const slot = parseInt(b.slot, 10);
  const slots = slotsOf(acc);
  if (!(slot >= 1 && slot <= slots)) return sendJson(res, 400, { ok: false, error: "槽位无效" });
  const idx = readIndex(acc);
  const rec = idx.saves.find((s) => Number(s.slot) === slot);
  if (!rec) return sendJson(res, 404, { ok: false, error: "该槽位还没有云存档" });
  rec.world = safeName(b.world);
  writeIndex(acc, idx);
  return sendJson(res, 200, { ok: true, save: pubSave(rec), ...listSaves(acc) });
}

/* ---------- 路由 ---------- */
async function handle(req, res, url) {
  const p = url.pathname;
  if (!p.startsWith("/api/cloud-save")) return false;

  const acc = auth(req, url);
  if (!acc) { sendJson(res, 401, { ok: false, error: "请先登录账号" }); return true; }

  if (p === "/api/cloud-save/list" && req.method === "GET") {
    const l = listSaves(acc);
    const lv = l.level;
    const hours = deps.levelHours || [];
    sendJson(res, 200, {
      ok: true, level: lv, slots: l.slots, usedBytes: l.usedBytes, usedText: l.usedText,
      maxBytes: MAX_BYTES,
      levelHours: hours,
      nextLevelHours: lv < hours.length ? hours[lv] : null,
      playSeconds: Math.floor(Number(acc.playSeconds) || 0),
      account: { username: acc.username, code: acc.code },
      saves: l.saves,
    });
    return true;
  }
  if (p === "/api/cloud-save/upload" && req.method === "POST") { upload(req, res, url, acc); return true; }
  if (p === "/api/cloud-save/download" && req.method === "GET") { download(req, res, url, acc); return true; }
  if (p === "/api/cloud-save/delete" && req.method === "POST") { await remove(req, res, acc); return true; }
  if (p === "/api/cloud-save/rename" && req.method === "POST") { await rename(req, res, acc); return true; }

  sendJson(res, 404, { ok: false, error: "接口不存在" });
  return true;
}

module.exports = { handle, setAccount, MAX_BYTES };
