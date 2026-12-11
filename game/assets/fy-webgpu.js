/* fy-webgpu.js — 方域纪元 WebGPU 渲染后端（v3 · 真·引擎后端）
 * ------------------------------------------------------------------
 * 与旧版的根本区别：
 *   旧版是"另画一套"——自己把区块解码成简化几何，实体画成灰盒子，
 *   手持用 DOM 图片顶替，所以看起来永远不像同一个游戏。
 *   本版改为【接管引擎自己的渲染流水线】：几何、贴图、光照、雾、状态
 *   全部来自引擎每帧已经算好的数据，WebGPU 只负责把这些数据画出来。
 *
 * 三个数据来源（都是引擎的真身，零复制/零重算）：
 *   1) world.upload(cx,si,cz,layers,quads) —— 区块网格的原始顶点字节，
 *      16B/顶点（pos 3×u16 / light 2×u8 / uv 2×u16 / color 4×u8）。
 *      直接把这份字节丢进 GPU，位置、光照、UV 全在着色器里解码，
 *      CPU 一个字节都不用碰；按 section × layer 建 buffer，只更新脏块。
 *   2) batch.flush() —— 实体 / 玩家 / 手持物品 / 粒子 / 云 / 破坏裂纹
 *      全部经由引擎的批处理器（每顶点 16 floats：pos/uv/color/normal/light）。
 *      在 flush 时把顶点块 + 材质状态（贴图、blend、cull、depth、cutoff、
 *      lightmap、overlay）抄一份，用同一条着色公式重画，连渲染顺序都一致。
 *   3) renderer.viewProj / view / lightmap / atlas —— 相机、光照表、方块图集。
 *
 * 绘制顺序与引擎一致：天空 → 世界不透明(3 档 cutoff) → batch(实体/手持)
 *   → 世界半透明(水) → batch(粒子/天气)。深度用独立的 depth24plus。
 *
 * 原 WebGL 层仍每帧完整执行（保证 chunk 上传、实体动画、HUD 状态实时），
 * 只把 3D 阶段的颜色写入抑制掉，于是准星 / 快捷栏 / 血量 / 聊天 / 菜单
 * 原样叠在 WebGPU 画面之上——这就是"和 WebGL2 一样能玩"。
 *
 * WebGPU 只做纯渲染后端：不叠加任何调试条 / 退出按钮 / 性能图 / 降级准星，
 * 也不提供快捷退出；切换渲染方式一律通过设置面板完成。合成条件不满足时
 * 不接管，交还原引擎按 WebGL2 正常游玩，绝不出现半残画面。
 * ------------------------------------------------------------------ */

/* ---------------- 纯函数：无 GPU 依赖，可单测 ---------------- */
export function meshKey(cx, si, cz) {
  return ((cx + 32768) * 65536 + (cz + 32768)) * 32 + si;
}

function dataViewOf(x) {
  if (x instanceof ArrayBuffer) return new DataView(x);
  if (ArrayBuffer.isView(x)) return new DataView(x.buffer, x.byteOffset, x.byteLength);
  return null;
}

/* 保留：把截获的 layers 解码成 float 顶点（调试 / 单测 / 降级用）。
   实际渲染走 GPU 端解码，不会调用这里。 */
export function decodeWorld(layerCache, meshes) {
  const items = [];
  let totalQuads = 0;
  const byCoord = (cx, si, cz) => {
    if (!meshes) return null;
    const hit = meshes.get(meshKey(cx, si, cz));
    return hit || null;
  };
  for (const rec of layerCache.values()) {
    const m = byCoord(rec.cx, rec.si, rec.cz);
    if (!m) continue;
    const layers = rec.layers || [], quads = rec.quads || [];
    for (let L = 0; L < 4; L++) {
      const dv = dataViewOf(layers[L]);
      const q = quads[L] | 0;
      if (!dv || !q) continue;
      const n = Math.min(q, Math.floor(dv.byteLength / 64));
      if (!n) continue;
      items.push({ dv, n, x0: m.x0, y0: m.y0, z0: m.z0 });
      totalQuads += n;
    }
  }
  const verts = new Float32Array(totalQuads * 4 * 8);
  const idx = new Uint32Array(totalQuads * 6);
  let vo = 0, io = 0, base = 0;
  for (const it of items) {
    const dv = it.dv;
    for (let k = 0; k < it.n; k++) {
      for (let v = 0; v < 4; v++) {
        const o = (k * 4 + v) * 16;
        verts[vo++] = dv.getUint16(o, true) / 2048 - 8 + it.x0;
        verts[vo++] = dv.getUint16(o + 2, true) / 2048 - 8 + it.y0;
        verts[vo++] = dv.getUint16(o + 4, true) / 2048 - 8 + it.z0;
        verts[vo++] = dv.getUint16(o + 8, true) / 65535;
        verts[vo++] = dv.getUint16(o + 10, true) / 65535;
        const lm = 0.45 + 0.55 * (dv.getUint8(o + 6) / 255);
        verts[vo++] = dv.getUint8(o + 12) / 255 * lm;
        verts[vo++] = dv.getUint8(o + 13) / 255 * lm;
        verts[vo++] = dv.getUint8(o + 14) / 255 * lm;
      }
      const b = base + k * 4;
      idx[io++] = b; idx[io++] = b + 1; idx[io++] = b + 2;
      idx[io++] = b; idx[io++] = b + 2; idx[io++] = b + 3;
    }
    base += it.n * 4;
  }
  return { verts, idx, quads: totalQuads, chunks: items.length };
}

/* WebGL clip z ∈ [-w,w] → WebGPU ∈ [0,w] */
export function remapDepth(vp) {
  const o = new Float32Array(vp);
  if (vp[11] < 0) {
    for (let c = 0; c < 4; c++) o[c * 4 + 2] = 0.5 * vp[c * 4 + 2] + 0.5 * vp[c * 4 + 3];
  }
  return o;
}

/* 实体/生物 → 简化体素（仅调试与降级路径使用；正式渲染走 batch） */
export function decodeEntities(entities, player, cam, thirdPerson, maxDist) {
  const verts = [], idx = [];
  let base = 0;
  const faces = [
    { p: [[-1,-1, 1],[ 1,-1, 1],[ 1, 1, 1],[-1, 1, 1]], s: 1.00 },
    { p: [[ 1,-1,-1],[-1,-1,-1],[-1, 1,-1],[ 1, 1,-1]], s: 0.78 },
    { p: [[-1, 1, 1],[ 1, 1, 1],[ 1, 1,-1],[-1, 1,-1]], s: 1.12 },
    { p: [[-1,-1,-1],[ 1,-1,-1],[ 1,-1, 1],[-1,-1, 1]], s: 0.62 },
    { p: [[ 1,-1, 1],[ 1,-1,-1],[ 1, 1,-1],[ 1, 1, 1]], s: 0.88 },
    { p: [[-1,-1,-1],[-1,-1, 1],[-1, 1, 1],[-1, 1,-1]], s: 0.72 },
  ];
  const list = Array.isArray(entities) ? entities
    : (entities && typeof entities.values === "function" ? Array.from(entities.values()) : []);
  const lim = maxDist || 160;
  for (const e of list) {
    if (!e || e.removed) continue;
    if (e === player && !thirdPerson) continue;
    const x = e.x, y = e.y, z = e.z;
    if (![x, y, z].every(Number.isFinite)) continue;
    if (Math.hypot(x - cam[0], y - cam[1], z - cam[2]) > lim) continue;
    const hw = (e.width || 0.6) / 2, h = e.height || 1.8, hd = hw;
    const cy = y + h / 2;
    for (const f of faces) {
      for (const c of f.p) {
        verts.push(x + c[0] * hw, cy + c[1] * h / 2, z + c[2] * hd,
                   0, 0, f.s, f.s, f.s);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      base += 4;
    }
  }
  return { verts: new Float32Array(verts), idx: new Uint32Array(idx),
           quads: base / 4, count: idx.length };
}

/* 准星选中的方块 → 12 条边线框 */
export function decodeOutline(hit) {
  const v = [];
  if (!hit) return { verts: new Float32Array(0), count: 0 };
  const x = hit.x, y = hit.y, z = hit.z;
  if (![x, y, z].every(Number.isFinite)) return { verts: new Float32Array(0), count: 0 };
  const a = 0.002, x0 = x - a, y0 = y - a, z0 = z - a,
        x1 = x + 1 + a, y1 = y + 1 + a, z1 = z + 1 + a;
  const P = [[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1],
             [x0,y1,z0],[x1,y1,z0],[x1,y1,z1],[x0,y1,z1]];
  const E = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],
             [0,4],[1,5],[2,6],[3,7]];
  for (const e of E) for (const i of e) v.push(P[i][0], P[i][1], P[i][2], 0, 0, 0, 0, 0);
  return { verts: new Float32Array(v), count: E.length * 2 };
}

