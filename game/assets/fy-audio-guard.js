/* fy-audio-guard.js — 背景音乐“单声部”守卫 v4
 * ------------------------------------------------------------------
 * 现象：同一时刻两路 BGM 一起响（进出世界 / 切场景 / 开音乐播放器 / 重开游戏）。
 *
 * 实测根因（2026-12-12，Chromium + WebAudio 图探针，Tone.js v15.1.22）：
 *  两首曲子几乎同时被 playMusic 调度（相差约 200ms）。Tone.Player.start() 是异步
 *  落地的，后一首的 stopSource() 去 stop 前一首时，前一首的 _startTime 还没写好，
 *  Tone 的断言抛错，被引擎自己的 try{}catch{} 吞掉，然后无论如何都把
 *  musicSource 置成 null —— 声音却已经（或即将）在放。
 *  从此 musicSource=null、musicPlaying=false，stopMusic() 变成空操作：
 *    · 前一首永远停不下来；
 *    · 音乐播放器开播时压不掉它；
 *    · 新曲再起 → 两路叠着响，重启游戏也带不走。
 *  另外 ManagedVoice.stop() 自带约 2 秒淡出，切换瞬间本来也会重叠一段。
 *
 * 做法（直接管到 AudioBufferSourceNode，不再相信引擎的“已停止”）：
 *  1. 登记每一个时长 >30 秒的音频源（BGM 都是整段几十秒，音效不会这么长）；
 *  2. 每 200ms 巡检：多于 1 路 → 只留最新一路，旧的直接 node.stop(0) 断掉；
 *  3. 播放器占用期间（window.__fyMusicDuck）→ 引擎偷偷起的 BGM 一律断掉；
 *  4. 同时接管 musicSource：引擎置空时顺手把上一路硬停，并在这路其实还在放时
 *     把引用还回去，让引擎自己的 stopMusic 重新可用。
 * 只动背景音乐这类长音频，不碰音效（都很短）、语音（走 WebRTC）、播放器（HTMLAudio）。
 */
