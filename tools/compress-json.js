#!/usr/bin/env node
/*
 * compress-json.js — Primitive Tweens 动画 JSON 无损压缩脚本
 *
 * 复用前端同一套编解码器：编码在 js/ptw-encode.js，解码在 js/ptw-decode.js
 * （与生成器页面导出的压缩 JSON 格式完全一致，enc === 1）。
 * 利用形状数组的高冗余（重复键名、少量类型、常量透明度）做列式无损压缩，
 * 数值不经任何舍入；嵌入网页时用 ptwDecode 解码。
 *
 * 用法:
 *   node tools/compress-json.js <in.json> [-o out.json]      压缩（默认；自动做往返校验）
 *   node tools/compress-json.js <in.json> -d [-o out.json]   解码回标准格式（1 空格缩进，同导出器）
 *   node tools/compress-json.js <in.json> --minify [-o f]    仅去空白（不改结构，播放器可直接用）
 *   node tools/compress-json.js <in.json> --verify           仅校验并显示压缩率，不写文件
 *
 * 默认输出名: 压缩 <in>-min.json；解码 <in>-decoded.json（与输入同目录）。
 * 退出码: 0 成功；1 数据/校验错误；2 用法错误。
 */
'use strict';

var fs = require('fs');
var path = require('path');
var ptwDecode = require('../js/ptw-decode');
var PTEncode = require('../js/ptw-encode');

/* ---------- 校验 ---------- */

function deepEqual(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    var ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (var j = 0; j < ka.length; j++) {
      if (!(ka[j] in b) || !deepEqual(a[ka[j]], b[ka[j]])) return false;
    }
    return true;
  }
  return false;
}

// 形状只保留格式定义的 t/p/c/a 四个字段后比较（透传形状可能带多余键）
function normShapes(obj) {
  return {
    w: obj.w, h: obj.h,
    shapes: obj.shapes.map(function (s) { return { t: s.t, p: s.p, c: s.c, a: s.a }; })
  };
}

// 往返校验：encode → decode → 与原 data 逐字段比较。返回 null 或首个差异描述。
function verifyRoundTrip(data) {
  var back = normShapes(ptwDecode(PTEncode.encode(data)));
  var orig = normShapes(data);
  if (back.w !== orig.w || back.h !== orig.h)
    return 'w/h 不一致: ' + back.w + 'x' + back.h + ' vs ' + orig.w + 'x' + orig.h;
  if (back.shapes.length !== orig.shapes.length)
    return '形状数量不一致: ' + back.shapes.length + ' vs ' + orig.shapes.length;
  for (var i = 0; i < orig.shapes.length; i++) {
    if (!deepEqual(back.shapes[i], orig.shapes[i]))
      return '形状 #' + i + ' 不一致: ' + JSON.stringify(back.shapes[i]) + ' vs ' + JSON.stringify(orig.shapes[i]);
  }
  return null;
}

/* ---------- CLI ---------- */

function fail(code, msg) {
  process.stderr.write('错误: ' + msg + '\n');
  process.exit(code);
}

function hsize(b) { return b < 10240 ? b + ' B' : (b / 1024).toFixed(1) + ' KB'; }

function usage() {
  process.stdout.write(fs.readFileSync(__filename, 'utf8').split('*/')[0].split('/*').pop());
  process.exit(2);
}

