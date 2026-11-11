/*
 * ptw-decode.js — Primitive Tweens 压缩 JSON 解码器（编码见 js/ptw-encode.js，
 * 命令行批处理见 tools/compress-json.js）。
 *
 * 浏览器：<script src="js/ptw-decode.js"></script> 后使用全局函数 ptwDecode。
 * Node：var ptwDecode = require('./ptw-decode');
 *
 * 用法（压缩后的 data 需先解码再交给播放器）：
 *   createTweenPlayer(el, ptwDecode(json).data || ptwDecode(json), CONFIG);
 * 传入标准（未压缩）数据时原样返回，因此可以无脑包裹。
 *
 * ptwDecode 是自包含函数，与 player.js 的 createTweenPlayer 一样可以
 * 用 .toString() 内联进导出的代码（exporter.js 依赖这一性质）。
 *
 * 压缩格式（data.enc === 1）字段说明：
 *   enc: 1        格式版本标记
 *   w, h          与原格式相同
 *   n             形状总数
 *   T             类型：数字 = 全部形状同一类型（值为类型表下标）；
 *                 数组 = 游程 [类型下标, 连续数量]（-1 表示该槽位为 X 透传形状）
 *   P             所有形状的 p 按顺序扁平拼接，按类型定长切分（tri=6, rect=4, ell=4,
 *                 cir=3, rrect=5, rell=5, bezier=7）
 *   C             所有形状的 c=[r,g,b] 扁平拼接（每形状 3 个）
 *   A             透明度：数字 = 全部相同；数组 = 游程 [值, 连续数量]
 *   X             （仅畸形形状时存在）[下标, 原形状对象] 列表，原样透传
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ptwDecode = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  function ptwDecode(input) {
    // 与 js/primitive.js exportShapes() 的七种类型一一对应
    var TYPES = ['tri', 'rect', 'ell', 'cir', 'rrect', 'rell', 'bezier'];
    var PLEN = [6, 4, 4, 3, 5, 5, 7];

    var enc = null, wrapped = false;
    if (input && input.data && input.data.enc === 1) { enc = input.data; wrapped = true; }
    else if (input && input.enc === 1) { enc = input; }
    if (!enc) return input; // 标准数据，原样返回

    var n = enc.n || 0;
    var shapes = new Array(n);
    var i, s;
    if (enc.X) for (i = 0; i < enc.X.length; i++) {
      s = enc.X[i][1];
      shapes[enc.X[i][0]] = { t: s.t, p: s.p.slice(), c: s.c.slice(), a: s.a };
    }

    var P = enc.P || [], C = enc.C || [];
    var pi = 0, ci = 0;
    var tRuns = typeof enc.T === 'number' ? [[enc.T, n]] : (enc.T || []);
    var aRuns = typeof enc.A === 'number' ? [[enc.A, n]] : (enc.A || []);
    var ti = 0, tLeft = 0, tVal = -1;
    var ai = 0, aLeft = 0, aVal = -1;

    for (i = 0; i < n; i++) {
      if (tLeft === 0 && ti < tRuns.length) { tVal = tRuns[ti][0]; tLeft = tRuns[ti][1]; ti++; }
      tLeft--;
      if (aLeft === 0 && ai < aRuns.length) { aVal = aRuns[ai][0]; aLeft = aRuns[ai][1]; ai++; }
      aLeft--;
      if (tVal < 0) continue; // X 占位槽位
      var len = PLEN[tVal];
      shapes[i] = { t: TYPES[tVal], p: P.slice(pi, pi + len), c: C.slice(ci, ci + 3), a: aVal };
      pi += len; ci += 3;
    }

    var data = { w: enc.w, h: enc.h, shapes: shapes };
    if (!wrapped) return data;
    var out = {}; // 包裹格式：仅替换 data，config 等元信息原样保留
    for (var k in input) if (Object.prototype.hasOwnProperty.call(input, k)) out[k] = input[k];
    out.data = data;
    return out;
  }

  return ptwDecode;
});
