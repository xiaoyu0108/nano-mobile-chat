(function () {
  'use strict';
  // 线下页低频/重型脚本：offline.js 启动后再并行加载，避免阻塞首屏
  var BASE = '../js/';
  var LIST = [
    'avatar-frame.js?v=20261111b',
    'mem-link.js?v=20261220c',
    'nano-holiday.js?v=20261219a',
    'nano-png-json.js?v=20261116a',
    'nano-tts.js?v=20261222b',
    'live-photo.js?v=20261221a',
    'nano-gallery.js?v=20261207a',
    'jszip.min.js?v=20261204a',
    'nano-nai.js?v=20261207a',
    'nano-image.js?v=20261222g',
    'api-float.js?v=20261226a'
  ];
  var host = document.head || document.body || document.documentElement;
  if (!host) return;
  LIST.forEach(function (item) {
    try {
      var s = document.createElement('script');
      s.src = BASE + item;
      s.async = false;
      s.defer = false;
      host.appendChild(s);
    } catch (e) {}
  });
})();
