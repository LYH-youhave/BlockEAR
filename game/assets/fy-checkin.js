/* fy-checkin.js — 方域纪元 · 开服签到「冬日足迹」
 * ------------------------------------------------------------------
 * 签到场景按本项目自绘实现（冬日足迹）：
 *   夜空渐变 / 46 颗星 / 月牙 / 双层极光 / 远山雪顶 / 雪坡 / 脚印
 *   7 个礼盒（第 7 天最大、带旗）/ 礼盒上的奖励图标 / 企鹅（摇摆眨眼）
 *   70 片飘雪 / 底栏奖励框与状态 / 签到动画（跳跃→抖动→爆开→飞入框）
 * 数据仍走本项目服务端：GET /api/checkin、POST /api/checkin/claim。
 * 入口：右上角公告牌下方的「签到」小牌；皮肤库里未拥有的帽子也会跳到这里。
 */
(function () {
  "use strict";
  var W = window, D = document;
  var mask = null, cv = null, ctx = null, raf = 0, dpr = 1;
  var info = null, loading = false, busy = false, sel = null, got = null;
  var t0 = 0, key = "", U = { w: 440, h: 270 }, errMsg = "", pxScale = 1;

  /* ---------------- 素材（本项目自绘） ---------------- */
  var PENGUIN = ["..kkkk..", ".kkkkkk.", ".kWkkWk.", ".kkookk.", "kkrrrrkk", "kkWWWWrk", ".kWWWWk.", ".kWWWWk.", "..kkkk.."];
  var PAL = { k: "#1E1E26", W: "#F7F7F2", o: "#F29A2E", r: "#E8262B" };
  var BOX = [["#E8473F", "#FFE27A"], ["#4AA3E8", "#FFFFFF"], ["#5DBB63", "#E8262B"], ["#B06AE0", "#FFE27A"],
             ["#F28C38", "#FFFFFF"], ["#E85D9A", "#FFFFFF"], ["#F2C230", "#C8261E"]];
  /* ===== 探险主题视觉层（替换冬日场景）===== */

  /* ---------------- 群系表：每天随机一处 ---------------- */
  var BIOMES = [
    { key: 'forest',  name: '森林',   tag: '林间营地',   deco: 'oak',
      sky: ['#5FA8E8', '#9FD0F6', '#DCF0FF'], sun: '#FFF8D0', cloud: '#FFFFFF',
      far: ['#2A5A3C', '#356B48'], mid: '#3F7A4C',
      ground: ['#4E9A44', '#3C7A34'], soil: '#6B4A2E',
      leaf: ['#2F6B34', '#3F8A42', '#57A94E'], part: 'leaf', partCol: '#8FD47A' },
    { key: 'plains',  name: '平原',   tag: '草原牧营',   deco: 'grass',
      sky: ['#4E92D8', '#8FC8EC', '#DCF0FF'], sun: '#FFF8C8', cloud: '#FFFFFF',
      far: ['#4F8A46', '#5F9E52'], mid: '#68AE58',
      ground: ['#6FBE54', '#58A242'], soil: '#7A5432',
      leaf: ['#5FA84A', '#79C25E', '#96D87C'], part: 'pollen', partCol: '#FFF3A0' },
    { key: 'desert',  name: '沙漠',   tag: '沙丘行营',   deco: 'cactus',
      sky: ['#D98A3C', '#F0B96A', '#FFE6B8'], sun: '#FFFDE0', cloud: '#FFE9C8',
      far: ['#B87A3A', '#CE9450'], mid: '#DCA85E',
      ground: ['#E4C374', '#C9A455'], soil: '#A9834A',
      leaf: ['#4E8A3C', '#5FA84A', '#79C25E'], part: 'sand', partCol: '#F0D898' },
    { key: 'ice',     name: '冰原',   tag: '极地前哨',   deco: 'spike',
      sky: ['#1E3A6E', '#3F6EA8', '#9CC8E8'], sun: '#EAF6FF', cloud: '#DCE8F8',
      far: ['#6A8EB8', '#8FB0D0'], mid: '#B8D4E8',
      ground: ['#DCEBF8', '#B8D0E4'], soil: '#8FA8C0',
      leaf: ['#7FC8E8', '#A8E0F5', '#D8F4FF'], part: 'snow', partCol: '#FFFFFF' },
    { key: 'taiga',   name: '针叶林', tag: '雪松猎营',   deco: 'spruce',
      sky: ['#4A7AA8', '#7FAECE', '#C8E0F0'], sun: '#F4FAFF', cloud: '#EAF2FA',
      far: ['#24483A', '#2E5A48'], mid: '#356B54',
      ground: ['#5F8A5A', '#486B44'], soil: '#5A4230',
      leaf: ['#1F4E34', '#2A6242', '#357A50'], part: 'snow', partCol: '#FFFFFF' },
    { key: 'badlands',name: '恶地',   tag: '赤岩哨站',   deco: 'mesa',
      sky: ['#C46A3A', '#E8A05C', '#FFD8A8'], sun: '#FFEEC0', cloud: '#FFDCB0',
      far: ['#8E4A2E', '#A85E36'], mid: '#C07040',
      ground: ['#C87A48', '#A85E36'], soil: '#8E4A2E',
      leaf: ['#8A5A32', '#A87040', '#C08A50'], part: 'dust', partCol: '#E0B080' },
    { key: 'swamp',   name: '沼泽',   tag: '雾沼营地',   deco: 'swamp',
      sky: ['#5A7468', '#8FAE9E', '#C0D8C8'], sun: '#E4F0D8', cloud: '#C8DED2',
      far: ['#2E4438', '#3A5A48'], mid: '#486B54',
      ground: ['#4A6B44', '#3A5236'], soil: '#3F4A2E',
      leaf: ['#2E4E34', '#3A6242', '#4A7A50'], part: 'firefly', partCol: '#C8FF8A' },
    { key: 'cherry',  name: '樱花林', tag: '花见营地',   deco: 'cherry',
      sky: ['#7FB0D8', '#B8D8F0', '#F0E0EC'], sun: '#FFF0F8', cloud: '#FFF4F8',
      far: ['#8A6A7A', '#A87E90'], mid: '#C89AAA',
      ground: ['#8ABE72', '#6FA05C'], soil: '#7A5A44',
      leaf: ['#E88AA8', '#F0A8C0', '#FFC8D8'], part: 'petal', partCol: '#FFC8DC' },
    { key: 'jungle',  name: '丛林',   tag: '雨林营地',   deco: 'jungle',
      sky: ['#4A9A6A', '#7ACA8A', '#C8ECB0'], sun: '#F0FFD0', cloud: '#E0F8D8',
      far: ['#1E4E34', '#2A6242'], mid: '#357A4E',
      ground: ['#3F7A34', '#2E5E28'], soil: '#4A3A22',
      leaf: ['#1F6B32', '#2A8A40', '#3FA850'], part: 'spore', partCol: '#B8FF8A' },
    { key: 'mushroom',name: '蘑菇岛', tag: '菌岛营地',   deco: 'mushroom',
      sky: ['#6A5A8E', '#9A8AC0', '#D8C8F0'], sun: '#F6EEFF', cloud: '#EAE2F8',
      far: ['#5A4A72', '#6E5A88'], mid: '#8A72A0',
      ground: ['#7A6A88', '#5E5070'], soil: '#4A3E58',
      leaf: ['#C85A5A', '#E87A7A', '#F0A0A0'], part: 'spore', partCol: '#E8C8FF' }
  ];

  function hashStr(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  /* 每个玩家每天一处群系：日期 + 用户标识共同决定，同一天全站一致偏向 */
  function biomeOf() {
    var d = new Date();
    var day = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
    var uid = '';
    try {
      uid = (info && info.user && (info.user.id || info.user.name)) || localStorage.getItem('mpx-user') || '';
    } catch (e) {}
    var seed = day * 2654435761 + hashStr(String(uid)) * 40503;
    return BIOMES[(seed >>> 0) % BIOMES.length];
  }
  var BIOME = null;
  function curBiome() { if (!BIOME) BIOME = biomeOf(); return BIOME; }

  /* 过渡色带（天空） */
  function skyGrad(S, b) {
    var g = ctx.createLinearGradient(0, S.y, 0, S.y + S.h);
    g.addColorStop(0, b.sky[0]); g.addColorStop(0.58, b.sky[1]); g.addColorStop(1, b.sky[2]);
    return g;
  }

  /* 太阳 / 月亮 */
  function drawSun(S, b, T) {
    var x = S.x + S.w * 0.82, y = S.y + S.h * 0.16;
    var p = 0.5 + 0.5 * Math.sin(T * 0.9);
    px(x - 12, y - 12, 26, 26, "rgba(255,246,200," + (0.08 + 0.05 * p).toFixed(3) + ")");
    px(x - 8, y - 8, 18, 18, "rgba(255,246,200," + (0.14 + 0.08 * p).toFixed(3) + ")");
    px(x - 5, y - 5, 12, 12, b.sun);
    px(x - 3, y - 3, 8, 8, "#FFFFFF");
  }

  /* 云 */
  function drawClouds(S, b, T) {
    var cn = U.portrait ? 13 : 6, spread = U.portrait ? 0.46 : 0.3;
    for (var i = 0; i < cn; i++) {
      var w = 24 + Math.floor(rnd(i, 31) * 30);
      var x = S.x + ((rnd(i, 32) * S.w + T * (3 + rnd(i, 33) * 5)) % (S.w + 120)) - 60;
      var y = S.y + 10 + Math.floor(rnd(i, 34) * S.h * spread);
      var a = 0.20 + 0.15 * rnd(i, 35);
      px(x, y, w, 5, "rgba(255,255,255," + a.toFixed(2) + ")");
      px(x + 5, y - 4, w - 12, 5, "rgba(255,255,255," + (a * 0.9).toFixed(2) + ")");
      px(x + 12, y - 7, w - 26, 4, "rgba(255,255,255," + (a * 0.75).toFixed(2) + ")");
    }
  }

  /* 远山：两层 */
  function drawFar(S, b, T) {
    for (var layer = 0; layer < 2; layer++) {
      var base = S.y + S.h * (U.portrait ? (layer ? 0.82 : 0.72) : (layer ? 0.72 : 0.62));
      var amp = S.h * (U.portrait ? (layer ? 0.06 : 0.10) : (layer ? 0.13 : 0.20));
      var col = b.far[layer];
      for (var x = 0; x < S.w; x += 2) {
        var u = x / S.w;
        var h = amp * (0.45 + 0.55 * Math.abs(Math.sin(u * (layer ? 5.5 : 3.2) + layer * 1.7 + 0.4)))
              + amp * 0.18 * Math.sin(u * 17 + layer * 3);
        var top = Math.round(base - h);
        px(S.x + x, top, 2, S.y + S.h - top, col);
      }
      /* 山脊高光 */
      for (var x2 = 0; x2 < S.w; x2 += 4) {
        var u2 = x2 / S.w;
        var h2 = amp * (0.45 + 0.55 * Math.abs(Math.sin(u2 * (layer ? 5.5 : 3.2) + layer * 1.7 + 0.4)))
               + amp * 0.18 * Math.sin(u2 * 17 + layer * 3);
        px(S.x + x2, Math.round(base - h2), 4, 1, "rgba(255,255,255,0.10)");
      }
    }
  }

  /* 地面 */
  function drawGround(G, b, T) {
    var S = G.scene;
    for (var x = 0; x < S.w; x += 2) {
      var gx = S.x + x, gy = G.ground(gx);
      px(gx, gy, 2, S.y + S.h - gy, b.ground[1]);
      px(gx, gy, 2, 3, b.ground[0]);
      px(gx, gy, 2, 1, "rgba(255,255,255,0.16)");
      /* 土层纹理 */
      if ((x >> 1) % 7 === 0) px(gx, gy + 8, 2, 1, b.soil);
      if ((x >> 1) % 11 === 3) px(gx, gy + 14, 2, 1, "rgba(0,0,0,0.10)");
    }
  }

  /* 装饰物 */
  function decoTree(x, gy, h, b, seed, wide) {
    var trunk = "#5A3D24", trunk2 = "#6E4C2E";
    px(x - 1, gy - h + 6, 3, h - 6, trunk);
    px(x - 1, gy - h + 6, 1, h - 6, trunk2);
    var top = gy - h;
    if (wide) {
      for (var i = 0; i < 5; i++) {
        var w = 16 - i * 2, yy = top + i * 4;
        px(x - w / 2, yy, w, 4, b.leaf[i % 3]);
      }
      px(x - 9, top + 2, 18, 3, b.leaf[1]);
    } else {
      for (var j = 0; j < 3; j++) {
        var ww = 14 - j * 4, y3 = top + j * 5;
        px(x - ww / 2, y3, ww, 5, b.leaf[j]);
        px(x - ww / 2, y3, ww, 1, b.leaf[2]);
      }
      px(x - 2, top + 15, 4, 3, b.leaf[0]);
    }
  }

  function decoSpruce(x, gy, h, b, seed) {
    px(x - 1, gy - 6, 3, 6, "#4A3A2A");
    for (var i = 0; i < 6; i++) {
      var w = 12 - i * 1.6, y = gy - 8 - i * 5;
      px(x - w / 2, y, w, 5, b.leaf[i % 3]);
      if (i === 5) px(x - 1, y - 3, 2, 4, b.leaf[2]);
    }
  }

  function decoCactus(x, gy, h, b) {
    var c1 = b.leaf[0], c2 = b.leaf[1], c3 = b.leaf[2];
    px(x - 2, gy - h, 5, h, c1);
    px(x - 2, gy - h, 1, h, c2);
    px(x - 1, gy - h, 2, 2, c3);
    px(x + 3, gy - h * 0.62, 4, 3, c1);
    px(x + 5, gy - h * 0.62, 3, Math.round(h * 0.22), c1);
    px(x - 6, gy - h * 0.48, 4, 3, c1);
    px(x - 6, gy - h * 0.48, 3, Math.round(h * 0.20), c1);
    for (var i = 0; i < 3; i++) px(x - 2, gy - h + 4 + i * 7, 5, 1, "rgba(0,0,0,0.12)");
  }

  function decoSpike(x, gy, h, b) {
    for (var i = 0; i < h; i++) {
      var w = Math.max(1, Math.round((h - i) / 3));
      px(x - w, gy - i, w * 2, 1, i > h * 0.6 ? b.leaf[1] : b.leaf[0]);
      px(x - w, gy - i, 1, 1, b.leaf[2]);
    }
  }

  function decoMushroom(x, gy, h, b) {
    var stem = "#E8DCC8";
    px(x - 2, gy - h * 0.55, 5, h * 0.55, stem);
    px(x - 2, gy - h * 0.55, 1, h * 0.55, "#FFFFFF");
    var capW = Math.round(h * 0.55);
    px(x - capW, gy - h * 0.62, capW * 2, Math.round(h * 0.3), b.leaf[0]);
    px(x - capW + 2, gy - h * 0.72, capW * 2 - 4, Math.round(h * 0.14), b.leaf[1]);
    px(x - capW + 2, gy - h * 0.74, capW * 2 - 4, 1, b.leaf[2]);
    for (var i = 0; i < 4; i++) px(x - capW + 3 + i * 5, gy - h * 0.6, 2, 2, "#FFF6E8");
  }

  function decoMesa(x, gy, h, b) {
    var w = 14;
    for (var i = 0; i < h; i++) {
      var band = Math.floor((gy - i) / 6) % 3;
      px(x - w / 2, gy - i, w, 1, band === 0 ? b.far[0] : band === 1 ? b.ground[0] : b.far[1]);
      if (i === h - 1) px(x - w / 2, gy - i, w, 2, b.ground[0]);
    }
  }

  function decoSwamp(x, gy, h, b) {
    px(x - 1, gy - h + 8, 3, h - 8, "#3F4A2E");
    for (var i = 0; i < 4; i++) {
      var vx = x + (i % 2 ? 4 : -5), vy = gy - h + 10 + i * 5;
      px(vx, vy, 1, 7, b.leaf[1]);
      px(vx + (i % 2 ? -1 : 1), vy + 7, 2, 1, b.leaf[2]);
    }
    px(x - 8, gy - h + 12, 6, 3, b.leaf[0]);
    px(x + 4, gy - h + 18, 7, 3, b.leaf[1]);
  }

  function decoCherry(x, gy, h, b) {
    px(x - 1, gy - h + 8, 3, h - 8, "#6E4A3A");
    var top = gy - h;
    for (var i = 0; i < 4; i++) {
      var w = 18 - i * 3, y = top + i * 4;
      px(x - w / 2, y, w, 5, b.leaf[i % 3]);
    }
    px(x - 7, top - 2, 14, 4, b.leaf[2]);
    px(x - 3, top + 2, 3, 2, "#FFFFFF");
    px(x + 4, top + 6, 2, 2, "#FFFFFF");
  }

  function decoJungle(x, gy, h, b) {
    px(x - 2, gy - h + 10, 4, h - 10, "#3A4A26");
    var top = gy - h;
    for (var i = 0; i < 3; i++) {
      var w = 22 - i * 5, y = top + i * 5;
      px(x - w / 2, y, w, 5, b.leaf[i % 3]);
    }
    for (var j = 0; j < 3; j++) {
      var vx = x - 10 + j * 9;
      px(vx, top + 8, 1, 12 + j * 3, b.leaf[0]);
      px(vx + (j % 2 ? -1 : 1), top + 20 + j * 3, 2, 1, b.leaf[2]);
    }
  }

  /* 整体装饰层 */
  function drawDeco(G, b, T) {
    var S = G.scene;
    var seed = hashStr(b.key);
    var kinds = { oak: decoTree, grass: decoTree, cactus: decoCactus, spike: decoSpike,
                  spruce: decoSpruce, mesa: decoMesa, swamp: decoSwamp,
                  cherry: decoCherry, jungle: decoJungle, mushroom: decoMushroom };
    var draw = kinds[b.deco] || decoTree;
    var zm = G.portrait ? 1.65 : 1;
    var count = Math.round((b.deco === 'grass' ? 8 : 6) * (G.portrait ? 1.7 : 1));
    var stops = (G && G.stops) || [];
    /* 竖屏画面高，补一层远景树林填住中间的空坡 */
    if (G.portrait) {
      for (var t2 = 0; t2 < 16; t2++) {
        var fx2 = S.x + 6 + Math.floor(rnd(t2, (seed + 11) % 71) * (S.w - 12));
        var fy2 = G.ground(fx2) - 84 - Math.floor(rnd(t2, 7) * 34);
        ctx.save(); ctx.translate(fx2, fy2); ctx.globalAlpha = 0.5;
        ctx.scale(0.62, 0.62);
        draw(0, 0, 26 + Math.floor(rnd(t2, 3) * 14), b, seed + t2, false);
        ctx.restore();
      }
    }
    for (var i = 0; i < count; i++) {
      var x = S.x + 14 + Math.floor(rnd(i, seed % 97) * (S.w - 28));
      /* 避开营地，保证帐篷与篝火可读 */
      var clash = false;
      for (var q = 0; q < stops.length; q++) {
        if (Math.abs(x - stops[q].x) < 30 * zm) { clash = true; break; }
      }
      if (clash) { x += 34 * zm; if (x > S.x + S.w - 16) x -= 68 * zm; }
      /* 避开路径中线（营地附近留白） */
      var gy = G.ground(x);
      var h = (20 + Math.floor(rnd(i, (seed >> 3) % 89) * 16)) * (G.portrait ? 1.5 : 1);
      var scale = (0.7 + rnd(i, (seed >> 5) % 83) * 0.5) * zm;
      ctx.save();
      ctx.translate(x, gy);
      ctx.scale(scale, scale);
      draw(0, 0, h, b, seed + i, b.deco === 'grass');
      ctx.restore();
    }
  }

  /* 群系粒子 */
  function drawWeather(S, b, T) {
    var n = b.part === 'snow' ? 54 : b.part === 'petal' ? 34 : b.part === 'sand' ? 40 :
            b.part === 'firefly' ? 22 : b.part === 'spore' ? 26 : 30;
    for (var i = 0; i < n; i++) {
      var sp = 6 + rnd(i, 51) * 14;
      var x = S.x + ((rnd(i, 52) * S.w + Math.sin(T * 0.7 + i) * 8) % S.w + S.w) % S.w;
      var y = S.y + ((rnd(i, 53) * S.h + T * sp * (b.part === 'firefly' ? 0.35 : 1)) % S.h);
      var c = b.partCol, sz = i % 6 ? 1 : 2, a = 0.55 + 0.35 * rnd(i, 54);
      if (b.part === 'firefly') a *= 0.35 + 0.65 * Math.abs(Math.sin(T * 1.6 + i));
      px(x, y, sz, sz, "rgba(" + hex2rgb(c) + "," + a.toFixed(2) + ")");
    }
  }

  function hex2rgb(h) {
    h = h.replace('#', '');
    if (h.length === 3) h = h[0]+h[0]+h[1]+h[1]+h[2]+h[2];
    return parseInt(h.slice(0,2),16) + "," + parseInt(h.slice(2,4),16) + "," + parseInt(h.slice(4,6),16);
  }

  /* 探险家（像素小人） */
  var EXPLORER = [
    "..gggg..",
    ".gggggg.",
    ".gffffg.",
    ".fkffkf.",
    "..ffff..",
    ".jjjjjj.",
    "jjwjjwjj",
    ".jjjjjj.",
    "..j..j..",
    "..b..b.."
  ];
  var EXPAL = { g: "#4E8A4A", f: "#F0C8A0", k: "#2A2020", j: "#C87A3A", w: "#8A5A2A", b: "#4A3A2A" };

  function drawExplorer(x, y, T, hop) {
    var c = ctx, lean = hop ? 0.22 : Math.sin(T * 2.6) * 0.05;
    var blink = (T % 3.7) < 0.11, s = U.portrait ? 2.7 : 2, w = 8 * s, h = EXPLORER.length * s;
    c.save(); c.translate(Math.round(x), Math.round(y)); c.rotate(lean);
    px(-w / 2 + 2, 0, w - 4, 2, "rgba(20,30,20,0.28)");
    for (var j = 0; j < EXPLORER.length; j++) {
      for (var i = 0; i < 8; i++) {
        var ch = EXPLORER[j][i];
        if (ch === ".") continue;
        if (blink && j === 3 && (ch === 'k')) ch = 'f';
        px(-w / 2 + i * s, -h - 2 + j * s, s, s, EXPAL[ch]);
      }
    }
    c.restore();
  }

  var rnd = function (i, s) { var h = Math.sin(i * 12.9898 + s * 78.233) * 43758.5453; return h - Math.floor(h); };

  function token() { try { return localStorage.getItem("mpx-token") || ""; } catch (e) { return ""; } }
  function api(path, opt) {
    opt = opt || {};
    opt.headers = opt.headers || {};
    var t = token();
    if (t) opt.headers["x-token"] = t;
    if (opt.body && typeof opt.body !== "string") {
      opt.headers["Content-Type"] = "application/json";
      opt.body = JSON.stringify(opt.body);
      opt.method = opt.method || "POST";
    }
    return fetch(path, opt).then(function (r) { return r.json(); });
  }

  function count() { return (info && info.event && info.event.rewards && info.event.rewards.length) || 7; }
  function nameOf(id) {
    try { if (W.__fyHats && W.__fyHats.nameOf) return W.__fyHats.nameOf(id); } catch (e) { }
    var i = (info && info.event && info.event.rewards || []).indexOf(id);
    return i >= 0 && info.event.rewardNames ? info.event.rewardNames[i] : "帽子";
  }
  function canSign() { var st = info && info.state; return !!(info && info.logged && st && !st.today && (st.days | 0) < count()); }
  function state() {
    if (!info) return loading ? "loading" : "error";
    if (got) return "got";
    if (!info.logged) return "login";
    var st = info.state;
    if ((st.days | 0) >= count()) return "all";
    return st.today ? "today" : "sign";
  }
  function load(force) {
    if (loading && !force) return;
    loading = true;
    api("/api/checkin").then(function (r) {
      if (r && r.ok) { info = r; errMsg = ""; } else errMsg = (r && r.error) || "读取失败";
    }).catch(function () { errMsg = "连不上服务器"; }).then(function () {
      loading = false; layout();
    });
  }

  /* ---------------- 布局 ---------------- */
  function geo() {
    var w = U.w, h = U.h, n = count(), pt = !!U.portrait;
    var P = { x: 0, y: 0, w: w, h: h };
    var barH = pt ? 74 : 46;
    var bar = { x: 4, y: h - barH - 4, w: w - 8, h: barH };
    var top = pt ? 46 : 34;
    var scene = { x: 4, y: top, w: w - 8, h: bar.y - top - 2 };
    var rise = pt ? Math.min(64, scene.h * 0.16) : Math.min(34, scene.h * 0.3);
    var ground = function (gx) {
      return Math.round(scene.y + scene.h - (pt ? 78 : 14) - ((gx - scene.x) / scene.w) * rise - 3 * Math.sin((gx - scene.x) * 0.05));
    };
    var left = scene.x + (pt ? 28 : 34), step = (scene.w - (pt ? 28 : 34) - (pt ? 40 : 30)) / Math.max(1, n - 1), stops = [];
    var zs = pt ? 1.2 : 1;
    for (var i = 0; i < n; i++) {
      var sx = Math.round(left + i * step), tier = pt ? (i % 2) * 34 : 0, gy = ground(sx) - tier;
      var hw = Math.round((i === n - 1 ? 30 : 23) * zs);
      stops.push({ i: i, x: sx, gy: gy, tier: tier, big: i === n - 1,
                   hit: { x: sx - hw / 2, y: gy - Math.round(54 * zs), w: hw, h: Math.round(62 * zs + tier) } });
    }
    var isz = pt ? 58 : 36;
    return { n: n, P: P, bar: bar, scene: scene, ground: ground, stops: stops, step: step,
             zoom: zs, portrait: pt,
             icon: { x: bar.x + 6, y: bar.y + Math.round((barH - isz) / 2), w: isz, h: isz } };
  }
  function btns() {
    var G = geo(), B = G.bar, s = state(), out = [], pt = !!G.portrait;
    var bw = pt ? 104 : 76, bh = pt ? 32 : 22, by = B.y + Math.round((B.h - bh) / 2);
    var bx = B.x + B.w - 6 - bw;
    function add(o) { o.x = bx; o.y = by; o.w = bw; o.h = bh; out.push(o); bx -= bw + 4; }
    if (s === "sign") add({ label: busy ? "正在签到…" : "签到", gold: true, glow: true, act: "claim", enabled: !busy });
    if (s === "login") add({ label: "登录", gold: true, act: "login" });
    if (s === "error") add({ label: "重试", act: "retry" });
    if (s === "got" && got && got.done) add({ label: "去穿戴", gold: true, act: "wear" });
    else if (s !== "got" && s !== "login" && info && info.logged && info.state.days > 0) add({ label: "去穿戴", act: "wear" });
    var cs = pt ? 20 : 15;
    out.push({ x: U.w - cs - 4, y: 5, w: cs, h: cs, pad: pt ? 8 : 6, label: "×", act: "close" });
    return out;
  }
  function layout() { key = state() + (got && got.done ? "+" : ""); }

  /* ---------------- 绘制 ---------------- */
  function px(x, y, w, h, col) { ctx.fillStyle = col; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
  function font(size) { ctx.font = (size || 10) + "px 'Game CJK', system-ui, sans-serif"; ctx.textBaseline = "top"; }
  function tw(str, size) {
    var n = 0, s = String(str);
    for (var i = 0; i < s.length; i++) n += s.charCodeAt(i) > 255 ? (size || 10) : (size || 10) * 0.56;
    return n;
  }
  function text(str, x, y, col, size) {
    font(size); ctx.fillStyle = col; ctx.fillText(String(str), Math.round(x), Math.round(y));
    return x + tw(str, size);
  }
  function center(str, cx, y, col, size) {
    font(size); ctx.fillStyle = col;
    ctx.fillText(String(str), Math.round(cx - tw(str, size) / 2), Math.round(y));
  }
  function fit(str, w, size) {
    var s = String(str), out = "";
    for (var i = 0; i < s.length; i++) {
      if (tw(out + s[i], size) > w) return out.replace(/.$/, "…");
      out += s[i];
    }
    return out;
  }

  function draw(now) {
    var c = ctx, G = geo(), s = state(), T = (now - t0) / 1000;
    if (!c) return;
    /* 先按物理像素清屏，再恢复逻辑坐标变换。
       这里曾把变换重置成 1:1，导致高分屏上整张界面只画在左上角的
       物理像素区域里——看上去就是「签到界面异常缩小」。 */
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, cv.width, cv.height);
    c.globalAlpha = 1;
    c.setTransform(pxScale, 0, 0, pxScale, 0, 0);
    var P = G.P, S = G.scene;

    /* 面板：切角、深边、冰霜内线 */
    px(P.x + 2, P.y, P.w - 4, P.h, "#060B1A"); px(P.x, P.y + 2, P.w, P.h - 4, "#060B1A");
    px(P.x + 1, P.y + 1, P.w - 2, P.h - 2, "#060B1A");
    px(P.x + 2, P.y + 2, P.w - 4, P.h - 4, "#101C3C");
    c.strokeStyle = "rgba(190,225,255,0.55)"; c.lineWidth = 1;
    c.strokeRect(P.x + 2.5, P.y + 2.5, P.w - 5, P.h - 5);

    /* 头部：名字 / 副标 / 雪花进度 / 日期说明 */
    var HS = G.portrait ? 13 : 10;
    text((info && info.event && info.event.title) || "探险签到", P.x + (G.portrait ? 12 : 10), P.y + (G.portrait ? 9 : 7), "#FFFFFF", HS);
    var titleW = tw((info && info.event && info.event.title) || "探险签到", HS);
    text("· 探险日志", P.x + (G.portrait ? 16 : 14) + titleW, P.y + (G.portrait ? 9 : 7), "#9FD8FF", HS - 2);
    var n = G.n, done = info && info.state ? Math.min(n, info.state.days | 0) : 0;
    var pipStep = G.portrait ? 14 : 10, pipX = P.x + P.w - 30 - n * pipStep;
    for (var i = 0; i < n; i++) flake(pipX + i * pipStep, P.y + (G.portrait ? 12 : 9), i < done ? "#FFD24A" : "rgba(160,190,230,0.35)",
      i < done && got && i === got.idx ? 1 + 0.4 * Math.max(0, 1 - Math.abs((now - got.t0) / 1000 - 1.3) * 3) : 1,
      G.portrait ? 1.35 : 1);
    var desc = (info && info.event && info.event.desc) || "每天随机一处群系营地，连续七日走完这条探险路线";
    text(fit(desc, P.w - 24, HS - 2), P.x + (G.portrait ? 12 : 10), P.y + (G.portrait ? 27 : 19), "#7F93BF", HS - 2);

    /* 场景 */
    c.save(); c.beginPath(); c.rect(S.x, S.y, S.w, S.h); c.clip();
    drawSky(S, T);
    drawSlope(G, T);
    var rewards = (info && info.event && info.event.rewards) || [], fs = focus(G);
    for (var j = 0; j + 1 < G.n; j++) steps(G, G.stops[j], G.stops[j + 1], info && info.state && j + 1 < info.state.days, j);
    if (G.n) steps(G, { x: G.stops[0].x - 22, gy: G.ground(G.stops[0].x - 22) }, G.stops[0], !!(info && info.state && info.state.days > 0), -1);
    for (var k = 0; k < G.stops.length; k++) drawStop(G, G.stops[k], rewards[k], slotState(k), k === fs, now);
    var pg = penguinAt(G, now);
    drawPenguin(pg.x, pg.y, T, !!pg.hop);
    drawSnow(S, T);
    c.restore();

    drawBar(G, rewards, fs, s, now);
    drawClaim(G, now);

    /* 按钮 */
    var B = btns();
    for (var b = 0; b < B.length; b++) drawBtn(B[b], now);
    if (state() + (got && got.done ? "+" : "") !== key) layout();
  }

  function flake(x, y, col, k, zoom) {
    var c = ctx, s = (k || 1) * (zoom || 1), o = 2.5 * (zoom || 1);
    c.save(); c.translate(x + o, y + o); c.scale(s, s); c.fillStyle = col;
    px(-0.5, -2.5, 1, 5, col); px(-2.5, -0.5, 5, 1, col);
    px(-1.5, -1.5, 1, 1, col); px(0.5, -1.5, 1, 1, col); px(-1.5, 0.5, 1, 1, col); px(0.5, 0.5, 1, 1, col);
    c.restore();
  }

  function drawSky(S, T) {
    var c = ctx, b = curBiome();
    c.fillStyle = skyGrad(S, b); c.fillRect(S.x, S.y, S.w, S.h);
    drawSun(S, b, T);
    drawClouds(S, b, T);
    if (U.portrait) {
      /* 几只掠过的鸟，给大片天空一点活气 */
      for (var i = 0; i < 5; i++) {
        var bx = S.x + ((rnd(i, 61) * S.w + T * (9 + rnd(i, 62) * 7)) % (S.w + 60)) - 30;
        var by = S.y + 34 + rnd(i, 63) * S.h * 0.34 + Math.sin(T * 0.8 + i) * 4;
        var f = Math.sin(T * 3.2 + i * 1.7) > 0 ? 1 : -1, col = "rgba(40,55,80,0.42)";
        px(bx - 3, by, 2, 1, col); px(bx - 2, by - 1 * f, 1, 1, col);
        px(bx, by - 1, 1, 1, col); px(bx + 1, by - 1 * f, 1, 1, col); px(bx + 2, by, 2, 1, col);
      }
    }
    drawFar(S, b, T);
  }

  function drawSlope(G, T) {
    var b = curBiome();
    drawGround(G, b, T);
    drawDeco(G, b, T);
  }

  function steps(G, a, b, walked, i) {
    var n = Math.max(2, Math.floor((b.x - a.x) / 6));
    for (var k = 1; k < n; k++) {
      var x = Math.round(a.x + 6 + (b.x - 12 - a.x) * k / n);
      var y = Math.round(a.gy + (b.gy - a.gy) * (k / n)) + 3 + (k % 2 ? 0 : 2);
      px(x, y, 2, 1, walked ? "#8EA7C6" : "rgba(150,175,205,0.35)");
    }
  }

  function drawSnow(S, T) {
    drawWeather(S, curBiome(), T);
  }

  function slotState(i) {
    if (!info || !info.state) return "later";
    if (i < info.state.days) return "got";
    return i === info.state.days && canSign() ? "today" : "later";
  }

  function drawStop(G, sp, id, ss, focused, now) {
    var c = ctx, zs = G.zoom || 1, k = (sp.big ? 1.22 : 1) * zs, T = now / 1000;
    var b = curBiome();
    var x = sp.x, gy = sp.gy;
    var claiming = got && got.idx === sp.i, t = claiming ? (now - got.t0) / 1000 : 9;
    var lit = ss === 'got' || ss === 'today';
    if (sp.tier) {
      /* 土丘：上窄下宽，逐行画，避免方柱感 */
      var tw0 = Math.round(15 * k);
      for (var ry = 0; ry < sp.tier; ry++) {
        var w2 = tw0 + Math.round((sp.tier - ry) * 0.42);
        px(x - w2, gy + ry, w2 * 2, 1, b.soil);
        px(x - w2, gy + ry, 1, 1, "rgba(0,0,0,0.14)");
        if (ry % 4 === 1) px(x - w2 + 3, gy + ry, w2 * 2 - 6, 1, "rgba(0,0,0,0.10)");
      }
      var w2b = tw0 + Math.round(sp.tier * 0.42);
      px(x - w2b, gy, w2b * 2, 4, b.ground[1]);
      px(x - w2b, gy, w2b * 2, 2, b.ground[0]);
      px(x - w2b, gy + 4, w2b * 2, 1, "rgba(0,0,0,0.18)");
      px(x - w2b, gy + sp.tier, w2b * 2, 2, "rgba(0,0,0,0.22)");
    }

    if (ss === 'today' || (claiming && t < 0.7)) {
      var p = 0.5 + 0.5 * Math.sin(now / 260);
      px(x - 20, gy - 34, 40, 36, "rgba(255,214,90," + (0.10 + 0.10 * p).toFixed(3) + ")");
    }
    if (focused && !U.portrait) px(sp.hit.x, sp.hit.y, sp.hit.w, sp.hit.h, "rgba(255,255,255,0.14)");

    /* 帐篷 */
    var tw2 = Math.round(13 * k), th = Math.round(11 * k);
    var tx = x - tw2, ty = gy - th;
    var cloth = ss === 'later' ? "#8A929E" : (b.key === 'desert' ? "#F4E8C8" : "#F2EAD8");
    var cloth2 = ss === 'later' ? "#6E7684" : (b.key === 'desert' ? "#DCCCA8" : "#DCD2BE");
    for (var r = 0; r < th; r++) {
      var w = Math.round(tw2 * (0.15 + 0.85 * r / th));
      px(x - w, ty + r, w * 2, 1, r < th * 0.45 ? cloth : cloth2);
    }
    px(x - 1, ty, 2, th, "#8A7050");
    px(x - Math.round(tw2 * 0.34), gy - Math.round(th * 0.5), Math.round(tw2 * 0.68), Math.round(th * 0.5), "#3A2E20");
    px(x - 2, ty - 2, 5, 2, "#8A7050");

    /* 篝火：竖屏空间窄，未点亮的营地只留一小堆柴，避免与邻营糊在一起 */
    var fx = x + tw2 + 5, fy = gy - 1;
    if (!U.portrait || lit || focused) {
      px(fx - 4, fy, 9, 2, "#5A4632");
      px(fx - 3, fy - 1, 2, 1, "#6E5640");
      px(fx + 2, fy - 1, 2, 1, "#6E5640");
    }
    if (lit) {
      var fl = Math.abs(Math.sin(T * 7 + sp.i)) * 2;
      px(fx - 2, fy - 4 - fl, 5, 4 + fl, "#E87A2A");
      px(fx - 1, fy - 6 - fl, 3, 4, "#FFB84A");
      px(fx, fy - 7 - fl, 1, 3, "#FFF0A0");
      px(fx - 5, fy - 8, 1, 1, "rgba(255,180,80,0.7)");
      px(fx + 4, fy - 10 - fl, 1, 1, "rgba(255,200,120,0.6)");
    } else if (!U.portrait || lit || focused) {
      px(fx - 2, fy - 2, 5, 2, "#4A4038");
      px(fx - 1, fy - 3, 3, 1, "#3A322C");
    }

    /* 营地旗 */
    if (sp.big && !U.portrait) {
      var mx = x + tw2 + 12;
      px(mx, gy - 26, 1, 26, "#6B4A2A");
      var wv = Math.round(Math.sin(now / 300));
      px(mx + 1, gy - 26, 7, 2, "#E8262B");
      px(mx + 1, gy - 24, 6 + wv, 2, "#E8262B");
      px(mx + 1, gy - 22, 5, 1, "#E8262B");
    }

    /* 奖励图标 */
    var flying = claiming && t < 1.25;
    var iy = ty - Math.round(20 * Math.min(1.45, zs)) + (ss === 'today' ? Math.round(Math.sin(now / 300) * 1.5) : 0);
    var isz = Math.round(20 * Math.min(1.45, zs));
    if (id && !flying) {
      c.save();
      if (ss === 'later') c.globalAlpha = 0.42;
      drawReward(id, x - Math.round(isz / 2), iy, isz);
      c.restore();
      if (ss === 'got') check(x + Math.round(isz / 2) - 7, iy + isz * 0.6);
    }
    if (ss === 'today') {
      var ay = iy - 9 + Math.round(Math.abs(Math.sin(now / 220)) * -3);
      px(x - 3, ay, 7, 1, "#FFD24A"); px(x - 2, ay + 1, 5, 1, "#FFD24A");
      px(x - 1, ay + 2, 3, 1, "#FFD24A"); px(x, ay + 3, 1, 1, "#FFD24A");
    }

    var lbl = G.step >= 44 ? "第" + (sp.i + 1) + "天" : String(sp.i + 1);
    center(lbl, x, gy + Math.round(3 + (zs - 1) * 6), ss === 'got' ? "#1B4A1B" : ss === 'today' ? "#7A3E00" : "#2A3A22", Math.round(9 * Math.max(1, zs)));
    if (hoverStop(G) === sp.i) {
      c.strokeStyle = "rgba(255,255,255,0.7)"; c.lineWidth = 1;
      c.strokeRect(sp.hit.x + 0.5, sp.hit.y + 0.5, sp.hit.w - 1, sp.hit.h - 1);
    }
  }

  function check(x, y) {
    px(x, y, 4, 1, "#55FF55"); px(x + 1, y + 1, 1, 1, "#55FF55"); px(x + 3, y + 1, 1, 1, "#55FF55");
    px(x + 2, y + 2, 2, 1, "#55FF55");
  }

  function drawReward(id, x, y, size) {
    try {
      if (W.__fyHats && W.__fyHats.icon) { ctx.drawImage(W.__fyHats.icon(id, size), x, y); return; }
    } catch (e) { }
    px(x + 2, y + 2, size - 4, size - 4, "rgba(0,0,0,0.3)");
    center("?", x + size / 2, y + size / 2 - 4, "#FFFFFF", 10);
  }

  function penguinAt(G, now) {
    var st = info && info.state;
    function spot(i) {
      var z = G.zoom || 1;
      if (i < 0) {
        var sx0 = Math.max(14, G.stops[0].x - 22 * z);
        return { x: sx0, y: G.ground(G.stops[0].x) + (G.stops[0].tier || 0) };
      }
      return { x: G.stops[i].x - (G.stops[i].big ? 22 : 18) * z, y: G.stops[i].gy };
    }
    if (got) {
      var t = (now - got.t0) / 1000, a = spot(got.from), b = spot(got.idx);
      if (t < 0.45) {
        var k = t / 0.45, e = k * k * (3 - 2 * k);
        return { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e - Math.sin(k * Math.PI) * 16, hop: true };
      }
      return b;
    }
    return spot(st ? Math.min(G.n, st.days | 0) - 1 : -1);
  }

  function drawPenguin(x, y, T, hop) {
    drawExplorer(x, y, T, hop);
  }

  function focus(G) {
    var h = hoverStop(G);
    if (h >= 0) return h;
    if (got) return got.idx;
    if (sel !== null && sel < G.n) return sel;
    return info && info.state ? Math.min(G.n - 1, info.state.days | 0) : 0;
  }
  var mouse = { x: -1, y: -1 };
  function hoverStop(G) {
    for (var i = 0; i < G.stops.length; i++) {
      var r = G.stops[i].hit;
      if (mouse.x >= r.x && mouse.y >= r.y && mouse.x <= r.x + r.w && mouse.y <= r.y + r.h) return i;
    }
    return -1;
  }

  function drawBar(G, rewards, fs, s, now) {
    var B = G.bar, I = G.icon, pt = !!G.portrait, fs2 = pt ? 12 : 10, lh = pt ? 18 : 13;
    px(B.x, B.y, B.w, B.h, "rgba(4,10,28,0.88)");
    px(B.x, B.y, B.w, 1, "rgba(190,225,255,0.35)");
    px(I.x, I.y, I.w, I.h, "#1B2A50");
    ctx.strokeStyle = "rgba(190,225,255,0.5)"; ctx.lineWidth = 1;
    ctx.strokeRect(I.x + 0.5, I.y + 0.5, I.w - 1, I.h - 1);

    var id = got ? got.id : rewards[fs], ss = got ? "got" : slotState(fs);
    var tx = I.x + I.w + (pt ? 10 : 8);
    var btnL = U.w;
    var all = btns(); for (var q = 0; q < all.length; q++) if (all[q].y >= B.y && all[q].x < btnL) btnL = all[q].x;
    var room = btnL - 6 - tx;
    if (id && !(got && !got.landed)) drawReward(id, I.x + 4, I.y + 4, I.w - 8);
    function line(t, i, col) { text(fit(t, room, fs2), tx, B.y + (pt ? 13 : 8) + i * lh, col, fs2); }

    if (s === "loading") { line("正在读取…", 0.5, "#A0A0A0"); return; }
    if (s === "error") { line(errMsg || "读取失败", 0.5, "#FF6060"); return; }
    if (got) {
      if (!got.landed) return;
      var k = Math.min(1, (now - got.t0 - 1250) / 300);
      ctx.save(); ctx.globalAlpha = Math.max(0, k);
      line("获得：" + nameOf(got.id), 0, "#FFD24A");
      line(got.last ? count() + " 天全部签满！所有奖励都是你的了" : "已签 " + (info.state.days | 0) + "/" + count() + " 天 · 明天再来", 1, "#C8D6F0");
      ctx.restore();
      return;
    }
    if (id) {
      var e = text(fit("第" + (fs + 1) + "天 · " + nameOf(id), room - 44, fs2), tx, B.y + (pt ? 13 : 8), "#FFFF55", fs2);
      if (e + 6 + tw("帽子", fs2) <= tx + room) text("帽子", e + 6, B.y + (pt ? 13 : 8), "#7F93BF", fs2);
    }
    var sub = "", col = "#C8D6F0";
    if (s === "login") sub = "登录后签到，换设备也在";
    else if (ss === "got") { sub = "已领取"; col = "#55FF55"; }
    else if (ss === "today") { sub = "今天签到就能领"; col = "#FFD24A"; }
    else if (s === "all") { sub = info && info.state && info.state.full ? "已全部签满 · 无需签到" : "奖励已全部领取"; col = "#55FF55"; }
    else if (s === "today") sub = "明天就能领";
    else sub = "再签 " + Math.max(1, fs + 1 - (info && info.state ? info.state.days : 0)) + " 天就能领";
    line(sub, 1, col);
  }

  function drawClaim(G, now) {
    if (!got) return;
    var g = got, t = (now - g.t0) / 1000, sp = G.stops[g.idx];
    if (!sp) return;
    var I = G.icon, bx = sp.x, by = sp.gy - (sp.big ? 20 : 13);
    if (t >= 0.45 && !g.opened) g.opened = true;
    if (t >= 1.25 && !g.landed) g.landed = true;
    if (t >= 1.5 && !g.done) { g.done = true; layout(); }
    if (t >= 0.55 && t < 0.9) {
      var k = (t - 0.55) / 0.35;
      px(bx - 12 - k * 10, by - 12 - k * 10, 24 + k * 20, 24 + k * 20, "rgba(255,250,220," + (0.7 * (1 - k)).toFixed(2) + ")");
      ctx.strokeStyle = "rgba(255,214,90," + (1 - k).toFixed(2) + ")"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(bx, by, 6 + k * 26, 0, Math.PI * 2); ctx.stroke();
    }
    function burst(cx, cy, bk, list) {
      ctx.save(); ctx.globalAlpha = Math.max(0, 1 - bk / 0.8);
      for (var i = 0; i < list.length; i++) {
        var q = list[i], r = q.v * bk;
        px(cx + Math.cos(q.a) * r, cy + Math.sin(q.a) * r + 30 * bk * bk, q.s, q.s, q.c);
      }
      ctx.restore();
    }
    if (t >= 0.55 && t < 1.35) burst(bx, by, t - 0.55, g.sparks.slice(0, 18));
    if (t >= 0.65 && t < 1.25) {
      var kk = (t - 0.65) / 0.6, ee = kk * kk * (3 - 2 * kk), m = 1 - ee;
      var x0 = bx, y0 = by - 18, x2 = I.x + I.w / 2, y2 = I.y + I.h / 2, x1 = (x0 + x2) / 2, y1 = Math.min(y0, y2) - 50;
      var x = m * m * x0 + 2 * m * ee * x1 + ee * ee * x2, y = m * m * y0 + 2 * m * ee * y1 + ee * ee * y2;
      var size = Math.round((20 + 12 * ee + 10 * Math.sin(kk * Math.PI)) * (U.portrait ? 1.35 : 1));
      ctx.save();
      px(x - size / 2 - 3, y - size / 2 - 3, size + 6, size + 6, "rgba(255,220,90,0.35)");
      ctx.translate(Math.round(x), Math.round(y)); ctx.rotate(Math.sin(kk * Math.PI) * 0.4);
      drawReward(g.id, -Math.round(size / 2), -Math.round(size / 2), size);
      ctx.restore();
    }
    if (t >= 1.25 && t < 2.05) burst(I.x + I.w / 2, I.y + I.h / 2, t - 1.25, g.sparks.slice(18));
  }

  function drawBtn(b, now) {
    var fs = U.portrait ? 13 : 11;
    var hov = mouse.x >= b.x - (b.pad || 0) && mouse.x <= b.x + b.w + (b.pad || 0) &&
              mouse.y >= b.y - (b.pad || 0) && mouse.y <= b.y + b.h + (b.pad || 0);
    if (b.act === "close") {
      px(b.x, b.y, b.w + 1, b.h + 1, hov ? "#3A4E78" : "#1B2A50");
      center(b.label, b.x + b.w / 2, b.y + Math.round((b.h - fs) / 2) + 1, "#FFFFFF", fs);
      return;
    }
    var on = b.enabled !== false;
    ctx.save(); if (!on) ctx.globalAlpha = 0.55;
    px(b.x, b.y, b.w, b.h, b.gold ? "#B8860B" : "#5A5A62");
    px(b.x, b.y, b.w, 1, b.gold ? "#E8C24A" : "#8A8A94");
    px(b.x, b.y + b.h - 1, b.w, 1, b.gold ? "#7A5608" : "#33333A");
    ctx.strokeStyle = "#101010"; ctx.lineWidth = 1; ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
    center(b.label, b.x + b.w / 2, b.y + Math.round((b.h - fs) / 2), b.gold ? "#20160A" : "#FFFFFF", fs);
    ctx.restore();
    if (b.glow && on) {
      var p = 0.5 + 0.5 * Math.sin(now / 260);
      ctx.strokeStyle = "rgba(255,230,140," + (0.35 + 0.45 * p).toFixed(2) + ")"; ctx.lineWidth = 1;
      ctx.strokeRect(b.x - 1.5, b.y - 1.5, b.w + 3, b.h + 3);
    }
  }

  /* ---------------- 交互 ---------------- */
  function hit(b, x, y) {
    var p = b.pad || 0;
    return x >= b.x - p && y >= b.y - p && x <= b.x + b.w + p && y <= b.y + b.h + p;
  }
  function onDown(e) {
    var r = cv.getBoundingClientRect(), x = (e.clientX - r.left) * (U.w / r.width), y = (e.clientY - r.top) * (U.h / r.height);
    var G = geo(), all = btns();
    for (var i = 0; i < all.length; i++) if (hit(all[i], x, y)) { all[i].act && doAct(all[i].act); return; }
    for (var j = 0; j < G.stops.length; j++) {
      var h = G.stops[j].hit;
      if (x >= h.x && y >= h.y && x <= h.x + h.w && y <= h.y + h.h) { sel = G.stops[j].i; return; }
    }
  }
  function onMove(e) {
    var r = cv.getBoundingClientRect();
    mouse.x = (e.clientX - r.left) * (U.w / r.width);
    mouse.y = (e.clientY - r.top) * (U.h / r.height);
    var G = geo();
    cv.style.cursor = hoverStop(G) >= 0 ? "pointer" : "default";
  }
  function onLeave() { mouse.x = -1; mouse.y = -1; }

  function doAct(a) {
    if (a === "close") return close();
    if (a === "retry") { errMsg = ""; info = null; loading = true; load(true); return; }
    if (a === "login") { close(); setTimeout(function () { try { W.__openAccount && W.__openAccount(); } catch (e) { } }, 80); return; }
    if (a === "wear") { close(); setTimeout(function () { try { W.__skinPicker && W.__skinPicker.openHat && W.__skinPicker.openHat(); } catch (e) { } }, 80); return; }
    if (a === "claim") claim();
  }

  function claim() {
    if (busy) return;
    busy = true; layout();
    var from = info && info.state ? (info.state.days | 0) - 1 : -1;
    api("/api/checkin/claim", { method: "POST", body: {} }).then(function (r) {
      busy = false;
      if (!r || !r.ok) {
        var e = (r && r.error) || "签到失败，请稍后再试";
        errMsg = e;
        if (/登录/.test(e)) {
          try { localStorage.removeItem("mpx-token"); localStorage.removeItem("mpx-account"); } catch (x) { }
          info = null; close();
          setTimeout(function () { try { W.__openAccount && W.__openAccount(); } catch (x) { } }, 80);
          return;
        }
        load(true); return;
      }
      var n = count(), idx = Math.max(0, Math.min(n - 1, (r.days | 0) - 1)), sparks = [];
      for (var i = 0; i < 36; i++) sparks.push({ a: Math.random() * Math.PI * 2, v: 25 + Math.random() * 70,
        c: ["#FFD24A", "#FFF2B0", "#FFFFFF", "#9FD8FF"][i % 4], s: i % 3 ? 2 : 3 });
      got = { id: r.reward || (info.event.rewards || [])[idx], idx: idx, from: Math.min(from, idx - 1),
              t0: performance.now(), sparks: sparks, opened: false, landed: false, done: false, last: (r.days | 0) >= n };
      sel = null;
      if (r.state && info) info.state = r.state;
      if (r.owned && info) info.owned = r.owned;
      try { if (W.__fyHats && r.owned) W.__fyHats.applyServer({ logged: true, owned: r.owned, look: r.look, catalog: info.catalog }); } catch (e) { }
      layout();
      api("/api/checkin").then(function (x) { if (x && x.ok) info = x; }).catch(function () { });
    }).catch(function () { busy = false; errMsg = "网络异常，请稍后再试"; load(true); });
  }

  /* ---------------- 打开 / 关闭 ---------------- */
  function css() {
    var st = D.getElementById("fyc2-css");
    if (st) return;
    st = D.createElement("style"); st.id = "fyc2-css";
    st.textContent = "#fyc2-mask{position:fixed;inset:0;z-index:445;display:none;align-items:center;justify-content:center;" +
      "background:rgba(0,0,0,.6);font-family:'Game CJK',system-ui,sans-serif;-webkit-tap-highlight-color:transparent}" +
      "#fyc2-mask.open{display:flex}#fyc2-cv{image-rendering:pixelated;touch-action:manipulation;" +
      "box-shadow:0 12px 40px rgba(0,0,0,.6)}";
    D.head.appendChild(st);
  }
  function build() {
    if (mask) return;
    css();
    mask = D.createElement("div"); mask.id = "fyc2-mask";
    cv = D.createElement("canvas"); cv.id = "fyc2-cv";
    mask.appendChild(cv); D.body.appendChild(mask);
    cv.addEventListener("pointerdown", onDown);
    cv.addEventListener("pointermove", onMove);
    cv.addEventListener("pointerleave", onLeave);
    mask.addEventListener("pointerdown", function (e) { if (e.target === mask) close(); });
    D.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && mask.classList.contains("open")) { e.preventDefault(); e.stopPropagation(); close(); }
    }, true);
  }
  function size() {
    dpr = Math.min(2.5, W.devicePixelRatio || 1);
    /* 横屏：逻辑坐标 440×270，按屏幕放大到最多 2 倍。
       竖屏：改用 1:1 逻辑坐标（1 逻辑像素 = 1 CSS 像素），面板随屏幕长高，
       否则 440×270 的横版画面在手机上只有 373×229，字小到看不清。 */
    var vw = Math.max(240, W.innerWidth || 440), vh = Math.max(240, W.innerHeight || 270);
    var portrait = vh > vw * 1.08;
    var k;
    if (portrait) {
      U.w = Math.round(Math.min(440, vw - 12));
      U.h = Math.round(Math.min(vh * 0.94, U.w * 2.15));
      k = 1;
    } else {
      U.w = 440; U.h = 270;
      k = Math.max(0.82, Math.min(2, Math.min(vw / 460, vh / 286)));
    }
    U.portrait = portrait;
    var cw = Math.round(U.w * k), ch = Math.round(U.h * k);
    cv.style.width = cw + "px"; cv.style.height = ch + "px";
    cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    ctx = cv.getContext("2d");
    pxScale = dpr * k;
    ctx.setTransform(pxScale, 0, 0, pxScale, 0, 0);
    ctx.imageSmoothingEnabled = false;
  }
  function loop(now) {
    raf = W.requestAnimationFrame(loop);
    if (!mask || !mask.classList.contains("open")) return;
    draw(now);
  }
  var onResize = null;
  function open() {
    build(); size(); t0 = performance.now(); got = null; sel = null; mouse.x = mouse.y = -1;
    load(false); layout();
    mask.classList.add("open");
    if (!raf) raf = W.requestAnimationFrame(loop);
    if (!onResize) { onResize = function () { if (mask.classList.contains("open")) size(); }; W.addEventListener("resize", onResize); }
  }
  function close() {
    if (!mask) return;
    mask.classList.remove("open");
    if (raf) { W.cancelAnimationFrame(raf); raf = 0; }
  }

  W.__fyCheckin = { open: open, close: close, get open_() { return !!(mask && mask.classList.contains("open")); },
    get info() { return info; }, reload: load };
})();
