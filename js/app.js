/*
 * app.js — 生成器 UI 逻辑。
 * 生成在主线程分片执行：每帧约 26ms 的计算预算，期间同步刷新预览，
 * 既保持页面可响应，又能看到形状逐个出现的过程。
 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var randomSeed = function () { return (Math.random() * 1e9) >>> 0; };

  /* ---------------- 状态 ---------------- */

  var state = {
    data: null,          // {w, h} 计算尺寸
    computeCanvas: null, // 计算用画布
    origURL: null,       // 原图预览
    shapes: [],          // 归一化形状
    model: null,
    running: false,
    cancel: false,
    player: null,
    stale: false,
    scrubbing: false,
    zoom: 1,             // 展示区域缩放系数（滚轮调节，1 = 适配默认大小）
    pan: { x: 0, y: 0 }, // 图版平移偏移（px，相对居中位置；放大超出坐标纸后拖动）
    token: 0,            // 生成代际：换图/重生成时 +1，旧循环自行退出
    lastStatus: null,    // 最近一条状态栏文案（键 + 参数），切换语言时重渲染
    progressInfo: null   // 最近一次生成进度 {done,total}，同上
  };

  // rAF 在标签页不可见时可能被浏览器无限期挂起，
  // 用 50ms 定时器兜底，保证生成循环在任何情况下都能推进
  var raf = function () {
    return new Promise(function (r) {
      var done = false;
      var finish = function () { if (!done) { done = true; r(); } };
      requestAnimationFrame(finish);
      setTimeout(finish, 50);
    });
  };

  /* ---------------- 参数读取 ---------------- */

  function geomParams() {
    return {
      types: Array.prototype.map.call(
        document.querySelectorAll('.shape-check:checked'),
        function (el) { return el.value; }
      ),
      count: +$('shape-count').value,
      alpha: +$('alpha').value,
      autoAlpha: $('alpha-auto').checked,
      quality: PT.qualityPresets[$('quality').value] || PT.qualityPresets.normal,
      computeSize: +$('compute-size').value,
      seed: (parseInt($('seed').value, 10) || 1) >>> 0
    };
  }

  function animParams() {
    return {
      mode: $('anim-mode').value,
      moveDur: +$('t-move').value,
      scaleDur: +$('t-scale').value,
      holdDur: +$('t-hold').value,
      imageScale: +$('image-scale').value,
      explodeDist: +$('explode-dist').value,
      grayFade: $('gray-fade').checked,
      lumStagger: $('lum-stagger').checked,
      reseed: $('reseed').checked,
      bg: $('bg-transparent').checked ? 'transparent' : $('bg-color').value,
      seed: (parseInt($('seed').value, 10) || 1) >>> 0
    };
  }

  // 舞台视口宽高比（字符串 "16 / 9" 形式，供 CSS aspect-ratio 使用）
  function viewAspect() {
    var v = $('view-ratio').value;
    if (v === 'image') {
      return state.data ? (state.data.w + ' / ' + state.data.h) : '16 / 9';
    }
    return v.replace(':', ' / ');
  }

  // 导出用的配置（播放器自动播放；预览里由生成流程手动控制）
  function exportConfig() {
    var c = animParams();
    c.autoplay = true;
    c.clickReplay = true;
    c.reducedMotion = true;
    return c;
  }

  /* ---------------- 舞台尺寸 ---------------- */

  var ZOOM_MIN = 0.4, ZOOM_MAX = 3;

  function fitStage() {
    var wrap = $('frame-wrap');
    var frame = $('stage-frame');
    var aw = wrap.clientWidth - 8, ah = wrap.clientHeight - 8;
    // 视口宽高比与图片解耦：形状散布在整个视口，图片只占中间一部分
    var parts = viewAspect().split('/').map(function (v) { return parseFloat(v); });
    var ar = parts[0] / parts[1];
    var w = Math.min(aw, ah * ar) * state.zoom;
    var h = w / ar;
    frame.style.width = Math.max(60, w) + 'px';
    frame.style.height = Math.max(60, h) + 'px';
    applyPan();
    updateZoomReset();
  }
  window.addEventListener('resize', fitStage);

  // 平移余量：图版超出坐标纸可视区（边框内）多少，就允许拖多少，
  // 保证图版任何时刻都完全盖住可视区、不露出坐标纸
  function panRange() {
    var wrap = $('frame-wrap');
    var frame = $('stage-frame');
    return {
      x: Math.max(0, (frame.offsetWidth - (wrap.clientWidth - 2)) / 2),
      y: Math.max(0, (frame.offsetHeight - (wrap.clientHeight - 2)) / 2)
    };
  }

  function applyPan() {
    var wrap = $('frame-wrap');
    var frame = $('stage-frame');
    var r = panRange();
    state.pan.x = Math.max(-r.x, Math.min(r.x, state.pan.x));
    state.pan.y = Math.max(-r.y, Math.min(r.y, state.pan.y));
    frame.style.transform =
      'translate(-50%, -50%) translate(' + state.pan.x.toFixed(1) + 'px, ' + state.pan.y.toFixed(1) + 'px)';
    wrap.classList.toggle('pannable', r.x > 0 || r.y > 0);
    // 触屏上超出时由拖动平移接管手势，未超出时交还页面滚动
    wrap.style.touchAction = (r.x || r.y) ? 'none' : '';
  }

  // 大小偏离适配默认后露出恢复按钮
  function updateZoomReset() {
    $('btn-reset-size').hidden = Math.abs(state.zoom - 1) < 0.001;
  }

  /* ---------------- 图片载入 ---------------- */

  function useImage(drawable, name) {
    var cw = drawable.naturalWidth || drawable.width;
    var ch = drawable.naturalHeight || drawable.height;
    if (!cw || !ch) return;

    var maxSize = +$('compute-size').value;
    var scale = Math.min(1, maxSize / Math.max(cw, ch));
    var w = Math.max(16, Math.round(cw * scale));
    var h = Math.max(16, Math.round(ch * scale));

    var canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(drawable, 0, 0, w, h);

    state.computeCanvas = canvas;
    state.data = { w: w, h: h };
    state.shapes = [];
    state.model = null;

    if (state.origURL) URL.revokeObjectURL(state.origURL);
    if (drawable.toDataURL) {
      state.origURL = drawable.toDataURL('image/png');
    } else {
      state.origURL = drawable.src || null;
    }
    $('original-img').src = state.origURL;
    $('original-img').hidden = false;
    $('preview-canvas').hidden = true;
    $('empty-state').hidden = true;

    fitStage();
    setStale(true);
    $('btn-export').disabled = true;
    updateStageStatus('status.ready');
    scheduleGenerate(); // 载入即自动生成（若旧生成在跑，先让其退出）
  }

  function loadFile(file) {
    if (!file || !/^image\//.test(file.type)) { toast(PTI18n.t('toast.needImage')); return; }
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () { useImage(img, file.name); };
    img.onerror = function () { URL.revokeObjectURL(url); toast(PTI18n.t('toast.decodeFail')); };
    img.src = url;
  }

  /* ---------------- 生成循环 ---------------- */

  // 换图/重生成时让旧循环尽快自行退出，避免并发写状态
  function scheduleGenerate() {
    if (!state.running) { generate(); return; }
    state.token = (state.token || 0) + 1; // 通知旧循环中止
    setTimeout(scheduleGenerate, 60);
  }

  async function generate() {
    if (state.running) return;
    if (!state.computeCanvas) { toast(PTI18n.t('toast.needUpload')); return; }
    var gp = geomParams();
    if (!gp.types.length) { toast(PTI18n.t('toast.needShape')); return; }
    var myToken = state.token;
    var ap = animParams();

    state.running = true;
    state.cancel = false;
    setStale(false);
    $('btn-generate').disabled = true;
    $('btn-stop').hidden = false;
    $('btn-export').disabled = true;
    if (state.player) state.player.pause();
    $('preview-canvas').hidden = false;
    $('original-img').hidden = true;

    try {
      var w = state.data.w, h = state.data.h;
      var target = state.computeCanvas.getContext('2d').getImageData(0, 0, w, h).data;

      state.model = PT.createModel(target, w, h, {
        types: gp.types,
        alpha: gp.autoAlpha ? 0 : gp.alpha,
        autoAlpha: gp.autoAlpha,
        quality: gp.quality,
        seed: gp.seed,
        bg: 'auto'
      });

      // 预览播放器（首次创建；之后只更新数据）
      if (!state.player) {
        state.player = createTweenPlayer($('preview-canvas'), { w: w, h: h, shapes: [] }, playerConfig());
      } else {
        state.player.setConfig(playerConfig());
      }

      var done = 0, fails = 0;
      var t0 = performance.now();

      while (done < gp.count && !state.cancel && fails < 10 && myToken === state.token) {
        var chunkStart = performance.now();
        while (done < gp.count && fails < 10 && myToken === state.token) {
          var rec = state.model.step();
          if (rec) { done++; fails = 0; } else { fails++; }
          if (performance.now() - chunkStart > 26) break;
        }
        state.shapes = shapesWithBackdrop();
        state.player.setShapes({ w: w, h: h, shapes: state.shapes });
        state.player.pause();
        state.player.seek(state.player.assembledFrac());
        updateGenProgress(done, gp.count);
        await raf();
      }
    } catch (err) {
      if (myToken === state.token) {
        updateStageStatus('status.error', { msg: err && err.message ? err.message : err });
      }
      // 出错时 done / gp / state.model 可能尚未初始化，不能执行下方成功路径的收尾
      // （如 file:// 下内置示例触发画布跨源），但仍保留已有形状的可导出性
      $('btn-export').disabled = state.shapes.length === 0;
      return; // finally 会恢复按钮可用
    } finally {
      // 无论正常结束、被新一次生成取代还是中途异常，都恢复按钮可用
      var superseded = myToken !== state.token;
      state.running = false;
      $('btn-generate').disabled = false;
      $('btn-stop').hidden = true;
    }
    if (superseded) return;
    $('btn-export').disabled = state.shapes.length === 0;
    setProgressFill(done / gp.count);
    var earlyStop = done < gp.count && !state.cancel;
    updateStageStatus('status.done', {
      n: state.shapes.length,
      err: (state.model.score * 100).toFixed(1),
      evals: state.model.evals.toLocaleString(),
      secs: ((performance.now() - t0) / 1000).toFixed(1),
      converged: earlyStop ? PTI18n.t('status.converged') : ''
    });
    if (!state.cancel) {
      state.player.replay();
    }
    if (earlyStop) toast(PTI18n.t('toast.earlyStop', { n: state.shapes.length }));
  }

  // 原版同款：最底层垫一块与图片等大的平均色矩形，标识图像边缘
  // （Geometrize 输出的 shapes[0] 就是它，同样参与全部阶段的补间）
  function shapesWithBackdrop() {
    var list = state.model.exportShapes();
    if (animParams().bg === 'transparent') return list;
    return [{ t: 'rect', p: [0, 0, 1, 1], c: state.model.bg, a: 255 }].concat(list);
  }

  function playerConfig() {
    var c = animParams();
    c.autoplay = false;
    // 生成过程静态拼装：形状在生成位置直接显示，不参与漂移动画；
    // 生成完成后的 replay() 会自动退出该模式
    c.still = true;
    c.onProgress = onPlayerProgress;
    return c;
  }

  function onPlayerProgress(p) {
    var labels = {
      in: PTI18n.t('phase.in'),
      hold: PTI18n.t('phase.hold'),
      contract: PTI18n.t('phase.contract'),
      scatter: PTI18n.t('phase.scatter'),
      gap: PTI18n.t('phase.gap')
    };
    $('time-readout').textContent =
      p.t.toFixed(1) + ' / ' + p.total.toFixed(1) + 's · ' + (labels[p.phase] || '');
    if (!state.scrubbing) $('scrub').value = Math.round(p.frac * 1000);
    setPlayIcon(p.playing);
  }

  function updateGenProgress(done, total) {
    state.progressInfo = { done: done, total: total };
    setProgressFill(done / total);
    renderProgressText();
  }
  function renderProgressText() {
    if (!state.progressInfo) return;
    $('progress-text').textContent = PTI18n.t('progress.text', state.progressInfo);
  }

  function setProgressFill(frac) {
    $('progress-fill').style.width = (clamp01(frac) * 100).toFixed(1) + '%';
  }
  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }

  function setStale(on) {
    state.stale = on;
    $('btn-generate').classList.toggle('stale', on && !!state.computeCanvas);
  }

  /* ---------------- 播放控制 ---------------- */

  function setPlayIcon(playing) {
    $('icon-play').style.display = playing ? 'none' : '';
    $('icon-pause').style.display = playing ? '' : 'none';
    $('btn-play').setAttribute('aria-label', PTI18n.t(playing ? 'aria.pause' : 'aria.play'));
  }

  /* ---------------- 导出 ---------------- */

  function exportMeta() {
    var v = $('embed-width').value;
    return {
      embedMaxWidth: v === 'full' ? '100%' : v,
      viewAspect: viewAspect(),
      title: 'Primitive Tween',
      compress: $('export-compress').checked
    };
  }

  function openExport() {
    if (!state.shapes.length) { toast(PTI18n.t('toast.exportFirst')); return; }
    buildArtifacts();
    switchTab('standalone');
    $('export-modal').hidden = false;
  }

  function buildArtifacts() {
    var data = { w: state.data.w, h: state.data.h, shapes: state.shapes };
    var config = exportConfig();
    state.exportArtifacts = {
      data: data,
      config: config,
      standalone: function () { return PTExport.buildStandalone(data, config, exportMeta()); },
      snippet: function () { return PTExport.buildSnippet(data, config, exportMeta()); },
      json: function () { return PTExport.buildJSON(data, config, exportMeta()); }
    };
    return state.exportArtifacts;
  }

  function switchTab(tab) {
    var A = state.exportArtifacts;
    var desc = PTI18n.t('desc.' + tab);
    if ($('export-compress').checked) desc += ' ' + PTI18n.t('export.compressNote');
    $('export-desc').textContent = desc;
    var text, sizeBytes;
    if (tab === 'standalone') {
      // 文本框展示 iframe 引用方式；大小统计的是实际下载的独立 HTML 文件
      text = '<iframe src="primitive-tween.html" style="width:100%;max-width:' +
        (exportMeta().embedMaxWidth === '100%' ? '100%' : exportMeta().embedMaxWidth + 'px') +
        ';aspect-ratio:' + exportMeta().viewAspect + ';border:0" loading="lazy" title="primitive tween"></iframe>';
      sizeBytes = PTExport.byteSize(A.standalone());
    } else {
      text = tab === 'snippet' ? A.snippet() : A.json();
      sizeBytes = PTExport.byteSize(text);
    }
    $('export-code').value = text;
    $('export-size').textContent = PTI18n.t(tab === 'standalone' ? 'export.sizeFile' : 'export.size',
      { size: (sizeBytes / 1024).toFixed(1) });
    var isFile = tab === 'standalone' || tab === 'json';
    $('btn-download').hidden = !isFile;
    $('btn-copy').hidden = isFile;
    document.querySelectorAll('.modal-tabs button').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    state.exportTab = tab;
  }

  /* ---------------- 小组件 ---------------- */

  var toastTimer = 0;
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('show');
      toastTimer = setTimeout(function () { el.hidden = true; }, 300);
    }, 2200);
  }

  // 状态栏文案以「键 + 参数」记录，重渲染与换语共用同一条路径
  function updateStageStatus(key, params) {
    state.lastStatus = { key: key, params: params };
    $('stat-line').textContent = PTI18n.t(key, params);
  }

  function bindRange(id, fmt) {
    var el = $(id), out = $(id + '-val');
    var sync = function () { if (out) out.textContent = fmt ? fmt(+el.value) : el.value; };
    el.addEventListener('input', sync);
    sync();
  }

  /* ---------------- 事件绑定 ---------------- */

  function bind() {
    // 上传
    $('file-input').addEventListener('change', function (e) {
      if (e.target.files[0]) loadFile(e.target.files[0]);
      e.target.value = '';
    });
    $('btn-upload').addEventListener('click', function () { $('file-input').click(); });

    PTSamples.forEach(function (s, i) {
      var b = $('sample-' + i);
      if (b) b.addEventListener('click', function () { useImage(s.make(), s.name); });
    });

    // 拖放 & 粘贴
    var stage = $('frame-wrap');
    ['dragover', 'dragenter'].forEach(function (ev) {
      stage.addEventListener(ev, function (e) { e.preventDefault(); stage.classList.add('dropping'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      stage.addEventListener(ev, function (e) { e.preventDefault(); stage.classList.remove('dropping'); });
    });
    stage.addEventListener('drop', function (e) {
      if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]);
    });
    window.addEventListener('paste', function (e) {
      var items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      for (var i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') === 0) {
          loadFile(items[i].getAsFile());
          break;
        }
      }
    });

    // 滚轮缩放展示区域（占住滚轮，避免同时滚动页面）；触控板捏合（Ctrl+滚轮）同效
    stage.addEventListener('wheel', function (e) {
      e.preventDefault();
      var dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 40;        // 行模式（Firefox）
      else if (e.deltaMode === 2) dy *= 400;  // 页模式
      state.zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, state.zoom * Math.exp(-dy * 0.0016)));
      fitStage(); // 画布尺寸变化由播放器的 ResizeObserver 处理
    }, { passive: false });
    $('btn-reset-size').addEventListener('click', function () {
      state.zoom = 1;
      state.pan.x = 0;
      state.pan.y = 0;
      fitStage();
    });

    // 放大超出坐标纸后按住拖动平移；拖动结束的那次 click 要拦下，避免触发画布重播
    var panDrag = null, suppressClick = false;
    stage.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      if (e.target.closest && e.target.closest('#btn-reset-size')) return;
      var r = panRange();
      if (!r.x && !r.y) return; // 未超出可视区，不接管，点击仍走重播
      panDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, px: state.pan.x, py: state.pan.y, moved: false };
      e.preventDefault();
    });
    stage.addEventListener('pointermove', function (e) {
      if (!panDrag || e.pointerId !== panDrag.id) return;
      var dx = e.clientX - panDrag.x, dy = e.clientY - panDrag.y;
      if (!panDrag.moved && Math.abs(dx) + Math.abs(dy) > 4) {
        // 拖过阈值才捕获指针：原地点一下（未拖动）的 click 仍落在画布/按钮上
        panDrag.moved = true;
        stage.setPointerCapture(e.pointerId);
        stage.classList.add('panning');
      }
      if (!panDrag.moved) return;
      state.pan.x = panDrag.px + dx;
      state.pan.y = panDrag.py + dy;
      applyPan();
    });
    ['pointerup', 'pointercancel'].forEach(function (ev) {
      stage.addEventListener(ev, function (e) {
        if (!panDrag || e.pointerId !== panDrag.id) return;
        suppressClick = panDrag.moved && ev === 'pointerup';
        panDrag = null;
        stage.classList.remove('panning');
      });
    });
    stage.addEventListener('click', function (e) {
      if (!suppressClick) return;
      suppressClick = false;
      e.stopPropagation(); // 捕获阶段拦下，画布的 clickReplay 收不到
    }, true);
    // 缩放有 0.16s 过渡，期间 offsetWidth 是中间值；过渡结束后按最终尺寸复核平移钳制
    $('stage-frame').addEventListener('transitionend', function (e) {
      if (e.propertyName === 'width' || e.propertyName === 'height') applyPan();
    });

    // 图形化参数（改动后需重新生成）
    ['shape-count', 'alpha', 'alpha-auto', 'quality', 'compute-size', 'seed']
      .forEach(function (id) {
        $(id).addEventListener('input', function () { setStale(true); });
      });
    document.querySelectorAll('.shape-check').forEach(function (el) {
      el.addEventListener('change', function () { setStale(true); });
    });
    bindRange('shape-count', function (v) { return v; });
    bindRange('alpha', function (v) { return v; });
    bindRange('compute-size', function (v) { return v + 'px'; });

    // 每次打开页面随机一个种子，默认结果各不相同
    $('seed').value = randomSeed();

    $('seed-dice').addEventListener('click', function () {
      $('seed').value = randomSeed();
      setStale(true);
      if (!state.running && state.computeCanvas) generate();
    });

    // 动画参数（实时生效）
    ['anim-mode', 't-move', 't-scale', 't-hold', 'explode-dist', 'gray-fade', 'lum-stagger', 'reseed']
      .forEach(function (id) {
        $(id).addEventListener('input', function () {
          if (state.player) state.player.setConfig(animParams());
        });
      });
    bindRange('t-move', function (v) { return v.toFixed(1) + 's'; });
    bindRange('t-scale', function (v) { return v.toFixed(1) + 's'; });
    bindRange('t-hold', function (v) { return v.toFixed(1) + 's'; });
    bindRange('image-scale', function (v) { return v.toFixed(2); });
    bindRange('explode-dist', function (v) { return v.toFixed(2); });

    $('view-ratio').addEventListener('change', function () {
      fitStage();   // 画布尺寸变化由播放器的 ResizeObserver 处理
    });

    $('bg-color').addEventListener('input', function () {
      $('bg-transparent').checked = false;
      if (state.player) state.player.setConfig({ bg: $('bg-color').value });
    });
    $('bg-transparent').addEventListener('change', function () {
      if (state.player) state.player.setConfig({ bg: $('bg-transparent').checked ? 'transparent' : $('bg-color').value });
    });

    // 生成 / 停止
    $('btn-generate').addEventListener('click', generate);
    $('btn-stop').addEventListener('click', function () { state.cancel = true; });

    // 播放控制
    $('btn-play').addEventListener('click', function () {
      if (state.player) state.player.toggle();
    });
    $('btn-replay').addEventListener('click', function () {
      if (state.player) state.player.replay();
    });
    var scrub = $('scrub');
    scrub.addEventListener('pointerdown', function () { state.scrubbing = true; });
    scrub.addEventListener('pointerup', function () { state.scrubbing = false; });
    scrub.addEventListener('input', function () {
      if (state.player) { state.player.pause(); state.player.seek(scrub.value / 1000); }
    });

    // 原图对比（按住）：叠加在播放器画布上，与聚合完成位置对位
    var compare = $('btn-compare');
    var showOrig = function (on) {
      if (state.player) state.player.setCompare(on, $('original-img'));
    };
    compare.addEventListener('pointerdown', function () { showOrig(true); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) {
      compare.addEventListener(ev, function () { showOrig(false); });
    });

    // 导出
    $('btn-export').addEventListener('click', openExport);
    $('export-compress').addEventListener('change', function () {
      if ($('export-modal').hidden) return;
      buildArtifacts();
      switchTab(state.exportTab || 'standalone');
    });
    document.querySelectorAll('.modal-tabs button').forEach(function (b) {
      b.addEventListener('click', function () { switchTab(b.dataset.tab); });
    });
    $('btn-download').addEventListener('click', function () {
      var A = state.exportArtifacts;
      if (!A) return;
      if (state.exportTab === 'json') {
        var name = 'primitive-tween' + ($('export-compress').checked ? '.min' : '') + '.json';
        PTExport.download(name, A.json(), 'application/json');
      }
      else PTExport.download('primitive-tween.html', A.standalone(), 'text/html');
      toast(PTI18n.t('toast.downloadStarted'));
    });
    $('btn-copy').addEventListener('click', function () {
      PTExport.copy($('export-code').value).then(function (ok) {
        toast(ok !== false ? PTI18n.t('toast.copied') : PTI18n.t('toast.copyFail'));
      });
    });
    $('btn-modal-close').addEventListener('click', function () { $('export-modal').hidden = true; });
    $('export-modal').addEventListener('click', function (e) {
      if (e.target === $('export-modal')) $('export-modal').hidden = true;
    });

    // 空格播放/暂停
    window.addEventListener('keydown', function (e) {
      if (e.code !== 'Space') return;
      var tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
      e.preventDefault();
      if (state.player) state.player.toggle();
    });
  }

  bind();
  updateStageStatus('status.initial');

  // 语言切换：静态文案由 i18n.js 统一套用，这里刷新已在屏幕上的动态文案
  document.addEventListener('ptlangchange', function () {
    var s = state.lastStatus;
    if (s) $('stat-line').textContent = PTI18n.t(s.key, s.params);
    renderProgressText();
    if (state.player) state.player.setConfig({}); // 重新派发播放进度，刷新时间读数与播放键 aria
    if (!$('export-modal').hidden) switchTab(state.exportTab || 'standalone');
  });

  // 调试/高级用法出口
  window.PTApp = {
    state: state,
    buildArtifacts: function () { return buildArtifacts(); }
  };
})();
