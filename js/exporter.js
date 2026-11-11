/*
 * exporter.js — 把形状数据 + 播放器源码 + 配置打包为可嵌入的网页代码。
 * 三种产物：独立 HTML 文件 / 内联嵌入代码 / JSON 数据。
 */
(function (global) {
  'use strict';

  var CONFIG_KEYS = [
    'mode', 'moveDur', 'scaleDur', 'holdDur', 'imageScale', 'explodeDist',
    'grayFade', 'lumStagger', 'reseed', 'seed', 'bg',
    'autoplay', 'clickReplay', 'reducedMotion'
  ];

  function round(v, n) {
    var f = Math.pow(10, n == null ? 4 : n);
    return Math.round(v * f) / f;
  }

  function cleanData(data) {
    return {
      w: data.w,
      h: data.h,
      shapes: data.shapes.map(function (s) {
        return {
          t: s.t,
          p: s.p.map(function (v) { return round(v, 5); }),
          c: [Math.round(s.c[0]), Math.round(s.c[1]), Math.round(s.c[2])],
          a: Math.round(s.a)
        };
      })
    };
  }

  function cleanConfig(config) {
    var out = {};
    CONFIG_KEYS.forEach(function (k) {
      if (config[k] !== undefined && typeof config[k] !== 'function') out[k] = config[k];
    });
    return out;
  }

  function scriptBody(id, data, config, meta) {
    meta = meta || {};
    var d = cleanData(data);
    var dataExpr = JSON.stringify(d);
    var decodeLine = '';
    if (meta.compress) { // 压缩：内联自包含的解码器（js/ptw-decode.js）
      dataExpr = 'ptwDecode(' + JSON.stringify(PTEncode.encode(d)) + ')';
      decodeLine = 'var ptwDecode = ' + ptwDecode.toString() + ';\n';
    }
    return '(function () {\n' +
      '"use strict";\n' +
      decodeLine +
      'var DATA = ' + dataExpr + ';\n' +
      'var CONFIG = ' + JSON.stringify(cleanConfig(config)) + ';\n' +
      'var createTweenPlayer = ' + global.createTweenPlayer.toString() + ';\n' +
      'createTweenPlayer(document.getElementById(' + JSON.stringify(id) + '), DATA, CONFIG);\n' +
      '})();';
  }

  // 内联嵌入代码：div + script，粘贴进任何页面即可
  function buildSnippet(data, config, meta) {
    meta = meta || {};
    var id = 'ptw-' + Math.random().toString(36).slice(2, 8);
    var maxW = meta.embedMaxWidth || 860;
    var aspect = meta.viewAspect || (data.w + ' / ' + data.h);
    var bgStyle = (config.bg && config.bg !== 'transparent')
      ? 'background:' + config.bg + ';' : '';
    return '<!-- ' + PTI18n.t('export.comment.snippet') + ' -->\n' +
      '<div id="' + id + '" style="position:relative;width:100%;max-width:' + maxW + 'px;aspect-ratio:' + aspect + ';' + bgStyle + '"></div>\n' +
      '<script>\n' + scriptBody(id, data, config, meta) + '\n</script>';
  }

  // 独立 HTML 文件：双击即可打开，也可放服务器用 iframe 引用
  function buildStandalone(data, config, meta) {
    meta = meta || {};
    var maxW = meta.embedMaxWidth || 860;
    var aspect = meta.viewAspect || (data.w + ' / ' + data.h);
    var pageBg = (config.bg && config.bg !== 'transparent') ? config.bg : '#0d1218';
    var title = meta.title || 'Primitive Tween';
    return '<!doctype html>\n' +
      '<html lang="' + PTI18n.getLang() + '">\n' +
      '<head>\n' +
      '<meta charset="utf-8">\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<title>' + title + '</title>\n' +
      '<!-- ' + PTI18n.t('export.comment.standalone') + ' -->\n' +
      '<style>\n' +
      'html,body{height:100%}\n' +
      'body{margin:0;display:flex;align-items:center;justify-content:center;background:' + pageBg + ';}\n' +
      '.ptw-stage{width:min(96vw,' + maxW + 'px)}\n' +
      '.ptw-frame{position:relative;width:100%;aspect-ratio:' + aspect + ';}\n' +
      '.ptw-frame canvas{position:absolute;inset:0;width:100%;height:100%;display:block}\n' +
      '</style>\n' +
      '</head>\n' +
      '<body>\n' +
      '<div class="ptw-stage"><div class="ptw-frame" id="ptw-stage-inner"></div></div>\n' +
      '<script>\n' + scriptBody('ptw-stage-inner', data, config, meta) + '\n</script>\n' +
      '</body>\n' +
      '</html>';
  }

  function buildJSON(data, config, meta) {
    var d = meta && meta.compress ? PTEncode.encode(cleanData(data)) : cleanData(data);
    return JSON.stringify({
      generator: PTI18n.t('json.generator'),
      algorithm: 'fogleman/primitive (MIT) JS port',
      data: d,
      config: cleanConfig(config)
    }, null, meta && meta.compress ? undefined : 1); // 压缩时不缩进
  }

  function download(filename, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { /* 忽略 */ }
    ta.remove();
    return ok;
  }

  function byteSize(text) {
    return new Blob([text]).size;
  }

  global.PTExport = {
    buildSnippet: buildSnippet,
    buildStandalone: buildStandalone,
    buildJSON: buildJSON,
    download: download,
    copy: copy,
    byteSize: byteSize
  };

})(typeof window !== 'undefined' ? window : globalThis);
