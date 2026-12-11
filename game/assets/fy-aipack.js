/* fy-aipack.js — 「AI 技能包」介绍与下载（全屏弹窗 · 原版 UI 风格）
 * ------------------------------------------------------------------
 * 入口：标题屏「更多选项」→「AI 技能包…」，调用 window.__fyAiPack.open()。
 * 内容：两个 AI Agent 技能（AI 陪玩 / 做模组）的能力说明、安装步骤与下载。
 * 文件：game/download/fangyu-ai-skills-2.0.zip（与本页面同源，离线包内也能下）。
 */
(function () {
  "use strict";
  var W = window, D = document;
  var $ = function (s, r) { return (r || D).querySelector(s); };
  /* 下载地址：同源部署用当前域名，Toy 容器内回到自己的服务器；
     技能包不放进 Toy 包（平台白名单不含 zip），由服务器的 /download 路由提供。 */
  var ZIP = (function () {
    var h = String(W.__FY_SERVER_HOST__ || "");
    if (!h || /(^|\.)(bilibili|bilibilitoy)\.com$/i.test(h)) h = location.host;
    var isLocal = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:\d+)?$/i.test(h);
    var base = /^https?:\/\//i.test(h) ? h.replace(/\/+$/, "")
      : (isLocal ? "http://" : "https://") + h;
    var link = base + "/download/fangyu-ai-skills-2.0.zip";
    /* 平台网关要求的入口参数由 bridge.js 统一补齐（同源才加，幂等） */
    try { if (typeof W.__fyWithCode === "function") link = W.__fyWithCode(link); } catch (e) {}
    return link;
  })();
  var CMD = "cp -r 方域纪元-技能包/* ~/.codebuddy/skills/";

  var CSS = [
    "#fyap-host{position:fixed;inset:0;z-index:2147483600;display:none;align-items:center;justify-content:center;",
    "background:rgba(4,8,7,.88);font-family:'Game CJK',system-ui,sans-serif;color:#eaf5ef}",
    "#fyap-host.open{display:flex}",
    ".fyap-panel{width:min(640px,94vw);max-height:92vh;overflow:auto;background:linear-gradient(180deg,#17211f,#0d1412);",
    "border:2px solid #c9a227;border-radius:12px;box-shadow:0 18px 60px rgba(0,0,0,.7)}",
    ".fyap-head{display:flex;align-items:center;gap:10px;padding:13px 18px;background:#20352c;border-bottom:2px solid #c9a227;",
    "position:sticky;top:0;z-index:2}",
    ".fyap-head h2{margin:0;font-size:19px;color:#ffd700;letter-spacing:1px;flex:1}",
    ".fyap-head .sub{font-size:11px;color:#9fc2ae;font-weight:400;letter-spacing:0;margin-top:2px}",
    ".fyap-x{cursor:pointer;font:13px 'Game CJK',system-ui;color:#eaf5ef;background:#2b4a3b;border:1px solid #4d7a60;",
    "border-radius:6px;padding:6px 14px}",
    ".fyap-x:hover{background:#37634e}",
    ".fyap-body{padding:16px 18px 18px}",
    ".fyap-lead{font-size:12px;line-height:1.75;color:#9fc2ae;margin:0 0 14px}",
    ".fyap-card{display:flex;gap:12px;padding:13px;margin-bottom:12px;border:1px solid #335443;border-radius:9px;",
    "background:linear-gradient(180deg,#182621,#111b17)}",
    ".fyap-ico{width:40px;height:40px;flex:0 0 40px;display:flex;align-items:center;justify-content:center;",
    "font-size:17px;font-weight:700;color:#ffd700;border-radius:9px;background:#1f3a2c;border:1px solid #4d7a60}",
    ".fyap-t{font-size:15px;color:#ffd700;font-weight:700;margin:0 0 2px}",
    ".fyap-tag{display:inline-block;font-size:10px;color:#20160a;background:#d9b44a;border-radius:10px;padding:1px 8px;margin-left:6px;",
    "vertical-align:2px;font-weight:700}",
    ".fyap-d{font-size:12px;line-height:1.7;color:#c7ded1;margin:6px 0 8px}",
    ".fyap-ul{margin:0;padding-left:16px;font-size:11.5px;line-height:1.85;color:#9fc2ae}",
    ".fyap-ul b{color:#eaf5ef;font-weight:600}",
    ".fyap-steps{font-size:12px;line-height:1.9;color:#c7ded1;margin:2px 0 0;padding-left:19px}",
    ".fyap-code{display:block;margin:7px 0 0;padding:8px 10px;background:#0b1310;border:1px dashed #4d7a60;border-radius:7px;",
    "color:#8fe6a8;font:11px/1.6 ui-monospace,Consolas,monospace;word-break:break-all}",
    ".fyap-note{font-size:11px;color:#6f8f7d;line-height:1.7;margin:10px 0 0}",
    ".fyap-foot{display:flex;align-items:center;gap:9px;margin-top:14px;flex-wrap:wrap}",
    ".fyap-btn{cursor:pointer;font:13px 'Game CJK',system-ui;color:#eaf5ef;background:#2b4a3b;border:1px solid #4d7a60;",
    "border-radius:7px;padding:8px 16px;text-decoration:none;display:inline-block}",
    ".fyap-btn:hover{background:#37634e}",
    ".fyap-btn.primary{background:#b8860b;border-color:#ffd700;color:#20160a;font-weight:700}",
    ".fyap-btn.primary:hover{background:#d4a017}",
    ".fyap-msg{flex:1;font-size:11px;color:#8fe6a8;text-align:right;min-height:14px}"
  ].join("");

  var SKILLS = [
    {
      ico: "玩",
      name: "方域纪元 · AI 陪玩",
      tag: "进游戏陪你玩",
      desc: "让 AI 以普通玩家的身份进入你的房间：它能看见视野里的方块、玩家、坐标和背包，会走动、挖掘、放置、跟随、攻击和聊天，还能执行游戏里的 26 条指令。自带完整网站运行时，AI 不需要你的项目源码，本地也能一键把服务器开起来。",
      points: [
        "<b>看</b>：视野方块、附近玩家、坐标、血量、背包",
        "<b>做</b>：移动 / 跳跃 / 挖掘 / 放置 / 跟随 / 攻击 / 发言",
        "<b>用</b>：26 条指令（<span style='color:#8fe6a8'>/give 钻石 5</span>、/tp、/enchant…）",
        "<b>开</b>：自带 server.js，线上站点免启动，本地可一键起服"
      ]
    },
    {
      ico: "模",
      name: "方域纪元 · 做模组",
      tag: "给游戏加新内容",
      desc: "基于引擎原生模组系统，从零制作物品、方块、生物、配方、贴图与门控条件，含联机同步、测试清单和发布流程。附一键脚手架，输入名字就能生成可运行的模组骨架。",
      points: [
        "<b>内容</b>：新物品 / 方块 / 生物 / 配方 / 贴图",
        "<b>机制</b>：门控条件、掉落、合成与联机同步",
        "<b>验证</b>：测试清单 + 发布流程，避免只在自己机器上能跑",
        "<b>脚手架</b>：<span style='color:#8fe6a8'>new_mod.py 我的模组</span>"
      ]
    }
  ];

  var host = null, msgEl = null;

  function ensureStyle() {
    if ($("#fyap-css")) return;
    var st = D.createElement("style");
    st.id = "fyap-css";
    st.textContent = CSS;
    D.head.appendChild(st);
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function card(s) {
    var li = s.points.map(function (p) { return "<li>" + p + "</li>"; }).join("");
    return '<div class="fyap-card"><div class="fyap-ico">' + s.ico + "</div><div style='flex:1;min-width:0'>" +
      '<div class="fyap-t">' + esc(s.name) + '<span class="fyap-tag">' + esc(s.tag) + "</span></div>" +
      '<div class="fyap-d">' + esc(s.desc) + "</div>" +
      '<ul class="fyap-ul">' + li + "</ul></div></div>";
  }
  function toast(text, bad) {
    if (!msgEl) return;
    msgEl.textContent = text || "";
    msgEl.style.color = bad ? "#ff9a8a" : "#8fe6a8";
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { if (msgEl) msgEl.textContent = ""; }, 2600);
  }
  function copyCmd() {
    var done = function () { toast("安装命令已复制"); };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(CMD).then(done, function () { fallbackCopy(); });
        return;
      }
    } catch (e) {}
    fallbackCopy();
    function fallbackCopy() {
      try {
        var ta = D.createElement("textarea");
        ta.value = CMD; ta.style.position = "fixed"; ta.style.opacity = "0";
        D.body.appendChild(ta); ta.select(); D.execCommand("copy"); D.body.removeChild(ta);
        done();
      } catch (e) { toast("复制失败，请手动选择命令", true); }
    }
  }
  function ensurePanel() {
    if (host) return;
    ensureStyle();
    host = D.createElement("div");
    host.id = "fyap-host";
    host.innerHTML =
      '<div class="fyap-panel">' +
        '<div class="fyap-head"><div style="flex:1"><h2>AI 技能包</h2>' +
          '<div class="sub">给你的 AI 助手装上「进游戏陪玩」和「做模组」两套能力</div></div>' +
          '<button class="fyap-x" data-close="1">关闭</button></div>' +
        '<div class="fyap-body">' +
          '<p class="fyap-lead">技能包里有 2 个 AI Agent Skill，安装后任何支持技能的 AI 助手（Claude Code / CodeBuddy / Cursor 等）都能直接调用：说一句「让 AI 陪我玩」或「给游戏加个模组」，它会自己读技能文档、起服务、进房间或写模组。</p>' +
          SKILLS.map(card).join("") +
          '<div style="font-size:13px;color:#ffd700;font-weight:700;margin:4px 0 6px">安装（3 步）</div>' +
          '<ol class="fyap-steps">' +
            "<li>点下面的「下载技能包」，解压得到 <b>方域纪元-技能包/</b></li>" +
            "<li>把里面两个目录复制到技能目录：" +
              '<code class="fyap-code">' + esc(CMD) + "</code></li>" +
            '<li>对 AI 说「让 AI 陪我玩」或「给游戏加个模组」即可</li>' +
          "</ol>" +
          '<p class="fyap-note">依赖：Python 3.9+、Playwright + Chromium；仅当需要本地起服务器时才要 Node.js 18+。' +
          " 技能包内已写入本服地址，下载即用；线上站点无需启动任何服务。若当前浏览器不支持直接下载，点按钮后在新页面里保存即可。</p>" +
          '<div class="fyap-foot">' +
            '<a class="fyap-btn primary" href="' + ZIP + '" download="方域纪元-技能包2.0.zip" target="_blank" rel="noopener">下载技能包（8.0 MB）</a>' +
            '<button class="fyap-btn" data-copy="1">复制安装命令</button>' +
            '<span class="fyap-msg"></span>' +
          "</div>" +
        "</div>" +
      "</div>";
    D.body.appendChild(host);
    msgEl = $(".fyap-msg", host);
    host.addEventListener("click", function (e) {
      var t = e.target;
      if (!t) return;
      if (t.getAttribute("data-close") || t === host) { close(); return; }
      if (t.getAttribute("data-copy")) { copyCmd(); }
    });
  }
  function open() {
    ensurePanel();
    host.classList.add("open");
    host.scrollTop = 0;
  }
  function close() {
    if (host) host.classList.remove("open");
  }

  W.__fyAiPack = { open: open, close: close, zip: ZIP, version: "2.0" };
})();
