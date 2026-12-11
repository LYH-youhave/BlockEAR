/* fy-bedwars.js — 方域纪元 · 起床战争（BedWars）
 * ------------------------------------------------------------------
 * 4 队标准模式，单机练习（高级 AI 对手）与房间联机（房主权威）同一套规则。
 *
 * 设计要点：
 *   · 规则内核完全自包含（网格地图 / 队伍 / 床 / 资源 / 商店 / 复活 / 胜负），
 *     是纯数据状态机，不依赖 WebGL2，可手动 tick(n) 推进并做纯函数断言。
 *   · 真实世界模式（本模块主体）：由引擎原生世界在 BASE_Y 高空构筑四岛战场，
 *     玩家背包即钱包、资源点刷真实掉落物、商店买的东西真进背包、手持方块
 *     右键由引擎原生搭桥护床、床在复活 / 床破最终淘汰、地图本体不可破坏。
 *     每个队伍岛有村民 NPC（物品商店 / 队伍升级），右键即可开商店。
 *   · DOM 层只做 HUD、商店与结算，不承载玩法数值；规则层钱包是真实背包的镜像。
 *   · Bot 与玩家共用同一套动作接口（移动 / 放置 / 破坏 / 购买 / 攻击），
 *     不作弊：资源只来自拾取与购物，位移受速度上限，攻击受冷却。
 *   · 高级 AI：感知 → 效用评分决策 → A* 航点寻路 → 搭桥子任务 → 团队黑板协同。
 *   · 联机为房主权威：房主写真实世界，访客沿用同步地形只重建保护信息。
 *
 * 规则与数值参考标准起床战争玩法（床复活 / 资源分级 / 商店 / 搭桥 rush）。
 */
