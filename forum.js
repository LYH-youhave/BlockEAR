"use strict";
/* 论坛大厅：消息存储 + 审核 + 速率限制（内存实现，重启清空） */

const MAX_MSGS = 300;
const MAX_LEN = 160;
const msgs = [];
let seq = 0;

const rate = new Map();      // ip -> {start,count,last}
const lastText = new Map();  // ip -> {text,ts}

// 中文不当词（规范化后做子串匹配，能识别“傻 逼 / 傻*逼”这类变体）
const BAD_CJK = [
  "傻逼", "煞笔", "沙比", "妈的", "他妈", "你妈", "尼玛", "狗娘", "操你", "草你", "日你",
  "贱人", "婊子", "妓女", "嫖娼", "强奸", "裸聊", "约炮", "色情", "黄片", "赌博", "博彩",
  "毒品", "冰毒", "枪支", "炸弹", "自杀", "去死", "脑残", "智障", "弱智", "废物",
];
// 英文不当词（按词边界匹配，避免误伤普通单词）
const BAD_EN = /\b(fuck|fucking|shit|bitch|asshole|porn|nigger|rape)\b/i;

function norm(s) {
  return String(s || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, "")
    .replace(/0/g, "o").replace(/[1|]/g, "i").replace(/3/g, "e")
    .replace(/[4@]/g, "a").replace(/[5$]/g, "s").replace(/7/g, "t");
}

/** 返回 null 表示通过，否则返回拒绝原因 */
function moderate(name, text) {
  const t = String(text || "").trim();
  const n = String(name || "").trim();
  if (!n) return "请先填写昵称";
  if (n.length > 16) return "昵称过长（最多 16 字）";
  if (!t) return "内容不能为空";
  if (t.length > MAX_LEN) return `内容过长（最多 ${MAX_LEN} 字）`;
  if (/(.)\1{7,}/.test(t)) return "疑似刷屏（重复字符过多）";
  if ((t.match(/[!！?？~～]/g) || []).length > t.length * 0.6) return "疑似刷屏（符号过多）";

  const flat = norm(t);
  for (const w of BAD_CJK) if (flat.includes(w)) return "包含不当用语";
  if (BAD_EN.test(t)) return "包含不当用语";
  if (/(加|联系|私).{0,4}(微信|威信|vx|v信|qq|扣扣)/i.test(t)) return "禁止发布广告或联系方式";
  if (/https?:\/\/|www\.|\b[a-z0-9-]+\.(com|cn|net|org)\b/i.test(t)) return "禁止发布外部链接";
  return null;
}

function rateCheck(ip) {
  const now = Date.now();
  let r = rate.get(ip);
  if (!r || now - r.start > 60000) { r = { start: now, count: 0, last: 0 }; rate.set(ip, r); }
  if (now - r.last < 1200) return "发送太频繁，请稍后再试";
  if (r.count >= 20) return "本分钟发言过多，请稍后再试";
  r.last = now; r.count++;
  return null;
}

function checkDuplicate(ip, text) {
  const flat = norm(text);
  const prev = lastText.get(ip);
  if (prev && prev.text === flat && Date.now() - prev.ts < 60000) return "请勿重复发送相同内容";
  lastText.set(ip, { text: flat, ts: Date.now() });
  return null;
}

function ipOf(req) {
  return String(req.socket.remoteAddress || "?").replace(/^::ffff:/, "");
}

function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function handle(req, res, url) {
  if (url.pathname === "/api/forum" && req.method === "GET") {
    const since = Number(url.searchParams.get("since") || 0) || 0;
    const list = msgs.filter((m) => m.id > since).slice(-80);
    return send(res, 200, { ok: true, msgs: list, total: seq });
  }
  if (url.pathname === "/api/forum" && req.method === "POST") {
    let raw = "";
    let tooBig = false;
    req.on("data", (c) => {
      raw += c;
      if (raw.length > 8 * 1024) { tooBig = true; req.destroy(); }
    });
    req.on("end", () => {
      if (tooBig) return send(res, 413, { ok: false, error: "内容过大" });
      let body;
      try { body = JSON.parse(raw || "{}"); } catch { return send(res, 400, { ok: false, error: "格式错误" }); }
      const ip = ipOf(req);
      const rl = rateCheck(ip);
      if (rl) return send(res, 429, { ok: false, error: rl });

      const kind = body.kind === "recruit" ? "recruit" : "chat";
      const name = String(body.name || "").slice(0, 32);
      const text = String(body.text || "");
      const bad = moderate(name, text);
      if (bad) return send(res, 400, { ok: false, error: bad });
      const dup = checkDuplicate(ip, text);
      if (dup) return send(res, 429, { ok: false, error: dup });

      const code = /^[A-Z0-9]{6,12}$/i.test(String(body.code || "")) ? String(body.code).toUpperCase() : "";
      if (kind === "recruit" && !code) return send(res, 400, { ok: false, error: "招募必须附带有效邀请码" });

      const msg = {
        id: ++seq,
        ts: Date.now(),
        name: name.trim(),
        kind,
        text: text.trim(),
        code: kind === "recruit" ? code : "",
        world: kind === "recruit" ? String(body.world || "").slice(0, 40) : "",
      };
      msgs.push(msg);
      if (msgs.length > MAX_MSGS) msgs.splice(0, msgs.length - MAX_MSGS);
      return send(res, 200, { ok: true, id: msg.id, msg });
    });
    return;
  }
  return send(res, 404, { ok: false, error: "not found" });
}

module.exports = { handle, moderate };
