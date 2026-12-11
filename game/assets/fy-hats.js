/* fy-hats.js — 方域纪元 · 帽子装饰（原创 3D 穿戴 + 联机互见）
 * ------------------------------------------------------------------
 * 11 顶帽子的款式、几何、配色、纹理与 16×16 图标全部为本作原创设计：
 *   苔岩兜帽 / 紫檀礼冠 / 晶目护额 / 绒雪角帽 / 星穹罗盘 / 晶轨环 / 界碑之冠 /
 *   潮汐贝冠 / 赤焰角盔 / 星纱兜帽 / 苔晶花环
 * 每顶由多个错落盒子拼成不规则造型，全部落在头顶 y ≤ -8 之上，
 * 帽檐最多压到 -7.8，绝不向下盖住脸；贴图按盒子逐面程序化绘制，
 * 配色统一取自本作品牌色板（方块绿 / 暮金 / 暮紫 / 雪晶蓝 / 雪晶白 / 苔岩褐）。
 *
 * 引擎的玩家模型支持任意子部件，这里把一个 tt 部件挂到 head 骨骼下，
 * 每顶帽子自带一张 64×64 自绘贴图（按本引擎 UV 布局展开）。
 *
 * 联机：不新增协议。合成皮肤时只往 64×64 皮肤的空闲像素（56,16）写 3+1 字节标记，
 * 随既有 ee.SkinData / ft.SkinData 广播出去；对方解出标记后画同一套 3D 模型。
 * 帽子所属权仍由服务端 /api/checkin/claim 发放、/api/cosmetics 下发。
 * 槽位 ID 保持稳定，存档中已拥有的帽子与七日签到奖励顺序不受影响。
 */
