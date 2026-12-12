/* fy-audio-guard.js — 背景音乐“叠音”兜底（单实例 + 单声部）
 * ------------------------------------------------------------------
 * 现象：部分端（B站 内置浏览器 / 反复进出世界）会同时响两路 BGM。
 * 成因有两类，这里都兜住：
 *  ① 引擎换曲/切场景时旧声部没有真正让位（竞态：两路 playMusic 并发）；
 *  ② 页面里出现第二个游戏实例（旧实例被顶掉后仍在跑自己的音乐）。
 * 做法：
 *  - 每个游戏实例只保留“最新一路”音乐声部，发现两路同时 started 就停掉旧的；
 *  - window.__game 换实例时，立刻停掉旧实例的音乐；旧实例之后想再播 BGM 一律拒绝。
 * 只接管 playMusic（背景音乐），不碰音效、环境音、语音，失败全部静默。
 */
(function () {
  "use strict";
  var W = window;
  var curGame = null;

  function hook(g) {
    var s = g && g.sound;
    if (!s || s.__fyAudioGuard) return;
    s.__fyAudioGuard = true;
    var voices = [];

    function liveVoices() {
      var out = [];
      for (var i = 0; i < voices.length; i++) {
        var v = voices[i];
        try {
          if (!v || v.disposed) continue;
          if (v.player && v.player.state === "started") out.push(v);
        } catch (e) { }
      }
      return out;
    }

    var orig = s.playMusic;
    if (typeof orig === "function") {
      s.playMusic = function () {
        /* 旧实例：被新游戏顶掉后不许再放 BGM */
        if (W.__game && g !== W.__game) {
          try { s.stopMusic(); } catch (e) { }
          return Promise.resolve();
        }
        var p = orig.apply(s, arguments);
        var grab = function () {
          try {
            if (s.musicSource && voices.indexOf(s.musicSource) < 0) voices.push(s.musicSource);
          } catch (e) { }
        };
        if (p && typeof p.then === "function") p.then(grab, grab);
        else setTimeout(grab, 300);
        return p;
      };
    }

    setInterval(function () {
      try {
        if (W.__game && g !== W.__game) {
          if (s.musicPlaying) s.stopMusic();
          return;
        }
        var lv = liveVoices();
        if (lv.length > 1) {
          /* 只留最新一路，旧的全部停掉 */
          for (var i = 0; i < lv.length - 1; i++) {
            try { lv[i].stop(); } catch (e) { }
          }
        }
      } catch (e) { }
    }, 800);
  }

  setInterval(function () {
    var g = W.__game;
    if (g && g !== curGame) {
      if (curGame && curGame.sound) {
        try { curGame.sound.stopMusic(); } catch (e) { }
      }
      curGame = g;
      hook(g);
    }
  }, 400);
})();
