/* 右上角「更新日志 + 签到」入口
 * 右上角悬挂的是一本合上的书：
 *   · 皮革封面（渐变 + 皮纹 + 烫金双框 + 四角折角 + 书名压印）+ 左侧书脊 + 右侧露出的纸页边
 *   · 两条铁链自屏幕顶部垂下，整本书绕链顶缓慢摆动
 *   · 有未读公告时摆幅变大、叠加一层更快的微摆，并亮起金色脉冲光晕与红色「!」徽标
 *   · 书本下方 4px 是同款皮革签到书签，可签到时右上角一枚脉动红点
 * 全部在独立的 2D canvas 上逐帧绘制，只在标题屏显示；点击分别打开更新日志 / 探险签到。
 * 点击更新日志：合着的书飞到屏幕中央放大 → 封面绕书脊翻起 → 露出羊皮纸书页与更新日志；
 * 关闭时先合上封面，再缩小飞回右上角（飞回目标用视口坐标，不能再用吊牌局部坐标）。
 */
(function () {
  "use strict";
  var W = window, D = document;
  if (W.__fySign) return;

  var PAD = 6;          /* 左右留白（摆动位移约 ±3px） */
  var BOT = 6;          /* 底部留白 */
  var GAP = 4;          /* 牌子与签到牌间距 */
  var BTN_H = 16;       /* 签到牌高度 */
  var LOG_W = 54;       /* 吊牌尺寸 54 × 36，链长 26 */
  var LOG_H = 36;
  var CHAIN = 26;

  var el = null, ctx = null;
  var sc = 1, dpr = Math.min(2, W.devicePixelRatio || 1);
  var rect = null;              /* {w,h,y,top,d} 逻辑坐标 */
  var hover = 0;                /* 0 无 / 1 公告牌 / 2 签到 */
  var hot = false, canClaim = false;
  var latest = "", seen = "";
  var asked = 0, hidden = true;
  var mode = "sign", dropT0 = 0, closeT0 = 0, from = null, vw = 0, vh = 0;
  var rows = [], contentH = 0, scroll = 0, drag = null, list = null, listAt = 0;
  var expanded = {}, moreHits = [];   /* 已展开的版本号 / 本帧「展开·收起」按钮的点击区 */
  var press = null;                   /* 按下时的位置与命中条目，用于「轻点展开」 */

  function ls(k, v) {
    try {
      if (v === undefined) return localStorage.getItem(k) || "";
      localStorage.setItem(k, v);
    } catch (e) { }
    return "";
  }
  seen = ls("fy-log-seen");

  /* ---------------- 皮革封面（公告 = 书本，不再有木板） ----------------
     在 ctx 当前变换下绘制，r 为局部矩形；合上的书、翻起的封面、签到书签共用。 */
  function drawLeather(r, small) {
    var c = ctx, w = r.w, h = r.h;
    if (w < 2 || h < 2) return;
    /* 露出的纸页边：封面右 / 下各留 2~3px 的羊皮纸 */
    var edge = small ? 2 : 4;
    c.fillStyle = "#D9C9A4"; c.fillRect(r.x + 2, r.y + 2, w - 2, h - 2);
    c.fillStyle = "#F0E4C6"; c.fillRect(r.x + 2, r.y + 2, w - 2 - edge, h - 2 - edge);
    c.fillStyle = "rgba(150,120,78,.35)";
    for (var ey = r.y + 4; ey < r.y + h - edge; ey += 3) c.fillRect(r.x + 3, ey, w - 4, 1);
    /* 封面本体 */
    var g = c.createLinearGradient(r.x, r.y, r.x + w, r.y + h);
    g.addColorStop(0, "#5A3524"); g.addColorStop(0.5, "#42281B"); g.addColorStop(1, "#2E1A11");
    c.fillStyle = g; c.fillRect(r.x, r.y, w - edge, h - edge);
    /* 皮纹 */
    c.fillStyle = "rgba(255,222,172,.035)";
    for (var yy = r.y + 5; yy < r.y + h - edge - 3; yy += 5) c.fillRect(r.x + 3, yy, w - edge - 6, 1);
    /* 金色双框 */
    var m = small ? 3 : 6;
    c.strokeStyle = "rgba(222,184,112,.78)"; c.lineWidth = 1;
    c.strokeRect(r.x + m + 0.5, r.y + m + 0.5, w - edge - 2 * m - 1, h - edge - 2 * m - 1);
    if (!small) {
      c.strokeStyle = "rgba(222,184,112,.26)";
      c.strokeRect(r.x + m + 4.5, r.y + m + 4.5, w - edge - 2 * m - 9, h - edge - 2 * m - 9);
    }
    /* 四角折角 */
    c.fillStyle = "rgba(242,208,142,.8)";
    var q = small ? 2 : 5, p0 = m + 2;
    c.fillRect(r.x + p0, r.y + p0, q, 1); c.fillRect(r.x + p0, r.y + p0, 1, q);
    c.fillRect(r.x + w - edge - p0 - q, r.y + p0, q, 1);
    c.fillRect(r.x + w - edge - p0 - 1, r.y + p0, 1, q);
    c.fillRect(r.x + p0, r.y + h - edge - p0 - 1, q, 1);
    c.fillRect(r.x + p0, r.y + h - edge - p0 - q, 1, q);
    c.fillRect(r.x + w - edge - p0 - q, r.y + h - edge - p0 - 1, q, 1);
    c.fillRect(r.x + w - edge - p0 - 1, r.y + h - edge - p0 - q, 1, q);
    /* 书脊：左侧一条深色压痕 + 烫金横线 */
    var sw = Math.max(3, Math.round(w * 0.07));
    c.fillStyle = "rgba(0,0,0,.42)"; c.fillRect(r.x, r.y, sw, h - edge);
    c.fillStyle = "rgba(255,222,172,.12)"; c.fillRect(r.x + sw, r.y, 1, h - edge);
    c.fillStyle = "rgba(222,184,112,.40)";
    for (var sy = r.y + Math.round(h * 0.16); sy < r.y + h - edge - 4; sy += Math.max(9, Math.round(h * 0.22)))
      c.fillRect(r.x + 1, sy, sw - 2, 1);
    /* 压印书名：字号随宽度连续缩放，放大动画里不会跳字 */
    var fs = Math.max(7, Math.min(30, Math.round(w * 0.062)));
    c.textAlign = "center"; c.textBaseline = "middle";
    c.font = "bold " + fs + "px 'Game CJK','PingFang SC','Microsoft YaHei',sans-serif";
    c.fillStyle = "rgba(0,0,0,.55)";
    c.fillText("方域纪元", r.x + w / 2 + 1, r.y + h * 0.36 + 1);
    c.fillStyle = "rgba(240,208,146,.94)";
    c.fillText("方域纪元", r.x + w / 2, r.y + h * 0.36);
    c.font = "bold " + Math.round(fs * 0.55) + "px 'Game CJK',sans-serif";
    c.fillStyle = "rgba(232,196,124,.82)";
    c.fillText("更 新 日 志", r.x + w / 2, r.y + h * 0.36 + fs * 1.25);
    c.textAlign = "start";
  }

  /* ---------------- 布局（三档适配） ----------------
     cssW 用「看得见」的宽度决定挂在多高（GUI scale 不影响直觉位置），
     牌子本身的尺寸仍用游戏逻辑像素，随 GUI scale 一起放大。 */
  function layout(g, cssW) {
    var gw = (g && g.screen && g.screen.width) || (g && g.width) || 1280;
    var cw = cssW || gw;
    var w = LOG_W, h = LOG_H, y = 26, top = 0;
    if (cw >= 504) {
      /* 宽屏：贴顶垂下，牌子顶边 26 */
      y = 26; top = 0;
    } else if (cw >= 380) {
      /* 中屏：避让标题右侧的斜向 splash 文字，用短链挂低一点 */
      y = 96; top = 90;
    } else {
      /* 窄屏（竖屏手机）：按右侧可用宽度收缩，挂在 splash 下方 */
      w = Math.max(30, Math.min(54, Math.floor(gw / 2 - 112)));
      h = Math.round(w * 2 / 3);
      y = 104; top = 98;
    }
    return { w: w, h: h, y: y, top: top, d: y + h / 2 - top, chain: y - top };
  }

  function ensureCanvas() {
    if (el) return el;
    el = D.createElement("canvas");
    el.id = "fy-sign";
    el.setAttribute("aria-label", "公告牌与签到");
    el.style.cssText = "position:fixed;pointer-events:auto;z-index:120;" +
      "image-rendering:pixelated;cursor:default;display:none;touch-action:manipulation";
    (D.body || D.documentElement).appendChild(el);
    ctx = el.getContext("2d", { willReadFrequently: true });
    bind();
    return el;
  }

  function inRect(x, y, r) { return r && x >= r.x && y >= r.y && x <= r.x + r.w && y <= r.y + r.h; }

  function hitBoard() {
    if (!rect) return null;
    return { x: PAD - 3, y: 0, w: rect.w + 6, h: rect.d + rect.h / 2 + 3 };
  }
  function hitBtn() {
    if (!rect) return null;
    var y0 = rect.y + rect.h + GAP - rect.top;
    return { x: PAD - 3, y: y0 - 2, w: rect.w + 6, h: BTN_H + 5 };
  }

  function local(e) {
    var b = el.getBoundingClientRect();
    return { x: (e.clientX - b.left) / (sc || 1), y: (e.clientY - b.top) / (sc || 1) };
  }

  function bind() {
    el.addEventListener("pointermove", function (e) {
      if (mode !== "sign") { onPanelMove(e); el.style.cursor = mode === "open" ? "default" : "pointer"; return; }
      var p = local(e);
      hover = inRect(p.x, p.y, hitBoard()) ? 1 : (inRect(p.x, p.y, hitBtn()) ? 2 : 0);
      el.style.cursor = hover ? "pointer" : "default";
    }, { passive: true });
    el.addEventListener("pointerleave", function () { hover = 0; el.style.cursor = "default"; });
    el.addEventListener("pointerdown", function (e) {
      if (mode !== "sign") { e.preventDefault(); e.stopPropagation(); onPanelDown(e); return; }
      var p = local(e);
      if (inRect(p.x, p.y, hitBoard())) { e.preventDefault(); e.stopPropagation(); open("log"); return; }
      if (inRect(p.x, p.y, hitBtn())) { e.preventDefault(); e.stopPropagation(); open("checkin"); }
    }, { passive: false });
    /* 轻点某条日志正文也能展开 / 收起（拖动超过 8px 视为滚动，不误触） */
    el.addEventListener("pointerup", function (e) {
      var p = local(e);
      if (mode === "open" && press && Math.abs(p.y - press.y) < 8 && press.row) {
        var k = press.row.key;
        if (expanded[k]) delete expanded[k]; else expanded[k] = 1;
        fillRows();
        scroll = Math.max(0, Math.min(maxScroll(), scroll));
      }
      press = null; drag = null;
    });
    el.addEventListener("pointercancel", function () { press = null; drag = null; });
    el.addEventListener("wheel", function (e) {
      if (mode !== "open") return;
      e.preventDefault();
      scroll = Math.max(0, Math.min(maxScroll(), scroll + Math.sign(e.deltaY) * 20));
    }, { passive: false });
    el.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  }

  function open(which) {
    if (which === "log") { markSeen(); openBoard(); return; }
    try { W.__fyCheckin && W.__fyCheckin.open && W.__fyCheckin.open(); } catch (e) { }
  }

  function markSeen() {
    if (!latest) return;
    seen = latest;
    ls("fy-log-seen", latest);
    hot = false;
  }

  /* ---------------- 数据 ---------------- */
  function refreshHot() { hot = !!(latest && seen !== latest); }

  function loadLatest() {
    var now = Date.now();
    if (now - asked < 30000) return;
    asked = now;
    function take(j) {
      if (j && j.latest) { latest = String(j.latest); refreshHot(); }
    }
    try {
      fetch("/api/changelog", { cache: "no-store" })
        .then(function (r) { return r.json(); }).then(take)
        .catch(function () {
          fetch("./changelog.json", { cache: "no-store" })
            .then(function (r) { return r.json(); }).then(take).catch(function () { });
        });
    } catch (e) { }
  }

  /* ---------------- 绘制 ---------------- */
  function chain(c, x, y0, y1) {
    for (var y = y1 - 4, i = 0; y + 4 > y0; y -= 4, i++) {
      var top = Math.max(y, y0), hh = y + 4 - top;
      if (i % 2 === 0) {
        c.fillStyle = "#9AA2B3"; c.fillRect(x - 1, top, 1, hh);
        c.fillStyle = "#4B505C"; c.fillRect(x + 1, top, 1, hh);
        c.fillStyle = "#6F7786";
        if (y >= y0) c.fillRect(x, y, 1, 1);
        c.fillRect(x, y + 3, 1, 1);
      } else {
        c.fillStyle = "#5E6574"; c.fillRect(x, top, 1, hh);
        c.fillStyle = "#A9B1C1"; c.fillRect(x, top + (hh > 2 ? 1 : 0), 1, 1);
      }
    }
  }

  function text(s, cx, cy, size, color, shadow) {
    ctx.font = "bold " + size + "px 'PingFang SC','Microsoft YaHei',sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (shadow !== false) {
      ctx.fillStyle = "rgba(0,0,0,.72)";
      ctx.fillText(s, cx + 1, cy + 1);
    }
    ctx.fillStyle = color;
    ctx.fillText(s, cx, cy);
  }

  function dot(x, y) {
    var k = 0.75 + 0.25 * Math.sin(performance.now() / 260);
    ctx.fillStyle = "#3A0000"; ctx.fillRect(x - 1, y - 1, 7, 7);
    ctx.fillStyle = "rgba(255," + Math.round(40 + 30 * k) + "," + Math.round(40 + 30 * k) + ",1)";
    ctx.fillRect(x, y, 5, 5);
    ctx.fillStyle = "#FFB0B0"; ctx.fillRect(x + 1, y + 1, 1, 1);
  }

  function draw(now) {
    if (!ctx || !rect) return;
    var r = rect, w = r.w, h = r.h;
    var CW = w + PAD * 2, CH = (r.y + h + GAP + BTN_H - r.top) + BOT;

    /* 先按画布真实像素清干净：从全屏收回牌位时画布尺寸比 CW×CH 大，
       只清 CW×CH 会把上一帧的面板残留在屏幕上（出现重影木牌）。 */
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, el.width, el.height);
    ctx.setTransform(sc * dpr, 0, 0, sc * dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;

    var t = now / 1000;
    var ang = Math.sin(t * Math.PI * 2 / 3.4) * (hot ? 0.06 : 0.022) +
      (hot ? Math.sin(t * Math.PI * 2 / 1.3) * 0.01 : 0);
    var glow = hot ? 0.55 + 0.45 * Math.sin(t * Math.PI * 2 / 1.4) : 0;

    /* ---- 悬挂的公告牌 ---- */
    ctx.save();
    ctx.translate(PAD + w / 2, r.d);   /* 板中心 */
    ctx.rotate(ang);

    var x = -w / 2, y = -h / 2;
    if (r.chain > 0) {
      chain(ctx, x + 8, y - r.chain, y);
      chain(ctx, x + w - 9, y - r.chain, y);
    }

    if (glow > 0) {
      ctx.lineWidth = 1;
      for (var i = 5; i >= 1; i--) {
        ctx.strokeStyle = "rgba(255,196,64," + (glow * 0.55 * (6 - i) / 5).toFixed(3) + ")";
        ctx.strokeRect(x - i + 0.5, y - i + 0.5, w + 2 * i - 1, h + 2 * i - 1);
      }
    }

    /* 合上的书：整块就是封面，不再是木纹吊牌 */
    drawBook({ x: x, y: y, w: w, h: h }, 0, now, true);

    if (glow > 0) {
      ctx.fillStyle = "rgba(255,210,100," + (glow * 0.22).toFixed(3) + ")";
      ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
    }
    if (hover === 1) {
      ctx.fillStyle = "rgba(255,255,255,.14)";
      ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
    }

    if (hot) {
      var bw = Math.max(10, 11), bx = Math.round(x + w - bw + 4), by = Math.round(y - 5);
      ctx.fillStyle = "#6E0000";
      ctx.fillRect(bx, by + 1, bw, 9); ctx.fillRect(bx + 1, by, bw - 2, 11);
      ctx.fillStyle = "#E8262B"; ctx.fillRect(bx + 1, by + 1, bw - 2, 9);
      text("!", bx + bw / 2, by + 6, 8, "#FFFFFF", false);
    }
    ctx.restore();

    /* ---- 签到牌（同材质小条） ---- */
    var by0 = r.y + h + GAP - r.top;
    var bx0 = PAD, bw2 = w;
    /* 签到做成同款皮革书签，跟着公告一起告别木板 */
    var bg = ctx.createLinearGradient(bx0, by0, bx0 + bw2, by0 + BTN_H);
    bg.addColorStop(0, "#593623"); bg.addColorStop(1, "#2E1A11");
    ctx.fillStyle = bg; ctx.fillRect(bx0, by0, bw2, BTN_H);
    ctx.strokeStyle = "rgba(222,184,112,.68)"; ctx.lineWidth = 1;
    ctx.strokeRect(bx0 + 1.5, by0 + 1.5, bw2 - 3, BTN_H - 3);
    ctx.fillStyle = "rgba(0,0,0,.38)"; ctx.fillRect(bx0, by0, 3, BTN_H);
    if (hover === 2) { ctx.fillStyle = "rgba(255,255,255,.14)"; ctx.fillRect(bx0 + 1, by0 + 1, bw2 - 2, BTN_H - 2); }
    text("签到", bx0 + bw2 / 2 + 1, by0 + BTN_H / 2 + 0.5, Math.max(10, Math.round(BTN_H * 0.62)),
      hover === 2 ? "#FFFFFF" : "#F4DCA8");
    if (canClaim) dot(bx0 + bw2 - 5, by0 - 2);
  }

  /* ---------------- 公告板：掉落 / 展开 / 关闭 ---------------- */
  var NT = { fall: 340, b1: 170, b2: 100, grow: 760, shrink: 520, fly: 300 };
  var openK = 1;
  NT.drop = NT.fall + NT.b1 + NT.b2;
  function ease(u) { u = Math.max(0, Math.min(1, u)); return 1 - Math.pow(1 - u, 3); }
  function easeIO(u) { u = Math.max(0, Math.min(1, u)); return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; }

  function panelRect() {
    var w = Math.min(vw - 16, 430), h = Math.min(vh - 16, 520);
    return { x: Math.floor((vw - w) / 2), y: Math.floor((vh - h) / 2), w: w, h: h };
  }
  function toFull() {
    vw = W.innerWidth; vh = W.innerHeight;
    el.style.left = "0px"; el.style.top = "0px"; el.style.right = "auto"; el.style.bottom = "auto";
    el.style.width = vw + "px"; el.style.height = vh + "px"; el.style.display = "block";
    el.width = Math.round(vw * dpr); el.height = Math.round(vh * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.imageSmoothingEnabled = false;
    sc = 1; hidden = false;
  }
  function toSign() {
    mode = "sign"; drag = null;
    try { el.width = 1; el.height = 1; } catch (e) { }
    if (!hidden) { el.style.display = "none"; hidden = true; }
    el.style.left = "auto"; el.style.top = "auto"; el.style.width = "0px"; el.style.height = "0px";
  }

  function signPose(now) {
    var t = now / 1000, r = rect;
    var ang = Math.sin(t * Math.PI * 2 / 3.4) * (hot ? 0.06 : 0.022) + (hot ? Math.sin(t * Math.PI * 2 / 1.3) * 0.01 : 0);
    return { cx: PAD + r.w / 2, cy: r.d, w: r.w, h: r.h, ang: ang, chain: r.chain };
  }

  function openBoard() {
    if (!el) return;
    /* 从「更多选项 → 公告」菜单进入时，吊牌可能从未在标题屏定位过（rect 为空）。
       用当前视口宽度算一个默认 rect 作为掉落动画起点，保证菜单入口随时能打开。 */
    if (!rect) rect = layout({ screen: { width: W.innerWidth } }, W.innerWidth);
    ensureCanvas();
    var br = el.getBoundingClientRect(), p = signPose(performance.now());
    from = { x: br.left + p.cx, y: br.top + p.cy, w: p.w, h: p.h, ang: p.ang, chain: p.chain };
    toFull();
    mode = "drop"; dropT0 = performance.now(); scroll = 0; drag = null; openK = 0;
    loadList(true);
  }
  function closeBoard() { if (mode === "open") { mode = "close"; closeT0 = performance.now(); } }

  function loadList(force) {
    var now = Date.now();
    if (!force && now - listAt < 30000 && list) return;
    listAt = now;
    function take(j) {
      if (j && j.entries) { list = j; rows = []; contentH = 0; if (mode === "open") scroll = 0; }
    }
    try {
      fetch("/api/changelog", { cache: "no-store" }).then(function (r) { return r.json(); }).then(take)
        .catch(function () { fetch("./changelog.json").then(function (r) { return r.json(); }).then(take).catch(function () { }); });
    } catch (e) { }
  }

  /* 书页：书脊 + 羊皮纸。封面单独绘制，展开动画时两层分别做透视 */
  function drawPanelBody(r, k) {
    var c = ctx;
    k = k == null ? 1 : k;
    /* 书脊 */
    var sw = Math.max(9, Math.round(r.w * 0.045));
    c.fillStyle = "#2A1810"; c.fillRect(r.x, r.y, sw, r.h);
    c.fillStyle = "rgba(214,178,110,.30)";
    c.fillRect(r.x + sw - 1, r.y, 1, r.h);
    for (var i2 = 0; i2 < Math.floor(r.h / 24); i2++) {
      c.fillStyle = "rgba(214,178,110,.32)";
      c.fillRect(r.x + 2, r.y + 12 + i2 * 24, sw - 4, 1);
    }
    /* 羊皮纸页 */
    var px0 = r.x + sw + 3, py0 = r.y + 4;
    var pw = r.w - sw - 7, ph = r.h - 8;
    c.fillStyle = "#F4E8CC"; c.fillRect(px0, py0, pw, ph);
    /* 纸纹 */
    c.fillStyle = "rgba(186,158,110,.16)";
    for (var y2 = py0 + 3; y2 < py0 + ph; y2 += 3) c.fillRect(px0 + 1, y2, pw - 2, 1);
    /* 装订侧阴影 */
    var g = c.createLinearGradient(px0, 0, px0 + 9, 0);
    g.addColorStop(0, "rgba(120,90,50,.30)"); g.addColorStop(1, "rgba(120,90,50,0)");
    c.fillStyle = g; c.fillRect(px0, py0, 9, ph);
    /* 页眉线 */
    c.fillStyle = "rgba(140,110,70,.45)";
    c.fillRect(px0 + 7, py0 + 20, pw - 14, 1);
  }

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  /* 整本书：open 0 = 封面合着，1 = 封面翻走、书页摊开。
     封面绕左侧书脊翻起，投影宽度按 cos 从 w 收到 0；书页一直铺在下面，
     所以整个过程中书不会被压成一条竖线，也不会出现「木牌变书」的跳帧。 */
  function drawBook(r, open, now, plain) {
    var c = ctx, w = r.w, h = r.h, o = clamp01(open);
    var cw = Math.cos(o * Math.PI / 2);       /* 1 → 0 */
    var compact = w < 110;

    if (!plain) {
      c.save();
      c.globalAlpha = 0.20 + 0.16 * o;
      c.fillStyle = "#000";
      c.beginPath();
      c.ellipse(r.x + w / 2, r.y + h + (compact ? 6 : 14),
        Math.max(8, w * 0.46), compact ? 5 : 8 + 5 * o, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    /* 页缘：合上时封面右侧露出的纸页厚度 */
    for (var i = 3; i >= 1; i--) {
      c.fillStyle = i === 1 ? "#EADFC4" : i === 2 ? "#E0D2B6" : "#D4C4A4";
      c.fillRect(r.x + w - 2 - i, r.y + 3 + i, 1 + i, h - 6 - 2 * i);
    }

    /* 书页：书脊在左的一整张羊皮纸，翻开到位才显示更新日志 */
    c.save();
    c.beginPath(); c.rect(r.x, r.y, w, h); c.clip();
    drawPanelBody(r, 1);
    if (!plain && o > 0.88) {
      c.globalAlpha = clamp01((o - 0.88) / 0.12);
      drawList(r);
      c.globalAlpha = 1;
    }
    c.restore();

    /* 封面：绕左书脊翻起，宽度按 cos 收缩；右缘渐暗做出立起的厚度 */
    if (cw > 0.004) {
      c.save();
      c.translate(r.x, r.y);
      c.transform(Math.max(0.004, cw), (1 - cw) * 0.045, 0, 1, 0, 0);
      drawLeather({ x: 0, y: 0, w: w, h: h }, compact);
      var gg = c.createLinearGradient(w - 26, 0, w, 0);
      gg.addColorStop(0, "rgba(0,0,0,0)");
      gg.addColorStop(1, "rgba(0,0,0," + (0.12 + 0.5 * o).toFixed(3) + ")");
      c.fillStyle = gg; c.fillRect(w - 26, 0, 26, h);
      c.restore();
    }

    /* 中缝高光：摊开后沿书脊一条细亮线 */
    if (o > 0.7) {
      var a = (o - 0.7) / 0.3;
      c.fillStyle = "rgba(255,246,220," + (0.16 * a).toFixed(3) + ")";
      c.fillRect(r.x + 1, r.y + 2, 2, h - 4);
    }
  }

  function lt(s, x, y, size, color, bold) {
    ctx.font = (bold ? "bold " : "") + size + "px 'Game CJK','PingFang SC','Microsoft YaHei',sans-serif";
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.fillStyle = color; ctx.fillText(s, x, y);
    ctx.textAlign = "start";
  }
  function measure(s, size) {
    var n = 0;
    for (var i = 0; i < s.length; i++) n += s.charCodeAt(i) > 255 ? size : size * 0.56;
    return n;
  }
  function wrap(s, w, size) {
    var out = [], line = "", n = 0;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i], cw = ch.charCodeAt(0) > 255 ? size : size * 0.56;
      if (ch === "\n" || (n + cw > w && line)) { out.push(line); line = ""; n = 0; if (ch === "\n") continue; }
      line += ch; n += cw;
    }
    if (line) out.push(line);
    return out;
  }

  function fillRows() {
    if (!list || !list.entries) return;
    var a = panelRect(); a = { x: a.x + 24, y: a.y + 28, w: a.w - 32, h: a.h - 36 };
    var W2 = a.w - 10, y = 2, arr = [];
    for (var i = 0; i < list.entries.length; i++) {
      var e = list.entries[i];
      var body = String(e.text || "").replace(/\s+/g, " ").trim();
      var key = String(e.version || i);
      var open = !!expanded[key];
      var all = wrap(body, W2, 10);
      var lines = open ? all : all.slice(0, 4);
      var hasMore = all.length > 4;
      var h = 23 + lines.length * 10 + ((hasMore || open) ? 14 : 2);
      arr.push({ e: e, y: y, lines: lines, h: h, isNew: i === 0,
                 key: key, open: open, hasMore: hasMore });
      y += h + 8;
    }
    rows = arr; contentH = y;
  }
  function maxScroll() { var a = panelRect(); return Math.max(0, contentH - (a.h - 36)); }

  /* 屏幕坐标 → 命中的日志条目（用于「轻点展开」） */
  function rowAt(x, y) {
    var p = panelRect();
    var a = { x: p.x + 24, y: p.y + 28, w: p.w - 32, h: p.h - 36 };
    if (x < a.x || x > a.x + a.w || y < a.y || y > a.y + a.h) return null;
    var ly = y - a.y + scroll;
    for (var i = 0; i < rows.length; i++) {
      if (ly >= rows[i].y && ly <= rows[i].y + rows[i].h) return rows[i];
    }
    return null;
  }

  function drawList(r) {
    var c = ctx, a = { x: r.x + 24, y: r.y + 28, w: r.w - 32, h: r.h - 36 };
    if (!rows.length) fillRows();
    moreHits = [];
    c.save(); c.beginPath(); c.rect(a.x, a.y, a.w, a.h); c.clip();
    var x0 = a.x + 4, W2 = a.w - 10;
    if (!rows.length) {
      text("还没有公告", a.x + a.w / 2, a.y + a.h / 2 - 8, 10, "#9A8464");
    }
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i], y = Math.round(a.y + row.y - scroll);
      if (y > a.y + a.h || y + row.h + 4 < a.y) continue;
      var e = row.e;
      var tag = row.isNew ? "NEW" : "";
      var tw2 = tag ? measure(tag, 9) + 6 : 0;
      lt("v" + String(e.version || ""), x0, y + 3, 10, "#8A5A2A", true);
      if (tag) lt(tag, x0 + W2 - measure(tag, 9), y + 3, 9, "#B03A2A");
      lt(String(e.date || ""), x0, y + 14, 9, "#9A8464");
      var ly = y + 25;
      for (var j = 0; j < row.lines.length; j++) { lt(row.lines[j], x0, ly, 10, "#3A2A18"); ly += 10; }
      /* 长条目：默认只显示前 4 行，点这里展开全文 / 收起 */
      if (row.hasMore || row.open) {
        var by = y + 25 + row.lines.length * 10 + 4;
        var label = row.open ? "收起 ▴" : "展开全文 ▾";
        var bw = measure(label, 10) + 2;
        lt(label, x0, by, 10, "#8A5A2A", true);
        c.fillStyle = "rgba(138,90,42,.55)";
        c.fillRect(x0, by + 6, bw, 0.8);
        moreHits.push({ x: x0 - 8, y: by - 10, w: bw + 16, h: 22, key: row.key, open: row.open });
      }
      var sy = y + row.h + 3;
      c.fillStyle = "rgba(150,120,80,.42)"; c.fillRect(x0, sy, W2, 1);
      c.fillStyle = "rgba(255,255,255,.35)"; c.fillRect(x0, sy + 1, W2, 1);
    }
    c.restore();
    var max = maxScroll();
    if (max > 0) {
      var th = Math.max(10, Math.floor(a.h * a.h / (contentH || a.h))), ty = a.y + Math.round((a.h - th) * Math.min(1, scroll / max));
      c.fillStyle = "rgba(0,0,0,.5)"; c.fillRect(a.x + a.w - 3, a.y, 2, a.h);
      c.fillStyle = "#C0B090"; c.fillRect(a.x + a.w - 3, ty, 2, th);
    }
  }

  function drawFull(now) {
    var c = ctx, p = panelRect(), cx = vw / 2, cy = vh / 2;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, vw, vh);
    var K = Math.max(1, Math.min(2, p.w * 0.4 / (from ? from.w : 54)));

    if (mode === "drop") {
      var t = now - dropT0, F = from;
      if (t >= NT.drop + NT.grow) { mode = "open"; drawFull(now); return; }/*__FY_FLASH_FIX__*/
      c.fillStyle = "rgba(0,0,0," + (0.5 * Math.min(1, t / NT.drop)).toFixed(3) + ")"; c.fillRect(0, 0, vw, vh);
      if (t < NT.drop) {
        var x = cx, y = cy, ang = 0, k = K;
        if (t < NT.fall) {
          var u = t / NT.fall;
          x = F.x + (cx - F.x) * (1 - (1 - u) * (1 - u)); y = F.y + (cy - F.y) * u * u;
          k = 1 + (K - 1) * u; ang = F.ang + (0.16 - F.ang) * u;
        } else if (t < NT.fall + NT.b1) {
          var u1 = (t - NT.fall) / NT.b1, H1 = Math.min(26, Math.max(0, cy - F.y) * 0.22);
          y = cy - H1 * 4 * u1 * (1 - u1); ang = 0.16 - 0.22 * u1;
        } else {
          var u2 = (t - NT.fall - NT.b1) / NT.b2, H2 = Math.min(8, Math.max(0, cy - F.y) * 0.07);
          y = cy - H2 * 4 * u2 * (1 - u2); ang = -0.06 * (1 - u2);
        }
        /* 飞入的一直是「合着的书」，不再有木牌 */
        c.save(); c.translate(x, y); c.rotate(ang); c.scale(k, k);
        if (F.chain > 3) {
          c.save(); c.globalAlpha = Math.max(0, 1 - t / NT.fall);
          var cl = Math.min(8, F.chain);
          chain(c, -F.w / 2 + 8, -F.h / 2 - cl, -F.h / 2);
          chain(c, F.w / 2 - 9, -F.h / 2 - cl, -F.h / 2);
          c.restore();
        }
        drawBook({ x: -F.w / 2, y: -F.h / 2, w: F.w, h: F.h }, 0, now, true);
        c.restore();
      } else {
        var u = (t - NT.drop) / NT.grow, bw = F.w * K, bh = F.h * K;
        /* 先落定放大到书本尺寸，再翻封面、露出书页 */
        var e1 = ease(clamp01(u / 0.35));
        var rr = { x: cx - bw / 2 + (p.x - (cx - bw / 2)) * e1,
                   y: cy - bh / 2 + (p.y - (cy - bh / 2)) * e1,
                   w: bw + (p.w - bw) * e1, h: bh + (p.h - bh) * e1 };
        var o = u < 0.28 ? 0 : easeIO(clamp01((u - 0.28) / 0.72));
        drawBook(rr, o, now);
      }
      return;
    }

    if (mode === "close") {
      var ct = now - closeT0, F2 = from;
      if (ct >= NT.shrink + NT.fly) { toSign(); return; }
      if (ct < NT.shrink) {
        var u3 = clamp01(ct / NT.shrink), bw2 = F2.w * K, bh2 = F2.h * K;
        var e3 = ease(clamp01((u3 - 0.42) / 0.58));
        var r3 = { x: p.x + (cx - bw2 / 2 - p.x) * e3, y: p.y + (cy - bh2 / 2 - p.y) * e3,
                   w: p.w + (bw2 - p.w) * e3, h: p.h + (bh2 - p.h) * e3 };
        c.fillStyle = "rgba(0,0,0,.5)"; c.fillRect(0, 0, vw, vh);
        /* 封面先合上（前 55%），之后才开始缩小 */
        var o3 = 1 - easeIO(clamp01(u3 / 0.55));
        drawBook(r3, o3, now);
      } else {
        var u4 = easeIO((ct - NT.shrink) / NT.fly);
        c.fillStyle = "rgba(0,0,0," + (0.5 * (1 - u4)).toFixed(3) + ")"; c.fillRect(0, 0, vw, vh);
        var P = signPose(now);
        /* from.x / from.y 是吊牌中心的视口坐标；旧代码用 signPose 的局部坐标，
           会把书飞到屏幕左上角再瞬间跳回右上角——这是关闭动画最明显的错位。 */
        var fx = cx + (F2.x - cx) * u4, fy = cy + (F2.y - cy) * u4;
        c.save(); c.translate(fx, fy); c.rotate(P.ang * u4);
        c.scale(K + (1 - K) * u4, K + (1 - K) * u4);
        if (F2.chain > 3 && u4 > 0.6) {
          c.save(); c.globalAlpha = (u4 - 0.6) / 0.4;
          var cl2 = Math.min(8, F2.chain);
          chain(c, -F2.w / 2 + 8, -F2.h / 2 - cl2, -F2.h / 2);
          chain(c, F2.w / 2 - 9, -F2.h / 2 - cl2, -F2.h / 2);
          c.restore();
        }
        drawBook({ x: -F2.w / 2, y: -F2.h / 2, w: F2.w, h: F2.h }, 0, now, true);
        c.restore();
      }
      return;
    }

    /* 展开：整本书 */
    c.fillStyle = "rgba(0,0,0,.5)"; c.fillRect(0, 0, vw, vh);
    drawBook(p, 1, now);
    /* 页眉：书名 + 页码 */
    c.textAlign = "center"; c.textBaseline = "middle";
    c.font = "bold 12px 'Game CJK','PingFang SC','Microsoft YaHei',sans-serif";
    c.fillStyle = "#5A3E22";
    c.fillText("方域纪元 · 更新日志", p.x + p.w / 2 + 4, p.y + 12);
    c.font = "9px 'Game CJK',sans-serif"; c.fillStyle = "#8A6A44";
    c.fillText("第 " + (1 + Math.floor(scroll / Math.max(1, p.h - 40))) + " 页", p.x + p.w - 22, p.y + p.h - 10);
    c.textAlign = "start";
    /* 关闭 */
    c.fillStyle = "rgba(0,0,0,.35)"; c.fillRect(p.x + p.w - 24, p.y + 5, 16, 16);
    c.strokeStyle = "#C0B090"; c.lineWidth = 1; c.strokeRect(p.x + p.w - 23.5, p.y + 5.5, 15, 15);
    c.font = "bold 12px 'Game CJK',sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
    c.fillStyle = "#FFFFFF"; c.fillText("×", p.x + p.w - 16, p.y + 13);
    c.textAlign = "start";
    /* 签到活动 */
    c.fillStyle = "#B8860B"; c.fillRect(p.x + 18, p.y + 4, 58, 17);
    c.strokeStyle = "#101010"; c.strokeRect(p.x + 18.5, p.y + 4.5, 57, 16);
    c.font = "bold 10px 'Game CJK',sans-serif"; c.fillStyle = "#20160A";
    c.fillText("签到活动", p.x + 24, p.y + 13);
  }

  function onPanelDown(e) {
    press = null;
    if (mode === "drop") { dropT0 = performance.now() - NT.drop - NT.grow; return; }
    if (mode !== "open") return;
    var r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, p = panelRect();
    if (x >= p.x + p.w - 27 && x <= p.x + p.w - 4 && y >= p.y + 1 && y <= p.y + 27) { closeBoard(); return; }
    if (x >= p.x && x <= p.x + 82 && y >= p.y && y <= p.y + 26) {
      toSign();
      setTimeout(function () { try { W.__fyCheckin && W.__fyCheckin.open(); } catch (er) { } }, 60);
      return;
    }
    /* 「展开全文 / 收起」：命中就切换并重排，不进拖拽逻辑 */
    for (var i2 = 0; i2 < moreHits.length; i2++) {
      var b = moreHits[i2];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
        if (b.open) delete expanded[b.key]; else expanded[b.key] = 1;
        fillRows();
        scroll = Math.max(0, Math.min(maxScroll(), scroll));
        return;
      }
    }
    var a = { x: p.x + 8, y: p.y + 28, w: p.w - 16, h: p.h - 36 };
    if (x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h) {
      drag = { y: y, s: scroll };
      press = { y: y, row: rowAt(x, y) };
      return;
    }
    if (x < p.x || x > p.x + p.w || y < p.y || y > p.y + p.h) closeBoard();
  }
  function onPanelMove(e) {
    if (!drag || mode !== "open") return;
    var r = el.getBoundingClientRect();
    scroll = Math.max(0, Math.min(maxScroll(), drag.s - (e.clientY - r.top - drag.y)));
  }

  /* ---------------- 显示 / 隐藏 ---------------- */
  function hide() {
    if (!el) return;
    if (mode !== "sign") return;
    if (!hidden) { el.style.display = "none"; hidden = true; }
  }

  function show(g) {
    var cv = g.canvas;
    if (!cv) { hide(); return; }
    var cr = cv.getBoundingClientRect();
    var r = layout(g, cr.width);
    var gw = (g.screen && g.screen.width) || g.width || 1280;
    var s2 = cr.width > 0 ? cr.width / gw : 1;
    if (!(s2 > 0.05)) s2 = 1;
    sc = s2;
    rect = r;

    var CW = r.w + PAD * 2;
    var CH = (r.y + r.h + GAP + BTN_H - r.top) + BOT;
    var pxW = Math.max(24, Math.round(CW * s2));
    var pxH = Math.max(24, Math.round(CH * s2));
    if (el.width !== Math.round(pxW * dpr) || el.height !== Math.round(pxH * dpr)) {
      el.width = Math.round(pxW * dpr);
      el.height = Math.round(pxH * dpr);
    }
    el.style.width = pxW + "px";
    el.style.height = pxH + "px";
    el.style.left = Math.round(cr.right - CW * s2) + "px";
    el.style.top = Math.round(cr.top + r.top * s2) + "px";
    el.style.right = "auto";
    if (hidden) {
      /* 尺寸/位置/画布内容都换好后再显示，避免旧的全屏画布与新牌子同帧叠影。 */
      hidden = false;
      el.style.display = "none";
      W.requestAnimationFrame(function () { if (!hidden && mode === "sign") el.style.display = "block"; });
    }
  }

  /* ---------------- 主循环 ---------------- */
  /* 只在真正的标题屏显示公告牌/签到。
     旧判据是「按钮标签命中任意一个常用词 或 按钮数≥6」，于是视频设置、
     更多选项、存档列表这些按钮多的界面全被当成标题屏，牌子和签到就浮上去了。
     引擎的标题屏类带 isTitle=!0，用它精确判定；ghost 兜底对象显式标 __fyGhost。 */
  function onTitle(g) {
    var s = g && g.screen;
    if (!s) return false;
    if (s.isTitle === true || s.__fyGhost === true) return true;
    /* 极端兜底：引擎尚未给出 isTitle 时，要求「单人游戏 + 多人游戏」同时在场才算标题屏 */
    var ws = s.widgets || [], hit = {};
    for (var i = 0; i < ws.length; i++) { var _l = ws[i] && ws[i].label; if (_l) hit[_l] = 1; }
    return !!(hit["单人游戏"] && hit["多人游戏"]);
  }

  /* 引擎实例在启动完成前是空的（window.__game 由启动函数最后一步赋值）。
     此时用 #ui 画布兜底定位，否则整个公告牌——签到的唯一入口——
     会在标题屏一直不出现，用户看到的就是「签到没了 / 用不了」。 */
  function ghostGame() {
    var cv = D.getElementById("ui");
    if (!cv) return null;
    var r = cv.getBoundingClientRect();
    if (!(r.width > 200 && r.height > 200)) return null;
    return { canvas: cv, width: r.width, screen: { width: r.width, isTitle: true, __fyGhost: true, widgets: [{ label: "皮肤" }] } };
  }

  /* 有没有面板盖在标题屏上（论坛大厅 / 皮肤库 / 控制台 / 账号 / 签到 …）。
     这些界面都是 z-index ≥ 200 的 fixed/absolute 大块，公告牌在 z=120，
     只要有任意一块占住屏幕三成以上，就把牌子收起来——否则它会浮在面板顶上还能点，
     用户看到的就是「UI 错位」。结果缓存 160ms，避免每帧遍历 DOM。 */
  var ovAt = 0, ovVal = false;
  function overlayOpen() {
    var now = Date.now();
    if (now - ovAt < 160) return ovVal;
    ovAt = now; ovVal = false;
    try {
      var vw = W.innerWidth || 1, vh = W.innerHeight || 1, min = vw * vh * 0.3;
      var all = D.body.getElementsByTagName("div"), i;
      for (i = 0; i < all.length; i++) {
        var e = all[i], id = e.id;
        if (id === "container" || id === "root") continue;
        var st = W.getComputedStyle(e);
        if (st.display === "none" || st.visibility === "hidden" || st.opacity === "0") continue;
        if (st.position !== "fixed" && st.position !== "absolute") continue;
        var z = parseInt(st.zIndex, 10);
        if (!(z >= 200)) continue;
        var r = e.getBoundingClientRect();
        if (r.width * r.height < min) continue;
        if (r.bottom <= 0 || r.right <= 0 || r.top >= vh || r.left >= vw) continue;
        ovVal = true; break;
      }
    } catch (err) { }
    return ovVal;
  }

  function frame(now) {
    W.requestAnimationFrame(frame);
    if (mode !== "sign") {
      /* 面板展开到一半时论坛/皮肤库被打开：直接收回去，别把木牌留在别人脸上 */
      if (overlayOpen()) { mode = "sign"; scroll = 0; drag = null; hide(); return; }
      drawFull(now); return;
    }
    var g = W.__game;
    if (!g || !g.canvas) g = ghostGame();
    if (!g) { hide(); return; }
    var modal = false;
    try {
      modal = !!(W.__fyCommunity && W.__fyCommunity.open_) || !!(W.__fyCheckin && W.__fyCheckin.open_) || !!(W.__skinPicker && W.__skinPicker.open_);
    } catch (e) { }

    if (!onTitle(g) || modal || overlayOpen()) { hide(); return; }

    var ci = null;
    try { ci = W.__fyCommunity && W.__fyCommunity.info; } catch (e) { }
    canClaim = !!(ci && ci.state && ci.state.canClaim);

    ensureCanvas();
    show(g);
    loadLatest();
    draw(now);
  }

  ensureCanvas();
  W.requestAnimationFrame(frame);

  W.__fySign = {
    el: function () { return el; },
    layout: layout,
    state: function () {
      return { hot: hot, canClaim: canClaim, latest: latest, seen: seen, hover: hover, rect: rect, mode: mode, scroll: scroll,
               rows: rows.length, contentH: contentH, expanded: Object.keys(expanded), hits: moreHits.slice(0, 4) };
    },
    markSeen: markSeen,
    open: open,
    openLog: openBoard,
    closeLog: closeBoard,
    _draw: draw,
    get visible() { return !!(el && el.style.display !== "none"); }
  };
})();