(function () {
  "use strict";
  var W = window, D = W.document;

  /* 与服务端帽子目录保持一致（内置兜底）；槽位 ID 固定，仅展示名为原创款式 */
  var CATALOG = [
    { id: "hat:straw", name: "苔岩兜帽" },
    { id: "hat:tophat", name: "紫檀礼冠" },
    { id: "hat:cap", name: "晶目护额" },
    { id: "hat:beanie", name: "绒雪角帽" },
    { id: "hat:witch", name: "星穹罗盘" },
    { id: "hat:halo", name: "晶轨环" },
    { id: "hat:crown", name: "界碑之冠" },
    { id: "hat:tide",  name: "潮汐贝冠" },
    { id: "hat:ember", name: "赤焰角盔" },
    { id: "hat:veil",  name: "星纱兜帽" },
    { id: "hat:bloom", name: "苔晶花环" }
  ];

  var KEY = "fy.hat.v1";
  /* 皮肤右上角在原版 64×64 布局里没有用到（右臂到 x=56 为止），拿 2 个像素当「戴了什么」的标记 */
  var MARK_X = 56, MARK_Y = 16, MAGIC = [0xF1, 0x48, 0x41];

  function clamp(v) { return v < 0 ? 0 : v > 255 ? 255 : v | 0; }
  function shortId(id) { return String(id || "").replace(/^hat:/, ""); }
  function fullId(id) { return id ? (String(id).indexOf(":") >= 0 ? String(id) : "hat:" + id) : null; }
  function codeOf(id) {
    var s = shortId(id);
    for (var i = 0; i < CATALOG.length; i++) if (CATALOG[i].id === "hat:" + s) return i + 1;
    return 0;
  }
  function idOfCode(c) { var it = CATALOG[c - 1]; return it ? shortId(it.id) : null; }

  /* ==================================================================
     一、原创新款式 3D 模型（方域纪元专属）
     ------------------------------------------------------------------
     11 顶款式：苔岩兜帽 / 紫檀礼冠 / 晶目护额 / 绒雪角帽 / 星穹罗盘 /
     晶轨环 / 界碑之冠 / 潮汐贝冠 / 赤焰角盔 / 星纱兜帽 / 苔晶花环。
     坐标：本引擎 y 轴向下，玩家头为 8×8×8（头顶 y=-8，下巴 y=0）。
     所有盒子最低点 ≤ -7.8（绝不遮脸），以多个错落盒子拼出不规则轮廓；
     每顶自带一张程序化逐面绘制的 64×64 贴图，配色取自本作品牌色板。
     ================================================================== */
  var FY_HATS_ARTISAN = "fangyu-handdrawn-v1";
  /* 原创新款式版本标记：供构建校验识别，同时暴露在 __fyHats.styles */
  var FY_HATS_STYLES = "fangyu-original-styles-v3";
  var PAL = {
    G: "#5BE3AC", Gl: "#9BF5D0", Gd: "#2F9E76",   /* 方块绿 */
    Y: "#E8C074", Yl: "#FFE7B0", Yd: "#A87B32",   /* 暮金 */
    P: "#8B6CE8", Pl: "#C4AEFF", Pd: "#4E3A8C",   /* 暮紫 */
    B: "#7CD8FF", Bd: "#2E5B8C", Bk: "#16283C",   /* 雪晶蓝 */
    W: "#F4F8FF", Wd: "#C9D8EC",                  /* 雪晶白 */
    K: "#1B2230", S: "#39445A",                   /* 炭黑 / 石板 */
    R: "#E0574F", Rd: "#9C2F2A",                  /* 朱红 */
    T: "#6B4A32", Tl: "#9A7050", Td: "#3E2A1C"   /* 苔岩褐 */
  };
  /* 程序化纹理小工具：全部按坐标实时计算 */
  function weave(i, j, k) { return ((i + j * (k || 2)) % 5) < 2; }
  function edge(i, j, fw, fh) { return i === 0 || j === 0 || i === fw - 1 || j === fh - 1; }
  function grid(i, j, n) { return (i % n === 0) || (j % n === 0); }
  function speck(i, j, a, b) { return ((i * 3 + j * 5 + a) % b) === 0; }

  /* 盒子：[x, y, z, w, h, d, inflate, paint(face,i,j,fw,fh)] */
  var HATS = {
    /* 1 · 苔岩兜帽 */
    straw: [{ name: "head", boxes: [
      [-6, -9.8, -6, 12, 2, 12, 0.1, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Td;
        if (edge(i, j, fw, fh)) return PAL.K;
        if (speck(i, j, 1, 7)) return PAL.Gd;
        return (i + j) % 3 ? PAL.T : PAL.Tl;
      }],
      [-5, -12.8, -5, 10, 3, 10, 0.25, function (f, i, j, fw, fh) {
        if (f === 'top') return PAL.Gd;
        if (f === 'bottom') return PAL.Td;
        if (speck(i, j, 2, 9)) return PAL.G;
        return weave(i, j) ? PAL.Tl : PAL.T;
      }],
      [-6.5, -12.5, -2.5, 2, 4, 5, 0, function (f, i, j) {
        if (f === 'bottom') return PAL.Td;
        return j === 0 ? PAL.K : ((i + j) % 3 ? PAL.Gd : PAL.G);
      }],
      [4.5, -12.5, -2.5, 2, 4, 5, 0, function (f, i, j) {
        if (f === 'bottom') return PAL.Td;
        return j === 0 ? PAL.K : ((i + j) % 3 ? PAL.Gd : PAL.G);
      }],
      [-4, -14.8, 3.5, 8, 3, 3, 0, function (f, i, j) {
        if (f === 'bottom') return PAL.Td;
        return weave(i, j) ? PAL.Tl : PAL.T;
      }],
      [-3.5, -11.5, -7.6, 7, 1, 2, 0, function (f, i, j, fw) {
        if (f === 'bottom') return PAL.Td;
        if (i === Math.floor(fw / 2)) return PAL.Y;
        return edge(i, j, fw, 1) ? PAL.K : PAL.Tl;
      }],
      [-1.5, -16.2, -1.5, 3, 2, 3, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [5.5, -11.8, -3, 1, 1.5, 2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }]
    ] }],
    /* 2 · 紫檀礼冠 */
    tophat: [{ name: "head", boxes: [
      [-7, -8.8, -7, 14, 1, 14, 0, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.K;
        if (edge(i, j, fw, fh)) return PAL.Y;
        return PAL.Pd;
      }],
      [-7, -9.8, -7, 2, 1, 2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [5, -9.8, -7, 2, 1, 2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [-7, -9.8, 5, 2, 1, 2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [5, -9.8, 5, 2, 1, 2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [-4, -15.5, -4, 8, 6, 8, 0, function (f, i, j, fw, fh) {
        if (f === 'top') return PAL.Pd;
        if (f === 'bottom') return PAL.K;
        if (i % 3 === 0) return PAL.Y;
        return j === 0 ? PAL.P : PAL.Pd;
      }],
      [-3, -17, -3, 6, 2, 6, 0, function (f, i, j, fw, fh) {
        if (f === 'top') return PAL.Yl;
        return edge(i, j, fw, fh) ? PAL.Yd : PAL.Y;
      }],
      [-2, -18, -2, 4, 1, 4, 0, function (f, i, j, fw, fh) {
        if (f !== 'top') return PAL.Pd;
        var m = Math.floor(fw / 2);
        return (Math.abs(i - m) <= 1 && Math.abs(j - m) <= 1) ? PAL.Pl : PAL.Yl;
      }],
      [-8.5, -11, -2, 2, 2, 4, 0, function (f, i, j) {
        return edge(i, j, 2, 4) ? PAL.Y : PAL.Pd;
      }],
      [6.5, -11.5, -2, 2, 2, 4, 0, function (f, i, j) {
        return edge(i, j, 2, 4) ? PAL.Y : PAL.Pd;
      }]
    ] }],
    /* 3 · 晶目护额 */
    cap: [{ name: "head", boxes: [
      [-4.5, -12, -4.5, 9, 3, 9, 0.15, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Bk;
        if (f === 'top') return PAL.B;
        if (edge(i, j, fw, fh)) return PAL.Bd;
        return grid(i, j, 3) ? PAL.Wd : PAL.B;
      }],
      [-4, -10.8, -8.5, 8, 1, 4, 0, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Bk;
        if (f === 'front') return PAL.Gd;
        return edge(i, j, fw, fh) ? PAL.Bd : PAL.B;
      }],
      [-2, -11.8, -9.6, 4, 2, 1, 0, function (f, i, j) {
        if (f === 'bottom') return PAL.Gd;
        return (i + j) % 2 ? PAL.Gl : PAL.G;
      }],
      [-6, -11.8, -1.5, 1.5, 2, 3, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [4.5, -11.8, -1.5, 1.5, 2, 3, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [-0.5, -14.5, -0.5, 1, 2, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : PAL.W;
      }],
      [-1.5, -16, -1.5, 3, 1.5, 3, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }]
    ] }],
    /* 4 · 绒雪角帽 */
    beanie: [{ name: "head", boxes: [
      [-4.5, -9.8, -4.5, 9, 2, 9, 0.1, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Bd;
        if (edge(i, j, fw, fh)) return PAL.Bd;
        return (i % 2) ? PAL.W : PAL.Wd;
      }],
      [-4.5, -12.8, -4.5, 9, 3, 9, 0.15, function (f, i, j, fw, fh) {
        if (f === 'top') return PAL.W;
        if (f === 'bottom') return PAL.Bd;
        if (speck(i, j, 3, 7)) return PAL.W;
        return ((i + 2 * j) % 4 < 2) ? PAL.B : PAL.Wd;
      }],
      [-2.5, -15, -2.5, 5, 2, 5, 0, function (f, i, j, fw, fh) {
        if (f === 'top') return PAL.W;
        return edge(i, j, fw, fh) ? PAL.B : PAL.Bd;
      }],
      [-5.5, -15.5, -2, 2, 2.5, 2, 0, function (f, i, j) {
        if (f === 'bottom') return PAL.Bd;
        return edge(i, j, 2, 2) ? PAL.W : PAL.B;
      }],
      [-6.5, -17.5, -1.5, 2, 2, 2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.W : PAL.B);
      }],
      [3.5, -15.5, -2, 2, 2.5, 2, 0, function (f, i, j) {
        if (f === 'bottom') return PAL.Bd;
        return edge(i, j, 2, 2) ? PAL.W : PAL.B;
      }],
      [4.5, -18, -1.5, 2, 2, 2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.W : PAL.B);
      }],
      [-1, -16, -1, 2, 2, 2, 0, function (f, i, j) {
        return f === 'top' ? PAL.W : ((i + j) % 2 ? PAL.W : PAL.Wd);
      }]
    ] }],
    /* 5 · 星穹罗盘 */
    witch: [{ name: "head", boxes: [
      [-6, -8.8, -6, 12, 1, 3, 0, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Pd;
        if (edge(i, j, fw, fh)) return PAL.Y;
        return speck(i, j, 2, 5) ? PAL.Pl : PAL.P;
      }],
      [-6, -8.8, 3, 12, 1, 3, 0, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Pd;
        if (edge(i, j, fw, fh)) return PAL.Y;
        return speck(i, j, 2, 5) ? PAL.Pl : PAL.P;
      }],
      [-6, -8.8, -3, 3, 1, 6, 0, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Pd;
        if (edge(i, j, fw, fh)) return PAL.Y;
        return speck(i, j, 2, 5) ? PAL.Pl : PAL.P;
      }],
      [3, -8.8, -3, 3, 1, 6, 0, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Pd;
        if (edge(i, j, fw, fh)) return PAL.Y;
        return speck(i, j, 2, 5) ? PAL.Pl : PAL.P;
      }],
      [-6.5, -10, -6.5, 2, 1.5, 2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [4.5, -10, -6.5, 2, 1.5, 2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [-6.5, -10, 4.5, 2, 1.5, 2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [4.5, -10, 4.5, 2, 1.5, 2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [-3.5, -12.5, -3.5, 7, 1.5, 7, 0, function (f, i, j, fw, fh) {
        if (f === 'top') return PAL.P;
        if (f === 'bottom') return PAL.Pd;
        return edge(i, j, fw, fh) ? PAL.Y : PAL.Pd;
      }],
      [3.13, -13.5, 0.86, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [0.86, -13.5, 3.13, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [-2.36, -13.5, 3.13, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [-4.63, -13.5, 0.86, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [-4.63, -13.5, -2.36, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [-2.36, -13.5, -4.63, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [0.86, -13.5, -4.63, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [3.13, -13.5, -2.36, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [-1.5, -14.5, -1.5, 3, 1.5, 3, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [3.46, -15.5, 3.46, 1, 1, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.W : PAL.Pl;
      }],
      [-4.46, -15.5, 3.46, 1, 1, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.W : PAL.Pl;
      }],
      [-4.46, -15.5, -4.46, 1, 1, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.W : PAL.Pl;
      }],
      [3.46, -15.5, -4.46, 1, 1, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.W : PAL.Pl;
      }]
    ] }],
    /* 6 · 晶轨环 */
    halo: [{ name: "head", boxes: [
      [3.25, -11.5, -0.75, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [2.08, -11.5, 2.08, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [-0.75, -11.5, 3.25, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [-3.58, -11.5, 2.08, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [-4.75, -11.5, -0.75, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [-3.58, -11.5, -3.58, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [-0.75, -11.5, -4.75, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [2.08, -11.5, -3.58, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [4.61, -12.8, 1.47, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [1.47, -12.8, 4.61, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [-2.97, -12.8, 4.61, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [-6.11, -12.8, 1.47, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [-6.11, -12.8, -2.97, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [-2.97, -12.8, -6.11, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [1.47, -12.8, -6.11, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [4.61, -12.8, -2.97, 1.5, 1.5, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [2.96, -13.8, 2.96, 1, 2, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.W : PAL.Yl;
      }],
      [-3.96, -13.8, 2.96, 1, 2, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.W : PAL.Yl;
      }],
      [-3.96, -13.8, -3.96, 1, 2, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.W : PAL.Yl;
      }],
      [2.96, -13.8, -3.96, 1, 2, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.W : PAL.Yl;
      }],
      [-1, -15, -1, 2, 2, 2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Pl : ((i + j) % 2 ? PAL.P : PAL.Pd);
      }],
      [1.27, -16.5, 1.27, 1, 1, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : PAL.G;
      }],
      [-2.27, -16.5, 1.27, 1, 1, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : PAL.G;
      }],
      [-2.27, -16.5, -2.27, 1, 1, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : PAL.G;
      }],
      [1.27, -16.5, -2.27, 1, 1, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : PAL.G;
      }]
    ] }],
    /* 7 · 界碑之冠 */
    crown: [{ name: "head", boxes: [
      [-5, -9.8, -5, 10, 2, 1, 0, function (f, i, j, fw) {
        if (f === 'top') return PAL.Yl;
        if (f === 'bottom') return PAL.Yd;
        return speck(i, j, 1, 4) ? PAL.Pl : (j === 0 ? PAL.Yl : PAL.Pd);
      }],
      [-5, -9.8, 4, 10, 2, 1, 0, function (f, i, j, fw) {
        if (f === 'top') return PAL.Yl;
        if (f === 'bottom') return PAL.Yd;
        return speck(i, j, 1, 4) ? PAL.Pl : (j === 0 ? PAL.Yl : PAL.Pd);
      }],
      [4, -9.8, -4, 1, 2, 8, 0, function (f, i, j, fw) {
        if (f === 'top') return PAL.Yl;
        if (f === 'bottom') return PAL.Yd;
        return speck(i, j, 1, 4) ? PAL.Pl : (j === 0 ? PAL.Yl : PAL.Pd);
      }],
      [-5, -9.8, -4, 1, 2, 8, 0, function (f, i, j, fw) {
        if (f === 'top') return PAL.Yl;
        if (f === 'bottom') return PAL.Yd;
        return speck(i, j, 1, 4) ? PAL.Pl : (j === 0 ? PAL.Yl : PAL.Pd);
      }],
      [-4.5, -12.5, -4.5, 1.5, 3, 1.5, 0, function (f, i, j) {
        if (f === 'top') return PAL.Yl;
        return edge(i, j, 2, 3) ? PAL.Yd : PAL.Y;
      }],
      [3, -11.5, -4.5, 1.5, 2, 1.5, 0, function (f, i, j) {
        if (f === 'top') return PAL.Yl;
        return edge(i, j, 2, 3) ? PAL.Yd : PAL.Y;
      }],
      [-4.5, -11.5, 3, 1.5, 2, 1.5, 0, function (f, i, j) {
        if (f === 'top') return PAL.Yl;
        return edge(i, j, 2, 3) ? PAL.Yd : PAL.Y;
      }],
      [3, -12.5, 3, 1.5, 3, 1.5, 0, function (f, i, j) {
        if (f === 'top') return PAL.Yl;
        return edge(i, j, 2, 3) ? PAL.Yd : PAL.Y;
      }],
      [-1.5, -14.5, -1.5, 3, 5, 3, 0, function (f, i, j) {
        if (f === 'top') return PAL.Gl;
        if (f === 'bottom') return PAL.Yd;
        return (i + j) % 3 ? PAL.G : PAL.Y;
      }],
      [-1, -17, -1, 2, 2, 2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [3.88, -12, 3.88, 1, 1, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.W : PAL.Pl;
      }],
      [-4.88, -12, 3.88, 1, 1, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.W : PAL.Pl;
      }],
      [-4.88, -12, -4.88, 1, 1, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.W : PAL.Pl;
      }],
      [3.88, -12, -4.88, 1, 1, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.W : PAL.Pl;
      }]
    ] }],
    /* 8 · 潮汐贝冠 */
    tide: [{ name: "head", boxes: [
      [-6, -9.8, -6, 12, 2, 12, 0.1, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Bk;
        if (edge(i, j, fw, fh)) return PAL.Bd;
        return grid(i, j, 3) ? PAL.B : PAL.Wd;
      }],
      [-4, -12.8, -4, 8, 3, 8, 0.2, function (f, i, j, fw, fh) {
        if (f === 'top') return PAL.W;
        if (f === 'bottom') return PAL.Bd;
        if (j === 0) return PAL.Wd;
        return (i % 3 === 1) ? PAL.Gl : PAL.B;
      }],
      [-4.5, -14.5, -1, 1.5, 3, 2, 0, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Bd;
        return edge(i, j, fw, fh) ? PAL.Bd : (grid(i, j, 2) ? PAL.Gl : PAL.B);
      }],
      [-2.5, -15.3, -1, 1.5, 4, 2, 0, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Bd;
        return edge(i, j, fw, fh) ? PAL.Bd : (grid(i, j, 2) ? PAL.Gl : PAL.B);
      }],
      [-0.75, -16, -1, 1.5, 4.5, 2, 0, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Bd;
        return edge(i, j, fw, fh) ? PAL.Bd : (grid(i, j, 2) ? PAL.Gl : PAL.B);
      }],
      [1, -15.3, -1, 1.5, 4, 2, 0, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Bd;
        return edge(i, j, fw, fh) ? PAL.Bd : (grid(i, j, 2) ? PAL.Gl : PAL.B);
      }],
      [3, -14.5, -1, 1.5, 3, 2, 0, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Bd;
        return edge(i, j, fw, fh) ? PAL.Bd : (grid(i, j, 2) ? PAL.Gl : PAL.B);
      }],
      [-6.5, -12, -1.5, 2, 2.5, 3, 0, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Bd;
        return edge(i, j, fw, fh) ? PAL.Bd : (grid(i, j, 2) ? PAL.Gl : PAL.B);
      }],
      [4.5, -12, -1.5, 2, 2.5, 3, 0, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Bd;
        return edge(i, j, fw, fh) ? PAL.Bd : (grid(i, j, 2) ? PAL.Gl : PAL.B);
      }],
      [-1.5, -12.5, -6.5, 3, 3, 1.5, 0, function (f, i, j) {
        return f === 'top' ? PAL.W : ((i + j) % 2 ? PAL.Wd : PAL.W);
      }],
      [-1, -18, -1, 2, 2, 2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }]
    ] }],
    /* 9 · 赤焰角盔 */
    ember: [{ name: "head", boxes: [
      [-6, -9.8, -6, 12, 2, 12, 0.1, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Rd;
        if (edge(i, j, fw, fh)) return PAL.Yd;
        return speck(i, j, 1, 4) ? PAL.R : PAL.K;
      }],
      [-4.5, -13, -4.5, 9, 3.5, 9, 0.2, function (f, i, j, fw, fh) {
        if (f === 'top') return PAL.Yd;
        if (f === 'bottom') return PAL.Rd;
        return grid(i, j, 3) ? PAL.R : (j < fh / 2 ? PAL.K : PAL.Rd);
      }],
      [-6.5, -14.5, -1.5, 2, 2.5, 2.5, 0, function (f, i, j) {
        if (f === 'bottom') return PAL.Rd;
        return edge(i, j, 2, 3) ? PAL.Y : PAL.R;
      }],
      [-7.5, -17, -1, 1.5, 2.5, 2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.R);
      }],
      [4.5, -14.5, -1.5, 2, 2.5, 2.5, 0, function (f, i, j) {
        if (f === 'bottom') return PAL.Rd;
        return edge(i, j, 2, 3) ? PAL.Y : PAL.R;
      }],
      [6, -17, -1, 1.5, 2.5, 2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.R);
      }],
      [-1, -12.5, -6.5, 2, 3, 1.5, 0, function (f, i, j, fw, fh) {
        if (f === 'top') return PAL.Yd;
        if (f === 'bottom') return PAL.Rd;
        return grid(i, j, 3) ? PAL.R : (j < fh / 2 ? PAL.K : PAL.Rd);
      }],
      [-1.5, -17, -1.5, 3, 3, 3, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.R : PAL.Yd);
      }]
    ] }],
    /* 10 · 星纱兜帽 */
    veil: [{ name: "head", boxes: [
      [-5.5, -9.8, -5.5, 11, 2, 11, 0.1, function (f, i, j, fw, fh) {
        if (f === 'top') return PAL.Pl;
        if (f === 'bottom') return PAL.Pd;
        if (edge(i, j, fw, fh)) return PAL.Pd;
        return speck(i, j, 2, 5) ? PAL.Pl : PAL.P;
      }],
      [-4.5, -13.2, -4.5, 9, 3.5, 9, 0.25, function (f, i, j, fw, fh) {
        if (f === 'top') return PAL.Pl;
        if (f === 'bottom') return PAL.Pd;
        if (edge(i, j, fw, fh)) return PAL.Pd;
        return speck(i, j, 2, 5) ? PAL.Pl : PAL.P;
      }],
      [-4, -11.5, 4.5, 8, 3, 2.5, 0, function (f, i, j) {
        if (f === 'bottom') return PAL.Pd;
        return weave(i, j) ? PAL.P : PAL.Pd;
      }],
      [-3, -11.5, 6.5, 6, 2.5, 1.5, 0, function (f, i, j) {
        if (f === 'bottom') return PAL.Pd;
        return weave(i, j) ? PAL.P : PAL.Pd;
      }],
      [-3.5, -11.5, -6.3, 7, 1, 1.2, 0, function (f, i, j) {
        return (i + j) % 2 ? PAL.Y : PAL.Pd;
      }],
      [-1.5, -16, -1.5, 3, 3, 3, 0, function (f, i, j, fw, fh) {
        if (f === 'top') return PAL.Pl;
        if (f === 'bottom') return PAL.Pd;
        if (edge(i, j, fw, fh)) return PAL.Pd;
        return speck(i, j, 2, 5) ? PAL.Pl : PAL.P;
      }],
      [3.08, -14.5, 3.08, 1.2, 1.2, 1.2, 0, function (f, i, j) {
        return f === 'top' ? PAL.W : ((i + j) % 2 ? PAL.Yl : PAL.Y);
      }],
      [-4.28, -14.5, 3.08, 1.2, 1.2, 1.2, 0, function (f, i, j) {
        return f === 'top' ? PAL.W : ((i + j) % 2 ? PAL.Yl : PAL.Y);
      }],
      [-4.28, -14.5, -4.28, 1.2, 1.2, 1.2, 0, function (f, i, j) {
        return f === 'top' ? PAL.W : ((i + j) % 2 ? PAL.Yl : PAL.Y);
      }],
      [3.08, -14.5, -4.28, 1.2, 1.2, 1.2, 0, function (f, i, j) {
        return f === 'top' ? PAL.W : ((i + j) % 2 ? PAL.Yl : PAL.Y);
      }]
    ] }],
    /* 11 · 苔晶花环 */
    bloom: [{ name: "head", boxes: [
      [3.8, -11, -0.8, 1.6, 1.6, 1.6, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [2.45, -11, 2.45, 1.6, 1.6, 1.6, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [-0.8, -11, 3.8, 1.6, 1.6, 1.6, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [-4.05, -11, 2.45, 1.6, 1.6, 1.6, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [-5.4, -11, -0.8, 1.6, 1.6, 1.6, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [-4.05, -11, -4.05, 1.6, 1.6, 1.6, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [-0.8, -11, -5.4, 1.6, 1.6, 1.6, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [2.45, -11, -4.05, 1.6, 1.6, 1.6, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [-1.5, -13.2, -6.5, 3, 2.5, 1.5, 0, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Pd;
        if (edge(i, j, fw, fh)) return PAL.Pl;
        return (i + j) % 3 ? PAL.P : PAL.Pl;
      }],
      [-1.5, -13.2, 5, 3, 2.5, 1.5, 0, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Pd;
        if (edge(i, j, fw, fh)) return PAL.Pl;
        return (i + j) % 3 ? PAL.P : PAL.Pl;
      }],
      [-6.5, -13.2, -1.5, 1.5, 2.5, 3, 0, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Pd;
        if (edge(i, j, fw, fh)) return PAL.Pl;
        return (i + j) % 3 ? PAL.P : PAL.Pl;
      }],
      [5, -13.2, -1.5, 1.5, 2.5, 3, 0, function (f, i, j, fw, fh) {
        if (f === 'bottom') return PAL.Pd;
        if (edge(i, j, fw, fh)) return PAL.Pl;
        return (i + j) % 3 ? PAL.P : PAL.Pl;
      }],
      [-0.75, -14.5, -6.8, 1.5, 1.5, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [-0.75, -14.5, 5.8, 1.5, 1.5, 1, 0, function (f, i, j) {
        return f === 'top' ? PAL.Yl : ((i + j) % 2 ? PAL.Y : PAL.Yd);
      }],
      [3.5, -12.2, 3.5, 1.2, 1.2, 1.2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [-4.7, -12.2, 3.5, 1.2, 1.2, 1.2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [-4.7, -12.2, -4.7, 1.2, 1.2, 1.2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }],
      [3.5, -12.2, -4.7, 1.2, 1.2, 1.2, 0, function (f, i, j) {
        return f === 'top' ? PAL.Gl : ((i + j) % 2 ? PAL.G : PAL.Gd);
      }]
    ] }]
  };

  /* ==================================================================
     二、把自绘盒子逐面展开到 64×64 贴图（按本引擎 UV 布局）
     ================================================================== */
  var ATLAS = {};   /* id -> {cubes:[{x,y,z,w,h,d,u,v,inflate}], b64, w,h} */
  function shade(c, k) {
    var n = parseInt(c.slice(1), 16);
    return "rgb(" + clamp(((n >> 16) & 255) * k) + "," + clamp(((n >> 8) & 255) * k) + "," + clamp((n & 255) * k) + ")";
  }
  function buildAtlas(id) {
    if (ATLAS[id]) return ATLAS[id];
    var def = HATS[id];
    if (!def) return null;
    var TW = 64, u = 0, v = 0, rowH = 0, places = [], parts = [];
    for (var p = 0; p < def.length; p++) {
      var boxes = def[p].boxes;
      for (var b = 0; b < boxes.length; b++) {
        var box = boxes[b], w = box[3], h = box[4], d = box[5];
        if (u + 2 * (w + d) > TW) { u = 0; v += rowH; rowH = 0; }
        places.push([box, u, v]);
        u += 2 * (w + d);
        if (d + h > rowH) rowH = d + h;
      }
    }
    var cv = D.createElement("canvas");
    cv.width = TW; cv.height = 64;
    var cx = cv.getContext("2d");
    cx.clearRect(0, 0, TW, 64);
    function face(box, f, x0, y0, fw, fh) {
      var fn = box[7];
      for (var j = 0; j < fh; j++) for (var i = 0; i < fw; i++) {
        var col = fn(f, i, j, fw, fh);
        if (!col) continue;
        cx.fillStyle = col;
        cx.fillRect(x0 + i, y0 + j, 1, 1);
      }
    }
    for (var k = 0; k < places.length; k++) {
      var it = places[k], bx = it[0], bu = it[1], bv = it[2];
      var w2 = bx[3], h2 = bx[4], d2 = bx[5];
      /* 引擎 I4e 的展开：top 在 u+d，bottom 在 u+d+w，四侧在下一行 */
      face(bx, "top", bu + d2, bv, w2, d2);
      face(bx, "bottom", bu + d2 + w2, bv, w2, d2);
      face(bx, "right", bu, bv + d2, d2, h2);
      face(bx, "front", bu + d2, bv + d2, w2, h2);
      face(bx, "left", bu + d2 + w2, bv + d2, d2, h2);
      face(bx, "back", bu + 2 * d2 + w2, bv + d2, w2, h2);
    }
    /* 转成 64×64 RGBA（透明像素 alpha=0，由 cutoff 丢弃） */
    var img = cx.getImageData(0, 0, TW, 64), data = img.data;
    for (var q = 0; q < data.length; q += 4) {
      if (!data[q + 3]) { data[q] = data[q + 1] = data[q + 2] = 0; }
    }
    var bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    var cubes = [];
    for (var c = 0; c < places.length; c++) {
      var bb = places[c][0];
      cubes.push({ x: bb[0], y: bb[1], z: bb[2], w: bb[3], h: bb[4], d: bb[5],
        u: places[c][1], v: places[c][2], inflate: bb[6] || 0 });
    }
    ATLAS[id] = { cubes: cubes, b64: b64(bytes), count: cubes.length };
    return ATLAS[id];
  }
  function b64(bytes) {
    var s = "";
    for (var k = 0; k < bytes.length; k += 8192)
      s += String.fromCharCode.apply(null, bytes.subarray(k, k + 8192));
    return W.btoa(s);
  }

  /* ==================================================================
     三、模型 / 贴图（引擎 tt 部件 + __skinLib 的 Ge 纹理）
     ================================================================== */
  var MODELS = {};      /* id -> {part, tex, cubes} */
  var TTC = null;       /* 引擎模型部件构造器 class tt */
  function game() { return W.__game; }
  function lib() { return W.__skinLib; }

  function ttCtor(g) {
    if (TTC) return TTC;
    try {
      var d = g && g.renderer && g.renderer.entities;
      var m = d && d.player;
      if (m && typeof m.translateAndRotate === "function" && typeof m.render === "function")
        TTC = m.constructor;
    } catch (e) { }
    return TTC;
  }

  function ensureModel(id) {
    if (MODELS[id] && MODELS[id].tex) return MODELS[id];
    var g = game(), L = lib();
    if (!g || !g.gl || !L) return null;
    var TT = ttCtor(g);
    if (!TT) return null;
    var a = buildAtlas(id);
    if (!a) return null;
    var key = "__fyhat_" + id, tex = null;
    try {
      L.ensure(g.gl);
      L.setCustomRemote(key, a.b64);
      tex = L.remoteTex(key);
    } catch (e) { tex = null; }
    if (!tex) return null;
    var part;
    try { part = new TT(a.cubes); } catch (e) { return null; }
    MODELS[id] = { part: part, tex: tex, cubes: a.count };
    return MODELS[id];
  }

  /* ==================================================================
     四、渲染挂接：在玩家模型画完后，按 head 骨骼补画帽子
     ================================================================== */
  var stack = [];        /* 当前正在画谁（支持骑乘等嵌套） */
  var stats = { draws: 0, models: 0, lastErr: "" };
  var renderInstalled = false;

  function hatOf(e) {
    if (!e) return null;
    var g = game();
    if (e.__skinPreviewIdx != null) return state.hat;
    if (g && (e === g.player || e.remote === false)) return state.hat;
    if (!e.uuid) return state.hat;
    return remoteHat(String(e.uuid).toLowerCase());
  }

  var remoteCache = {};   /* uuid -> {b64, hat} */
  function remoteHat(u) {
    var L = lib();
    if (!L) return null;
    var b;
    try { b = L.customRemote && L.customRemote.get(u); } catch (e) { b = null; }
    if (!b) return null;
    var c = remoteCache[u];
    if (c && c.b64 === b) return c.hat;
    var hat = decodeHat(b);
    remoteCache[u] = { b64: b, hat: hat };
    return hat;
  }
  function decodeHat(b64s) {
    try {
      var s = W.atob(b64s);
      if (s.length !== 16384) return null;
      var i = (MARK_Y * 64 + MARK_X) * 4;
      if ((s.charCodeAt(i) & 255) !== MAGIC[0] || s.charCodeAt(i + 1) !== MAGIC[1] ||
        s.charCodeAt(i + 2) !== MAGIC[2]) return null;
      return idOfCode(s.charCodeAt(i + 4) & 255);
    } catch (e) { return null; }
  }

  function drawHat(t, pose, model, disp, e) {
    if (!e) return;
    /* isInvisible 在实体上是方法、在假实体上可能是布尔值，两种都要认 */
    if (typeof e.isInvisible === "function" ? e.isInvisible() : e.isInvisible) return;
    if (e.gameMode === "spectator") return;
    var id = hatOf(e);
    if (!id) return;
    var m = ensureModel(id);
    if (!m) return;
    var head;
    try { head = model.child("head"); } catch (err) { return; }
    pose.push();
    try {
      model.translateAndRotate(pose);
      head.translateAndRotate(pose);
      t.begin(disp.state(m.tex));
      m.part.render(t, pose, 64, 64);
      t.flush();
      stats.draws++;
    } catch (err) {
      stats.lastErr = String(err && err.message || err).slice(0, 120);
    } finally { pose.pop(); }
  }

  function patchModel(disp) {
    var model = disp && disp.player;
    if (!model || model.__fyHatPatched) return false;
    var orig = model.render;
    if (typeof orig !== "function") return false;
    model.__fyHatPatched = true;
    model.render = function (t, pose, tw, th, r, g, b, a) {
      var out = orig.call(this, t, pose, tw, th, r, g, b, a);
      var top = stack[stack.length - 1];
      try { if (top) drawHat(t, pose, this, top.disp, top.ent); } catch (err) { }
      return out;
    };
    return true;
  }

  function installRender() {
    if (renderInstalled) return true;
    var g = game();
    var disp = g && g.renderer && g.renderer.entities;
    if (!disp || typeof disp.renderPlayer !== "function") return false;
    var proto = Object.getPrototypeOf(disp);
    if (!proto || proto.__fyHatRender) { renderInstalled = true; return true; }
    var orig = proto.renderPlayer;
    proto.__fyHatRender = true;
    proto.renderPlayer = function (t, e, s, i, o, r) {
      stack.push({ disp: this, ent: e });
      try {
        patchModel(this);
        return orig.call(this, t, e, s, i, o, r);
      } finally { stack.pop(); }
    };
    renderInstalled = true;
    patchModel(disp);
    return true;
  }

  /* ==================================================================
     五、皮肤标记（联机同步用）：只写 2 个像素，不改脸
     ================================================================== */
  function stampHat(d, id) {
    if (!d || d.length < 16384) return false;
    var i = (MARK_Y * 64 + MARK_X) * 4;
    if (!id) {
      for (var k = 0; k < 8; k++) d[i + k] = 0;
      return false;
    }
    var code = codeOf(id);
    if (!code) return false;
    d[i] = MAGIC[0]; d[i + 1] = MAGIC[1]; d[i + 2] = MAGIC[2]; d[i + 3] = 255;
    d[i + 4] = code; d[i + 5] = 0; d[i + 6] = 0; d[i + 7] = 255;
    return true;
  }

  /* ==================================================================
     六、16×16 图标（皮肤库 / 签到格用）
     ================================================================== */
  /* 全自绘 16×16 像素图标：每顶按上面的原创造型逐格绘制（描边 + 高光 + 品牌色） */
  /* 原创 16×16 像素图标：按 11 款造型逐格绘制（描边 + 高光 + 品牌色） */
  /* 原创 16×16 像素图标：按 11 款造型逐格绘制（描边 + 高光 + 品牌色） */
  var ART = {
    straw: { pal: { K: "#1B2230", T: "#6B4A32", t: "#9A7050", d: "#3E2A1C", G: "#5BE3AC", g: "#9BF5D0", Y: "#E8C074" }, rows: [
      "................",
      "......dddd......",
      ".....dGggGd.....",
      ".....dGGGGd.....",
      "....dTTtTTd.....",
      "...dTTttttTTd...",
      "...dTttTTttTd...",
      "...dTTttttTTd...",
      "..dTTtKKKKtTTd..",
      "..dTtK....KtTd..",
      "..dTTK....KTTd..",
      "..dTTtTTTTtTTd..",
      "...dTTttttTTd...",
      "....dYYYYYYd....",
      ".....dddddd.....",
      "................"
    ] },
    tophat: { pal: { K: "#1B2230", P: "#8B6CE8", p: "#C4AEFF", D: "#4E3A8C", Y: "#E8C074", y: "#FFE7B0", d: "#A87B32" }, rows: [
      "................",
      ".....dddddd.....",
      "....dyyppyyd....",
      "....dYpPPpYd....",
      ".....dPPPPd.....",
      ".....dDDDDd.....",
      ".....dYDDYd.....",
      ".....dYPPYd.....",
      ".....dYPPYd.....",
      ".....dYDDYd.....",
      "....dyyyyyyd....",
      "..ddYYYYYYYYdd..",
      ".dDDDDDDDDDDDDd.",
      "..dddddddddddd..",
      "................",
      "................"
    ] },
    cap: { pal: { K: "#1B2230", B: "#7CD8FF", b: "#2E5B8C", d: "#16283C", G: "#5BE3AC", g: "#9BF5D0", W: "#F4F8FF" }, rows: [
      "................",
      ".......gg.......",
      "......gGGg......",
      ".......dd.......",
      "....dddddddd....",
      "...dBBBBBBBBd...",
      "..dBBBBBBBBBBd..",
      "..dBBggggggBBd..",
      "..dBBgGGGGgBBd..",
      "..dBBggggggBBd..",
      "..dBBBBBBBBBBd..",
      "..dbbbbbbbbbbd..",
      ".dddddddddddddd.",
      ".dBBBBBBBBBBBBd.",
      "..dddddddddddd..",
      "................"
    ] },
    beanie: { pal: { K: "#1B2230", B: "#7CD8FF", b: "#2E5B8C", d: "#16283C", W: "#F4F8FF", w: "#C9D8EC", G: "#5BE3AC", g: "#9BF5D0" }, rows: [
      "................",
      ".g...........g..",
      ".Gg.........Gg..",
      "..BG.......GB...",
      "..bBG.....GBb...",
      "...bBGGGGGBb....",
      "....dWWWWWd.....",
      "...dWWWWWWWd....",
      "..dWwwwwwwwwWd..",
      "..dWwWwwwwWwWd..",
      "..dWwwwwwwwwWd..",
      "..dWwWwwwwWwWd..",
      "...dwwwwwwwwd...",
      "....dBBBBBBd....",
      ".....dddddd.....",
      "................"
    ] },
    witch: { pal: { K: "#1B2230", P: "#8B6CE8", p: "#C4AEFF", D: "#4E3A8C", Y: "#E8C074", y: "#FFE7B0", G: "#5BE3AC", g: "#9BF5D0", W: "#F4F8FF", d: "#A87B32" }, rows: [
      "................",
      ".......W........",
      "..W....W....W...",
      ".....yyyyyy.....",
      "....yyPPPPyy....",
      "...yPPpPPpPPy...",
      "..yPPGGGGGGPPy..",
      ".yPPGGggggGGPPy.",
      ".YPPGGgGGgGGPPY.",
      ".yPPGGggggGGPPy.",
      "..yPPGGGGGGPPy..",
      "...yPPpPPpPPy...",
      "....yyPPPPyy....",
      ".....yyyyyy.....",
      "..dddddddddddd..",
      ".dPPPPPPPPPPPPd."
    ] },
    halo: { pal: { K: "#1B2230", G: "#5BE3AC", g: "#9BF5D0", Y: "#E8C074", y: "#FFE7B0", P: "#8B6CE8", W: "#F4F8FF" }, rows: [
      "................",
      ".....yyyyyy.....",
      "...yyYYYYYYyy...",
      "..yY..GGGG..Yy..",
      ".yY.GG....GG.Yy.",
      ".yY.G..PP..G.Yy.",
      ".yY.G..PP..G.Yy.",
      ".yY.GG....GG.Yy.",
      "..yY..GGGG..Yy..",
      "...yyYYYYYYyy...",
      ".....yyyyyy.....",
      "....G..g..G.....",
      "...g..g..g..g...",
      "................",
      "................",
      "................"
    ] },
    crown: { pal: { K: "#1B2230", Y: "#E8C074", y: "#FFE7B0", d: "#A87B32", P: "#8B6CE8", D: "#4E3A8C", G: "#5BE3AC", g: "#9BF5D0" }, rows: [
      "................",
      ".......gg.......",
      "......gGGg......",
      ".......dd.......",
      "..Y...gGGg...Y..",
      "..Y...gGGg...Y..",
      "..Y...gGGg...Y..",
      "..Y..YYGGYY..Y..",
      "..Y..YYYYYY..Y..",
      "..Y..YYYYYY..Y..",
      ".yyyyYYYYYYYYyy.",
      ".YPPPPPPPPPPPPY.",
      ".dDDDDDDDDDDDDd.",
      "..dddddddddddd..",
      "................",
      "................"
    ] },
    tide: { pal: { K: "#1B2230", B: "#7CD8FF", b: "#2E5B8C", d: "#16283C", W: "#F4F8FF", w: "#C9D8EC", G: "#5BE3AC", g: "#9BF5D0" }, rows: [
      "................",
      ".......gg.......",
      "......gGGg......",
      ".......gg.......",
      "..W..W..W..W....",
      "..BwwBwwBwwB....",
      ".BbBBbBBbBBbB...",
      ".BbbBBBwBBBbbB..",
      "..BBbBWWWBbBB...",
      "...BBBWWWBBB....",
      "....dBBBBd......",
      "..ddBBBBBBdd....",
      ".dwwwwwwwwwwd...",
      "..dddddddddd....",
      "................",
      "................"
    ] },
    ember: { pal: { K: "#1B2230", R: "#E0574F", r: "#9C2F2A", Y: "#E8C074", y: "#FFE7B0", d: "#A87B32" }, rows: [
      "................",
      ".y..........y...",
      ".Yy........yY...",
      "..Yy..yy..yY....",
      "..rYyyyyyyYr....",
      "...rRyyyyRr.....",
      "..rRRRyyRRRr....",
      "..rRRRyyRRRr....",
      "..rRRYyyYRRr....",
      "..rRRRyyRRRr....",
      "...rRRRRRRr.....",
      "..ddRRRRRRdd....",
      ".dYYYYYYYYYYd...",
      "..dddddddddd....",
      "................",
      "................"
    ] },
    veil: { pal: { K: "#1B2230", P: "#8B6CE8", p: "#C4AEFF", D: "#4E3A8C", Y: "#E8C074", y: "#FFE7B0", W: "#F4F8FF" }, rows: [
      "................",
      "..y....y....y...",
      "...pppppppp.....",
      "..pPPPPPPPPp....",
      ".pPPpPPPPpPPp...",
      ".pPPPpPPpPPPp...",
      ".pPPPPPPPPPPp...",
      "..pPPDDDDpPp....",
      "..pPDDDDDDPp....",
      "..pPDDDDDDPp....",
      "...pDDDDDDp.....",
      "..DDyyyyyyDD....",
      "..DYYYYYYYYD....",
      "...DDDDDDDD.....",
      "................",
      "................"
    ] },
    bloom: { pal: { K: "#1B2230", G: "#5BE3AC", g: "#9BF5D0", P: "#8B6CE8", p: "#C4AEFF", D: "#4E3A8C", Y: "#E8C074", y: "#FFE7B0" }, rows: [
      "................",
      ".....p....p.....",
      "....pPp..pPp....",
      "...pPPPppPPPp...",
      "..gGpPPyyPPpGg..",
      "..GgGpPyyPpGgG..",
      ".GGgGGpPPpGGgGG.",
      "..GgGGpPPpGGgG..",
      "...GGgGGGGgGG...",
      "..g..GGGGGG..g..",
      ".gG.gGGGGGGg.Gg.",
      "..gGGGGGGGGGGg..",
      "...gGGGGGGGGg...",
      "....gggggggg....",
      "................",
      "................"
    ] }
  };

  function artOf(id) { return ART[shortId(id)] || null; }

  function icon(id, size, locked) {
    var cv = D.createElement("canvas");
    size = Math.max(8, size || 48);
    cv.width = size; cv.height = size;
    var c = cv.getContext("2d");
    c.imageSmoothingEnabled = false;
    var art = artOf(id);
    if (!art) return cv;
    var n = art.rows.length, s = size / n;
    for (var j = 0; j < n; j++) for (var i = 0; i < art.rows[j].length; i++) {
      var ch = art.rows[j][i], col = art.pal[ch];
      if (!col) continue;
      if (locked) {
        var m = parseInt(col.slice(1), 16);
        var l = Math.round((((m >> 16) & 255) * 0.3 + ((m >> 8) & 255) * 0.59 + (m & 255) * 0.11) * 0.5 + 20);
        col = "rgb(" + l + "," + l + "," + l + ")";
      }
      var x0 = Math.floor(i * s), y0 = Math.floor(j * s);
      c.fillStyle = col;
      c.fillRect(x0, y0, Math.floor((i + 1) * s) - x0, Math.floor((j + 1) * s) - y0);
    }
    return cv;
  }
  function preview(id, size) { return icon(id, size, false); }
  function nameOf(id) {
    var s = shortId(id);
    for (var i = 0; i < CATALOG.length; i++) if (CATALOG[i].id === "hat:" + s) return CATALOG[i].name;
    return s || "";
  }

  /* ==================================================================
     七、状态 / 与皮肤库对接
     ================================================================== */
  var state = { hat: null, owned: [], ownsAll: false, logged: false, catalog: CATALOG };
  var cache = { sig: "", b64: "" };

  function readLocal() {
    try { state.hat = localStorage.getItem(KEY) || null; } catch (e) { state.hat = null; }
    if (state.hat && !HATS[shortId(state.hat)]) state.hat = null;
  }
  function writeLocal() {
    try {
      if (state.hat) localStorage.setItem(KEY, state.hat);
      else localStorage.removeItem(KEY);
    } catch (e) { }
  }
  function invalidate() { cache = { sig: "", b64: "" }; }

  function applyServer(info) {
    if (!info || typeof info !== "object") return;
    if (Array.isArray(info.catalog) && info.catalog.length) state.catalog = info.catalog;
    state.logged = !!info.logged;
    state.ownsAll = !!info.ownsAll;
    state.owned = Array.isArray(info.owned) ? info.owned.map(fullId).filter(Boolean) : [];
    var want = info.look && info.look.hat ? fullId(info.look.hat) : null;
    var allowed = !!want && (state.ownsAll || state.owned.indexOf(want) >= 0) && !!HATS[shortId(want)];
    var next = allowed ? shortId(want) : null;
    if (next !== state.hat) {
      state.hat = next;
      writeLocal();
      invalidate();
      rebroadcast();
    }
  }

  function ensureCache() {
    var L = lib();
    if (!L || !state.hat) return false;
    var sig = L.idx + "|" + state.hat;
    if (cache.sig === sig && cache.b64) return true;
    var p = L.pixels(L.idx);
    if (!p || !p.data || p.data.length < 16384) return false;
    var d = new Uint8Array(16384);
    d.set(p.data.subarray ? p.data.subarray(0, 16384) : new Uint8Array(p.data.buffer, 0, 16384));
    if (!stampHat(d, state.hat)) return false;
    cache.b64 = b64(d);
    cache.sig = sig;
    return true;
  }
  function rebroadcast() {
    var L = lib();
    if (!L) return;
    try { L.set(L.idx); } catch (e) { }
  }

  /* ==================================================================
     八、安装（幂等）
     ================================================================== */
  var installed = false, origDataForMe = null, origSetCustom = null;
  function install() {
    if (!installed) {
      var L = lib();
      if (!L || typeof L.dataForMe !== "function") return false;
      installed = true;
      origDataForMe = L.dataForMe;
      L.dataForMe = function () {
        if (!state.hat) return origDataForMe.apply(this, arguments);
        if (!ensureCache()) return origDataForMe.apply(this, arguments);
        return cache.b64;
      };
      /* 别人（或自己）换皮肤数据时，丢掉对应的帽子缓存 */
      if (typeof L.setCustomRemote === "function") {
        origSetCustom = L.setCustomRemote;
        L.setCustomRemote = function (u, b) {
          if (u) delete remoteCache[String(u).toLowerCase()];
          return origSetCustom.apply(this, arguments);
        };
      }
      if (state.hat) rebroadcast();
    }
    return installRender();
  }

  readLocal();
  function boot() {
    if (install()) return;
    setTimeout(boot, 120);
  }
  if (W.__skinLib) boot(); else setTimeout(boot, 120);

  /* ==================================================================
     九、对外接口
     ================================================================== */
  W.__fyHats = {
    /** 全自绘标记：11 顶帽子的模型 / 纹理 / 图标均为本项目原创 */
    artisan: FY_HATS_ARTISAN,
    /** 原创新款式版本标记：11 顶均为本作专属设计 */
    styles: FY_HATS_STYLES,
    /** 款式库扩充标记：11 顶原创款式 */
    expanded: "fangyu-11-styles",
    /** 帽子几何自检：{id: {boxes, minY, maxBottom}}，供视觉/构建校验 */
    geometry: function () {
      var o = {};
      Object.keys(HATS).forEach(function (id) {
        var bs = HATS[id][0].boxes, minY = 1e9, maxBottom = -1e9;
        bs.forEach(function (b) { minY = Math.min(minY, b[1]); maxBottom = Math.max(maxBottom, b[1] + b[4]); });
        o[id] = { boxes: bs.length, minY: minY, maxBottom: maxBottom };
      });
      return o;
    },
    catalog: function () { return state.catalog.slice(); },
    current: function () { return state.hat ? fullId(state.hat) : null; },
    currentShort: function () { return state.hat; },
    owned: function () { return state.owned.slice(); },
    ownsAll: function () { return state.ownsAll; },
    canWear: function (id) { return state.ownsAll || state.owned.indexOf(fullId(id)) >= 0; },
    nameOf: nameOf,
    icon: icon,
    preview: preview,
    get installed() { return installed; },
    get renderInstalled() { return renderInstalled; },
    /** 把帽子标记写进 64×64 皮肤（只占 (56,16) 两个像素，不改脸部） */
    paintHat: stampHat,
    stamp: stampHat,
    /** 从皮肤数据解出帽子（联机对方用） */
    decode: decodeHat,
    /** 3D 模型：{cubes, part, tex} */
    model: function (id) { return ensureModel(shortId(id)); },
    atlas: function (id) { return buildAtlas(shortId(id)); },
    stats: function () { return { draws: stats.draws, models: Object.keys(MODELS).length, err: stats.lastErr, stacked: stack.length }; },
    install: install,
    applyServer: applyServer,
    set: function (id) {
      var next = id ? shortId(id) : null;
      if (next && !HATS[next]) return false;
      state.hat = next;
      writeLocal();
      invalidate();
      rebroadcast();
      return true;
    },
    invalidate: invalidate,
    composed: function () { ensureCache(); return cache.b64; }
  };
})();
