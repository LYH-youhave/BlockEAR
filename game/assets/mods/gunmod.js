(function () {
"use strict";
if (window.__gunmodLoaded) return;
window.__gunmodLoaded = true;
var MOD_ID = "gunmod";
var MOD_VERSION = "2.2.1";
var RAD = Math.PI / 180;
var API = null;
var game = null;
var GUNS = {
gunmod_pistol: {
label: "手枪", dmg: 6, cd: 420, range: 32, pellets: 1, spread: 1.2,
sound: "entity.arrow.shoot", pitch: 1.30, tracer: "minecraft:crit"
},
gunmod_rifle: {
label: "步枪", dmg: 4, cd: 140, range: 48, pellets: 1, spread: 2.4,
sound: "entity.arrow.shoot", pitch: 1.00, tracer: "minecraft:crit"
},
gunmod_shotgun: {
label: "霰弹枪", dmg: 2.2, cd: 900, range: 18, pellets: 8, spread: 7.0,
sound: "item.crossbow.shoot", pitch: 0.80, tracer: "minecraft:smoke"
}
};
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
function registerItems() {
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
API.defItem({
id: "gunmod_shotgun", name: "霰弹枪", maxStack: 1, creativeTab: "combat",
texture: MOD_ID + "_shotgun", requiredMod: MOD_ID,
lore: ["8 发弹丸 × 2.2 · 射程 18 · 近战利器"]
});
}
function registerRecipes() {
if (!API || typeof API.registerRecipe !== "function") return;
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
pattern: ["SS", "SS", "TT"], key: { S: "gunmod_steel", T: "stick" } }
];
for (var i = 0; i < R.length; i++) {
var r = R[i];
try {
API.registerRecipe({
id: r.id, result: r.result, count: r.count,
pattern: r.pattern, key: r.key, ingredients: r.ingredients,
requiredMod: MOD_ID
});
} catch (e) {  }
}
}
function registerTextures() {
if (!game || !game.itemTextures) return;
Object.keys(ARTS).forEach(function (key) {
if (typeof game.itemTextures[key] === "function") return;
var tex = artTexture(ARTS[key]);
game.itemTextures[key] = function () { return tex; };
});
}
function modOn(level) {
return !!(level && level.enabledWorldMods && level.enabledWorldMods[MOD_ID]);
}
function sound(level, name, player, vol, pitch) {
try { level.sound.play(name, player.x, player.y, player.z, vol, pitch); } catch (e) {}
}
function particle(level, name, x, y, z, n) {
if (typeof level.addParticle !== "function") return;
for (var i = 0; i < (n || 1); i++) {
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
function invCount(player, id) {
var inv = player.inventory, n = 0;
if (!inv || !inv.main) return 0;
for (var i = 0; i < inv.main.length; i++) {
var st = inv.main[i];
if (st && st.item && st.item.id === id) n += st.count | 0;
}
return n;
}
function takeId(player, id, need) {
var inv = player.inventory;
if (!inv || !inv.main) return need <= 0;
if (invCount(player, id) < need) return false;
var left = need;
for (var i = 0; i < inv.main.length && left > 0; i++) {
var st = inv.main[i];
if (!st || !st.item || st.item.id !== id) continue;
var take = Math.min(left, st.count);
st.count -= take; left -= take;
if (st.count <= 0) inv.main[i] = null;
}
inv.version++;
return true;
}
function giveId(player, id, n) {
var def = API.itemDefs.get(id);
if (!def) return false;
var inv = player.inventory;
try {
for (var k = 0; k < (n || 1); k++) inv.add(new API.Stack(def, 1));
inv.version++;
return true;
} catch (e) { return false; }
}
function toast(text) {
try {
if (typeof window.__fyToast === "function") { window.__fyToast(text, 1600); return; }
if (game && game.hud && typeof game.hud.toast === "function") { game.hud.toast(text); return; }
} catch (e) {}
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
function entityHit(level, player, ox, oy, oz, d, max) {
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
function hurtEntity(level, player, ent, dmg) {
try {
if (typeof player.attackStrengthDelay === "function") {
player.attackStrengthTicker = player.attackStrengthDelay();
} else {
player.attackStrengthTicker = 100;
}
ent.invulnerableTime = 0;
ent.hurtTime = 0;
ent.lastHurt = 0;
} catch (e) {}
try {
var hp = ent.health;
API.mvt(level, player, ent, null, { damage: dmg });
if (typeof ent.health === "number" && ent.health === hp && ent.hurt) {
ent.hurt(dmg, "player", player);
}
} catch (e) {
try { ent.hurt(dmg, "player", player); } catch (e2) {}
}
}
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
if (player.gameMode !== "creative" && !takeAmmo(player, 1)) return true;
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
hurtEntity(level, player, hits[h].ent, hits[h].dmg);
sound(level, "entity.arrow.hit_player", hits[h].ent, 0.4, 1.4);
}
try { player.swing(); } catch (e) {}
return true;
}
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
var TABLE_BLOCK = "iron_block";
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
takeId(player, "gunmod_steel", p.steel);
takeId(player, "stick", p.stick);
giveId(player, p.id, 1);
toast("装配完成：" + p.name);
return true;
}
}
toast("材料不够：手枪 5 钢 + 1 木棍，步枪 6 钢 + 1 木棍，霰弹枪 4 钢 + 2 木棍");
return false;
}
function makeAmmoBulk(player) {
var pairs = Math.min(invCount(player, "gunmod_steel"), invCount(player, "gunpowder"), 9);
if (pairs <= 0) {
toast("装配台：需要 枪钢 + 火药 各 1 份换 8 发子弹（潜行右键组装整枪）");
return false;
}
takeId(player, "gunmod_steel", pairs);
takeId(player, "gunpowder", pairs);
giveId(player, "gunmod_ammo", pairs * 8);
toast("装弹完成：" + pairs + " 份 → " + (pairs * 8) + " 发子弹");
return true;
}
function registerStation() {
if (!API || typeof API.onBlockInteract !== "function") return;
try {
API.onBlockInteract(TABLE_BLOCK, function (ctx) {
var player = ctx && ctx.player;
if (!player || !modOn(ctx.level)) return undefined;
if (!stationBusy(player)) return undefined;     // 手里没材料：不消费，原版该干嘛干嘛
if (player.sneak || player.isSneaking || player.sneaking) assembleGun(player);
else makeAmmoBulk(player);
try { sound(ctx.level, "block.anvil.use", player, 0.8, 1.1); } catch (e) {}
return "success";
});
} catch (e) {}
}
var HUD_ID = "gunmod.ammo";
function registerHud() {
if (!API || typeof API.registerHud !== "function") return;
try {
API.registerHud({
id: HUD_ID, width: 132, height: 34, place: "bottom-right", margin: 10, alpha: 0.85,
draw: function (c, info) {
var w = (info && info.w) || 132, h = (info && info.h) || 34;
c.clearRect(0, 0, w, h);
var g = window.__game;
if (!g || !g.player || g.screen) return;                 // 开了界面就不画
var gun = GUNS[heldGunId(g)];
if (!gun) return;
var n = g.player.gameMode === "creative" ? "∞" : String(countAmmo(g.player));
c.fillStyle = "rgba(8,14,11,.55)";
c.fillRect(0, 0, w, h);
c.strokeStyle = "rgba(190,220,195,.35)"; c.lineWidth = 1;
c.strokeRect(0.5, 0.5, w - 1, h - 1);
c.fillStyle = "#eaf5ef"; c.font = "bold 12px system-ui,sans-serif";
c.fillText(gun.label || "枪械", 8, 14);
c.fillStyle = n === "0" ? "#ff6b6b" : "#ffd75e";
c.font = "bold 16px ui-monospace,monospace";
c.fillText(n, 8, 29);
c.fillStyle = "#9fb3a6"; c.font = "11px system-ui,sans-serif";
c.fillText("发", w - 18, 29);
}
});
} catch (e) {}
}
function heldGunId(g) {
try {
var h = g.player.inventory.inHand("main");
return h && h.item ? h.item.id : null;
} catch (e) { return null; }
}
function registerCommand() {
if (!API || typeof API.registerCommand !== "function") return;
try {
API.registerCommand("gun", function (args, ctx) {
var a = String(args || "").trim().split(/\s+/);
var me = ctx && ctx.player;
var reply = (ctx && ctx.reply) || toast;
var sub = a[0] || "";
var table = { pistol: "gunmod_pistol", rifle: "gunmod_rifle", shotgun: "gunmod_shotgun",
ammo: "gunmod_ammo", steel: "gunmod_steel" };
if (table[sub] && me) {
var n = Math.max(1, Math.min(64, parseInt(a[1], 10) || (sub === "ammo" ? 32 : 1)));
giveId(me, table[sub], n);
reply("已给予 " + table[sub] + " ×" + n);
return;
}
reply("用法：/gun pistol|rifle|shotgun|ammo|steel [数量]");
});
} catch (e) {}
}
var BTN_ID = "gunmod.fire";
var Btn = { mode: null, shown: null, el: null };
var holdActive = false;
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
function registerOfficialButton(show) {
var A = window.__modAPI;
if (!A || typeof A.registerTouchButton !== "function") return false;
try {
A.registerTouchButton({
id: BTN_ID,
label: "开火",
type: "js",                       // 只跑回调，不模拟任何键盘/鼠标按键
icon: { type: "text", value: "开火" },
pos: { nx: 0.845, ny: 0.47 },     // 右侧中部，避开摇杆、跳跃、潜行、快捷栏
size: 92,
alpha: 0.92,
shape: "circle",
mobileOnly: true,
show: !!show,
onDown: function () { holdActive = true; fire(interactionOf()); },
onUp: function () { holdActive = false; }
});
Btn.mode = "official";
return true;
} catch (e) {
return false;                        // 拓展按键模块还没加载，下次再试
}
}
function syncOfficial(g) {
var want = fireVisible(g);
if (want === Btn.shown && Btn.mode === "official") return true;
Btn.shown = want;
return registerOfficialButton(want);
}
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
sp.style.setProperty("white-space", "pre-line", "important");
sp.style.setProperty("text-align", "center", "important");
sp.style.setProperty("line-height", "1.05", "important");
sp.style.setProperty("font-size", "17px", "important");
sp.style.setProperty("color", ammo === "0" ? "#ff6b6b" : "#eaf5ef", "important");
}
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
if (!t || t.__gunmodTouch || typeof t.layout !== "function") return;
t.__gunmodTouch = true;
var oldLayout = t.layout;
t.layout = function () {
var L = oldLayout.call(this);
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
}
function touchLoop() {
var g = window.__game;
if (!g) return;
if (!Btn.mode) {
if (window.__modAPI && window.__modAPI.capabilities &&
window.__modAPI.capabilities.touchButtons && registerOfficialButton(false)) {
} else if (g.touch && typeof g.touch.layout === "function") {
installTouchControls(g);
Btn.mode = "native";
}
}
if (Btn.mode === "official") {
syncOfficial(g);
syncButtonFace(g);
} else if (Btn.mode === "native") {
holdActive = fireVisible(g) && fireDown(g);
}
if (holdActive) fire(interactionOf());
}
function boot() {
API = window.__modAPI;
game = window.__game;
if (!API || !API.defItem || !game) { setTimeout(boot, 300); return; }
try {
if (!window.__gunmodRegistered) {
registerItems();
registerRecipes();
registerStation();
registerHud();
registerCommand();
window.__gunmodRegistered = true;
}
} catch (e) {
console.warn("[gunmod] 注册失败：", e && e.message);
setTimeout(boot, 500);
return;
}
window.__gunmod = {
fire: fire, entityHit: entityHit, blockHitDist: blockHitDist,
attach: attach, interactionOf: interactionOf, countAmmo: countAmmo,
touchMode: function () { return Btn.mode; },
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
guns: GUNS, version: MOD_VERSION
};
setInterval(touchLoop, 50);
var tries = 0;
(function waitGame() {
game = window.__game;
if (game && game.itemTextures) registerTextures();
attach(interactionOf());
if (++tries < 400) setTimeout(waitGame, 300);     // 约 2 分钟，覆盖进世界/重生
})();
}
if (document.readyState === "loading") {
document.addEventListener("DOMContentLoaded", boot);
} else {
boot();
}
})();
