// ============================================================
// market.js — 共享集市
// ------------------------------------------------------------
// 共享：所有资源通过 Nano 的 Cloudflare Worker（nano-push 后端）中转，
//       任何用户发布的资源，其他人打开集市都能看到并下载/导入。
//       未配置服务器时自动降级为「仅本机」模式，并提示去配置。
//
// 导入目标（写入对应功能的真实存储，导入即在对应功能区生效）：
//   线上美化  -> 线上美化      beautify_chat_v2
//   全局美化  -> 聊天美化      beautify_global_v2
//   线下美化  -> 线下美化      MeetSettingsDB / main_settings.customCSS
//   心声美化  -> 心声弹窗      nano_voice_applied_css
//   世界书    -> nano_worldbook_db / worldbook_data
//   表情包    -> nano_api_db / emoji_data (nano_emoji_data)
//   角色卡    -> nano_characters_db / characters
// ============================================================
(function () {
  'use strict';

  /* ============================================================
     分类 & 图标
     ============================================================ */
  var CATEGORIES = [
    { name: '线上美化', desc: '聊天界面视觉方案', key: 'online' },
    { name: '聊天美化', desc: '聊天列表 / 全站通用样式', key: 'global' },
    { name: '线下美化', desc: '离线页面本地样式', key: 'offline' },
    { name: '心声美化', desc: '心声弹窗展示样式', key: 'thought' },
    { name: '世界书',   desc: '设定规则扩展条目', key: 'lore' },
    { name: '表情包',   desc: '聊天图片表情素材', key: 'sticker' },
    { name: '角色卡',   desc: '角色卡设定文件', key: 'character' },
    { name: '小组件',   desc: '桌面小组件与代码', key: 'widget' },
    { name: '状态栏',   desc: 'HTML / CSS / 写什么', key: 'statusbar' },
    { name: '提示词',   desc: '线下 / 线上 / 群聊 / 社交', key: 'prompt' },
    { name: '对话预设', desc: '线上 / 线下 Prompt 预设', key: 'preset' },
    { name: '其他',     desc: '线下文件与 APP HTML', key: 'other' }
  ];

  var catSvgs = {
    online: '<svg viewBox="0 0 24 24"><rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M10 6.5h4M10 10h3"/><circle cx="15" cy="16.5" r="1" fill="currentColor" stroke="none"/></svg>',
    global: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M3 9h18M9 9v12"/></svg>',
    offline: '<svg viewBox="0 0 24 24"><path d="M5 3h10l4 4v14H5z"/><path d="M14 3v5h5M8 13h8M8 17h6"/></svg>',
    thought: '<svg viewBox="0 0 24 24"><path d="M21 9c0 4.5-8 9-9 9s-9-4.5-9-9a4.5 4.5 0 0 1 9-1.5A4.5 4.5 0 0 1 21 9Z"/><circle cx="12" cy="9" r="1" fill="currentColor" stroke="none"/></svg>',
    lore: '<svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22z"/><path d="M4 5.5v14A2.5 2.5 0 0 1 6.5 17H20"/><path d="M8 7h8M8 11h6"/></svg>',
    sticker: '<svg viewBox="0 0 24 24"><path d="M4 4h16v11l-5 5H4z"/><path d="M15 20v-5h5"/><circle cx="8.5" cy="9.5" r=".8" fill="currentColor" stroke="none"/><circle cx="12" cy="9.5" r=".8" fill="currentColor" stroke="none"/><circle cx="15.5" cy="9.5" r=".8" fill="currentColor" stroke="none"/><path d="M8 13c2 1.5 6 1.5 8 0"/></svg>',
    character: '<svg viewBox="0 0 24 24"><circle cx="12" cy="7.5" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/><path d="M3 4v4M1 6h4M21 4v4M19 6h4"/></svg>',
    widget: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="5" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="10" width="8" height="11" rx="2"/></svg>',
    statusbar: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 9h18"/><path d="M7 13h4M7 16h7"/></svg>',
    prompt: '<svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/><path d="M8 8h8M8 12h5"/></svg>',
    preset: '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10"/><circle cx="17" cy="18" r="2.5"/></svg>',
    other: '<svg viewBox="0 0 24 24"><path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5v-9Z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/><path d="M7.5 5.2 16.5 9.7"/></svg>'
  };

  var ICONS = {
    like: '<svg viewBox="0 0 24 24"><path d="M7 10v10H4V10h3Z"/><path d="M7 10l4-7c1.5 0 2.5 1.5 1.5 3.5L11 10h6a2 2 0 0 1 2 2l-1 6a2 2 0 0 1-2 2H7"/></svg>',
    // 下载：向下箭头 + 托盘
    download: '<svg viewBox="0 0 24 24"><path d="M12 4v10"/><path d="m8 11 4 3.5 4-3.5"/><path d="M5 19.5h14"/></svg>',
    // 导入：箭头进入一个 App 方块（横向进入 + 内部加号），和下载的竖向箭头明显区分
    import: '<svg viewBox="0 0 24 24"><rect x="10.5" y="4.5" width="9.5" height="15" rx="2.5"/><path d="M2.8 12h6.9"/><path d="m6.5 8.8 3.2 3.2-3.2 3.2"/><path d="M15.25 9.8v4.4M13.05 12h4.4"/></svg>',
    back: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m16.5 16.5 4 4"/></svg>',
    image: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/></svg>'
  };

  var PROMPT_PARTS = [
    { key: 'offline', name: '线下' },
    { key: 'online', name: '线上' },
    { key: 'group', name: '群聊' },
    { key: 'social', name: '社交软件' }
  ];
  var OTHER_TYPES = [
    { key: 'file', name: '普通文件' },
    { key: 'offline-rules', name: '线下规则' },
    { key: 'offline-style', name: '线下文风' },
    { key: 'app-html', name: 'APP HTML' }
  ];
  function promptPartName(key) {
    for (var i = 0; i < PROMPT_PARTS.length; i++) if (PROMPT_PARTS[i].key === key) return PROMPT_PARTS[i].name;
    return '线下';
  }
  function otherTypeName(key) {
    for (var i = 0; i < OTHER_TYPES.length; i++) if (OTHER_TYPES[i].key === key) return OTHER_TYPES[i].name;
    return '普通文件';
  }

  var $ = function (id) { return document.getElementById(id); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }
  function catName(k) { for (var i = 0; i < CATEGORIES.length; i++) if (CATEGORIES[i].key === k) return CATEGORIES[i].name; return k || '其他'; }
  function fileSize(n) {
    if (n == null) return '文件资源';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(2) + ' MB';
  }
  function fileExt(name) {
    var e = String(name || 'FILE').split('.').pop().toUpperCase();
    return e.length > 5 || e.indexOf('/') >= 0 ? 'FILE' : e;
  }
  function today() {
    return new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
  }
  function rand(n) { return Math.random().toString(36).slice(2, 2 + (n || 4)); }
  function postToShell(msg) {
    try { if (window.parent && window.parent !== window) window.parent.postMessage(msg, '*'); } catch (e) {}
  }
  function avatarHTML(avatar, name, cls) {
    if (avatar) return '<div class="' + (cls || 'avatar') + '"><img src="' + esc(avatar) + '" alt=""></div>';
    return '<div class="' + (cls || 'avatar') + '">' + esc((name || 'U').slice(0, 1) || 'U') + '</div>';
  }

  /* ============================================================
     文件 <-> dataURL 工具
     ============================================================ */
  var URL_CACHE = typeof WeakMap === 'function' ? new WeakMap() : null;
  function blobURL(blob) {
    if (!blob) return '';
    if (URL_CACHE) { var h = URL_CACHE.get(blob); if (h) return h; var u = URL.createObjectURL(blob); URL_CACHE.set(blob, u); return u; }
    return URL.createObjectURL(blob);
  }
  function blobToDataURL(blob) {
    return new Promise(function (res) {
      try { var r = new FileReader(); r.onload = function () { res(String(r.result || '')); }; r.onerror = function () { res(''); }; r.readAsDataURL(blob); }
      catch (e) { res(''); }
    });
  }
  function dataURLToBlob(dataURL) {
    try {
      var parts = String(dataURL).split(',');
      var mime = (parts[0].match(/:(.*?);/) || [, 'application/octet-stream'])[1];
      var bin = atob(parts[1] || '');
      var len = bin.length, u8 = new Uint8Array(len);
      for (var i = 0; i < len; i++) u8[i] = bin.charCodeAt(i);
      return new Blob([u8], { type: mime });
    } catch (e) { return null; }
  }
  function dataURLToArrayBuffer(dataURL) {
    var b = dataURLToBlob(dataURL);
    if (!b) return Promise.resolve(new ArrayBuffer(0));
    if (b.arrayBuffer) return b.arrayBuffer();
    return new Promise(function (res) { var r = new FileReader(); r.onload = function () { res(r.result); }; r.onerror = function () { res(new ArrayBuffer(0)); }; r.readAsArrayBuffer(b); });
  }
  function dataURLToText(dataURL) {
    var b = dataURLToBlob(dataURL);
    if (!b) return Promise.resolve('');
    return new Promise(function (res) { var r = new FileReader(); r.onload = function () { res(String(r.result || '')); }; r.onerror = function () { res(''); }; r.readAsText(b); });
  }
  // 大角色卡不要手工 atob + new Uint8Array（会同时留 3 份大对象）。
  // 现代浏览器直接 fetch(dataURL) 由浏览器解码，内存峰值更低。
  async function dataURLToArrayBufferFast(dataURL) {
    try {
      var r = await fetch(dataURL);
      if (r.ok) return await r.arrayBuffer();
    } catch (e) {}
    return await dataURLToArrayBuffer(dataURL);
  }
  async function dataURLToTextFast(dataURL) {
    try {
      var r = await fetch(dataURL);
      if (r.ok) return await r.text();
    } catch (e) {}
    return await dataURLToText(dataURL);
  }
  // 压缩图片为 JPEG dataURL（尽量保留画质：max 2048，q0.9）
  function compressImage(file, max, quality) {
    max = max || 2048; quality = quality || 0.9;
    return new Promise(function (resolve) {
      try {
        var url = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () {
          try {
            var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
            if (w > max || h > max) {
              if (w >= h) { h = Math.round(h * max / w); w = max; } else { w = Math.round(w * max / h); h = max; }
            }
            var cv = document.createElement('canvas');
            cv.width = w; cv.height = h;
            cv.getContext('2d').drawImage(img, 0, 0, w, h);
            URL.revokeObjectURL(url);
            resolve(cv.toDataURL('image/jpeg', quality));
          } catch (e) { URL.revokeObjectURL(url); blobToDataURL(file).then(resolve); }
        };
        img.onerror = function () { URL.revokeObjectURL(url); blobToDataURL(file).then(resolve); };
        img.src = url;
      } catch (e) { blobToDataURL(file).then(resolve); }
    });
  }

  // 大角色卡 PNG 直接整张塞进角色头像会占很多内存 / IndexedDB 空间：
  // 小图原样保留；超过 1.2MB 时按最长边 1024 缩成 WebP（保留透明），
  // 既保住能看清的头像，又避免大卡片在手机上导入时爆内存。
  function resizeImageToDataURL(blob, max) {
    return new Promise(function (resolve) {
      var url = '';
      try { url = URL.createObjectURL(blob); } catch (e) { resolve(blobToDataURL(blob)); return; }
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          if (w > max || h > max) {
            if (w >= h) { h = Math.max(1, Math.round(h * max / w)); w = max; }
            else { w = Math.max(1, Math.round(w * max / h)); h = max; }
          }
          var cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          cv.getContext('2d').drawImage(img, 0, 0, w, h);
          var out = '';
          try { out = cv.toDataURL('image/webp', 0.9); } catch (e) {}
          if (!/^data:image\/webp/i.test(out)) out = cv.toDataURL('image/png');
          try { URL.revokeObjectURL(url); } catch (e) {}
          resolve(out || '');
        } catch (e) { try { URL.revokeObjectURL(url); } catch (e2) {} resolve(blobToDataURL(blob)); }
      };
      img.onerror = function () { try { URL.revokeObjectURL(url); } catch (e) {} resolve(blobToDataURL(blob)); };
      img.src = url;
    });
  }
  async function cardAvatarDataURL(blob) {
    try {
      if (!blob) return '';
      if (blob.size <= 1.2 * 1024 * 1024) return await blobToDataURL(blob);
      return await resizeImageToDataURL(blob, 1024);
    } catch (e) {
      try { return await blobToDataURL(blob); } catch (e2) { return ''; }
    }
  }

  /* ============================================================
     共享后端（复用 nano-push Worker）
     ============================================================ */
  var DEFAULT_BASE = 'https://nanopush.nano315.online';
  function baseURL() {
    var v = '';
    // 自带共享服务器：默认直接用内置地址，不再让用户填写。
    // 只有开发者显式写过 nano_market_endpoint 时才覆盖（保留自建后端能力）。
    try { v = (localStorage.getItem('nano_market_endpoint') || '').trim(); } catch (e) {}
    v = v.replace(/\/+$/, '');
    return v || DEFAULT_BASE;
  }
  function api(path, opts, retryBuiltin) {
    var base = baseURL();
    opts = opts || {};
    opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
    try {
      var accTok = localStorage.getItem('nano_account_token') || '';
      if (accTok && !opts.headers.Authorization) opts.headers.Authorization = 'Bearer ' + accTok;
    } catch (e) {}
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    if (ctrl) { opts.signal = ctrl.signal; setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 9000); }
    return fetch(base + path, opts).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    }).catch(function (err) {
      // 旧版本可能把不可用的自定义地址留在本机：自动回退到内置服务器，不用用户再手动连接。
      if (!retryBuiltin && base !== DEFAULT_BASE && (!opts.method || /^get$/i.test(opts.method))) return api(path, opts, true);
      throw err;
    });
  }
  var MODE = { server: 'server', local: 'local' };
  var mode = MODE.local;
  function isAdmin() {
    try { return String(localStorage.getItem('nano_account_role') || '') === 'admin'; } catch (e) { return false; }
  }

  /* ============================================================
     本机存储（自己的资源 / 离线缓存）
     ============================================================ */
  var DB_NAME = 'NanoMarketDB', DB_VER = 1, db = null;
  function openDB() {
    return new Promise(function (res, rej) {
      var r = indexedDB.open(DB_NAME, DB_VER);
      r.onupgradeneeded = function (e) {
        var d = e.target.result;
        if (!d.objectStoreNames.contains('posts')) d.createObjectStore('posts', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('settings')) d.createObjectStore('settings', { keyPath: 'key' });
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function idbAll(s) { return new Promise(function (res, rej) { var r = db.transaction(s, 'readonly').objectStore(s).getAll(); r.onsuccess = function () { res(r.result || []); }; r.onerror = function () { rej(r.error); }; }); }
  function idbGet(s, k) { return new Promise(function (res, rej) { var r = db.transaction(s, 'readonly').objectStore(s).get(k); r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }
  function idbPut(s, v) { return new Promise(function (res, rej) { var tx = db.transaction(s, 'readwrite'); tx.objectStore(s).put(v); tx.oncomplete = function () { res(); }; tx.onerror = function () { rej(tx.error); }; }); }
  function idbDel(s, k) { return new Promise(function (res, rej) { var tx = db.transaction(s, 'readwrite'); tx.objectStore(s).delete(k); tx.oncomplete = function () { res(); }; tx.onerror = function () { rej(tx.error); }; }); }

  /* ============================================================
     状态
     ============================================================ */
  var feed = [];               // 摘要列表（首页/分类）
  var fullCache = {};          // id -> 完整数据（含 images/files dataURL）
  var owned = {};              // id -> token（自己发布的）
  var liked = {};              // id -> 1（我点赞过的）
  var hidden = {};             // id -> 1（服务器删不掉时，至少在本机隐藏）
  var user = { name: '资源玩家', bio: '分享灵感，也收藏灵感。', avatar: '' };
  var totalImports = 0;
  var selectedCategory = 'all';
  var detailId = null;
  var editingPostId = null;
  var editExistingImages = []; // 编辑帖子时保留的旧图片 URL/dataURL
  var editExistingFiles = [];  // 编辑帖子时保留的旧文件对象
  var editBaseItem = null;
  var draftImages = [];        // {blob,name}
  var draftFiles = [];         // File
  var avatarDraft = null;

  function loadOwned() {
    try { owned = JSON.parse(localStorage.getItem('market_owned') || '{}') || {}; } catch (e) { owned = {}; }
    try { liked = JSON.parse(localStorage.getItem('market_liked') || '{}') || {}; } catch (e) { liked = {}; }
    try { hidden = JSON.parse(localStorage.getItem('market_hidden') || '{}') || {}; } catch (e) { hidden = {}; }
  }
  function saveOwned() { try { localStorage.setItem('market_owned', JSON.stringify(owned)); } catch (e) {} }
  function saveLiked() { try { localStorage.setItem('market_liked', JSON.stringify(liked)); } catch (e) {} }
  function saveHidden() { try { localStorage.setItem('market_hidden', JSON.stringify(hidden)); } catch (e) {} }
  function isOwner(id) { return !!owned[id]; }

  /* ============================================================
     恢复码（本机生成，服务端只存 SHA-256 hash）
     ============================================================ */
  var RECOVERY_KEY = 'market_recovery_code';
  var RECOVERY_CLAIMED_KEY = 'market_owner_claimed';
  function normalizeRecoveryCode(s) {
    var u = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (u.indexOf('NANO') === 0) u = u.slice(4);
    return u;
  }
  function formatRecoveryCode(norm) {
    var b = normalizeRecoveryCode(norm);
    var groups = b.match(/.{1,5}/g) || [];
    return groups.length ? ('NANO-' + groups.join('-')) : '';
  }
  function generateRecoveryCode() {
    var alpha = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    var bytes = new Uint8Array(20);
    try { crypto.getRandomValues(bytes); }
    catch (e) { for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256); }
    var out = '';
    for (var j = 0; j < bytes.length; j++) out += alpha[bytes[j] % alpha.length];
    return formatRecoveryCode(out);
  }
  function getSavedRecoveryCode() {
    try { return localStorage.getItem(RECOVERY_KEY) || ''; } catch (e) { return ''; }
  }
  function saveRecoveryCode(code) {
    var f = formatRecoveryCode(code);
    try { localStorage.setItem(RECOVERY_KEY, f); } catch (e) {}
    return f;
  }
  function ensureRecoveryCode() {
    var cur = getSavedRecoveryCode();
    if (normalizeRecoveryCode(cur).length >= 12) return formatRecoveryCode(cur);
    return saveRecoveryCode(generateRecoveryCode());
  }
  function rotr32(x, n) { return (x >>> n) | (x << (32 - n)); }
  var __shaK = null;
  function sha256HexFallback(str) {
    if (!__shaK) {
      var k = [], pc = 0;
      for (var cand = 2; pc < 64; cand++) {
        var prime = true;
        for (var d = 2; d * d <= cand; d++) { if (cand % d === 0) { prime = false; break; } }
        if (prime) { k[pc++] = (Math.pow(cand, 1 / 3) * Math.pow(2, 32)) | 0; }
      }
      __shaK = k;
    }
    var bytes = [];
    for (var i = 0; i < str.length; i++) bytes.push(str.charCodeAt(i) & 255);
    var bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    bytes.push(0, 0, 0, 0, (bitLen >>> 24) & 255, (bitLen >>> 16) & 255, (bitLen >>> 8) & 255, bitLen & 255);
    var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    for (var off = 0; off < bytes.length; off += 64) {
      var w = new Array(64);
      for (var i2 = 0; i2 < 16; i2++) w[i2] = (bytes[off + i2 * 4] << 24) | (bytes[off + i2 * 4 + 1] << 16) | (bytes[off + i2 * 4 + 2] << 8) | bytes[off + i2 * 4 + 3];
      for (var i3 = 16; i3 < 64; i3++) {
        var s0 = rotr32(w[i3 - 15], 7) ^ rotr32(w[i3 - 15], 18) ^ (w[i3 - 15] >>> 3);
        var s1 = rotr32(w[i3 - 2], 17) ^ rotr32(w[i3 - 2], 19) ^ (w[i3 - 2] >>> 10);
        w[i3] = (w[i3 - 16] + s0 + w[i3 - 7] + s1) | 0;
      }
      var a = h[0], b = h[1], c = h[2], d2 = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
      for (var i4 = 0; i4 < 64; i4++) {
        var S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
        var ch = (e & f) ^ (~e & g);
        var t1 = (hh + S1 + ch + __shaK[i4] + w[i4]) | 0;
        var S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) | 0;
        hh = g; g = f; f = e; e = (d2 + t1) | 0; d2 = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d2) | 0;
      h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
    }
    return h.map(function (x) { return ('00000000' + (x >>> 0).toString(16)).slice(-8); }).join('');
  }
  async function marketOwnerHash(code) {
    var norm = normalizeRecoveryCode(code);
    if (!norm) return '';
    var data = 'nano-market-owner-v1:' + norm;
    try {
      if (window.crypto && crypto.subtle && typeof TextEncoder !== 'undefined') {
        var buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data));
        return Array.from(new Uint8Array(buf)).map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      }
    } catch (e) {}
    return sha256HexFallback(data);
  }
  function loadClaimed() {
    try { return JSON.parse(localStorage.getItem(RECOVERY_CLAIMED_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function markClaimed(id, persist) {
    if (!id) return;
    var m = loadClaimed();
    m[id] = 1;
    if (persist !== false) { try { localStorage.setItem(RECOVERY_CLAIMED_KEY, JSON.stringify(m)); } catch (e) {} }
  }
  function renderRecoveryUI() {
    var code = ensureRecoveryCode();
    var el = $('recoveryCodeText');
    if (el) el.textContent = code;
  }
  async function claimOwnedPosts() {
    if (mode !== MODE.server) return;
    var ids = Object.keys(owned).filter(function (id) { return owned[id]; });
    if (!ids.length) return;
    var claimed = loadClaimed();
    var pending = ids.filter(function (id) { return !claimed[id]; });
    if (!pending.length) return;
    var hash = await marketOwnerHash(ensureRecoveryCode());
    if (!hash) return;
    var m = loadClaimed();
    for (var i = 0; i < pending.length && i < 50; i++) {
      try {
        var r = await api('/market/claim', { method: 'POST', body: JSON.stringify({ id: pending[i], token: owned[pending[i]], ownerHash: hash }) });
        if (r && r.ok) {
          m[pending[i]] = 1;
          if (r.token) { owned[pending[i]] = String(r.token); saveOwned(); }
        }
      } catch (e) {
        var msg = String((e && e.message) || '');
        if (/http 403|http 409/.test(msg)) m[pending[i]] = 1;
      }
    }
    try { localStorage.setItem(RECOVERY_CLAIMED_KEY, JSON.stringify(m)); } catch (e) {}
  }
  async function syncFeedFromServer() {
    var r = await api('/market/list');
    if (!r || !r.ok || !Array.isArray(r.items)) throw new Error('bad');
    mode = MODE.server;
    feed = r.items.filter(function (s) { return s && !hidden[s.id]; });
    var localOwn = [];
    try { localOwn = (await idbAll('posts')).filter(function (it) { return isOwner(it.id) && !hidden[it.id]; }); } catch (e) {}
    localOwn.forEach(function (it) {
      fullCache[it.id] = it;
      if (!feed.some(function (s) { return s.id === it.id; })) feed.unshift(toSummary(it));
    });
    writeFeedCache();
    updateModeBanner();
  }
  async function recoverMarketResources(rawCode) {
    var norm = normalizeRecoveryCode(rawCode);
    if (norm.length < 12) throw new Error('恢复码格式不正确');
    var curCode = ensureRecoveryCode();
    if (normalizeRecoveryCode(curCode) !== norm && Object.keys(owned).length) {
      if (!confirm('当前设备已有自己的发布记录。切换为输入的恢复码后，找回的资源会合并进来，之后新发布的资源将归到新恢复码。继续吗？')) return 0;
    }
    var hash = await marketOwnerHash(norm);
    var r = await api('/market/recover', { method: 'POST', body: JSON.stringify({ ownerHash: hash }) });
    if (!r || !r.ok || !Array.isArray(r.items)) throw new Error('服务器暂不支持恢复');
    if (!r.items.length) {
      toast('这个恢复码下还没有找回任何资源');
      return 0;
    }
    var added = 0;
    var claimed = loadClaimed();
    r.items.forEach(function (it) {
      if (!it || !it.id || it.token == null) return;
      owned[it.id] = String(it.token);
      claimed[it.id] = 1;
      added++;
    });
    saveOwned();
    try { localStorage.setItem(RECOVERY_CLAIMED_KEY, JSON.stringify(claimed)); } catch (e) {}
    saveRecoveryCode(formatRecoveryCode(norm));
    try { await syncFeedFromServer(); } catch (e) {}
    renderRecoveryUI();
    renderHome();
    updateProfile();
    toast(added ? ('已找回 ' + added + ' 个资源') : '没有可恢复的资源');
    return added;
  }
  function exportMarketBackup() {
    var data = { type: 'nano-market-backup', version: 1, exportedAt: Date.now(), recoveryCode: ensureRecoveryCode(), owned: owned };
    var text = JSON.stringify(data, null, 2);
    if (window.NanoExport && NanoExport.file) {
      window.NanoExport.file({ name: 'nano-market-backup.json', text: text, preferShare: true });
      return;
    }
    var blob = new Blob([text], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = 'nano-market-backup.json';
    document.body.appendChild(a); a.click();
    setTimeout(function () { try { URL.revokeObjectURL(url); a.remove(); } catch (e) {} }, 400);
  }
  async function importMarketBackupFile(file) {
    if (!file) return;
    var txt = await file.text();
    var obj = null;
    try { obj = JSON.parse(txt); } catch (e) {
      // 也允许直接上传只含恢复码的文本文件
      var fromText = normalizeRecoveryCode(txt);
      if (fromText.length >= 12) { await recoverMarketResources(fromText); return; }
      throw new Error('备份文件格式不正确');
    }
    var code = obj && (obj.recoveryCode || obj.code || obj.recovery);
    if (obj && obj.owned && typeof obj.owned === 'object') {
      Object.keys(obj.owned).forEach(function (id) { if (id && obj.owned[id]) owned[id] = String(obj.owned[id]); });
      saveOwned();
    }
    if (code && normalizeRecoveryCode(code).length >= 12) {
      try { await recoverMarketResources(code); } catch (e) { toast('恢复失败：' + ((e && e.message) || '请重试')); }
      return;
    }
    if (obj && obj.owned) {
      try { await syncFeedFromServer(); } catch (e) {}
      renderHome(); updateProfile(); renderRecoveryUI();
      toast('已导入本机备份');
    } else {
      throw new Error('没有识别到恢复码或备份数据');
    }
  }

  /* ============================================================
     摘要 / 完整对象
     ============================================================ */
  function toSummary(it) {
    return {
      id: it.id, title: it.title, category: it.category,
      desc: (it.desc || '').slice(0, 200), tags: it.tags || [],
      author: it.author, avatar: it.avatar || '', date: it.date, created: it.created,
      cover: it.cover || (it.images && it.images[0]) || '', imageCount: (it.images || []).length,
      fileCount: (it.files || []).length,
      promptPart: it.promptPart || '', otherType: it.otherType || '',
      likes: it.likes || 0, downloads: it.downloads || 0, imports: it.imports || 0
    };
  }

  // 共享集市上一次成功拉到的列表：先秒开显示，再后台刷新。
  // 这样每次进来不会先空着等网络，也不会反复显示「正在连接」。
  var FEED_CACHE_KEY = 'nano_market_feed_cache_v1';
  function readFeedCache() {
    try {
      var arr = JSON.parse(localStorage.getItem(FEED_CACHE_KEY) || '[]');
      if (!Array.isArray(arr)) return [];
      return arr.filter(function (x) { return x && x.id; });
    } catch (e) { return []; }
  }
  function writeFeedCache() {
    try {
      var slim = feed.filter(function (x) { return x && x.id; }).slice(0, 100).map(function (x) {
        var c = x.cover ? String(x.cover) : '';
        // data: 封面会把 localStorage 撑爆，缓存列表只保留普通 URL。
        if (!c || /^data:/i.test(c) || c.length > 200000) x = Object.assign({}, x, { cover: '' });
        return x;
      });
      localStorage.setItem(FEED_CACHE_KEY, JSON.stringify(slim));
    } catch (e) {}
  }

  function filtered(cat, q) {
    q = (q || '').trim().toLowerCase();
    return feed.filter(function (p) {
      // 字体 / 音乐板块已下线：旧资源也不再出现在列表和分类里
      if (p.category === 'font' || p.category === 'music') return false;
      if (cat && cat !== 'all' && p.category !== cat) return false;
      if (!q) return true;
      var hay = [p.title, p.desc, p.author, (p.tags || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    }).sort(function (a, b) {
    if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
    if (a.pinned && b.pinned) return (Number(a.pinRank) || 0) - (Number(b.pinRank) || 0);
    return (b.created || 0) - (a.created || 0);
  });
  }

  /* ============================================================
     渲染
     ============================================================ */
  function renderFolders() {
    var allIcon = '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8"/></svg>';
    $('folderGrid').innerHTML = '<button class="cat-chip cat-chip-all" data-cat="all"><span class="cat-chip-ic">' + allIcon + '</span><span>全部</span></button>'
      + CATEGORIES.map(function (c) {
        return '<button class="cat-chip" data-cat="' + c.key + '" title="' + esc(c.desc) + '">'
          + '<span class="cat-chip-ic">' + catSvgs[c.key] + '</span><span>' + esc(c.name) + '</span></button>';
      }).join('');
    $('resourceCategory').innerHTML = CATEGORIES.map(function (c) {
      return '<option value="' + c.key + '">' + esc(c.name) + ' — ' + esc(c.desc) + '</option>';
    }).join('');
    if ($('promptPart')) {
      $('promptPart').innerHTML = PROMPT_PARTS.map(function (p) {
        return '<option value="' + p.key + '">' + esc(p.name) + '</option>';
      }).join('');
    }
    if ($('otherType')) {
      $('otherType').innerHTML = OTHER_TYPES.map(function (p) {
        return '<option value="' + p.key + '">' + esc(p.name) + '</option>';
      }).join('');
    }
    syncSubGroups();
  }

  function syncSubGroups() {
    var cat = $('resourceCategory') ? $('resourceCategory').value : '';
    if ($('promptPartGroup')) $('promptPartGroup').hidden = cat !== 'prompt';
    if ($('otherTypeGroup')) $('otherTypeGroup').hidden = cat !== 'other';
  }

  function makePostCard(p) {
    var cover = p.cover ? '<div class="post-cover"><img src="' + esc(p.cover) + '" alt="" loading="lazy"></div>' : '';
    var fileBadge = p.fileCount > 1 ? (p.fileCount + 'F') : (p.fileCount ? fileExt((p.title || 'FILE')) : (p.imageCount ? 'IMG' : 'TXT'));
    var fileTitle = p.fileCount ? (p.fileCount + ' 个文件') : (p.imageCount ? '仅图片分享' : '纯文字分享');
    var fileSub = [p.imageCount ? (p.imageCount + ' 张图片') : '', p.fileCount ? (p.fileCount + ' 个文件') : ''].filter(Boolean).join(' · ') || '无附件';
    return '<article class="post' + (cover ? ' has-cover' : '') + '" data-post="' + p.id + '">'
      + cover
      + '<div class="post-inner">'
      + '<div class="post-head">' + avatarHTML(p.avatar, p.author)
      + '<div class="post-head-info"><div class="author">' + esc(p.author) + '</div><div class="date">' + esc(p.date) + '</div></div>'
      + '<span class="post-tag">' + (p.pinned ? '<i class="pin-dot">置顶</i> · ' : '') + esc(catName(p.category))
      + (p.category === 'prompt' ? (' · ' + esc(promptPartName(p.promptPart))) : (p.category === 'other' ? (' · ' + esc(otherTypeName(p.otherType))) : ''))
      + '</span></div>'
      + '<h3>' + esc(p.title) + '</h3>'
      + '<p class="post-excerpt">' + esc(p.desc || '发布者暂未填写详细介绍。') + '</p>'
      + '<div class="post-file">'
      + '<div class="file-badge">' + esc(fileBadge) + '</div>'
      + '<div class="file-info"><strong>' + esc(fileTitle) + '</strong>'
      + '<small>' + esc(fileSub) + '</small></div>'
      + '<span class="post-arrow">›</span></div>'
      + '<div class="post-foot">'
      + '<span class="post-stat">' + ICONS.like + (p.likes || 0) + '</span>'
      + '<span class="post-stat">' + ICONS.download + (p.downloads || 0) + '</span>'
      + '<span class="post-stat">' + (p.imports || 0) + ' 导入</span>'
      + '</div></div></article>';
  }

  function renderPosts(target, list) {
    $(target).innerHTML = list.length ? list.map(makePostCard).join('')
      : '<div class="empty"><strong>这里还没有资源</strong>换个分类看看，或发布第一份分享</div>';
  }

  function renderHome() {
    renderPosts('homePosts', filtered('all', $('homeSearch').value));
    $('recentLabel').textContent = feed.length + ' ITEMS';
    updateProfile();
  }

  function updateProfile() {
    $('profileName').textContent = user.name;
    $('profileBio').textContent = user.bio || '还没有填写个人简介';
    var av = $('profileAvatar');
    av.innerHTML = user.avatar ? '<img src="' + esc(user.avatar) + '" alt="">' : esc((user.name || 'U').slice(0, 1) || 'U');
    var mine = feed.filter(function (p) { return isOwner(p.id) && p.category !== 'font' && p.category !== 'music'; });
    $('myPostCount').textContent = mine.length;
    $('myLikeCount').textContent = mine.reduce(function (s, p) { return s + (p.likes || 0); }, 0);
    $('myImportCount').textContent = totalImports;
    $('myPosts').innerHTML = mine.length ? mine.map(function (p) {
      return '<div class="my-resource" data-post="' + p.id + '">'
        + '<div class="file-badge">' + fileExt(p.title || 'FILE') + '</div>'
        + '<div class="my-resource-info"><strong>' + esc(p.title) + '</strong>'
        + '<small>' + esc(catName(p.category)) + ' · ' + esc(p.date) + ' · ' + (p.fileCount || 0) + ' 个文件</small></div>'
        + '<button class="my-resource-edit" data-edit="' + p.id + '">编辑</button>'
        + '<button class="my-resource-delete" data-delete="' + p.id + '">删除</button></div>';
    }).join('') : '<div class="empty"><strong>你还没有上传资源</strong>去「发布」分享你的第一份资源</div>';
  }

  /* ============================================================
     详情
     ============================================================ */
  function ensureFull(id) {
    if (fullCache[id]) return Promise.resolve(fullCache[id]);
    if (mode === MODE.server) {
      return api('/market/item?id=' + encodeURIComponent(id)).then(function (r) {
        if (r && r.ok && r.item) { fullCache[id] = r.item; return r.item; }
        throw new Error('not-found');
      });
    }
    return idbGet('posts', id).then(function (it) { if (it) fullCache[id] = it; return it || null; });
  }

  var OPEN_IMPORT = {
    online: '线上美化', global: '聊天美化', offline: '线下美化', thought: '心声美化',
    lore: '世界书', sticker: '表情包', character: '角色卡',
    widget: '桌面小组件', statusbar: '状态栏', prompt: '提示词', preset: '对话预设'
  };

  function renderDetail(p) {
    var gallery = '';
    if (p.images && p.images.length) {
      gallery = '<div class="detail-gallery">' + p.images.map(function (src, i) {
        return '<div class="detail-gallery-item" data-lightbox="' + i + '"><img src="' + esc(src) + '" alt="">'
          + '<div class="gallery-overlay">' + ICONS.image + '</div></div>';
      }).join('') + '</div>';
    }
    var files = p.files || [];
    var filesHTML = files.length ? '<div class="detail-files">'
      + '<div class="detail-files-title">' + files.length + ' 个文件</div>'
      + files.map(function (f, i) {
        return '<div class="detail-file-item">'
          + '<div class="file-badge">' + esc(fileExt(f.name)) + '</div>'
          + '<div class="detail-file-info"><strong>' + esc(f.name) + '</strong>'
          + '<small>' + esc(fileSize(f.size)) + ' · ' + esc(f.mime || '未知类型') + '</small></div>'
          + '<div class="detail-file-actions">'
          + '<button class="file-action-btn primary" data-import="' + i + '" title="导入到对应 App">' + ICONS.import + '</button>'
          + '<button class="file-action-btn" data-download="' + i + '" title="下载文件">' + ICONS.download + '</button>'
          + '</div></div>';
      }).join('') + '</div>' : '';

    var target = OPEN_IMPORT[p.category] ? ('导入后将写入：<b>' + OPEN_IMPORT[p.category] + '</b>') : '该类资源可下载后自行使用';
    if (p.category === 'statusbar') target = '导入后将写入：<b>线下设置 → 状态栏</b>（HTML / CSS / 写什么）';
    if (p.category === 'preset') target = '导入后将写入：<b>对话预设</b>（原预设默认开启项保持开启，并自动分配新 ID）';
    if (p.category === 'prompt') {
      target = '导入后将写入：<b>提示词 · ' + promptPartName(p.promptPart) + '</b>';
    } else if (p.category === 'other') {
      if (p.otherType === 'offline-rules') target = '导入后将写入：<b>线下规则区</b>（保留原始分组）';
      else if (p.otherType === 'offline-style') target = '导入后将写入：<b>线下文风</b>';
      else if (p.otherType === 'app-html') target = '导入后将写入：<b>AppStore</b>';
      else target = '该类资源可下载后自行使用';
    }

    $('detailContent').innerHTML =
      '<div class="detail-author">' + avatarHTML(p.avatar, p.author)
      + '<div class="detail-author-info"><div class="name">' + esc(p.author) + '</div>'
      + '<div class="meta">' + esc(p.date) + ' · ' + esc(catName(p.category))
      + (p.category === 'prompt' ? (' · ' + esc(promptPartName(p.promptPart))) : (p.category === 'other' ? (' · ' + esc(otherTypeName(p.otherType))) : ''))
      + '</div></div></div>'
      + '<h1 class="detail-title">' + esc(p.title) + '</h1>'
      + '<div class="detail-desc">' + esc(p.desc || '发布者暂未填写详细介绍。') + '</div>'
      + ((p.tags && p.tags.length) ? '<div class="detail-tags">' + p.tags.map(function (t) { return '<span class="detail-tag">' + esc(t) + '</span>'; }).join('') + '</div>' : '')
      + gallery + filesHTML
      + '<div class="detail-bottom-bar">'
      + '<button class="detail-reaction' + (p.likedByMe ? ' liked' : '') + '" id="detailLike">' + ICONS.like + ' ' + (p.likes || 0) + '</button>'
      + (isAdmin() && mode === MODE.server
        ? '<button class="detail-admin" id="detailPin" title="置顶/取消置顶">' + (p.pinned ? '取消置顶' : '置顶') + '</button>'
        : '')
      + (isOwner(p.id)
        ? '<button class="detail-reaction" id="detailEdit" title="编辑这条资源并重新上传">编辑</button>'
        : '')
      + ((isOwner(p.id) || isAdmin())
        ? '<button class="detail-delete" id="detailDelete" title="删除这条资源">' + ICONS.trash + '</button>'
        : '<button class="detail-reaction" id="detailHide" title="只在本机隐藏这条资源">本机隐藏</button>')
      + '</div>'
      + '<p class="detail-note">' + target + '<br>' + (mode === MODE.server ? '资源由所有用户共享，保存在共享服务器上。' : '当前为仅本机模式，资源只有你自己能看到。') + '</p>';

    $('detailPage').classList.add('show');
    document.body.style.overflow = 'hidden';

    document.querySelectorAll('[data-lightbox]').forEach(function (el) {
      el.onclick = function () {
        var i = parseInt(el.dataset.lightbox, 10);
        if (p.images && p.images[i]) {
          $('lightboxImg').src = p.images[i];
          $('lightbox').classList.add('show');
        }
      };
    });
  }

  async function openDetail(id) {
    detailId = id;
    var sum = feed.filter(function (x) { return x.id === id; })[0] || {};
    try {
      var full = await ensureFull(id);
      if (!full) { toast('资源读取失败'); return; }
      var merged = Object.assign({}, sum, full);
      merged.likedByMe = !!liked[id];
      renderDetail(merged);
    } catch (e) {
      toast('资源读取失败，请检查网络');
    }
  }
  function closeDetail() {
    $('detailPage').classList.remove('show');
    document.body.style.overflow = '';
    detailId = null;
  }

  /* ============================================================
     计数更新 / 点赞 / 删除
     ============================================================ */
  function bumpSummary(id, field, delta) {
    var s = feed.filter(function (x) { return x.id === id; })[0];
    if (s) s[field] = Math.max(0, (s[field] || 0) + delta);
    if (fullCache[id]) fullCache[id][field] = Math.max(0, (fullCache[id][field] || 0) + delta);
  }
  function countRemote(id, field, delta) {
    bumpSummary(id, field, delta);
    if (mode === MODE.server) api('/market/count', { method: 'POST', body: JSON.stringify({ id: id, field: field, delta: delta }) }).catch(function () {});
    else if (fullCache[id]) idbPut('posts', fullCache[id]).catch(function () {});
  }

  async function toggleLike(id) {
    var on = !liked[id];
    if (on) liked[id] = 1; else delete liked[id];
    saveLiked();
    countRemote(id, 'likes', on ? 1 : -1);
    var sum = feed.filter(function (x) { return x.id === id; })[0] || {};
    var full = fullCache[id] || {};
    full.likedByMe = on;
    if (detailId === id) renderDetail(Object.assign({}, sum, full));
    renderHome();
  }

  async function deletePost(id) {
    var msg = '';
    try {
      if (mode === MODE.server) {
        try {
          await api('/market/delete', {
            method: 'POST',
            body: JSON.stringify({ id: id, token: owned[id] || '' })
          });
        } catch (e) {
          msg = String(e && e.message || '');
          // 404：服务器上已经没有这条（例如旧 KV 集市迁移后），直接清本机即可。
          // 403：服务器上这条还有删除凭证，但本机没有；不能真删，只能本机隐藏。
          if (!/http 404/.test(msg) && !/http 403/.test(msg)) throw e;
        }
      }
      hidden[id] = 1; saveHidden();
      await idbDel('posts', id).catch(function () {});
      feed = feed.filter(function (p) { return p.id !== id; });
      delete fullCache[id];
      delete owned[id]; saveOwned();
      renderHome(); updateProfile();
      if (detailId === id) closeDetail();
      toast(/http 403/.test(msg) ? '服务器上的旧资源缺少删除凭证，已从本机隐藏' : '资源已删除');
    } catch (e) { toast('删除失败'); }
  }

  async function adminDeletePost(id) {
    try {
      await api('/market/admin/delete', { method: 'POST', body: JSON.stringify({ id: id }) });
      hidden[id] = 1; saveHidden();
      await idbDel('posts', id).catch(function () {});
      feed = feed.filter(function (p) { return p.id !== id; });
      delete fullCache[id];
      renderHome(); updateProfile();
      if (detailId === id) closeDetail();
      toast('已删除该资源');
    } catch (e) { toast('管理员删除失败：' + String((e && e.message) || e)); }
  }

  async function togglePinPost(id, pinned) {
    try {
      await api('/market/admin/pin', { method: 'POST', body: JSON.stringify({ id: id, pinned: !!pinned }) });
      var it = feed.filter(function (x) { return x.id === id; })[0];
      if (it) { it.pinned = !!pinned; it.pinRank = pinned ? -1 : 9999; }
      feed.sort(function (a, b) {
        if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
        return (b.created || 0) - (a.created || 0);
      });
      renderHome();
      if (detailId === id) await openDetail(id);
      toast(pinned ? '已置顶' : '已取消置顶');
    } catch (e) { toast('置顶失败：' + String((e && e.message) || e)); }
  }

  /* ============================================================
     下载 / 导入
     ============================================================ */
  function urlToDataURL(url) {
    return urlToBlob(url).then(function (blob) {
      return new Promise(function (resolve, reject) {
        var fr = new FileReader();
        fr.onload = function () { resolve(String(fr.result || '')); };
        fr.onerror = function () { reject(fr.error || new Error('read failed')); };
        fr.readAsDataURL(blob);
      });
    });
  }
  function urlToBlob(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.blob();
    });
  }

  function downloadFile(p, index) {
    var files = p.files || [];
    var f = files[index];
    var href = f && (f.data || f.url);
    if (!f || !href) { toast('此文件没有可下载的数据'); return; }
    try {
      var a = document.createElement('a');
      a.href = href;
      a.download = f.name || 'resource';
      if (!/^data:/i.test(href)) { a.target = '_blank'; a.rel = 'noopener'; }
      document.body.appendChild(a); a.click(); a.remove();
      countRemote(p.id, 'downloads', 1);
      renderDetail(Object.assign({}, p));
      toast('已开始下载');
    } catch (e) { toast('下载失败'); }
  }

  function extractCss(text, fileName) {
    if (/\.json$/i.test(fileName || '') || /^\s*[{[]/.test(text)) {
      try {
        var o = JSON.parse(text);
        if (typeof o === 'string') return o;
        if (o && typeof o.css === 'string') return o.css;
        if (o && typeof o.code === 'string') return o.code;
      } catch (e) {}
    }
    return text;
  }

  // ---- 美化类 ----
  async function applyBeautify(target, css, name) {
    try {
      localStorage.setItem('beautify_' + target, css);
      localStorage.setItem('beautify_' + target + '_v2', css);
      localStorage.setItem('beautify_' + target + '_time', String(Date.now()));
    } catch (e) {}
    // 同时写入美化 App 的预设库与 applied_* 设置，预设下拉里立刻可见。
    try {
      await putBeautifyPreset({
        category: target, name: name || '集市美化', code: css,
        createdAt: Date.now(), source: 'market'
      });
      await putBeautifySetting('applied_' + target, css);
    } catch (e) { console.warn('[market] save beautify preset failed', e); }
    // 同步美化页草稿：否则重新进入美化 App 会优先恢复旧草稿，看起来像「又跳回别的美化」。
    try {
      localStorage.setItem('beautify_draft_' + target, JSON.stringify({ code: css, name: name || '集市美化', presetId: 0 }));
    } catch (e) {}
    postToShell({ type: 'beautify:apply', target: target, css: css });
  }
  async function applyHeart(css, name) {
    try { localStorage.setItem('nano_voice_applied_css', css); } catch (e) {}
    // 心声模板库（NanoVoiceDB/templates）也写一份，心声美化页的预设列表能看到。
    try { await putHeartTemplate(name || '集市心声', css); } catch (e) { console.warn('[market] save heart template failed', e); }
    postToShell({ type: 'nanoVoiceCss', css: css });
  }
  function applyOffline(css) {
    return new Promise(function (res, rej) {
      var req = indexedDB.open('MeetSettingsDB');
      req.onupgradeneeded = function (e) {
        var d = e.target.result;
        if (!d.objectStoreNames.contains('settings')) d.createObjectStore('settings', { keyPath: 'id' });
      };
      req.onsuccess = function () {
        var d = req.result;
        try {
          var tx = d.transaction('settings', 'readwrite'), st = tx.objectStore('settings');
          var g = st.get('main_settings');
          g.onsuccess = function () { var rec = g.result || { id: 'main_settings' }; rec.customCSS = css; st.put(rec); };
          tx.oncomplete = function () { d.close(); postToShell({ type: 'offlineSettingsChanged' }); res(); };
          tx.onerror = function () { d.close(); rej(tx.error); };
        } catch (e) { try { d.close(); } catch (e2) {} rej(e); }
      };
      req.onerror = function () { rej(req.error); };
    });
  }
  // 把导入的样式同时写进对应 App 的「预设库」，
  // 这样在「线上美化 / 聊天美化 / 心声美化」里能直接看到并使用，
  // 而不是只改了已应用样式、预设列表里什么都没有。
  function openBeautifyDb() {
    return new Promise(function (res, rej) {
      var attempts = 0;
      function open(version) {
        var req;
        try { req = version ? indexedDB.open('BeautifyAppDB', version) : indexedDB.open('BeautifyAppDB'); }
        catch (e) { rej(e); return; }
        req.onupgradeneeded = function (e) {
          var d = e.target.result;
          if (!d.objectStoreNames.contains('presets')) d.createObjectStore('presets', { keyPath: 'id', autoIncrement: true });
          if (!d.objectStoreNames.contains('settings')) d.createObjectStore('settings', { keyPath: 'key' });
        };
        req.onsuccess = function () {
          var d = req.result;
          if (d.objectStoreNames.contains('presets') && d.objectStoreNames.contains('settings')) { res(d); return; }
          var next = (d.version || 1) + 1;
          try { d.close(); } catch (e) {}
          if (attempts++ < 2) { open(next); return; }
          rej(new Error('BeautifyAppDB schema missing'));
        };
        req.onerror = function () {
          if (version && req.error && req.error.name === 'VersionError') { open(0); return; }
          rej(req.error);
        };
      }
      open(0);
    });
  }
  function putBeautifyPreset(rec) {
    return openBeautifyDb().then(function (d) {
      return new Promise(function (res, rej) {
        try {
          var tx = d.transaction('presets', 'readwrite');
          tx.objectStore('presets').add(rec);
          tx.oncomplete = function () { d.close(); res(); };
          tx.onerror = function () { d.close(); rej(tx.error); };
        } catch (e) { try { d.close(); } catch (e2) {} rej(e); }
      });
    });
  }
  function putBeautifySetting(key, value) {
    return openBeautifyDb().then(function (d) {
      return new Promise(function (res, rej) {
        try {
          var tx = d.transaction('settings', 'readwrite');
          tx.objectStore('settings').put({ key: key, value: value });
          tx.oncomplete = function () { d.close(); res(); };
          tx.onerror = function () { d.close(); rej(tx.error); };
        } catch (e) { try { d.close(); } catch (e2) {} rej(e); }
      });
    });
  }
  function openHeartDb() {
    return new Promise(function (res, rej) {
      var req = indexedDB.open('NanoVoiceDB');
      req.onupgradeneeded = function (e) {
        var d = e.target.result;
        if (!d.objectStoreNames.contains('templates')) d.createObjectStore('templates', { keyPath: 'id' });
      };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { rej(req.error); };
    });
  }
  function putHeartTemplate(name, css) {
    return openHeartDb().then(function (d) {
      return new Promise(function (res, rej) {
        try {
          var tx = d.transaction('templates', 'readwrite');
          tx.objectStore('templates').put({ id: 'tpl_' + Date.now() + '_' + rand(4), name: name || '集市心声', css: css || '', createdAt: Date.now() });
          tx.oncomplete = function () { d.close(); res(); };
          tx.onerror = function () { d.close(); rej(tx.error); };
        } catch (e) { try { d.close(); } catch (e2) {} rej(e); }
      });
    });
  }

  async function runBeautify(areaKey, file, post) {
    var text = extractCss(await dataURLToText(file.data), file.name);
    var name = (post && post.title) || (file.name || '集市资源').replace(/\.[^.]+$/, '');
    if (areaKey === 'online') await applyBeautify('chat', text, name);
    else if (areaKey === 'global') await applyBeautify('global', text, name);
    else if (areaKey === 'offline') await applyOffline(text);
    else if (areaKey === 'thought') await applyHeart(text, name);
  }

  // ---- 世界书 ----
  function wbEntry(src) {
    var e = src || {};
    // 同时兼容 SillyTavern（comment/key/order）和 Nano V5（title/keywords/priority）。
    var keys = e.key || e.keys || e.keywords || e.keyword || '';
    if (Array.isArray(keys)) keys = keys.join(',');
    var pos = e.position;
    if (pos !== 'before_char' && pos !== 'after_char' && pos !== 'after_chat') pos = 'before_char';
    var permanent = e.constant === true || e.permanent === true;
    return {
      id: 'e_' + Date.now() + rand(4), enabled: e.disable !== true && e.enabled !== false,
      title: e.comment || e.name || e.title || '', keywords: String(keys).replace(/,\s+/g, ','),
      keywordEnabled: !permanent && e.keywordEnabled !== false, vectorEnabled: e.vectorized === true,
      permanent: permanent, position: pos,
      scanDepth: typeof e.scanDepth === 'number' ? e.scanDepth : (typeof e.depth === 'number' ? e.depth : 4),
      priority: typeof e.order === 'number' ? e.order : (typeof e.priority === 'number' ? e.priority : 100),
      probability: typeof e.probability === 'number' ? e.probability : 100,
      content: String(e.content || ''), collapsed: true
    };
  }
  function parseWbEntries(text) {
    var parsed = null;
    try { parsed = JSON.parse(text); } catch (e) {}
    if (parsed) {
      var arr = Array.isArray(parsed) ? parsed : (parsed.entries || null);
      if (arr && arr.length) return { name: parsed.name || '', entries: arr.map(wbEntry).filter(function (x) { return x.content.trim(); }) };
    }
    return { name: '', entries: [{ id: 'e_' + Date.now(), enabled: true, title: '', keywords: '', keywordEnabled: false, vectorEnabled: false, permanent: true, position: 'before_char', scanDepth: 4, priority: 100, probability: 100, content: text, collapsed: true }] };
  }
  function importWorldbook(file, bindCharId) {
    // 集市「世界书」入口第二个参数是帖子对象，不是角色 id；只有明确传字符串时才绑定角色。
    var bindId = (typeof bindCharId === 'string' || typeof bindCharId === 'number') ? String(bindCharId) : '';
    // 角色卡自带的世界书默认是「单人」：只给这张角色用，不能做成全局书泄漏给所有角色。
    var scope = file && file.scope;
    if (scope !== 'local' && scope !== 'online' && scope !== 'global') scope = bindId ? 'local' : 'global';
    var group = (file && file.group) || null;
    var boundCharacters = Array.isArray(file && file.boundCharacters) ? file.boundCharacters.slice() : [];
    if (bindId && boundCharacters.indexOf(bindId) === -1) boundCharacters.push(bindId);
    // 角色卡内嵌世界书直接传 text，避免再走一遍 base64 dataURL。
    var textPromise = (file && typeof file.text === 'string') ? Promise.resolve(file.text) : dataURLToText(file.data);
    return textPromise.then(function (text) {
      var parsed = parseWbEntries(text);
      var name = (file.name || 'worldbook').replace(/\.[^.]+$/, '');
      var newFile = {
        id: 'f_' + Date.now(), name: parsed.name || name, entries: parsed.entries,
        group: group, scope: scope, boundCharacters: boundCharacters,
        size: Math.ceil(text.length / 1024) + 'KB', ext: (fileExt(file.name) || 'txt').toLowerCase()
      };
      return new Promise(function (res, rej) {
        var req = indexedDB.open('nano_worldbook_db', 1);
        req.onupgradeneeded = function (e) { var d = e.target.result; if (!d.objectStoreNames.contains('worldbook_data')) d.createObjectStore('worldbook_data', { keyPath: 'key' }); };
        req.onsuccess = function () {
          var d = req.result;
          var tx = d.transaction('worldbook_data', 'readwrite'), st = tx.objectStore('worldbook_data');
          var g = st.get('data');
          g.onsuccess = function () {
            var val = (g.result && g.result.value) || { groups: [{ id: 'g1', name: '默认分组' }], files: [] };
            if (!Array.isArray(val.files)) val.files = [];
            val.files.push(newFile);
            val.rev = Math.max(Date.now(), (Number(val.rev) || 0) + 1);
            st.put({ key: 'data', value: val });
            try { localStorage.setItem('nano_worldbook_data_v5', JSON.stringify(val)); } catch (e) {}
          };
          // 返回新世界书，调用方（角色卡导入）据此写入角色的 worldbookBindings。
          tx.oncomplete = function () { d.close(); postToShell({ type: 'nanoWorldbookUpdated' }); res(newFile); };
          tx.onerror = function () { d.close(); rej(tx.error); };
        };
        req.onerror = function () { rej(req.error); };
      });
    });
  }

  // ---- 表情包 ----
  function parseEmojiText(text) {
    var out = [];
    var t = String(text || '').trim();
    if (!t) return out;
    if (/^[{[]/.test(t)) {
      try {
        var p = JSON.parse(t);
        var arr = Array.isArray(p) ? p : (p.emojis || p.stickers || p.items || p.list || p.data || p.results || p.images || p.pack || []);
        arr.forEach(function (it) {
          if (!it) return;
          if (typeof it === 'string') { out.push({ name: '表情包', url: it }); return; }
          var url = it.url || it.src || it.image || it.img || it.link || it.file || it.href || it.path;
          var nm = it.name || it.title || it.label || it.desc || it.meaning || it.text || '表情包';
          if (url) out.push({ name: String(nm), url: String(url) });
        });
        if (out.length) return out;
      } catch (e) {}
    }
    t.split(/\r?\n/).forEach(function (line) {
      var m = line.match(/^\s*([^:：\t]{0,30}?)\s*[:：\t]\s*(https?:\/\/\S+|data:image\/\S+)\s*$/);
      if (m) { out.push({ name: m[1] || '表情包', url: m[2] }); return; }
      var u = line.match(/(https?:\/\/\S+|data:image\/\S+)/);
      if (u) out.push({ name: '表情包', url: u[0] });
    });
    return out;
  }
  function addEmojiGroup(group) {
    return new Promise(function (res, rej) {
      var req = indexedDB.open('nano_api_db', 2);
      req.onupgradeneeded = function (e) {
        var d = e.target.result;
        if (!d.objectStoreNames.contains('emoji_data')) d.createObjectStore('emoji_data', { keyPath: 'key' });
        if (!d.objectStoreNames.contains('api_data')) d.createObjectStore('api_data', { keyPath: 'key' });
      };
      req.onsuccess = function () {
        var d = req.result;
        var tx = d.transaction('emoji_data', 'readwrite'), st = tx.objectStore('emoji_data');
        var g = st.get('nano_emoji_data');
        g.onsuccess = function () {
          var data = (g.result && g.result.value) || { emojiGroups: [], balance: 0, favorites: [] };
          if (!Array.isArray(data.emojiGroups)) data.emojiGroups = [];
          data.emojiGroups.push(group);
          st.put({ key: 'nano_emoji_data', value: data });
          try { localStorage.setItem('nano_emoji_data', JSON.stringify(data)); } catch (e) {}
        };
        tx.oncomplete = function () { d.close(); postToShell({ type: 'nanoEmojiUpdated' }); res(); };
        tx.onerror = function () { d.close(); rej(tx.error); };
      };
      req.onerror = function () { rej(req.error); };
    });
  }

  async function importEmoji(file) {
    var isPng = /^image\/png/i.test(file.mime || '') || /\.png$/i.test(file.name || '') || /^data:image\/png/i.test(file.data || '');
    // Nano 表情包票根 PNG：导入整组表情，而不是把票根图片本身当成一个表情
    if (isPng && window.NanoPngJson && NanoPngJson.extractEmojiPack) {
      try {
        var buf = await dataURLToArrayBuffer(file.data);
        var pack = await NanoPngJson.extractEmojiPack(buf);
        if (pack && Array.isArray(pack.emojis) && pack.emojis.length) {
          var packEmojis = pack.emojis.map(function (e, i) {
            return {
              id: 'e' + Date.now() + '_' + i + rand(3),
              name: String(e.name || '表情包'),
              url: String(e.url || ''),
              addedAt: Number(e.addedAt) || Date.now()
            };
          }).filter(function (e) { return /^(https?:\/\/|data:image\/)/i.test(e.url); });
          if (packEmojis.length) {
            await addEmojiGroup({
              id: 'g' + Date.now(),
              name: String(pack.name || file.name || '集市表情').replace(/\.[^.]+$/, '').slice(0, 16),
              emojis: packEmojis
            });
            return;
          }
        }
      } catch (e) {
        console.warn('[market] emoji pack parse failed', e);
      }
    }

    var group = { id: 'g' + Date.now(), name: (file.name || '集市表情').replace(/\.[^.]+$/, '').slice(0, 16), emojis: [] };
    var isImage = /^image\//i.test(file.mime || '') || /^data:image\//i.test(file.data);
    if (isImage) {
      group.emojis.push({ id: 'e' + Date.now() + '_' + rand(4), name: group.name, url: file.data });
    } else {
      var text = await dataURLToText(file.data);
      parseEmojiText(text).forEach(function (x, i) {
        if (!/^(https?:\/\/|data:image\/)/i.test(x.url)) return;
        group.emojis.push({ id: 'e' + Date.now() + '_' + i + rand(3), name: x.name, url: x.url });
      });
    }
    if (!group.emojis.length) throw new Error('empty');
    await addEmojiGroup(group);
  }

  // ---- 角色卡 ----
  function parseLooseJson(text) {
    var t = String(text || '').trim();
    try { return JSON.parse(t); } catch (e) {}
    try {
      var b64 = t.replace(/^data:[^,]*,/, '').replace(/-/g, '+').replace(/_/g, '/');
      var bin = atob(b64);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return JSON.parse(new TextDecoder('utf-8').decode(bytes));
    } catch (e) {}
    try { return JSON.parse(decodeURIComponent(t)); } catch (e) {}
    return null;
  }
  function inflate(bytes) {
    if (typeof DecompressionStream === 'undefined') return Promise.resolve(null);
    try {
      var ds = new DecompressionStream('deflate');
      var stream = new Blob([bytes]).stream().pipeThrough(ds);
      return new Response(stream).arrayBuffer();
    } catch (e) { return Promise.resolve(null); }
  }
  // 大 chunk 不能用 String.fromCharCode.apply 一次性展开：tEXt/zTXt/iTXt 里经常塞
  // 整张角色卡 JSON（几十~几百 KB），参数太多会抛
  // RangeError: Maximum call stack size exceeded。这里按 32KB 分块拼接，
  // 并优先按 UTF-8 解码（Nano 票根 / 现代角色卡）；不是合法 UTF-8 时再用 Latin-1 兜底。
  function readPNGBytesAsText(bytes) {
    if (!bytes || !bytes.length) return '';
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) {}
    var s = '', step = 0x8000;
    for (var i = 0; i < bytes.length; i += step) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return s;
  }
  async function readPNGChunks(buf) {
    var u8 = new Uint8Array(buf);
    if (u8.length < 8 || u8[0] !== 137 || u8[1] !== 80 || u8[2] !== 78 || u8[3] !== 71) return {};
    var out = {}, off = 8;
    function read4(p) { return (u8[p] << 24) | (u8[p + 1] << 16) | (u8[p + 2] << 8) | u8[p + 3]; }
    while (off + 8 < u8.length) {
      var len = read4(off);
      var type = String.fromCharCode(u8[off + 4], u8[off + 5], u8[off + 6], u8[off + 7]);
      var dataStart = off + 8;
      if (type === 'tEXt') {
        var nul = dataStart; while (nul < dataStart + len && u8[nul] !== 0) nul++;
        // 用 subarray（视图）而不是 slice（复制），大卡片导入时少一份整块内存。
        var kw = readPNGBytesAsText(u8.subarray(dataStart, nul));
        var val = readPNGBytesAsText(u8.subarray(nul + 1, dataStart + len));
        out[kw] = (out[kw] || '') + val;
      } else if (type === 'zTXt') {
        var z = dataStart; while (z < dataStart + len && u8[z] !== 0) z++;
        var kw2 = readPNGBytesAsText(u8.subarray(dataStart, z));
        var inf = await inflate(u8.subarray(z + 2, dataStart + len));
        if (inf) out[kw2] = (out[kw2] || '') + new TextDecoder('utf-8').decode(inf);
      } else if (type === 'iTXt') {
        var k = dataStart; while (k < dataStart + len && u8[k] !== 0) k++;
        var kw3 = readPNGBytesAsText(u8.subarray(dataStart, k));
        var compFlag = u8[k + 1];
        var rest = k + 3; // keyword\0 compFlag compMethod \0 lang \0 translated \0 text
        var nul2 = rest; while (nul2 < dataStart + len && u8[nul2] !== 0) nul2++;
        var nul3 = nul2 + 1; while (nul3 < dataStart + len && u8[nul3] !== 0) nul3++;
        var txtBytes = u8.subarray(nul3 + 1, dataStart + len);
        var dec;
        if (compFlag === 1) { var inf2 = await inflate(txtBytes); dec = inf2 ? new TextDecoder('utf-8').decode(inf2) : ''; }
        else dec = new TextDecoder('utf-8').decode(txtBytes);
        out[kw3] = (out[kw3] || '') + dec;
      }
      off = dataStart + len + 4;
      if (type === 'IEND') break;
    }
    return out;
  }
  function parseCardData(json) {
    if (!json || typeof json !== 'object') return null;
    var d = json.data && typeof json.data === 'object' ? json.data : json;
    // Nano 票根把完整字段放在 data.nano / data.extensions.nano
    var nano = d.nano || (d.extensions && d.extensions.nano) || json.nano || {};
    var name = nano.name || d.name || d.nickname || d.char_name || json.name || '未命名';
    var gender = nano.gender || d.gender || d.sex || '男';
    var nationality = nano.nationality || d.nationality || d.country || '中国';
    var desc = d.description || d.desc || d.persona || '';
    var personality = d.personality || '';
    var scenario = d.scenario || d.world || '';
    var first = d.first_mes || d.first_message || d.firstMessage || d.greeting || '';
    var alt = d.alternate_greetings || d.alternateGreetings || [];
    var example = d.mes_example || d.mesExample || d.example_dialogue || '';
    var setting = '';
    if (nano.setting) {
      setting = String(nano.setting);
    } else {
      if (desc) setting += '【外貌与基本设定】\n' + desc + '\n\n';
      if (personality) setting += '【性格特征】\n' + personality + '\n\n';
      if (scenario) setting += '【开场背景】\n' + scenario + '\n\n';
      if (example) setting += '【对话示例】\n' + example + '\n\n';
      if (first) setting += '【首条消息】\n' + first;
    }
    var greetings = [];
    try {
      if (window.NanoTavernRegex && NanoTavernRegex.extractGreetings) {
        greetings = NanoTavernRegex.extractGreetings(json) || [];
      }
      if (Array.isArray(nano.greetings) && nano.greetings.length && NanoTavernRegex && NanoTavernRegex.normalizeGreetings) {
        greetings = NanoTavernRegex.normalizeGreetings(nano.greetings) || greetings;
      }
    } catch (e) { greetings = []; }
    if (!greetings.length) {
      if (Array.isArray(alt)) greetings = alt.slice();
      if (first) greetings.unshift(first);
    }
    // 世界书位置兼容：V2/V3 在 data.character_book，有些卡在根节点 / extensions / nano 里。
    var embedded = d.character_book || (d.extensions && d.extensions.world) ||
      json.character_book || (json.extensions && json.extensions.world) ||
      nano.character_book || (nano.extensions && nano.extensions.world) || nano.worldbook || null;
    var nanoBooks = Array.isArray(nano.worldbooks) ? nano.worldbooks
      : (Array.isArray(json.worldbooks) ? json.worldbooks : []);
    var embeddedWorldbooks = nanoBooks.filter(function (b) { return b && Array.isArray(b.entries) && b.entries.length; });
    var regexScripts = [];
    try {
      if (window.NanoTavernRegex && NanoTavernRegex.extract) regexScripts = NanoTavernRegex.extract(json) || [];
    } catch (e) { regexScripts = []; }
    var isNanoTicket = !!(nano && (nano.format === 'nano_card_v1' || nano.setting));
    var tavernCard = isNanoTicket ? null : {
      spec: json.spec || json.spec_version || '',
      name: d.name || name || '',
      description: desc || '',
      personality: personality || '',
      scenario: scenario || '',
      first_mes: first || '',
      mes_example: example || '',
      system_prompt: d.system_prompt || d.systemPrompt || '',
      post_history_instructions: d.post_history_instructions || d.postHistoryInstructions || '',
      alternate_greetings: Array.isArray(alt) ? alt : (alt ? [alt] : []),
      character_book: (d.character_book && d.character_book.entries) ? d.character_book : (embedded || null),
      tags: Array.isArray(d.tags) ? d.tags : (Array.isArray(json.tags) ? json.tags : []),
      creator: d.creator || '',
      character_version: d.character_version || '',
      extensions: d.extensions || {}
    };
    return {
      name: String(name), gender: String(gender), nationality: String(nationality),
      setting: setting.trim(), greetings: greetings,
      embeddedWorldbook: embedded, embeddedWorldbooks: embeddedWorldbooks,
      nano: nano, isNanoTicket: isNanoTicket,
      kind: (nano && nano.kind === 'user') ? 'user' : 'character',
      regexScripts: regexScripts,
      tavernCard: tavernCard,
      charMode: isNanoTicket ? 'nano' : 'tavern'
    };
  }
  function maskIdFromLocal() {
    var keys = ['nano_mask_data', 'nano_home_data', 'peach_home_data'];
    for (var i = 0; i < keys.length; i++) {
      try {
        var raw = localStorage.getItem(keys[i]);
        if (!raw) continue;
        var d = JSON.parse(raw);
        if (d && Array.isArray(d.masks)) {
          if (d.currentMaskId) return d.currentMaskId;
          if (d.masks[0]) return d.masks[0].id;
        }
      } catch (e) {}
    }
    return '';
  }
  // 以本机当前正在用的 user 面具为准（集市卡里的 user 一律不导入）。
  // localStorage 可能落后，所以再读一次 nano_mask_db；库不存在时绝不能用 open 顺手创建空库。
  async function currentMaskId() {
    var local = maskIdFromLocal();
    try {
      if (window.indexedDB) {
        // 没有 databases() 的环境无法确认库是否存在；直接用 localStorage，避免建空库。
        if (!indexedDB.databases) return local;
        var exists = false;
        try {
          var dbs = await indexedDB.databases();
          exists = (dbs || []).some(function (d) { return d && d.name === 'nano_mask_db'; });
        } catch (e) {}
        if (exists) {
          var got = await new Promise(function (resolve) {
            var req = indexedDB.open('nano_mask_db');
            req.onupgradeneeded = function (e) { try { e.target.transaction.abort(); } catch (err) {} };
            req.onsuccess = function () {
              var d = req.result;
              try {
                if (!d.objectStoreNames.contains('mask_data')) { d.close(); resolve(''); return; }
                var g = d.transaction('mask_data', 'readonly').objectStore('mask_data').get('data');
                g.onsuccess = function () {
                  try { d.close(); } catch (e) {}
                  var rec = g.result;
                  var data = rec && rec.value;
                  if (data && Array.isArray(data.masks)) {
                    resolve(data.currentMaskId || (data.masks[0] && data.masks[0].id) || '');
                  } else resolve('');
                };
                g.onerror = function () { try { d.close(); } catch (e) {} resolve(''); };
              } catch (e) { try { d.close(); } catch (e2) {} resolve(''); }
            };
            req.onerror = function () { resolve(''); };
            req.onblocked = function () { resolve(''); };
          });
          if (got) return got;
        }
      }
    } catch (e) {}
    return local;
  }
  async function importCharacter(file) {
    var cardObj = null;
    var isPngCard = /^image\/png/i.test(file.mime || '') || /\.png$/i.test(file.name || '');
    if (isPngCard) {
      // 优先直接用 R2 取回的 Blob / ArrayBuffer，避免再转一层 dataURL。
      var buf;
      if (file.arrayBuffer) buf = file.arrayBuffer;
      else if (file.blob && file.blob.arrayBuffer) buf = await file.blob.arrayBuffer();
      else if (file.data) buf = await dataURLToArrayBufferFast(file.data);
      else throw new Error('这份资源没有可读取的文件');
      var chunks = await readPNGChunks(buf);
      var hasCharChunk = !!(chunks.nano_card || chunks.nano_character || chunks.ccv3 ||
        chunks.character_card_v3 || chunks.chara || chunks.character || chunks.card ||
        chunks.data || chunks.json || chunks.chub || chunks.character_card);
      // 只有 nano_user、没有角色块：这是用户人设票根，集市角色导入不处理 user。
      if (chunks.nano_user && !hasCharChunk) {
        throw new Error('这是用户人设票根，集市只导入角色卡，不会导入 user');
      }
      // 先按 Nano 票根解析（nano_card / nano_character 文本块）
      if (window.NanoPngJson && NanoPngJson.extractNanoCard) {
        try { cardObj = await NanoPngJson.extractNanoCard(buf); } catch (e) {}
      }
      if (!cardObj) {
        var keys = ['nano_card', 'nano_character', 'ccv3', 'character_card_v3', 'chara', 'character', 'card', 'data', 'json', 'chub', 'character_card'];
        for (var i = 0; i < keys.length && !cardObj; i++) {
          if (chunks[keys[i]]) { var parsed = parseLooseJson(chunks[keys[i]]); if (parsed) cardObj = parsed; }
        }
      }
      if (!cardObj) throw new Error('无法解析 PNG 角色卡数据');
    } else {
      var text = file.blob ? await file.blob.text() : await dataURLToTextFast(file.data);
      cardObj = parseLooseJson(text);
      if (!cardObj) throw new Error('无法解析角色卡 JSON');
    }
    var card = parseCardData(cardObj);
    if (!card) throw new Error('角色卡字段缺失');
    // 集市只导入角色卡；卡片里如果夹带 user 面具，一律不导入。
    if (card.kind === 'user') throw new Error('这是用户人设卡，集市只导入角色卡，不会导入 user');
    var bindUser = await currentMaskId();
    if (!bindUser) throw new Error('请先在角色库选择一个 user 面具，再导入角色卡');
    // 普通 PNG 角色卡用文件本体当头像；大卡片自动缩到 1024 并转 WebP，
    // 避免几十 MB 的卡面原图占满内存 / IndexedDB 配额。
    var avatarData = '';
    if (isPngCard && !card.isNanoTicket) {
      avatarData = file.blob ? await cardAvatarDataURL(file.blob) : (file.data || '');
    }
    var rec = {
      // Nano 票根用票根里记录的 avatar；普通 PNG 角色卡才用文件本体当头像。
      id: 'c' + Date.now(), name: card.name, avatar: card.isNanoTicket ? (card.nano.avatar || '') : avatarData, gender: card.gender,
      nationality: card.nationality, setting: card.setting, bindUser: bindUser,
      isNpc: false, nanoAssistant: false, greetings: card.greetings, worldbookBindings: [],
      regexScripts: Array.isArray(card.regexScripts) ? card.regexScripts : [],
      regexEnabled: true,
      tavernCard: card.tavernCard || null,
      charMode: card.charMode === 'tavern' ? 'tavern' : 'nano'
    };
    // 角色卡内嵌世界书：Nano 票根可能打包了多本，普通卡只有一本 character_book。
    // 先导入世界书并收集绑定，再一次性写角色记录；否则世界书虽然进了世界书页，
    // 角色的 worldbookBindings 还是空的，编辑页和聊天里都像是「没导入」。
    var wbBindings = [];
    function rememberWorldbook(wb) {
      if (!wb || !wb.id) return;
      if (!wbBindings.some(function (b) { return String(b.id) === String(wb.id); })) {
        wbBindings.push({ id: wb.id, group: wb.group || '' });
      }
    }
    if (Array.isArray(card.embeddedWorldbooks) && card.embeddedWorldbooks.length) {
      for (var bi = 0; bi < card.embeddedWorldbooks.length; bi++) {
        try {
          var book = card.embeddedWorldbooks[bi];
          if (!book || !Array.isArray(book.entries) || !book.entries.length) continue;
          var wbBook = await importWorldbook({
            name: (book.name || ((card.name || '角色') + ' 的世界书')) + '.json',
            scope: book.scope || 'local',
            group: book.group || null,
            text: JSON.stringify(book)
          }, rec.id);
          rememberWorldbook(wbBook);
        } catch (e) {}
      }
    } else if (card.embeddedWorldbook && card.embeddedWorldbook.entries && card.embeddedWorldbook.entries.length) {
      try {
        var wbBook2 = await importWorldbook({
          name: (card.name || '角色') + '-世界书.json',
          scope: card.embeddedWorldbook.scope || 'local',
          group: card.embeddedWorldbook.group || null,
          text: JSON.stringify(card.embeddedWorldbook)
        }, rec.id);
        rememberWorldbook(wbBook2);
      } catch (e) {}
    }
    if (wbBindings.length) rec.worldbookBindings = wbBindings;
    await new Promise(function (res, rej) {
      var req = indexedDB.open('nano_characters_db');
      req.onupgradeneeded = function (e) { var d = e.target.result; if (!d.objectStoreNames.contains('characters')) d.createObjectStore('characters', { keyPath: 'id' }); };
      req.onsuccess = function () {
        var d = req.result;
        var tx = d.transaction('characters', 'readwrite');
        tx.objectStore('characters').put(rec);
        tx.oncomplete = function () { d.close(); res(); };
        tx.onerror = function () { d.close(); rej(tx.error); };
      };
      req.onerror = function () { rej(req.error); };
    });
    postToShell({ type: 'contactsDataUpdated' });
    postToShell({ type: 'nanoCharUpdated', chatId: rec.id, name: rec.name, avatar: rec.avatar });
  }

  // ---- 桌面小组件 ----
  async function importWidget(file, post) {
    var text = await dataURLToText(file.data);
    var items = [];
    var rawName = String((post && post.title) || file.name || '集市小组件').replace(/\.[^.]+$/, '');
    function addItem(name, code, w, h) {
      code = String(code || '').trim();
      if (!code) return;
      items.push({
        name: String(name || rawName).slice(0, 20),
        code: code,
        w: Math.max(1, Math.min(4, parseInt(w, 10) || 2)),
        h: Math.max(0.3, Math.min(6, Number(h) || 2))
      });
    }
    var parsed = null;
    try { parsed = JSON.parse(text); } catch (e) {}
    if (Array.isArray(parsed)) {
      parsed.forEach(function (it) {
        if (!it) return;
        if (typeof it === 'string') addItem(rawName, it);
        else addItem(it.name || it.title || rawName, it.code || it.html || it.content || '', it.w, it.h);
      });
    } else if (parsed && typeof parsed === 'object') {
      var arr = Array.isArray(parsed.widgets) ? parsed.widgets : null;
      if (arr) arr.forEach(function (it) { if (it) addItem(it.name || it.title || rawName, it.code || it.html || it.content || '', it.w, it.h); });
      else addItem(parsed.name || rawName, parsed.code || parsed.html || parsed.content || '', parsed.w, parsed.h);
    }
    if (!items.length) addItem(rawName, text, 2, 2);
    if (!items.length) throw new Error('没有可导入的小组件');

    var layout = window.NanoIDB ? await NanoIDB.get('nano_widget_layout_v1') : null;
    if (!layout || !Array.isArray(layout.pages)) {
      layout = { ver: 4, rows: 0, dock: ['chat', 'api', 'imessage', 'settings'], lib: [], pages: [[]] };
    }
    if (!Array.isArray(layout.lib)) layout.lib = [];
    items.forEach(function (it, i) {
      layout.lib.push({
        id: 'w' + Date.now().toString(36) + i + rand(3),
        name: it.name, code: it.code, live: false, w: it.w, h: it.h
      });
    });
    if (!window.NanoIDB) throw new Error('桌面存储模块未加载');
    var saved = await NanoIDB.set('nano_widget_layout_v1', layout);
    if (!saved) throw new Error('写入桌面小组件失败');
    postToShell({ type: 'nanoDesktopChanged', layout: true });
  }

  // ---- 提示词 ----
  async function importPrompt(file, post) {
    if (!window.NanoPrompts) throw new Error('提示词模块未加载');
    var text = await dataURLToText(file.data);
    var part = (post && post.promptPart) || 'offline';
    var data = NanoPrompts.read();
    var cat = data.cats[part];
    if (!cat) throw new Error('提示词板块不存在');
    var baseName = String((post && post.title) || file.name || '集市提示词').replace(/\.[^.]+$/, '');
    var list = [];
    function push(name, content) {
      content = String(content == null ? '' : content).trim();
      if (!content) return;
      list.push({ id: NanoPrompts.newId(), name: String(name || baseName).slice(0, 40), content: content, icon: '', on: true, at: Date.now() });
    }
    var parsed = null;
    try { parsed = JSON.parse(text); } catch (e) {}
    if (Array.isArray(parsed)) {
      parsed.forEach(function (it, i) {
        if (typeof it === 'string') push(baseName + (i ? ' ' + (i + 1) : ''), it);
        else if (it && typeof it === 'object') push(it.name || it.title || (baseName + (i ? ' ' + (i + 1) : '')), it.content || it.text || '');
      });
    } else if (parsed && typeof parsed === 'object') {
      if (Array.isArray(parsed.prompts)) {
        parsed.prompts.forEach(function (it, i) {
          if (!it) return;
          if (typeof it === 'string') push(baseName + (i ? ' ' + (i + 1) : ''), it);
          else push(it.name || it.title || (baseName + (i ? ' ' + (i + 1) : '')), it.content || it.text || '');
        });
      } else if (typeof parsed.content === 'string' || typeof parsed.text === 'string') {
        push(parsed.name || parsed.title || baseName, parsed.content || parsed.text);
      } else if (typeof parsed[part] === 'string') {
        push(parsed.name || baseName, parsed[part]);
      } else {
        push(baseName, text);
      }
    } else {
      push(baseName, text);
    }
    if (!list.length) throw new Error('提示词为空');
    cat.custom = cat.custom.concat(list);
    NanoPrompts.write(data);
    postToShell({ type: 'nanoPromptsUpdated' });
  }

  // ---- 对话预设 ----
  function presetKeepDefaultsOn(p) {
    if (!p || typeof p !== 'object') return p;
    if (p.online === undefined) p.online = true;
    if (p.offline === undefined) p.offline = true;
    if (p.regexEnabled === undefined) p.regexEnabled = true;
    if (Array.isArray(p.blocks)) p.blocks.forEach(function (b) {
      if (!b) return;
      if (b.enabled === undefined) b.enabled = true;
      if (b.system_prompt === undefined) b.system_prompt = true;
    });
    if (Array.isArray(p.regexScripts)) p.regexScripts.forEach(function (r) {
      if (r && r.enabled === undefined) r.enabled = true;
    });
    return p;
  }
  async function importPreset(file, post) {
    if (!window.NanoChatPresets) throw new Error('对话预设模块未加载');
    var CP = window.NanoChatPresets;
    if (CP.ready) { try { await CP.ready(); } catch (e) {} }
    var text = await dataURLToText(file.data);
    var parsed = null;
    try { parsed = JSON.parse(text); } catch (e) { throw new Error('不是有效的预设 JSON'); }
    var baseName = String((post && post.title) || file.name || '集市对话预设').replace(/\.[^.]+$/, '');
    var incoming = [];
    if (CP.isRegexFile && CP.isRegexFile(parsed)) {
      var scripts = CP.extractRegexScripts(parsed);
      if (!scripts.length) throw new Error('没有识别到酒馆正则');
      var rx = CP.normalize({
        name: baseName,
        online: false, offline: true, st: false,
        regexEnabled: true,
        regexScripts: scripts
      });
      rx.id = CP.uid();
      incoming.push(presetKeepDefaultsOn(rx));
    } else {
      var list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.presets) ? parsed.presets : (parsed && typeof parsed === 'object' ? [parsed] : []));
      list.forEach(function (item) {
        if (!item || typeof item !== 'object') return;
        var p = (CP.isSillyTavernPreset && CP.isSillyTavernPreset(item))
          ? CP.fromSillyTavern(item, (post && post.title) || file.name)
          : CP.normalize(item);
        p.id = CP.uid();
        if (!p.name || p.name === '未命名预设') p.name = baseName;
        presetKeepDefaultsOn(p);
        incoming.push(p);
      });
    }
    if (!incoming.length) throw new Error('没有识别到可导入的对话预设');
    var data = CP.read();
    incoming.forEach(function (p) { data.presets.push(p); });
    CP.write(data);
    if (CP.flush) await CP.flush();
    if (!CP.lastWriteOk) throw new Error('预设未保存（' + (CP.lastWriteError || 'IndexedDB 写入失败') + '）');
    try { window.dispatchEvent(new CustomEvent('nano-chat-presets-updated')); } catch (e) {}
  }

  // ---- 线下规则 / 文风 / APP HTML ----
  function openMeetSettingsDB() {
    return new Promise(function (res, rej) {
      var req = indexedDB.open('MeetSettingsDB', 2);
      req.onupgradeneeded = function (e) {
        var d = e.target.result;
        if (!d.objectStoreNames.contains('settings')) d.createObjectStore('settings', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('rules')) d.createObjectStore('rules', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('stylePresets')) d.createObjectStore('stylePresets', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('cssPresets')) d.createObjectStore('cssPresets', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('cotPresets')) d.createObjectStore('cotPresets', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('messages')) d.createObjectStore('messages', { keyPath: 'id' });
      };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { rej(req.error); };
    });
  }
  function meetGet(db, store, key) {
    return new Promise(function (res) {
      try {
        var r = db.transaction(store, 'readonly').objectStore(store).get(key);
        r.onsuccess = function () { res(r.result || null); };
        r.onerror = function () { res(null); };
      } catch (e) { res(null); }
    });
  }
  function meetPut(db, store, value) {
    return new Promise(function (res, rej) {
      try {
        var tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).put(value);
        tx.oncomplete = function () { res(); };
        tx.onerror = function () { rej(tx.error); };
      } catch (e) { rej(e); }
    });
  }
  function importRuleChild(src, index) {
    var o = (src && typeof src === 'object') ? src : { content: src };
    var content = String(o.content != null ? o.content : (o.text != null ? o.text : '')).trim();
    return {
      id: 'r_' + Date.now().toString(36) + '_' + index + rand(3),
      name: String(o.name || o.title || content.slice(0, 20) || '规则').slice(0, 40),
      content: content,
      enabled: o.enabled !== false
    };
  }
  function importRuleGroup(src, index, fallbackName) {
    var o = (src && typeof src === 'object') ? src : { name: fallbackName, content: src };
    var raw = Array.isArray(o.rules) ? o.rules : (Array.isArray(o.children) ? o.children : null);
    var children = raw
      ? raw.map(importRuleChild).filter(function (c) { return c.content || c.name; })
      : ((o.content != null || o.text != null) ? [importRuleChild(o, 0)] : []);
    return {
      id: 'g_' + Date.now().toString(36) + '_' + index + rand(3),
      name: String(o.name || o.title || fallbackName || '导入规则'),
      enabled: o.enabled !== false,
      expanded: o.expanded !== false,
      rules: children
    };
  }
  function splitRuleParagraphs(text) {
    var norm = String(text || '').replace(/\r\n?/g, '\n');
    var paras = norm.split(/\n\s*\n+/).map(function (p) { return p.trim(); }).filter(Boolean);
    if (paras.length) return paras;
    return norm.trim() ? [norm.trim()] : [];
  }
  function parseRuleBackup(text, fallbackName) {
    var parsed = null;
    try { parsed = JSON.parse(text); } catch (e) {}
    if (parsed && parsed.kind === 'nano-offline-rules' && Array.isArray(parsed.groups)) {
      return { backup: true, groups: parsed.groups.map(function (g, i) { return importRuleGroup(g, i, fallbackName); }).filter(function (g) { return g.rules.length; }) };
    }
    if (Array.isArray(parsed)) {
      var looksLikeGroups = parsed.length > 0 && parsed.every(function (g) {
        return g && typeof g === 'object' && (Array.isArray(g.rules) || Array.isArray(g.children));
      });
      if (looksLikeGroups) {
        return { backup: false, groups: parsed.map(function (g, i) { return importRuleGroup(g, i, fallbackName); }).filter(function (g) { return g.rules.length; }) };
      }
      var flat = parsed.map(importRuleChild).filter(function (c) { return c.content || c.name; });
      return {
        backup: false,
        groups: flat.length ? [{
          id: 'g_' + Date.now().toString(36) + rand(3),
          name: fallbackName || '导入规则', enabled: true, expanded: true, rules: flat
        }] : []
      };
    }
    if (parsed && typeof parsed === 'object') {
      if (Array.isArray(parsed.groups)) {
        return { backup: false, groups: parsed.groups.map(function (g, i) { return importRuleGroup(g, i, fallbackName); }).filter(function (g) { return g.rules.length; }) };
      }
      if (Array.isArray(parsed.rules)) return { backup: false, groups: [importRuleGroup(parsed, 0, fallbackName)] };
      return { backup: false, groups: [importRuleGroup(parsed, 0, fallbackName)] };
    }
    var paras = splitRuleParagraphs(text);
    var rules = paras.map(function (p, i) { return importRuleChild({ content: p }, i); });
    return {
      backup: false,
      groups: rules.length ? [{
        id: 'g_' + Date.now().toString(36) + rand(3),
        name: fallbackName || '导入规则', enabled: true, expanded: true, rules: rules
      }] : []
    };
  }
  async function importOfflineRules(file, post) {
    var text = await dataURLToText(file.data);
    var fallbackName = String((post && post.title) || file.name || '导入规则').replace(/\.[^.]+$/, '');
    var parsed = parseRuleBackup(text, fallbackName);
    if (!parsed.groups.length) throw new Error('没有可导入的规则');
    if (parsed.backup && !confirm('检测到线下规则备份，导入会覆盖当前全部规则组并恢复原始分组，继续？')) {
      var cancelled = new Error('cancelled'); cancelled.silent = true; throw cancelled;
    }
    var db = await openMeetSettingsDB();
    var current = await meetGet(db, 'rules', 'main_rules');
    var groups = (current && Array.isArray(current.groups)) ? current.groups : [];
    groups = parsed.backup ? parsed.groups : groups.concat(parsed.groups);
    await meetPut(db, 'rules', { id: 'main_rules', groups: groups });
    try { db.close(); } catch (e) {}
    postToShell({ type: 'offlineSettingsChanged' });
  }
  async function importOfflineStyle(file, post) {
    var text = await dataURLToText(file.data);
    var content = String(text || '').trim();
    try {
      var parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object') {
        content = String(parsed.style != null ? parsed.style : (parsed.content != null ? parsed.content : (parsed.text != null ? parsed.text : content))).trim();
      }
    } catch (e) {}
    if (!content) throw new Error('文风内容为空');
    var name = String((post && post.title) || file.name || '集市文风').replace(/\.[^.]+$/, '');
    var db = await openMeetSettingsDB();
    var rec = await meetGet(db, 'settings', 'main_settings') || {
      id: 'main_settings', style: '', cot: '', wordCount: '', person: 'auto', predictUser: 'forbid',
      customCSS: '', bgImage: '', autoSummary: true, memThreshold: 5, nsfw: false, maxTokens: '',
      timeAware: true, builtinBody: false, statusBars: []
    };
    rec.style = content;
    await meetPut(db, 'settings', rec);
    var presetRec = await meetGet(db, 'stylePresets', 'style_presets') || { id: 'style_presets', presets: [] };
    if (!Array.isArray(presetRec.presets)) presetRec.presets = [];
    presetRec.presets.push({ name: name, content: content });
    await meetPut(db, 'stylePresets', presetRec);
    try { db.close(); } catch (e) {}
    postToShell({ type: 'offlineSettingsChanged' });
  }
  function marketStatusBarSections(text) {
    var out = {};
    var cur = 'name';
    var heading = /^\s*(?:[#=\-*]{0,3}\s*)?(?:[【\[（(]?\s*(名称|name|HTML|CSS|写什么|生成要求|提示词|prompt|content)\s*[】\]）)]?)\s*[:：]?\s*[#=\-*]{0,3}\s*$/i;
    String(text || '').replace(/\r\n?/g, '\n').split('\n').forEach(function (line) {
      var m = line.match(heading);
      if (m) {
        cur = String(m[1] || '').toLowerCase();
        if (cur === '写什么' || cur === '生成要求' || cur === '提示词' || cur === 'content') cur = 'prompt';
        if (cur === '名称') cur = 'name';
        return;
      }
      out[cur] = (out[cur] || '') + line + '\n';
    });
    return out;
  }
  function parseMarketStatusBarImport(text, fileName) {
    var raw = String(text || '').replace(/^\uFEFF/, '');
    var obj = null;
    try { obj = JSON.parse(raw); } catch (e) {}
    var list = [];
    if (obj) {
      if (Array.isArray(obj)) list = obj;
      else if (Array.isArray(obj.statusBars)) list = obj.statusBars;
      else if (obj.html !== undefined || obj.css !== undefined || obj.prompt !== undefined) list = [obj];
    }
    if (!list.length) {
      var sec = marketStatusBarSections(raw);
      if (sec.html !== undefined || sec.css !== undefined || sec.prompt !== undefined) {
        list = [{ name: String(sec.name || '').trim() || String(fileName || '').replace(/\.[^.]+$/, ''), html: sec.html || '', css: sec.css || '', prompt: sec.prompt || '' }];
      } else {
        var ext = String(fileName || '').toLowerCase().split('.').pop();
        list = [{
          name: String(fileName || '集市状态栏').replace(/\.[^.]+$/, ''),
          html: ext === 'html' ? raw : '',
          css: ext === 'css' ? raw : '',
          prompt: (ext === 'html' || ext === 'css') ? '' : raw
        }];
      }
    }
    return list.map(function (b) {
      return {
        name: String((b && (b.name || b.title)) || '集市状态栏').trim() || '集市状态栏',
        html: String((b && b.html) || ''),
        css: String((b && b.css) || ''),
        prompt: String((b && (b.prompt || b.content || b.write || b.writeWhat)) || ''),
        collapsed: !!(b && b.collapsed === true),
        pos: (b && b.pos) || 'after',
        enabled: !(b && b.enabled === false)
      };
    }).filter(function (b) { return b.name || b.html || b.css || b.prompt; });
  }
  async function importStatusBar(file, post) {
    var text = await dataURLToText(file.data);
    var arr = parseMarketStatusBarImport(text, String((post && post.title) || file.name || '集市状态栏'));
    if (!arr.length) throw new Error('没有可导入的状态栏');
    var db = await openMeetSettingsDB();
    var rec = await meetGet(db, 'settings', 'main_settings') || {
      id: 'main_settings', style: '', cot: '', wordCount: '', person: 'auto', predictUser: 'forbid',
      customCSS: '', bgImage: '', autoSummary: true, memThreshold: 5, nsfw: false, maxTokens: '',
      timeAware: true, builtinBody: false, statusBars: []
    };
    if (!Array.isArray(rec.statusBars)) rec.statusBars = [];
    arr.forEach(function (b) {
      rec.statusBars.push({
        id: 'sb_' + Date.now() + '_' + rand(4),
        name: b.name,
        html: b.html,
        css: b.css,
        prompt: b.prompt,
        collapsed: b.collapsed,
        pos: b.pos,
        enabled: b.enabled
      });
    });
    await meetPut(db, 'settings', rec);
    try { db.close(); } catch (e) {}
    postToShell({ type: 'offlineSettingsChanged' });
    postToShell({ type: 'marketResourceImported', category: 'statusbar' });
  }
  function importAppHtml(file, post) {
    return dataURLToText(file.data).then(function (html) {
      var m = String(html).match(/<script[^>]*id=["']nano-manifest["'][^>]*>([\s\S]*?)<\/script>/i);
      if (!m) throw new Error('缺少 nano-manifest');
      var manifest = null;
      try { manifest = JSON.parse(m[1]); } catch (e) {}
      if (!manifest || !manifest.id) throw new Error('清单缺少 id');
      var app = {
        id: String(manifest.id),
        name: manifest.name || manifest.id,
        icon: manifest.icon || '',
        color: manifest.color || '',
        desc: manifest.desc || '',
        version: manifest.version || '1.0.0',
        permissions: manifest.permissions || [],
        html: String(html),
        installedAt: Date.now()
      };
      return new Promise(function (res, rej) {
        var req = indexedDB.open('nano_appstore_db', 2);
        req.onupgradeneeded = function (e) {
          var d = e.target.result;
          if (!d.objectStoreNames.contains('apps')) d.createObjectStore('apps', { keyPath: 'id' });
          if (!d.objectStoreNames.contains('appdata')) d.createObjectStore('appdata', { keyPath: 'key' });
        };
        req.onsuccess = function () {
          var d = req.result;
          try {
            var tx = d.transaction('apps', 'readwrite');
            tx.objectStore('apps').put(app);
            tx.oncomplete = function () { d.close(); res(); };
            tx.onerror = function () { d.close(); rej(tx.error); };
          } catch (e) { try { d.close(); } catch (e2) {} rej(e); }
        };
        req.onerror = function () { rej(req.error); };
      }).then(function () {
        postToShell({ type: 'nanoAppManifestChanged', app: app });
      });
    });
  }

  var IMPORT_HANDLERS = {
    online: runBeautify.bind(null, 'online'),
    global: runBeautify.bind(null, 'global'),
    offline: runBeautify.bind(null, 'offline'),
    thought: runBeautify.bind(null, 'thought'),
    lore: importWorldbook,
    sticker: importEmoji,
    character: importCharacter,
    widget: importWidget,
    statusbar: importStatusBar,
    prompt: importPrompt,
    preset: importPreset
  };

  async function importResource(p, index) {
    var files = p.files || [];
    var f = files[index];
    if (!f || (!f.data && !f.url)) { toast('这份资源没有可导入的文件'); return; }
    var importGate = null;
    try { importGate = (window.parent && window.parent.NanoImportGate) || window.NanoImportGate; } catch (err) { importGate = window.NanoImportGate; }
    if (importGate && importGate.ensure) {
      var gateOk = false;
      try { gateOk = await importGate.ensure(); } catch (err) { gateOk = false; }
      if (!gateOk) return;
    }
    var handler = IMPORT_HANDLERS[p.category];
    if (p.category === 'other') {
      if (p.otherType === 'offline-rules') handler = importOfflineRules;
      else if (p.otherType === 'offline-style') handler = importOfflineStyle;
      else if (p.otherType === 'app-html') handler = importAppHtml;
    }
    if (!handler) { downloadFile(p, index); toast('「' + catName(p.category) + '」请下载后自行使用'); return; }
    var remoteFetched = false;
    try {
      // 新市场把文件放 R2，item 里只有 URL；先取 Blob。
      // 角色卡直接用 Blob / ArrayBuffer 解析，不再把几十 MB 的 PNG 转成 dataURL；
      // 其它资源仍然需要 dataURL，才在这里转。
      if (!f.data && !f.blob && f.url) { f.blob = await urlToBlob(f.url); remoteFetched = true; }
      if (!f.data && f.blob && p.category !== 'character') f.data = await blobToDataURL(f.blob);
      if (!f.data && !f.blob) f.data = await urlToDataURL(f.url);
    } catch (e) {
      toast('文件读取失败，请检查 R2 跨域设置');
      return;
    }
    try {
      await handler(f, p);
      totalImports++;
      try { if (db) await idbPut('settings', { key: 'imports', value: totalImports }); } catch (e) {}
      countRemote(p.id, 'imports', 1);
      // 通知外壳广播给美化 / 储存等页面，让它们立刻重新读取最新预设与占用。
      postToShell({ type: 'marketResourceImported', category: p.category || '' });
      if (p.category === 'preset') {
        try {
          if (window.parent && window.parent !== window && window.parent.frames) {
            for (var fi = 0; fi < window.parent.frames.length; fi++) {
              var fw = window.parent.frames[fi];
              if (fw !== window) { try { fw.postMessage({ type: 'marketResourceImported', category: 'preset' }, '*'); } catch (er) {} }
            }
          }
        } catch (er) {}
      }
      renderHome(); updateProfile();
      var targetName = OPEN_IMPORT[p.category] || catName(p.category);
      if (p.category === 'preset') targetName = '对话预设';
      if (p.category === 'prompt') targetName = '提示词 · ' + promptPartName(p.promptPart);
      if (p.category === 'other') targetName = otherTypeName(p.otherType);
      toast('已导入到「' + targetName + '」并生效');
    } catch (e) {
      if (e && e.silent) return;
      console.warn('[market] import failed', e);
      var msg = (e && e.message) ? e.message : '文件格式不支持';
      // 内存 / 配额类错误给更明确的方向，避免只看到一句「导入失败」。
      if (e && (e.name === 'QuotaExceededError' || /quota|out of memory|allocation/i.test(String(msg)))) {
        msg = '文件太大，设备内存或存储配额不足；请换一张更小的 PNG 卡片重试';
      }
      toast('导入失败：' + msg);
    } finally {
      // 远程取回的大 Blob / dataURL 不要一直挂在市场缓存对象上，导入结束就释放。
      if (remoteFetched) {
        try { f.blob = null; } catch (e) {}
        try { if (f.data) delete f.data; } catch (e) {}
      }
    }
  }

  /* ============================================================
     发布
     ============================================================ */
  function renderImagePreviews() {
    var oldHtml = editExistingImages.map(function (src, i) {
      return '<div class="upload-image-item"><img src="' + esc(src) + '" alt="">'
        + '<button type="button" class="remove-img" data-remove-existing-img="' + i + '">×</button></div>';
    }).join('');
    $('imagePreviewGrid').innerHTML = oldHtml + draftImages.map(function (img, i) {
      return '<div class="upload-image-item"><img src="' + blobURL(img.blob) + '" alt="">'
        + '<button type="button" class="remove-img" data-remove-img="' + i + '">×</button></div>';
    }).join('');
  }
  function renderFilePreviews() {
    var oldHtml = editExistingFiles.map(function (f, i) {
      return '<div class="upload-file-item"><div class="file-badge">' + esc(fileExt(f.name)) + '</div>'
        + '<div class="file-info"><strong>' + esc(f.name) + '</strong><small>' + esc(fileSize(f.size)) + (i === 0 && editingPostId ? ' · 现有' : '') + '</small></div>'
        + '<button type="button" class="remove-btn" data-remove-existing-file="' + i + '">×</button></div>';
    }).join('');
    $('uploadFileList').innerHTML = oldHtml + draftFiles.map(function (f, i) {
      return '<div class="upload-file-item"><div class="file-badge">' + esc(fileExt(f.name)) + '</div>'
        + '<div class="file-info"><strong>' + esc(f.name) + '</strong><small>' + esc(fileSize(f.size)) + '</small></div>'
        + '<button type="button" class="remove-btn" data-remove-file="' + i + '">×</button></div>';
    }).join('');
    var totalFiles = editExistingFiles.length + draftFiles.length;
    $('fileLabel').textContent = totalFiles ? ('已选择 ' + totalFiles + ' 个文件') : '点击选择文件';
  }

  async function buildItem(base) {
    var images = editExistingImages.slice();
    for (var i = 0; i < draftImages.length; i++) {
      images.push(await compressImage(draftImages[i].blob, 2048, 0.9));
    }
    var cover = '';
    if (editExistingImages.length) cover = editExistingImages[0];
    else if (draftImages.length) cover = await compressImage(draftImages[0].blob, 520, 0.72);
    var category = $('resourceCategory').value;
    var files = editExistingFiles.map(function (f) { return Object.assign({}, f); });
    for (var j = 0; j < draftFiles.length; j++) {
      var f = draftFiles[j];
      files.push({ name: f.name, size: f.size, mime: f.type || 'application/octet-stream', data: await blobToDataURL(f) });
    }
    // 表情包 / 角色卡：图片区选的 PNG 也能直接导入。
    // 用原始 blob（不压缩）写进 files，角色卡 PNG 里的 ccv3/chara 元数据才不会被压掉。
    if (!files.length && (category === 'sticker' || category === 'character') && draftImages.length) {
      var picked = category === 'character' ? draftImages.slice(0, 1) : draftImages;
      for (var k = 0; k < picked.length; k++) {
        var imgFile = picked[k].blob;
        files.push({
          name: picked[k].name || (category + '-' + (k + 1) + '.png'),
          size: imgFile.size,
          mime: imgFile.type || 'image/png',
          data: await blobToDataURL(imgFile)
        });
      }
    }
    var b = base || {};
    return {
      id: b.id || ('p' + Date.now() + rand(4)),
      title: $('resourceTitle').value.trim(),
      category: category,
      promptPart: category === 'prompt' ? ($('promptPart') ? $('promptPart').value : 'offline') : '',
      otherType: category === 'other' ? ($('otherType') ? $('otherType').value : 'file') : '',
      desc: $('resourceDesc').value.trim(),
      tags: $('resourceTags').value.split(/[,，、]/).map(function (s) { return s.trim(); }).filter(Boolean),
      images: images, cover: cover, files: files,
      author: b.author || user.name, avatar: b.avatar || user.avatar || '', owner: true,
      date: b.date || today(), created: b.created || Date.now(),
      updated: base ? Date.now() : undefined,
      likes: Number(b.likes) || 0, downloads: Number(b.downloads) || 0, imports: Number(b.imports) || 0, likedByMe: false
    };
  }

  function updateUploadModeUI() {
    var h = $('uploadHeading'), sub = $('uploadSub'), btn = $('submitBtn'), clearBtn = $('clearUpload');
    if (h) h.textContent = editingPostId ? '编辑资源' : '发布资源';
    if (sub) sub.textContent = editingPostId ? '修改后会直接更新原来的帖子，不会重复发布一条新的；不重新选图片/文件则保留原来的。' : '填写资源信息即可发布；图片和文件都是可选的，纯文字、纯文件也可以分享。';
    if (btn && !btn.disabled) btn.textContent = editingPostId ? '保存修改' : '发布资源';
    if (clearBtn) clearBtn.textContent = editingPostId ? '取消编辑' : '清空';
  }
  function resetUploadForm() {
    $('uploadForm').reset();
    draftImages = []; draftFiles = [];
    editingPostId = null; editBaseItem = null; editExistingImages = []; editExistingFiles = [];
    renderImagePreviews(); renderFilePreviews(); syncSubGroups(); updateUploadModeUI();
  }
  async function startEditPost(id) {
    try {
      var full = await ensureFull(id);
      if (!full) { toast('资源读取失败'); return; }
      var sum = feed.filter(function (x) { return x.id === id; })[0] || {};
      var item = Object.assign({}, sum, full);
      if (!isOwner(id)) { toast('只能编辑自己发布的资源'); return; }
      editingPostId = id;
      editBaseItem = item;
      editExistingImages = Array.isArray(item.images) ? item.images.slice() : [];
      editExistingFiles = Array.isArray(item.files) ? item.files.map(function (f) { return Object.assign({}, f); }) : [];
      draftImages = []; draftFiles = [];
      $('resourceTitle').value = item.title || '';
      $('resourceCategory').value = item.category || 'other';
      syncSubGroups();
      if ($('promptPart')) $('promptPart').value = item.promptPart || 'offline';
      if ($('otherType')) $('otherType').value = item.otherType || 'file';
      $('resourceDesc').value = item.desc || '';
      $('resourceTags').value = (item.tags || []).join('，');
      closeDetail();
      renderImagePreviews(); renderFilePreviews();
      showPage('page-upload');
      updateUploadModeUI();
      toast('已载入原帖，修改后点「保存修改」');
    } catch (e) {
      toast('读取原帖失败，请重试');
    }
  }

  async function submitForm() {
    var pol = window.NanoAccount && NanoAccount.currentPolicy ? NanoAccount.currentPolicy() : null;
    if (pol && pol.allowMarketUpload === false) {
      toast('集市上传已暂时关闭，本月额度用完后会在下月重新开放；现在仍可浏览和下载');
      return;
    }
    if (!$('resourceTitle').value.trim()) { toast('请填写资源名称'); return; }
    var catNow = $('resourceCategory').value;
    if (catNow === 'preset' && !draftFiles.length && !editExistingFiles.length) {
      toast('请选择对话预设 JSON 文件（支持普通 JSON 与酒馆预设）');
      return;
    }
    var isEdit = !!editingPostId;
    var editId = editingPostId;
    var btn = $('submitBtn');
    btn.disabled = true; btn.textContent = isEdit ? '保存中…' : '发布中…';
    try {
      var item = await buildItem(isEdit ? editBaseItem : null);
      var summary = toSummary(item);
      var ownerHash = '';
      try { ownerHash = await marketOwnerHash(ensureRecoveryCode()); } catch (e) {}
      var token = isEdit ? (owned[editId] || '') : (ownerHash || ('tok_' + Date.now() + rand(8)));
      if (mode === MODE.server) {
        try {
          var postRes = await api('/market/post', { method: 'POST', body: JSON.stringify({ item: item, summary: summary, token: token, ownerHash: ownerHash }) });
          if (postRes && postRes.token) token = String(postRes.token);
        } catch (e) {
          if (isEdit) throw new Error('保存到服务器失败：' + ((e && e.message) || '请检查网络或发布凭证'));
          console.warn('[market] post failed, saving local', e);
          mode = MODE.local;
          updateModeBanner();
          toast('共享服务器不可用，已保存到本机');
        }
      }
      // 本机也存一份（离线可见 / 作为自己的资源）
      try { await idbPut('posts', item); } catch (e) {}
      fullCache[item.id] = item;
      owned[item.id] = token; saveOwned();
      markClaimed(item.id, true);
      if (isEdit) {
        var oldIdx = feed.findIndex(function (x) { return x.id === item.id; });
        var oldSum = oldIdx >= 0 ? feed[oldIdx] : {};
        var newSum = toSummary(item);
        newSum.pinned = oldSum.pinned; newSum.pinRank = oldSum.pinRank;
        if (oldIdx >= 0) feed[oldIdx] = newSum; else feed.unshift(newSum);
      } else {
        feed = feed.filter(function (x) { return x.id !== item.id; });
        feed.unshift(summary);
      }
      writeFeedCache();
      resetUploadForm();
      renderHome();
      showPage('page-profile');
      toast(isEdit ? '修改已保存并更新到集市' : '发布成功');
    } catch (e) {
      toast((isEdit ? '保存失败：' : '发布失败：') + (e && e.message ? e.message : '请重试'));
    } finally {
      btn.disabled = false;
      btn.textContent = editingPostId ? '保存修改' : '发布资源';
    }
  }

  /* ============================================================
     页面切换
     ============================================================ */
  function showPage(id) {
    document.querySelectorAll('.page').forEach(function (p) { p.classList.toggle('active', p.id === id); });
    document.querySelectorAll('.nav-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.page === id); });
    // 返回键放在顶栏里：首页隐藏，其他页面显示（不再挂在顶栏下面）。
    var back = $('topBackBtn');
    if (back) back.hidden = (id === 'page-home');
    if (id === 'page-profile') updateProfile();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function openCategory(key) {
    selectedCategory = key;
    var c = null;
    for (var i = 0; i < CATEGORIES.length; i++) if (CATEGORIES[i].key === key) c = CATEGORIES[i];
    $('categoryTitle').textContent = c ? c.name : '全部资源';
    $('categorySub').textContent = c ? (c.desc + '。点击帖子查看完整详情。') : '浏览集市内的全部用户分享。';
    $('categorySearch').value = '';
    renderPosts('categoryPosts', filtered(key, ''));
    showPage('page-category');
  }

  /* ============================================================
     模式提示
     ============================================================ */
  function updateModeBanner() {
    var b = $('modeBanner'), t = $('modeText'), set = $('modeSet');
    // 共享集市自带服务器：不再显示连接状态和「去设置」，进来直接用。
    if (b) b.style.display = 'none';
    if (set) set.hidden = true;
  }
  $('modeSet').onclick = function () {
    // 共享服务器地址已内置，不再提供手动配置入口。
    toast('共享集市已自动连接，无需配置');
  };

  /* ============================================================
     事件
     ============================================================ */
  document.addEventListener('click', function (e) {
    var folder = e.target.closest('[data-cat]');
    if (folder) { openCategory(folder.dataset.cat); return; }
    var editBtn = e.target.closest('[data-edit]');
    if (editBtn) { e.stopPropagation(); startEditPost(editBtn.dataset.edit); return; }
    var del = e.target.closest('[data-delete]');
    if (del) { e.stopPropagation(); if (confirm('确定删除这条资源吗？')) deletePost(del.dataset.delete); return; }
    var post = e.target.closest('[data-post]');
    if (post) { openDetail(post.dataset.post); return; }
  });

  document.querySelectorAll('.nav-btn').forEach(function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.page === 'page-category') openCategory('all');
      else showPage(b.dataset.page);
    });
  });

  $('topSearchBtn').onclick = function () { showPage('page-home'); $('homeSearch').focus(); $('homeSearch').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  $('topProfileBtn').onclick = function () { showPage('page-profile'); };
  $('brandBtn').onclick = function () {
    if ($('detailPage').classList.contains('show')) { closeDetail(); return; }
    var active = document.querySelector('.page.active');
    if (active && active.id !== 'page-home') { showPage('page-home'); return; }
    try { if (window.parent && window.parent !== window) window.parent.postMessage({ type: 'nanoCloseOverlay' }, '*'); else history.back(); } catch (e) {}
  };
  $('homeSearch').addEventListener('input', function () { renderPosts('homePosts', filtered('all', $('homeSearch').value)); });
  $('homeSearchBtn').onclick = function () {
    var q = $('homeSearch').value;
    openCategory('all');
    $('categorySearch').value = q;
    renderPosts('categoryPosts', filtered('all', q));
  };
  if ($('topBackBtn')) $('topBackBtn').onclick = function () {
    if ($('detailPage').classList.contains('show')) { closeDetail(); return; }
    showPage('page-home');
  };
  $('categorySearch').addEventListener('input', function () { renderPosts('categoryPosts', filtered(selectedCategory, $('categorySearch').value)); });

  // 图片上传
  $('imageInput').addEventListener('change', function (e) {
    Array.prototype.forEach.call(e.target.files, function (f) { if (!f.type || f.type.indexOf('image/') === 0) draftImages.push({ blob: f, name: f.name }); });
    renderImagePreviews(); e.target.value = '';
  });
  $('imagePreviewGrid').addEventListener('click', function (e) {
    var rmOld = e.target.closest('[data-remove-existing-img]');
    if (rmOld) { editExistingImages.splice(parseInt(rmOld.dataset.removeExistingImg, 10), 1); renderImagePreviews(); return; }
    var rm = e.target.closest('[data-remove-img]');
    if (rm) { draftImages.splice(parseInt(rm.dataset.removeImg, 10), 1); renderImagePreviews(); }
  });
  // 文件上传
  $('resourceFile').addEventListener('change', function (e) {
    Array.prototype.forEach.call(e.target.files, function (f) { draftFiles.push(f); });
    renderFilePreviews(); e.target.value = '';
  });
  $('uploadFileList').addEventListener('click', function (e) {
    var rmOld = e.target.closest('[data-remove-existing-file]');
    if (rmOld) { editExistingFiles.splice(parseInt(rmOld.dataset.removeExistingFile, 10), 1); renderFilePreviews(); return; }
    var rm = e.target.closest('[data-remove-file]');
    if (rm) { draftFiles.splice(parseInt(rm.dataset.removeFile, 10), 1); renderFilePreviews(); }
  });
  $('clearUpload').onclick = function () {
    resetUploadForm();
  };
  if ($('resourceCategory')) $('resourceCategory').addEventListener('change', syncSubGroups);
  $('uploadForm').addEventListener('submit', function (e) { e.preventDefault(); submitForm(); });

  // 详情交互
  $('detailBack').onclick = closeDetail;
  $('detailPage').addEventListener('click', async function (e) {
    var cached = fullCache[detailId];
    var sum = feed.filter(function (x) { return x.id === detailId; })[0] || {};
    var p = Object.assign({}, sum, cached || {});
  if (e.target.closest('#detailLike')) { await toggleLike(detailId); return; }
  if (e.target.closest('#detailEdit')) { await startEditPost(detailId); return; }
  if (e.target.closest('#detailPin')) {
    if (confirm(p.pinned ? '取消置顶这条资源？' : '把这条资源置顶到最上方？')) togglePinPost(detailId, !p.pinned);
    return;
  }
  if (e.target.closest('#detailDelete')) {
    if (confirm('确定删除这条资源吗？')) {
      if (isAdmin() && mode === MODE.server) adminDeletePost(detailId);
      else deletePost(detailId);
    }
    return;
  }
    if (e.target.closest('#detailHide')) {
      var hideId = detailId;
      hidden[hideId] = 1; saveHidden();
      feed = feed.filter(function (p) { return p.id !== hideId; });
      delete fullCache[hideId];
      closeDetail(); renderHome(); updateProfile();
      toast('已在本机隐藏；服务器上的资源不受影响');
      return;
    }
    var imp = e.target.closest('[data-import]');
    if (imp) { importResource(p, parseInt(imp.dataset.import, 10)); return; }
    var dl = e.target.closest('[data-download]');
    if (dl) { downloadFile(p, parseInt(dl.dataset.download, 10)); return; }
  });

  $('lightboxClose').onclick = function () { $('lightbox').classList.remove('show'); if (!$('detailPage').classList.contains('show')) document.body.style.overflow = ''; };
  $('lightbox').addEventListener('click', function (e) { if (e.target === $('lightbox')) { $('lightbox').classList.remove('show'); if (!$('detailPage').classList.contains('show')) document.body.style.overflow = ''; } });

  // 恢复码 / 备份
  if ($('copyRecoveryCodeBtn')) $('copyRecoveryCodeBtn').onclick = async function () {
    var code = ensureRecoveryCode();
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(code);
      else {
        var ta = document.createElement('textarea');
        ta.value = code; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); } catch (e) {}
        ta.remove();
      }
      toast('恢复码已复制，请妥善保存');
    } catch (e) { toast('复制失败，请手动长按复制'); }
  };
  if ($('recoverResourcesBtn')) $('recoverResourcesBtn').onclick = async function () {
    var btn = $('recoverResourcesBtn');
    var input = $('recoveryCodeInput');
    var code = String((input && input.value) || '').trim();
    if (!code) { toast('请输入恢复码'); return; }
    btn.disabled = true; var oldText = btn.textContent; btn.textContent = '找回中…';
    try {
      await recoverMarketResources(code);
      if (input) input.value = '';
    } catch (e) {
      toast('找回失败：' + ((e && e.message) || '请检查网络或恢复码'));
    } finally { btn.disabled = false; btn.textContent = oldText; }
  };
  if ($('recoveryCodeInput')) $('recoveryCodeInput').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && $('recoverResourcesBtn')) $('recoverResourcesBtn').click();
  });
  if ($('exportMarketBackupBtn')) $('exportMarketBackupBtn').onclick = function () {
    try { exportMarketBackup(); toast('备份文件已导出'); } catch (e) { toast('导出失败'); }
  };
  if ($('importMarketBackupBtn') && $('importMarketBackupFile')) {
    $('importMarketBackupBtn').onclick = function () { $('importMarketBackupFile').click(); };
    $('importMarketBackupFile').addEventListener('change', async function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try { await importMarketBackupFile(f); }
      catch (err) { toast('导入失败：' + ((err && err.message) || '文件格式不正确')); }
    });
  }

  // 资料编辑
  $('editProfileBtn').onclick = function () {
    $('nicknameInput').value = user.name;
    $('bioInput').value = user.bio || '';
    avatarDraft = null;
    $('profileModal').classList.add('show');
  };
  function closeProfileModal() { $('profileModal').classList.remove('show'); avatarDraft = null; }
  $('closeProfileModal').onclick = $('cancelProfileModal').onclick = closeProfileModal;
  $('profileModal').addEventListener('click', function (e) { if (e.target === $('profileModal')) closeProfileModal(); });
  $('avatarFile').addEventListener('change', async function (e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    if (f.type && f.type.indexOf('image/') !== 0) { toast('请选择图片文件'); return; }
    avatarDraft = await compressImage(f, 200, 0.85);
    toast('头像已选择');
  });
  $('saveProfileModal').onclick = async function () {
    user.name = $('nicknameInput').value.trim() || '资源玩家';
    user.bio = $('bioInput').value.trim() || '分享灵感，也收藏灵感。';
    if (avatarDraft) user.avatar = avatarDraft;
    try { if (db) await idbPut('settings', { key: 'user', value: user }); } catch (e) {}
    feed.forEach(function (s) { if (isOwner(s.id)) { s.author = user.name; s.avatar = user.avatar; } });
    try { localStorage.setItem('market_user', JSON.stringify(user)); } catch (e) {}
    closeProfileModal(); renderHome(); updateProfile();
    toast('资料已保存');
    if (detailId) { var p = fullCache[detailId]; if (p) renderDetail(Object.assign({}, feed.filter(function (x) { return x.id === detailId; })[0] || {}, p)); }
  };

  /* ============================================================
     启动
     ============================================================ */
  async function loadLocalFeed() {
    var items = [];
    try { if (db) items = await idbAll('posts'); } catch (e) {}
    feed = items.filter(function (it) { return it && !hidden[it.id]; })
      .map(toSummary)
      .sort(function (a, b) { return (b.created || 0) - (a.created || 0); });
    items.forEach(function (it) { fullCache[it.id] = it; });
  }

  async function boot() {
    try { renderFolders(); } catch (e) { console.warn('[market] renderFolders failed', e); }
    loadOwned();
    try { renderRecoveryUI(); } catch (e) {}
    try { var u = JSON.parse(localStorage.getItem('market_user') || 'null'); if (u) user = Object.assign(user, u); } catch (e) {}
    try {
      db = await openDB();
      var si = await idbGet('settings', 'imports'); totalImports = (si && si.value) || 0;
      var su = await idbGet('settings', 'user'); if (su && su.value) user = Object.assign(user, su.value);
    } catch (e) {}

    renderImagePreviews(); renderFilePreviews();

    // 先用上次成功拉取的列表秒开，避免每次进集市都空白等连接。
    var cachedFeed = readFeedCache().filter(function (s) { return s && !hidden[s.id]; });
    if (cachedFeed.length) {
      feed = cachedFeed;
      mode = MODE.server;
      updateModeBanner();
      try { renderHome(); } catch (e) {}
    }

    try {
      await syncFeedFromServer();
    } catch (e) {
      // 服务器暂时不可用：有缓存就继续用缓存（对外仍是共享集市），没有才退回本机。
      if (!feed.length) {
        mode = MODE.local;
        await loadLocalFeed();
      }
    }
    updateModeBanner();
    renderHome();
    try { renderRecoveryUI(); } catch (e) {}
    try { claimOwnedPosts(); } catch (e) {}
  }

  boot();
})();