(function () {
  'use strict';

  var W = window, D = document;

  /* ================================================================
   * 1. 配置
   * ================================================================ */
  var TEAMS = [
    { id: 0, key: 'red',    name: '绯红', color: '#E8503A', dark: '#8E2A1E' },
    { id: 1, key: 'blue',   name: '湛蓝', color: '#3A7BE8', dark: '#1E428E' },
    { id: 2, key: 'green',  name: '苍翠', color: '#47B45A', dark: '#226B33' },
    { id: 3, key: 'yellow', name: '鎏金', color: '#E8B93A', dark: '#8E6A1E' }
  ];
  /* 四象限岛心 / 中心岛 / 四副岛（钻石点） */
  var ISLES = [
    { x: -18, z: -18, r: 5, team: 0 }, { x: 18, z: -18, r: 5, team: 1 },
    { x: -18, z: 18, r: 5, team: 2 }, { x: 18, z: 18, r: 5, team: 3 },
    { x: 0, z: 0, r: 6, team: -1 },
    { x: -11, z: 0, r: 2, team: -1 }, { x: 11, z: 0, r: 2, team: -1 },
    { x: 0, z: -11, r: 2, team: -1 }, { x: 0, z: 11, r: 2, team: -1 }
  ];
  var GRID_MIN = -30, GRID_MAX = 30;
  var RES = [
    { key: 'iron',    name: '铁锭',   color: '#D8DEE6', tier: 0 },
    { key: 'gold',    name: '金锭',   color: '#F4C542', tier: 1 },
    { key: 'diamond', name: '钻石',   color: '#5BE3D0', tier: 2 },
    { key: 'emerald', name: '绿宝石', color: '#57D97A', tier: 3 }
  ];
  /* 商店：价目参考规则包 price/*，四币种 */
  var SHOP = [
    { id: 'wool',    name: '羊毛 ×16',   cat: '方块', cost: { iron: 4 },   give: { block: 'wool', n: 16 } },
    { id: 'planks',  name: '木板 ×16',   cat: '方块', cost: { iron: 8 },   give: { block: 'planks', n: 16 } },
    { id: 'stone',   name: '末地石 ×12', cat: '方块', cost: { iron: 12 },  give: { block: 'endstone', n: 12 } },
    { id: 'obsidian',name: '黑曜石 ×4',  cat: '方块', cost: { emerald: 4 },give: { block: 'obsidian', n: 4 } },
    { id: 'sword1',  name: '石剑',       cat: '武器', cost: { iron: 10 },  give: { gear: 'sword', lv: 1 } },
    { id: 'sword2',  name: '铁剑',       cat: '武器', cost: { gold: 7 },   give: { gear: 'sword', lv: 2 } },
    { id: 'sword3',  name: '钻石剑',     cat: '武器', cost: { emerald: 3 },give: { gear: 'sword', lv: 3 } },
    { id: 'pick',    name: '铁镐',       cat: '工具', cost: { iron: 12 },  give: { gear: 'pick', lv: 1 } },
    { id: 'shears',  name: '剪刀',       cat: '工具', cost: { iron: 8 },   give: { gear: 'shears', lv: 1 } },
    { id: 'armor',   name: '链甲（永久）',cat: '护甲', cost: { gold: 5 },   give: { gear: 'armor', lv: 1 } },
    { id: 'tnt',     name: 'TNT',        cat: '道具', cost: { gold: 8 },   give: { item: 'tnt', n: 1 } },
    { id: 'fireball',name: '火焰弹',     cat: '道具', cost: { iron: 20 },  give: { item: 'fireball', n: 1 } },
    { id: 'pearl',   name: '末影珍珠',   cat: '道具', cost: { emerald: 1 },give: { item: 'pearl', n: 1 } },
    { id: 'apple',   name: '金苹果',     cat: '道具', cost: { gold: 3 },   give: { item: 'apple', n: 1 } }
  ];
  var DIFF = {
    casual:   { react: 420, noise: 0.42, aim: 0.62, econ: 0.72, bridge: 0.7, team: 0.5, label: '休闲' },
    standard: { react: 220, noise: 0.22, aim: 0.82, econ: 0.9,  bridge: 0.9, team: 0.8, label: '标准' },
    fierce:   { react: 110, noise: 0.08, aim: 0.95, econ: 1.0,  bridge: 1.0, team: 1.0, label: '凶狠' }
  };
  var CFG = {
    respawn: 6, voidY: -24, speed: 4.2, botSpeed: 4.0, reach: 2.4,
    atkCd: 0.55, breakCd: 0.42, dropEvery: 1.6, hz: 20,
    maxHp: 20, bridgeCost: 1
  };
  var TASKS = ['FORTIFY', 'DEFEND_BED', 'COLLECT', 'SHOP', 'BRIDGE', 'RUSH_BED', 'HUNT', 'RETREAT', 'SUPPORT'];

  /* ================================================================
   * 2. 工具
   * ================================================================ */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
  function key(x, z) { return x + ',' + z; }
  function rnd(state) { state.seed = (state.seed * 1664525 + 1013904223) >>> 0; return state.seed / 4294967296; }
  function nowMs() { return Date.now(); }

  /* ================================================================
   * 3. 地图（自包含网格；tile 用 Map 存，key='x,z'）
   *    layer0 = 固定地形（island），layer1 = 玩家放置（placed）
   * ================================================================ */
  var GridMap = {
    tileAt: function (m, x, z) {
      var t = m.tiles.get(key(x, z));
      return t || null;
    },
    solidAt: function (m, x, z) {
      var t = m.tiles.get(key(x, z));
      return !!(t && (t.kind === 'island' || t.kind === 'placed' || t.kind === 'bed'));
    },
    canStand: function (m, x, z) {
      /* 玩家是浮点坐标，取整到格；格上有实体地面即可站 */
      return GridMap.solidAt(m, Math.round(x), Math.round(z));
    },
    isPlaced: function (m, x, z) {
      var t = m.tiles.get(key(x, z));
      return !!(t && t.kind === 'placed');
    },
    place: function (m, x, z, mat, owner) {
      x = Math.round(x); z = Math.round(z);
      if (x < GRID_MIN || x > GRID_MAX || z < GRID_MIN || z > GRID_MAX) return false;
      if (m.tiles.has(key(x, z))) return false;
      m.tiles.set(key(x, z), { kind: 'placed', mat: mat || 'wool', owner: owner, hp: (mat === 'obsidian' ? 8 : mat === 'endstone' ? 3 : 1) });
      return true;
    },
    remove: function (m, x, z) { return m.tiles.delete(key(x, z)); },
    build: function (m) {
      m.tiles = new Map();
      m.gens = [];
      m.beds = [];
      m.shops = [];
      m.spawns = [];
      for (var i = 0; i < ISLES.length; i++) {
        var is = ISLES[i];
        for (var dx = -is.r; dx <= is.r; dx++) for (var dz = -is.r; dz <= is.r; dz++) {
          if (Math.abs(dx) + Math.abs(dz) > is.r + 2) continue;   /* 菱形岛 */
          m.tiles.set(key(is.x + dx, is.z + dz), { kind: 'island', mat: 'stone' });
        }
        if (is.team >= 0) {
          var inx = is.x + (is.x < 0 ? 3 : -3), inz = is.z + (is.z < 0 ? 3 : -3);
          m.beds.push({ team: is.team, x: inx, z: inz, alive: true });
          m.tiles.set(key(inx, inz), { kind: 'bed', team: is.team });
          m.gens.push({ x: is.x - 2, z: is.z, res: 'iron', tier: 0, cd: 0 });
          m.gens.push({ x: is.x + 2, z: is.z, res: 'gold', tier: 1, cd: 0 });
          m.shops.push({ x: is.x, z: is.z + (is.z < 0 ? -3 : 3), team: is.team });
          m.spawns.push({ x: is.x, z: is.z });
        } else if (is.r >= 6) {
          m.gens.push({ x: is.x - 2, z: is.z, res: 'emerald', tier: 3, cd: 0 });
          m.gens.push({ x: is.x + 2, z: is.z, res: 'emerald', tier: 3, cd: 0 });
        } else {
          m.gens.push({ x: is.x, z: is.z, res: 'diamond', tier: 2, cd: 0 });
        }
      }
      return m;
    },
    bedOf: function (m, team) { return m.beds[team]; },
    /* A*：仅在可站立格上走；返回格点数组（不含起点） */
    findPath: function (m, from, to, cache, maxNodes) {
      var sx = Math.round(from.x), sz = Math.round(from.z);
      var tx = Math.round(to.x), tz = Math.round(to.z);
      var ck = key(sx, sz) + '>' + key(tx, tz);
      if (cache && cache.has(ck)) return cache.get(ck);
      if (!GridMap.solidAt(m, tx, tz)) {
        if (cache) cache.set(ck, null);
        return null;                       /* 目标悬空 → 由搭桥子任务处理 */
      }
      var open = [{ x: sx, z: sz, g: 0, f: Math.abs(sx - tx) + Math.abs(sz - tz), p: null }];
      var seen = new Map(); seen.set(key(sx, sz), 0);
      var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      var nodes = 0, limit = maxNodes || 1400, found = null;
      while (open.length && nodes++ < limit) {
        open.sort(function (a, b) { return a.f - b.f; });
        var cur = open.shift();
        if (cur.x === tx && cur.z === tz) { found = cur; break; }
        for (var d = 0; d < 4; d++) {
          var nx = cur.x + dirs[d][0], nz = cur.z + dirs[d][1];
          if (nx < GRID_MIN || nx > GRID_MAX || nz < GRID_MIN || nz > GRID_MAX) continue;
          if (!GridMap.solidAt(m, nx, nz)) continue;
          var ng = cur.g + 1, k = key(nx, nz);
          if (seen.has(k) && seen.get(k) <= ng) continue;
          seen.set(k, ng);
          open.push({ x: nx, z: nz, g: ng, f: ng + Math.abs(nx - tx) + Math.abs(nz - tz), p: cur });
        }
      }
      var out = null;
      if (found) {
        out = []; var n = found;
        while (n && n.p) { out.unshift({ x: n.x, z: n.z }); n = n.p; }
      }
      if (cache) cache.set(ck, out);
      return out;
    }
  };

  /* ================================================================
   * 4. 规则
   * ================================================================ */
  var Rules = {
    /* 只有玩家放置的方块、以及敌队床可破坏；地图本体不可破坏 */
    canBreak: function (state, actor, x, z) {
      x = Math.round(x); z = Math.round(z);
      var t = state.map.tiles.get(key(x, z));
      if (!t) return false;
      if (t.kind === 'placed') return true;
      if (t.kind === 'bed') return t.team !== actor.team;
      return false;
    },
    breakBed: function (state, team, byTeam) {
      var b = state.map.beds[team];
      if (!b || !b.alive) return false;
      b.alive = false;
      state.map.tiles.delete(key(b.x, b.z));
      var t = state.teams[team];
      t.bedAlive = false;
      var killer = state.teams[byTeam];
      if (killer) killer.beds++;
      Rules.log(state, TEAMS[byTeam].name + ' 击破了 ' + TEAMS[team].name + ' 的床！');
      return true;
    },
    kill: function (state, victim, killer) {
      if (!victim.alive || victim.dead) return false;
      victim.alive = false; victim.dead = true; victim.hp = 0;
      victim.deaths++;
      if (killer && killer !== victim) {
        killer.kills++;
        if (!state.teams[victim.team].bedAlive) killer.finalKills++;
      }
      var bed = state.map.beds[victim.team];
      if (bed && bed.alive) { victim.respawnIn = CFG.respawn; }
      else { victim.eliminated = true; }
      Rules.log(state, (killer ? TEAMS[killer.team].name : '虚空') + ' 淘汰了 ' +
        (victim.isBot ? victim.name : '玩家') + (victim.eliminated ? '（最终击杀）' : ''));
      return true;
    },
    respawn: function (state, a) {
      var sp = state.map.spawns[a.team];
      a.x = sp.x; a.z = sp.z; a.hp = CFG.maxHp;
      a.alive = true; a.dead = false; a.respawnIn = 0;
      a.wallet = { iron: 0, gold: 0, diamond: 0, emerald: 0 };
      a.atkT = 0; a.breakT = 0;
    },
    aliveTeams: function (state) {
      var out = [];
      for (var i = 0; i < state.teams.length; i++) {
        var any = false;
        for (var j = 0; j < state.actors.length; j++) {
          var a = state.actors[j];
          if (a.team === i && !a.eliminated) { any = true; break; }
        }
        if (any) out.push(i);
      }
      return out;
    },
    checkWin: function (state) {
      if (state.phase !== 'RUNNING') return state.winner;
      var alive = Rules.aliveTeams(state);
      if (alive.length <= 1) {
        state.winner = alive.length === 1 ? alive[0] : -1;
        state.phase = 'ENDED';
        Rules.buildRanking(state);
        Rules.log(state, state.winner >= 0 ? TEAMS[state.winner].name + ' 获胜！' : '平局');
        return state.winner;
      }
      return null;
    },
    buildRanking: function (state) {
      state.ranking = state.actors.slice().sort(function (a, b) {
        return (b.kills + b.beds * 3 + b.finalKills * 2) - (a.kills + a.beds * 3 + a.finalKills * 2);
      }).map(function (a) {
        return { name: a.name, team: a.team, kills: a.kills, beds: a.beds,
                 finalKills: a.finalKills, isBot: a.isBot };
      });
    },
    log: function (state, text) {
      state.log.push({ t: state.time, text: text });
      if (state.log.length > 60) state.log.shift();
    }
  };

  /* ================================================================
   * 5. 商店 / 背包
   * ================================================================ */
  var Shop = {
    item: function (id) { for (var i = 0; i < SHOP.length; i++) if (SHOP[i].id === id) return SHOP[i]; return null; },
    canAfford: function (a, it) {
      for (var k in it.cost) if ((a.wallet[k] || 0) < it.cost[k]) return false;
      return true;
    },
    buy: function (state, a, id) {
      var it = Shop.item(id);
      if (!it || !a.alive) return { ok: false, why: '无效商品' };
      if (!Shop.canAfford(a, it)) return { ok: false, why: '资源不足' };
      for (var k in it.cost) a.wallet[k] -= it.cost[k];
      var g = it.give;
      if (g.block) a.blocks[g.block] = (a.blocks[g.block] || 0) + g.n;
      else if (g.gear) a.gear[g.gear] = Math.max(a.gear[g.gear] || 0, g.lv);
      else if (g.item) a.items[g.item] = (a.items[g.item] || 0) + g.n;
      a.buys++;
      return { ok: true, item: it };
    },
    bestUpgrade: function (state, a, diff) {
      /* 按当前装备与钱包挑一件最值得买的（供 AI 与「智能购买」用） */
      var cand = [];
      if ((a.blocks.wool || 0) < 8) cand.push({ id: 'wool', w: 3 });
      if ((a.gear.sword || 0) < 1 && a.wallet.iron >= 10) cand.push({ id: 'sword1', w: 2.4 });
      if (!(a.gear.shears) && a.wallet.iron >= 8) cand.push({ id: 'shears', w: 2.0 });
      if (!(a.gear.pick) && a.wallet.iron >= 12) cand.push({ id: 'pick', w: 1.8 });
      if ((a.gear.sword || 0) < 2 && a.wallet.gold >= 7) cand.push({ id: 'sword2', w: 1.6 });
      if (!(a.gear.armor) && a.wallet.gold >= 5) cand.push({ id: 'armor', w: 1.7 });
      if (a.wallet.emerald >= 3) cand.push({ id: 'sword3', w: 1.4 });
      if (a.wallet.emerald >= 4) cand.push({ id: 'obsidian', w: 1.2 });
      if (a.wallet.gold >= 8) cand.push({ id: 'tnt', w: 1.1 });
      cand.sort(function (x, y) { return y.w - x.w; });
      for (var i = 0; i < cand.length; i++) if (Shop.canAfford(a, Shop.item(cand[i].id))) return cand[i].id;
      return null;
    }
  };

  /* ================================================================
   * 6. 动作接口（玩家与 Bot 共用，全部走这里 → 天然「不作弊」）
   * ================================================================ */
  var Act = {
    move: function (state, a, vx, vz, dt) {
      if (!a.alive) return;
      var sp = (a.isBot ? CFG.botSpeed : CFG.speed) * (a.gear.armor ? 1.04 : 1);
      var nx = a.x + clamp(vx, -1, 1) * sp * dt;
      var nz = a.z + clamp(vz, -1, 1) * sp * dt;
      /* 逐步试探，避免一次跨越虚空 */
      if (GridMap.canStand(state.map, nx, a.z)) a.x = nx;
      if (GridMap.canStand(state.map, a.x, nz)) a.z = nz;
      if (vx || vz) a.face = Math.atan2(vz, vx);
      a.moved = (a.moved || 0) + Math.hypot(nx - a.x0 || 0, nz - a.z0 || 0);
      a.x0 = a.x; a.z0 = a.z;
    },
    placeBlock: function (state, a, dx, dz) {
      if (!a.alive) return false;
      var mat = a.selBlock || 'wool';
      if ((a.blocks[mat] || 0) < CFG.bridgeCost) return false;
      var x = Math.round(a.x + dx), z = Math.round(a.z + dz);
      if (!GridMap.place(state.map, x, z, mat, a.team)) return false;
      a.blocks[mat] -= CFG.bridgeCost;
      a.placed++;
      return true;
    },
    breakAt: function (state, a, x, z) {
      if (!a.alive || state.time < a.breakT) return false;
      if (dist(a, { x: x, z: z }) > CFG.reach + 0.6) return false;
      if (!Rules.canBreak(state, a, x, z)) return false;
      var t = state.map.tiles.get(key(Math.round(x), Math.round(z)));
      a.breakT = state.time + CFG.breakCd / (1 + (a.gear.pick || 0) * 0.5);
      if (t.kind === 'bed') {
        Rules.breakBed(state, t.team, a.team);
        a.beds++;
        return true;
      }
      t.hp -= 1 + (a.gear.pick || 0) * 0.5 + (a.gear.shears && t.mat === 'wool' ? 2 : 0);
      if (t.hp <= 0) { GridMap.remove(state.map, x, z); a.broken++; }
      return true;
    },
    attack: function (state, a, target) {
      if (!a.alive || !target.alive || state.time < a.atkT) return false;
      if (dist(a, target) > CFG.reach) return false;
      if (a.team === target.team) return false;
      a.atkT = state.time + CFG.atkCd;
      var dmg = 4 + (a.gear.sword || 0) * 2.2;
      if (target.gear.armor) dmg *= 0.72;
      target.hp -= dmg;
      if (target.hp <= 0) Rules.kill(state, target, a);
      return true;
    },
    pickup: function (state, a) {
      for (var i = state.drops.length - 1; i >= 0; i--) {
        var d = state.drops[i];
        if (dist(a, d) < 1.2) {
          a.wallet[d.res] = (a.wallet[d.res] || 0) + d.n;
          a.picked = (a.picked || 0) + d.n;
          state.drops.splice(i, 1);
        }
      }
    }
  };

  /* ================================================================
   * 7. 高级 AI
   *    sense → decide（效用评分）→ plan（A* + 搭桥）→ act
   *    队级黑板共享主攻目标 / 威胁 / 角色分工；三档难度；分帧调度。
   * ================================================================ */
  var AI = {
    roles: ['GUARD', 'ECON', 'RUSH', 'RUSH'],
    roleOf: function (state, bot) {
      return state.blackboard[bot.team].roles[bot.slot] || 'RUSH';
    },
    nearest: function (state, a, list, filter) {
      var best = null, bd = 1e9;
      for (var i = 0; i < list.length; i++) {
        var o = list[i];
        if (filter && !filter(o)) continue;
        var d = dist(a, o);
        if (d < bd) { bd = d; best = o; }
      }
      return { obj: best, d: bd };
    },
    sense: function (state, bot, diff) {
      var noise = diff.noise;
      var j = function () { return (rnd(state) - 0.5) * noise * 6; };
      var enemies = [], i;
      for (i = 0; i < state.actors.length; i++) {
        var a = state.actors[i];
        if (a.team === bot.team || !a.alive) continue;
        var d = dist(bot, a) + j();
        if (d < 16) enemies.push({ a: a, d: d });
      }
      var bed = state.map.beds[bot.team];
      var bedThreat = null, btd = 1e9;
      for (i = 0; i < enemies.length; i++) {
        var e = enemies[i];
        var bd = dist(e.a, { x: bed.x, z: bed.z });
        if (bd < btd) { btd = bd; bedThreat = e.a; }
      }
      var gen = AI.nearest(state, bot, state.map.gens);
      var shop = AI.nearest(state, bot, state.map.shops, function (s) { return s.team === bot.team; });
      var cover = 0;
      if (bed.alive) {
        for (var dx = -1; dx <= 1; dx++) for (var dz = -1; dz <= 1; dz++) {
          if (!dx && !dz) continue;
          if (GridMap.isPlaced(state.map, bed.x + dx, bed.z + dz)) cover++;
        }
      }
      return {
        hp: bot.hp / CFG.maxHp,
        enemies: enemies, bedThreat: bedThreat, bedThreatD: btd,
        bedAlive: bed.alive, bedCover: cover,
        gen: gen.obj, genD: gen.d, shop: shop.obj, shopD: shop.d,
        wallet: bot.wallet, blocks: bot.blocks, gear: bot.gear,
        role: AI.roleOf(state, bot),
        targetTeam: state.blackboard[bot.team].targetTeam,
        focusTeam: state.blackboard[bot.team].focus
      };
    },
    utility: function (state, bot, s, task, diff) {
      var bb = state.blackboard[bot.team];
      var bed = state.map.beds[bot.team];
      var enemyBed = state.map.beds[s.targetTeam];
      var u = 0;
      switch (task) {
        case 'FORTIFY':
          if (!bed.alive) return -1;
          u = (8 - s.bedCover) * 1.5 + (s.role === 'GUARD' ? 5 : 0)
              + ((bot.blocks.wool || 0) > 0 ? 3 : -4) + (s.enemies.length ? 2 : 0);
          break;
        case 'DEFEND_BED':
          if (!bed.alive || !s.bedThreat) return -1;
          u = 14 - clamp(s.bedThreatD, 0, 14) + (s.role === 'GUARD' ? 5 : 0);
          break;
        case 'COLLECT':
          u = 3 + (s.genD < 3 ? 4 : 0) + (s.role === 'ECON' ? 5 : 0)
              + (4 - Math.min(4, s.wallet.iron / 8 + s.wallet.gold / 4)) * 1.2;
          break;
        case 'SHOP':
          u = (Shop.bestUpgrade(state, bot, diff) ? 7 : -2) + (s.shopD < 3 ? 3 : 0)
              + (s.role === 'ECON' ? 1 : 0);
          break;
        case 'BRIDGE':
          if (!enemyBed) return -1;
          u = (bb.bridgeNeed ? 9 : 1) + ((bot.blocks.wool || 0) >= 4 ? 4 : -6)
              + (s.role === 'RUSH' ? 3 : 0);
          break;
        case 'RUSH_BED':
          if (!enemyBed || !enemyBed.alive) return -1;
          u = (s.role === 'RUSH' ? 8 : 1) + (bb.targetTeam === bot.team ? -99 : 0)
              + (bot.gear.sword ? 3 : -2) + (bot.gear.pick || bot.gear.shears ? 2 : -3)
              + (state.time > 45 ? 3 : 0);
          break;
        case 'HUNT':
          if (!s.enemies.length) return -1;
          u = 3 + (14 - clamp(s.enemies[0].d, 0, 14)) * 0.6
              + (s.hp > 0.5 ? 3 : -2) + (s.bedThreat ? 3 : 0);
          break;
        case 'RETREAT':
          u = s.hp < 0.35 ? 12 - s.hp * 12 : -1;
          u += (s.enemies.length > 1 && s.hp < 0.6) ? 4 : 0;
          break;
        case 'SUPPORT':
          u = (bb.focus ? 5 * diff.team : -1) + (s.role === 'RUSH' ? 1 : 0);
          break;
      }
      /* 任务滞后：续做当前任务有加成，避免抖动 */
      if (bot.task === task) u += 1.8;
      /* 难度噪声 */
      u += (rnd(state) - 0.5) * diff.noise * 4;
      return u;
    },
    decide: function (state, bot) {
      var diff = DIFF[state.difficulty] || DIFF.standard;
      if (state.time < bot.nextDecision) return bot.task;
      bot.nextDecision = state.time + diff.react / 1000 + rnd(state) * 0.12;
      var s = AI.sense(state, bot, diff);
      bot.sense = s;
      var best = 'COLLECT', bu = -1e9;
      for (var i = 0; i < TASKS.length; i++) {
        var u = AI.utility(state, bot, s, TASKS[i], diff);
        if (u > bu) { bu = u; best = TASKS[i]; }
      }
      if (best !== bot.task) {
        bot.taskSince = state.time;
        bot.path = null; bot.pathAt = 0;
      }
      bot.task = best;
      return best;
    },
    plan: function (state, bot) {
      var s = bot.sense;
      if (!s) return null;
      var goal = null, mode = 'walk';
      var bb = state.blackboard[bot.team];
      var bed = state.map.beds[bot.team];
      switch (bot.task) {
        case 'FORTIFY': case 'DEFEND_BED': goal = { x: bed.x, z: bed.z }; break;
        case 'COLLECT': goal = s.gen; break;
        case 'SHOP': goal = s.shop; break;
        case 'RETREAT': goal = s.shop || state.map.spawns[bot.team]; break;
        case 'HUNT': goal = s.enemies.length ? s.enemies[0].a : null; break;
        case 'SUPPORT': goal = bb.focus || s.enemies.length ? (bb.focus || s.enemies[0].a) : null; break;
        case 'RUSH_BED': case 'BRIDGE':
          goal = state.map.beds[s.targetTeam];
          mode = 'bridge';
          break;
      }
      if (!goal) return null;
      var path = GridMap.findPath(state.map, bot, goal, state.pathCache);
      if (!path && mode === 'bridge') {
        /* 目标悬空或路径不通：生成沿直线的搭桥子任务 */
        return { mode: 'bridge', goal: goal, path: null };
      }
      return { mode: mode, goal: goal, path: path || [] };
    },
    act: function (state, bot, dt) {
      if (!bot.alive) return;
      var diff = DIFF[state.difficulty] || DIFF.standard;
      AI.decide(state, bot);
      if (!bot.plan || state.time - bot.planAt > 0.45) {
        bot.plan = AI.plan(state, bot);
        bot.planAt = state.time;
      }
      var p = bot.plan;
      var s = bot.sense;
      if (!p) return;

      /* 通用：近身自动攻击、路过自动拾取、床边自动加固 */
      Act.pickup(state, bot);
      if (s && s.enemies.length) {
        var near = AI.nearest(state, bot, state.actors, function (a) { return a.team !== bot.team && a.alive; });
        if (near.obj && near.d < CFG.reach) Act.attack(state, bot, near.obj);
      }
      if (bot.task === 'FORTIFY' && (bot.blocks.wool || 0) > 0) {
        var bed = state.map.beds[bot.team];
        if (bed.alive && dist(bot, { x: bed.x, z: bed.z }) < 3.5) {
          for (var k = 0; k < 8; k++) {
            var ang = k / 8 * Math.PI * 2;
            if (Act.placeBlock(state, bot, Math.cos(ang) * 1.4, Math.sin(ang) * 1.4)) break;
          }
        }
      }
      if (bot.task === 'SHOP' && s && s.shopD < 2.5) {
        var up = Shop.bestUpgrade(state, bot, diff);
        if (up) Shop.buy(state, bot, up);
      }

      /* 移动 / 搭桥 / 破床 */
      var tgt = null;
      if (p.path && p.path.length) {
        var step = p.path[0];
        tgt = step;
        if (dist(bot, step) < 0.55) p.path.shift();
      } else tgt = p.goal;
      if (tgt) {
        var vx = tgt.x - bot.x, vz = tgt.z - bot.z;
        var len = Math.hypot(vx, vz) || 1;
        vx /= len; vz /= len;
        /* 目标格悬空 → 边走边在前方铺方块（搭桥） */
        var fx = Math.round(bot.x + vx * 1.2), fz = Math.round(bot.z + vz * 1.2);
        if (!GridMap.solidAt(state.map, fx, fz)) {
          if ((bot.blocks.wool || 0) > 0 && Math.random() < diff.bridge) {
            Act.placeBlock(state, bot, vx * 1.2, vz * 1.2);
          }
        }
        Act.move(state, bot, vx, vz, dt);
        /* 到达敌床 → 破床 */
        if (bot.task === 'RUSH_BED' || bot.task === 'BRIDGE') {
          var eb = state.map.beds[s.targetTeam];
          if (eb && eb.alive && dist(bot, { x: eb.x, z: eb.z }) < CFG.reach) {
            Act.breakAt(state, bot, eb.x, eb.z);
          }
        }
      }
      /* 超时任务中断 */
      if (state.time - bot.taskSince > 22) { bot.task = null; bot.plan = null; }
    },
    teamTick: function (state) {
      var diff = DIFF[state.difficulty] || DIFF.standard;
      var teamsAlive = Rules.aliveTeams(state);
      for (var t = 0; t < state.teams.length; t++) {
        var bb = state.blackboard[t];
        /* 主攻目标：优先床已毁或人少的敌队，带协同权重 */
        if (!bb.targetTeamValid(state)) {
          var cand = [];
          for (var i = 0; i < state.teams.length; i++) {
            if (i === t || !state.map.beds[i].alive && state.map.beds[i]) continue;
            if (teamsAlive.indexOf(i) < 0) continue;
            var members = state.actors.filter(function (a) { return a.team === i && !a.eliminated; }).length;
            cand.push({ team: i, score: 10 - members * 2 + (state.map.beds[i].alive ? 0 : 4) + rnd(state) * 2 });
          }
          cand.sort(function (a, b) { return b.score - a.score; });
          bb.targetTeam = cand.length ? cand[0].team : (t + 1) % 4;
          bb.targetSince = state.time;
          bb.bridgeNeed = Math.random() < 0.8 * diff.team;
        }
        if (state.time - bb.targetSince > 30) bb.targetTeamValid = function () { return false; };
        /* 集火目标：离己床最近的敌人 */
        var bed = state.map.beds[t], focus = null, fd = 1e9;
        for (var j = 0; j < state.actors.length; j++) {
          var a = state.actors[j];
          if (a.team === t || !a.alive) continue;
          var d = dist(a, { x: bed.x, z: bed.z });
          if (d < fd) { fd = d; focus = a; }
        }
        bb.focus = fd < 14 ? focus : null;
        /* 角色分工 */
        var bots = state.actors.filter(function (a) { return a.team === t && a.isBot; });
        for (var b = 0; b < bots.length; b++) bb.roles[bots[b].slot] = AI.roles[b % 4];
      }
    }
  };

  /* ================================================================
   * 8. 状态机构造 / tick
   * ================================================================ */
  function newState(opt) {
    opt = opt || {};
    var st = {
      phase: 'WAITING', time: 0, seed: opt.seed || 20261111,
      difficulty: opt.difficulty || 'standard',
      online: !!opt.online, isHost: opt.isHost !== false,
      teams: [], actors: [], drops: [], log: [], ranking: [],
      map: { tiles: new Map(), gens: [], beds: [], shops: [], spawns: [] },
      pathCache: new Map(), blackboard: [], winner: null,
      stats: { ticks: 0, aiDecisions: 0, dropsSpawned: 0 }
    };
    GridMap.build(st.map);
    for (var t = 0; t < 4; t++) {
      st.teams.push({ id: t, bedAlive: true, kills: 0, beds: 0 });
      var bb = {
        targetTeam: (t + 1) % 4, targetSince: 0, focus: null,
        bridgeNeed: false, roles: {},
        targetTeamValid: function (s) {
          return this.targetTeam >= 0 && this.targetTeam < 4 &&
                 s.map.beds[this.targetTeam] && s.map.beds[this.targetTeam].alive &&
                 s.time - this.targetSince < 30;
        }
      };
      st.blackboard.push(bb);
    }
    /* 玩家（本机） */
    var me = makeActor(st, opt.team == null ? 0 : opt.team, false, '你', 0);
    st.me = me; st.actors.push(me);
    /* AI 对手：其余 3 队各 2 名 Bot，共 6 名，含角色分工 */
    var slot = 0;
    for (var tm = 0; tm < 4; tm++) {
      var n = tm === me.team ? 1 : 2;
      for (var k = 0; k < n; k++) {
        var bot = makeActor(st, tm, true, TEAMS[tm].name + '·' + (k + 1), slot++);
        bot.nextDecision = 0; bot.task = 'COLLECT'; bot.taskSince = 0;
        st.actors.push(bot);
      }
    }
    return st;
  }
  function makeActor(st, team, isBot, name, slot) {
    var sp = st.map.spawns[team];
    /* 出生点必须摊开：同一队 1 名玩家 + 2 名 AI 原本都站在岛心，
       第一人称下 AI 与玩家完全重叠 → 肉眼「看不见人机」。
       按黄金角把 AI 放到岛心外圈（网格单位，1 格 = 2 方块）。 */
    var ang = isBot ? (slot * 2.39996) : 0;
    var rad = isBot ? (0.85 + (slot % 3) * 0.55) : 0;
    var sx = sp.x + Math.cos(ang) * rad, sz = sp.z + Math.sin(ang) * rad;
    return {
      id: name, name: name, team: team, isBot: isBot, slot: slot,
      x: sx, z: sz, x0: sx, z0: sz, face: 0,
      hp: CFG.maxHp, alive: true, dead: false, eliminated: false, respawnIn: 0,
      wallet: { iron: 0, gold: 0, diamond: 0, emerald: 0 },
      blocks: { wool: 8, planks: 0, endstone: 0, obsidian: 0 },
      selBlock: 'wool',
      gear: { sword: 0, pick: 0, shears: 0, armor: 0 },
      items: { tnt: 0, fireball: 0, pearl: 0, apple: 0 },
      kills: 0, beds: 0, finalKills: 0, deaths: 0, broken: 0, placed: 0,
      buys: 0, picked: 0, moved: 0,
      atkT: 0, breakT: 0,
      task: 'COLLECT', taskSince: 0, nextDecision: 0, plan: null, planAt: 0, pathAt: 0
    };
  }

  function tick(state, seconds, opts) {
    opts = opts || {};
    var dt = 1 / CFG.hz, n = Math.round(seconds * CFG.hz);
    for (var f = 0; f < n; f++) {
      if (state.phase === 'ENDED') break;
      state.time += dt; state.stats.ticks++;
      if (state.phase !== 'RUNNING') continue;
      /* 资源生成 */
      for (var g = 0; g < state.map.gens.length; g++) {
        var gen = state.map.gens[g];
        gen.cd -= dt;
        if (gen.cd <= 0) {
          gen.cd = CFG.dropEvery * (gen.tier === 0 ? 0.55 : gen.tier === 1 ? 1.3 : gen.tier === 2 ? 3.2 : 5.5)
                   / (state.resRate || 1);
          var exist = 0;
          for (var q = 0; q < state.drops.length; q++) if (state.drops[q].gen === g) exist++;
          if (exist < 8) {
            state.drops.push({ x: gen.x, z: gen.z, res: gen.res, n: 1, gen: g, born: state.time });
            state.stats.dropsSpawned++;
          }
        }
      }
      /* 过期掉落 */
      for (var d = state.drops.length - 1; d >= 0; d--) if (state.time - state.drops[d].born > 40) state.drops.splice(d, 1);
      /* 队级黑板（低频） */
      if (state.stats.ticks % 8 === 0) AI.teamTick(state);
      /* 玩家输入（由外部注入 playerCmd）+ 拾取 + 虚空 */
      var me = state.me;
      if (me && me.alive && opts.cmd) {
        Act.move(state, me, opts.cmd.vx || 0, opts.cmd.vz || 0, dt);
        if (opts.cmd.place) Act.placeBlock(state, me, Math.cos(me.face) * 1.2, Math.sin(me.face) * 1.2);
        if (opts.cmd.breakX != null) Act.breakAt(state, me, opts.cmd.breakX, opts.cmd.breakZ);
        if (opts.cmd.attackX != null) {
          var tg = AI.nearest(state, me, state.actors, function (a) { return a.team !== me.team && a.alive; });
          if (tg.obj) Act.attack(state, me, tg.obj);
        }
      }
      /* Bot 动作（分帧：每 2 tick 一个 Bot，避免主线程卡顿） */
      if (!opts.noAI) {
        var bots = state.botList || (state.botList = state.actors.filter(function (a) { return a.isBot; }));
        if (bots.length) {
          var bi = state.stats.ticks % (bots.length * 2);
          if (bi < bots.length) { AI.act(state, bots[bi], dt * 2); state.stats.aiDecisions++; }
        }
      }
      /* 全体：拾取 / 复活 / 虚空 / 床边恢复 */
      for (var i = 0; i < state.actors.length; i++) {
        var a = state.actors[i];
        if (a.alive) {
          Act.pickup(state, a);
          if (opts.realWorld) {
            /* 真实 3D 世界：坠落 / 着地由引擎物理判定，规则层不做网格虚空结算 */
            a.fallT = 0; a.y = 0;
          } else if (!GridMap.canStand(state.map, a.x, a.z)) {
            /* 悬空：给一次短补救（搭桥），否则坠落 */
            if (!a.fallT) a.fallT = state.time;
            if (state.time - a.fallT > 0.6) { a.y = (a.y || 0) - dt * 9; if ((a.y || 0) < CFG.voidY) Rules.kill(state, a, null); }
          } else { a.fallT = 0; a.y = 0; }
        } else if (!a.eliminated && a.respawnIn > 0) {
          a.respawnIn -= dt;
          /*__BW_NATIVE3__*/ /* 浮点边界：定步长累加可能停在 1e-14 量级正数，统一按归零复活 */
          if (a.respawnIn <= 1e-3) { a.respawnIn = 0; Rules.respawn(state, a); }
        }
      }
      Rules.checkWin(state);
    }
    return state;
  }

  /* ================================================================
   * 9. 联机（host 权威）
   * ================================================================ */
  var Net = {
    serialize: function (state) {
      return JSON.stringify({
        t: +state.time.toFixed(2), p: state.phase, w: state.winner,
        tm: state.teams.map(function (t) { return [t.bedAlive ? 1 : 0, t.kills, t.beds]; }),
        bd: state.map.beds.map(function (b) { return b.alive ? 1 : 0; }),
        pl: (state.map.placedList || []),
        ac: state.actors.map(function (a) {
          return [a.team, +a.x.toFixed(2), +a.z.toFixed(2), a.hp, a.alive ? 1 : 0,
                  a.eliminated ? 1 : 0, a.kills, a.beds, a.isBot ? 1 : 0, a.name];
        }),
        dr: state.drops.map(function (d) { return [d.x, d.z, RES.findIndex(function (r) { return r.key === d.res; }), d.n]; }),
        rk: state.ranking
      });
    },
    onHello: function (sess) {
      var B = W.__fyBedWars;
      if (!B || !B.state || !B.state.online || !B.state.isHost) return;
      try { sess.send([23, 'hello']); } catch (e) {}
      B.broadcast();
    },
    onIntent: function (sess, server, payload) {
      var B = W.__fyBedWars;
      if (!B || !B.state || !B.state.online || !B.state.isHost) return;
      try {
        var m = JSON.parse(payload);
        if (m.t === 'buy') Shop.buy(B.state, B.state.me, m.id);
        else if (m.t === 'place') Act.placeBlock(B.state, B.state.me, m.dx, m.dz);
        else if (m.t === 'break') Act.breakAt(B.state, B.state.me, m.x, m.z);
        else if (m.t === 'team') { B.state.me.team = m.team; }
      } catch (e) {}
    },
    applyState: function (payload) {
      var B = W.__fyBedWars;
      if (!B || !B.state || !B.state.online || B.state.isHost) return;
      try {
        var d = JSON.parse(payload), s = B.state;
        s.time = d.t; s.phase = d.p; s.winner = d.w; s.ranking = d.rk || [];
        for (var i = 0; i < d.tm.length; i++) {
          s.teams[i].bedAlive = !!d.tm[i][0]; s.teams[i].kills = d.tm[i][1]; s.teams[i].beds = d.tm[i][2];
        }
        for (var b = 0; b < d.bd.length; b++) s.map.beds[b].alive = !!d.bd[b];
        for (var a = 0; a < d.ac.length && a < s.actors.length; a++) {
          var x = d.ac[a], o = s.actors[a];
          o.x = x[1]; o.z = x[2]; o.hp = x[3]; o.alive = !!x[4];
          o.eliminated = !!x[5]; o.kills = x[6]; o.beds = x[7];
        }
        s.drops = d.dr.map(function (r) { return { x: r[0], z: r[1], res: (RES[r[2]] || RES[0]).key, n: r[3], born: s.time }; });
        if (B.render) B.render();
      } catch (e) {}
    }
  };

  /* ================================================================
   * 10. 真实世界战场（Arena）
   *    在引擎真实 3D 世界里生成 4 队浮空岛 / 床 / 资源点 / 商店，
   *    并把玩家放置 / 破坏同步回规则层。
   * ================================================================ */
  /*__BW_NATIVE__*/ /*__BW_NATIVE2__*/
  /* ================================================================
   * 10a. 引擎原生背包桥接
   *   真实世界模式下：玩家的钱 = 背包里的资源物品，买的货 = 真实物品，
   *   放置方块由引擎原生 consumeSelected 消耗。这里只做读写桥接。
   * ================================================================ */
  var RES_ITEM = { iron: 'iron_ingot', gold: 'gold_ingot', diamond: 'diamond', emerald: 'emerald' };
  var RES_BY_TIER = ['iron', 'gold', 'diamond', 'emerald'];
  var WOOL_ITEM = ['red_wool', 'blue_wool', 'lime_wool', 'yellow_wool'];
  var GOODS = {
    wool:     function (team) { return [[WOOL_ITEM[team] || 'white_wool', 16]]; },
    planks:   function () { return [['oak_planks', 16]]; },
    stone:    function () { return [['end_stone', 12]]; },
    obsidian: function () { return [['obsidian', 4]]; },
    sword1:   function () { return [['stone_sword', 1]]; },
    sword2:   function () { return [['iron_sword', 1]]; },
    sword3:   function () { return [['diamond_sword', 1]]; },
    pick:     function () { return [['iron_pickaxe', 1]]; },
    shears:   function () { return [['shears', 1]]; },
    armor:    function () { return [['chainmail_helmet', 1], ['chainmail_chestplate', 1],
                                    ['chainmail_leggings', 1], ['chainmail_boots', 1]]; },
    tnt:      function () { return [['tnt', 1]]; },
    fireball: function () { return [['fire_charge', 1]]; },
    pearl:    function () { return [['ender_pearl', 1]]; },
    apple:    function () { return [['golden_apple', 1]]; }
  };

  function bwPlayer() { return WORLD.game && WORLD.game.player; }

  var Inv = {
    inv: function () { var p = bwPlayer(); return p && p.inventory; },
    stack: function (id, n) {
      var C = core(); if (!C || !C.Stack) return null;
      try { return C.Stack.of(id, n); } catch (e) { return null; }
    },
    count: function (id) {
      var iv = this.inv(); if (!iv || !iv.main) return 0;
      var n = 0;
      for (var i = 0; i < iv.main.length; i++) {
        var it = iv.main[i];
        if (it && it.item && it.item.id === id) n += it.count;
      }
      return n;
    },
    wallet: function () {
      return { iron: this.count('iron_ingot'), gold: this.count('gold_ingot'),
               diamond: this.count('diamond'), emerald: this.count('emerald') };
    },
    give: function (id, n) {
      var iv = this.inv(), st = this.stack(id, n);
      if (!iv || !st || !iv.add) return false;
      try { iv.add(st); iv.version++; return true; } catch (e) { return false; }
    },
    take: function (id, n) {
      var iv = this.inv(); if (!iv || !iv.main) return false;
      if (this.count(id) < n) return false;
      var left = n;
      for (var i = 0; i < iv.main.length && left > 0; i++) {
        var it = iv.main[i];
        if (!it || !it.item || it.item.id !== id) continue;
        var d = Math.min(it.count, left);
        it.count -= d; left -= d;
        if (it.count <= 0) { try { iv.setSlot(i, null); } catch (e) { iv.main[i] = null; } }
      }
      iv.version++;
      return left === 0;
    },
    setSlot: function (i, id, n) {
      var iv = this.inv(), st = this.stack(id, n);
      if (!iv || !st || !iv.setSlot) return;
      try { iv.setSlot(i, st); } catch (e) {}
    },
    clear: function () { var iv = this.inv(); if (iv && iv.clear) iv.clear(); },
    /* 开局装备：木剑 + 队伍色羊毛 + 剪刀 + 少量启动铁，全在快捷栏 */
    kit: function (team) {
      var iv = this.inv(); if (!iv) return false;
      this.clear();
      this.setSlot(0, 'wooden_sword', 1);
      this.setSlot(1, WOOL_ITEM[team] || 'white_wool', 32);
      this.setSlot(2, 'shears', 1);
      this.setSlot(3, 'iron_ingot', 8);
      try { iv.selected = 1; iv.version++; } catch (e) {}
      return true;
    },
    /* 复活补给：保留已购装备，只补基础剑与一组方块 */
    refill: function (team) {
      var swords = this.count('wooden_sword') + this.count('stone_sword') +
                   this.count('iron_sword') + this.count('diamond_sword');
      if (swords === 0) this.give('wooden_sword', 1);
      var w = WOOL_ITEM[team] || 'white_wool';
      if (this.blocks() < 8) this.give(w, 16);
      if (!this.count('shears')) this.give('shears', 1);
    },
    blocks: function () {
      var n = 0, ids = ['white_wool', 'red_wool', 'blue_wool', 'lime_wool',
                        'yellow_wool', 'oak_planks', 'end_stone', 'obsidian'];
      for (var i = 0; i < ids.length; i++) n += this.count(ids[i]);
      return n;
    }
  };

  /* 真实世界购买：背包扣货币 → 货品真发进背包 → 规则层记一笔（统计/联机） */
  function nativeBuy(state, id) {
    var it = Shop.item(id);
    if (!it || !state || !state.me) return { ok: false, why: '无效商品' };
    if (!bwPlayer()) return Shop.buy(state, state.me, id);
    var cost = it.cost, k;
    for (k in cost) {
      var rid = RES_ITEM[k];
      if (!rid || Inv.count(rid) < cost[k]) return { ok: false, why: '资源不足' };
    }
    for (k in cost) Inv.take(RES_ITEM[k], cost[k]);
    var mk = GOODS[id], list = mk ? mk(state.me.team) : [];
    for (var j = 0; j < list.length; j++) Inv.give(list[j][0], list[j][1]);
    Shop.buy(state, state.me, id);   /* 钱包镜像下一帧由 Inv.wallet() 覆盖 */
    return { ok: true, item: it, n: list.length };
  }

  var SCALE = 2;          /* 1 规则格 = 2 方块 */
  var BASE_Y = 200;       /* 战场基准高度（高空，与地表完全隔离） */
  var PAD_H = 3;          /* 岛体厚度 */
  var ARENA_MARGIN = 8;   /* 战场包围盒外扩（chunk 对齐余量） */
  var WORLD = { game: null, level: null, world: null, live: false, ready: false };

  var GUARD = {
    selfWrite: 0,
    body: null,       /* Set: 地图本体坐标 'x,y,z' */
    placed: null,     /* Set: 玩家放置方块坐标 */
    bed: null,        /* Map: 'x,y,z' -> team */
    gen: null,        /* Map: 'x,y,z' -> gen 索引 */
    shop: null,       /* Map: 'x,y,z' -> team */
    origin: { x: 0, z: 0 },
    chunks: [],       /* 需要驻留的 chunk */
    builtBlocks: 0
  };

  function gk(x, y, z) { return x + ',' + y + ',' + z; }
  function gx2w(gx) { return Math.round(GUARD.origin.x + gx * SCALE); }
  function gz2w(gz) { return Math.round(GUARD.origin.z + gz * SCALE); }
  function wx2g(wx) { return (wx - GUARD.origin.x) / SCALE; }
  function wz2g(wz) { return (wz - GUARD.origin.z) / SCALE; }

  function core() { return W.__fyBWCore || null; }
  function stateOf(name) {
    var C = core();
    if (!C) return 0;
    try { return C.blockState(name) || 0; } catch (e) { return 0; }
  }
  function withProp(st, prop, val) {
    var C = core();
    if (!C || !C.withProp) return st;
    try { return C.withProp(st, prop, val) || st; } catch (e) { return st; }
  }

  /* 原始写入（绕过保护判定，用于战场构筑） */
  function rawSet(level, x, y, z, st) {
    if (!level) return;
    if (GUARD.dry) { GUARD.builtBlocks++; return; }
    GUARD.selfWrite++;
    try { level.setBlock(x, y, z, st); } catch (e) {}
    GUARD.selfWrite--;
    GUARD.builtBlocks++;
  }

  function rawAir(level, x, y, z) { rawSet(level, x, y, z, 0); }

  /* ---- 资源生成器：刷「真实掉落物」，玩家走近吸进背包 ---- */
  /*__BW_NATIVE3__*/
  /* ================================================================
   * 10b. 队伍升级 + 商店村民 NPC
   *   标准起床战争每个队伍岛有物品商店与队伍升级两名村民。这里用引擎原生
   *   villager 实体做可见 NPC，覆盖 interact 让右键直接打开 BedWars 商店，
   *   绕开引擎自带交易屏（其价目表与本玩法的四币种不兼容）。
   *   升级效果放在表现层（掉落冷却 / 背包补给），不触碰规则层数值，
   *   避免影响 tests/test_bedwars.js 的纯函数断言。
   * ================================================================ */
  var UPG = { gen: 0 };
  var UPGRADES = [
    { id: 'gen1',   name: '资源加速器 I',  desc: '本队铁 / 金生成速度 +40%',      cost: 2, level: 1, need: 1 },
    { id: 'gen2',   name: '资源加速器 II', desc: '本队铁 / 金生成速度 +120%',     cost: 4, level: 2, need: 2 },
    { id: 'supply', name: '应急补给',      desc: '立即获得队伍羊毛 ×16 + 铁锭 ×8', cost: 1, supply: true }
  ];
  function upgItem(id) {
    for (var i = 0; i < UPGRADES.length; i++) if (UPGRADES[i].id === id) return UPGRADES[i];
    return null;
  }
  function nativeUpgrade(id) {
    var s = B.state;
    if (!s || !s.me || !s.me.alive) return { ok: false, why: '已淘汰，无法购买' };
    var u = upgItem(id);
    if (!u) return { ok: false, why: '无效升级' };
    if (u.level) {
      if (UPG.gen >= u.level) return { ok: false, why: '该升级已购买' };
      if (UPG.gen < u.need - 1) return { ok: false, why: '需要先购买前置升级' };
    }
    if (Inv.count('diamond') < u.cost) return { ok: false, why: '钻石不足' };
    if (!Inv.take('diamond', u.cost)) return { ok: false, why: '钻石不足' };
    if (u.level) UPG.gen = u.level;
    if (u.supply) {
      Inv.give(WOOL_ITEM[s.me.team] || 'white_wool', 16);
      Inv.give('iron_ingot', 8);
    }
    mirrorWallet(s);
    return { ok: true, name: u.name };
  }

  var ShopNpc = {
    ents: [],
    reset: function () {
      var C = core(), lv = WORLD.level;
      if (C && C.despawn && lv) {
        for (var i = 0; i < this.ents.length; i++) {
          try { C.despawn(lv, this.ents[i].e); } catch (e) {}
        }
      }
      this.ents = [];
      UPG.gen = 0;
    },
    spawn: function () {
      var C = core(), lv = WORLD.level, self = this;
      this.reset();
      if (!C || !C.spawnMob || !lv || !GUARD.shop) return 0;
      GUARD.shop.forEach(function (team, k) {
        var q = k.split(','), bx = +q[0], by = +q[1], bz = +q[2];
        /* 箱子两侧各站一名村民，站在 3×3 木板平台内 */
        var spots = [[bx - 1, by, bz], [bx + 1, by, bz]];
        for (var j = 0; j < 2; j++) {
          var e = C.spawnMob(lv, 'villager', spots[j][0], spots[j][1], spots[j][2]);
          if (!e) continue;
          var tab = j === 0 ? 'item' : 'upgrade';
          try {
            e.__fyBwNpc = true;
            e.__fyBwTeam = team;
            e.__fyBwTab = tab;
            e.customName = j === 0 ? '物品商店' : '队伍升级';
            e.persistent = true;
            if ('profession' in e) e.profession = j === 0 ? 'librarian' : 'weaponsmith';
            /* 空报价表：避免村民 AI 调 updateTrades 依赖引擎预设价目表 */
            e.getOffers = function () { return []; };
            /* 右键村民 → 打开 BedWars 商店（绕开引擎默认商人屏） */
            e.interact = function () {
              try { Hud.openShop(this.__fyBwTab); } catch (err) {}
              return true;
            };
          } catch (err) {}
          self.ents.push({ e: e, x: spots[j][0], y: spots[j][1], z: spots[j][2],
                           tab: tab, team: team });
        }
      });
      return this.ents.length;
    },
    sync: function () {
      /* 每帧锁回商店平台，防止村民 AI 游走掉下浮空岛 / 被误伤消失 */
      for (var i = 0; i < this.ents.length; i++) {
        var n = this.ents[i], e = n.e;
        try {
          e.moveTo(n.x + 0.5, n.y, n.z + 0.5, 0, 0);
          e.dx = 0; e.dy = 0; e.dz = 0;
          e.target = null;
          if (typeof e.health === 'number' && e.health < 20) e.health = 20;
        } catch (err) {}
      }
    },
    count: function () { return this.ents.length; }
  };

  var DropSys = {
    list: [], t: 0, cd: {},
    reset: function () {
      this.cd = {};
      var C = core(), lv = WORLD.level;
      if (C && C.despawn && lv) {
        for (var i = 0; i < this.list.length; i++) {
          try { if (this.list[i].ent) C.despawn(lv, this.list[i].ent); } catch (e) {}
        }
      }
      this.list = []; this.t = 0;
    },
    spawn: function (dt) {
      var C = core(), lv = WORLD.level;
      if (!C || !C.makeDrop || !lv || !GUARD.gen) return;
      this.t += dt;
      if (this.t < 0.25) return;
      this.t = 0;
      var now = nowMs(), live = {}, L = this.list;
      for (var i = L.length - 1; i >= 0; i--) {
        var d = L[i];
        if (!d.ent || d.ent.removed || now - d.born > 45000) {
          if (d.ent && !d.ent.removed && C.despawn) { try { C.despawn(lv, d.ent); } catch (e) {} }
          L.splice(i, 1); continue;
        }
        live[d.gk] = (live[d.gk] || 0) + 1;
      }
      GUARD.gen.forEach(function (info, gkey) {
        var tier = info.tier | 0;
        var res = RES_BY_TIER[tier] || 'iron', rid = RES_ITEM[res];
        var cap = tier >= 2 ? 3 : 5;
        /* 每种资源按标准起床战争节奏独立限速：铁快、金中、钻/绿宝石慢 */
        var cd = DropSys.cd[gkey];
        if (cd == null) cd = DropSys.cd[gkey] = Math.random() * 0.6;
        if (cd > 0) { DropSys.cd[gkey] = cd - 0.25; return; }
        if ((live[gkey] || 0) >= cap) return;
        var q = gkey.split(',');
        var st = Inv.stack(rid, 1);
        if (!st) return;
        var ent = C.makeDrop(lv, st, (+q[0]) + 0.5, (+q[1]) + 1.15, (+q[2]) + 0.5);
        if (!ent) return;
        /* 由我们自己判定拾取，避免引擎重复给一份 */
        try { ent.pickupDelay = 32767; ent.__fyBwDrop = true; } catch (e) {}
        var baseCd = [0.9, 3.6, 8, 14][tier] || 1;
        /*__BW_NATIVE3__*/ /* 队伍升级「资源加速器」只作用于本队铁 / 金点 */
        var _st = B.state;
        if (tier < 2 && _st && _st.me && info.team === _st.me.team) {
          baseCd *= UPG.gen >= 2 ? 0.45 : (UPG.gen >= 1 ? 0.7 : 1);
        }
        DropSys.cd[gkey] = baseCd;
        L.push({ ent: ent, gk: gkey, res: rid, born: now });
      });
    },
    collect: function (state) {
      var p = bwPlayer(), C = core(), lv = WORLD.level;
      if (!p || !C || !lv) return;
      var L = this.list, got = 0;
      for (var i = L.length - 1; i >= 0; i--) {
        var d = L[i];
        if (!d.ent || d.ent.removed) { L.splice(i, 1); continue; }
        var dx = d.ent.x - p.x, dy = d.ent.y - p.y, dz = d.ent.z - p.z;
        if (dx * dx + dy * dy + dz * dz > 2.9) continue;
        if (Inv.give(d.res, 1)) {
          if (C.despawn) { try { C.despawn(lv, d.ent); } catch (e) {} }
          L.splice(i, 1); got++;
        }
      }
      if (got) mirrorWallet(state);
    }
  };

  /* 规则层钱包 ← 真实背包（让 Shop.canAfford / 联机序列化 都对齐） */
  function mirrorWallet(state) {
    if (!state || !state.me || !bwPlayer()) return;
    var w = Inv.wallet();
    state.me.wallet.iron = w.iron; state.me.wallet.gold = w.gold;
    state.me.wallet.diamond = w.diamond; state.me.wallet.emerald = w.emerald;
  }

  /* ---- 死亡接管：床在→倒计时复活，床毁→最终淘汰 ---- */
  function onPlayerDeath(state, reason) {
    var g = WORLD.game, p = g && g.player;
    if (!state || !state.me || !p) return;
    if (!state.me.alive || Mount.deadLatch) return;
    Mount.deadLatch = true;
    var bed = state.map.beds[state.me.team];
    var bedAlive = !!(bed && bed.alive);
    Rules.kill(state, state.me, null);
    /* 立刻清掉引擎死亡状态，复活流程由规则层倒计时接管 */
    try { if (g.respawnInPlace) g.respawnInPlace(); } catch (e) {}
    try {
      p.health = p.maxHealth || 20; p.dead = false; p.deathTime = 0;
      p.hurtTime = 0; p.removed = false; p.fallDistance = 0;
      if (g.setScreen) g.setScreen(null);
    } catch (e) {}
    state.me.hp = p.health;   /* 防止 syncPlayerHurt 反向把满血写成 0 */
    var _sp0 = state.map.spawns[state.me.team];
    if (_sp0) Arena.teleportPlayer(_sp0.x, _sp0.z);
    if (bedAlive) {
      Hud.hint((reason || '你被淘汰了') + ' · 床还在，' + Math.ceil(CFG.respawn) + ' 秒后复活');
    } else {
      try { if (p.setGameMode) p.setGameMode('spectator'); } catch (e) {}
      Hud.hint('你的床已被摧毁 · 最终淘汰');
    }
    Hud.flash();
  }

  var Arena = {
    /* ---- 坐标 ---- */
    g2w: function (gx, gz) { return { x: gx2w(gx), z: gz2w(gz) }; },
    w2g: function (wx, wz) { return { x: wx2g(wx), z: wz2g(wz) }; },

    inBounds: function (x, y, z) {
      var b = GUARD.bounds;
      if (!b) return false;
      return x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && y >= b.y0 && y <= b.y1;
    },

    /* ---- 需要驻留的 chunk 列表（只取岛屿实际覆盖的 chunk，避免空载）---- */
    chunkList: function () {
      var out = [], seen = {};
      function add(cx, cz) {
        var k = cx + ':' + cz;
        if (seen[k]) return;
        seen[k] = 1;
        out.push([cx, cz]);
      }
      for (var i = 0; i < ISLES.length; i++) {
        var isle = ISLES[i];
        var cx = gx2w(isle.x), cz = gz2w(isle.z), r = isle.r * SCALE + 2;
        for (var c = (cx - r) >> 4; c <= ((cx + r) >> 4); c++) {
          for (var d = (cz - r) >> 4; d <= ((cz + r) >> 4); d++) add(c, d);
        }
      }
      return out;
    },

    /* ---- 请求 chunk 驻留（ticket 保证不被卸载） ---- */
    requestChunks: function () {
      var ch = WORLD.game && WORLD.game.chunks;
      if (!ch || !ch.setTicket) return;
      var list = this.chunkList();
      for (var i = 0; i < list.length; i++) {
        try { ch.setTicket(list[i][0], list[i][1], false, 48); } catch (e) {}
      }
    },

    loadedCount: function () {
      var w = WORLD.world;
      if (!w) return 0;
      var list = this.chunkList(), n = 0;
      for (var i = 0; i < list.length; i++) {
        if (w.getChunk(list[i][0], list[i][1])) n++;
      }
      return n;
    },

    /* ---- 战场边界（世界坐标）---- */
    computeBounds: function () {
      var maxR = 0;
      for (var i = 0; i < ISLES.length; i++) {
        var d = Math.hypot(ISLES[i].x, ISLES[i].z) + ISLES[i].r;
        if (d > maxR) maxR = d;
      }
      var half = Math.ceil(maxR * SCALE) + ARENA_MARGIN;
      GUARD.bounds = {
        x0: GUARD.origin.x - half, x1: GUARD.origin.x + half,
        z0: GUARD.origin.z - half, z1: GUARD.origin.z + half,
        y0: BASE_Y - PAD_H - 2, y1: BASE_Y + 48
      };
      return GUARD.bounds;
    },

    /* ---- 构筑：清空 + 岛体 + 床 + 资源点 + 商店 ---- */
    build: function (writeWorld) {
      var level = WORLD.level;
      if (!level) return false;
      GUARD.dry = writeWorld === false;
      GUARD.body = new Set();
      GUARD.placed = new Set();
      GUARD.bed = new Map();
      GUARD.gen = new Map();
      GUARD.shop = new Map();
      GUARD.builtBlocks = 0;

      var b = this.computeBounds();

      var stoneSt = stateOf('stone');
      var woolSt = [stateOf('red_wool'), stateOf('blue_wool'), stateOf('lime_wool'), stateOf('yellow_wool')];

      /* 1) 各岛（基准面远高于地表，无需整片清空） */
      for (var k = 0; k < ISLES.length; k++) {
        var isle = ISLES[k];
        var cx = gx2w(isle.x), cz = gz2w(isle.z), r = isle.r * SCALE;
        var top = isle.team >= 0 ? woolSt[isle.team] : stoneSt;
        var fill = isle.team >= 0 ? woolSt[isle.team] : stoneSt;
        this.disc(level, cx, cz, BASE_Y, r, top, fill);

        if (isle.team >= 0) {
          this.buildTeamBase(level, isle, cx, cz, r);
        } else if (isle.r >= 6) {
          this.buildCenter(level, cx, cz, r);
        } else {
          this.buildDiamond(level, cx, cz, r, k);
        }
      }

      GUARD.dry = false;
      return true;
    },

    disc: function (level, cx, cz, y, r, top, fill) {
      var rr = r * r;
      var body = GUARD.body;
      for (var dx = -r; dx <= r; dx++) {
        for (var dz = -r; dz <= r; dz++) {
          if (dx * dx + dz * dz > rr) continue;
          var wx = cx + dx, wz = cz + dz;
          rawSet(level, wx, y, wz, top);
          body.add(gk(wx, y, wz));
          for (var h = 1; h <= PAD_H; h++) {
            rawSet(level, wx, y - h, wz, fill);
            body.add(gk(wx, y - h, wz));
          }
        }
      }
    },

    /* ---- 队基础：床 + 铁/金点 + 商店 ---- */
    buildTeamBase: function (level, isle, cx, cz, r) {
      var team = isle.team;
      var bedSt = stateOf(['red_bed', 'blue_bed', 'lime_bed', 'yellow_bed'][team] || 'red_bed');
      bedSt = withProp(bedSt, 'facing', 'south');
      var foot = withProp(bedSt, 'part', 'foot');
      var head = withProp(bedSt, 'part', 'head');
      /* 与规则层 GridMap.build 的 beds 坐标一致，破床时才能命中真实方块 */
      var bgx = isle.x + (isle.x < 0 ? 3 : -3), bgz = isle.z + (isle.z < 0 ? 3 : -3);
      var bx = gx2w(bgx), bz = gz2w(bgz);
      rawSet(level, bx, BASE_Y + 1, bz, foot);
      rawSet(level, bx, BASE_Y + 1, bz + 1, head);
      GUARD.bed.set(gk(bx, BASE_Y + 1, bz), team);
      GUARD.bed.set(gk(bx, BASE_Y + 1, bz + 1), team);
      GUARD.body.delete(gk(bx, BASE_Y + 1, bz));
      GUARD.body.delete(gk(bx, BASE_Y + 1, bz + 1));

      /* 床周边羊毛护台 */
      for (var dx = -1; dx <= 1; dx++) {
        for (var dz = -1; dz <= 2; dz++) {
          if (dx === 0 && dz >= 0 && dz <= 1) continue;
          rawSet(level, bx + dx, BASE_Y + 1, bz + dz, 0);
        }
      }

      /*__BW_NATIVE4__*/
      /* 四角分工，避免与规则层床位（朝中心内侧角）重叠：
         床 = (−sgnX·off, −sgnZ·off)，铁 = (sgnX·off, sgnZ·off)，
         金 = (sgnX·off, −sgnZ·off)，商店 = (−sgnX·off, sgnZ·off) */
      var ironSt = stateOf('iron_block'), goldSt = stateOf('gold_block');
      var off = Math.round(r * 0.55);
      var sgnX = cx < GUARD.origin.x ? -1 : 1, sgnZ = cz < GUARD.origin.z ? -1 : 1;
      var ix = cx + sgnX * off, iz = cz + sgnZ * off;
      var jx = cx + sgnX * off, jz = cz - sgnZ * off;
      rawSet(level, ix, BASE_Y + 1, iz, ironSt);
      rawSet(level, jx, BASE_Y + 1, jz, goldSt);
      GUARD.gen.set(gk(ix, BASE_Y + 1, iz), { tier: 0, team: team, gx: wx2g(ix), gz: wz2g(iz) });
      GUARD.gen.set(gk(jx, BASE_Y + 1, jz), { tier: 1, team: team, gx: wx2g(jx), gz: wz2g(jz) });
      GUARD.body.delete(gk(ix, BASE_Y + 1, iz));
      GUARD.body.delete(gk(jx, BASE_Y + 1, jz));

      /* 商店：与床相对的第四个外侧角 */
      var sx = cx - sgnX * off, sz = cz + sgnZ * off;
      var plank = stateOf('oak_planks'), chest = stateOf('chest');
      for (var ox = -1; ox <= 1; ox++) {
        for (var oz = -1; oz <= 1; oz++) {
          rawSet(level, sx + ox, BASE_Y, sz + oz, plank);
          GUARD.body.add(gk(sx + ox, BASE_Y, sz + oz));
        }
      }
      rawSet(level, sx, BASE_Y + 1, sz, chest);
      GUARD.shop.set(gk(sx, BASE_Y + 1, sz), team);
      GUARD.body.delete(gk(sx, BASE_Y + 1, sz));

      /*__BW_NATIVE4__*/ /* 最后重写床：防止资源点 / 商店 / 引擎多方块联动把它覆盖 */
      rawSet(level, bx, BASE_Y + 1, bz, foot);
      rawSet(level, bx, BASE_Y + 1, bz + 1, head);
      GUARD.bed.set(gk(bx, BASE_Y + 1, bz), team);
      GUARD.bed.set(gk(bx, BASE_Y + 1, bz + 1), team);
      GUARD.body.delete(gk(bx, BASE_Y + 1, bz));
      GUARD.body.delete(gk(bx, BASE_Y + 1, bz + 1));
      GUARD.gen.delete(gk(bx, BASE_Y + 1, bz));
      GUARD.shop.delete(gk(bx, BASE_Y + 1, bz));
    },

    /* ---- 中心岛：钻石 / 绿宝石 ---- */
    buildCenter: function (level, cx, cz, r) {
      var dia = stateOf('diamond_block'), eme = stateOf('emerald_block');
      var d = Math.round(r * 0.62);
      var pts = [[cx - d, cz - d], [cx + d, cz - d], [cx - d, cz + d], [cx + d, cz + d]];
      for (var i = 0; i < 4; i++) {
        var p = pts[i];
        rawSet(level, p[0], BASE_Y + 1, p[1], dia);
        GUARD.gen.set(gk(p[0], BASE_Y + 1, p[1]), { tier: 2, team: -1, gx: wx2g(p[0]), gz: wz2g(p[1]) });
        GUARD.body.delete(gk(p[0], BASE_Y + 1, p[1]));
      }
      rawSet(level, cx, BASE_Y + 1, cz, eme);
      GUARD.gen.set(gk(cx, BASE_Y + 1, cz), { tier: 3, team: -1, gx: wx2g(cx), gz: wz2g(cz) });
      GUARD.body.delete(gk(cx, BASE_Y + 1, cz));
    },

    /* ---- 侧岛：钻石 ---- */
    buildDiamond: function (level, cx, cz, r, idx) {
      var dia = stateOf('diamond_block');
      rawSet(level, cx, BASE_Y + 1, cz, dia);
      GUARD.gen.set(gk(cx, BASE_Y + 1, cz), { tier: 2, team: -1, gx: wx2g(cx), gz: wz2g(cz) });
      GUARD.body.delete(gk(cx, BASE_Y + 1, cz));
    },

    /* ---- 方块写入保护 ---- */
    installGuards: function () {
      var level = WORLD.level;
      if (!level || level.__fyBwGuard) return;
      level.__fyBwGuard = true;

      var origDestroy = level.destroyBlock;
      level.__fyBwOrigDestroy = origDestroy;
      level.destroyBlock = function (x, y, z) {
        if (!WORLD.live) return origDestroy.apply(this, arguments);
        if (GUARD.selfWrite > 0) return origDestroy.apply(this, arguments);
        if (!Arena.inBounds(x, y, z)) return origDestroy.apply(this, arguments);

        var k = gk(x, y, z);
        /* 床：击破判定 */
        if (GUARD.bed.has(k)) {
          var team = GUARD.bed.get(k);
          var st = Arena.state();
          if (st && st.phase === 'RUNNING') {
            Arena.breakBedWorld(team);
          }
          return false; /* 床方块由规则层统一清除，避免双触发 */
        }
        /* 地图本体 / 生成器 / 商店：不可破坏（起床战争只能挖玩家放的方块） */
        if (GUARD.body.has(k) || GUARD.gen.has(k) || GUARD.shop.has(k)) {
          Arena.hint(GUARD.gen.has(k) ? '这是资源生成器，走近拾取掉落的铁 / 金' :
                     GUARD.shop.has(k) ? '这是队伍商店' : '地图本体不可破坏');
          return false;
        }
        /* 玩家放置方块：允许，并同步规则层 */
        if (GUARD.placed.has(k)) {
          GUARD.placed.delete(k);
          Arena.onPlacedRemoved(x, y, z);
          return origDestroy.apply(this, arguments);
        }
        /* 战场空域内的其它方块（例如对方搭的桥）按放置方块处理 */
        Arena.onPlacedRemoved(x, y, z);
        return origDestroy.apply(this, arguments);
      };

      var origSet = level.setBlock;
      level.__fyBwOrigSet = origSet;
      level.setBlock = function (x, y, z, st) {
        if (WORLD.live && GUARD.selfWrite === 0 && Arena.inBounds(x, y, z)) {
          var k = gk(x, y, z);
          /* 不允许覆盖床 / 资源点 / 商店 */
          if ((GUARD.bed.has(k) || GUARD.gen.has(k) || GUARD.shop.has(k)) && st !== 0) {
            return this.world.getState(x, y, z);
          }
          var wasAir = this.world.getState(x, y, z) === 0;
          var r = origSet.apply(this, arguments);
          if (st !== 0 && wasAir) {
            GUARD.placed.add(k);
            Arena.onPlacedAdded(x, y, z, st);
          } else if (st === 0) {
            GUARD.placed.delete(k);
          }
          return r;
        }
        return origSet.apply(this, arguments);
      };
    },

    /* ---- 规则层同步 ---- */
    state: function () { return B.state; },

    /* 玩家手持方块右键放置：引擎已 consumeSelected 扣了背包，
       这里只把方块登记进规则层网格（供 AI 寻路 / 破床判定），不再扣虚拟计数。 */
    onPlacedAdded: function (x, y, z, st) {
      var s = this.state();
      if (!s) return;
      var g = { x: wx2g(x), z: wz2g(z) };
      var mat = 'wool';
      var C = core();
      var name = '';
      try { name = C.blockName(st); } catch (e) {}
      if (name.indexOf('planks') >= 0) mat = 'planks';
      else if (name.indexOf('end_stone') >= 0) mat = 'endstone';
      else if (name.indexOf('obsidian') >= 0) mat = 'obsidian';
      GridMap.place(s.map, Math.round(g.x), Math.round(g.z), mat, (s.me && s.me.team) || 0);
      if (s.me) s.me.placed++;
    },

    onPlacedRemoved: function (x, y, z) {
      var s = this.state();
      if (!s) return;
      var g = { x: wx2g(x), z: wz2g(z) };
      var t = s.map.tiles.get(key(Math.round(g.x), Math.round(g.z)));
      if (t && t.kind === 'placed') {
        s.map.tiles.delete(key(Math.round(g.x), Math.round(g.z)));
        if (s.me) s.me.broken++;
      }
    },

    breakBedWorld: function (team) {
      var s = this.state();
      if (!s || s.phase !== 'RUNNING') return;
      var byTeam = (s.me && s.me.team) || 0;
      if (byTeam === team) return;
      if (!Rules.breakBed(s, team, byTeam)) return;
      /* 清除真实世界里的床方块 */
      var bed = s.map.beds[team];
      if (bed) {
        var bx = gx2w(bed.x), bz = gz2w(bed.z);
        for (var dy = 0; dy <= 1; dy++) {
          for (var dz = -1; dz <= 1; dz++) {
            var k = gk(bx, BASE_Y + 1, bz + dz);
            if (GUARD.bed.has(k)) {
              GUARD.bed.delete(k);
              rawAir(WORLD.level, bx, BASE_Y + 1, bz + dz);
            }
          }
        }
      }
      this.hint(TEAMS[team].name + ' 的床被击破！');
      Hud.flash();
    },

    /* ---- 玩家传送 ---- */
    teleportPlayer: function (gx, gz) {
      var game = WORLD.game;
      if (!game || !game.player) return;
      var w = this.g2w(gx, gz);
      var p = game.player;
      try {
        p.x = w.x + 0.5;
        p.y = BASE_Y + 2;
        p.z = w.z + 0.5;
        if (p.velocity && p.velocity.set) p.velocity.set(0, 0, 0);
        p.fallDistance = 0;
        if (p.setPos) p.setPos(p.x, p.y, p.z);
      } catch (e) {}
    },

    respawnPlayer: function () {
      var s = this.state();
      if (!s || !s.me) return;
      var sp = s.map.spawns[s.me.team];
      if (sp) this.teleportPlayer(sp.x, sp.z);
      Inv.refill(s.me.team);
      Mount.deadLatch = false;
      this.hint('已复活，继续守护你的床！');
    },

    /* ---- 提示 ---- */
    hint: function (text) { Hud.hint(text); }
  };

  function state_beds_len() { return 0; }

  /* ================================================================
   * 11. 规则 HUD（DOM 覆盖层，贴合引擎界面观感）
   * ================================================================ */
  /* ================================================================
   * 11. 规则 HUD（DOM 覆盖层，经典原版 GUI 观感）
   *     · 全部圆角归零 / 2px 黑描边 / 内斜面高光，浅灰面板配深灰字
   *     · 物品图标为 16×16 像素画（SVG rect，crispEdges 放大不糊）
   * ================================================================ */
  var BW_STYLE_ID = 'fy-bw-style';
  var BW_CSS = [
    '#fy-bw-hud{font-family:"Game CJK","Noto Sans CJK SC",monospace;font-weight:400;',
    'letter-spacing:0;image-rendering:pixelated;color:#fff}',
    '#fy-bw-hud *{box-sizing:border-box;border-radius:0!important;font-family:inherit;',
    'letter-spacing:inherit;-webkit-font-smoothing:none}',
    /* ---- 深色 HUD 板（叠加在 3D 上，白字黑边） ---- */
    '.fybw-dark{background:rgba(0,0,0,.56);border:2px solid #000;',
    'box-shadow:inset 1px 1px 0 rgba(255,255,255,.18),inset -1px -1px 0 rgba(0,0,0,.45);',
    'text-shadow:1px 1px 0 #000;padding:4px 8px}',
    /* ---- 浅灰原版面板（GUI 里用） ---- */
    '.fybw-gui{background:#c6c6c6;border:2px solid #000;',
    'box-shadow:inset 2px 2px 0 #fff,inset -2px -2px 0 #555,0 0 0 2px rgba(0,0,0,.35);',
    'color:#3f3f3f;text-shadow:none;padding:10px 12px 12px}',
    '.fybw-gtitle{font-size:15px;font-weight:700;color:#3f3f3f;text-align:center;',
    'padding-bottom:8px;margin-bottom:8px;border-bottom:2px solid #8b8b8b;',
    'box-shadow:0 2px 0 #fff}',
    '.fybw-gname{font-weight:400;font-size:12px;color:#5c5c5c;margin-left:8px}',
    /* ---- 原版按钮 ---- */
    '.fybw-btn{font-family:inherit;font-size:13px;line-height:1.2;color:#fff;background:#6f6e6f;',
    'border:2px solid #000;box-shadow:inset 2px 2px 0 #a8a8a8,inset -2px -2px 0 #3c3c3c;',
    'padding:6px 14px;cursor:pointer;text-shadow:1px 1px 0 #1a1a1a;white-space:nowrap}',
    '.fybw-btn:hover{background:#8b8b8b}',
    '.fybw-btn:active{box-shadow:inset -2px -2px 0 #a8a8a8,inset 2px 2px 0 #3c3c3c}',
    '.fybw-btn.on{background:#4f7a3f}',
    '.fybw-btn.on:hover{background:#5d8c4a}',
    '.fybw-btn:disabled{background:#2c2c2c;color:#8a8a8a;cursor:not-allowed}',
    /* ---- 队伍条 ---- */
    '.fybw-team{display:flex;align-items:center;gap:6px;padding:3px 8px;',
    'background:rgba(0,0,0,.55);border:2px solid #000;',
    'box-shadow:inset 1px 1px 0 rgba(255,255,255,.16);color:#fff;',
    'text-shadow:1px 1px 0 #000;font-size:13px;line-height:1}',
    '.fybw-team.me{border-color:#fff;box-shadow:inset 0 0 0 1px rgba(255,255,255,.5)}',
    '.fybw-team b{font-weight:400}',
    '.fybw-team .cnt{color:#c9d6e2;font-size:12px}',
    /* 像素方块 */
    '.fybw-block{display:inline-block;width:13px;height:13px;background:var(--c,#fff);',
    'border:1px solid rgba(0,0,0,.55);',
    'box-shadow:inset 2px 2px 0 rgba(255,255,255,.42),inset -2px -2px 0 rgba(0,0,0,.32);',
    'vertical-align:-2px;flex:0 0 auto}',
    /* 床图标 */
    '.fybw-bed{position:relative;display:inline-block;width:17px;height:11px;',
    'background:var(--c,#e8503a);border:1px solid #000;',
    'box-shadow:inset 1px 1px 0 rgba(255,255,255,.45),inset -1px -1px 0 rgba(0,0,0,.3)}',
    '.fybw-bed:after{content:"";position:absolute;right:1px;top:1px;width:6px;height:4px;',
    'background:#fff;opacity:.92}',
    '.fybw-bed.dead{background:#4a4a4a!important;opacity:.75}',
    '.fybw-bed.dead:after{display:none}',
    '.fybw-x{color:#ff5555;font-size:11px;margin-left:-13px;text-shadow:1px 1px 0 #000}',
    /* ---- 钱包 ---- */
    '.fybw-coin{display:flex;align-items:center;gap:4px;font-size:13px}',
    '.fybw-coin b{font-weight:400;color:#fff}',
    '.fybw-coin i{width:11px;height:11px}',
    /* ---- 聊天式战报 ---- */
    '.fybw-line{background:rgba(0,0,0,.45);padding:2px 7px;font-size:12px;color:#e6eef6;',
    'text-shadow:1px 1px 0 #000;border-left:2px solid rgba(255,255,255,.25)}',
    /* ---- 商店 ---- */
    '.shopping #fybw-teams,.shopping #fybw-wallet,.shopping #fybw-log,.shopping #fybw-hint{visibility:hidden}',
    '.fybw-wrap{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;',
    'background:rgba(0,0,0,.62);padding:12px}',
    '.fybw-shop{width:min(700px,96vw);max-height:92vh;display:flex;flex-direction:column;',
    'overflow-y:auto;overflow-x:hidden;scrollbar-width:thin;scrollbar-color:#8b8b8b #c6c6c6}',
    '.fybw-shop::-webkit-scrollbar{width:10px}',
    '.fybw-shop::-webkit-scrollbar-track{background:#c6c6c6;box-shadow:inset 0 0 0 1px #8b8b8b}',
    '.fybw-shop::-webkit-scrollbar-thumb{background:#8b8b8b;border:2px solid #c6c6c6;',
    'box-shadow:inset 2px 2px 0 #c6c6c6,inset -2px -2px 0 #5f5f5f}',
    '.fybw-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px}',
    '.fybw-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px;',
    'padding:2px;margin:2px 0 3px;flex:0 0 auto}',
    '.fybw-cell{display:flex;flex-direction:column;align-items:stretch;gap:2px;background:none;',
    'border:0;padding:0;cursor:pointer;font-family:inherit}',
    '.fybw-slot{position:relative;background:#8b8b8b;border:2px solid #000;',
    'box-shadow:inset 2px 2px 0 #373737,inset -2px -2px 0 #fff;',
    'display:flex;align-items:center;justify-content:center;padding:2px;',
    'width:100%;height:50px}',
    '.fybw-blank{display:block;cursor:default}',
    '.fybw-blank .fybw-slot{background:#a2a2a2;box-shadow:inset 2px 2px 0 #454545,inset -2px -2px 0 #e8e8e8}',
    '.fybw-cell:hover .fybw-slot{background:#a6a6a6;box-shadow:inset 2px 2px 0 #4a4a4a,inset -2px -2px 0 #fff}',
    '.fybw-cell.no .fybw-slot{background:#6d6d6d;box-shadow:inset 2px 2px 0 #2c2c2c,inset -2px -2px 0 #9a9a9a}',
    '.fybw-cell.no .fybw-svg{opacity:.42;filter:grayscale(.7)}',
    '.fybw-cell.no .fybw-tag{color:#2e2e2e}',
    '.fybw-price{display:flex;align-items:center;justify-content:center;gap:3px;font-size:10px;',
    'line-height:1.2;color:#3f3f3f;font-weight:700;text-shadow:0 1px 0 #fff;flex:0 0 auto}',
    '.fybw-meta{display:flex;flex-direction:column;align-items:center;gap:1px;padding:1px 0 0}',
    '.fybw-price i{width:8px;height:8px}',
    '.fybw-cell.no .fybw-price{color:#8e2a1e}',
    '.fybw-svg{width:100%;height:100%;max-width:42px;max-height:42px;display:block}',
    '.fybw-tag{font-size:10px;line-height:1.3;color:#2e2e2e;text-align:center;',
    'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 0 #fff;',
    'max-width:100%;padding:0}',
    '.fybw-cost{position:absolute;right:2px;bottom:1px;display:flex;align-items:center;gap:2px;',
    'font-size:11px;color:#fff;text-shadow:1px 1px 0 #000,0 0 2px #000;pointer-events:none}',
    '.fybw-cost i{width:8px;height:8px}',
    '.fybw-qty{position:absolute;right:3px;top:2px;font-size:11px;color:#fff;',
    'text-shadow:1px 1px 0 #000}',
    '.fybw-foot{font-size:11px;line-height:1.6;color:#4a4a4a;border-top:2px solid #8b8b8b;',
    'box-shadow:inset 0 2px 0 #fff;padding-top:5px}',
    /* ---- 结算 ---- */
    '.fybw-end{background:#c6c6c6;border:2px solid #000;',
    'box-shadow:inset 2px 2px 0 #fff,inset -2px -2px 0 #555,0 0 0 2px rgba(0,0,0,.4);',
    'padding:16px 22px 18px;min-width:300px;color:#3f3f3f;text-shadow:none}',
    '.fybw-endtitle{font-size:19px;font-weight:700;text-align:center;color:#3f3f3f;',
    'margin-bottom:10px;padding-bottom:8px;border-bottom:2px solid #8b8b8b;box-shadow:0 2px 0 #fff}',
    '.fybw-row{display:flex;align-items:center;gap:8px;font-size:13px;color:#3f3f3f;',
    'padding:3px 0;border-bottom:1px solid rgba(0,0,0,.12)}',
    '.fybw-row .rk{width:18px;color:#6a6a6a}',
    '.fybw-row .nm{flex:1}',
    '.fybw-row .st{font-size:11px;color:#5f5f5f}',
    '.fybw-endfoot{margin-top:10px;font-size:11px;color:#5f5f5f;text-align:center}',
    /* ---- 加载 ---- */
    '#fy-bw-loading .bar{width:min(360px,62vw);height:12px;background:#1a1a1a;border:2px solid #000;',
    'box-shadow:inset 2px 2px 0 #0a0a0a,inset -2px -2px 0 #3a3a3a}',
    '#fy-bw-loading .bar i{display:block;height:100%;background:#5ac04a;',
    'box-shadow:inset 0 2px 0 #86e06f,inset 0 -2px 0 #3a8a30;transition:width .18s}',
    /* ---- 小屏 ---- */
    '@media(max-width:900px){',
    '.fybw-team{font-size:11px;padding:2px 5px;gap:4px}',
    '.fybw-team .cnt{font-size:10px}',
    '.fybw-team .fybw-block{width:11px;height:11px}',
    '.fybw-team .fybw-bed{width:14px;height:9px}',
    '.fybw-tag{font-size:9px}',
    '.fybw-svg{max-width:42px;max-height:42px}',
    '.fybw-gui{padding:8px 9px 9px}',
    '.fybw-gtitle{font-size:13px;padding-bottom:6px;margin-bottom:6px}',
    '}',
    '@media(max-width:720px){',
    '.fybw-grid{grid-template-columns:repeat(5,minmax(0,1fr))}',
    '.fybw-tag{font-size:9px}',
    '}'
  ].join('');

  function bwStyle() {
    if (D.getElementById(BW_STYLE_ID)) return;
    var st = D.createElement('style');
    st.id = BW_STYLE_ID;
    st.textContent = BW_CSS;
    (D.head || D.documentElement).appendChild(st);
  }

  /* 16×16 像素物品图标（纯 rect，shape-rendering=crispEdges） */
  var BW_ART = {
    wool: '<rect width="16" height="16" fill="{C}"/><rect width="16" height="3" fill="#fff" opacity=".22"/>' +
          '<rect y="13" width="16" height="3" fill="#000" opacity=".22"/>' +
          '<rect x="3" y="4" width="2" height="2" fill="#000" opacity=".12"/>' +
          '<rect x="10" y="7" width="2" height="2" fill="#000" opacity=".12"/>' +
          '<rect x="5" y="10" width="2" height="2" fill="#000" opacity=".12"/>',
    planks: '<rect width="16" height="16" fill="#b08050"/>' +
          '<rect y="5" width="16" height="1" fill="#6b4a2c"/><rect y="10" width="16" height="1" fill="#6b4a2c"/>' +
          '<rect y="15" width="16" height="1" fill="#6b4a2c"/>' +
          '<rect x="5" y="0" width="1" height="5" fill="#6b4a2c"/><rect x="11" y="6" width="1" height="4" fill="#6b4a2c"/>' +
          '<rect x="3" y="11" width="1" height="5" fill="#6b4a2c"/>',
    endstone: '<rect width="16" height="16" fill="#e6e0a6"/>' +
          '<rect x="2" y="2" width="3" height="3" fill="#c9c07a"/><rect x="9" y="4" width="4" height="3" fill="#c9c07a"/>' +
          '<rect x="4" y="9" width="3" height="3" fill="#c9c07a"/><rect x="11" y="11" width="3" height="3" fill="#c9c07a"/>',
    obsidian: '<rect width="16" height="16" fill="#231536"/>' +
          '<rect x="2" y="2" width="4" height="4" fill="#3a2454"/><rect x="9" y="6" width="4" height="4" fill="#3a2454"/>' +
          '<rect x="4" y="11" width="4" height="4" fill="#3a2454"/><rect x="12" y="1" width="2" height="2" fill="#6a4a8a"/>',
    sword: '<rect x="12" y="1" width="2" height="2" fill="#e8eef4"/><rect x="11" y="2" width="2" height="2" fill="#c9d3db"/>' +
          '<rect x="10" y="3" width="2" height="2" fill="#e8eef4"/><rect x="9" y="4" width="2" height="2" fill="#c9d3db"/>' +
          '<rect x="8" y="5" width="2" height="2" fill="#e8eef4"/><rect x="7" y="6" width="2" height="2" fill="#c9d3db"/>' +
          '<rect x="6" y="7" width="2" height="2" fill="#e8eef4"/><rect x="4" y="8" width="4" height="2" fill="#c8a24a"/>' +
          '<rect x="2" y="10" width="4" height="2" fill="#8a6a2a"/><rect x="3" y="12" width="2" height="3" fill="#6b4a2c"/>',
    pick: '<rect x="2" y="2" width="12" height="3" fill="#c9d3db"/><rect x="2" y="5" width="3" height="3" fill="#a8b4bf"/>' +
          '<rect x="11" y="5" width="3" height="3" fill="#a8b4bf"/>' +
          '<rect x="7" y="5" width="2" height="10" fill="#8a6a2a"/>',
    shears: '<rect x="3" y="2" width="2" height="7" fill="#c9d3db"/><rect x="5" y="3" width="2" height="7" fill="#a8b4bf"/>' +
          '<rect x="11" y="2" width="2" height="7" fill="#c9d3db"/><rect x="9" y="3" width="2" height="7" fill="#a8b4bf"/>' +
          '<rect x="5" y="11" width="6" height="2" fill="#7a3a3a"/><rect x="6" y="13" width="4" height="2" fill="#5a2a2a"/>',
    armor: '<rect x="4" y="2" width="8" height="3" fill="#c9d3db"/><rect x="2" y="5" width="3" height="7" fill="#b6c1cc"/>' +
          '<rect x="11" y="5" width="3" height="7" fill="#b6c1cc"/><rect x="5" y="5" width="6" height="6" fill="#9aa6b2"/>' +
          '<rect x="5" y="11" width="2" height="3" fill="#b6c1cc"/><rect x="9" y="11" width="2" height="3" fill="#b6c1cc"/>',
    tnt: '<rect width="16" height="16" fill="#c0392b"/><rect y="4" width="16" height="6" fill="#f2f2f2"/>' +
          '<rect x="2" y="6" width="2" height="2" fill="#c0392b"/><rect x="6" y="6" width="2" height="2" fill="#c0392b"/>' +
          '<rect x="10" y="6" width="2" height="2" fill="#c0392b"/><rect x="14" y="6" width="1" height="2" fill="#c0392b"/>' +
          '<rect x="6" y="1" width="2" height="3" fill="#7a5a2a"/>',
    fireball: '<rect x="5" y="2" width="6" height="12" fill="#e8892a"/><rect x="3" y="4" width="10" height="8" fill="#e8892a"/>' +
          '<rect x="5" y="4" width="6" height="6" fill="#f5b942"/><rect x="6" y="5" width="3" height="3" fill="#ffe89a"/>',
    pearl: '<rect x="4" y="3" width="8" height="10" fill="#3fc9a8"/><rect x="3" y="5" width="10" height="6" fill="#3fc9a8"/>' +
          '<rect x="5" y="4" width="3" height="3" fill="#a8f0e0"/><rect x="9" y="9" width="3" height="3" fill="#1f8f78"/>',
    apple: '<rect x="6" y="1" width="2" height="3" fill="#6a4a2c"/><rect x="8" y="2" width="3" height="2" fill="#4a8a3a"/>' +
          '<rect x="3" y="4" width="10" height="10" fill="#c0392b"/><rect x="4" y="5" width="3" height="3" fill="#e05a4a"/>' +
          '<rect x="4" y="12" width="8" height="2" fill="#8e2a1e"/>',
    iron: '<rect x="3" y="6" width="10" height="5" fill="#d8dee6"/><rect x="4" y="7" width="8" height="2" fill="#f2f6fa"/>' +
          '<rect x="5" y="11" width="6" height="2" fill="#a8b0ba"/>',
    gold: '<rect x="3" y="6" width="10" height="5" fill="#f4c542"/><rect x="4" y="7" width="8" height="2" fill="#ffe89a"/>' +
          '<rect x="5" y="11" width="6" height="2" fill="#c99a1e"/>',
    diamond: '<rect x="3" y="5" width="10" height="8" fill="#5be3d0"/><rect x="5" y="3" width="6" height="3" fill="#5be3d0"/>' +
          '<rect x="5" y="5" width="3" height="3" fill="#b8f8ee"/><rect x="4" y="11" width="8" height="2" fill="#2a9a8a"/>',
    emerald: '<rect x="4" y="3" width="8" height="11" fill="#57d97a"/><rect x="3" y="6" width="10" height="5" fill="#57d97a"/>' +
          '<rect x="5" y="5" width="3" height="3" fill="#b8f0c0"/><rect x="4" y="12" width="7" height="2" fill="#2a8a4a"/>'
  };
  function bwIcon(name, color) {
    var a = BW_ART[name] || BW_ART.wool;
    if (color) a = a.replace(/\{C\}/g, color);
    return '<svg class="fybw-svg" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">' + a + '</svg>';
  }

  var COIN = { iron: '#D8DEE6', gold: '#F4C542', diamond: '#5BE3D0', emerald: '#57D97A' };
  var COIN_N = { iron: '铁', gold: '金', diamond: '钻', emerald: '绿' };
  function bwCoin(key, n) {
    return '<span class="fybw-coin"><i class="fybw-block" style="--c:' + (COIN[key] || '#fff') + '"></i>' +
           '<b>' + n + '</b></span>';
  }

  var Hud = {
    root: null, logEl: null, teamEl: null, walletEl: null,
    centerEl: null, hintEl: null, shopEl: null, shopBtn: null, toastT: 0, flashT: 0,

    ensure: function () {
      if (this.root) return this.root;
      bwStyle();
      var root = D.createElement('div');
      root.id = 'fy-bw-hud';
      root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147482000;' +
        'display:none';
      root.innerHTML =
        '<div id="fybw-teams" style="position:absolute;left:50%;top:8px;transform:translateX(-50%);' +
          'display:flex;gap:6px;pointer-events:none;flex-wrap:wrap;justify-content:center"></div>' +
        '<div id="fybw-wallet" class="fybw-dark" style="position:absolute;left:10px;bottom:10px;' +
          'display:flex;gap:10px;align-items:center;pointer-events:none"></div>' +
        '<div id="fybw-log" style="position:absolute;left:10px;bottom:56px;width:min(360px,44vw);' +
          'display:flex;flex-direction:column;gap:2px;pointer-events:none"></div>' +
        '<div id="fybw-hint" class="fybw-dark" style="position:absolute;left:50%;bottom:clamp(126px,17vh,196px);' +
          'transform:translateX(-50%);opacity:0;transition:opacity .18s;pointer-events:none;' +
          'white-space:nowrap;font-size:13px;max-width:92vw;overflow:hidden;text-overflow:ellipsis"></div>' +
        '<div id="fybw-center" style="position:absolute;left:50%;top:46%;transform:translate(-50%,-50%);' +
          'text-align:center;pointer-events:none;display:none"></div>' +
        '<div id="fybw-shop" style="position:absolute;inset:0;display:none;pointer-events:auto"></div>' +
        '<button id="fybw-shopbtn" class="fybw-btn" style="position:absolute;right:10px;bottom:10px;' +
          'display:none;pointer-events:auto">队伍商店</button>';
      (D.body || D.documentElement).appendChild(root);
      this.root = root;
      this.teamEl = root.querySelector('#fybw-teams');
      this.walletEl = root.querySelector('#fybw-wallet');
      this.logEl = root.querySelector('#fybw-log');
      this.hintEl = root.querySelector('#fybw-hint');
      this.centerEl = root.querySelector('#fybw-center');
      this.shopEl = root.querySelector('#fybw-shop');
      this.shopBtn = root.querySelector('#fybw-shopbtn');
      if (this.shopBtn) this.shopBtn.onclick = function () {
        if (Hud.shopOpen()) Hud.closeShop(); else Hud.openShop();
      };
      return root;
    },

    show: function (on) {
      var r = this.ensure();
      r.style.display = on ? 'block' : 'none';
    },

    hint: function (text) {
      this.ensure();
      this.hintEl.textContent = text;
      this.hintEl.style.opacity = '1';
      var self = this;
      clearTimeout(this.toastT);
      this.toastT = setTimeout(function () { self.hintEl.style.opacity = '0'; }, 2600);
    },

    flash: function () {
      if (!this.root) return;
      this.root.style.filter = 'brightness(1.25)';
      var self = this;
      clearTimeout(this.flashT);
      this.flashT = setTimeout(function () { self.root.style.filter = ''; }, 160);
    },

    render: function (s) {
      if (!s) return;
      this.ensure();
      var html = '';
      for (var i = 0; i < 4; i++) {
        var t = s.teams[i], isMe = s.me && s.me.team === i;
        var alive = 0, bots = 0;
        for (var j = 0; j < s.actors.length; j++) {
          var a0 = s.actors[j];
          if (a0.team !== i || a0.eliminated) continue;
          alive++;
          if (a0.isBot) bots++;
        }
        html += '<div class="fybw-team' + (isMe ? ' me' : '') + '">' +
          '<i class="fybw-block" style="--c:' + TEAMS[i].color + '"></i>' +
          '<b>' + TEAMS[i].name + '</b>' +
          '<span class="fybw-bed' + (t.bedAlive ? '' : ' dead') + '" style="--c:' + TEAMS[i].color + '"></span>' +
          (t.bedAlive ? '' : '<span class="fybw-x">✕</span>') +
          '<span class="cnt">' + alive + '</span>' +
          '</div>';
      }
      var nb = 0, alvb = 0;
      for (var q = 0; q < s.actors.length; q++) {
        if (!s.actors[q].isBot) continue;
        nb++;
        if (!s.actors[q].eliminated && s.actors[q].alive) alvb++;
      }
      if (nb) {
        html = '<div class="fybw-team" style="border-color:rgba(255,255,255,.55)">' +
          '<span style="color:#ffe9a8">人机</span><b>' + alvb + '/' + nb + '</b></div>' + html;
      }
      this.teamEl.innerHTML = html;

      var w = (WORLD.live && bwPlayer()) ? Inv.wallet()
              : (s.me ? s.me.wallet : { iron: 0, gold: 0, diamond: 0, emerald: 0 });
      var wh = '<span style="color:#b9c8d6;font-size:11px;letter-spacing:1px">背包</span>';
      var keys = ['iron', 'gold', 'diamond', 'emerald'];
      for (var k = 0; k < keys.length; k++) wh += bwCoin(keys[k], w[keys[k]] || 0);
      if (WORLD.live && bwPlayer()) {
        wh += '<span style="color:#b9c8d6;font-size:11px;letter-spacing:1px;' +
              'border-left:1px solid rgba(255,255,255,.22);padding-left:9px">方块</span>' +
              '<span style="color:#ffe9a8">' + Inv.blocks() + '</span>';
      }
      this.walletEl.innerHTML = wh;
      if (this.shopBtn) this.shopBtn.style.display = (WORLD.live && Mount.nearShop) ? 'block' : 'none';

      var lg = '';
      var from = Math.max(0, s.log.length - 5);
      for (var m = s.log.length - 1; m >= from; m--) {
        lg += '<div class="fybw-line">' + s.log[m].text + '</div>';
      }
      this.logEl.innerHTML = lg;

      /* 中央：结算 / 复活 / 淘汰 */
      if (s.phase === 'ENDED' || s.winner != null) {
        var win = s.winner;
        var title = win != null && win >= 0 ? TEAMS[win].name + '队获胜！' : '对局结束';
        var rank = '';
        for (var r = 0; r < s.ranking.length && r < 5; r++) {
          var a = s.ranking[r];
          rank += '<div class="fybw-row">' +
            '<span class="rk">' + (r + 1) + '</span>' +
            '<i class="fybw-block" style="--c:' + TEAMS[a.team].color + '"></i>' +
            '<span class="nm">' + a.name + (a.isBot ? '（人机）' : '') + '</span>' +
            '<span class="st">击杀 ' + a.kills + ' · 破床 ' + a.beds + '</span></div>';
        }
        this.centerEl.style.display = 'block';
        this.centerEl.innerHTML = '<div class="fybw-end">' +
          '<div class="fybw-endtitle">' + title + '</div>' + rank +
          '<div class="fybw-endfoot">按 Esc 返回世界</div></div>';
      } else if (s.me && !s.me.alive && !s.me.eliminated && s.me.respawnIn > 0) {
        this.centerEl.style.display = 'block';
        this.centerEl.innerHTML = '<div class="fybw-end">' +
          '<div class="fybw-endtitle" style="color:#a03a2a">你被击败了</div>' +
          '<div style="font-size:13px;text-align:center;color:#3f3f3f">' +
          Math.ceil(s.me.respawnIn) + ' 秒后在队伍出生点复活</div></div>';
      } else if (s.me && s.me.eliminated) {
        this.centerEl.style.display = 'block';
        this.centerEl.innerHTML = '<div class="fybw-end">' +
          '<div class="fybw-endtitle" style="color:#8e2a1e">最终淘汰</div>' +
          '<div style="font-size:13px;text-align:center;color:#3f3f3f">床已被摧毁，无法再复活</div></div>';
      } else {
        this.centerEl.style.display = 'none';
      }
    },

    /* ---- 商店（原版箱子 GUI） ---- */
    openShop: function (tab) {
      var s = B.state;
      if (!s || !s.me || !s.me.alive) return;
      this.ensure();
      var isUpg = tab === 'upgrade';
      var w = (WORLD.live && bwPlayer()) ? Inv.wallet() : s.me.wallet;
      var me = s.me;

      var head = '<div class="fybw-gui fybw-shop">' +
        '<div class="fybw-gtitle">' + (isUpg ? '队伍升级' : '队伍商店') +
          '<span class="fybw-gname">' + TEAMS[me.team].name + '队</span></div>' +
        '<div class="fybw-bar">' +
          '<button class="fybw-btn' + (isUpg ? '' : ' on') + '" data-tab="item">物品</button>' +
          '<button class="fybw-btn' + (isUpg ? ' on' : '') + '" data-tab="upgrade">队伍升级</button>' +
          '<span style="flex:1"></span>' +
          bwCoin('iron', w.iron) + bwCoin('gold', w.gold) +
          bwCoin('diamond', w.diamond) + bwCoin('emerald', w.emerald) +
          '<button class="fybw-btn" data-fybw="close">关闭</button>' +
        '</div>';

      var body = '';
      /* 原版箱子 GUI：一行固定列数，商品不足整行时补空格槽，避免右侧塌成一片背景 */
      var BLANK = '<span class="fybw-blank"><span class="fybw-slot"></span></span>';
      var COLS = 6;
      function padRow(n) {
        var p = COLS - (n % COLS || 0), out = '';
        if (p === COLS) p = 0;
        for (var k = 0; k < p; k++) out += BLANK;
        return out;
      }
      if (isUpg) {
        body += '<div class="fybw-grid">';
        for (var u = 0; u < UPGRADES.length; u++) {
          var up = UPGRADES[u], owned = up.level && UPG.gen >= up.level;
          var locked = up.level && UPG.gen < up.need - 1;
          var ok = !owned && !locked && w.diamond >= up.cost;
          body += '<button class="fybw-cell' + (ok ? '' : ' no') + '" data-upg="' + up.id + '"' +
            (ok ? '' : ' data-locked="1"') + ' title="' + up.desc + '">' +
            '<span class="fybw-slot">' + bwIcon(up.supply ? 'wool' : 'diamond', up.supply ? TEAMS[me.team].color : null) +
              (owned ? '<span class="fybw-qty">✓</span>' : locked ? '<span class="fybw-qty" style="color:#ffb0a0">!</span>' : '') +
            '</span>' +
            '<span class="fybw-meta"><span class="fybw-tag">' + up.name + '</span>' +
            '<span class="fybw-price"><i class="fybw-block" style="--c:' + COIN.diamond + '"></i>' +
              up.cost + '</span></span></button>';
        }
        body += padRow(UPGRADES.length) + '</div>';
        body += '<div class="fybw-foot">资源加速器让本队铁 / 金生成器掉落更快；应急补给直接把方块与铁锭发进背包。' +
          '钻石来自中心岛与钻石岛。按 E 或 Esc 关闭。</div>';
      } else {
        var cats = {}, order = [];
        for (var i = 0; i < SHOP.length; i++) {
          if (!cats[SHOP[i].cat]) { cats[SHOP[i].cat] = []; order.push(SHOP[i].cat); }
          cats[SHOP[i].cat].push(SHOP[i]);
        }
        for (var c = 0; c < order.length; c++) {
          var cat = order[c];
          body += '<div style="font-size:10px;font-weight:700;color:#5c5c5c;margin:1px 0 2px;line-height:1.2;' +
            'letter-spacing:2px">' + cat + '</div><div class="fybw-grid">';
          for (var j = 0; j < cats[cat].length; j++) {
            var it = cats[cat][j];
            var ok2 = Shop.canAfford(me, it);
            var price = '', pk = Object.keys(it.cost)[0];
            price = '<span class="fybw-price"><i class="fybw-block" style="--c:' +
              (COIN[pk] || '#fff') + '"></i>' + it.cost[pk] + '</span>';
            var icon = it.give.block ? bwIcon(it.give.block === 'wool' ? 'wool' : it.give.block,
                                               it.give.block === 'wool' ? TEAMS[me.team].color : null)
                       : bwIcon(String(it.id).replace(/^sword\d$/, 'sword'), null);
            var qty = it.give.block ? '<span class="fybw-qty">×' + it.give.n + '</span>' : '';
            body += '<button class="fybw-cell' + (ok2 ? '' : ' no') + '" data-buy="' + it.id + '"' +
              ' title="' + it.name + '">' +
              '<span class="fybw-slot">' + icon + qty + '</span>' +
              '<span class="fybw-meta"><span class="fybw-tag">' + it.name + '</span>' + price + '</span></button>';
          }
          body += padRow(cats[cat].length) + '</div>';
        }
        body += '<div class="fybw-foot">资源点持续掉落铁 / 金 / 钻石 / 绿宝石，走近自动拾取进背包；' +
          '购买的物品直接进背包，手持方块右键搭桥、围住自己的床。按 E 或 Esc 关闭。</div>';
      }
      var html = head + body + '</div>';

      this.shopEl.innerHTML = '<div class="fybw-wrap">' + html + '</div>';
      this.shopEl.style.display = 'flex';
      if (this.root) this.root.classList.add('shopping');
      var self = this, curTab = isUpg ? 'upgrade' : 'item';
      var bs = this.shopEl.querySelectorAll('[data-buy]');
      for (var b1 = 0; b1 < bs.length; b1++) bs[b1].onclick = function () {
        var r = (WORLD.live && bwPlayer()) ? nativeBuy(s, this.getAttribute('data-buy'))
                                           : Shop.buy(s, s.me, this.getAttribute('data-buy'));
        if (r.ok) {
          if (s.online && !s.isHost) B.sendIntent({ t: 'buy', id: r.item.id });
          self.hint('已购买 ' + r.item.name + (WORLD.live ? ' · 已放入背包' : ''));
        } else self.hint(r.why || '无法购买');
        self.openShop(curTab);
      };
      var us = this.shopEl.querySelectorAll('[data-upg]');
      for (var b2 = 0; b2 < us.length; b2++) us[b2].onclick = function () {
        if (this.getAttribute('data-locked')) { self.hint('前置升级未完成'); return; }
        var r = nativeUpgrade(this.getAttribute('data-upg'));
        self.hint(r.ok ? '升级完成 · ' + r.name : (r.why || '无法购买'));
        self.openShop(curTab);
      };
      var tb = this.shopEl.querySelectorAll('[data-tab]');
      for (var b3 = 0; b3 < tb.length; b3++) tb[b3].onclick = function () {
        self.openShop(this.getAttribute('data-tab'));
      };
      var cl = this.shopEl.querySelector('[data-fybw="close"]');
      if (cl) cl.onclick = function () { self.closeShop(); };
    },

    closeShop: function () {
      if (this.shopEl) { this.shopEl.style.display = 'none'; this.shopEl.innerHTML = ''; }
      if (this.root) this.root.classList.remove('shopping');
    },

    shopOpen: function () { return !!(this.shopEl && this.shopEl.style.display === 'flex'); },

    destroy: function () {
      if (this.root && this.root.parentNode) this.root.parentNode.removeChild(this.root);
      this.root = null; this.shopBtn = null;
    }
  };

  /* ================================================================
   * 12. AI 对手实体层（真实世界可见 / 可被打）
   *    规则层的 Bot 决策不变，这里只把它映射成引擎原生生物实体，
   *    并负责「走到哪就把桥铺到哪」，保证 AI 不会被空气卡住。
   * ================================================================ */
  var Bots = {
    ents: {},
    wool: [0, 0, 0, 0],

    init: function () {
      this.ents = {};
      this.wool = [stateOf('red_wool'), stateOf('blue_wool'), stateOf('lime_wool'), stateOf('yellow_wool')];
    },

    /* 保证每个存活 Bot 都有实体；死亡 / 淘汰的移除 */
    ensure: function (s) {
      var C = core();
      if (!C || !C.spawnMob) return;
      for (var i = 0; i < s.actors.length; i++) {
        var a = s.actors[i];
        if (!a.isBot) continue;
        if (a.eliminated || !a.alive) { this.remove(a); continue; }
        if (this.ents[a.id]) continue;
        var w = Arena.g2w(a.x, a.z);
        var e = C.spawnMob(WORLD.level, 'zombie', w.x, BASE_Y + 1, w.z);
        if (e) {
          try {
            e.__fyBwId = a.id;
            e.__fyBwTeam = a.team;
            e.customName = TEAMS[a.team].name + '·' + a.name.split('·')[1];
            e.persistent = true;
          } catch (err) {}
          this.ents[a.id] = e;
        }
      }
    },

    remove: function (a) {
      var e = this.ents[a.id];
      if (!e) return;
      var C = core();
      if (C && C.despawn) C.despawn(WORLD.level, e);
      delete this.ents[a.id];
    },

    clear: function () {
      for (var k in this.ents) {
        var C = core();
        if (C && C.despawn) C.despawn(WORLD.level, this.ents[k]);
      }
      this.ents = {};
    },

    /* 每 tick：同步位置 / 朝向 / 自动铺桥 */
    sync: function (s, dt) {
      var level = WORLD.level;
      if (!level) return;
      for (var id in this.ents) {
        var e = this.ents[id];
        var a = null;
        for (var i = 0; i < s.actors.length; i++) {
          if (s.actors[i].id === id) { a = s.actors[i]; break; }
        }
        if (!a || a.eliminated || !a.alive) { if (a) this.remove(a); continue; }

        var w = Arena.g2w(a.x, a.z);
        var feetX = Math.floor(w.x), feetZ = Math.floor(w.z);

        /* 自动铺桥：脚下没有实心方块就补一块队伍羊毛 */
        this.bridgeUnder(level, a, feetX, feetZ);

        var yaw = (a.face || 0) * 180 / Math.PI;
        try {
          e.moveTo(w.x + 0.5, BASE_Y + 1, w.z + 0.5, yaw, 0);
          e.dx = 0; e.dy = 0; e.dz = 0;
          e.target = null;
          e.hurtTime = 0;
        } catch (err) {}

        /* 被玩家打死（引擎原生战斗）→ 规则层淘汰 */
        try {
          if (e.health <= 0 || e.deathTime > 0) {
            if (a.alive) Rules.kill(s, a, s.me);
            this.remove(a);
            continue;
          }
        } catch (err) {}

        /* 低血量表现：规则层血量 → 实体血量 */
        try {
          if (typeof a.hp === 'number') e.health = Math.max(1, Math.min(20, a.hp));
        } catch (err) {}
      }
    },

    bridgeUnder: function (level, a, x, z) {
      if (GUARD.gen.has(gk(x, BASE_Y + 1, z)) || GUARD.bed.has(gk(x, BASE_Y + 1, z))) return;
      var name = '';
      try { name = level.getBlockName(x, BASE_Y, z); } catch (e) { return; }
      if (name && name !== 'air' && name !== 'cave_air' && name !== 'void_air') return;
      var st = this.wool[a.team] || this.wool[0];
      if (!st) return;
      rawSet(level, x, BASE_Y, z, st);
      GUARD.placed.add(gk(x, BASE_Y, z));
    },

    /* 玩家攻击命中 AI：由引擎原生战斗驱动，这里只做规则层结算 */
    onEntityHurt: function (entity, amount, source) {
      for (var id in this.ents) {
        if (this.ents[id] !== entity) continue;
        var s = B.state;
        if (!s) return;
        for (var i = 0; i < s.actors.length; i++) {
          var a = s.actors[i];
          if (a.id !== id) continue;
          a.hp -= amount;
          if (a.hp <= 0 && a.alive) Rules.kill(s, a, s.me);
          return;
        }
      }
    }
  };

  /* ================================================================
   * 13. 世界挂载 / 主循环
   * ================================================================ */
  var Mount = {
    raf: 0, last: 0, phase: 'idle', progress: 0, loadingEl: null,
    cmd: { vx: 0, vz: 0 }, nearShop: false,

    /* 从世界 meta 判断是否起床战争世界 */
    isBedWarsMeta: function (meta) {
      return !!(meta && (meta.bedWars === true || meta.gameMode === 'bedwars'));
    },

    attach: function (game, meta) {
      if (WORLD.live) this.detach();
      WORLD.game = game;
      WORLD.level = game.level;
      WORLD.world = game.world;
      WORLD.live = true;
      WORLD.ready = false;

      GUARD.origin.x = 0; GUARD.origin.z = 0;
      GUARD.body = new Set();
      GUARD.placed = new Set();
      GUARD.bed = new Map();
      GUARD.gen = new Map();
      GUARD.shop = new Map();
      Arena.computeBounds();

      B.state = newState({ team: 0, difficulty: (meta && meta.bwDifficulty) || 'standard' });
      B.state.phase = 'RUNNING';
      B.state.online = !!game.client;
      B.state.isHost = !game.client;

      /* 接管引擎死亡屏：起床战争由规则层倒计时复活/淘汰，不弹「你死了」 */
      try {
        if (!game.__fyBwDeathHooked) {
          game.__fyBwDeathHooked = true;
          game.__fyBwDeathFactory = game.deathScreenFactory;
          game.deathScreenFactory = function () { return null; };
        }
      } catch (e) {}
      this.deadLatch = false;
      this.lastSpawn = true;
      DropSys.reset();
      /*__BW_NATIVE3__*/ ShopNpc.reset();

      Arena.requestChunks();
      Arena.installGuards();
      Bots.init();

      Hud.ensure();
      Hud.show(true);
      this.showLoading('正在构筑战场…');
      this.phase = 'loading';
      this.progress = 0;
      this.last = nowMs();
      this.lastSpawn = true;
      this.nearShop = false;

      var self = this;
      this.onKeyDown = function (e) { self.onKey(e); };
      W.addEventListener('keydown', this.onKeyDown, true);

      cancelAnimationFrame(this.raf);
      var loop = function () {
        if (!WORLD.live) return;
        try { self.step(); } catch (err) { if (W.console) console.warn('bedwars step', err); }
        self.raf = requestAnimationFrame(loop);
      };
      this.raf = requestAnimationFrame(loop);
    },

    detach: function () {
      WORLD.live = false;
      WORLD.ready = false;
      DropSys.reset();
      try {
        var g0 = WORLD.game;
        if (g0 && g0.__fyBwDeathHooked) {
          g0.deathScreenFactory = g0.__fyBwDeathFactory;
          g0.__fyBwDeathHooked = false;
        }
      } catch (e) {}
      cancelAnimationFrame(this.raf);
      if (this.onKeyDown) {
        W.removeEventListener('keydown', this.onKeyDown, true);
        this.onKeyDown = null;
      }
      Bots.clear();
      /*__BW_NATIVE3__*/ ShopNpc.reset();
      Hud.show(false);
      Hud.closeShop();
      this.hideLoading();
      this.phase = 'idle';
      /* 解除方块保护钩子 */
      var lv = WORLD.level;
      if (lv && lv.__fyBwGuard) {
        try {
          if (lv.__fyBwOrigDestroy) lv.destroyBlock = lv.__fyBwOrigDestroy;
          if (lv.__fyBwOrigSet) lv.setBlock = lv.__fyBwOrigSet;
        } catch (e) {}
        lv.__fyBwGuard = false;
      }
    },

    showLoading: function (text) {
      if (!this.loadingEl) {
        var el = D.createElement('div');
        el.id = 'fy-bw-loading';
        el.style.cssText = 'position:fixed;inset:0;z-index:2147482600;display:flex;align-items:center;' +
          'justify-content:center;background:#101010;color:#e8e8e8;' +
          'font-family:"Game CJK","Noto Sans CJK SC",monospace;flex-direction:column;gap:14px;' +
          'text-shadow:2px 2px 0 #000';
        bwStyle();
        el.innerHTML = '<div id="fybw-lt" style="font-size:15px"></div>' +
          '<div class="bar"><i id="fybw-lb" style="width:0"></i></div>';
        (D.body || D.documentElement).appendChild(el);
        this.loadingEl = el;
      }
      var t = this.loadingEl.querySelector('#fybw-lt');
      if (t) t.textContent = text;
      this.loadingEl.style.display = 'flex';
    },

    setProgress: function (p, text) {
      if (!this.loadingEl) return;
      var b = this.loadingEl.querySelector('#fybw-lb');
      if (b) b.style.width = Math.round(clamp(p, 0, 1) * 100) + '%';
      if (text) {
        var t = this.loadingEl.querySelector('#fybw-lt');
        if (t) t.textContent = text;
      }
    },

    hideLoading: function () {
      if (this.loadingEl) this.loadingEl.style.display = 'none';
    },

    step: function () {
      var s = B.state;
      if (!s) return;
      /* 规则时钟必须跟真实时间走：raw 是未经截断的真实帧间隔，
         累积器拿 raw（只压 0.5s 上限防切后台回来瞬间快进），
         dt 才是给表现层（补间 / 加载进度 / Bot 位移）用的平滑值。
         早先的 0.06 截断让规则时钟明显慢于真实时间，复活倒计时会停在最后一格。 */
      var now = nowMs(), raw = (now - this.last) / 1000;
      this.last = now;
      if (!(raw > 0)) raw = 0;
      if (raw > 1) raw = 1;   /* 防切标签页回来瞬间快进；1s 上限已能兜住 1fps 的极端掉帧 */
      var dt = Math.min(0.25, raw);

      if (this.phase === 'loading') {
        /* 等待玩家实体就绪 + chunk 驻留完成 */
        if (!WORLD.game || !WORLD.game.spawned || !WORLD.game.player) {
          this.setProgress(0.04, '等待世界就绪…');
          return;
        }
        var list = Arena.chunkList();
        var total = list.length || 1;
        var loaded = Arena.loadedCount();
        this.setProgress(0.05 + loaded / total * 0.75, '正在构筑战场… ' + loaded + '/' + total);
        this.loadWait = (this.loadWait || 0) + dt;
        var force = this.loadWait > 8 && loaded >= Math.ceil(total * 0.75);
        if (loaded >= total || force) {
          this.setProgress(0.85, '正在生成岛屿与床…');
          /* 房主生成并写入真实世界；访客直接沿用房主同步来的地形，
             只重建保护信息，避免把同一张地图重复铺一遍。 */
          Arena.build(!s.online || s.isHost);
          this.setProgress(0.96, '正在布置出生点…');
          var sp = s.map.spawns[s.me.team];
          Arena.teleportPlayer(sp.x, sp.z);
          /*__BW_NATIVE3__*/ /* 每队商店生成两名村民 NPC（物品商店 / 队伍升级） */
          ShopNpc.spawn();
          /* 开局把木剑 / 队伍色羊毛 / 剪刀 / 启动铁发进快捷栏 */
          Inv.kit(s.me.team);
          mirrorWallet(s);
          WORLD.ready = true;
          this.phase = 'running';
          this.hideLoading();
          Hud.hint('7 名 AI 对手已就位：保护自己的床，击破敌床。手持羊毛右键搭桥，按 E 开商店');
          this.lastSpawn = s.me.alive;
          Hud.render(s);
        }
        return;
      }

      if (this.phase !== 'running') return;

      /* 同步玩家真实位置到规则层 */
      this.syncPlayer(s);

      /* 输入：靠近商店 */
      this.updateNearShop(s);

      /* 原生经济：生成器刷真实掉落物 → 走近吸进背包 → 规则层钱包镜像 */
      if (WORLD.live && bwPlayer()) {
        DropSys.spawn(dt);
        DropSys.collect(s);
        mirrorWallet(s);
      }

      /* 规则推进：按固定 20Hz 步长消费累积时间，与帧率解耦。
         累积用真实帧间隔 raw，单帧最多补 20 步（1s）——两帧之间无论掉到多低帧率，
         规则层推进的时长都等于真实经过时间（测试机 load 20+ 时也不会拖慢倒计时）。 */
      this.acc = (this.acc || 0) + raw;
      var _guard = 0, _step = 1 / CFG.hz;
      while (this.acc >= _step && _guard++ < 20) {
        this.acc -= _step;
        tick(s, _step, { cmd: { vx: 0, vz: 0 }, noAI: false, realWorld: true });
      }

      /* 床在复活等待期间被击破 → 立即最终淘汰（起床战争 final kill） */
      if (this.deadLatch && s.me && !s.me.alive && !s.me.eliminated &&
          s.map.beds[s.me.team] && !s.map.beds[s.me.team].alive) {
        s.me.eliminated = true; s.me.respawnIn = 0; this.deadLatch = false;
        try { var _ep = WORLD.game && WORLD.game.player;
              if (_ep && _ep.setGameMode) _ep.setGameMode('spectator'); } catch (e) {}
        Hud.hint('你的床已被摧毁 · 最终淘汰');
      }
      /* 复活倒计时期间把玩家固定在出生岛，避免躺尸还能乱跑 */
      if (this.deadLatch && s.me && !s.me.eliminated && s.me.respawnIn > 0) {
        var _sp = s.map.spawns[s.me.team], _pp = WORLD.game && WORLD.game.player;
        if (_sp && _pp) {
          var _w = Arena.g2w(_sp.x, _sp.z);
          try { _pp.x = _w.x + 0.5; _pp.z = _w.z + 0.5; _pp.y = BASE_Y + 2;
                _pp.dx = _pp.dy = _pp.dz = 0; _pp.fallDistance = 0; } catch (e) {}
        }
      }
      /*__BW_NATIVE3__*/ /* 复活浮点边界兜底：本帧 accumulator 未推进到 tick 也强制复活 */
      if (s.me && !s.me.alive && !s.me.eliminated &&
          s.me.respawnIn > 0 && s.me.respawnIn <= 0.2) {
        s.me.respawnIn = 0;
        Rules.respawn(s, s.me);
      }
      /* 复活 → 传送 */
      if (!this.lastSpawn && s.me.alive) Arena.respawnPlayer();
      this.lastSpawn = s.me.alive;

      /* 生命同步：引擎血量 → 规则层 */
      this.syncHealth(s);

      /* AI 实体：保证存在并同步位置 / 自动铺桥 */
      Bots.ensure(s);
      Bots.sync(s, Math.min(0.1, dt));
      /*__BW_NATIVE3__*/ ShopNpc.sync();

      /* 规则层 AI 命中玩家 → 写回引擎血量 */
      this.syncPlayerHurt(s);

      /* HUD 节流渲染（约 12Hz） */
      this.hudTick = (this.hudTick || 0) + 1;
      if (this.hudTick % 5 === 0) Hud.render(s);

      /* 房主权威：定期广播战场状态 */
      this.netTick = (this.netTick || 0) + dt;
      if (this.netTick >= 0.25) {
        this.netTick = 0;
        if (s.online && s.isHost) B.broadcast();
      }
    },

    syncPlayer: function (s) {
      var g = WORLD.game, p = g && g.player;
      if (!p) return;
      var gr = Arena.w2g(p.x, p.z);
      s.me.x = gr.x;
      s.me.z = gr.z;
      s.me.face = p.yaw || 0;
      var gy = p.y;
      /* 掉出战场 → 判死 */
      if (gy < BASE_Y - 16) onPlayerDeath(s, '你掉入了虚空');
    },

    syncPlayerHurt: function (s) {
      var g = WORLD.game, p = g && g.player;
      if (!p || !s.me) return;
      if (typeof s.me.hp === 'number' && typeof p.health === 'number') {
        if (s.me.hp < p.health) {
          try { p.health = s.me.hp; p.hurtTime = 10; } catch (e) {}
        }
      }
    },

    syncHealth: function (s) {
      var g = WORLD.game, p = g && g.player;
      if (!p) return;
      if (typeof p.health === 'number') {
        s.me.hp = p.health;
        if ((p.health <= 0 || p.dead) && s.me.alive) onPlayerDeath(s, '你被淘汰了');
      }
      /* 规则层判定死亡 → 引擎血量归零后走引擎重生，再由规则层复活 */
      if (!s.me.alive && s.me.eliminated && p.health > 0) {
        /* 已最终淘汰：保持观察者视角 */
      }
    },

    updateNearShop: function (s) {
      var g = WORLD.game, p = g && g.player;
      if (!p) return;
      var near = false;
      GUARD.shop.forEach(function (team, k) {
        if (near) return;
        var parts = k.split(',');
        var dx = p.x - (+parts[0] + 0.5), dy = p.y - +parts[1], dz = p.z - (+parts[2] + 0.5);
        if (Math.abs(dx) <= 2.6 && Math.abs(dy) <= 3.2 && Math.abs(dz) <= 2.6) near = true;
      });
      if (near !== this.nearShop) {
        this.nearShop = near;
        Hud.hint(near ? '按 E 或点右下角按钮打开队伍商店' : '');
      }
    },

    /* 键盘 */
    onKey: function (e) {
      if (!WORLD.live || this.phase !== 'running') return false;
      var k = (e.key || '').toLowerCase();
      if (k === 'e') {
        if (Hud.shopOpen()) Hud.closeShop();
        else if (this.nearShop) Hud.openShop();
        e.preventDefault();
        return true;
      }
      if (k === 'escape' && Hud.shopOpen()) {
        Hud.closeShop();
        e.preventDefault();
        return true;
      }
      return false;
    }
  };

  /* ================================================================
   * 14. 对外主对象
   * ================================================================ */
  var B = {
    cfg: CFG, teams: TEAMS, shop: SHOP, diffs: DIFF,
    state: null,
    mount: function (game, meta) { Mount.attach(game, meta); },
    unmount: function () { Mount.detach(); },
    isLive: function () { return WORLD.live; },
    isBedWarsMeta: function (meta) { return Mount.isBedWarsMeta(meta); },
    openShop: function () { Hud.openShop(); },
    closeShop: function () { Hud.closeShop(); },
    handleKey: function (e) { return Mount.onKey(e); },

    broadcast: function () {
      var s = this.state;
      if (!s || !s.online || !s.isHost) return;
      try {
        var g = W.__game;
        var srv = g && (g.server || (g.lanShare && g.lanShare.server));
        if (srv && typeof srv.broadcastBedWarsState === 'function') srv.broadcastBedWarsState(Net.serialize(s));
      } catch (e) {}
    },

    sendIntent: function (m) {
      var s = this.state;
      if (!s || !s.online || s.isHost) return;
      try {
        var g = W.__game;
        var cli = g && g.session;
        if (cli && typeof cli.send === 'function') cli.send([23, JSON.stringify(m)]);
      } catch (e) {}
    },

    /* 联机回调（由 bundle 注入的协议分发调用） */
    onHello: Net.onHello,
    onIntent: Net.onIntent,
    applyState: Net.applyState,

    /* 供外部推进规则与重绘（测试 / 联机回调使用） */
    tick: tick,
    render: function () { if (this.state) Hud.render(this.state); },

    /* 兼容旧入口：不再从标题屏浮标进入，只接受显式世界挂载 */
    start: function () { return null; },
    stop: function () { Mount.detach(); },
    ensureEntry: function () {},

    /* 测试出口：纯函数，不依赖 DOM / WebGL */
    __test: {
      newState: newState, tick: tick, Map: GridMap, Rules: Rules, Shop: Shop,
      Act: Act, AI: AI, Net: Net, CFG: CFG, TEAMS: TEAMS, SHOP: SHOP,
      DIFF: DIFF, TASKS: TASKS,
      scale: SCALE, baseY: BASE_Y, inv: Inv, goods: GOODS, resItem: RES_ITEM,
      nativeBuy: nativeBuy, mirrorWallet: mirrorWallet, dropSys: DropSys,
      /*__BW_NATIVE3__*/ upg: UPG, upgrades: UPGRADES,
      nativeUpgrade: nativeUpgrade, shopNpc: ShopNpc,
      breakBedWorld: function (team) { Arena.breakBedWorld(team); },
      g2w: function (gx, gz) { return Arena.g2w(gx, gz); },
      w2g: function (wx, wz) { return Arena.w2g(wx, wz); },
      arena: function () {
        return {
          live: WORLD.live, ready: WORLD.ready,
          bounds: GUARD.bounds,
          built: GUARD.builtBlocks,
          body: GUARD.body ? GUARD.body.size : -1,
          bed: GUARD.bed ? GUARD.bed.size : -1,
          gen: GUARD.gen ? GUARD.gen.size : -1,
          shop: GUARD.shop ? GUARD.shop.size : -1,
          chunks: Arena.chunkList().length,
          loaded: Arena.loadedCount(),
          chunkList: Arena.chunkList(),
          core: !!W.__fyBWCore,
          drops: DropSys.list.length,
          /*__BW_NATIVE3__*/ npcs: ShopNpc.ents.length,
          upgGen: UPG.gen,
          /*__BW_NATIVE4__*/ bedNames: (function () {
            var lv = WORLD.level, st = B.state, out = [];
            if (!lv || !st) return out;
            for (var t = 0; t < 4; t++) {
              var bd = st.map.beds[t];
              if (!bd) { out.push(null); continue; }
              var w = Arena.g2w(bd.x, bd.z);
              try {
                out.push([lv.getBlockName(w.x, BASE_Y + 1, w.z),
                          lv.getBlockName(w.x, BASE_Y + 1, w.z + 1)]);
              } catch (e) { out.push(['ERR', 'ERR']); }
            }
            return out;
          })(),
          wallet: (WORLD.live && bwPlayer()) ? Inv.wallet() : null,
          blocks: (WORLD.live && bwPlayer()) ? Inv.blocks() : null,
          sample: (function () {
            var C = W.__fyBWCore;
            if (!C) return null;
            var r = {};
            try { r.red_wool = C.blockState('red_wool'); } catch (e) { r.red_wool = 'ERR'; }
            try { r.red_bed = C.blockState('red_bed'); } catch (e) { r.red_bed = 'ERR'; }
            return r;
          })(),
          phase: Mount.phase
        };
      }
    }
  };

  W.__fyBedWars = B;
})();
