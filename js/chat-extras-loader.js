(function () {
  'use strict';
  // 聊天内页非首屏必需脚本：在 chat-core 启动后按原顺序并行下载、顺序执行，
  // 把「正在打开…」从等 50+ 个脚本缩短到等核心 7 个脚本。
  var BASE = '../js/';

  // 第一梯队：聊天界面交互马上可能用到（仍在首屏渲染前后加载，避免点了没反应）
  var IMMEDIATE = [
    'avatar-frame.js?v=20261111b',
    'nano-notify.js?v=20261220i',
    'keep-alive.js?v=20261220e',
    'reroll-reason.js?v=20261204a',
    'cycle-store.js?v=20261204a',
    'nano-badge.js?v=20261219a',
    'nano-call-audio.js?v=20261024f',
    'group-store.js?v=20261123a',
    'nano-idb.js?v=20261112a',
    'family-card-store.js?v=20261116a',
    'nano-pay.js?v=20261204a',
    'nano-holiday.js?v=20261219a',
    'builtin-worldbook.js?v=20261025b',
    'schedule-bridge.js?v=20261215b',
    'xinsu.js?v=20261222a',
    'chat-forward.js?v=20261204a',
    'nano-prompts.js?v=20261230c',
    'chat-presets.js?v=20261230c',
    'social-graph.js?v=20261123a',
    'nano-translate.js?v=20261122a',
    'roleplay-prompt.js?v=20261208b',
    'chat-transfer.js?v=20261020j',
    'chat-gift.js?v=20261230a',
    'chat-image.js?v=20261222a',
    'chat-more.js?v=20261226a',
    'chat-place.js?v=20261230a',
    'chat-voice.js?v=20261230a',
    'nano-nai.js?v=20261207a',
    'nano-image.js?v=20261222g',
    'nano-tts.js?v=20261222b',
    'nano-mcp-runtime.js?v=20261124c',
    'nano-mcp-chat.js?v=20261219a',
    'mem-link.js?v=20261220c',
    'nano-heart-builtin.js?v=20261110l',
    'heart.js?v=20261226b'
  ];

  // 第二梯队：低频/重型功能，首条消息渲染完成后再加载，避免抢首屏 CPU 与带宽
  var IDLE = [
    'live-photo.js?v=20261221a',
    'nano-gallery.js?v=20261207a',
    'jszip.min.js?v=20261204a',
    'nano-assistant-knowledge.js?v=20261222a',
    'nano-files.js?v=20261222a',
    'nano-assistant-tools.js?v=20261226a',
    'char-wealth.js?v=20261116a',
    'album-store.js?v=20261222c',
    'travel-store.js?v=20261222a',
    'travel-api.js?v=20261204a',
    'travel-bridge.js?v=20261222c',
    'nano-export.js?v=20261222a'
  ];

  var idleStarted = false;
  function loadList(list) {
    var host = document.head || document.body || document.documentElement;
    if (!host) return;
    list.forEach(function (item) {
      try {
        var s = document.createElement('script');
        s.src = BASE + item;
        // async=false：并行下载、按插入顺序执行，避免脚本之间顺序依赖被打乱
        s.async = false;
        s.defer = false;
        host.appendChild(s);
      } catch (e) {}
    });
  }
  function loadIdle() {
    if (idleStarted) return;
    idleStarted = true;
    loadList(IDLE);
  }

  // 先加载第一梯队（异步并行，不阻塞 DOMContentLoaded / 首屏绘制）
  loadList(IMMEDIATE);

  // 首条消息画出后（nano-chat-ready）再加载第二梯队；加兜底定时器防止事件漏发
  try {
    window.addEventListener('nano-chat-ready', function () {
      setTimeout(loadIdle, 350);
    }, { once: true });
  } catch (e) {}
  setTimeout(function () {
    if (window.__nanoChatReady) setTimeout(loadIdle, 300);
  }, 1200);
  setTimeout(loadIdle, 2600);
})();