(function () {
  "use strict";
  var W = window;
  var seq = 0;
  var nodes = [];          // { node, dur, seq, alive }
  var curSound = null, curGame = null;

  function nowMs() {
    try { return W.performance.now(); } catch (e) { return Date.now(); }
  }

  /* ① 源级登记：BGM 都是整段几十秒以上，音效不会这么长 */
  var AC = W.AudioContext || W.webkitAudioContext;
  if (AC && AC.prototype && AC.prototype.createBufferSource) {
    var origCBS = AC.prototype.createBufferSource;
    AC.prototype.createBufferSource = function () {
      var node = origCBS.apply(this, arguments);
      var rec = null;
      var os = node.start, ost = node.stop;
      node.start = function () {
        try {
          var dur = node.buffer ? node.buffer.duration : 0;
          if (dur > 30) {
            rec = { node: node, dur: dur, seq: ++seq, alive: true, t: nowMs() };
            nodes.push(rec);
            if (nodes.length > 24) nodes.shift();
            try { node.addEventListener("ended", function () { if (rec) rec.alive = false; }); } catch (e) { }
          }
        } catch (e) { }
        return os.apply(node, arguments);
      };
      node.stop = function () {
        if (rec) rec.alive = false;
        return ost.apply(node, arguments);
      };
      return node;
    };
  }

  function pruneNodes() {
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      var r = nodes[i];
      if (r && r.alive && r.node) out.push(r);
    }
    nodes = out;
    return out;
  }

  function stopRec(r) {
    if (!r || !r.node) return;
    r.alive = false;
    try { r.node.onended = null; } catch (e) { }
    try { r.node.stop(0); } catch (e) { }
  }

  /* ② 每 200ms：多路只留最新；播放器占用时全清 */
  setInterval(function () {
    try {
      var live = pruneNodes();
      if (!live.length) return;
      if (W.__fyMusicDuck) {
        for (var d = 0; d < live.length; d++) stopRec(live[d]);
        return;
      }
      if (live.length > 1) {
        live.sort(function (a, b) { return a.seq - b.seq; });
        for (var i = 0; i < live.length - 1; i++) stopRec(live[i]);
      }
    } catch (e) { }
  }, 200);

  /* ③ Sound 层：接管 musicSource，让引擎自己的状态别撒谎 */
  function hook(g, s) {
    if (!s || s.__fyAudioGuard) return;
    s.__fyAudioGuard = true;

    var voices = [], last = null, born = 0;

    function isLive(v) {
      try {
        if (!v || v.disposed) return false;
        var p = v.player;
        if (!p) return false;
        if (p.state === "started" || p.state === "playing") return true;
        return !!(p._activeSources && p._activeSources.length);
      } catch (e) { return false; }
    }

    function hardKill(v) {
      if (!v) return;
      try { if (v.gainControl && v.gainControl.gain) v.gainControl.gain.value = 0; } catch (e) { }
      try { if (v.volumeNode && v.volumeNode.gain) v.volumeNode.gain.value = 0; } catch (e) { }
      try {
        var p = v.player;
        if (p) {
          try { if (p.output && p.output.gain && typeof p.output.gain.value === "number") p.output.gain.value = 0; } catch (e) { }
          var arr = p._activeSources;
          if (arr && arr.length) {
            for (var i = 0; i < arr.length; i++) {
              var src = arr[i];
              try { src.onended = null; } catch (e) { }
              try { src.stop(0); } catch (e) { }
            }
          }
        }
      } catch (e) { }
      try { if (typeof v.stop === "function") v.stop(); } catch (e) { }
    }

    function register(v) {
      if (!v) return;
      last = v;
      for (var i = 0; i < voices.length; i++) if (voices[i] === v) return;
      try { v.__fyBorn = ++born; } catch (e) { }
      voices.push(v);
      if (voices.length > 12) voices.shift();
    }

    try {
      var _src = s.musicSource;
      Object.defineProperty(s, "musicSource", {
        configurable: true, enumerable: true,
        get: function () { return _src; },
        set: function (v) {
          if (v) {
            _src = v;
            register(v);
          } else {
            var old = last;
            last = null;
            _src = null;
            if (old) hardKill(old);      /* 引擎说停了，就真的停 */
          }
        }
      });
      if (_src) register(_src);
    } catch (e) { }

    var oPlay = s.playMusic;
    if (typeof oPlay === "function") {
      s.playMusic = function () {
        try {
          for (var i = 0; i < voices.length; i++) if (voices[i] !== last) hardKill(voices[i]);
        } catch (e) { }
        var p = oPlay.apply(s, arguments);
        var grab = function () { try { if (s.musicSource) register(s.musicSource); } catch (e) { } };
        if (p && typeof p.then === "function") p.then(grab, grab);
        else setTimeout(grab, 300);
        return p;
      };
    }

    var oStop = s.stopMusic;
    if (typeof oStop === "function") {
      s.stopMusic = function () {
        var r;
        try { r = oStop.apply(s, arguments); } catch (e) { }
        try {
          for (var i = 0; i < voices.length; i++) hardKill(voices[i]);
          voices = []; last = null;
        } catch (e) { }
        return r;
      };
    }

    /* 引擎把 musicSource 丢了、但底层确实还有源在响 → 指回去，恢复 stopMusic 能力 */
    setInterval(function () {
      try {
        if (W.__game && g !== W.__game) return;
        if (s.musicSource || W.__fyMusicDuck) return;
        var live = [];
        for (var i = 0; i < voices.length; i++) if (isLive(voices[i])) live.push(voices[i]);
        voices = live;
        if (live.length !== 1) return;
        var v = live[0], st = "";
        try { st = v.player && v.player.state; } catch (e) { }
        if (st === "started" || st === "playing") {
          s.musicSource = v;
          try { if (!s.musicGain && v.gainControl) s.musicGain = v.gainControl; } catch (e) { }
          try { if (!s.musicPlaying) s.musicPlaying = true; } catch (e) { }
        }
      } catch (e) { }
    }, 400);
  }

  setInterval(function () {
    var g = W.__game;
    if (!g) return;
    var s = g.sound;
    if (s && s !== curSound) {
      if (curSound) {
        try { curSound.stopMusic(); } catch (e) { }
      }
      curSound = s;
      hook(g, s);
    }
    if (g !== curGame) curGame = g;
  }, 300);
})();
