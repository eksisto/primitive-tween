/*
 * ptw-encode.js — Primitive Tweens 压缩 JSON 编码器（解码见 js/ptw-decode.js，
 * 命令行批处理见 tools/compress-json.js）。
 *
 * 针对 buildJSON 导出的 {w,h,shapes:[{t,p,c,a}]} 利用结构性冗余做无损压缩：
 *   - 去掉每个形状重复的 "t"/"p"/"c"/"a" 键名，改为列式存储
 *   - 类型 t → 7 类型固定表下标 + 游程编码（全部同类型时只存一个数字）
 *   - 参数 p → 按类型定长扁平拼接（tri=6, rect=4, ell=4, cir=3, rrect=5, rell=5, bezier=7）
 *   - 颜色 c → 扁平拼接；透明度 a → 常量只存一个数字，否则游程编码
 *   - 畸形/未知类型形状经 X 通道原样透传，保证任何输入都无损往返
 *
 * encodeData 是自包含函数，与 player.js 的 createTweenPlayer 一样可以
 * 用 .toString() 内联进导出的代码（exporter.js 依赖这一性质）。
 * 浏览器：全局 PTEncode.encode(data)；Node：require 后得到 { encode }。
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.PTEncode = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  function encodeData(data) {
    // 与 js/primitive.js exportShapes() 的七种类型一一对应
    var TYPES = ['tri', 'rect', 'ell', 'cir', 'rrect', 'rell', 'bezier'];
    var PLEN = [6, 4, 4, 3, 5, 5, 7];

    function rle(seq) {
      var runs = [];
      for (var i = 0; i < seq.length; i++) {
        var last = runs[runs.length - 1];
        if (last && last[0] === seq[i]) last[1]++;
        else runs.push([seq[i], 1]);
      }
      return runs;
    }

    var shapes = data.shapes;
    var n = shapes.length;
    var tSeq = [], aSeq = [], P = [], C = [], X = [];
    var regular = true;
    for (var i = 0; i < n; i++) {
      var s = shapes[i];
      var ti = s && typeof s.t === 'string' ? TYPES.indexOf(s.t) : -1;
      var ok = ti >= 0 && Array.isArray(s.p) && s.p.length === PLEN[ti] &&
               Array.isArray(s.c) && s.c.length === 3 && typeof s.a === 'number';
      if (!ok) {
        regular = false;
        X.push([i, s]);
        tSeq.push(-1); aSeq.push(-1);
        continue;
      }
      tSeq.push(ti);
      aSeq.push(s.a);
      for (var k = 0; k < s.p.length; k++) P.push(s.p[k]);
      for (k = 0; k < 3; k++) C.push(s.c[k]);
    }
    var enc = { enc: 1, w: data.w, h: data.h, n: n };
    var tRuns = rle(tSeq);
    enc.T = regular && tRuns.length === 1 ? tSeq[0] : tRuns;
    var aRuns = rle(aSeq);
    enc.A = regular && aRuns.length === 1 ? aSeq[0] : aRuns;
    enc.P = P;
    enc.C = C;
    if (X.length) enc.X = X;
    return enc;
  }

  return { encode: encodeData };
});
