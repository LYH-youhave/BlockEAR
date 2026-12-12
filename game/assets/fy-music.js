/* fy-music.js — 音乐播放器（全屏 · 原版UI风格 · 搜索收听 · 房间同听）
 * ------------------------------------------------------------------
 * 入口：标题屏「音乐播放器」按钮、暂停游戏菜单「音乐播放器」按钮，
 *       统一调用 window.__fyMusic.open()。画质引导仍在视频设置页里。
 * 接口：POST /api/music/search {name,limit} → {ok,songs:[{id,name,artists,album,duration,picUrl}]}
 *       POST /api/music/url    {id,level}  → {ok,url,name,artist,album,pic,lyric}
 *       SECRET 只在服务端，浏览器不接触。
 * 房间同听：WS /__music?role=music&room=CODE&name=NAME。房主广播播放 state，
 *       服务端盖 sentAt；房客按时间差对齐进度。中途加入由 welcome.state 同步。
 * 风格：沿用 fy-community 的原版配色（深绿 #17211f / 金 #ffd700 / 'Game CJK'）。
 */
(function () {
  "use strict";
  var W = window, D = document;
  var $ = function (s, r) { return (r || D).querySelector(s); };

  /* ---------------- 样式（原版UI风格） ---------------- */
  var CSS = [
    "#fym-style-host{position:fixed;inset:0;z-index:440;display:none;flex-direction:column;",
    "background:linear-gradient(180deg,#17211f,#0d1412);font-family:'Game CJK',system-ui,sans-serif;color:#eaf5ef}",
    "#fym-style-host.open{display:flex}",
    ".fym-head{display:flex;align-items:center;gap:12px;padding:11px 16px;background:#20352c;",
    "border-bottom:2px solid #c9a227;flex:0 0 auto}",
    ".fym-head h2{margin:0;font-size:19px;color:#ffd700;letter-spacing:1px}",
    ".fym-head .fym-room{font-size:12px;color:#9fc2ae;padding:3px 9px;border:1px solid #4d7a60;border-radius:12px}",
    ".fym-head .fym-room.live{color:#ffd700;border-color:#b8860b}",
    ".fym-spacer{flex:1}",
    ".fym-btn{cursor:pointer;font:13px 'Game CJK',system-ui;color:#eaf5ef;background:#2b4a3b;",
    "border:1px solid #4d7a60;border-radius:6px;padding:6px 14px;text-shadow:0 1px 0 #101010}",
    ".fym-btn:hover{background:#37634e}.fym-btn:disabled{opacity:.45;cursor:not-allowed}",
    ".fym-btn.primary{background:#b8860b;border-color:#ffd700;color:#20160a;font-weight:700;text-shadow:none}",
    ".fym-body{flex:1;display:flex;min-height:0;overflow:hidden}",
    ".fym-left{width:min(420px,42vw);display:flex;flex-direction:column;border-right:1px solid #33503f;min-height:0}",
    ".fym-search{display:flex;gap:8px;padding:12px;border-bottom:1px solid #33503f}",
    ".fym-search input{flex:1;min-width:0;background:#101a17;border:1px solid #4d7a60;border-radius:6px;",
    "padding:8px 10px;color:#eaf5ef;font:14px 'Game CJK',system-ui}",
    ".fym-list{flex:1;overflow:auto;padding:6px}",
    ".fym-item{display:flex;align-items:center;gap:10px;padding:8px;border-radius:8px;cursor:pointer;border:1px solid transparent}",
    ".fym-item:hover{background:#20352c;border-color:#4d7a60}",
    ".fym-item.on{background:#1b2d20;border-color:#b8860b}",
    ".fym-cover{width:46px;height:46px;border-radius:6px;background:#101a17;border:1px solid #2a4034;",
    "object-fit:cover;flex:0 0 auto;image-rendering:auto}",
    ".fym-meta{flex:1;min-width:0}",
    ".fym-meta .n{font-size:14px;color:#eaf5ef;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".fym-meta .s{font-size:11px;color:#9fc2ae;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".fym-play{flex:0 0 auto;font-size:12px;color:#ffd700}",
    ".fym-msg{padding:10px 14px;font-size:12px;color:#9fc2ae;min-height:16px;flex:0 0 auto}",
    ".fym-msg.err{color:#ff9a8a}.fym-msg.ok{color:#8fe6a8}",
    ".fym-right{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;",
    "padding:18px;min-width:0;overflow:auto}",
    "#fym-bigcover{width:min(300px,46vh);height:min(300px,46vh);border-radius:12px;object-fit:cover;",
    "background:#101a17;border:2px solid #c9a227;box-shadow:0 12px 42px rgba(0,0,0,.55)}",
    ".fym-title{font-size:20px;color:#ffd700;margin-top:16px;text-align:center;max-width:90%;",
    "white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".fym-sub{font-size:13px;color:#9fc2ae;margin-top:5px;text-align:center}",
    ".fym-lyric{margin-top:12px;font-size:12px;line-height:1.7;color:#cfe3d5;text-align:center;",
    "max-height:96px;overflow:auto;white-space:pre-wrap;max-width:80%}",
    ".fym-ctrl{display:flex;align-items:center;gap:12px;margin-top:16px;flex-wrap:wrap;justify-content:center}",
    ".fym-ctrl .fym-btn{min-width:64px}",
    ".fym-bar{display:flex;align-items:center;gap:9px;width:min(560px,92%);margin-top:12px}",
    ".fym-bar input[type=range]{flex:1;accent-color:#b8860b}",
    ".fym-time{font-size:11px;color:#9fc2ae;min-width:38px;text-align:center}",
    ".fym-foot{display:flex;gap:9px;align-items:center;padding:10px 16px;border-top:1px solid #33503f;",
    "background:#17211f;font-size:12px;color:#9fc2ae;flex:0 0 auto;flex-wrap:wrap}",
    ".fym-foot label{display:flex;gap:6px;align-items:center;cursor:pointer}",
    ".fym-foot input{accent-color:#b8860b;width:15px;height:15px}",
    "#fym-toast{position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:460;pointer-events:none;",
    "max-width:88vw;text-align:center;font:14px/1.5 'Game CJK',system-ui,sans-serif;color:#fff;",
    "background:rgba(20,26,38,.95);border:1.5px solid #6f8bd8;padding:9px 17px;border-radius:9px;display:none}"
  ].join("");
  function ensureStyle() {
    if ($("#fym-css")) return;
    var st = D.createElement("style");
    st.id = "fym-css";
    st.textContent = CSS;
    D.head.appendChild(st);
  }

  /* ---------------- 状态 ---------------- */
  var host = null, audio = null, listEl = null, msgEl = null, qEl = null;
  var coverEl = null, titleEl = null, subEl = null, lyricEl = null;
  var seekEl = null, curTEl = null, durTEl = null, playBtn = null, roomTag = null;
  var toggleEl = null, unsyncBtn = null;
  var songs = [], curSong = null, curIndex = -1;
  /*__FY_BUILTIN__ 内置默认曲目：本地文件，打开即有、不依赖网络解析 */
  var BUILTIN = [{
    id: "builtin-yuai", name: "雨爱 (司凤版)", artists: "内置曲目",
    album: "方域纪元", duration: "2:19",
    local: "./assets/music/builtin-yuai.mp3", builtin: true,
    lyric: "[内置曲目]\n这首歌随游戏一起分发，无需网络即可播放。\n搜索栏可在线找更多歌曲（需联网）。"
  }];
  var seq = 0, pendingSeek = 0, loadingId = null;
  var cfg = { follow: true };
  try { cfg.follow = localStorage.getItem("fym-follow") !== "0"; } catch (e) {}
  function saveCfg() { try { localStorage.setItem("fym-follow", cfg.follow ? "1" : "0"); } catch (e) {} }

  var ws = null, musicId = "", isHost = false, joined = false, retry = 0, retryTimer = 0;

  /* ---------------- 工具 ---------------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function toastEl() {
    var t = $("#fym-toast");
    if (!t) { t = D.createElement("div"); t.id = "fym-toast"; D.body.appendChild(t); }
    return t;
  }
  var toastTimer = 0;
  function toast(msg, kind) {
    ensureStyle();
    var t = toastEl();
    t.textContent = msg || "";
    t.style.borderColor = kind === "err" ? "#e2766a" : kind === "ok" ? "#8fe6a8" : "#6f8bd8";
    t.style.display = msg ? "block" : "none";
    clearTimeout(toastTimer);
    if (msg) toastTimer = setTimeout(function () { t.style.display = "none"; }, 3000);
  }
  function msg(text, kind) {
    if (!msgEl) return;
    msgEl.textContent = text || "";
    msgEl.className = "fym-msg" + (kind ? " " + kind : "");
  }
  function api(path, body) {
    return fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {})
    }).then(function (r) { return r.json(); });
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    var m = Math.floor(sec / 60), s = sec % 60;
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }
  function durationToSec(d) {
    if (typeof d === "number") return d / 1000;
    var p = String(d || "").split(":"), n = 0;
    for (var i = 0; i < p.length; i++) n = n * 60 + (parseInt(p[i], 10) || 0);
    return n;
  }

  /* ---------------- 房间码（复用 fy-voice 逻辑） ---------------- */
  function roomCode() {
    var g = W.__game;
    try {
      if (g) {
        if (g.client && (g.client.code || g.client.roomCode)) return String(g.client.code || g.client.roomCode).toUpperCase();
        if (g.server && (g.server.code || g.server.roomCode)) return String(g.server.code || g.server.roomCode).toUpperCase();
        if (g.roomCode) return String(g.roomCode).toUpperCase();
      }
    } catch (e) {}
    try {
      var q = new URLSearchParams(W.location.search);
      var c = q.get("vroom") || q.get("room") || q.get("code") || q.get("roomCode");
      if (c) return String(c).trim().toUpperCase();
    } catch (e) {}
    try {
      var r = localStorage.getItem("mpx-room") || localStorage.getItem("fy-room");
      if (r) return String(r).trim().toUpperCase();
    } catch (e) {}
    return "";
  }
  function myName() {
    var g = W.__game;
    try { if (g && g.player && (g.player.profileName || g.player.name)) return String(g.player.profileName || g.player.name).slice(0, 16); } catch (e) {}
    try { var a = JSON.parse(localStorage.getItem("mpx-account") || "null"); if (a && a.username) return String(a.username).slice(0, 16); } catch (e) {}
    return "玩家";
  }
  function inRoom() { return !!(W.__game && W.__game.client); }

  /* ---------------- 同听 WS ---------------- */
  function connectMusic() {
    var code = roomCode();
    if (!code || !cfg.follow) return;
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
    var proto = W.location.protocol === "https:" ? "wss" : "ws";
    var url = proto + "://" + (W.__FY_RELAY_HOST__ || W.location.host) + "/__music?role=music&room=" +
              encodeURIComponent(code) + "&name=" + encodeURIComponent(myName());
    var sock;
    try { sock = new W.WebSocket(url); ws = sock; } catch (e) { return; }
    sock.onopen = function () { if (ws === sock) retry = 0; };
    sock.onmessage = function (ev) {
      if (ws !== sock || !cfg.follow) return;
      var m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (!m) return;
      if (m.t === "welcome") {
        musicId = m.id; isHost = !!m.isHost; joined = true;
        updateRoomTag();
        if (m.state) applyState(m.state, m.sentAt || Date.now());
        else if (isHost) sendState();
        return;
      }
      if (m.t === "promote") { isHost = true; updateRoomTag(); toast("你已成为房间音乐播放者", "ok"); return; }
      if (m.t === "state") { applyState(m.state, m.sentAt || Date.now()); return; }
    };
    sock.onclose = function () {
      if (ws !== sock) return;
      ws = null; joined = false; isHost = false; updateRoomTag();
      clearTimeout(retryTimer);
      retryTimer = setTimeout(function () { if (host && host.classList.contains("open") && cfg.follow) connectMusic(); }, Math.min(8000, 1000 * (++retry)));
    };
    sock.onerror = function () {};
  }
  function wsSend(obj) { if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(obj)); } catch (e) {} } }
  function updateRoomTag() {
    if (!roomTag) return;
    var code = roomCode();
    if (!cfg.follow) { roomTag.textContent = "同听已关"; roomTag.className = "fym-room"; }
    else if (!code) { roomTag.textContent = "单人模式"; roomTag.className = "fym-room"; }
    else if (joined) { roomTag.textContent = (isHost ? "房间 " + code + " · 我在播放" : "房间 " + code + " · 同听中"); roomTag.className = "fym-room live"; }
    else { roomTag.textContent = "房间 " + code + " · 连接中"; roomTag.className = "fym-room"; }
  }
  function sendState() {
    if (!joined || !isHost) return;
    var playing = !!(audio && !audio.paused);
    var pos = audio ? audio.currentTime : 0;
    var st = { song: curSong, pos: pos, playing: playing, seq: ++seq };
    if (curSong && curSong.local && curSong.url) st.localUrl = curSong.url;  // 房客用各自本地文件对齐
    wsSend({ t: "state", song: st.song, pos: st.pos, playing: st.playing, seq: st.seq, localUrl: st.localUrl || null });
  }
  function applyState(st, sentAt) {
    if (!st || !cfg.follow) return;
    if (isHost) return;  // 房主自己的状态不被远端覆盖
    if (st.seq && st.seq < (applyState.lastSeq || 0)) return;
    applyState.lastSeq = st.seq || 0;
    var s = st.song;
    var idOf = function (x) { return x ? (x.id != null ? x.id : x.name) : null; };
    var curId = idOf(curSong);
    var newId = idOf(s);
    var songIsLocal = !!(s && s.local && s.url);
    var sameLocal = (st.localUrl || songIsLocal) && curSong && curSong.local &&
      /builtin-yuai\.mp3$/.test(String(st.localUrl || (s && s.url) || ""));
    var needLoad = s && !sameLocal && String(newId) !== String(curId) && !(s.url && audio && audio.src === s.url);
    var doPlay = function () {
      // 同听内置曲目：房客若手上不是这首，切到本地同名文件再对齐进度
      if ((st.localUrl || songIsLocal) && !sameLocal) {
        var lb = { id: s.id || "builtin-yuai", name: s.name || "内置曲目", artist: s.artist || s.artists || "",
          album: s.album || "", pic: "", lyric: s.lyric || "", duration: s.duration || "",
          url: "./assets/music/builtin-yuai.mp3", local: true };
        applySong(lb, s.duration);
      }
      var lead = Math.max(0, (Date.now() - (sentAt || Date.now())) / 1000);
      var target = (st.pos || 0) + (st.playing ? lead : 0);
      try { if (audio.readyState >= 1 && Math.abs((audio.currentTime || 0) - target) > 1.2) audio.currentTime = target; }
      catch (e) { pendingSeek = target; }
      if (audio.readyState < 1) pendingSeek = target;
      if (st.playing) playAudio(); else pauseAudio();
    };
    if (needLoad) {
      if (loadingId === String(newId)) { doPlay(); return; }  // 解析中，避免并发重复请求
      loadingId = String(newId);
      loadSong(s, true, function () { loadingId = null; doPlay(); });
    } else if (!s) {
      if (audio) pauseAudio();
    } else {
      doPlay();
    }
  }

  /* ---------------- 播放 ---------------- */
  function ensureAudio() {
    if (audio) return audio;
    audio = new W.Audio();
    audio.preload = "metadata";
    audio.addEventListener("timeupdate", function () {
      if (seekEl && audio.duration && isFinite(audio.duration)) seekEl.value = String(Math.min(100, audio.currentTime / audio.duration * 100));
      if (curTEl) curTEl.textContent = fmtTime(audio.currentTime);
    });
    audio.addEventListener("loadedmetadata", function () {
      if (durTEl) durTEl.textContent = fmtTime(audio.duration);
      if (pendingSeek > 0 && isFinite(audio.duration)) {
        try { audio.currentTime = Math.min(pendingSeek, audio.duration - 0.5); } catch (e) {}
        pendingSeek = 0;
      }
      updatePlayBtn();
    });
    audio.addEventListener("ended", function () { updatePlayBtn(); nextSong(); });
    audio.addEventListener("error", function () {
      msg("音频加载失败：可能是直链过期或版权限制，请重新点歌", "err");
      updatePlayBtn();
    });
    audio.addEventListener("play", function () { duckGameMusic(true); updatePlayBtn(); });
    audio.addEventListener("pause", function () { duckGameMusic(false); updatePlayBtn(); });
    return audio;
  }
  function playAudio() {
    ensureAudio();
    duckGameMusic(true);   /* 播放器出声时压掉引擎原生 BGM，避免两首音乐重叠 */
    var p = audio.play();
    if (p && p.catch) p.catch(function (e) {
      duckGameMusic(false); /* 播放失败（如媒体限制）→ 立刻恢复原生 BGM */
      if (e && e.name === "NotAllowedError") {
        msg("浏览器需要你点一下才能播放：点「播放」继续", "err");
        if (unsyncBtn) unsyncBtn.style.display = "";
      }
    });
  }
  /* ---------------- 压制游戏原生背景音乐 ----------------
   * 引擎自带 BGM（opts.musicVolume 分类）会与播放器同时响，造成重叠。
   * 播放器播放时：停掉引擎当前 BGM 并把该分类音量压到 0；
   * 暂停/停止/播放失败时：恢复用户原来的音量设置。
   * 用 bgmOwner 记录被压制的游戏实例，退出世界后重新进入也不会残留静音。 */
  var bgmSavedVolume = null;   // null = 当前未压制
  var bgmOwner = null;         // 被压制的游戏实例
  function duckGameMusic(on) {
    try {
      var g = W.__game;
      if (on) {
        W.__fyMusicDuck = true;   /* 告诉音频守卫：播放器占用中，后台 BGM 一律清掉 */
        if (!g) return;
        if (bgmSavedVolume !== null && bgmOwner === g) return;   // 已在压制同一实例
        if (bgmSavedVolume !== null && bgmOwner !== g) {          // 游戏实例已换新，旧记录作废
          bgmSavedVolume = null; bgmOwner = null;
        }
        bgmOwner = g;
        bgmSavedVolume = (g.opts && typeof g.opts.musicVolume === "number") ? g.opts.musicVolume : 1;
        if (g.sound && typeof g.sound.stopMusic === "function") { try { g.sound.stopMusic(); } catch (e) {} }
        if (g.opts) g.opts.musicVolume = 0;
      } else {
        W.__fyMusicDuck = false;
        var owner = bgmOwner, vol = bgmSavedVolume;
        bgmSavedVolume = null; bgmOwner = null;
        if (owner && owner.opts) {
          owner.opts.musicVolume = vol;
          try { if (typeof owner.saveOptions === "function") owner.saveOptions(); } catch (e) {}
        }
        /* 暂停/收回播放器后把游戏 BGM 交还给引擎：stopMusic 会重置调度，约 1.6 秒后自然起新曲 */
        if (owner && owner.sound && typeof owner.sound.stopMusic === "function") {
          try { owner.sound.stopMusic(); } catch (e) {}
        }
      }
    } catch (e) {}
  }
  function pauseAudio() { if (audio) { try { audio.pause(); } catch (e) {} } duckGameMusic(false); updatePlayBtn(); }
  function updatePlayBtn() {
    if (!playBtn) return;
    var playing = !!(audio && !audio.paused);
    playBtn.textContent = playing ? "⏸ 暂停" : "▶ 播放";
  }

  /* ---------------- 搜索 / 点歌 ---------------- */
  function doSearch() {
    var q = qEl ? qEl.value.trim() : "";
    if (!q) { msg("请输入歌名或歌手", "err"); return; }
    msg("搜索中…");
    api("/api/music/search", { name: q, limit: 20 }).then(function (j) {
      if (!j || !j.ok) { msg((j && j.error) || "搜索失败，解析服务暂时不可用", "err"); songs = []; renderList(); return; }
      var online = Array.isArray(j.songs) ? j.songs : [];
      songs = BUILTIN.concat(online);
      msg("内置曲目 1 首 · 在线 " + online.length + " 首", "ok");
      renderList();
    }).catch(function () { msg("连接解析服务失败，请稍后重试", "err"); });
  }
  function renderList() {
    if (!listEl) return;
    listEl.innerHTML = "";
    if (!songs.length) { listEl.appendChild(mkEl("div", "fym-msg", "没有结果")); return; }
    songs.forEach(function (s, i) {
      var d = mkEl("div", "fym-item" + (i === curIndex ? " on" : ""));
      var img = D.createElement("img");
      img.className = "fym-cover";
      img.alt = "";
      if (s.picUrl) img.src = s.picUrl;
      var meta = mkEl("div", "fym-meta");
      meta.appendChild(mkEl("div", "n", (i + 1) + ". " + s.name));
      meta.appendChild(mkEl("div", "s", (s.artists || "未知歌手") + (s.album ? " · " + s.album : "") + (s.duration ? " · " + s.duration : "")));
      d.appendChild(img); d.appendChild(meta);
      d.appendChild(mkEl("div", "fym-play", i === curIndex ? "♪" : "▶"));
      d.addEventListener("click", function () { pick(i); });
      listEl.appendChild(d);
    });
  }
  function mkEl(tag, cls, html) {
    var e = D.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function pick(i) {
    var s = songs[i];
    if (!s) return;
    curIndex = i;
    if (s.builtin && s.local) {
      // 内置曲目：直接用本地音频，完全不走 /api/music/url
      var bs = { id: s.id, name: s.name, artist: s.artists || "", album: s.album || "",
        pic: s.pic || "", lyric: s.lyric || "", duration: s.duration || "", url: s.local, local: true };
      applySong(bs, s.duration);
      msg("正在播放内置曲目：" + bs.name, "ok");
      playAudio(); sendState();
      renderList();
      return;
    }
    loadSong(s, false, function () { playAudio(); sendState(); });
    renderList();
  }
  function loadSong(s, isRemote, after) {
    if (!s) return;
    msg("解析音频中…");
    api("/api/music/url", { id: s.id, level: "standard" }).then(function (j) {
      if (!j || !j.ok || !j.url) { msg((j && j.error) || "这首歌拿不到音频（版权/VIP 限制）", "err"); return; }
      var song = {
        id: s.id, name: j.name || s.name, artist: j.artist || s.artists || "",
        album: j.album || s.album || "", pic: j.pic || s.picUrl || "",
        lyric: j.lyric || "", duration: s.duration || "", url: j.url
      };
      applySong(song, s.duration);
      if (after) after();
      msg("正在播放：" + song.name, "ok");
    }).catch(function () { msg("解析失败，请稍后重试", "err"); });
  }
  function applySong(song, durationHint) {
    curSong = song;
    ensureAudio();
    try { audio.src = song.url; audio.load(); } catch (e) {}
    if (coverEl) { coverEl.src = song.pic || ""; coverEl.style.display = song.pic ? "" : "none"; }
    if (titleEl) titleEl.textContent = song.name || "未知歌曲";
    if (subEl) subEl.textContent = (song.artist || "") + (song.album ? " · " + song.album : "");
    if (lyricEl) lyricEl.textContent = (song.lyric || "（暂无歌词）").replace(/\\n/g, "\n");
    if (durTEl) durTEl.textContent = durationHint && !song.url ? String(durationHint) : "--:--";
    if (curTEl) curTEl.textContent = "00:00";
    if (seekEl) seekEl.value = "0";
    updatePlayBtn();
    renderList();
  }
  function nextSong() {
    if (curIndex < 0 || curIndex >= songs.length - 1) { pauseAudio(); return; }
    pick(curIndex + 1);
  }
  function prevSong() {
    if (curIndex <= 0) return;
    pick(curIndex - 1);
  }

  /* ---------------- 面板 ---------------- */
  function ensurePanel() {
    if (host) return host;
    ensureStyle();
    host = mkEl("div", "");
    host.id = "fym-style-host";
    host.innerHTML =
      '<div class="fym-head">' +
      '  <h2>♪ 音乐播放器</h2>' +
      '  <span class="fym-room" id="fym-room">单人模式</span>' +
      '  <span class="fym-spacer"></span>' +
      '  <button class="fym-btn" id="fym-close" type="button">关闭</button>' +
      '</div>' +
      '<div class="fym-body">' +
      '  <div class="fym-left">' +
      '    <div class="fym-search">' +
      '      <input id="fym-q" type="text" maxlength="40" placeholder="搜索歌名 / 歌手">' +
      '      <button class="fym-btn primary" id="fym-search" type="button">搜索</button>' +
      '    </div>' +
      '    <div class="fym-list" id="fym-list"></div>' +
      '    <div class="fym-msg" id="fym-msg"></div>' +
      '  </div>' +
      '  <div class="fym-right">' +
      '    <img id="fym-bigcover" alt="封面">' +
      '    <div class="fym-title" id="fym-title">还没播放</div>' +
      '    <div class="fym-sub" id="fym-sub">搜索歌曲，点一下开始收听</div>' +
      '    <div class="fym-lyric" id="fym-lyric"></div>' +
      '    <div class="fym-ctrl">' +
      '      <button class="fym-btn" id="fym-prev" type="button">⏮ 上一首</button>' +
      '      <button class="fym-btn primary" id="fym-play" type="button">▶ 播放</button>' +
      '      <button class="fym-btn" id="fym-next" type="button">⏭ 下一首</button>' +
      '      <button class="fym-btn" id="fym-unsync" type="button" style="display:none">点此继续播放</button>' +
      '    </div>' +
      '    <div class="fym-bar">' +
      '      <span class="fym-time" id="fym-cur">00:00</span>' +
      '      <input type="range" id="fym-seek" min="0" max="100" value="0">' +
      '      <span class="fym-time" id="fym-dur">--:--</span>' +
      '      <input type="range" id="fym-vol" min="0" max="100" value="80" style="flex:0 0 90px">' +
      '    </div>' +
      '  </div>' +
      '</div>' +
      '<div class="fym-foot">' +
      '  <label><input type="checkbox" id="fym-toggle" checked> 联机时与房间一起听（房主播放，房客同步）</label>' +
      '  <span id="fym-hint" style="color:#6f8bd8">音乐来自第三方解析接口，版权/VIP 歌曲可能无法播放。</span>' +
      '</div>';
    D.body.appendChild(host);
    qEl = $("#fym-q", host); listEl = $("#fym-list", host); msgEl = $("#fym-msg", host);
    coverEl = $("#fym-bigcover", host); titleEl = $("#fym-title", host);
    subEl = $("#fym-sub", host); lyricEl = $("#fym-lyric", host);
    seekEl = $("#fym-seek", host); curTEl = $("#fym-cur", host); durTEl = $("#fym-dur", host);
    playBtn = $("#fym-play", host); roomTag = $("#fym-room", host);
    toggleEl = $("#fym-toggle", host); unsyncBtn = $("#fym-unsync", host);
    if (toggleEl) { toggleEl.checked = cfg.follow; toggleEl.addEventListener("change", function () {
      cfg.follow = !!this.checked; saveCfg(); updateRoomTag();
      if (!cfg.follow) { if (ws) { try { ws.close(); } catch (e) {} ws = null; } joined = false; isHost = false; }
      else if (host && host.classList.contains("open")) connectMusic();
    }); }
    $("#fym-close", host).addEventListener("click", close);
    $("#fym-search", host).addEventListener("click", doSearch);
    if (qEl) qEl.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); doSearch(); } });
    if (playBtn) playBtn.addEventListener("click", function () {
      if (!curSong || !audio || !audio.src) { msg("请先搜索并点一首歌", "err"); return; }
      if (audio.paused) { playAudio(); } else { pauseAudio(); }
      sendState();
    });
    $("#fym-prev", host).addEventListener("click", function () { prevSong(); });
    $("#fym-next", host).addEventListener("click", function () { nextSong(); });
    if (unsyncBtn) unsyncBtn.addEventListener("click", function () {
      this.style.display = "none";
      if (audio && curSong) playAudio();
    });
    if (seekEl) seekEl.addEventListener("input", function () {
      if (audio && audio.duration && isFinite(audio.duration)) {
        audio.currentTime = (parseFloat(this.value) / 100) * audio.duration;
        sendState();
      }
    });
    var vol = $("#fym-vol", host);
    if (vol) vol.addEventListener("input", function () { ensureAudio(); audio.volume = Math.max(0, Math.min(1, parseFloat(this.value) / 100)); });
    ensureAudio();
    if (audio) audio.volume = 0.8;
    return host;
  }
  function open() {
    ensurePanel();
    host.classList.add("open");
    updateRoomTag();
    // 打开即展示内置曲目，保证每个人"一打开就有歌"；在线搜索结果会追加到其后
    if (!songs.length) { songs = BUILTIN.slice(); renderList(); msg("已加载内置曲目，点一下即可播放", "ok"); }
    if (cfg.follow && roomCode()) connectMusic();
    try { if (W.__fyCommunity && W.__fyCommunity.close) W.__fyCommunity.close(); } catch (e) {}
  }
  function close() {
    if (host) host.classList.remove("open");
    /* 退出界面后台继续播放：不暂停音乐，房主同听 state 继续广播 */
  }
  D.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && host && host.classList.contains("open")) {
      e.preventDefault(); e.stopPropagation(); close();
    }
  }, true);

  W.__fyMusic = {
    open: open,
    close: close,
    toast: toast,
    get state() { return { open: !!(host && host.classList.contains("open")), playing: !!(audio && !audio.paused),
      song: curSong, code: roomCode(), isHost: isHost, joined: joined, follow: cfg.follow }; }
  };
})();
