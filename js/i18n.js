/*
 * i18n.js — 极简多语言层：双语词典 + DOM 套用 + 顶栏切换按钮。
 *
 * 页面静态文案一律以 data-i18n / data-i18n-aria / data-i18n-title /
 * data-i18n-alt / data-i18n-placeholder 标记键名，HTML 里不再硬编码任何
 * 语言文案（静态默认值为英文，仅供无脚本兜底）；加载时按
 * localStorage → 浏览器语言 的顺序选语，把词典文案写入对应属性。
 *
 * 动态文案（状态栏、进度、toast、导出说明等）由各模块调用 PTI18n.t(key, params)
 * 生成；切换语言时本模块在 document 上派发 'ptlangchange' 事件，
 * 由 app.js 负责刷新已在屏幕上的动态文案。
 */
(function (global) {
  'use strict';

  var messages = {
    'en': {
      'meta.title': 'Primitive Tweens · Geometric Primitive Animation Generator',
      'meta.description': 'Decompose an image into geometric primitives, generate assemble-and-scatter tween animations, and export embeddable web code.',
      'header.sub': 'Geometric Primitive Animation Generator',
      'header.algorithm': 'Algorithm · fogleman/primitive ↗',
      'lang.switch.aria': 'Switch language',

      'sec.image': 'Image',
      'upload.btn': 'Drop or click to upload an image',
      'sample.greatWave': 'Great Wave',
      'sample.pearl': 'Pearl Earring',
      'sample.starry': 'Starry Night',
      'sample.full.greatWave': 'The Great Wave off Kanagawa',
      'sample.full.pearl': 'Girl with a Pearl Earring',
      'sample.full.starry': 'The Starry Night',
      'hint.upload': 'Generates automatically on upload. Paste with Ctrl+V works too.',

      'sec.trace': 'Vectorize',
      'label.shapeTypes': 'Shape types',
      'hint.shapeTypes': 'pick at least one',
      'shape.tri': 'Triangle',
      'shape.rect': 'Rectangle',
      'shape.ell': 'Ellipse',
      'shape.cir': 'Circle',
      'shape.rrect': 'Rotated rectangle',
      'shape.rell': 'Rotated ellipse',
      'shape.bezier': 'Bézier curve',
      'label.shapeCount': 'Shape count',
      'label.alpha': 'Opacity',
      'label.alphaAuto': 'Auto opacity (optimize per shape)',
      'label.quality': 'Solver quality',
      'quality.fast': 'Fast',
      'quality.normal': 'Normal',
      'quality.fine': 'Fine',
      'label.computeSize': 'Compute size',
      'label.seed': 'Seed',
      'seed.placeholder': 'Random',
      'seed.dice.title': 'Reroll the seed and regenerate',

      'sec.anim': 'Animation',
      'phase.note': 'Assemble in → hold → contract → scatter away and vanish',
      'label.animMode': 'Playback',
      'animMode.loop': 'Loop (with scatter-out)',
      'animMode.once': 'Play once (freeze after assembling)',
      'label.tMove': 'Move duration',
      'label.tScale': 'Emerge duration',
      'label.tHold': 'Hold duration',
      'label.viewRatio': 'Viewport ratio',
      'ratio.wide': 'Widescreen 16:9',
      'ratio.image': 'Same as image',
      'label.imageScale': 'Image scale',
      'label.explodeDist': 'Scatter distance',
      'label.lumStagger': 'Luminance stagger (darks emerge first)',
      'label.grayFade': 'Fade to gray while scattering',
      'label.reseed': 'Reroll randomness each cycle',
      'label.bgColor': 'Background',
      'label.bgTransparent': 'Transparent',

      'sec.export': 'Export',
      'btn.export': 'Export web code',
      'label.embedWidth': 'Display width',
      'embed.full': 'Fill container',
      'hint.export': 'Export a standalone HTML file, paste-ready inline code, or JSON data.',

      'aria.play': 'Play',
      'aria.pause': 'Pause',
      'aria.replay': 'Replay',
      'aria.timeline': 'Timeline',
      'aria.progress': 'Generation progress',
      'btn.compare': 'Hold to compare',
      'btn.resetSize': 'Reset size',
      'img.original': 'Original image',
      'empty.title': 'Drop an image to start',
      'empty.sub': 'Drag & drop, paste with Ctrl+V, or pick a sample from the panel',
      'btn.generate': 'Generate',
      'btn.stop': 'Stop',

      'modal.aria': 'Export web code',
      'modal.title': 'Export',
      'aria.close': 'Close',
      'tab.standalone': 'Standalone HTML',
      'tab.snippet': 'Inline embed',
      'tab.json': 'JSON data',
      'btn.copy': 'Copy code',
      'btn.download': 'Download file',
      'desc.standalone': 'Download a complete HTML file (data and player fully inlined). Open it directly, or upload it to your site and reference it with the iframe code below.',
      'desc.snippet': 'Paste this snippet right before the closing </body> tag of your page — no external files needed. Shape data and the player script are fully inlined.',
      'desc.json': 'Exports the shape and animation configuration as JSON, for building your own player or further processing.',
      'label.compressData': 'Compress shape data (lossless, ~4× smaller)',
      'export.compressNote': 'Shape data is compressed losslessly to about a quarter of its size. Standalone HTML and inline embed include the decoder automatically; for raw JSON load js/ptw-decode.js and call ptwDecode(json).data.',
      'export.sizeFile': 'File ≈ {size} KB',
      'export.size': '≈ {size} KB',

      'toast.needImage': 'Please choose an image file',
      'toast.decodeFail': 'Could not decode the image',
      'toast.needUpload': 'Upload an image first, or click a built-in sample',
      'toast.needShape': 'Select at least one shape type',
      'toast.exportFirst': 'Generate the shapes first',
      'toast.downloadStarted': 'Download started',
      'toast.copied': 'Code copied to clipboard',
      'toast.copyFail': 'Copy failed — please select and copy manually',
      'status.initial': 'Drop an image, paste (Ctrl+V), or pick a sample to begin',
      'status.ready': 'Ready · click “Generate” to vectorize',
      'status.error': 'Generation failed: {msg}',
      'status.done': 'Shapes {n} · Error {err}% · {evals} evaluations · {secs}s{converged}',
      'status.converged': ' · converged, finished early',
      'toast.earlyStop': 'Error stopped improving — finished early at {n} shapes',
      'progress.text': 'Shapes {done} / {total}',
      'phase.in': 'Assembling',
      'phase.hold': 'Hold',
      'phase.contract': 'Contracting',
      'phase.scatter': 'Scattering',
      'phase.gap': 'Black',

      'samples.loadFail': 'Sample image “{name}” is still loading',
      'drop.text': 'Release to load image',
      'export.comment.snippet': 'Primitive Tween animation (exported by Primitive Tweens, algorithm based on fogleman/primitive, MIT)',
      'export.comment.standalone': 'Exported by Primitive Tweens · algorithm based on fogleman/primitive (MIT)',
      'json.generator': 'Primitive Tweens generator'
    },

    'zh-CN': {
      'meta.title': 'Primitive Tweens · 几何原语动画生成器',
      'meta.description': '把图片分解为几何原语，生成聚合/分散动画，导出可直接嵌入网站的网页代码。',
      'header.sub': '几何原语动画生成器',
      'header.algorithm': '算法 · fogleman/primitive ↗',
      'lang.switch.aria': '切换语言',

      'sec.image': '图片',
      'upload.btn': '拖入 / 点击上传图片',
      'sample.greatWave': '冲浪里',
      'sample.pearl': '珍珠耳环',
      'sample.starry': '星月夜',
      'sample.full.greatWave': '神奈川冲浪里',
      'sample.full.pearl': '戴珍珠耳环的少女',
      'sample.full.starry': '星月夜',
      'hint.upload': '上传后自动生成；支持粘贴 Ctrl+V。',

      'sec.trace': '图形化',
      'label.shapeTypes': '形状类型',
      'hint.shapeTypes': '至少勾选一种',
      'shape.tri': '三角形',
      'shape.rect': '矩形',
      'shape.ell': '椭圆',
      'shape.cir': '圆形',
      'shape.rrect': '旋转矩形',
      'shape.rell': '旋转椭圆',
      'shape.bezier': '贝塞尔曲线',
      'label.shapeCount': '形状数量',
      'label.alpha': '不透明度',
      'label.alphaAuto': '自动透明度（逐形状寻优）',
      'label.quality': '求解精度',
      'quality.fast': '快速',
      'quality.normal': '标准',
      'quality.fine': '精细',
      'label.computeSize': '计算尺寸',
      'label.seed': '随机种子',
      'seed.placeholder': '随机生成',
      'seed.dice.title': '换一个种子并重新生成',

      'sec.anim': '动画',
      'phase.note': '涌现聚合 → 定格 → 收缩停顿 → 随机散开至消失',
      'label.animMode': '播放方式',
      'animMode.loop': '循环（含散开消散）',
      'animMode.once': '单次（聚合后定格）',
      'label.tMove': '归位时长',
      'label.tScale': '浮现时长',
      'label.tHold': '定格时长',
      'label.viewRatio': '视口比例',
      'ratio.wide': '宽屏 16:9',
      'ratio.image': '与图片相同',
      'label.imageScale': '图像占比',
      'label.explodeDist': '散布距离',
      'label.lumStagger': '亮度错峰（暗部先显影）',
      'label.grayFade': '散开时褪为灰色',
      'label.reseed': '每轮重掷随机',
      'label.bgColor': '背景色',
      'label.bgTransparent': '透明',

      'sec.export': '导出',
      'btn.export': '导出网页代码',
      'label.embedWidth': '展示宽度',
      'embed.full': '撑满容器',
      'hint.export': '导出独立 HTML、可粘贴的内联代码或 JSON 数据。',

      'aria.play': '播放',
      'aria.pause': '暂停',
      'aria.replay': '重播',
      'aria.timeline': '时间轴',
      'aria.progress': '生成进度',
      'btn.compare': '按住看原图',
      'btn.resetSize': '恢复默认大小',
      'img.original': '原图',
      'empty.title': '拖入图片开始',
      'empty.sub': '支持拖放、粘贴 Ctrl+V，或从左侧选择示例',
      'btn.generate': '生成',
      'btn.stop': '停止',

      'modal.aria': '导出网页代码',
      'modal.title': '导出',
      'aria.close': '关闭',
      'tab.standalone': '独立 HTML',
      'tab.snippet': '内联嵌入',
      'tab.json': 'JSON 数据',
      'btn.copy': '复制代码',
      'btn.download': '下载文件',
      'desc.standalone': '下载完整网页文件（数据与播放器已全部内联）。可直接双击打开，或上传到你的网站后用下面的 iframe 代码引用。',
      'desc.snippet': '把这段代码粘贴到你页面的 </body> 之前即可，无需任何外部文件。形状数据与播放脚本已全部内联。',
      'desc.json': '导出形状与动画配置数据（JSON），适合自行开发播放逻辑或二次加工。',
      'label.compressData': '压缩形状数据（无损，约 1/4 体积）',
      'export.compressNote': '形状数据经无损压缩至约原体积 1/4。独立 HTML 与内联嵌入已自动内置解码器；裸 JSON 需引入 js/ptw-decode.js 后调用 ptwDecode(json).data。',
      'export.sizeFile': '文件约 {size} KB',
      'export.size': '约 {size} KB',

      'toast.needImage': '请选择图片文件',
      'toast.decodeFail': '图片解码失败',
      'toast.needUpload': '请先上传图片，或点一张内置示例',
      'toast.needShape': '请至少勾选一种形状',
      'toast.exportFirst': '请先生成图形',
      'toast.downloadStarted': '已开始下载',
      'toast.copied': '代码已复制到剪贴板',
      'toast.copyFail': '复制失败，请手动全选复制',
      'status.initial': '拖入图片、粘贴（Ctrl+V）或选择示例开始',
      'status.ready': '就绪 · 点击「生成」开始图形化',
      'status.error': '生成出错：{msg}',
      'status.done': '形状 {n} · 误差 {err}% · {evals} 次评估 · {secs}s{converged}',
      'status.converged': ' · 已收敛，提前完成',
      'toast.earlyStop': '误差已不再下降，提前结束于 {n} 个形状',
      'progress.text': '形状 {done} / {total}',
      'phase.in': '涌现聚合',
      'phase.hold': '定格',
      'phase.contract': '收缩停顿',
      'phase.scatter': '散开消散',
      'phase.gap': '黑场',

      'samples.loadFail': '示例图「{name}」尚未加载完成',
      'drop.text': '松开以载入图片',
      'export.comment.snippet': 'Primitive Tween 动画（由 Primitive Tweens 生成器导出，算法基于 fogleman/primitive, MIT）',
      'export.comment.standalone': '由 Primitive Tweens 生成器导出 · 算法基于 fogleman/primitive (MIT)',
      'json.generator': 'Primitive Tweens 生成器'
    }
  };

  var STORE_KEY = 'pt-lang';
  var current = 'en';

  function detect() {
    var stored = null;
    try { stored = localStorage.getItem(STORE_KEY); } catch (e) { /* file:// 等场景可能被禁 */ }
    if (stored && messages[stored]) return stored;
    var nav = (navigator.languages && navigator.languages[0]) || navigator.language || '';
    return /^zh\b/i.test(nav) ? 'zh-CN' : 'en';
  }

  // 取文案；params 中同名键替换 {param} 占位符
  function t(key, params) {
    var dict = messages[current];
    var s = (dict && dict[key] != null) ? dict[key] : messages.en[key];
    if (s == null) return key;
    if (params) {
      s = s.replace(/\{(\w+)\}/g, function (m, k) {
        return params[k] != null ? String(params[k]) : m;
      });
    }
    return s;
  }

  // 把当前语言套用到所有静态标记节点 + 页面标题 + 切换按钮态
  function apply() {
    var root = document.documentElement;
    root.setAttribute('lang', current);

    document.title = t('meta.title');
    var desc = document.querySelector('meta[name="description"]');
    if (desc) desc.setAttribute('content', t('meta.description'));

    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].textContent = t(nodes[i].getAttribute('data-i18n'));
    }
    nodes = document.querySelectorAll('[data-i18n-aria]');
    for (i = 0; i < nodes.length; i++) {
      nodes[i].setAttribute('aria-label', t(nodes[i].getAttribute('data-i18n-aria')));
    }
    nodes = document.querySelectorAll('[data-i18n-title]');
    for (i = 0; i < nodes.length; i++) {
      nodes[i].setAttribute('title', t(nodes[i].getAttribute('data-i18n-title')));
    }
    nodes = document.querySelectorAll('[data-i18n-alt]');
    for (i = 0; i < nodes.length; i++) {
      nodes[i].setAttribute('alt', t(nodes[i].getAttribute('data-i18n-alt')));
    }
    nodes = document.querySelectorAll('[data-i18n-placeholder]');
    for (i = 0; i < nodes.length; i++) {
      nodes[i].setAttribute('placeholder', t(nodes[i].getAttribute('data-i18n-placeholder')));
    }

    var btns = document.querySelectorAll('.lang-switch [data-lang]');
    for (i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', btns[i].getAttribute('data-lang') === current);
    }
  }

  function setLang(lang) {
    if (!messages[lang] || lang === current) return;
    current = lang;
    try { localStorage.setItem(STORE_KEY, lang); } catch (e) { /* 无存储时仅本页生效 */ }
    apply();
    document.dispatchEvent(new CustomEvent('ptlangchange', { detail: { lang: lang } }));
  }

  function init() {
    current = detect();
    apply();
    var btns = document.querySelectorAll('.lang-switch [data-lang]');
    for (var i = 0; i < btns.length; i++) {
      (function (b) {
        b.addEventListener('click', function () { setLang(b.getAttribute('data-lang')); });
      })(btns[i]);
    }
  }

  global.PTI18n = {
    t: t,
    setLang: setLang,
    getLang: function () { return current; }
  };

  init();
})(typeof window !== 'undefined' ? window : globalThis);