/* ---------------- WGSL ---------------- */
const U_HEAD = `
struct U {
  vp      : mat4x4<f32>,
  cam     : vec4<f32>,   // xyz=相机世界坐标, w=dayTime
  fog     : vec4<f32>,   // x=start, y=end, z=rain, w=skyDarken
  fogCol  : vec4<f32>,   // rgb=雾色, a=雾不透明度
  light0  : vec4<f32>,   // xyz=主光方向, w=lit
  light1  : vec4<f32>,   // xyz=副光方向, w=useLightmap
  misc    : vec4<f32>,   // x=alphaCutoff, y=fogShape, z/w=uvOffset
  extra   : vec4<f32>,   // x=additive, y=overlayA, z=time, w=spare
  overlay : vec4<f32>,   // rgb=受击红闪, a=强度
  color   : vec4<f32>,   // 全局色乘
};
@group(0) @binding(0) var<uniform> u : U;
struct DV { off : vec4<f32> };       // 每 section：x0 y0 z0
@group(1) @binding(0) var<uniform> dv : DV;
fn fogMix(c : vec3<f32>, d : f32, additive : f32) -> vec3<f32> {
  if (u.fog.y <= 0.0) { return c; }
  var f = 1.0;
  let fEnd = max(u.fog.y, u.fog.x + 0.001);
  if (d < fEnd) { f = smoothstep(u.fog.x, fEnd, d); }
  if (additive > 0.5) { return c * (1.0 - f * u.fogCol.a); }
  return mix(c, u.fogCol.rgb, f * u.fogCol.a);
}
`;

/* 世界：顶点直接是引擎 16B 原始格式，位置/光照/UV 全在 GPU 解码 */
const WGSL_WORLD = U_HEAD + `
@group(1) @binding(1) var atlasTex : texture_2d<f32>;
@group(1) @binding(2) var atlasSmp : sampler;
@group(1) @binding(3) var lmTex : texture_2d<f32>;
@group(1) @binding(4) var lmSmp : sampler;
override CUTOFF : f32 = -1.0;

struct VIn {
  @location(0) pl  : vec4<u32>,   // uint16x4: x, y, z, (skyLight | blockLight<<8)
  @location(1) uvp : vec2<u32>,   // uint16x2: u, v
  @location(2) col : vec4<f32>,   // unorm8x4
};
struct VOut {
  @builtin(position) clip : vec4<f32>,
  @location(0) uv  : vec2<f32>,
  @location(1) col : vec4<f32>,
  @location(2) lm  : vec2<f32>,
  @location(3) dist: f32,
};
@vertex
fn vs(v : VIn) -> VOut {
  var o : VOut;
  let local = vec3<f32>(f32(v.pl.x), f32(v.pl.y), f32(v.pl.z)) / 2048.0 - 8.0;
  /* dv.off = section 原点(x0,y0,z0)；u.vp 只含 viewRot（无平移），
     所以这里必须先减相机位置，才能得到相机相对坐标。 */
  let p = local + dv.off.xyz - u.cam.xyz;
  o.clip = u.vp * vec4<f32>(p, 1.0);
  o.uv = vec2<f32>(f32(v.uvp.x), f32(v.uvp.y)) / 65535.0;
  let sky = f32(v.pl.w & 255u);
  let blk = f32((v.pl.w >> 8u) & 255u);
  o.lm = clamp(vec2<f32>(sky, blk) / 256.0,
               vec2<f32>(0.5 / 16.0), vec2<f32>(15.5 / 16.0));
  o.col = v.col;
  o.dist = u.misc.y > 0.5 ? max(length(p.xz), abs(p.y)) : length(p);
  return o;
}
@fragment
fn fs(i : VOut) -> @location(0) vec4<f32> {
  let base = textureSample(atlasTex, atlasSmp, i.uv);
  if (base.a < CUTOFF) { discard; }
  let lm = textureSample(lmTex, lmSmp, i.lm);
  var c = base.rgb * i.col.rgb * lm.rgb;
  c = fogMix(c, i.dist, 0.0);
  return vec4<f32>(c, base.a * i.col.a);
}
`;

/* 世界半透明（水/玻璃）：同样的顶点，混合 + 不写深度 */
const WGSL_WATER = WGSL_WORLD;

/* batch：引擎的实体/手持/粒子/云，顶点是 16 floats（世界=相机相对坐标） */
const WGSL_BATCH = U_HEAD + `
@group(0) @binding(1) var tex0 : texture_2d<f32>;
@group(0) @binding(2) var smp0 : sampler;
@group(0) @binding(3) var lmTex : texture_2d<f32>;
@group(0) @binding(4) var lmSmp : sampler;

struct VIn {
  @location(0) pos : vec3<f32>,
  @location(1) uv  : vec2<f32>,
  @location(2) col : vec4<f32>,
  @location(3) nrm : vec3<f32>,
  @location(4) lit : vec2<f32>,
};
struct VOut {
  @builtin(position) clip : vec4<f32>,
  @location(0) uv  : vec2<f32>,
  @location(1) col : vec4<f32>,
  @location(2) lm  : vec2<f32>,
  @location(3) dist: f32,
};
@vertex
fn vs(v : VIn) -> VOut {
  var o : VOut;
  o.clip = u.vp * vec4<f32>(v.pos, 1.0);
  o.uv = v.uv + u.misc.zw;
  let n = normalize(v.nrm);
  let l0 = max(0.0, dot(normalize(u.light0.xyz), n));
  let l1 = max(0.0, dot(normalize(u.light1.xyz), n));
  var acc = min(1.0, (l0 + l1) * 0.6 + 0.4);
  if (u.light0.w < 0.5) { acc = 1.0; }
  o.col = vec4<f32>(v.col.rgb * acc * u.color.rgb, v.col.a * u.color.a);
  o.lm = clamp(v.lit / 256.0, vec2<f32>(0.5 / 16.0), vec2<f32>(15.5 / 16.0));
  o.dist = u.misc.y > 0.5 ? max(length(v.pos.xz), abs(v.pos.y)) : length(v.pos);
  return o;
}
@fragment
fn fs(i : VOut) -> @location(0) vec4<f32> {
  let t = textureSample(tex0, smp0, i.uv);
  var c = t * i.col;
  if (c.a < u.misc.x) { discard; }
  c = vec4<f32>(mix(u.overlay.rgb, c.rgb, 1.0 - clamp(u.overlay.a, 0.0, 1.0)), c.a);
  if (u.light1.w > 0.5) { c = vec4<f32>(c.rgb * textureSample(lmTex, lmSmp, i.lm).rgb, c.a); }
  c = vec4<f32>(fogMix(c.rgb, i.dist, u.extra.x), c.a);
  return c;
}
`;

/* 选中框：纯色线 */
const WGSL_LINE = U_HEAD + `
struct VIn { @location(0) pos : vec3<f32> };
struct VOut { @builtin(position) clip : vec4<f32>, @location(0) dist : f32 };
@vertex
fn vs(v : VIn) -> VOut {
  var o : VOut;
  o.clip = u.vp * vec4<f32>(v.pos, 1.0);
  o.dist = length(v.pos);
  return o;
}
@fragment
fn fs(i : VOut) -> @location(0) vec4<f32> {
  return vec4<f32>(fogMix(vec3<f32>(0.05, 0.05, 0.05), i.dist, 0.0), 0.72);
}
`;

