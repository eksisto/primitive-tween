/*
 * player.js — 聚合/分散动画播放器（复刻 tweens.geometrize.co.uk 的
 * SingleImageTweener 时间轴，逐条对照其 Haxe 编译产物实现）。
 *
 * createTweenPlayer 为完全自包含的工厂函数（不引用任何外部变量），
 * 导出器会把它的函数源码原样内联进导出的网页，保证预览与导出效果一致。
 *
 * 五阶段时间轴（循环模式，默认参数下与原版逐秒一致）：
 *   t=0     涌现与聚合：形状从 0.001 缩放"冒出"（3s，Quad.easeOut），
 *           同时从随机偏移位置漂回原位（5s，Quad.easeIn）；
 *           启动延迟 = 亮度(0.299R+0.587G+0.114B) × (2~3s 随机系数)
 *           + 批次次序权重 —— 暗色先浮现，如照片显影。
 *   t=10    波次收缩：1.5s 缩至 0.5 倍（Quart.easeInOut，按亮度错峰 0~1s）。
 *   t=11.5  爆炸：弹回原尺寸（3s，Quad.easeOut），位置向 ±500 三维随机
 *           方向炸开（5s，Quad.easeInOut，含透视缩放）；
 *           3s 后颜色在 1s 内褪为 50% 灰（Quad.easeOut）。
 *   t=12.5  熄灭：1.5s 缩至 0.01 倍并淡出至透明（Quart.easeInOut，亮度波次）。
 *   t=15.5  黑场结束，重掷随机进入下一轮。
 *
 * data:   { w, h, shapes: [{ t, p, c:[r,g,b], a }] }  归一化坐标
 * config: {
 *   mode 'loop'|'once'（once = 播放到定格后停止）
 *   moveDur / scaleDur / holdDur   归位、浮现、定格时长（秒）
 *   explodeDist   爆炸/涌现偏移（相对 max(w,h)，原版 500/800=0.625）
 *   grayFade      爆炸后是否褪灰
 *   lumStagger    是否按亮度错峰
 *   reseed        每轮循环重掷随机（原版每轮不重样）
 *   seed / bg / autoplay / clickReplay / reducedMotion / onProgress
 * }
 */
