/*
 * primitive.js — fogleman/primitive (Go, MIT) 核心算法的 JavaScript 移植。
 *
 * 与原实现的对应关系：
 *   worker.go / state.go  →  createModel().step()      （随机候选 + 爬山）
 *   optimize.go           →  hillClimb()               （age 重置式爬山）
 *   core.go               →  computeColor / differencePartial / drawLines
 *   triangle/rectangle/ellipse/quadratic.go → rasterize 系列函数
 *
 * 适配：在主线程分片运行（step 为纯函数式状态机，无需 Worker，
 * file:// 打开也可用）。评估与提交使用同一条整数混合公式，
 * 保证「预测分数 == 提交后分数」。
 */
(function (global) {
  'use strict';

  /* ---------------- 随机数 ---------------- */

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Box-Muller，对应 Go 的 rnd.NormFloat64()
  function gaussFactory(rnd) {
    var has = false, val = 0;
    return function () {
      if (has) { has = false; return val; }
      var u, v, s;
      do { u = rnd() * 2 - 1; v = rnd() * 2 - 1; s = u * u + v * v; } while (s >= 1 || s === 0);
      var m = Math.sqrt(-2 * Math.log(s) / s);
      val = v * m; has = true;
      return u * m;
    };
  }

  function ri(rnd, n) { return Math.floor(rnd() * n); }
  function clamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }
  function gi(rnd, g) { return Math.round(g() * 16); } // int(NormFloat64()*16)

  var TYPES = ['tri', 'rect', 'ell', 'cir', 'rrect', 'bezier', 'rell'];

  /* ---------------- 形状生成 / 突变 / 有效性 ---------------- */

  function randomShape(type, rnd, w, h) {
    switch (type) {
      case 'tri': {
        var x1 = ri(rnd, w), y1 = ri(rnd, h);
        return { t: 'tri', p: [x1, y1,
          x1 + ri(rnd, 31) - 15, y1 + ri(rnd, 31) - 15,
          x1 + ri(rnd, 31) - 15, y1 + ri(rnd, 31) - 15] };
      }
      case 'rect': {
        var x = ri(rnd, w), y = ri(rnd, h);
        return { t: 'rect', p: [x, y, clamp(x + ri(rnd, 32) + 1, 0, w - 1), clamp(y + ri(rnd, 32) + 1, 0, h - 1)] };
      }
      case 'ell':
        return { t: 'ell', p: [ri(rnd, w), ri(rnd, h), ri(rnd, 32) + 1, ri(rnd, 32) + 1] };
      case 'cir':
        return { t: 'cir', p: [ri(rnd, w), ri(rnd, h), ri(rnd, 32) + 1] };
      case 'rrect':
        return { t: 'rrect', p: [ri(rnd, w), ri(rnd, h), ri(rnd, 32) + 1, ri(rnd, 32) + 1, ri(rnd, 360)] };
      case 'rell':
        return { t: 'rell', p: [rnd() * w, rnd() * h, rnd() * 32 + 1, rnd() * 32 + 1, rnd() * 360] };
      case 'bezier': {
        var bx = rnd() * w, by = rnd() * h;
        var x2 = bx + rnd() * 40 - 20, y2 = by + rnd() * 40 - 20;
        return { t: 'bezier', p: [bx, by, x2, y2, x2 + rnd() * 40 - 20, y2 + rnd() * 40 - 20, 0.5] };
      }
    }
  }

  function triAngleAt(ax, ay, bx, by, cx, cy) {
    var ux = bx - ax, uy = by - ay, vx = cx - ax, vy = cy - ay;
    var du = Math.sqrt(ux * ux + uy * uy), dv = Math.sqrt(vx * vx + vy * vy);
    if (du === 0 || dv === 0) return 0;
    var c = (ux * vx + uy * vy) / (du * dv);
    return Math.acos(clamp(c, -1, 1)) * 180 / Math.PI;
  }

  function shapeValid(s) {
    if (s.t === 'tri') {
      var p = s.p;
      var a1 = triAngleAt(p[0], p[1], p[2], p[3], p[4], p[5]);
      var a2 = triAngleAt(p[2], p[3], p[0], p[1], p[4], p[5]);
      var a3 = 180 - a1 - a2;
      return a1 > 15 && a2 > 15 && a3 > 15;
    }
    if (s.t === 'bezier') {
      var q = s.p;
      var d12 = (q[0] - q[2]) * (q[0] - q[2]) + (q[1] - q[3]) * (q[1] - q[3]);
      var d23 = (q[2] - q[4]) * (q[2] - q[4]) + (q[3] - q[5]) * (q[3] - q[5]);
      var d13 = (q[0] - q[4]) * (q[0] - q[4]) + (q[1] - q[5]) * (q[1] - q[5]);
      return d13 > d12 && d13 > d23;
    }
    return true;
  }

  function mutate(s, rnd, g, w, h) {
    var p = s.p, k;
    switch (s.t) {
      case 'tri': {
        k = ri(rnd, 3) * 2;
        p[k] = clamp(p[k] + gi(rnd, g), -16, w - 1 + 16);
        p[k + 1] = clamp(p[k + 1] + gi(rnd, g), -16, h - 1 + 16);
        break;
      }
      case 'rect': {
        k = ri(rnd, 2) * 2;
        p[k] = clamp(p[k] + gi(rnd, g), 0, w - 1);
        p[k + 1] = clamp(p[k + 1] + gi(rnd, g), 0, h - 1);
        break;
      }
      case 'ell': {
        k = ri(rnd, 3);
        if (k === 0) {
          p[0] = clamp(p[0] + gi(rnd, g), 0, w - 1);
          p[1] = clamp(p[1] + gi(rnd, g), 0, h - 1);
        } else if (k === 1) {
          p[2] = clamp(p[2] + gi(rnd, g), 1, w - 1);
        } else {
          p[3] = clamp(p[3] + gi(rnd, g), 1, h - 1);
        }
        break;
      }
      case 'cir': {
        if (ri(rnd, 3) === 0) {
          p[0] = clamp(p[0] + gi(rnd, g), 0, w - 1);
          p[1] = clamp(p[1] + gi(rnd, g), 0, h - 1);
        } else {
          p[2] = clamp(p[2] + gi(rnd, g), 1, w - 1);
        }
        break;
      }
      case 'rrect': {
        k = ri(rnd, 3);
        if (k === 0) {
          p[0] = clamp(p[0] + gi(rnd, g), 0, w - 1);
          p[1] = clamp(p[1] + gi(rnd, g), 0, h - 1);
        } else if (k === 1) {
          p[2] = clamp(p[2] + gi(rnd, g), 1, w - 1);
          p[3] = clamp(p[3] + gi(rnd, g), 1, h - 1);
        } else {
          p[4] += Math.round(g() * 32);
        }
        break;
      }
      case 'rell': {
        k = ri(rnd, 3);
        if (k === 0) {
          p[0] = clamp(p[0] + g() * 16, 0, w - 1);
          p[1] = clamp(p[1] + g() * 16, 0, h - 1);
        } else if (k === 2) {
          p[4] += g() * 32;
        } else {
          p[2] = clamp(p[2] + g() * 16, 1, w - 1);
          p[3] = clamp(p[3] + g() * 16, 1, h - 1);
        }
        break;
      }
      case 'bezier': {
        k = ri(rnd, 4);
        if (k === 3) {
          p[6] = clamp(p[6] + g(), 1, 16);
        } else {
          var m = k * 2;
          p[m] = clamp(p[m] + g() * 16, -16, w - 1 + 16);
          p[m + 1] = clamp(p[m + 1] + g() * 16, -16, h - 1 + 16);
        }
        break;
      }
    }
  }

  // 带有效性回卷的突变（对应 Go 中 Mutate 内部的 for { ... if Valid break }）
  function mutateValid(s, rnd, g, w, h) {
    var tries = 0;
    do { mutate(s, rnd, g, w, h); tries++; } while (!shapeValid(s) && tries < 60);
  }

  /* ---------------- 扫描线栅格化 ---------------- */

  function createRaster(w, h) {
    var cap = h + 2;
    var r = {
      w: w, h: h, n: 0,
      SY: new Int32Array(cap), SX1: new Int32Array(cap), SX2: new Int32Array(cap),
      rowMin: new Int32Array(h), rowMax: new Int32Array(h),
      reset: function () { this.n = 0; },
      push: function (y, x1, x2) {
        if (y < 0 || y >= h) return;
        if (x1 < 0) x1 = 0;
        if (x2 >= w) x2 = w - 1;
        if (x2 >= x1) {
          this.SY[this.n] = y; this.SX1[this.n] = x1; this.SX2[this.n] = x2; this.n++;
        }
      }
    };
    return r;
  }

  // 三角形：与 Go rasterizeTriangle 相同的平顶/平底拆分
  function spansTri(r, p) {
    var x1 = p[0], y1 = p[1], x2 = p[2], y2 = p[3], x3 = p[4], y3 = p[5];
    var t;
    if (y1 > y3) { t = x1; x1 = x3; x3 = t; t = y1; y1 = y3; y3 = t; }
    if (y1 > y2) { t = x1; x1 = x2; x2 = t; t = y1; y1 = y2; y2 = t; }
    if (y2 > y3) { t = x2; x2 = x3; x3 = t; t = y2; y2 = y3; y3 = t; }
    var y, a, b, s1, s2, ax, bx;
    if (y2 === y3) {
      triBottom(r, x1, y1, x2, y2, x3, y3);
    } else if (y1 === y2) {
      triTop(r, x1, y1, x2, y2, x3, y3);
    } else {
      var x4 = x1 + Math.trunc(((y2 - y1) / (y3 - y1)) * (x3 - x1));
      var y4 = y2;
      triBottom(r, x1, y1, x2, y2, x4, y4);
      triTop(r, x2, y2, x4, y4, x3, y3);
    }
  }
  function triBottom(r, x1, y1, x2, y2, x3, y3) {
    var s1 = (x2 - x1) / (y2 - y1), s2 = (x3 - x1) / (y3 - y1);
    var ax = x1, bx = x1, y, a, b;
    for (y = y1; y <= y2; y++) {
      a = Math.trunc(ax); b = Math.trunc(bx);
      ax += s1; bx += s2;
      if (a > b) { a = a + b; b = a - b; a = a - b; }
      r.push(y, a, b);
    }
  }
  function triTop(r, x1, y1, x2, y2, x3, y3) {
    var s1 = (x3 - x1) / (y3 - y1), s2 = (x3 - x2) / (y3 - y2);
    var ax = x3, bx = x3, y, a, b;
    for (y = y3; y > y1; y--) {
      ax -= s1; bx -= s2;
      a = Math.trunc(ax); b = Math.trunc(bx);
      if (a > b) { a = a + b; b = a - b; a = a - b; }
      r.push(y, a, b);
    }
  }

  function spansRect(r, p) {
    var x1 = Math.min(p[0], p[2]), x2 = Math.max(p[0], p[2]);
    var y1 = Math.min(p[1], p[3]), y2 = Math.max(p[1], p[3]);
    for (var y = y1; y <= y2; y++) r.push(y, x1, x2);
  }

  function spansEllipse(r, cx, cy, rx, ry) {
    if (rx < 1 || ry < 1) return;
    var aspect = rx / ry, s, x1, x2;
    for (var dy = 0; dy < ry; dy++) {
      var y1 = Math.round(cy) - dy, y2 = Math.round(cy) + dy;
      if ((y1 < 0 || y1 >= r.h) && (y2 < 0 || y2 >= r.h)) continue;
      s = Math.trunc(Math.sqrt(ry * ry - dy * dy) * aspect);
      x1 = Math.round(cx) - s; x2 = Math.round(cx) + s;
      if (y1 >= 0 && y1 < r.h) r.push(y1, x1, x2);
      if (y2 >= 0 && y2 < r.h && dy > 0) r.push(y2, x1, x2);
    }
  }

  function spansCircle(r, cx, cy, rad) { spansEllipse(r, cx, cy, rad, rad); }

  // 旋转矩形：四角凸四边形逐行求交
  function spansRotRect(r, cx, cy, sx, sy, angDeg) {
    var th = angDeg * Math.PI / 180, cos = Math.cos(th), sin = Math.sin(th);
    var hw = sx / 2, hh = sy / 2;
    var xs = [], ys = [];
    var c4x = [-hw, hw, hw, -hw], c4y = [-hh, -hh, hh, hh];
    for (var i = 0; i < 4; i++) {
      xs.push(Math.round(cx + c4x[i] * cos - c4y[i] * sin));
      ys.push(Math.round(cy + c4x[i] * sin + c4y[i] * cos));
    }
    spansConvexQuad(r, xs, ys);
  }

  function spansConvexQuad(r, xs, ys) {
    var minY = Infinity, maxY = -Infinity, i;
    for (i = 0; i < 4; i++) {
      if (ys[i] < minY) minY = ys[i];
      if (ys[i] > maxY) maxY = ys[i];
    }
    var y0 = Math.max(0, Math.ceil(minY - 0.5));
    var y1 = Math.min(r.h - 1, Math.floor(maxY - 0.5));
    for (var y = y0; y <= y1; y++) {
      var yc = y + 0.5, xa = Infinity, xb = -Infinity;
      for (i = 0; i < 4; i++) {
        var j = (i + 1) & 3;
        var ax = xs[i], ay = ys[i], bx = xs[j], by = ys[j];
        if ((ay <= yc) !== (by <= yc)) {
          var x = ax + (bx - ax) * (yc - ay) / (by - ay);
          if (x < xa) xa = x;
          if (x > xb) xb = x;
        }
      }
      if (xb >= xa) r.push(y, Math.floor(xa), Math.ceil(xb));
    }
  }

  // 旋转椭圆：逐行解二次方程（精确锥线求交）
  function spansRotEllipse(r, cx, cy, rx, ry, angDeg) {
    if (rx < 1 || ry < 1) return;
    var th = angDeg * Math.PI / 180, cos = Math.cos(th), sin = Math.sin(th);
    var iCos2 = cos * cos / (rx * rx) + sin * sin / (ry * ry);
    var iSinCos = sin * cos * (1 / (rx * rx) - 1 / (ry * ry));
    var iSin2 = sin * sin / (rx * rx) + cos * cos / (ry * ry);
    var E = Math.sqrt(rx * rx * sin * sin + ry * ry * cos * cos);
    var y0 = Math.max(0, Math.ceil(cy - E - 0.5));
    var y1 = Math.min(r.h - 1, Math.floor(cy + E - 0.5));
    for (var y = y0; y <= y1; y++) {
      var dy = y + 0.5 - cy;
      var A = iCos2, B = 2 * iSinCos * dy, C = iSin2 * dy * dy - 1;
      var disc = B * B - 4 * A * C;
      if (disc <= 0) continue;
      var sq = Math.sqrt(disc);
      var dx1 = (-B - sq) / (2 * A), dx2 = (-B + sq) / (2 * A);
      r.push(y, Math.floor(cx + dx1), Math.ceil(cx + dx2));
    }
  }

  // 贝塞尔：细采样 + 圆盘并集，近似圆帽描边（对应 Go strokePath round cap/join）
  function spansBezier(r, p) {
    var x1 = p[0], y1 = p[1], x2 = p[2], y2 = p[3], x3 = p[4], y3 = p[5];
    var rad = Math.max(0.25, p[6] / 2);
    var len = Math.sqrt((x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1)) +
              Math.sqrt((x3 - x2) * (x3 - x2) + (y3 - y2) * (y3 - y2));
    var steps = clamp(Math.ceil(len / 1.5), 8, 96);
    var rowMin = r.rowMin, rowMax = r.rowMax;
    var lo = Infinity, hi = -Infinity;
    var cx = x1, cy = y1;
    stampDisc(r, cx, cy, rad, rowMin, rowMax);
    for (var i = 1; i <= steps; i++) {
      var t = i / steps, mt = 1 - t;
      cx = mt * mt * x1 + 2 * mt * t * x2 + t * t * x3;
      cy = mt * mt * y1 + 2 * mt * t * y2 + t * t * y3;
      stampDisc(r, cx, cy, rad, rowMin, rowMax);
    }
    for (var y = 0; y < r.h; y++) {
      if (rowMax[y] < rowMin[y]) continue;
      r.push(y, rowMin[y], rowMax[y]);
      rowMin[y] = 0x7fffffff; rowMax[y] = -0x7fffffff; // 复位
    }
  }
  function stampDisc(r, cx, cy, rad, rowMin, rowMax) {
    var y0 = Math.max(0, Math.ceil(cy - rad - 0.5));
    var y1 = Math.min(r.h - 1, Math.floor(cy + rad - 0.5));
    for (var y = y0; y <= y1; y++) {
      var dy = y + 0.5 - cy;
      var s = rad * rad - dy * dy;
      if (s < 0) continue;
      var hw = Math.sqrt(s);
      var a = Math.floor(cx - hw), b = Math.ceil(cx + hw);
      if (a < rowMin[y]) rowMin[y] = a;
      if (b > rowMax[y]) rowMax[y] = b;
    }
  }

  function rasterize(r, s) {
    r.reset();
    switch (s.t) {
      case 'tri': spansTri(r, s.p); break;
      case 'rect': spansRect(r, s.p); break;
      case 'ell': spansEllipse(r, s.p[0], s.p[1], s.p[2], s.p[3]); break;
      case 'cir': spansCircle(r, s.p[0], s.p[1], s.p[2]); break;
      case 'rrect': spansRotRect(r, s.p[0], s.p[1], s.p[2], s.p[3], s.p[4]); break;
      case 'rell': spansRotEllipse(r, s.p[0], s.p[1], s.p[2], s.p[3], s.p[4]); break;
      case 'bezier': spansBezier(r, s.p); break;
    }
    return r.n;
  }

  /* ---------------- 模型 ---------------- */

  function averageColor(pix) {
    var r = 0, g = 0, b = 0, n = pix.length / 4;
    for (var i = 0; i < pix.length; i += 4) { r += pix[i]; g += pix[i + 1]; b += pix[i + 2]; }
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  }

  /*
   * opts: {
   *   types: ['tri', ...]  候选形状池（每步随机抽取）；缺省用全部类型
   *   alpha: 1..255, autoAlpha: bool,
   *   quality: {n, m, age}, seed: int,
   *   bg: [r,g,b] | 'auto'
   * }
   */
  function createModel(target, w, h, opts) {
    var rnd = mulberry32(opts.seed >>> 0);
    var g = gaussFactory(rnd);
    var q = opts.quality || { n: 250, m: 4, age: 80 };
    var typePool = (opts.types && opts.types.length) ? opts.types.slice() : TYPES.slice();
    // 入口校验：未知类型若流入 randomShape 只会得到 undefined，
    // 在栅格化深处才炸出难懂的 TypeError，这里提前给出可定位的报错
    for (var ti = 0; ti < typePool.length; ti++) {
      if (TYPES.indexOf(typePool[ti]) < 0)
        throw new Error('createModel: unknown shape type "' + typePool[ti] + '" (available: ' + TYPES.join(' / ') + ')');
    }
    var alphaBase = clamp(opts.alpha | 0, 1, 255);
    var autoAlpha = !!opts.autoAlpha;

    var bg = opts.bg === 'auto' ? averageColor(target) : opts.bg;
    var cur = new Uint8ClampedArray(w * h * 4);
    for (var i = 0; i < cur.length; i += 4) {
      cur[i] = bg[0]; cur[i + 1] = bg[1]; cur[i + 2] = bg[2]; cur[i + 3] = 255;
    }

    var raster = createRaster(w, h);
    var norm = w * h * 3;
    var score = fullScore();
    var shapes = [];
    var evals = 0;
    var col = [0, 0, 0]; // evaluate 的共享输出

    function fullScore() {
      var total = 0;
      for (var i = 0; i < cur.length; i += 4) {
        var dr = cur[i] - target[i], dg = cur[i + 1] - target[i + 1], db = cur[i + 2] - target[i + 2];
        total += dr * dr + dg * dg + db * db;
      }
      return Math.sqrt(total / norm) / 255;
    }

    // 评估：返回 {score, alpha}，颜色写入共享 col。失败返回 null。
    function evaluate(s, alpha) {
      evals++;
      if (rasterize(raster, s) === 0) return null;
      var k = 255 / alpha;
      var rs = 0, gs = 0, bs = 0, cnt = 0;
      for (var li = 0; li < raster.n; li++) {
        var i = (raster.SY[li] * w + raster.SX1[li]) * 4;
        var end = i + (raster.SX2[li] - raster.SX1[li] + 1) * 4;
        while (i < end) {
          rs += (target[i] - cur[i]) * k + cur[i];
          gs += (target[i + 1] - cur[i + 1]) * k + cur[i + 1];
          bs += (target[i + 2] - cur[i + 2]) * k + cur[i + 2];
          cnt++; i += 4;
        }
      }
      if (cnt === 0) return null;
      col[0] = clamp(Math.round(rs / cnt), 0, 255);
      col[1] = clamp(Math.round(gs / cnt), 0, 255);
      col[2] = clamp(Math.round(bs / cnt), 0, 255);

      // 增量分数：total = (score*255)²·w·h·3，仅扫描线区间修正
      var total = score * score * 255 * 255 * norm;
      for (li = 0; li < raster.n; li++) {
        i = (raster.SY[li] * w + raster.SX1[li]) * 4;
        end = i + (raster.SX2[li] - raster.SX1[li] + 1) * 4;
        while (i < end) {
          for (var c = 0; c < 3; c++) {
            var d = cur[i + c], t = target[i + c], sCol = col[c];
            // 与 commit 相同的整数混合，保证预测==提交
            var a = d + ((((sCol - d) * alpha + 127) * 257) >> 16);
            var d1 = t - d, d2 = t - a;
            total += d2 * d2 - d1 * d1;
          }
          i += 4;
        }
      }
      if (total < 0) total = 0;
      return { score: Math.sqrt(total / norm) / 255, alpha: alpha };
    }

    function snapshot(s, e) {
      return { t: s.t, p: s.p.slice(), score: e.score, alpha: e.alpha, color: [col[0], col[1], col[2]] };
    }

    function hillClimb(cand) {
      var best = cand;
      var curS = { t: cand.t, p: cand.p.slice(), alpha: cand.alpha };
      var age = 0, iter = 0;
      var iterCap = Math.max(64, q.age * 8);
      while (age < q.age && iter < iterCap) {
        mutateValid(curS, rnd, g, w, h);
        var nextAlpha = autoAlpha ? clamp(curS.alpha + ri(rnd, 21) - 10, 1, 255) : alphaBase;
        var e = evaluate(curS, nextAlpha);
        if (e && e.score < best.score) {
          best = { t: curS.t, p: curS.p.slice(), score: e.score, alpha: e.alpha, color: [col[0], col[1], col[2]] };
          curS.alpha = e.alpha;
          age = 0;
        } else {
          age++;
        }
        iter++;
      }
      return best;
    }

    function commit(best) {
      rasterize(raster, best); // best 的形状参数确定 → 扫描线与评估时一致
      var a = best.alpha;
      for (var li = 0; li < raster.n; li++) {
        var i = (raster.SY[li] * w + raster.SX1[li]) * 4;
        var end = i + (raster.SX2[li] - raster.SX1[li] + 1) * 4;
        while (i < end) {
          cur[i] = cur[i] + ((((best.color[0] - cur[i]) * a + 127) * 257) >> 16);
          cur[i + 1] = cur[i + 1] + ((((best.color[1] - cur[i + 1]) * a + 127) * 257) >> 16);
          cur[i + 2] = cur[i + 2] + ((((best.color[2] - cur[i + 2]) * a + 127) * 257) >> 16);
          i += 4;
        }
      }
      score = best.score;
      shapes.push({ t: best.t, p: best.p, c: best.color, a: best.alpha });
    }

    return {
      w: w, h: h, bg: bg,
      get score() { return score; },
      get count() { return shapes.length; },
      get evals() { return evals; },
      get shapes() { return shapes; },
      // 一步：寻找并提交一个形状；无改进返回 null
      step: function () {
        var type = typePool[ri(rnd, typePool.length)];
        var best = null;
        for (var mi = 0; mi < q.m; mi++) {
          var cand = null;
          for (var ni = 0; ni < q.n; ni++) {
            var s = randomShape(type, rnd, w, h);
            var e = evaluate(s, alphaBase);
            if (e && (!cand || e.score < cand.score)) cand = snapshot(s, e);
          }
          if (!cand) continue;
          var hc = hillClimb(cand);
          if (!best || hc.score < best.score) best = hc;
        }
        // 平坦区域可能出现分数完全相等的候选（改善为 0）：与原版一致，接受平局，
        // 只有真正变差才放弃，否则限制形状池时会频繁误判"已收敛"
        if (!best || best.score > score + 1e-9) return null;
        commit(best);
        return best;
      },
      // 导出归一化形状（渲染分辨率无关）
      exportShapes: function () {
        return shapes.map(function (s) {
          var p = s.p;
          switch (s.t) {
            case 'tri': return { t: s.t, p: [p[0] / w, p[1] / h, p[2] / w, p[3] / h, p[4] / w, p[5] / h], c: s.c, a: s.a };
            case 'rect': return { t: s.t, p: [p[0] / w, p[1] / h, p[2] / w, p[3] / h], c: s.c, a: s.a };
            case 'ell': return { t: s.t, p: [p[0] / w, p[1] / h, p[2] / w, p[3] / h], c: s.c, a: s.a };
            case 'cir': return { t: s.t, p: [p[0] / w, p[1] / h, p[2] / w], c: s.c, a: s.a };
            case 'rrect': return { t: s.t, p: [p[0] / w, p[1] / h, p[2] / w, p[3] / h, p[4] * Math.PI / 180], c: s.c, a: s.a };
            case 'rell': return { t: s.t, p: [p[0] / w, p[1] / h, p[2] / w, p[3] / h, p[4] * Math.PI / 180], c: s.c, a: s.a };
            case 'bezier': return { t: s.t, p: [p[0] / w, p[1] / h, p[2] / w, p[3] / h, p[4] / w, p[5] / h, p[6] / w], c: s.c, a: s.a };
          }
        });
      }
    };
  }

  global.PT = {
    TYPES: TYPES,
    COMBO_TYPES: ['tri', 'rect', 'ell', 'cir', 'rrect', 'rell'],  // 原版混合不含贝塞尔
    mulberry32: mulberry32,
    createModel: createModel,
    qualityPresets: {
      fast: { n: 80, m: 2, age: 32 },
      normal: { n: 200, m: 4, age: 64 },
      fine: { n: 500, m: 8, age: 100 }
    }
  };

})(typeof window !== 'undefined' ? window : globalThis);