/* 天空：渐变 + 日月（按 vp 投影，转头时跟着走）+ 云带 + 雨 */
const WGSL_SKY = U_HEAD + `
struct SO { @builtin(position) clip : vec4<f32>, @location(0) uv : vec2<f32> };
@vertex
fn vs(@builtin(vertex_index) vi : u32) -> SO {
  var p = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
  var o : SO;
  o.clip = vec4<f32>(p[vi], 0.9999, 1.0);
  o.uv = p[vi] * 0.5 + vec2<f32>(0.5, 0.5);
  return o;
}
fn hash(p : vec2<f32>) -> f32 {
  return fract(sin(dot(p, vec2<f32>(127.1, 311.7))) * 43758.5453);
}
fn noise(p : vec2<f32>) -> f32 {
  let i = floor(p); let f = fract(p);
  let a = hash(i); let b = hash(i + vec2<f32>(1.0, 0.0));
  let c = hash(i + vec2<f32>(0.0, 1.0)); let d = hash(i + vec2<f32>(1.0, 1.0));
  let w = f * f * (vec2<f32>(3.0, 3.0) - 2.0 * f);
  return mix(mix(a, b, w.x), mix(c, d, w.x), w.y);
}
fn skyUv(dir : vec3<f32>) -> vec2<f32> {
  let cl = u.vp * vec4<f32>(dir * 2000.0, 1.0);
  if (cl.w <= 0.0001) { return vec2<f32>(-99.0, -99.0); }
  return cl.xy / cl.w * 0.5 + vec2<f32>(0.5, 0.5);
}
@fragment
fn fs(i : SO) -> @location(0) vec4<f32> {
  let dark = clamp(u.fog.w, 0.0, 1.0);
  let rain = clamp(u.fog.z, 0.0, 1.0);
  let up = clamp(i.uv.y, 0.0, 1.0);
  var zenith = mix(vec3<f32>(0.30, 0.47, 0.78), vec3<f32>(0.02, 0.04, 0.13), dark);
  var horizon = mix(u.fogCol.rgb, vec3<f32>(0.06, 0.08, 0.18), dark * 0.75);
  var c = mix(horizon, zenith, pow(up, 0.65));
  // 地平线暖色带
  let dusk = (1.0 - dark) * 0.35;
  c += vec3<f32>(0.34, 0.16, 0.05) * dusk * exp(-abs(up - 0.08) * 9.0) * (1.0 - rain);
  // 日 / 月：按 dayTime 绕天球转，用相机矩阵投影到屏幕
  let ang = (u.cam.w - 0.25) * 6.2831853;
  let sunDir = normalize(vec3<f32>(cos(ang) * 0.92, sin(ang), 0.38));
  let su = skyUv(sunDir);
  let ds = length((i.uv - su) * vec2<f32>(1.0, 1.0));
  let sunMask = 1.0 - smoothstep(0.026, 0.045, ds) * step(abs(su.x), 4.0);
  let night = step(0.55, dark);
  c = mix(c, mix(vec3<f32>(1.0, 0.96, 0.78), vec3<f32>(0.88, 0.91, 1.0), night), sunMask * 0.95);
  // 云
  let t = u.extra.z;
  let cuv = vec2<f32>(i.uv.x * 7.0 + t * 0.006, i.uv.y * 12.0);
  let n = noise(cuv) * 0.6 + noise(cuv * 2.3 + 11.0) * 0.4;
  let band = smoothstep(0.50, 0.74, up) * (1.0 - smoothstep(0.90, 1.0, up));
  let cloud = smoothstep(0.56, 0.72, n) * band;
  let cloudCol = mix(vec3<f32>(1.0, 1.0, 1.0), vec3<f32>(0.36, 0.39, 0.45), rain * 0.8 + dark * 0.55);
  c = mix(c, cloudCol, cloud * 0.82);
  c = mix(c, vec3<f32>(0.30, 0.35, 0.42), rain * 0.28);
  return vec4<f32>(c, 1.0);
}
`;