function createTweenPlayer(host, data, userConfig) {
  'use strict';

  var config = {
    mode: 'loop',
    moveDur: 5,        // 归位时长
    scaleDur: 3,       // 浮现时长
    holdDur: 2,        // 定格时长
    imageScale: 0.75,  // 图片长边占视口高度的比例（原版：图片像素坐标直接作世界单位，
                       // 视口高 ≈663 单位，名画长边约 500 → 图片只占屏幕一部分）
    explodeDist: 1.0,  // 散布距离（× 图片长边；原版 ±500 ≈ ±1 倍长边，铺满整个页面）
    grayFade: true,
    lumStagger: true,
    reseed: true,
    still: false,      // 静态拼装：形状直接画在生成位置（生成过程预览用，play/replay 自动退出）
    seed: 7,
    bg: '#000000',
    autoplay: true, clickReplay: true, reducedMotion: true,
    onProgress: null
  };
  if (userConfig) {
    for (var k0 in userConfig) {
      if (Object.prototype.hasOwnProperty.call(userConfig, k0) && typeof userConfig[k0] !== 'function') {
        config[k0] = userConfig[k0];
      }
    }
    if (typeof userConfig.onProgress === 'function') config.onProgress = userConfig.onProgress;
  }

  var shapes = (data && data.shapes) || [];

  /* ---------- 工具 ---------- */

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
  function lerp(a, b, u) { return a + (b - a) * u; }
  // 缓动族：与原版一致（Quad.easeOut/In/InOut、Quart.easeInOut）
  function quadOut(u) { var v = clamp01(u); return 1 - (1 - v) * (1 - v); }
  function quadIn(u) { var v = clamp01(u); return v * v; }
  function quadInOut(u) {
    var v = clamp01(u);
    return v < 0.5 ? 2 * v * v : 1 - 2 * (1 - v) * (1 - v);
  }
  function quartInOut(u) {
    var v = clamp01(u);
    return v < 0.5 ? 8 * v * v * v * v : 1 - 8 * (1 - v) * (1 - v);
  }

  /* ---------- 画布 ---------- */

  var canvas, ctx, dpr = 1;
  if (host && host.tagName && host.tagName.toLowerCase() === 'canvas') {
    canvas = host;
  } else {
    canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    if (host) {
      if (!host.style.position || host.style.position === 'static') host.style.position = 'relative';
      host.appendChild(canvas);
    }
  }
  ctx = canvas.getContext('2d');

  function resize() {
    var rect = canvas.getBoundingClientRect();
    var cssW = rect.width, cssH = rect.height;
    if (cssW < 2 || cssH < 2) return false;
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    var bw = Math.round(cssW * dpr), bh = Math.round(cssH * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw; canvas.height = bh;
      return true;
    }
    return false;
  }

  /* ---------- 时间轴（涌现聚合 → 定格 → 收缩 → 散开 → 黑场） ---------- */

  var DELAY_SPREAD = 3;      // 亮度错峰上限：intensity × (2 + rand) ≤ 3s
  var CONTRACT_DUR = 1.2;    // 收缩时长：先快后慢（Quad.easeOut）缩至 CONTRACT_SCALE
  var CONTRACT_SCALE = 0.5;  // 收缩目标大小
  var SCATTER_DUR = 3.8;     // 散开时长：先缓慢微膨胀，散开一段后一边散一边缩至 0
  var SWELL_FRACTION = 0.45; // 散开前期：微微膨胀的时间占比（膨胀放缓）
  var SHRINK_AT = 0.5;       // 从散开进度的 50% 起开始缩小至 0
  var GAP_DUR = 0.5;         // 全黑间隙（合计 ≈15.5s 一轮，与原版节奏一致）

  function timeline() {
    var once = config.mode === 'once';
    var inDur = Math.max(0.5, +config.moveDur || 5) + DELAY_SPREAD;
    var hold = Math.max(0, +config.holdDur || 0);
    var tl = { inDur: inDur, hold: hold, once: once };
    tl.contractStart = inDur + hold;                                      // 收缩开始（原版 t=10）
    tl.scatterStart = once ? Infinity : tl.contractStart + CONTRACT_DUR;  // 收缩结束立即散开
    tl.total = once ? (inDur + hold) : (tl.scatterStart + SCATTER_DUR + GAP_DUR);     // ≈15.5
    return tl;
  }

  /* ---------- 画布尺寸/形状质心 ---------- */

  function centroid(s) {
    var p = s.p;
    switch (s.t) {
      case 'tri': return [(p[0] + p[2] + p[4]) / 3, (p[1] + p[3] + p[5]) / 3];
      case 'rect': return [(p[0] + p[2]) / 2, (p[1] + p[3]) / 2];
      case 'bezier': return [(p[0] + p[4]) / 2, (p[1] + p[5]) / 2];
      default: return [p[0], p[1]];
    }
  }

  /* ---------- 每形状飞行参数（每轮由 seed+cycle 确定性重掷） ---------- */

  var flight = [];
  var flightCycle = -1;
  var flightShapesRef = null;
  var flightDirty = true;

  // still 模式复用正常绘制管线：延迟取负无穷使补间全部到位、偏移全为 0，
  // 形状即以原尺寸画在生成位置
  var STILL_FLIGHT = { delayS: -1e9, delayM: -1e9, ox: 0, oy: 0, dx: 0, dy: 0, dz: 0, delayC: 0, delayX: 0 };

  function rebuildFlight(cycle) {
    var n = shapes.length;
    flight = new Array(n);
    flightCycle = cycle;
    flightShapesRef = shapes;
    flightDirty = false;
    var rnd = mulberry32(((config.seed | 0) + cycle * 0x9E3779B9) >>> 0);
    // explodeDist 合法取值含 0（原位涌现、不散开），不能写成 `+x || 默认`
    var dist = config.explodeDist != null ? +config.explodeDist : 0.625;
    for (var i = 0; i < n; i++) {
      var s = shapes[i];
      var intensity = (0.299 * s.c[0] + 0.587 * s.c[1] + 0.114 * s.c[2]) / 255;
      var frac = n > 1 ? i / (n - 1) : 0;
      var mult = 2 + rnd();                                   // 原版 2 + Math.random()
      var offMag = quadInOut(frac);                           // 原版偏移 × Quad.easeInOut(批次进度)
      // 越大的形状动得越少、z 越浅：巨形（如天空底色）只在原位附近溶解，
      // 不许凑近相机膨胀成满屏巨影，也不许横穿整个视口；小形状保留完整纵深
      var ext = shapeExtent(s);
      var moveAmp = dist * (1 - 0.6 * Math.min(1, ext));
      var zAmp = dist * (1 - 0.75 * Math.min(1, ext));
      flight[i] = {
        delayS: config.lumStagger ? intensity * mult : rnd() * 1.5,          // 浮现延迟
        delayM: 0,                                            // movementDelay = delayS + frac×mult
        ox: (rnd() * 2 - 1) * dist * offMag,
        oy: (rnd() * 2 - 1) * dist * offMag,
        dx: (rnd() * 2 - 1) * moveAmp,
        dy: (rnd() * 2 - 1) * moveAmp,
        dz: (rnd() * 2 - 1) * zAmp,
        delayC: config.lumStagger ? intensity * rnd() : 0,    // 收缩错峰 0~1s
        delayX: config.lumStagger ? intensity * rnd() : 0     // 熄灭波次 0~1s
      };
      flight[i].delayM = flight[i].delayS + frac * mult;
    }
  }

  // 形状的最大归一化跨度（用于限制大形状的 z 深度）
  function shapeExtent(s) {
    var p = s.p;
    switch (s.t) {
      case 'ell': case 'rell': return Math.min(1, Math.max(Math.abs(p[2]), Math.abs(p[3])));
      case 'cir': return Math.min(1, Math.abs(p[2]));
      case 'rect': return Math.min(1, Math.max(Math.abs(p[2] - p[0]), Math.abs(p[3] - p[1])));
      case 'rrect': return Math.min(1, Math.max(Math.abs(p[2]), Math.abs(p[3])));
      case 'bezier': return Math.min(1, Math.abs(p[6]));
      case 'tri': {
        var xs = [p[0], p[2], p[4]], ys = [p[1], p[3], p[5]];
        return Math.min(1, Math.max(Math.max.apply(null, xs) - Math.min.apply(null, xs),
                                    Math.max.apply(null, ys) - Math.min.apply(null, ys)));
      }
    }
    return 1;
  }

  /* ---------- 绘制 ---------- */

  var styleCache = new Map();
  function styleOf(s) {
    var v = styleCache.get(s);
    if (!v) {
      v = 'rgba(' + s.c[0] + ',' + s.c[1] + ',' + s.c[2] + ',' + (s.a / 255).toFixed(4) + ')';
      styleCache.set(s, v);
    }
    return v;
  }
  function grayStyleOf(s, g) {
    // 褪向 50% 灰（原版 color → 0.5,0.5,0.5）
    var r = Math.round(lerp(s.c[0], 128, g));
    var gg = Math.round(lerp(s.c[1], 128, g));
    var b = Math.round(lerp(s.c[2], 128, g));
    return 'rgba(' + r + ',' + gg + ',' + b + ',' + (s.a / 255).toFixed(4) + ')';
  }

  /* 形状绘制在"图片像素空间"（0..IW / 0..IH），与世界单位的换算由外层变换完成 */
  function drawShape(s, IW, IH) {
    var p = s.p;
    switch (s.t) {
      case 'tri':
        ctx.beginPath();
        ctx.moveTo(p[0] * IW, p[1] * IH);
        ctx.lineTo(p[2] * IW, p[3] * IH);
        ctx.lineTo(p[4] * IW, p[5] * IH);
        ctx.closePath();
        ctx.fill();
        break;
      case 'rect':
        ctx.fillRect(p[0] * IW, p[1] * IH, (p[2] - p[0]) * IW, (p[3] - p[1]) * IH);
        break;
      case 'ell':
        ctx.beginPath();
        ctx.ellipse(p[0] * IW, p[1] * IH, Math.abs(p[2] * IW), Math.abs(p[3] * IH), 0, 0, 6.283185307179586);
        ctx.fill();
        break;
      case 'cir':
        ctx.beginPath();
        ctx.arc(p[0] * IW, p[1] * IH, Math.abs(p[2] * IW), 0, 6.283185307179586);
        ctx.fill();
        break;
      case 'rrect':
        ctx.save();
        ctx.translate(p[0] * IW, p[1] * IH);
        ctx.rotate(p[4]);
        ctx.fillRect(-Math.abs(p[2] * IW) / 2, -Math.abs(p[3] * IH) / 2, Math.abs(p[2] * IW), Math.abs(p[3] * IH));
        ctx.restore();
        break;
      case 'rell':
        ctx.beginPath();
        ctx.ellipse(p[0] * IW, p[1] * IH, Math.abs(p[2] * IW), Math.abs(p[3] * IH), p[4], 0, 6.283185307179586);
        ctx.fill();
        break;
      case 'bezier':
        ctx.beginPath();
        ctx.moveTo(p[0] * IW, p[1] * IH);
        ctx.quadraticCurveTo(p[2] * IW, p[3] * IH, p[4] * IW, p[5] * IH);
        ctx.lineWidth = Math.max(0.5, p[6] * IW);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
        break;
    }
  }

  var t = 0;
  var compareOn = false, compareImg = null;

  /* 原版透视：相机距 800，世界单位 = 图片像素（长边 ≈500），z 以图片长边为单位 */
  var CAM = 1.6;

  function render() {
    var W = canvas.width, H = canvas.height;
    if (W < 2 || H < 2) return;
    var tl = timeline();
    var moveDur = Math.max(0.1, +config.moveDur || 5);
    var scaleDur = Math.max(0.1, +config.scaleDur || 3);

    // 原版每轮 init() 重掷随机
    var cycle = (tl.once || !config.reseed) ? 0 : cycleBase;
    if (!config.still && (cycle !== flightCycle || shapes !== flightShapesRef || flightDirty)) rebuildFlight(cycle);

    if (config.bg && config.bg !== 'transparent') {
      ctx.fillStyle = config.bg;
      ctx.fillRect(0, 0, W, H);
    } else {
      ctx.clearRect(0, 0, W, H);
    }

    // 视口(整块画布) ⊃ 图片：图片长边 = imageScale × 视口高，居中放置
    var imgMax = (+config.imageScale || 0.75) * H;
    var k = imgMax / Math.max(data.w || 1, data.h || 1);
    var imgW = (data.w || 1) * k, imgH = (data.h || 1) * k;
    var ox0 = (W - imgW) / 2, oy0 = (H - imgH) / 2;

    if (compareOn && compareImg && compareImg.complete && compareImg.naturalWidth) {
      ctx.drawImage(compareImg, ox0, oy0, imgW, imgH);
      return;
    }

    for (var i = 0; i < shapes.length; i++) {
      var s = shapes[i];
      var f = config.still ? STILL_FLIGHT : flight[i];
      if (!f) continue;
      var c = centroid(s);
      var cx = ox0 + c[0] * imgW, cy = oy0 + c[1] * imgH;

      /* 位置：聚合期漂回原位；收缩+停顿期位置完全冻结；散开期从冻结位置
         向各自随机方向散开（上方的元素也可能向下）。
         偏移以图片长边为单位（原版 ±500 ≈ ±1 倍长边，散布铺满整个视口） */
      var px, py, z;
      var kpHome = quadIn((Math.min(t, tl.contractStart) - f.delayM) / moveDur);
      var hx = cx + f.ox * (1 - kpHome) * imgMax;
      var hy = cy + f.oy * (1 - kpHome) * imgMax;
      if (t < tl.scatterStart) {
        px = hx; py = hy; z = 0;
      } else {
        // 散开速度：先慢、再缓缓加速（Quad.easeIn）
        var ks = quadIn((t - tl.scatterStart) / SCATTER_DUR);
        px = hx + f.dx * ks * imgMax;
        py = hy + f.dy * ks * imgMax;
        z = f.dz * ks;
      }

      /* 大小：浮现 0→1；收缩 1→0.5 先快后慢（Quad.easeOut）后停顿不动；
         散开开始时微微膨胀（回弹略超原大小再落回），散开一段后一边继续散
         一边缩小至 0 */
      var sc;
      if (t < tl.contractStart) {
        sc = quadOut((t - f.delayS) / scaleDur);
      } else if (t < tl.scatterStart) {
        sc = lerp(1, CONTRACT_SCALE, quadOut((t - tl.contractStart) / CONTRACT_DUR));
      } else {
        var u = clamp01((t - tl.scatterStart) / SCATTER_DUR);
        if (u < SWELL_FRACTION) {
          var su = u / SWELL_FRACTION;
          var base = su * su * (3 - 2 * su);                     // 平滑 S 曲线：增长缓慢均匀
          var g = base + 0.45 * Math.sin(Math.PI * su);          // 中段微微超过原大小（峰值 ≈1.08 倍）
          sc = lerp(CONTRACT_SCALE, 1, g);
        } else if (u < SHRINK_AT) {
          sc = 1;
        } else {
          sc = 1 - quadIn((u - SHRINK_AT) / (1 - SHRINK_AT));
        }
      }

      var alphaMul = 1;
      var persp = CAM / (CAM - z);
      if (persp > 1.4) persp = 1.4;   // 封顶：防止朝相机飞的超大形状膨胀吞没画面
      // 靠近相机时淡出，读作"从眼前掠过"而非凭空出现一块巨影
      if (z > 0.6) alphaMul *= clamp01(1 - (z - 0.6) / 0.4);
      if (sc * persp < 0.004 || alphaMul < 0.02) continue;

      var gray = (!config.still && config.grayFade) ? clamp01((t - tl.scatterStart) / (SCATTER_DUR * 0.65)) : 0;

      ctx.save();
      ctx.globalAlpha = alphaMul;
      ctx.translate(px, py);
      var m = sc * persp;
      ctx.scale(m, m);
      // drawShape 用图片局部坐标（从 0 起），这里只减局部质心；
      // ox0/oy0 已包含在世界位置 px/py 里
      ctx.translate(-(c[0] * imgW), -(c[1] * imgH));
      if (s.t === 'bezier') ctx.strokeStyle = gray > 0 ? grayStyleOf(s, gray) : styleOf(s);
      else ctx.fillStyle = gray > 0 ? grayStyleOf(s, gray) : styleOf(s);
      drawShape(s, imgW, imgH);
      ctx.restore();
    }
  }

  /* ---------- 播放循环 ---------- */

  var playing = false, rafId = 0, lastMs = 0;
  var cycleBase = 0;   // 每绕一轮 +1：配合 reseed 让每轮飞行参数都不同

  function emit() {
    if (config.onProgress) {
      var tl = timeline();
      var phase = 'gap';
      if (t < tl.inDur) phase = 'in';
      else if (t < tl.contractStart) phase = 'hold';
      else if (t < tl.scatterStart) phase = 'contract';
      else if (t < tl.scatterStart + SCATTER_DUR) phase = 'scatter';
      config.onProgress({
        t: t, total: tl.total, frac: tl.total ? clamp01(t / tl.total) : 0,
        phase: phase, playing: playing
      });
    }
  }

  function tick(ms) {
    rafId = 0;
    if (!playing) return;
    var dt = Math.min(0.1, (ms - lastMs) / 1000);
    lastMs = ms;
    t += dt;
    var tl = timeline();
    if (t >= tl.total) {
      if (tl.once) {
        t = tl.total;
        playing = false;
        render();
        emit();
        return;
      }
      t = t % tl.total;
      cycleBase++;   // 新一轮：配合 reseed 重掷随机
    }
    render();
    emit();
    rafId = requestAnimationFrame(tick);
  }

  function startClock() {
    if (playing && !rafId) {
      lastMs = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  }

  /* ---------- 公共 API ---------- */

  var api = {
    play: function () { config.still = false; playing = true; startClock(); emit(); },
    pause: function () {
      playing = false;
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      emit();   // 让界面立即拿到 playing=false，避免播放/暂停图标与 aria 标签滞留旧态
    },
    toggle: function () { if (playing) api.pause(); else api.play(); },
    replay: function () { config.still = false; t = 0; cycleBase = 0; playing = true; startClock(); render(); emit(); },
    seek: function (frac) {
      t = clamp01(frac) * timeline().total;
      render(); emit();
    },
    // 聚合完成时刻占整轮的比例（生成过程预览停在定格中点；once 模式停在片尾）。
    // 时间轴常量只在 timeline() 一处定义，外界一律经由本方法换算，勿自行复制
    assembledFrac: function () {
      var tl = timeline();
      return tl.once ? 1 : (tl.inDur + tl.hold * 0.5) / tl.total;
    },
    setShapes: function (nd) {
      data = nd;
      shapes = (nd && nd.shapes) || [];
      styleCache.clear();
      flightShapesRef = null;   // 强制重建
      resize();
      render();
    },
    setConfig: function (partial) {
      var flightKeys = { seed: 1, lumStagger: 1, explodeDist: 1 };
      var needClamp = false;
      for (var k in partial) {
        if (!Object.prototype.hasOwnProperty.call(partial, k)) continue;
        if (flightKeys[k] && partial[k] !== config[k]) flightDirty = true;
        if ((k === 'mode' || k === 'moveDur' || k === 'scaleDur' || k === 'holdDur') &&
            partial[k] !== config[k]) needClamp = true;
        config[k] = partial[k];
      }
      if (needClamp && t > timeline().total) api.seek(1);
      if (!playing) render();
      emit();
    },
    get progress() {
      var tl = timeline();
      return tl.total ? clamp01(t / tl.total) : 0;
    },
    get playing() { return playing; },
    // 按住看原图：把原图绘制在图片应在的位置（与聚合完成画面对位）
    setCompare: function (on, img) {
      compareOn = !!on;
      if (img) compareImg = img;
      if (!playing) render();
    },
    destroy: function () {
      api.pause();
      if (ro) ro.disconnect();
      if (clickEl) clickEl.removeEventListener('click', onClick);
    }
  };

  /* ---------- 自适应尺寸 / 交互 ---------- */

  function onClick() { api.replay(); }
  var clickEl = canvas;
  if (config.clickReplay !== false) clickEl.addEventListener('click', onClick);

  var ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(function () {
    if (resize()) render();
  }) : null;
  if (ro) ro.observe(canvas);
  resize();

  var reduceMotion = config.reducedMotion !== false &&
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (reduceMotion) {
    var tl0 = timeline();
    t = tl0.once ? tl0.total : tl0.contractStart;   // 静止呈现聚合完成画面
    render();
    emit();
  } else if (config.autoplay !== false && shapes.length) {
    api.play();
  } else {
    render();
  }

  return api;
}
