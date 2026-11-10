// 算法冒烟测试：合成目标图 → 逐步生成 → 验证分数下降与速度
const fs = require('fs');
const path = require('path');
eval(fs.readFileSync(path.join(__dirname, 'js/primitive.js'), 'utf8'));

const W = 256, H = 192;
const target = new Uint8ClampedArray(W * H * 4);

// 合成图：渐变天空 + 红圆 + 深色三角
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    target[i] = 40 + (y / H) * 120;
    target[i + 1] = 60 + (y / H) * 60;
    target[i + 2] = 140 - (y / H) * 60;
    target[i + 3] = 255;
  }
}
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const dx = x - 180, dy = y - 60;
    if (dx * dx + dy * dy < 45 * 45) {
      const i = (y * W + x) * 4;
      target[i] = 220; target[i + 1] = 80; target[i + 2] = 60;
    }
    if (y > 120 && y > 120 - Math.abs(x - 100) * 0.7 && y < 190) {
      const i = (y * W + x) * 4;
      target[i] = 30; target[i + 1] = 34; target[i + 2] = 40;
    }
  }
}

const model = PT.createModel(target, W, H, {
  types: PT.COMBO_TYPES, alpha: 128, autoAlpha: false,
  quality: PT.qualityPresets.normal, seed: 42, bg: 'auto'
});

console.log('背景色:', model.bg, '初始分数:', model.score.toFixed(4));

const t0 = Date.now();
let prev = model.score, monotonic = true;
const N = 120;
for (let i = 0; i < N; i++) {
  const rec = model.step();
  if (rec) {
    if (model.score > prev + 1e-9) { monotonic = false; console.log('分数回升 @', i, prev.toFixed(4), '->', model.score.toFixed(4)); }
    prev = model.score;
  }
  if ((i + 1) % 30 === 0) {
    console.log(`step ${i + 1}: shapes=${model.count} score=${model.score.toFixed(4)} evals=${model.evals}`);
  }
}
const secs = (Date.now() - t0) / 1000;

const shapes = model.exportShapes();
console.log('---');
console.log(`用时 ${secs.toFixed(2)}s，${(secs / N * 1000).toFixed(1)} ms/形状，单调下降: ${monotonic}`);
console.log('导出形状数:', shapes.length);

// 类型统计 + 数值范围检查
const byType = {};
let bad = 0;
for (const s of shapes) {
  byType[s.t] = (byType[s.t] || 0) + 1;
  for (const v of s.p) {
    if (!isFinite(v)) { bad++; break; }
  }
  if (s.c.some(v => v < 0 || v > 255 || !isFinite(v))) bad++;
  if (s.a < 1 || s.a > 255) bad++;
}
console.log('类型分布:', byType, '异常数值:', bad);
console.log('样例:', JSON.stringify(shapes[0]), JSON.stringify(shapes[shapes.length - 1]));
