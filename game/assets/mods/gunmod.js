/* 枪械模组（gunmod）· 方域纪元 / BlockEAR
 * ------------------------------------------------------------------
 * 三把枪 + 弹药物品 + 枪钢材料，全部走引擎原生模组系统：
 *   · 物品 Qt + requiredMod 门控（关闭模组时创造菜单看不到、右键不可用）
 *   · 配方 hB + requiredMod（关闭时不参与合成匹配）
 *   · 桌面右键开火挂在 interaction.onExtensionItemUse（保留连锁采集等已有钩子）
 *   · 手机开火键走引擎官方拓展按键（可改位置/大小/键位）：点按单发、按住连发
 *   · 2.4.0：自定义方块贴图 / 原生方块物品与掉落 / 桌面长按连发 / 官方声音粒子 /
 *           精确实体射线 / 击退 / 熔炼配方 / 背包容量语义 / 模块导出
 *   · 2.4.1：老引擎兼容与防冻结 —— 配方按引擎版本开门（<2.2.0 的 registerRecipe
 *           不补 unlockBy，会让配方书抛 i.unlockBy is not iterable 并冻结整页）、
 *           配方书坏记录自动修补 + checkInventory 兜底、装配台方块/道具/返还按版本降级
 *   · 2.5.0：item:{name,creativeTab,maxStack,lore} 一次写完（不再注册后手改）、
 *           drops:'self'、原生 placeBlock 放置（删掉手工放置钩子）、
 *           枪钢熔炼同时进熔炉与高炉、A.validateRecipes() 配方体检
 *   · 2.5.1：熔炼按站点分别注册（熔炉 60 tick / 高炉 30 tick，高炉真的更快），
 *           两条配方显式 id，避免同 id 覆盖
 *   · 2.5.2：手机开火键自愈 —— 以引擎 touchButtons 的实际 show 为准（玩家隐藏过也能恢复）、
 *           拓展按键模块晚加载先重试 3 秒再降级、原生回退锚点失效自动换路、
 *           世界设置只写 game.mods.data.enabled 时也认；新增 /gun btn 一键自检
 *   · 2.5.6：修「装完模组后大量方块/物品纹理错乱或消失」—— 引擎 __atlasAdd 运行期把图集
 *           1024→2048 并整体替换 atlas.sprites，但 worker 池与世界渲染器仍持有旧 UV 快照，
 *           于是全图集采样错位。模组改为：图集一旦被消费（进过世界 / 有 worker 池 /
 *           渲染器已建缓存）就不再调用 registerTexture(s)，装配台退回锻造台贴图，
 *           绝不破坏原版纹理。物品贴图仍走 game.itemTextures，不碰图集。
 * 纯程序化 16x16 贴图，不依赖外部 PNG；单文件可通过官方模组广场安装。
 */