/* ---------------- 后端主体 ---------------- */
export async function create() {
  if (!navigator.gpu) throw new Error("NO_WEBGPU");
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) throw new Error("NO_ADAPTER");
  const device = await adapter.requestDevice();
  const format = navigator.gpu.getPreferredCanvasFormat();

  const cv = document.createElement("canvas");
  cv.id = "fy-webgpu-canvas";
  cv.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;z-index:0;" +
    "display:block;background:#8ab6dc;pointer-events:none";
  const ctx = cv.getContext("webgpu");
  if (!ctx) throw new Error("NO_WEBGPU_CONTEXT");
  ctx.configure({ device, format, alphaMode: "opaque" });

  /* ---- 着色器与管线 ---- */
  const mSky = device.createShaderModule({ code: WGSL_SKY });
  const mWorld = device.createShaderModule({ code: WGSL_WORLD });
  const mWater = device.createShaderModule({ code: WGSL_WATER });
  const mBatch = device.createShaderModule({ code: WGSL_BATCH });
  const mLine = device.createShaderModule({ code: WGSL_LINE });

  const bkG = (binding, vis) => ({
    visibility: vis,
    buffer: { type: "uniform", hasDynamicOffset: false, minBindingSize: 208 },
  });

  const LAY_WORLD = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
      buffer: { type: "uniform", hasDynamicOffset: false } },
    { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
    { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
    { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
    { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
  ]});
  const LAY_DRAW = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: "uniform", hasDynamicOffset: true, minBindingSize: 16 } },
  ]});
  const LAY_BATCH = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
      buffer: { type: "uniform", hasDynamicOffset: true, minBindingSize: 208 } },
    { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
    { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
    { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
    { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
  ]});
  const LAY_LINE = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
      buffer: { type: "uniform", hasDynamicOffset: false } },
  ]});

  const PL_WORLD = device.createPipelineLayout({ bindGroupLayouts: [LAY_WORLD, LAY_DRAW] });
  const PL_BATCH = device.createPipelineLayout({ bindGroupLayouts: [LAY_BATCH] });
  const PL_LINE = device.createPipelineLayout({ bindGroupLayouts: [LAY_LINE] });

  const BLEND_ALPHA = {
    color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
    alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
  };
  const BLEND_ADD = {
    color: { srcFactor: "one", dstFactor: "one", operation: "add" },
    alpha: { srcFactor: "one", dstFactor: "one", operation: "add" },
  };
  const DS = (write, cmp, bias) => {
    const o = { format: "depth24plus", depthWriteEnabled: write, depthCompare: cmp };
    if (bias) { o.depthBias = -2; o.depthBiasSlopeScale = -1; }
    return o;
  };

  const VB_WORLD = { arrayStride: 16, attributes: [
    { shaderLocation: 0, offset: 0, format: "uint16x4" },
    { shaderLocation: 1, offset: 8, format: "uint16x2" },
    { shaderLocation: 2, offset: 12, format: "unorm8x4" },
  ]};
  const VB_BATCH = { arrayStride: 64, attributes: [
    { shaderLocation: 0, offset: 0, format: "float32x3" },
    { shaderLocation: 1, offset: 12, format: "float32x2" },
    { shaderLocation: 2, offset: 20, format: "float32x4" },
    { shaderLocation: 3, offset: 36, format: "float32x3" },
    { shaderLocation: 4, offset: 48, format: "float32x2" },
  ]};
  const VB_LINE = { arrayStride: 32, attributes: [
    { shaderLocation: 0, offset: 0, format: "float32x3" },
  ]};

  const pipeSky = device.createRenderPipeline({
    layout: PL_LINE,
    vertex: { module: mSky, entryPoint: "vs" },
    fragment: { module: mSky, entryPoint: "fs", targets: [{ format }] },
    primitive: { topology: "triangle-list" },
    depthStencil: DS(false, "always"),
  });

  /* 世界：3 档 alpha 裁切 + 1 档半透明。cutoff 走 pipeline-overridable 常量，
     这样同一帧里三档互不干扰（不能用 uniform，writeBuffer 会被后面的 pass 覆盖）。 */
  function makeWorldPipe(module, cutoff, blend, depthWrite) {
    return device.createRenderPipeline({
      layout: PL_WORLD,
      vertex: { module, entryPoint: "vs", buffers: [VB_WORLD] },
      fragment: { module, entryPoint: "fs", targets: [{ format, blend }] },
      primitive: { topology: "triangle-list", cullMode: "none" },
      depthStencil: DS(depthWrite, "less-equal"),
      constants: { CUTOFF: cutoff },
    });
  }
  const pipeWorld = [makeWorldPipe(mWorld, -1, undefined, true),
                     makeWorldPipe(mWorld, 0.5, undefined, true),
                     makeWorldPipe(mWorld, 0.1, undefined, true)];
  const pipeWater = makeWorldPipe(mWater, -1, BLEND_ALPHA, false);

  const pipeLine = device.createRenderPipeline({
    layout: PL_LINE,
    vertex: { module: mLine, entryPoint: "vs", buffers: [VB_LINE] },
    fragment: { module: mLine, entryPoint: "fs", targets: [{ format, blend: BLEND_ALPHA }] },
    primitive: { topology: "line-list" },
    depthStencil: DS(false, "less-equal"),
  });

  /* batch 管线：按 blend × cull × depthWrite × colorWrite × depthEqual × bias 懒建 */
  const batchPipes = new Map();
  function batchPipe(st) {
    const key = (st.blend ? (st.additive ? 2 : 1) : 0) + "|" +
      (st.cull ? 1 : 0) + "|" + (st.depthWrite === false ? 0 : 1) + "|" +
      (st.colorWrite === false ? 0 : 1) + "|" + (st.depthEqual ? 1 : 0) + "|" +
      (st.polygonOffset ? 1 : 0);
    let p = batchPipes.get(key);
    if (p) return p;
    const blend = st.blend ? (st.additive ? BLEND_ADD : BLEND_ALPHA) : undefined;
    const target = st.colorWrite === false ? { format, writeMask: 0 } : { format, blend };
    p = device.createRenderPipeline({
      layout: PL_BATCH,
      vertex: { module: mBatch, entryPoint: "vs", buffers: [VB_BATCH] },
      fragment: { module: mBatch, entryPoint: "fs", targets: [target] },
      primitive: { topology: "triangle-list", cullMode: st.cull ? "back" : "none" },
      depthStencil: DS(st.depthWrite !== false,
        st.depthEqual ? "equal" : (st.depthTest === false ? "always" : "less-equal"),
        st.polygonOffset),
    });
    batchPipes.set(key, p);
    return p;
  }

  /* ---- uniform ---- */
  const ubWorld = device.createBuffer({ size: 256, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const U = new Float32Array(52);
  const ubDrawCap = 8192;
  const ubDraw = device.createBuffer({ size: 256 * ubDrawCap,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const ubBatchCap = 4096;
  const ubBatch = device.createBuffer({ size: 256 * ubBatchCap,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const bgBatchU = new Float32Array(64 * ubBatchCap);

  /* ---- 纹理 ---- */
  let atlasTex = device.createTexture({ size: [1, 1], format: "rgba8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  device.queue.writeTexture({ texture: atlasTex }, new Uint8Array([255, 255, 255, 255]),
    { bytesPerRow: 4, rowsPerImage: 1 }, [1, 1]);
  let lmTex = device.createTexture({ size: [1, 1], format: "rgba8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  device.queue.writeTexture({ texture: lmTex }, new Uint8Array([255, 255, 255, 255]),
    { bytesPerRow: 4, rowsPerImage: 1 }, [1, 1]);
  const whiteTex = device.createTexture({ size: [1, 1], format: "rgba8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  device.queue.writeTexture({ texture: whiteTex }, new Uint8Array([255, 255, 255, 255]),
    { bytesPerRow: 4, rowsPerImage: 1 }, [1, 1]);

  const sampNearest = device.createSampler({ magFilter: "nearest", minFilter: "nearest",
    addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" });
  const sampLinear = device.createSampler({ magFilter: "linear", minFilter: "linear",
    addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" });

  let bindWorld = null, bindDraw = null, atlasSize = 1;
  function rebuildWorldBind() {
    bindWorld = device.createBindGroup({ layout: LAY_WORLD, entries: [
      { binding: 0, resource: { buffer: ubWorld } },
      { binding: 1, resource: atlasTex.createView() },
      { binding: 2, resource: sampNearest },
      { binding: 3, resource: lmTex.createView() },
      { binding: 4, resource: sampLinear },
    ]});
    bindDraw = device.createBindGroup({ layout: LAY_DRAW, entries: [
      { binding: 0, resource: { buffer: ubDraw, offset: 0, size: 16 } },
    ]});
  }
  rebuildWorldBind();

  let bindLine = device.createBindGroup({ layout: LAY_LINE, entries: [
    { binding: 0, resource: { buffer: ubWorld } },
  ]});

  /* ---- 深度缓冲 ---- */
  let depth = null, dw = 0, dh = 0;
  function size() {
    const host = hostCanvas;
    const w = Math.max(1, Math.min(2560, Math.floor(host ? host.clientWidth : 1280) || 1280));
    const h = Math.max(1, Math.min(1600, Math.floor(host ? host.clientHeight : 720) || 720));
    if (w === dw && h === dh && depth) return;
    dw = cv.width = w; dh = cv.height = h;
    if (depth) depth.destroy();
    depth = device.createTexture({ size: [w, h], format: "depth24plus",
      usage: GPUTextureUsage.RENDER_ATTACHMENT });
  }

  /* ---------------- GL 侧：抑制 3D 颜色 + 镜像纹理 ---------------- */
  let gl = null, hookOK = false, origRender = null, glHooks = null;
  let unitTex = [], activeUnit = 0;
  const texMap = new WeakMap();      // WebGLTexture -> {w,h,data,gpu,dirty}
  let texCreated = 0, texMissing = 0;

  function installGLHooks(game) {
    gl = game.gl || (game.renderer && game.renderer.gl);
    if (!gl || typeof gl.colorMask !== "function") return false;
    const attrs = (typeof gl.getContextAttributes === "function") ? gl.getContextAttributes() : null;
    if (attrs && attrs.alpha === false) return false;

    const oColorMask = gl.colorMask, oClearColor = gl.clearColor,
          oBindFb = gl.bindFramebuffer, oClear = gl.clear, oRender = game.renderer.render;
    let boundFb = null, suppress = false;
    try {
      gl.colorMask = function (r, g, b, a) {
        if (suppress && boundFb === null) return oColorMask.call(gl, false, false, false, false);
        return oColorMask.call(gl, r, g, b, a);
      };
      gl.clearColor = function (r, g, b, a) {
        if (suppress && boundFb === null) return oClearColor.call(gl, r, g, b, 0);
        return oClearColor.call(gl, r, g, b, a);
      };
      gl.bindFramebuffer = function (t, fb) {
        if (t === gl.FRAMEBUFFER || t === gl.DRAW_FRAMEBUFFER) boundFb = fb;
        return oBindFb.call(gl, t, fb);
      };
      gl.clear = function (m) {
        if (suppress && boundFb === null) oClearColor.call(gl, 0, 0, 0, 0);
        return oClear.call(gl, m);
      };
      /* 在 render 之后绘制：此时 viewProj / cullCamera / visible / batch 都是本帧数据 */
      game.renderer.render = function () {
        /* gpuValid=false 时不抑制原引擎 3D：原 WebGL2 画完整地形，
           玩家看到的画面与标准渲染完全一致，不会出现空白虚空。 */
        const compositing = flag.on && hookOK && gpuValid && !(game.screen);
        const on = compositing;
        if (on) {
          suppress = true;
          try { oColorMask.call(gl, false, false, false, false); } catch (e) {}
          try { oClearColor.call(gl, 0, 0, 0, 0); } catch (e) {}
        }
        let out;
        try {
          out = oRender.apply(this, arguments);
        } finally {
          suppress = false;
          try { oColorMask.call(gl, true, true, true, true); } catch (e) {}
          if (flag.on && hookOK) { try { frame(game); } catch (e) { flag.err = String(e && e.message || e); } }
        }
        return out;
      };
      hookOK = true;
      origRender = oRender;
      glHooks = { oColorMask, oClearColor, oBindFb, oClear };
    } catch (e) {
      try {
        gl.colorMask = oColorMask; gl.clearColor = oClearColor;
        gl.bindFramebuffer = oBindFb; gl.clear = oClear;
        game.renderer.render = oRender;
      } catch (_) {}
      return false;
    }

    installTexHooks();
    return true;
  }

  /* 纹理镜像：引擎所有贴图都经 texImage2D / texSubImage2D 创建 */
  function installTexHooks() {
    if (!gl) return;
    const oActive = gl.activeTexture, oBind = gl.bindTexture,
          oImg = gl.texImage2D, oSub = gl.texSubImage2D,
          oStore = gl.texStorage2D, oDel = gl.deleteTexture;

    gl.activeTexture = function (u) {
      activeUnit = Math.max(0, (u | 0) - gl.TEXTURE0);
      return oActive.call(gl, u);
    };
    gl.bindTexture = function (t, x) {
      if (t === gl.TEXTURE_2D || t === gl.TEXTURE_CUBE_MAP) unitTex[activeUnit] = x;
      return oBind.call(gl, t, x);
    };
    const cur = () => unitTex[activeUnit] || null;
    const put = (tex, w, h, data) => {
      if (!tex || !(w > 0) || !(h > 0)) return;
      let e = texMap.get(tex);
      if (!e) { e = {}; texMap.set(tex, e); }
      e.w = w | 0; e.h = h | 0; e.data = data || null; e.dirty = true;
    };
    gl.texImage2D = function () {
      const a = arguments, tex = cur();
      try {
        if (a[1] | 0) { /* level>0：忽略 */ }
        else if (a.length >= 9) {
          put(tex, a[3], a[4], a[8] && a[8].length ? new Uint8Array(a[8].buffer || a[8], a[8].byteOffset || 0, a[8].byteLength) : null);
        } else if (a.length >= 6) {
          const src = a[5];
          const px = pixelsOf(src);
          if (px) put(tex, px.w, px.h, px.data);
        }
      } catch (e) { }
      return oImg.apply(gl, a);
    };
    gl.texSubImage2D = function () {
      const a = arguments, tex = cur();
      try {
        if (!(a[1] | 0)) {
          let src = null, sx = 0, sy = 0;
          if (a.length >= 9) {
            sx = a[2] | 0; sy = a[3] | 0;
            src = a[8] ? { w: a[4] | 0, h: a[5] | 0, data: new Uint8Array(a[8].buffer || a[8], a[8].byteOffset || 0, a[8].byteLength) } : null;
          } else if (a.length >= 7) {
            sx = a[2] | 0; sy = a[3] | 0;
            src = pixelsOf(a[6]);
          } else if (a.length >= 5) {
            sx = a[2] | 0; sy = a[3] | 0;
            src = pixelsOf(a[4]);
          }
          if (tex && src && src.data) applySub(tex, sx, sy, src.w, src.h, src.data);
        }
      } catch (e) { }
      return oSub.apply(gl, a);
    };
    gl.texStorage2D = function () {
      const a = arguments, tex = cur();
      try { if (a && !(a[1] | 0)) put(tex, a[3], a[4], null); } catch (e) {}
      return oStore.apply(gl, a);
    };
    gl.deleteTexture = function (t) {
      const e = t && texMap.get(t);
      if (e && e.gpu) { try { e.gpu.destroy(); } catch (x) {} e.gpu = null; }
      return oDel.call(gl, t);
    };
  }

  function pixelsOf(src) {
    if (!src) return null;
    if (src.data && src.width && src.height) {
      return { w: src.width, h: src.height,
        data: new Uint8Array(src.data.buffer || src.data, src.data.byteOffset || 0, src.data.byteLength) };
    }
    try {
      const c = document.createElement("canvas");
      c.width = src.width || src.videoWidth || 1;
      c.height = src.height || src.videoHeight || 1;
      if (!(c.width > 0 && c.height > 0)) return null;
      const g2 = c.getContext("2d");
      if (!g2) return null;
      g2.drawImage(src, 0, 0);
      const d = g2.getImageData(0, 0, c.width, c.height).data;
      return { w: c.width, h: c.height, data: new Uint8Array(d.buffer, d.byteOffset, d.byteLength) };
    } catch (e) { return null; }
  }

  function applySub(tex, sx, sy, w, h, data) {
    let e = texMap.get(tex);
    if (!e) { e = {}; texMap.set(tex, e); }
    if (!e.w || !e.h) { e.w = sx + w; e.h = sy + h; }
    if (!e.data || e.data.length !== e.w * e.h * 4) {
      const buf = new Uint8Array(e.w * e.h * 4);
      if (e.data) buf.set(e.data.subarray(0, Math.min(e.data.length, buf.length)));
      e.data = buf;
    }
    for (let y = 0; y < h; y++) {
      const dy = sy + y;
      if (dy < 0 || dy >= e.h) continue;
      for (let x = 0; x < w; x++) {
        const dx = sx + x;
        if (dx < 0 || dx >= e.w) continue;
        const s = (y * w + x) * 4, d = (dy * e.w + dx) * 4;
        if (s + 3 < data.length) {
          e.data[d] = data[s]; e.data[d + 1] = data[s + 1];
          e.data[d + 2] = data[s + 2]; e.data[d + 3] = data[s + 3];
        }
      }
    }
    e.dirty = true;
  }

  function gpuTex(tex) {
    if (!tex) return whiteTex;
    const e = texMap.get(tex);
    if (!e || !e.data || !e.w || !e.h) { texMissing++; return whiteTex; }
    if (e.gpu && !e.dirty) return e.gpu;
    const w = e.w, h = e.h;
    const src = (e.data.length >= w * h * 4) ? e.data : (() => {
      const b = new Uint8Array(w * h * 4);
      b.set(e.data.subarray(0, Math.min(e.data.length, b.length)));
      return b;
    })();
    let bpr = w * 4, bytes = src;
    if (bpr % 256 !== 0) {
      const pad = Math.ceil(bpr / 256) * 256, buf = new Uint8Array(pad * h);
      for (let y = 0; y < h; y++) buf.set(src.subarray(y * bpr, (y + 1) * bpr), y * pad);
      bytes = buf; bpr = pad;
    }
    if (!e.gpu || e.gw !== w || e.gh !== h) {
      if (e.gpu) { try { e.gpu.destroy(); } catch (x) {} }
      e.gpu = device.createTexture({ size: [w, h], format: "rgba8unorm",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
      e.gw = w; e.gh = h; texCreated++;
    }
    device.queue.writeTexture({ texture: e.gpu }, bytes,
      { bytesPerRow: bpr, rowsPerImage: h }, [w, h]);
    e.dirty = false;
    return e.gpu;
  }

  /* ---------------- 世界 section ---------------- */
  const sections = new Map();
  let idxBuf = null, idxCap = 0, slotNext = 0;
  let quadCount = 0, drawCount = 0;
  /* 有效帧守卫：WebGPU 只有确实画出世界几何才接管画面；
     否则隐藏覆盖画布、不抑制原引擎 3D，交还原 WebGL2 完整渲染。
     这样切换瞬间 / 网格尚未同步 / 任何异常都不会出现空白虚空。 */
  let gpuValid = false, validFrames = 0, invalidFrames = 0;

  function ensureIndex(q) {
    if (q <= idxCap) return;
    let cap = Math.max(2048, idxCap || 2048);
    while (cap < q) cap *= 2;
    const arr = new Uint32Array(cap * 6);
    for (let i = 0; i < cap; i++) {
      const b = i * 4, o = i * 6;
      arr[o] = b; arr[o + 1] = b + 1; arr[o + 2] = b + 2;
      arr[o + 3] = b; arr[o + 4] = b + 2; arr[o + 5] = b + 3;
    }
    if (idxBuf) { try { idxBuf.destroy(); } catch (e) {} }
    idxBuf = device.createBuffer({ size: arr.byteLength,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(idxBuf, 0, arr);
    idxCap = cap;
  }

  function syncSection(rec) {
    if (!rec.dirty) return;
    for (let L = 0; L < 4; L++) {
      const q = rec.quads[L] | 0;
      if (!q || !rec.layers[L]) {
        if (rec.vb[L]) { try { rec.vb[L].destroy(); } catch (e) {} rec.vb[L] = null; }
        continue;
      }
      const need = q * 4 * 16;
      if (!rec.vb[L] || rec.vb[L].size < need) {
        if (rec.vb[L]) { try { rec.vb[L].destroy(); } catch (e) {} }
        rec.vb[L] = device.createBuffer({ size: need,
          usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      }
      try { device.queue.writeBuffer(rec.vb[L], 0, rec.layers[L], 0, Math.min(need, rec.layers[L].byteLength)); }
      catch (e) { }
    }
    rec.dirty = false;
  }

  function onUpload(cx, si, cz, layers, quads) {
    const key = meshKey(cx, si, cz);
    const q0 = (quads && quads[0] | 0) || 0, q1 = (quads && quads[1] | 0) || 0;
    const q2 = (quads && quads[2] | 0) || 0, q3 = (quads && quads[3] | 0) || 0;
    if (!(q0 + q1 + q2 + q3)) {
      const old = sections.get(key);
      if (old) { destroySection(old); sections.delete(key); }
      return;
    }
    let rec = sections.get(key);
    if (!rec) {
      rec = { cx, si, cz, vb: [null, null, null, null], quads: [0, 0, 0, 0],
              layers: [null, null, null, null], slot: slotNext++, dirty: true };
      sections.set(key, rec);
      const base = new Float32Array([cx * 16, 0, cz * 16, 0]);
      device.queue.writeBuffer(ubDraw, rec.slot * 256, base);
    }
    rec.quads = [q0, q1, q2, q3];
    for (let L = 0; L < 4; L++) {
      const src = layers && layers[L];
      if (!src) { rec.layers[L] = null; continue; }
      rec.layers[L] = (src instanceof ArrayBuffer) ? src
        : (src.buffer ? src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength) : null);
    }
    rec.dirty = true;
    // y0 依赖世界最低高度，每帧从 mesh 上取（见 drawWorld）
    ensureIndex(Math.max(q0, q1, q2, q3));
  }

  function destroySection(rec) {
    for (let L = 0; L < 4; L++) {
      if (rec.vb[L]) { try { rec.vb[L].destroy(); } catch (e) {} rec.vb[L] = null; }
    }
  }

  /* ---------------- 选中框 ---------------- */
  let lvb = null, lvbCap = 0, lineCount = 0;
  function updateOutline(game) {
    const it = game && game.interaction;
    let hit = null;
    if (it) {
      const h = it.hit;
      if (h && Number.isFinite(h.x)) hit = { x: Math.floor(h.x), y: Math.floor(h.y), z: Math.floor(h.z) };
      else if (it.destroying && Number.isFinite(it.dX))
        hit = { x: it.dX | 0, y: it.dY | 0, z: it.dZ | 0 };
    }
    const ol = decodeOutline(hit);
    lineCount = ol.count || 0;
    if (!lineCount) return;
    const v = ol.verts;
    for (let i = 0; i < v.length; i += 8) {
      v[i] -= cam[0]; v[i + 1] -= cam[1]; v[i + 2] -= cam[2];
    }
    const bytes = v.byteLength;
    if (!lvb || lvbCap < bytes) {
      if (lvb) { try { lvb.destroy(); } catch (e) {} }
      lvbCap = Math.max(bytes * 2, 4096);
      lvb = device.createBuffer({ size: lvbCap,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    }
    device.queue.writeBuffer(lvb, 0, v, 0, v.length);
  }

  /* ---------------- batch 捕获 ---------------- */
  let batchQ = [];
  let batchVB = null, batchVBCap = 0, batchN = 0;
  let batchStaging = new Float32Array(1 << 16);
  let batchBytes = 0;
  let phase = 0;              // 0=前置, 1=世界不透明后, 2=实体后, 3=水后(粒子/天气)
  const stats = { frames: 0, ema: 0, last: 0, quads: 0, batchVerts: 0,
                  draws: 0, tex: 0, miss: 0, err: "", detail: false, hist: [] };

  function hookBatch(game) {
    const R = game && game.renderer;
    const b = R && R.batch;
    if (!b || b.__fyHooked) return;
    const P = Object.getPrototypeOf(b);
    const oFlush = P.flush;
    P.flush = function () {
      if (flag.on && this.state && this.n > 0) {
        try { captureBatch(this); } catch (e) { stats.err = String(e && e.message || e); }
      }
      return oFlush.apply(this, arguments);
    };
    b.__fyHooked = true;

    const w = R.world;
    if (w && !w.__fyPhased) {
      w.__fyPhased = true;
      const oOpaque = w.drawOpaque, oTrans = w.drawTranslucent;
      if (typeof oOpaque === "function") w.drawOpaque = function () { phase = 1; return oOpaque.apply(this, arguments); };
      if (typeof oTrans === "function") w.drawTranslucent = function () { phase = 3; return oTrans.apply(this, arguments); };
    }
  }

  /* 把一次 flush 的顶点块 + 材质状态抄下来，等 render 结束后统一用 WebGPU 重画 */
  function captureBatch(b) {
    const n = b.n | 0;
    if (!n || batchQ.length > ubBatchCap - 2) return;
    const need = n * 16;
    if (batchStaging.length < need) {
      const nv = new Float32Array(Math.max(need, batchStaging.length * 2));
      nv.set(batchStaging.subarray(0, batchN * 16));
      batchStaging = nv;
    }
    batchStaging.set(b.data.subarray(0, need), batchN * 16);

    const st = b.state;
    batchQ.push({
      verts: batchN, count: n,
      tex: st.texture || null,
      cutoff: (typeof st.cutoff === "number") ? st.cutoff : -1,
      blend: !!st.blend, additive: !!(st.additive || st.lightning),
      cull: !!st.cull, lit: !!st.lit, lm: !!st.useLightmap,
      dw: st.depthWrite !== false, dtest: st.depthTest !== false,
      deq: !!st.depthEqual, cw: st.colorWrite !== false, po: !!st.polygonOffset,
      uv: st.uvOffset || null,
      phase,
      proj: b.proj, view: b.view, fog: b.fog, fogColor: b.fogColor,
      fogShape: b.fogShape, light0: b.light0, light1: b.light1,
      overlay: b.overlay, color: b.color,
      lmTex: b.lightmap,
    });
    batchN += n;
  }

  function flushBatchVB() {
    const bytes = batchN * 64;
    if (!bytes) return;
    if (!batchVB || batchVBCap < bytes) {
      if (batchVB) { try { batchVB.destroy(); } catch (e) {} }
      batchVBCap = Math.max(bytes * 2, 1 << 20);
      batchVB = device.createBuffer({ size: batchVBCap,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    }
    device.queue.writeBuffer(batchVB, 0, batchStaging, 0, Math.min(batchN * 16, batchStaging.length));
    batchBytes = bytes;
  }

  /* ---------------- 每帧 uniform ---------------- */
  let ubBatchLen = 0;
  const IDENT = new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);

  function writeBatchU(rec) {
    if (ubBatchLen >= ubBatchCap) return -1;
    const vp = remapDepth(mulMat(rec.proj || IDENT, rec.view || IDENT));
    U.set(vp, 0);
    const fc = rec.fogColor || [0.54, 0.71, 0.86];
    U[24] = fc[0]; U[25] = fc[1]; U[26] = fc[2]; U[27] = 1;
    const fg = rec.fog || [0, 0];
    U[20] = fg[0]; U[21] = fg[1];
    U[36] = rec.cutoff;                       // alphaCutoff
    U[37] = rec.fogShape ? 1 : 0;
    U[38] = rec.uv ? rec.uv[0] : 0;           // uvOffset
    U[39] = rec.uv ? rec.uv[1] : 0;
    U[40] = rec.additive ? 1 : 0;
    U[41] = 0; U[42] = (performance.now() / 1000) % 10000; U[43] = 0;
    const ov = rec.overlay || [0, 0, 0, 0];
    U[44] = ov[0]; U[45] = ov[1]; U[46] = ov[2]; U[47] = ov[3];
    const cc = rec.color || [1, 1, 1, 1];
    U[48] = cc[0]; U[49] = cc[1]; U[50] = cc[2]; U[51] = cc[3];
    const l0 = rec.light0 || [0.2, 1, -0.7], l1 = rec.light1 || [-0.2, 1, 0.7];
    U[28] = l0[0]; U[29] = l0[1]; U[30] = l0[2]; U[31] = rec.lit ? 1 : 0;
    U[32] = l1[0]; U[33] = l1[1]; U[34] = l1[2]; U[35] = rec.lm ? 1 : 0;
    bgBatchU.set(U, ubBatchLen * 64);
    const slot = ubBatchLen;
    ubBatchLen++;
    return slot;
  }

  function mulMat(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        o[c * 4 + r] = s;
      }
    }
    return o;
  }

  /* ---------------- 附挂与绘制 ---------------- */
  let hostCanvas = null, prevVis = null, prevZ = null;
  let overlay = null, layerMode = false, attached = false, parent = null;
  let nameNodes = [];
  const flag = { on: false, err: "" };
  let curGame = null;

  function attach(game) {
    if (attached) return;
    const orig = (game && game.canvas) || document.querySelector("canvas:not(#fy-webgpu-canvas)");
    if (!orig || !orig.parentNode) throw new Error("NO_HOST_CANVAS");
    hostCanvas = orig; prevVis = orig.style.visibility; prevZ = orig.style.zIndex;
    orig.parentNode.insertBefore(cv, orig.nextSibling);
    parent = orig.parentNode;

    makeOverlay();

    layerMode = installGLHooks(game);
    if (layerMode) {
      /* 合成成功：WebGPU 只绘制 3D 世界（底层），原 canvas 保留全部游戏 UI（上层）。
         不叠加任何调试条 / 按钮 / 性能图，画面与操作与 WebGL2 完全一致。 */
      orig.style.visibility = prevVis || "";
      orig.style.zIndex = "1";
      cv.style.zIndex = "0";
      /* 尚未确认能画出世界前不抢画面，避免切换瞬间闪蓝屏 */
      try { cv.style.display = "none"; } catch (e) {}
    } else {
      /* 合成不可用时不接管：隐藏覆盖层并交还原引擎，按 WebGL2 正常游玩。
         绝不出现「世界被盖住、只剩简化准星」的半残画面。 */
      try { cv.style.display = "none"; } catch (e) {}
      if (hostCanvas) {
        if (prevVis !== null) hostCanvas.style.visibility = prevVis;
        if (prevZ !== null) hostCanvas.style.zIndex = prevZ;
      }
      if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
      overlay = null;
      flag.on = false;
      attached = true;
      return;
    }

    /* 先置位：下面 hook upload 后立刻触发的 remeshAll 上传必须能被
       onUpload 捕获，否则世界网格全被丢弃，WebGPU 只剩天空虚空。 */
    flag.on = true;
    const R = game && game.renderer;
    if (R && R.world) {
      const w = R.world;
      if (typeof w.upload === "function" && !w.__fyUp) {
        const oUp = w.upload;
        w.__fyOrigUpload = oUp;
        w.upload = function (cx, si, cz, layers, quads) {
          const r = oUp.apply(this, arguments);
          if (flag.on) { try { onUpload(cx, si, cz, layers, quads); } catch (e) { } }
          return r;
        };
        w.__fyUp = true;
      }
      if (typeof w.dispose === "function" && !w.__fyDisp) {
        const oDisp = w.dispose;
        w.dispose = function (k) {
          const rec = sections.get(k);
          if (rec) { destroySection(rec); sections.delete(k); }
          return oDisp.apply(this, arguments);
        };
        w.__fyDisp = true;
      }
      try { if (game.chunks && typeof game.chunks.remeshAll === "function") game.chunks.remeshAll(); } catch (e) {}
    }
    hookBatch(game);
    attached = true;
  }

  function makeOverlay() {
    overlay = document.createElement("div");
    overlay.id = "fy-webgpu-overlay";
    overlay.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;" +
      "z-index:8;pointer-events:none;overflow:hidden;font:12px/1.4 monospace;color:#fff";
    overlay.innerHTML = '<div id="fy-wg-names" style="position:absolute;inset:0"></div>';
    (cv.parentNode || parent).appendChild(overlay);
  }

  function updateNames(game, vp) {
    const host = overlay && overlay.querySelector("#fy-wg-names");
    if (!host) return;
    const list = game.level && game.level.entities;
    const arr = Array.isArray(list) ? list : [];
    let n = 0;
    for (const e of arr) {
      if (n >= 16) break;
      if (!e || e.removed || e === game.player || !e.inventory) continue;
      const x = e.x - cam[0], y = e.y + (e.height || 1.8) + 0.5 - cam[1], z = e.z - cam[2];
      const w = vp[3]*x + vp[7]*y + vp[11]*z + vp[15];
      if (!(w > 0.01)) continue;
      const cx2 = vp[0]*x + vp[4]*y + vp[8]*z + vp[12];
      const cy2 = vp[1]*x + vp[5]*y + vp[9]*z + vp[13];
      const sx = (cx2 / w * 0.5 + 0.5) * dw, sy = (1 - (cy2 / w * 0.5 + 0.5)) * dh;
      if (sx < -80 || sx > dw + 80 || sy < -30 || sy > dh + 30) continue;
      let node = nameNodes[n];
      if (!node) {
        node = document.createElement("div");
        node.style.cssText = "position:absolute;transform:translate(-50%,-100%);" +
          "padding:1px 5px;background:rgba(0,0,0,.42);border-radius:3px;" +
          "white-space:nowrap;text-shadow:1px 1px 0 #000;pointer-events:none";
        host.appendChild(node); nameNodes[n] = node;
      }
      node.textContent = String(e.name || e.username || "玩家");
      node.style.left = sx.toFixed(0) + "px"; node.style.top = sy.toFixed(0) + "px";
      node.style.display = "block"; n++;
    }
    for (let i = n; i < nameNodes.length; i++) nameNodes[i].style.display = "none";
  }

  let cam = [0, 70, 0];

  /* 世界：按引擎 cull 好的 visible 列表逐 section 画（layer 0/1/2/3） */
  function drawWorld(rp, layer, game) {
    const R = game.renderer, w = R.world;
    const vis = w && w.visible;
    if (!vis || !vis.length || !idxBuf) return;
    const pipe = (layer === 3) ? pipeWater : pipeWorld[layer];
    if (!pipe) return;
    rp.setPipeline(pipe);
    rp.setBindGroup(0, bindWorld);
    rp.setIndexBuffer(idxBuf, "uint32");
    let drawn = 0;
    for (let i = 0; i < vis.length; i++) {
      const sec = vis[i];
      const rec = sections.get(meshKey(sec.cx, sec.si, sec.cz));
      if (!rec) continue;
      syncSection(rec);
      const q = rec.quads[layer] | 0;
      const vb = rec.vb[layer];
      if (!q || !vb) continue;
      /* y0 = 世界最低高度 + si*16，引擎每帧都一样，变化时写一次 */
      const y0 = (typeof sec.y0 === "number") ? sec.y0 : rec._y0 || 0;
      if (rec._y0 !== y0 || rec._x0 !== sec.x0) {
        rec._x0 = sec.x0; rec._y0 = y0;
        if (rec.slot < ubDrawCap) {
          device.queue.writeBuffer(ubDraw, rec.slot * 256,
            new Float32Array([sec.x0, y0, sec.z0, 0]));
        }
      }
      rp.setBindGroup(1, bindDraw, [rec.slot * 256]);
      rp.setVertexBuffer(0, vb);
      rp.drawIndexed(q * 6);
      drawn++;
    }
    drawCount += drawn;
  }

  /* 按引擎原本的 flush 顺序重放，不重排——顺序本身就是原版的绘制顺序 */
  function drawBatch(rp, afterWater) {
    if (!batchVB || !batchQ.length) return;
    for (const r of batchQ) {
      if (afterWater ? r.phase !== 3 : r.phase === 3) continue;
      const slot = writeBatchU(r);
      if (slot < 0) continue;
      const st = { blend: r.blend, additive: r.additive, cull: r.cull,
                   depthWrite: r.dw, depthTest: r.dtest, depthEqual: r.deq,
                   colorWrite: r.cw, polygonOffset: r.po };
      rp.setPipeline(batchPipe(st));
      const tex = gpuTex(r.tex);
      rp.setBindGroup(0, device.createBindGroup({ layout: LAY_BATCH, entries: [
        { binding: 0, resource: { buffer: ubBatch, offset: slot * 256, size: 208 } },
        { binding: 1, resource: tex.createView() },
        { binding: 2, resource: sampNearest },
        { binding: 3, resource: lmTex.createView() },
        { binding: 4, resource: sampLinear },
      ]}), [slot * 256]);
      rp.setVertexBuffer(0, batchVB);
      rp.draw(r.verts, r.count);
      drawCount++;
    }
  }

  /* 一帧 */
  function frame(game) {
    if (!attached) attach(game);
    curGame = game;
    if (!flag.on) return;
    const menu = !!game.screen;
    cv.style.display = (menu || !gpuValid) ? "none" : "block";
    if (menu) {
      if (hostCanvas) hostCanvas.style.visibility = prevVis || "";
      batchQ = []; batchN = 0;
      return;
    }

    size();
    uploadAtlas(game);
    uploadLightmap(game);

    const R = game && game.renderer;
    const vpRaw = R && R.viewProj;
    if (!vpRaw || vpRaw.length < 16) throw new Error("NO_VIEWPROJ");

    /* 相机 */
    const w = R.world;
    const c = w && w.cullCamera;
    cam = (c && Number.isFinite(c[0])) ? [c[0], c[1], c[2]]
      : [game.player ? game.player.x : 0, (game.player ? game.player.y : 70) + 1.62, game.player ? game.player.z : 0];

    const vp = remapDepth(vpRaw);
    const lv = game.level || {};
    const dt = Number.isFinite(lv.dayTime) ? (lv.dayTime % 1) : 0.25;
    const rd = (game.opts && game.opts.renderDistance) || 12;
    const fogStart = Number.isFinite(R.lastFogStart) ? R.lastFogStart : rd * 16 * 0.6;
    const fogEnd = Number.isFinite(R.lastFogEnd) ? R.lastFogEnd : rd * 16;
    const fc = R.lastFog || [0.54, 0.71, 0.86];

    U.set(vp, 0);
    U[16] = cam[0]; U[17] = cam[1]; U[18] = cam[2]; U[19] = dt;
    U[20] = fogStart; U[21] = Math.max(fogEnd, fogStart + 1);
    U[22] = lv.raining ? 0.8 : 0;
    U[23] = Number.isFinite(lv.skyDarken) ? lv.skyDarken
      : Math.min(1, Math.max(0, 1 - Math.sin(dt * Math.PI * 2) * 2));
    U[24] = fc[0]; U[25] = fc[1]; U[26] = fc[2]; U[27] = 1;
    U[28] = 0.2; U[29] = 1; U[30] = -0.7; U[31] = 0;
    U[32] = -0.2; U[33] = 1; U[34] = 0.7; U[35] = 0;
    U[36] = -1; U[37] = 1;
    U[38] = 0; U[39] = 0;
    U[40] = 0; U[41] = 0; U[42] = (performance.now() / 1000) % 10000; U[43] = 0;
    U[44] = 0; U[45] = 0; U[46] = 0; U[47] = 0;
    U[48] = 1; U[49] = 1; U[50] = 1; U[51] = 1;
    device.queue.writeBuffer(ubWorld, 0, U);

    /* batch 顶点一次性上传 */
    flushBatchVB();
    ubBatchLen = 0;

    drawCount = 0; quadCount = 0;
    const vis0 = R.world && R.world.visible;
    if (vis0) for (let i = 0; i < vis0.length; i++) {
      const rec = sections.get(meshKey(vis0[i].cx, vis0[i].si, vis0[i].cz));
      if (!rec) continue;
      for (let L = 0; L < 3; L++) quadCount += rec.quads[L] | 0;
    }

    const enc = device.createCommandEncoder();
    const rp = enc.beginRenderPass({
      colorAttachments: [{ view: ctx.getCurrentTexture().createView(),
        clearValue: { r: fc[0], g: fc[1], b: fc[2], a: 1 }, loadOp: "clear", storeOp: "store" }],
      depthStencilAttachment: { view: depth.createView(),
        depthClearValue: 1, depthLoadOp: "clear", depthStoreOp: "store" },
    });

    rp.setPipeline(pipeSky);
    rp.setBindGroup(0, bindLine);
    rp.draw(3);

    for (let p = 0; p < 3; p++) drawWorld(rp, p, game);
    drawBatch(rp, false);
    drawWorld(rp, 3, game);
    drawBatch(rp, true);
    updateOutline(game);
    if (lineCount && lvb) {
      rp.setPipeline(pipeLine);
      rp.setBindGroup(0, bindLine);
      rp.setVertexBuffer(0, lvb);
      rp.draw(lineCount);
    }
    rp.end();

    /* uniform 必须在 submit 之前写入：queue 是顺序执行的 */
    if (ubBatchLen) device.queue.writeBuffer(ubBatch, 0, bgBatchU, 0, ubBatchLen * 64);
    device.queue.submit([enc.finish()]);
    batchQ = []; batchN = 0;

    /* 有效帧守卫：quadCount 来自 R.world.visible 与 sections 的真实匹配数，
       >64 才认为 WebGPU 确实在绘制世界。连续 3 帧有效才接管，
       连续 4 帧无效则立即交还原引擎，保证任何时刻都能正常游玩。 */
    if (quadCount > 64 && sections.size > 0) { validFrames++; invalidFrames = 0; }
    else { invalidFrames++; validFrames = 0; }
    if (!gpuValid && validFrames >= 3) gpuValid = true;
    else if (gpuValid && invalidFrames >= 4) gpuValid = false;

    updateNames(game, vp);

    const now = performance.now();
    if (stats.last) { const d = now - stats.last; stats.ema = stats.ema ? stats.ema * 0.9 + d * 0.1 : d; }
    stats.last = now; stats.frames++;
    stats.quads = quadCount; stats.draws = drawCount;
    stats.batchVerts = batchBytes / 64; stats.tex = texCreated; stats.miss = texMissing;

  }

  function uploadAtlas(game) {
    const a = game && game.atlas;
    if (!a || !a.pixels || !a.size || a.size === atlasSize) return;
    const size = a.size;
    let bpr = size * 4;
    let src = a.pixels;
    if (bpr % 256 !== 0) {
      const pad = Math.ceil(bpr / 256) * 256, buf = new Uint8Array(pad * size);
      for (let y = 0; y < size; y++) buf.set(src.subarray(y * bpr, (y + 1) * bpr), y * pad);
      src = buf; bpr = pad;
    }
    const bytes = (src instanceof Uint8Array) ? src : new Uint8Array(src.buffer, src.byteOffset, src.byteLength);
    atlasTex.destroy();
    atlasTex = device.createTexture({ size: [size, size], format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: atlasTex }, bytes,
      { bytesPerRow: bpr, rowsPerImage: size }, [size, size]);
    atlasSize = size;
    rebuildWorldBind();
  }

  let lmSeen = false;
  function uploadLightmap(game) {
    const l = game && game.renderer && game.renderer.lightmap;
    const d = l && l.data;
    if (!d || d.length < 1024) return;
    /* 引擎的 lightmap 是每帧算出来的；万一这一帧还没刷新（全 0），
       千万别把整张光照表写成黑——那会让整个世界变成纯黑。 */
    if (!lmSeen) {
      let nz = 0;
      for (let i = 0; i < 1024; i += 4) if (d[i] | d[i + 1] | d[i + 2]) { nz = 1; break; }
      if (!nz) return;
      lmSeen = true;
    }
    try {
      device.queue.writeTexture({ texture: lmTex }, new Uint8Array(d.buffer || d, d.byteOffset || 0, 1024),
        { bytesPerRow: 16 * 4, rowsPerImage: 16 }, [16, 16]);
    } catch (e) {}
  }

  function destroy() {
    flag.on = false;
    try {
      const w = curGame && curGame.renderer && curGame.renderer.world;
      if (w && w.__fyOrigUpload) {
        w.upload = w.__fyOrigUpload;
        delete w.__fyOrigUpload; delete w.__fyUp;
      }
    } catch (e) {}
    if (curGame && curGame.renderer && origRender) {
      try { curGame.renderer.render = origRender; } catch (e) {}
    }
    if (glHooks && gl) {
      try {
        gl.colorMask = glHooks.oColorMask; gl.clearColor = glHooks.oClearColor;
        gl.bindFramebuffer = glHooks.oBindFb; gl.clear = glHooks.oClear;
      } catch (e) {}
    }
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    if (parent && cv.parentNode) cv.parentNode.removeChild(cv);
    if (hostCanvas) {
      if (prevVis !== null) hostCanvas.style.visibility = prevVis;
      if (prevZ !== null) hostCanvas.style.zIndex = prevZ;
    }
    for (const rec of sections.values()) destroySection(rec);
    sections.clear();
    try {
      if (depth) depth.destroy();
      if (idxBuf) idxBuf.destroy();
      if (batchVB) batchVB.destroy();
      ubWorld.destroy(); ubDraw.destroy(); ubBatch.destroy();
      atlasTex.destroy(); lmTex.destroy(); whiteTex.destroy();
    } catch (e) {}
    batchQ = []; batchN = 0; attached = false; parent = null;
  }

  return {
    ok: true, mode: "WebGPU / WGSL · 引擎后端",
    prepare(g) { try { attach(g); } catch (e) { flag.err = String(e && e.message || e); } },
    menu(on) { try { cv.style.display = (on || !gpuValid) ? "none" : "block"; } catch (e) {} },
    draw(g) { try { frame(g); } catch (e) { flag.err = String(e && e.message || e); } },
    enable() { flag.on = true; },
    disable() { flag.on = false; },
    destroy,
    setGame(g) { curGame = g; },
    get quadCount() { return quadCount; },
    get gpuValid() { return gpuValid; },
    get sectionCount() { return sections.size; },
    get stats() { return stats; },
    get layerMode() { return layerMode; },
    get err() { return flag.err; },
    adapterInfo: adapter.info || {},
  };
}

export function supported() { return !!(navigator.gpu); }
