/*
 * samples.js — 内置示例图片：公有领域名画（JPEG 存于 img/，按相对路径加载）。
 *
 * 神奈川冲浪里     葛饰北斋，约 1831（公有领域）
 * 戴珍珠耳环的少女 约翰内斯·维米尔，约 1665（公有领域）
 * 星月夜           文森特·梵高，1889（公有领域）
 * 均取自 Wikimedia Commons 的缩略图，已缩至长边 640px。
 */
(function (global) {
  'use strict';

  // 按路径载入一幅画；make() 返回已解码的 <img>（app.js 的 useImage 直接兼容）。
  // nameKey 是画作名称的 i18n 键，仅用于加载未完成时的画布提示。
  function painting(src, nameKey) {
    var img = new Image();
    img.src = src;

    return function () {
      if (img.complete && img.naturalWidth) return img;
      // 图片尚未解码或加载失败时给出可见提示，而不是静默失败
      var c = document.createElement('canvas');
      c.width = 640; c.height = 420;
      var x = c.getContext('2d');
      x.fillStyle = '#111418'; x.fillRect(0, 0, 640, 420);
      x.fillStyle = '#8ba2b4';
      x.font = '20px sans-serif'; x.textAlign = 'center';
      x.fillText(PTI18n.t('samples.loadFail', { name: PTI18n.t(nameKey) }), 320, 210);
      return c;
    };
  }

  global.PTSamples = [
    { name: 'The Great Wave off Kanagawa', make: painting('img/great-wave.jpg', 'sample.full.greatWave') },
    { name: 'Girl with a Pearl Earring', make: painting('img/girl-with-pearl-earring.jpg', 'sample.full.pearl') },
    { name: 'The Starry Night', make: painting('img/starry-night.jpg', 'sample.full.starry') }
  ];

})(typeof window !== 'undefined' ? window : globalThis);