(function () {
  "use strict";
  /* 2.5.5：守卫从「一次性 bool」改为按版本号判断。
     模组广场安装是当前页面里直接执行新代码（不刷新），旧版跑过就会占住 bool，
     新版本一进门就 return，热更新永远不生效。改成版本比对后，同页替换新版本能真正执行。
     旧实例的 setInterval 用「代际号」停掉，避免双循环同时跑。 */
  var MOD_ID = "gunmod";
  var MOD_VERSION = "2.5.6";
  if (window.__gunmodLoaded === MOD_VERSION) return;
  window.__gunmodLoaded = MOD_VERSION;
  var __GEN__ = (window.__gunmodGen = (window.__gunmodGen || 0) + 1);
  /* 启动时序：物品注册必须早于世界读档，否则 er() 会把未知 id 丢成 null（枪从背包消失） */
  var launch = window.__gunmodLaunch = window.__gunmodLaunch || { itemsAt: 0, worldAt: 0 };
  var RAD = Math.PI / 180;
  var API = null;
  var game = null;

  /* ---------------- 引擎版本与能力探测 ----------------
   * 2.1.0 的 registerRecipe 只是把对象丢给 hB，**不会补 unlockBy**，
   * 配方书一旦扫到就抛 i.unlockBy is not iterable 并冻结整页；
   * 2.3.0 之前运行期注册的方块写不进世界（状态表开局一次性分配）。
   * 所以这两件事都必须按版本开门，不能「有 API 就用」。 */
  function apiVersion() {
    var m = /^(\d+)\.(\d+)/.exec(String((API && API.version) || ""));
    return m ? [+m[1], +m[2]] : [0, 0];
  }
  function apiAtLeast(maj, min) {
    var v = apiVersion();
    return v[0] > maj || (v[0] === maj && v[1] >= min);
  }
  function hasCap(name) {
    return !!(API && API.capabilities && API.capabilities[name]);
  }
  /* 2.4：方块物品形态 + 原生掉落表；2.3：运行期方块可用 */
  function canUseBlock() { return apiAtLeast(2, 3); }
  function canUseBlockItem() { return canUseBlock() && hasCap("blockItemForm") && hasCap("blockDrops"); }
  /* 2.5：物品选项对象、自动方块物品可原生放置、掉落写 self、熔炼多站点、引擎级配方自愈 */
  function canItemOptions() { return hasCap("itemOptions"); }
  function canAutoPlace() { return hasCap("blockItemPlace"); }
  function canDropsSelf() { return hasCap("dropsContextPlayer") || apiAtLeast(2, 5); }
  function canMultiStation() { return hasCap("smeltingStations"); }
  function engineRecipeGuard() { return hasCap("recipeGuard"); }
  function canUseRecipes() { return apiAtLeast(2, 2) && typeof API.registerRecipe === "function"; }
  /* 2.3.0 的运行期方块必须在世界加载后注册（早于世界会被状态表丢掉，getBlockStateId 恒为 -1） */
  function worldReady() {
    var g = window.__game;
    return !!(g && g.inWorld && g.level && g.level.world);
  }
  function whenWorld(fn) {
    if (worldReady()) { try { fn(); } catch (e) {} return; }
    var tries = 0;
    (function wait() {
      if (worldReady()) { try { fn(); } catch (e) {} return; }
      if (++tries < 200) setTimeout(wait, 300);      /* 最多等 60 秒 */
    })();
  }
  var stationDeferred = false, brokenHooked = false;

  /* ---------------- 武器数值 ---------------- */
  var GUNS = {
    gunmod_pistol: {
      label: "手枪", dmg: 6, cd: 420, range: 32, pellets: 1, spread: 1.2, kb: 0.35,
      sound: "entity.arrow.shoot", pitch: 1.30, tracer: "minecraft:crit"
    },
    gunmod_rifle: {
      label: "步枪", dmg: 4, cd: 140, range: 48, pellets: 1, spread: 2.4, kb: 0.25,
      sound: "entity.arrow.shoot", pitch: 1.00, tracer: "minecraft:crit"
    },
    gunmod_shotgun: {
      label: "霰弹枪", dmg: 2.2, cd: 900, range: 18, pellets: 8, spread: 7.0, kb: 1.35,
      sound: "item.crossbow.shoot", pitch: 0.80, tracer: "minecraft:smoke"
    }
  };

  /* ---------------- 贴图：16x16 程序化像素画 ---------------- */
  var PAL = {
    ".": null,                 // 透明
    K: [26, 29, 34, 255],      // 枪身暗部
    M: [58, 63, 70, 255],      // 枪金属
    L: [122, 130, 140, 255],   // 高光
    W: [74, 47, 24, 255],      // 木托
    w: [110, 72, 38, 255],     // 木托亮
    B: [201, 162, 39, 255],    // 黄铜
    b: [140, 108, 20, 255],    // 黄铜暗
    R: [176, 58, 50, 255]      // 红点/膛线
  };

  var ARTS = {
    gunmod_gun_table: [
      "................",
      "................",
      "................",
      "..WWWWWWWWWWWW..",
      "..WwwwwwwwwwwW..",
      "..WwMMMMMMMMwW..",
      "..WwMLLMMLLMwW..",
      "..WwMMMMMMMMwW..",
      "..WwwwwwwwwwwW..",
      "..WWWWWWWWWWWW..",
      "..W..W....W..W..",
      "..W..W....W..W..",
      "..WWWW....WWWW..",
      "................",
      "................",
      "................"
    ],
    gunmod_steel: [
      "................",
      "................",
      "................",
      "................",
      "....LLLLLLLL....",
      "...LMMMMMMMML...",
      "..LMMMMMMMMMML..",
      "..LMLLLLLLLLML..",
      "..LMMMMMMMMMML..",
      "..LMMMMMMMMMML..",
      "..LMMMMMMMMMML..",
      "...LMMMMMMMML...",
      "....LLLLLLLL....",
      "................",
      "................",
      "................"
    ],
    gunmod_ammo: [
      "................",
      "................",
      ".......L........",
      "......LRL.......",
      "......LRL.......",
      ".....LRRRL......",
      ".....LRRRL......",
      ".....LBBBL......",
      ".....LBbBL......",
      ".....LBbBL......",
      ".....LBBBL......",
      ".....LBBBL......",
      ".....LLLLL......",
      "................",
      "................",
      "................"
    ],
    gunmod_pistol: [
      "................",
      "................",
      "................",
      "...LLLLLLL......",
      "..LMMMMMMML.....",
      "..LMKKKKKMML....",
      "..LMKKKKKKML....",
      "..LMKKKKKMML....",
      "..LMMMMMMML.....",
      "...LLKKKLL......",
      "....LKKKL.......",
      "....LKKKL.......",
      "....LKKKL.......",
      "....LKKKL.......",
      ".....LKL........",
      "................"
    ],
    gunmod_rifle: [
      "................",
      "................",
      "..LLLL..........",
      ".LMMMML.........",
      "..LMMMMMLLLLLLLL",
      "..LMKKKKKKKKKMML",
      ".LMMMMMKKKKKKKML",
      "WWLMKKKKKKKMMMML",
      "WWWLMKKKKKML....",
      "WW..LKKKKKL.....",
      ".....LKKKL......",
      ".....LKKKL......",
      ".....LKKKL......",
      "......LKL.......",
      "................",
      "................"
    ],
    gunmod_shotgun: [
      "................",
      "................",
      "................",
      "..LLLLLLLLLLLLLL",
      ".LMMMMMMMMMMMMML",
      ".LMKKKKKKKKKKKML",
      "WWLMKKKKKKKKKMML",
      "WWWLLMMMMMMML...",
      "WW...LKKKKKL....",
      "......LKKKL.....",
      "......LKKKL.....",
      ".....LKKKKKL....",
      ".....LKKKKKL....",
      "......LKKKL.....",
      ".......LKL......",
      "................"
    ]
  };

  /* 装配台方块三面：顶面（金属台面）/ 侧面（木箱+抽屉）/ 底面（木板） */
  var TABLE_TEX = {
    top: "gunmod_gun_table_top", side: "gunmod_gun_table_side", bottom: "gunmod_gun_table_bottom"
  };
  var BLOCK_ARTS = {
    gunmod_gun_table_top: [
      "WWWWWWWWWWWWWWWW",
      "WwwwwwwwwwwwwwwW",
      "WwKKKKKKKKKKKKwW",
      "WwKLLLLLLLLLLKwW",
      "WwKLBBBBBBBBLKwW",
      "WwKLBKKKKKKBLKwW",
      "WwKLBKLLLLKBLKwW",
      "WwKLBKLLLLKBLKwW",
      "WwKLBKKKKKKBLKwW",
      "WwKLBBBBBBBBLKwW",
      "WwKLLLLLLLLLLKwW",
      "WwKKKKKKKKKKKKwW",
      "WwwwwwwwwwwwwwwW",
      "WWWWWWWWWWWWWWWW",
      "................",
      "................"
    ],
    gunmod_gun_table_side: [
      "WWWWWWWWWWWWWWWW",
      "WwwwwwwwwwwwwwwW",
      "WwWWWWWWWWWWWWwW",
      "WwWKKKKKKKKKKWwW",
      "WwWKBbbbbbbBKWwW",
      "WwWKBLLLLLLBKWwW",
      "WwWKBLLLLLLBKWwW",
      "WwWKBbbbbbbBKWwW",
      "WwWKKKKKKKKKKWwW",
      "WwWWWWWWWWWWWWwW",
      "WwwwwwwwwwwwwwwW",
      "WwWWWWWWWWWWWWwW",
      "WwwwwwwwwwwwwwwW",
      "WwWWWWWWWWWWWWwW",
      "WwwwwwwwwwwwwwwW",
      "WWWWWWWWWWWWWWWW"
    ],
    gunmod_gun_table_bottom: [
      "WWWWWWWWWWWWWWWW",
      "WwwwwwwwwwwwwwwW",
      "WwWWWWWWWWWWWWwW",
      "WwwwwwwwwwwwwwwW",
      "WwWWWWWWWWWWWWwW",
      "WwwwwwwwwwwwwwwW",
      "WwWWWWWWWWWWWWwW",
      "WwwwwwwwwwwwwwwW",
      "WwWWWWWWWWWWWWwW",
      "WwwwwwwwwwwwwwwW",
      "WwWWWWWWWWWWWWwW",
      "WwwwwwwwwwwwwwwW",
      "WwWWWWWWWWWWWWwW",
      "WwwwwwwwwwwwwwwW",
      "WWWWWWWWWWWWWWWW",
      "................"
    ]
  };

  function artTexture(rows) {
    var d = new Uint8ClampedArray(16 * 16 * 4);
    for (var y = 0; y < 16; y++) {
      var row = rows[y] || "";
      for (var x = 0; x < 16; x++) {
        var c = PAL[row.charAt(x) || "."];
        var i = (y * 16 + x) * 4;
        if (!c) { d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0; continue; }
        d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c[3];
      }
    }
    return { w: 16, h: 16, data: d };
  }

  /* ---------------- 物品 ---------------- */
  function registerItems() {
    if (window.__gunmodItemsDone) return;
    API.defItem({
      id: "gunmod_steel", name: "枪钢", maxStack: 64, creativeTab: "ingredients",
      texture: MOD_ID + "_steel", requiredMod: MOD_ID,
      lore: ["枪械与弹药的基础材料"]
    });
    API.defItem({
      id: "gunmod_ammo", name: "子弹", maxStack: 64, creativeTab: "combat",
      texture: MOD_ID + "_ammo", requiredMod: MOD_ID,
      lore: ["三把枪通用弹药。创造模式不消耗。"]
    });
    API.defItem({
      id: "gunmod_pistol", name: "手枪", maxStack: 1, creativeTab: "combat",
      texture: MOD_ID + "_pistol", requiredMod: MOD_ID,
      lore: ["伤害 6 · 射程 32 · 右键 / 手机开火键"]
    });
    API.defItem({
      id: "gunmod_rifle", name: "步枪", maxStack: 1, creativeTab: "combat",
      texture: MOD_ID + "_rifle", requiredMod: MOD_ID,
      lore: ["伤害 4 · 射程 48 · 0.14 秒一发 · 手机可按住连发"]
    });
    /* 装配台物品：2.4 由 registerBlock({item:true}) 自动生成（原生掉落表需要它），
       但自动物品右键放不下（item.block 是 def，placeBlock 要 block 类），放置走手工钩子。
       2.3 没有自动物品，手工补一个；<2.3 连方块都进不了世界，就不给道具。 */
    if (canUseBlock() && !canUseBlockItem()) {
      API.defItem({
        id: "gunmod_gun_table", name: "枪械装配台", maxStack: 16, creativeTab: "functional",
        texture: MOD_ID + "_gun_table", requiredMod: MOD_ID,
        lore: ["放在地上，右键批量装弹 / 潜行右键组装整枪"]
      });
    }
    API.defItem({
      id: "gunmod_shotgun", name: "霰弹枪", maxStack: 1, creativeTab: "combat",
      texture: MOD_ID + "_shotgun", requiredMod: MOD_ID,
      lore: ["8 发弹丸 × 2.2 · 射程 18 · 近战利器"]
    });
      window.__gunmodItemsDone = true;
    if (!launch.itemsAt) { try { launch.itemsAt = performance.now(); } catch (e) { launch.itemsAt = Date.now(); } }
  }

  /* ---------------- 配方：官方 API，写完就能合 ----------------
   * 2.2.0 引擎的 registerRecipe 会同时写「合成匹配表」和「配方书」，
   * 并自动补 slots/width/height/unlockBy，不会再出现「看得见合不出」或配方书崩溃。
   * 老引擎没有这个 API 时直接跳过，物品退回创造菜单 / /give。 */
  function registerRecipes() {
    if (!canUseRecipes()) return;          /* <2.2.0：registerRecipe 不补 unlockBy，会冻结整页 */
    var R = [
      { id: "gunmod_steel_recipe", result: "gunmod_steel", count: 2,
        pattern: ["II", "IC"], key: { I: "iron_ingot", C: "coal" } },
      { id: "gunmod_ammo_recipe", result: "gunmod_ammo", count: 8,
        ingredients: ["gunmod_steel", "gunpowder"] },
      { id: "gunmod_pistol_recipe", result: "gunmod_pistol", count: 1,
        pattern: ["SSS", "S S", " T "], key: { S: "gunmod_steel", T: "stick" } },
      { id: "gunmod_rifle_recipe", result: "gunmod_rifle", count: 1,
        pattern: ["SSS", "SSS", " T "], key: { S: "gunmod_steel", T: "stick" } },
      { id: "gunmod_shotgun_recipe", result: "gunmod_shotgun", count: 1,
        pattern: ["SS", "SS", "TT"], key: { S: "gunmod_steel", T: "stick" } },
      { id: "gunmod_gun_table_recipe", result: "gunmod_gun_table", count: 1,
        pattern: ["III", " S "], key: { I: "iron_ingot", S: "stick" } }
    ];
    /* 老引擎没有装配台方块/物品，就别注册指向不存在物品的配方 */
    if (!canUseBlock()) R = R.filter(function (r) { return r.result !== TABLE_ITEM; });
    for (var i = 0; i < R.length; i++) {
      var r = R[i];
      try {
        API.registerRecipe({
          id: r.id, result: r.result, count: r.count,
          pattern: r.pattern, key: r.key, ingredients: r.ingredients,
          requiredMod: MOD_ID
        });
      } catch (e) { /* 单条失败不影响其它配方 */ }
    }
    fixRecipeBook();
  }

  /* ---------------- 配方书防冻结 ----------------
   * 任何来源（老引擎 registerRecipe、别的模组、存档反序列化）写进配方书的记录，
   * 只要 unlockBy 不可遍历，引擎 checkInventory 就会抛错并让整页冻结。
   * 这里做两层：把坏记录补成空 Set；再把 checkInventory 包一层，抛错就修完重试。 */
  /* 2.5 的体检接口：返回 [{id, field}]，正常是 []。
     出问题把结果抄给引擎作者就能直接定位是哪条配方。 */
  function validateRecipes() {
    if (!API || typeof API.validateRecipes !== "function") return null;
    try { return API.validateRecipes(); } catch (e) { return [{ id: "?", field: String(e && e.message) }]; }
  }

  function fixRecipeBook() {
    var list = API && API.allRecipes;
    if (!list || !list.length) return 0;
    var fixed = 0;
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r) continue;
      var ok = false;
      try { for (var v of r.unlockBy) { void v; } ok = true; } catch (e) { ok = false; }
      if (!ok) {
        try { r.unlockBy = new Set(); fixed++; } catch (e2) {}
      }
    }
    if (fixed) { try { console.warn("[gunmod] 修正了 " + fixed + " 条缺 unlockBy 的配方记录"); } catch (e3) {} }
    return fixed;
  }

  function guardRecipeBook() {
    /* 2.5 引擎自己就兜（hB 写入口补 unlockBy + checkInventory 外层扫描），不必再套一层 */
    if (engineRecipeGuard()) return;
    var g = window.__game, rb = g && g.recipeBook;
    if (!rb || rb.__gunmodSafe || typeof rb.checkInventory !== "function") return;
    rb.__gunmodSafe = true;
    var orig = rb.checkInventory;
    rb.checkInventory = function () {
      try { return orig.apply(this, arguments); }
      catch (e) {
        if (!/unlockBy/i.test(String(e && e.message))) throw e;
        try { fixRecipeBook(); } catch (e2) {}
        try { return orig.apply(this, arguments); } catch (e3) { return undefined; }
      }
    };
  }

  /* ---------------- 贴图登记 ---------------- */
  function registerTextures() {
    if (!game || !game.itemTextures) return;
    Object.keys(ARTS).forEach(function (key) {
      if (typeof game.itemTextures[key] === "function") return;
      var tex = artTexture(ARTS[key]);
      game.itemTextures[key] = function () { return tex; };
    });
  }

  /* ---------------- 工具函数 ---------------- */
  function modOn(level) {
    if (!level) return false;
    if (level.enabledWorldMods && level.enabledWorldMods[MOD_ID]) return true;
    /* 2.5：有的入口只写 game.mods.data.enabled（世界设置面板），level 上的镜像会晚一拍 */
    try {
      var m = game && game.mods && game.mods.data && game.mods.data.enabled;
      if (m && m[MOD_ID]) return true;
    } catch (e) {}
    return false;
  }

  function sound(level, name, player, vol, pitch) {
    if (API && typeof API.playSound === "function") {
      try { API.playSound(name, player.x, player.y, player.z, vol, pitch); return; } catch (e) {}
    }
    try { level.sound.play(name, player.x, player.y, player.z, vol, pitch); } catch (e) {}
  }

  function particle(level, name, x, y, z, n) {
    var count = n || 1;
    if (API && typeof API.spawnParticle === "function") {
      for (var j = 0; j < count; j++) {
        try {
          API.spawnParticle(name, x, y, z,
            (Math.random() - 0.5) * 0.2, Math.random() * 0.12, (Math.random() - 0.5) * 0.2);
        } catch (e) { return; }
      }
      return;
    }
    if (typeof level.addParticle !== "function") return;
    for (var i = 0; i < count; i++) {
      try {
        level.addParticle(name, x, y, z,
          (Math.random() - 0.5) * 0.2, Math.random() * 0.12, (Math.random() - 0.5) * 0.2);
      } catch (e) { return; }
    }
  }

  function countAmmo(player) {
    var inv = player.inventory, n = 0;
    if (!inv || !inv.main) return 0;
    for (var i = 0; i < inv.main.length; i++) {
      var st = inv.main[i];
      if (st && st.item && st.item.id === "gunmod_ammo") n += st.count | 0;
    }
    return n;
  }

  function takeAmmo(player, need) {
    var inv = player.inventory;
    if (!inv || !inv.main) return false;
    var left = need, took = 0;
    for (var i = 0; i < inv.main.length && left > 0; i++) {
      var st = inv.main[i];
      if (!st || !st.item || st.item.id !== "gunmod_ammo") continue;
      var take = Math.min(left, st.count);
      st.count -= take; left -= take; took += take;
      if (st.count <= 0) inv.main[i] = null;
    }
    inv.version++;
    if (left > 0) {                       // 不够：把已扣的还回去
      if (took > 0) {
        try { inv.add(new API.Stack(API.itemDefs.get("gunmod_ammo"), took)); } catch (e) {}
      }
      return false;
    }
    return true;
  }

  function spreadDir(dir, deg) {
    if (!deg) return dir;
    var a = (Math.random() - Math.random()) * deg * RAD;
    var b = (Math.random() - Math.random()) * deg * RAD;
    var x = dir[0], y = dir[1], z = dir[2];
    var ca = Math.cos(a), sa = Math.sin(a);
    var nx = x * ca - z * sa, nz = x * sa + z * ca;
    var cb = Math.cos(b), sb = Math.sin(b);
    var ny = y * cb - sb, nz2 = nz * cb + y * sb;
    var len = Math.sqrt(nx * nx + ny * ny + nz2 * nz2) || 1;
    return [nx / len, ny / len, nz2 / len];
  }

  /* 方块遮挡：沿射线步进采样，返回第一个实心方块的距离 */
  function blockHitDist(level, ox, oy, oz, d, max) {
    var step = 0.12;
    for (var t = 0.3; t <= max; t += step) {
      var x = Math.floor(ox + d[0] * t);
      var y = Math.floor(oy + d[1] * t);
      var z = Math.floor(oz + d[2] * t);
      var st;
      try { st = level.getState(x, y, z); } catch (e) { return Infinity; }
      if (st == null) continue;
      if (API.isSolid && API.isSolid(st)) return t;
    }
    return Infinity;
  }

  /* 实体命中：遍历 level.entities，逐个做「射线 vs 实体包围盒」求交
     注意：引擎 AABB.clip(ox,oy,oz, dx,dy,dz) 的 t 是【线段参数 0~1】，
     所以要传整段向量（d*max），命中距离 = t*max。 */
  function entityHit(level, player, ox, oy, oz, d, max) {
    if (API && typeof API.raycastEntities === "function") {
      try {
        var exact = API.raycastEntities([ox, oy, oz], d, max, { exclude: player, inflate: 0.3 });
        if (exact && exact.entity) {
          return { entity: exact.entity, dist: exact.distance, pos: exact.pos, normal: exact.normal };
        }
        return null;
      } catch (e) { /* 回退到本地采样 */ }
    }
    var list = level.entities || [];
    var ex = d[0] * max, ey = d[1] * max, ez = d[2] * max;
    var best = null, bestT = 1 / 0;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!e || e === player || e.removed || typeof e.hurt !== "function") continue;
      if (typeof e.health === "number" && e.health <= 0) continue;

      var hit = false, ht = 0;
      if (e.bb) {
        try {
          var r = e.bb.inflate(0.12).clip(ox, oy, oz, ex, ey, ez);
          if (r && r.t >= 0 && r.t <= 1) { hit = true; ht = r.t * max; }
        } catch (err) {}
      }
      if (!hit) {
        /* 兜底：实体包围盒没跟上的时候，用射线到身体中心的垂距判定 */
        var cy = e.y + (e.height ? e.height * 0.5 : 0.9);
        var t = (e.x - ox) * d[0] + (cy - oy) * d[1] + (e.z - oz) * d[2];
        if (t < 0.2 || t > max) continue;
        var px = ox + d[0] * t, py = oy + d[1] * t, pz = oz + d[2] * t;
        var dd = Math.sqrt((e.x - px) * (e.x - px) + (cy - py) * (cy - py) + (e.z - pz) * (e.z - pz));
        if (dd > Math.max(0.42, (e.width || 0.6) * 0.55)) continue;
        hit = true; ht = t;
      }
      if (hit && ht < bestT) { bestT = ht; best = e; }
    }
    return best ? { entity: best, dist: bestT } : null;
  }

  function hurtEntity(level, player, ent, dmg, kb) {
    try {
      /* 把攻击充能拉满：mvt 会按 attackStrengthScale 缩放伤害 */
      if (typeof player.attackStrengthDelay === "function") {
        player.attackStrengthTicker = player.attackStrengthDelay();
      } else {
        player.attackStrengthTicker = 100;
      }
      /* 子弹不看原版的无敌帧，否则连发全被吃掉 */
      ent.invulnerableTime = 0;
      ent.hurtTime = 0;
      ent.lastHurt = 0;
    } catch (e) {}
    try { player.__gunmodKb = kb || 0; } catch (e) {}
    try {
      var hp = ent.health;
      API.mvt(level, player, ent, null, { damage: dmg });
      if (typeof ent.health === "number" && ent.health === hp && ent.hurt) {
        ent.hurt(dmg, "player", player);
      }
    } catch (e) {
      try { ent.hurt(dmg, "player", player); } catch (e2) {}
    }
    try { player.__gunmodKb = 0; } catch (e) {}
  }

  /* ---------------- 开火 ---------------- */
  function fire(interaction) {
    var level = interaction.level, player = interaction.player;
    if (!level || !player || !modOn(level)) return false;
    if (player.gameMode === "spectator") return false;

    var hand = player.inventory && player.inventory.inHand("main");
    if (!hand || !hand.item) return false;
    var gun = GUNS[hand.item.id];
    if (!gun) return false;

    var now = Date.now();
    var cdKey = "__gunmod_cd";
    if (player[cdKey] && now < player[cdKey]) return true;      // 冷却中：吃掉右键
    if (!API || !API.mvt) return false;

    if (player.gameMode !== "creative" && countAmmo(player) <= 0) {
      sound(level, "block.lever.click", player, 0.5, 0.7);      // 空仓咔一声
      player[cdKey] = now + 300;                                // 按住时别把空击声刷屏
      return true;
    }

    player[cdKey] = now + gun.cd;

    var dir = API.dir(player.yaw, player.pitch);
    var eye = { x: player.x, y: player.y + 1.62, z: player.z };

    sound(level, gun.sound, player, 0.9, gun.pitch);
    particle(level, "minecraft:smoke", eye.x + dir[0] * 0.7, eye.y + dir[1] * 0.7,
             eye.z + dir[2] * 0.7, 3);

    /* 一次开火扣 1 发（霰弹也是 1 发） */
    if (player.gameMode !== "creative" && !takeAmmo(player, 1)) return true;

    /* 逐弹丸算命中，同一目标伤害累加后只结算一次（避免无敌帧吃掉弹丸） */
    var hits = [];
    for (var i = 0; i < gun.pellets; i++) {
      var d = spreadDir(dir, gun.spread);
      var wall = blockHitDist(level, eye.x, eye.y, eye.z, d, gun.range);
      var ent = entityHit(level, player, eye.x, eye.y, eye.z, d, Math.min(wall, gun.range));
      if (ent) {
        var slot = null;
        for (var k = 0; k < hits.length; k++) if (hits[k].ent === ent.entity) { slot = hits[k]; break; }
        if (slot) { slot.dmg += gun.dmg; if (ent.dist < slot.dist) slot.dist = ent.dist; }
        else hits.push({ ent: ent.entity, dmg: gun.dmg, dist: ent.dist });
        particle(level, gun.tracer, eye.x + d[0] * ent.dist, eye.y + d[1] * ent.dist,
                 eye.z + d[2] * ent.dist, 2);
      } else if (isFinite(wall)) {
        particle(level, "minecraft:crit", eye.x + d[0] * wall, eye.y + d[1] * wall,
                 eye.z + d[2] * wall, 1);
      }
    }
    for (var h = 0; h < hits.length; h++) {
      hurtEntity(level, player, hits[h].ent, hits[h].dmg, gun.kb);
      sound(level, "entity.arrow.hit_player", hits[h].ent, 0.4, 1.4);
    }

    try { player.swing(); } catch (e) {}
    return true;
  }

  /* ---------------- 挂到玩家交互器 ---------------- */
  function interactionOf() {
    var g = window.__game;
    if (g && g.interaction) return g.interaction;
    var p = g && g.player;
    return (p && p.interaction) || null;
  }

  function attach(it) {
    if (!it || it.__gunmod) return false;
    it.__gunmod = true;

    var prevItemUse = it.onExtensionItemUse;
    it.onExtensionItemUse = function () {
      var r = false;
      if (prevItemUse) { try { r = prevItemUse.call(this); } catch (e) {} }
      if (r) return true;
      return fire(this);
    };

    var prevAttack = it.onExtensionAttack;
    it.onExtensionAttack = function (ent, hp) {
      if (prevAttack) { try { prevAttack.call(this, ent, hp); } catch (e) {} }
    };
    return true;
  }

  /* ---------------- 2.4 熔炼：铁锭 → 枪钢 ---------------- */
  function registerSmelting() {
    if (!API || typeof API.registerSmelting !== "function") return;
    try {
      var base = { input: ["iron_ingot"], output: "gunmod_steel", xp: 0.3, requiredMod: MOD_ID };
      if (canMultiStation()) {
        /* 2.5：time 按「每次调用」生效，分站点各注册一次就能给高炉更快 */
        API.registerSmelting(Object.assign({ id: "mod_smelt_gunmod_steel_furnace" }, base, { station: "furnace", time: 60 }));        /* 3 秒 */
        API.registerSmelting(Object.assign({ id: "mod_smelt_gunmod_steel_blast_furnace" }, base, { station: "blast_furnace", time: 30 }));  /* 1.5 秒 */
      } else {
        API.registerSmelting(Object.assign({}, base, { time: 60 }));                             /* 2.4：只进熔炉 */
      }
    } catch (e) {}
  }

  /* ---------------- 2.4 桌面长按：按住右键按武器冷却连发 ---------------- */
  function registerHold() {
    if (!API || typeof API.onItemUseHold !== "function") return;
    try {
      API.onItemUseHold(function (ctx) {
        var level = (ctx && ctx.level) || (game && game.level);
        var player = ctx && ctx.player;
        if (!level || !player || !modOn(level)) return;
        fire({ level: level, player: player });
      });
    } catch (e) {}
  }

  /* ---------------- 2.4 模块导出：给附加包留口 ---------------- */
  function registerModule() {
    if (!API || typeof API.expose !== "function") return;
    try {
      API.expose("gunmod:api", {
        version: MOD_VERSION, guns: GUNS, fire: fire,
        countAmmo: countAmmo, tableBlock: TABLE_BLOCK
      });
    } catch (e) {}
  }

  /* ---------------- 2.4 击退：伤害钩子里按枪种设强度 ---------------- */
  function registerKnockback() {
    if (!API || typeof API.onEntityDamage !== "function") return;
    try {
      API.onEntityDamage(function (ctx) {
        if (!ctx) return;
        var atk = ctx.attacker;
        if (atk && atk.__gunmodKb > 0) ctx.knockback = atk.__gunmodKb;
      });
    } catch (e) {}
  }

  /* ---------------- 装配台（真方块，2.3+）----------------
   * 2.3.0 起 registerBlock 会在注册后重建方块状态表，运行期方块能直接进世界；
   * 2.4.0 起用 registerTexture 画自己的顶/侧/底，物品形态与掉落表也交给引擎。
   * 手持「枪械装配台」右键地面放下；右键台子批量装弹，潜行右键组装整枪。
   * 老引擎注册不了方块时，自动退化成「铁块也能当装配台」。
   */
  var TABLE_BLOCK = "gunmod_gun_table";
  var TABLE_ITEM = "gunmod_gun_table";
  var TABLE_BY_IRON = "iron_block";

  /* ---- 背包：优先用 2.3 的语义 API，老引擎走本地遍历 ---- */
  function invCount(player, id) {
    if (API && API.inventory && typeof API.inventory.count === "function") {
      return API.inventory.count(id) | 0;
    }
    var inv = player.inventory, n = 0;
    if (!inv || !inv.main) return 0;
    for (var i = 0; i < inv.main.length; i++) {
      var st = inv.main[i];
      if (st && st.item && st.item.id === id) n += st.count | 0;
    }
    return n;
  }

  function invTake(player, id, n) {
    if (API && API.inventory && typeof API.inventory.take === "function") {
      return API.inventory.take(id, n) !== false;
    }
    if (invCount(player, id) < n) return false;
    var inv = player.inventory, left = n;
    for (var i = 0; i < inv.main.length && left > 0; i++) {
      var st = inv.main[i];
      if (!st || !st.item || st.item.id !== id) continue;
      var take = Math.min(left, st.count);
      st.count -= take; left -= take;
      if (st.count <= 0) inv.main[i] = null;
    }
    inv.version++;
    return left === 0;
  }

  function invGive(player, id, n) {
    if (API && API.inventory && typeof API.inventory.give === "function") {
      var r = API.inventory.give(id, n);
      if (r && typeof r === "object") return { added: r.added | 0, leftover: r.leftover | 0 };
      return r === false ? { added: 0, leftover: n } : { added: n, leftover: 0 };
    }
    var def = API.itemDefs.get(id);
    if (!def) return { added: 0, leftover: n };
    var added = 0;
    try {
      for (var k = 0; k < (n || 1); k++) {
        var before = player.inventory.main.filter(function (x) { return x; }).length;
        player.inventory.add(new API.Stack(def, 1));
        var after = player.inventory.main.filter(function (x) { return x; }).length;
        if (after > before) added++;
      }
      player.inventory.version++;
      return { added: added, leftover: n - added };
    } catch (e) { return { added: added, leftover: n - added }; }
  }

  function invSpace(player, id) {
    if (API && API.inventory && typeof API.inventory.spaceFor === "function") {
      return API.inventory.spaceFor(id) | 0;
    }
    return 999;
  }

  function toast(text) {
    try {
      if (API && typeof API.toast === "function") { API.toast(text, 1600); return; }
      if (typeof window.__fyToast === "function") { window.__fyToast(text, 1600); return; }
    } catch (e) {}
  }

  function stationBusy(player) {
    return invCount(player, "gunmod_steel") > 0 || invCount(player, "gunpowder") > 0;
  }

  function assembleGun(player) {
    var plans = [
      { id: "gunmod_rifle", steel: 6, stick: 1, name: "步枪" },
      { id: "gunmod_pistol", steel: 5, stick: 1, name: "手枪" },
      { id: "gunmod_shotgun", steel: 4, stick: 2, name: "霰弹枪" }
    ];
    for (var i = 0; i < plans.length; i++) {
      var p = plans[i];
      if (invCount(player, "gunmod_steel") >= p.steel && invCount(player, "stick") >= p.stick) {
        if (invSpace(player, p.id) < 1) { toast("背包已满，先腾一格再组装 " + p.name); return false; }
        invTake(player, "gunmod_steel", p.steel);
        invTake(player, "stick", p.stick);
        var gave = invGive(player, p.id, 1);
        if (gave.leftover > 0) {
          invGive(player, "gunmod_steel", p.steel);
          invGive(player, "stick", p.stick);
          toast("背包已满，材料已退回");
          return false;
        }
        toast("装配完成：" + p.name);
        return true;
      }
    }
    toast("材料不够：手枪 5 钢 + 1 木棍，步枪 6 钢 + 1 木棍，霰弹枪 4 钢 + 2 木棍");
    return false;
  }

  function makeAmmoBulk(player) {
    var space = invSpace(player, "gunmod_ammo");
    var pairs = Math.min(invCount(player, "gunmod_steel"), invCount(player, "gunpowder"), 9,
                         Math.floor(space / 8));
    if (pairs <= 0 && space < 8 && invCount(player, "gunmod_steel") > 0 &&
        invCount(player, "gunpowder") > 0) {
      toast("背包放不下 8 发子弹，先腾点位置");
      return false;
    }
    if (pairs <= 0) {
      toast("装配台：需要 枪钢 + 火药 各 1 份换 8 发子弹（潜行右键组装整枪）");
      return false;
    }
    invTake(player, "gunmod_steel", pairs);
    invTake(player, "gunpowder", pairs);
    var got = invGive(player, "gunmod_ammo", pairs * 8);
    toast("装弹完成：" + pairs + " 份 → " + got.added + " 发子弹" +
          (got.leftover ? "（背包满，剩 " + got.leftover + " 发没装下）" : ""));
    return true;
  }

  /* 注册真方块：2.4 自定义贴图（顶/侧/底三面），原生物品形态 + 原生掉落表 */

  /* 2.5.6：引擎 __atlasAdd 在运行期把图集扩容（1024→2048）并整体替换 atlas.sprites，
     但区块 worker 池（game.pool.sprites + 已 postMessage 给 worker 的克隆）和
     renderer.cachedWorld 仍持有按旧尺寸归一化的 UV 快照 —— 之后所有方块采样整体错位，
     表现为「大量方块/物品纹理消失或乱掉」。
     所以：只要图集已经被任何消费者拿到，就绝不再调 registerTexture(s)，
     装配台退回锻造台贴图（下面的 customTex=false 分支），原版纹理一个都不动。 */
  var texMode = "未注册";
  function atlasConsumed() {
    try {
      var g = window.__game;
      if (!g) return false;                                  /* 引擎还没起：此时注册只进 Qf，图集建好会带上 */
      var a = g.atlas;
      if (a && a.pixels && a.size && a.placed && a.placed.length) return true;
      if (g.inWorld || g.pool) return true;                  /* worker 池已持有 sprites 快照 */
      var r = g.renderer;
      if (r && (r.cachedWorld || r.cachedItems || r.cachedHand)) return true;
      return false;
    } catch (e) { return true; }
  }

  function registerTableTextures() {
    if (!API || typeof API.registerTexture !== "function") { texMode = "引擎无贴图接口"; return false; }
    if (atlasConsumed()) { texMode = "图集已消费→用锻造台贴图"; return false; }
    try {
      var batch = {};
      batch[TABLE_TEX.top] = artTexture(BLOCK_ARTS.gunmod_gun_table_top);
      batch[TABLE_TEX.side] = artTexture(BLOCK_ARTS.gunmod_gun_table_side);
      batch[TABLE_TEX.bottom] = artTexture(BLOCK_ARTS.gunmod_gun_table_bottom);
      var r = (typeof API.registerTextures === "function")
        ? API.registerTextures(batch)
        : (API.registerTexture(TABLE_TEX.top, batch[TABLE_TEX.top]) &&
           API.registerTexture(TABLE_TEX.side, batch[TABLE_TEX.side]) &&
           API.registerTexture(TABLE_TEX.bottom, batch[TABLE_TEX.bottom]));
      var ok = !!(r && (r.ok !== false));
      texMode = ok ? "自定义贴图" : ("注册失败→用锻造台贴图" + (r && r.why ? "（" + r.why + "）" : ""));
      return ok;
    } catch (e) { texMode = "注册异常→用锻造台贴图"; return false; }
  }

  function tableModel() {
    var faces = {
      up:    { tex: TABLE_TEX.top,    cull: "up" },
      down:  { tex: TABLE_TEX.bottom, cull: "down" },
      north: { tex: TABLE_TEX.side,   cull: "north" },
      south: { tex: TABLE_TEX.side,   cull: "south" },
      west:  { tex: TABLE_TEX.side,   cull: "west" },
      east:  { tex: TABLE_TEX.side,   cull: "east" }
    };
    return { model: { elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: faces }],
                      particle: TABLE_TEX.side } };
  }

  function registerStationBlock() {
    if (!API || typeof API.registerBlock !== "function") return false;
    if (!canUseBlock()) return false;      /* <2.3.0：运行期方块写不进世界，别碰状态表 */
    var customTex = registerTableTextures();
    var def = { hardness: 2.5, sound: "wood", tool: "axe" };
    if (canUseBlockItem()) {
      def.blastResistance = 8;
      if (canDropsSelf()) {
        def.drops = "self";                 /* 2.5：掉自己，引擎自动补物品形态 */
      } else {
        def.drops = [{ item: TABLE_BLOCK, count: 1 }];
        def.dropOn = "always";
      }
      if (canItemOptions()) {
        /* 2.5：物品定制在注册时一次写完，不用注册后再手改 */
        def.item = {
          name: "枪械装配台", creativeTab: "functional", maxStack: 16,
          lore: ["放在地上，右键批量装弹 / 潜行右键组装整枪"]
        };
      } else {
        def.item = true;                  /* 2.4：只有自动物品，名字等注册后修 */
      }
    }
    if (customTex) {
      def.texture = TABLE_TEX.top;
      def.model = tableModel;
    } else {
      /* 老引擎：沿用锻造台六面贴图 */
      var tex = {
        down: "smithing_table_bottom", up: "smithing_table_top",
        north: "smithing_table_front", south: "smithing_table_front",
        west: "smithing_table_side", east: "smithing_table_side"
      };
      var faces = {};
      ["down", "up", "north", "south", "west", "east"].forEach(function (k) {
        faces[k] = { tex: tex[k], cull: k };
      });
      def.model = function () {
        return { model: { elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: faces }],
                          particle: tex.north } };
      };
    }
    try {
      API.registerBlock(TABLE_BLOCK, def);
      if (!canItemOptions() && typeof API.getItem === "function") {
        /* 2.4 的自动物品没有定制入口，只能注册后改 */
        var it = API.getItem(TABLE_BLOCK);
        if (it) {
          it.name = "枪械装配台";
          it.maxStack = 16;
          try { it.creativeTab = "functional"; } catch (e) {}
          it.lore = ["放在地上，右键批量装弹 / 潜行右键组装整枪"];
        }
      }
      return true;
    } catch (e) { return false; }
  }

  /* 手持装配台右键：把方块放到目标面外侧 */
  function registerPlacement() {
    /* 2.5：it.block 无条件指向方块类，原生 placeBlock 直接能放，别再插手；
       2.4 自动物品放不下（item.block 是 def），才用手工钩子兜。 */
    if (canAutoPlace()) return;
    if (!API || typeof API.onItemUse !== "function" || !canUseBlock()) return;
    try {
      API.onItemUse(function (ctx) {
        if (!ctx || !ctx.item || ctx.item.id !== TABLE_ITEM) return;
        if (!modOn(ctx.level)) return;
        var p = ctx.player;
        var bx = ctx.block ? ctx.block.x : Math.floor(p.x);
        var by = ctx.block ? ctx.block.y : Math.floor(p.y) - 1;
        var bz = ctx.block ? ctx.block.z : Math.floor(p.z);
        var fx = 0, fy = 1, fz = 0;
        if (ctx.face && ctx.face.length === 3) { fx = ctx.face[0] | 0; fy = ctx.face[1] | 0; fz = ctx.face[2] | 0; }
        var x = bx + fx, y = by + fy, z = bz + fz;
        if (API.blockNameOf(API.getState(ctx.level, x, y, z)) !== "air") return;
        if (!invTake(p, TABLE_ITEM, 1)) return;
        if (!API.setBlock(ctx.level, x, y, z, TABLE_BLOCK)) { invGive(p, TABLE_ITEM, 1); return; }
        try { sound(ctx.level, "block.wood.place", p, 1, 0.9); } catch (e) {}
        ctx.consumed = true;
        return "success";
      });
    } catch (e) {}
  }

  function registerStationAll() {
    if (canUseBlock() && !apiAtLeast(2, 4) && !worldReady() && !stationDeferred) {
      stationDeferred = true;
      whenWorld(function () { registerStation(); registerPlacement(); });
      return;
    }
    registerStation();
    registerPlacement();
  }

  function registerStation() {
    var hasBlock = registerStationBlock();
    if (!API || typeof API.onBlockInteract !== "function") return;
    var use = function (ctx) {
      var player = ctx && ctx.player;
      if (!player || !modOn(ctx.level)) return undefined;
      if (!stationBusy(player)) return undefined;     // 手里没材料：不消费，原版该干嘛干嘛
      if (player.sneak || player.isSneaking || player.sneaking) assembleGun(player);
      else makeAmmoBulk(player);
      try { sound(ctx.level, "block.anvil.use", player, 0.8, 1.1); } catch (e) {}
      return "success";
    };
    try {
      if (hasBlock) API.onBlockInteract(TABLE_BLOCK, use);
      API.onBlockInteract(TABLE_BY_IRON, use);          // 老引擎/旧存档的退路
    } catch (e) {}
    /* 老引擎没有原生掉落表时才手工补返还；2.4 由 drops 处理，避免双份 */
    if (!canUseBlockItem() && hasBlock && typeof API.onBlockBroken === "function" && !brokenHooked) {
      brokenHooked = true;
      try {
        API.onBlockBroken(function (e) {
          if (!e) return;
          /* 2.3 的事件：state=新状态(破坏时为 0)、oldState=被破坏的方块状态 */
          var sid = API.getBlockStateId(TABLE_BLOCK);
          if (!(sid >= 0)) return;
          if (e.oldState !== sid && e.state !== sid) return;
          var pl = e.player || (window.__game && window.__game.player);
          if (pl) invGive(pl, TABLE_ITEM, 1);
        });
      } catch (e) {}
    }
  }

  /* ---------------- 弹药 HUD ---------------- */  /* ---------------- 弹药 HUD ---------------- */
  var HUD_ID = "gunmod.ammo";

  function registerHud(){                       /* 替换 1019-1046：去掉 g.screen */
    if (!API || typeof API.registerHud!=="function") return;
    try { API.registerHud({ id:HUD_ID, width:132, height:34, place:"bottom-right", margin:10, alpha:0.85,
      draw:function(c,info){ var w=(info&&info.w)||132,h=(info&&info.h)||34; c.clearRect(0,0,w,h);
        var g=window.__game; if(!uiReady(g)) return;             /* 不再 ||g.screen */
        var gun=GUNS[heldGunId(g)]; if(!gun) return;
        var n=g.player.gameMode==="creative"?"∞":String(countAmmo(g.player));
        c.fillStyle="rgba(8,14,11,.55)"; c.fillRect(0,0,w,h);
        c.strokeStyle="rgba(190,220,195,.35)"; c.lineWidth=1; c.strokeRect(.5,.5,w-1,h-1);
        c.fillStyle="#eaf5ef"; c.font="bold 12px system-ui,sans-serif"; c.fillText(gun.label||"枪械",8,14);
        c.fillStyle=n==="0"?"#ff6b6b":"#ffd75e"; c.font="bold 16px ui-monospace,monospace"; c.fillText(n,8,29);
        c.fillStyle="#9fb3a6"; c.font="11px system-ui,sans-serif"; c.fillText("发",w-18,29); } });
    } catch(e){}
  }

  function heldGunId(g) {
    try {
      var h = g.player.inventory.inHand("main");
      return h && h.item ? h.item.id : null;
    } catch (e) { return null; }
  }

  /* ---------------- /gun 命令 ---------------- */
  /* 玩家主动 /gun 领枪时顺手把本世界模组打开：否则枪到手但开火键仍不显示。
     只写当前世界与 game.mods.data.enabled，不动其它模组。 */
  function enableWorldMod() {
    try {
      var g = window.__game;
      if (g && g.mods && g.mods.data && g.mods.data.enabled) g.mods.data.enabled[MOD_ID] = true;
      if (g && g.level && g.level.enabledWorldMods) g.level.enabledWorldMods[MOD_ID] = true;
    } catch (e) {}
  }

  function registerCommand() {
    if (!API || typeof API.registerCommand !== "function") return;
    try {
      API.registerCommand("gun", function (args, ctx) {
        var a = String(args || "").trim().split(/\s+/);
        var me = ctx && ctx.player;
        var reply = (ctx && ctx.reply) || toast;
        var sub = a[0] || "";
        if (sub === "btn" || sub === "touch") { reply(JSON.stringify(touchStatus())); return; }
        var table = { pistol: "gunmod_pistol", rifle: "gunmod_rifle", shotgun: "gunmod_shotgun",
                      ammo: "gunmod_ammo", steel: "gunmod_steel", table: "gunmod_gun_table" };
        if (table[sub] && me) {
          enableWorldMod();
          var n = Math.max(1, Math.min(64, parseInt(a[1], 10) || (sub === "ammo" ? 32 : 1)));
          var got = invGive(me, table[sub], n);
          reply("已给予 " + table[sub] + " ×" + got.added +
                (got.leftover ? "（背包满，剩 " + got.leftover + " 未发放）" : ""));
          return;
        }
        reply("用法：/gun pistol|rifle|shotgun|ammo|steel|table [数量]");
      });
    } catch (e) {}
  }

  /* ---------------- 手机开火键 ----------------
   * 首选引擎官方拓展按键（__modAPI.registerTouchButton，v2026.12.12.27+）：
   *   · 位置/大小/透明度/显隐/键位都进原生「控制设置 → 拓展按键」，玩家可自己改
   *   · 只在游戏中且没开界面时显示，命中优先于原生摇杆/跳跃键
   *   · 电脑端不显示按钮，但可以给同一按键绑键盘码
   * 老引擎没有这个能力时，回退到直接扩展引擎原生 TouchControls。 */
  var BTN_ID = "gunmod.fire";
  var Btn = { mode: null, shown: null, el: null, tries: 0, warned: false, diag: null };
  var holdActive = false, diagAt = 0;

  function touchMode(g) {
    return !!(g && g.touch && g.input && g.input.touch);
  }

  function heldGun(g) {
    var p = g && g.player;
    var st = p && p.inventory && p.inventory.inHand("main");
    return st && st.item && GUNS[st.item.id] ? st.item.id : null;
  }

  function fireVisible(g) {
    return !!(g && g.inWorld && g.level && g.player && g.player.inventory &&
              heldGun(g) && modOn(g.level) && g.player.gameMode !== "spectator");
  }

  function ammoText(g) {
    if (!g || !g.player) return "";
    return g.player.gameMode === "creative" ? "∞" : String(countAmmo(g.player));
  }

  /* ---- 官方拓展按键 ---- */
  function registerOfficialButton(){
    var A = window.__modAPI;
    if (!A || typeof A.registerTouchButton!=="function") return false;
    try {
      A.registerTouchButton({ id:BTN_ID, label:"开火", type:"js",
        icon:{type:"text",value:"开火"}, pos:{nx:0.845,ny:0.47}, size:92, alpha:0.92,
        shape:"circle", mobileOnly:true, show:false,
        onDown:function(){ holdActive=true; fire(interactionOf()); },
        onUp:function(){ holdActive=false; } });
      Btn.mode="official"; return true;
    } catch(e){ return false; }
  }

  function officialDef(){                       /* 原 1146-1152 原样保留 */
    var A=window.__modAPI; if(!A||typeof A.touchButtons!=="function") return null;
    var L=A.touchButtons()||[]; for(var i=0;i<L.length;i++) if(L[i].id===BTN_ID) return L[i];
    return null;
  }

  function syncOfficial(){
    var A=window.__modAPI;
    if (!officialDef() && !registerOfficialButton()) return false;
    try { if (A && typeof A.setTouchButton==="function") A.setTouchButton(BTN_ID,{show:false}); } catch(e){}
    return true;
  }

  function touchUI(g){
    try { if (g.touch && typeof g.touch.layout==="function" && g.touch.layout().jump) return true; } catch(e){}
    try { return !!(window.matchMedia && window.matchMedia("(pointer:coarse)").matches); } catch(e){ return false; }
  }

  function uiReady(g){ return !!(g && g.inWorld && g.level && g.player && touchUI(g)); }

  function ensureSelfDom(){
    var el = document.getElementById("gunmod-fire-dom");
    if (el) return el;
    el = document.createElement("div"); el.id = "gunmod-fire-dom";
    el.style.cssText = "position:fixed;right:6%;top:44%;z-index:9;width:92px;height:92px;"+
      "border-radius:50%;display:none;align-items:center;justify-content:center;"+
      "box-sizing:border-box;border:2px solid rgba(226,244,234,.62);"+
      "background:rgba(10,20,16,.52);color:#eaf5ef;touch-action:none;"+
      "font:700 17px/1.05 system-ui,sans-serif;text-align:center;white-space:pre-line;"+
      "pointer-events:auto;user-select:none;-webkit-user-select:none";
    var sp = document.createElement("span"); el.appendChild(sp);
    var down = function(e){ if(!fireVisible(window.__game)) return;
      e.preventDefault(); e.stopPropagation(); holdActive = true; fire(interactionOf()); };
    var up = function(e){ if(holdActive){ e.preventDefault(); e.stopPropagation(); holdActive=false; } };
    ["pointerdown","touchstart"].forEach(function(k){ el.addEventListener(k,down,{passive:false}); });
    ["pointerup","pointercancel","touchend","touchcancel"].forEach(function(k){ el.addEventListener(k,up,{passive:false}); });
    (document.body||document.documentElement).appendChild(el);
    var d = document.createElement("div"); d.id="gunmod-diag-dom";
    d.style.cssText="position:fixed;left:4px;top:calc(4px + env(safe-area-inset-top));z-index:9;"+
      "font:11px/1.35 ui-monospace,monospace;color:#ffd75e;background:rgba(0,0,0,.55);"+
      "padding:2px 5px;pointer-events:none;white-space:pre;max-width:96vw";
    (document.body||document.documentElement).appendChild(d); Btn.diag=d;
    return el;
  }

  function syncSelf(g){
    var el = ensureSelfDom(), on = uiReady(g) && fireVisible(g);
    el.style.display = on ? "flex" : "none";
    var inUi = !!(g && g.screen);          /* 界面态只弱化显示，不隐藏 */
    el.style.opacity = inUi ? "0.4" : "1";
    el.style.pointerEvents = inUi ? "none" : "auto";
    if (inUi || !on) holdActive = false;
    Btn.el=el; Btn.shown=on;
    if (!on) return;
    var sp = el.firstChild, ammo = ammoText(g), txt = "开火\n"+ammo;
    if (sp){ if (sp.textContent!==txt) sp.textContent=txt;
             sp.style.color = ammo==="0" ? "#ff6b6b" : "#eaf5ef"; }
  }

  /* 按钮上的文字由我们自己刷：显示「开火 + 剩余弹药」，不改玩家布局。 */
  function syncButtonFace(g) {
    if (Btn.mode !== "official" || !fireVisible(g)) return;
    var el = (Btn.el && Btn.el.isConnected) ? Btn.el
      : document.querySelector('#fy-te-layer .fy-te[data-id="' + BTN_ID + '"]');
    Btn.el = el;
    var sp = el && el.firstChild;
    if (!sp || sp.tagName !== "SPAN") return;
    var ammo = ammoText(g);
    var txt = "开火\n" + ammo;
    if (sp.textContent !== txt) sp.textContent = txt;
    /* 用 !important 盖住引擎每次重绘写回的字号，避免两行文字被撑爆。 */
    sp.style.setProperty("white-space", "pre-line", "important");
    sp.style.setProperty("text-align", "center", "important");
    sp.style.setProperty("line-height", "1.05", "important");
    sp.style.setProperty("font-size", "17px", "important");
    sp.style.setProperty("color", ammo === "0" ? "#ff6b6b" : "#eaf5ef", "important");
  }

  /* ---- 老引擎回退：直接扩展原生 TouchControls ---- */
  function fireDown(g) {
    var f = g && g.touch && g.touch.fingers;
    if (!f) return false;
    if (typeof f.values === "function") {
      var it = f.values(), v;
      while (!(v = it.next()).done) if (v.value && v.value.role === "gunmodFire") return true;
      return false;
    }
    for (var i = 0; i < f.length; i++) if (f[i].role === "gunmodFire") return true;
    return false;
  }

  function installTouchControls(g) {
    var t = g && g.touch;
    if (!t || typeof t.layout !== "function") return false;
    if (t.__gunmodTouch) return true;
    t.__gunmodTouch = true;

    var oldLayout = t.layout;
    t.layout = function () {
      var L = oldLayout.call(this);
      /* 以跳跃键为锚点，按引擎 GUI 单位缩放；不写死屏幕像素，避开安全区和缩放差异。 */
      if (L && L.jump && isFinite(L.jump.x) && L.jump.w > 0) {
        var w = L.jump.w * 1.12, h = L.jump.h * 1.12;
        L.gunmodFire = {
          x: L.jump.x - w - L.jump.w * 0.35,
          y: L.jump.y + (L.jump.h - h) * 0.5,
          w: w, h: h
        };
      }
      return L;
    };

    var oldStart = t.start;
    t.start = function (id, x, y, time) {
      var r = this, g0 = r.host;
      if (fireVisible(g0)) {
        var b = r.layout().gunmodFire;
        if (b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
          /* 先让原引擎创建完整 finger（新版使用 Map，旧版使用数组），再改成独立角色。
           * 自定义角色不会进入瞄准、长按挖掘/放置或松手点击分支。 */
          oldStart.call(this, id, x, y, time);
          var f = null;
          if (r.fingers && typeof r.fingers.get === "function") f = r.fingers.get(id);
          else if (r.fingers) {
            for (var i = 0; i < r.fingers.length; i++) if (r.fingers[i].id === id) { f = r.fingers[i]; break; }
          }
          if (f) {
            f.role = "gunmodFire";
            f.holding = "";
            f.moved = true;
            holdActive = true;
            fire(interactionOf());
          }
          return;
        }
      }
      return oldStart.call(this, id, x, y, time);
    };

    var oldFrame = t.frame;
    if (typeof oldFrame === "function") {
      t.frame = function (time) {
        oldFrame.call(this, time);
        /* 跟随真实游戏帧而不是仅依赖定时器，后台节流时仍能保持设定射速。 */
        touchLoop();
      };
    }

    var oldRender = t.render;
    t.render = function (gui) {
      oldRender.call(this, gui);
      var g0 = this.host;
      if (!fireVisible(g0)) return;
      var b = this.layout().gunmodFire;
      if (!b) return;
      var pressed = fireDown(g0);
      gui.nineSlice(pressed ? "button_highlighted" : "button",
                    b.x, b.y, b.x + b.w, b.y + b.h, 3);
      var cx = b.x + b.w / 2;
      gui.centered("开火", cx, b.y + b.h * 0.28, 16777215, true);
      var ammo = g0.player.gameMode === "creative" ? "∞" : String(countAmmo(g0.player));
      gui.centered(ammo + " 发", cx, b.y + b.h * 0.60, ammo === "0" ? 16733525 : 16777215, true);
    };
      return !!(t.layout && t.layout().gunmodFire);
  }

  /* 一键自检：/gun btn 或 window.__gunmod.touchDebug()，手机上也能把结果发出来 */
  function touchStatus(){                       /* 常态快照，命令/角标共用，不改变状态 */
    var g=window.__game, A=window.__modAPI, el=Btn.el||document.getElementById("gunmod-fire-dom");
    var st=null; try{ st=window.__fyTouchExt&&window.__fyTouchExt.status(); }catch(e){}
    var o={ 引擎:(A&&A.version)||"?", 路:Btn.mode||"无", 自绘:el?(getComputedStyle(el).display||"?"):"无DOM",
      弹夹:el&&el.firstChild?el.firstChild.textContent:"-", 手持:heldGun(g)||"空手",
      模组:modOn(g&&g.level)?"开":"关", 原生锚点:touchUI(g)?"有":"无",
      触屏:st?String(st.hasTouch):(g&&g.input&&g.input.touch?"有":"无"),
      屏:g&&g.screen?"开":"无", 隐:document.hidden?"是":"否",
      saved:st?st.saved:-1, 注册:Math.round(launch.itemsAt||0)+"ms", 进世界:Math.round(launch.worldAt||0)+"ms" };
    return o;
  }

  function diagLine(){
    var o=touchStatus(), d=Btn.diag||document.getElementById("gunmod-diag-dom");
    if(!d) return;
    var s="键="+o.自绘+" 弹夹="+String(o.弹夹).replace(/\n/g,"/")+" 手持="+o.手持+
          " 模组="+o.模组+" 锚="+o.原生锚点+" 触="+o.触屏+" 屏="+o.屏+" 隐="+o.隐+" saved="+o.saved;
    if(d.textContent!==s) d.textContent=s;
    try{ document.body.dataset.gunmodDiag=s; }catch(e){}
  }

  /* 统一循环：负责按键注册/显隐、按住连发和按钮文字，不依赖任何私有引擎字段。 */
  function touchLoop(){                          /* 替换 1299-1337，保留 native 回退分支原样 */
    if (__GEN__ !== window.__gunmodGen) return;  /* 旧实例被新版本顶掉后不再干活 */
    try{ if(game&&game.inWorld&&!launch.worldAt) launch.worldAt=performance.now(); }catch(e){}
    var g=window.__game; if(!g) return;
    if(Btn.mode==="native"){
      var r0=null; try{ r0=g.touch&&g.touch.layout?g.touch.layout().gunmodFire:null; }catch(e){}
      if(!r0) Btn.mode=null;
    }
    if(!Btn.mode){
      var cap=!!(window.__modAPI&&window.__modAPI.capabilities&&window.__modAPI.capabilities.touchButtons);
      if(cap&&registerOfficialButton()){ /* official */ }
      else if(cap){ Btn.tries=(Btn.tries||0)+1;
        if(Btn.tries>60&&g.touch&&typeof g.touch.layout==="function"&&installTouchControls(g)) Btn.mode="native"; }
      else if(g.touch&&typeof g.touch.layout==="function"&&installTouchControls(g)) Btn.mode="native";
    }
    if(!Btn.warned&&heldGun(g)&&!modOn(g.level)){ Btn.warned=true;
      try{ if(API&&typeof API.toast==="function") API.toast("枪械模组：世界未启用「枪械」",3200); }catch(e){} }
    if(Btn.mode==="official") syncOfficial();
    else if(Btn.mode==="native") holdActive=fireVisible(g)&&fireDown(g);
    syncSelf(g);                                 /* 无论哪条路，自绘层独立工作 */
    if(performance.now()-diagAt>200){ diagAt=performance.now(); diagLine(); }
    if(holdActive) fire(interactionOf());
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    API = window.__modAPI;
    game = window.__game;
    try { if (game && game.inWorld && !launch.worldAt) launch.worldAt = performance.now(); } catch (e) {}
    /* 物品必须最早注册：世界读档时 er() 对未知 id 直接返回 null，
       如果读档早于 defItem，背包里的枪会被静默丢掉且下次存档永久消失。 */
    if (API && API.defItem) {
      try { registerItems(); } catch (e) {}
    }
    if (!API || !API.defItem || !game) { setTimeout(boot, 16); return; }
    try {
      if (!window.__gunmodRegistered) {
        registerItems();
        guardRecipeBook();
        registerRecipes();
        registerSmelting();
        registerKnockback();
        registerHold();
        registerStationAll();
        registerHud();
        registerCommand();
        registerModule();
        window.__gunmodRegistered = true;
      }
    } catch (e) {
      console.warn("[gunmod] 注册失败：", e && e.message);
      setTimeout(boot, 500);
      return;
    }
    guardRecipeBook();
    try { fixRecipeBook(); } catch (e) {}
    var badRecipes = validateRecipes();
    if (badRecipes && badRecipes.length) {
      try { console.warn("[gunmod] 配方体检有问题：", badRecipes); } catch (e) {}
    }
    window.__gunmod = {
      validateRecipes: validateRecipes,
      recipeIssues: badRecipes || [],
      fire: fire, entityHit: entityHit, blockHitDist: blockHitDist,
      attach: attach, interactionOf: interactionOf, countAmmo: countAmmo,
      touchMode: function () { return Btn.mode; },
      touchDebug: touchStatus,
      touchVisible: function () { return fireVisible(window.__game); },
      touchDown: function () { return holdActive; },
      touchButton: function () {
        if (Btn.mode !== "official" || !window.__modAPI.touchButtons) return null;
        var list = window.__modAPI.touchButtons() || [];
        for (var i = 0; i < list.length; i++) if (list[i].id === BTN_ID) return list[i];
        return null;
      },
      tick: function () { touchLoop(); },      // 供自动化测试逐帧驱动
      touchRect: function () {                 // 老引擎回退时的原生按钮矩形
        var g = window.__game;
        return g && g.touch && g.touch.layout ? g.touch.layout().gunmodFire || null : null;
      },
      guns: GUNS, version: MOD_VERSION, launch: launch
    };

    /* 如果这次确实比存档晚，明确告诉玩家枪为什么没了，而不是默默消失 */
    try {
      if (!launch.warned && launch.worldAt && launch.itemsAt > launch.worldAt) {
        launch.warned = true;
        if (typeof API.toast === "function") {
          API.toast("枪械模组比存档晚加载：背包里的模组物品可能已被引擎丢弃，可用 /gun 补领", 4500);
        }
      }
    } catch (e) {}

    var __loopTimer = setInterval(function () {
      if (__GEN__ !== window.__gunmodGen) { try { clearInterval(__loopTimer); } catch (e) {} return; }
      touchLoop();
    }, 50);
    var tries = 0;
    (function waitGame() {
      game = window.__game;
      if (game && game.itemTextures) registerTextures();
      attach(interactionOf());
      /* 换世界后老引擎会把运行期方块丢掉，这里补注册一次 */
      if (canUseBlock() && !apiAtLeast(2, 4) && worldReady() &&
          typeof API.getBlockStateId === "function" && API.getBlockStateId(TABLE_BLOCK) < 0) {
        try { registerStationBlock(); } catch (e) {}
      }
      if (++tries < 400) setTimeout(waitGame, 300);     // 约 2 分钟，覆盖进世界/重生
    })();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