function main() {
  var args = process.argv.slice(2);
  var input = null, out = null, mode = 'compress';
  for (var i = 0; i < args.length; i++) {
    var a = args[i];
    if (a === '-o' || a === '--out') out = args[++i];
    else if (a === '-d' || a === '--decode') mode = 'decode';
    else if (a === '--minify') mode = 'minify';
    else if (a === '--verify') mode = 'verify';
    else if (a === '-h' || a === '--help') usage();
    else if (a[0] === '-') fail(2, '未知选项 ' + a);
    else if (input === null) input = a;
    else fail(2, '多余的参数 ' + a);
  }
  if (input === null) usage();

  var raw;
  try { raw = fs.readFileSync(input, 'utf8'); }
  catch (e) { fail(1, '无法读取 ' + input + ': ' + e.message); }
  var json;
  try { json = JSON.parse(raw); }
  catch (e) { fail(1, 'JSON 解析失败 (' + input + '): ' + e.message); }

  var wrapped = !!(json && json.data && typeof json.data === 'object');
  var data = wrapped ? json.data : json;
  var encData = data && data.enc === 1 ? data : null;

  var originalBytes = Buffer.byteLength(raw, 'utf8');
  var minifiedBytes = Buffer.byteLength(JSON.stringify(json), 'utf8');

  if (mode === 'minify') { // 不依赖格式细节，任何 JSON 都可以
    var minText = JSON.stringify(json);
    var minOut = out || replaceExt(input, '-min.json');
    writeOut(minOut, minText);
    report(input, minOut, originalBytes, minifiedBytes, minifiedBytes, null,
      data && Array.isArray(data.shapes) ? data.shapes.length : null);
    return;
  }

  if (encData && mode !== 'decode')
    fail(1, input + ' 已是压缩格式；如需还原请用 -d，如需查看请用 --verify');
  if (!encData && mode === 'decode')
    fail(1, input + ' 不是压缩格式，无需解码');
  if (!encData) {
    if (!data || !Array.isArray(data.shapes)) fail(1, input + ' 不是 Primitive Tweens 数据：缺少 shapes 数组');
    if (typeof data.w !== 'number' || !(data.w > 0) || typeof data.h !== 'number' || !(data.h > 0))
      fail(1, input + ' 缺少有效的 w/h，无法处理');
  }

  if (mode === 'decode') {
    var decoded = ptwDecode(json); // 包裹格式整体解码；裸 data 也支持
    var decData = wrapped ? decoded.data : decoded;
    var decText = JSON.stringify(wrapped ? decoded : decData, null, 1);
    var decOut = out || replaceExt(input, '-decoded.json');
    writeOut(decOut, decText);
    var err2 = verifyRoundTrip(decData);
    process.stdout.write(input + ' → ' + decOut + '\n' +
      '  还原       ' + hsize(Buffer.byteLength(decText, 'utf8')) + '，' +
      decData.shapes.length + ' 个形状\n' +
      '  自检       ' + (err2 ? '失败 — ' + err2 : '通过（解出的形状结构完整）') + '\n');
    if (err2) process.exit(1);
    return;
  }

  // compress / verify
  var encText = JSON.stringify(wrapped ? Object.assign({}, json, { data: PTEncode.encode(data) }) : PTEncode.encode(data));
  var encBytes = Buffer.byteLength(encText, 'utf8');
  var err = verifyRoundTrip(data);
  if (mode === 'verify') {
    report(input, null, originalBytes, minifiedBytes, encBytes, err, data.shapes.length);
    if (err) process.exit(1);
    return;
  }
  var encOut = out || replaceExt(input, '-min.json');
  if (err) { // 校验不过绝不写文件
    report(input, null, originalBytes, minifiedBytes, encBytes, err, data.shapes.length);
    process.exit(1);
  }
  writeOut(encOut, encText);
  report(input, encOut, originalBytes, minifiedBytes, encBytes, null, data.shapes.length);
}

function replaceExt(file, suffix) {
  var d = path.dirname(file), b = path.basename(file);
  var stem = b.endsWith('.json') ? b.slice(0, -5) : b;
  return path.join(d, stem + suffix);
}

function writeOut(file, text) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, text + '\n', 'utf8');
}

function report(input, out, originalBytes, minifiedBytes, finalBytes, err, shapeCount) {
  var lines = [];
  var head = input + (out ? ' → ' + out : '');
  lines.push(head);
  lines.push('  原始       ' + hsize(originalBytes));
  lines.push('  仅去空白   ' + hsize(minifiedBytes) + '  (' + pct(originalBytes, minifiedBytes) + '↓)');
  lines.push('  压缩结果   ' + hsize(finalBytes) + '  (' + pct(originalBytes, finalBytes) + '↓)');
  lines.push('  往返校验   ' + (err ? '失败 — ' + err : '通过（' + shapeCount + ' 个形状，逐字段完全一致）'));
  process.stdout.write(lines.join('\n') + '\n');
}

function pct(a, b) {
  if (!a) return '0%';
  return Math.round((1 - b / a) * 100) + '%';
}

main();
