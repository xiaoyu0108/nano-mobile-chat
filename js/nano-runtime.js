(function () {
  'use strict';

  // APK 原生桥：把账号登录态备份到 SharedPreferences，并在冷启动时补回 localStorage。
  // 部分安卓 ROM 清理 WebView 数据/配额写满时，localStorage 里的 token 可能丢失，
  // 表现为“退出一次就要重新登录”；原生备份不受 localStorage 配额影响。
  (function nativeBoot() {
    var app = null;
    try { app = window.NanoApp || (window.top !== window ? window.top.NanoApp : null); } catch (e) {}
    if (!app) return;
    window.__NANO_NATIVE__ = true;
    try {
      if (app.getSession) {
        var raw = app.getSession();
        if (raw) {
          var s = JSON.parse(raw);
          if (s && s.token && s.username) {
            try { if (!localStorage.getItem('nano_account_token')) localStorage.setItem('nano_account_token', s.token); } catch (e) {}
            try { if (!localStorage.getItem('nano_account_user')) localStorage.setItem('nano_account_user', s.username); } catch (e) {}
          }
          if (s && s.deviceId) {
            try { if (!localStorage.getItem('nano_device_id')) localStorage.setItem('nano_device_id', s.deviceId); } catch (e) {}
          }
        }
      }
    } catch (e) {}
    try {
      if (app.getInsets) {
        var ins = JSON.parse(app.getInsets() || '{}');
        var top = Number(ins.top) || 0;
        var bottom = Number(ins.bottom) || 0;
        window.__NANO_NATIVE_TOP_INSET__ = top;
        window.__NANO_NATIVE_BOTTOM_INSET__ = bottom;
        var de = document.documentElement;
        if (de) {
          de.style.setProperty('--safe-inset-top', top + 'px');
          de.style.setProperty('--safe-top', top + 'px');
          de.style.setProperty('--safe-t', top + 'px');
          de.style.setProperty('--safe-bottom', bottom + 'px');
          de.style.setProperty('--safe-b', bottom + 'px');
          de.style.setProperty('--nano-safe-bottom', bottom + 'px');
        }
      }
    } catch (e) {}
  })();

  // 首帧前同步计算安全区：nano-runtime 在慢网络（如 Netlify）下如果等到 DOMContentLoaded
  // 才设置 --safe-top，顶栏会先按 0 绘制、随后再被下推一截，表现为上下跳动。
  // 这里不等 body 就绪，直接用 html 上的临时探针和同一套规则提前写入，后续 apply() 只会得到相同结果。
  (function earlySafeArea() {
    try {
      if (window.__NANO_NATIVE_TOP_INSET__ != null) return;
      var de = document.documentElement;
      if (!de) return;
      var envTop = 0, envBottom = 0;
      try {
        var probe = document.createElement('div');
        probe.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;visibility:hidden;' +
          'padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);';
        de.appendChild(probe);
        var cs = getComputedStyle(probe);
        envTop = parseFloat(cs.paddingTop) || 0;
        envBottom = parseFloat(cs.paddingBottom) || 0;
        if (probe.parentNode) probe.parentNode.removeChild(probe);
      } catch (e) {}
      var custom = NaN;
      try { custom = parseFloat(localStorage.getItem('nano_top_inset')); } catch (e) {}
      var isStandalone = standalone();
      var top = 0;
      if (!isStandalone) top = 0;
      else if (enabled() && isFinite(custom) && custom >= 0) top = custom;
      else if (envTop > 0) top = Math.min(envTop, 54);
      else if (enabled() && /iPhone|iPad|iPod/i.test(navigator.userAgent || '')) top = 48;
      else top = 0;
      var bottom = envBottom > 0 ? envBottom : 0;
      top = Math.round(top); bottom = Math.round(bottom);
      de.style.setProperty('--safe-top', top + 'px');
      de.style.setProperty('--safe-t', top + 'px');
      de.style.setProperty('--safe-inset-top', top + 'px');
      de.style.setProperty('--safe-bottom', bottom + 'px');
      de.style.setProperty('--safe-b', bottom + 'px');
      de.style.setProperty('--nano-safe-bottom', bottom + 'px');
      window.__NANO_EARLY_SAFE__ = true;
    } catch (e) {}
  })();

  // 旧测试 Worker（nano-test-ceshi / peek-test）仍在运行 Bark 推送和旧 KV 配额。
  // 一旦本机还保存着它们的地址，这里自动切回正式 Worker，避免继续往旧服务发请求。
  try {
    var ep = String(localStorage.getItem('nano_push_endpoint') || '').trim().replace(/\/+$/, '');
    if (ep && (/(^|\.)peek-test\.nano315\.online$/i.test(ep) || /nano-test-ceshi/i.test(ep))) {
      localStorage.setItem('nano_push_endpoint', 'https://nanopush.nano315.online');
    }
  } catch (e) {}

  /* ============================================================
     IndexedDB 防降级 shim
     ------------------------------------------------------------
     备份导入 / 旧版本 App 可能把某个库升级到更高 version，
     而页面里大量代码仍写死 indexedDB.open(name, 1)。
     浏览器遇到「请求版本 < 现有版本」会直接抛
     VersionError: An attempt was made to open a database using
     a lower version than the existing version.
     这里统一包一层：只要现有版本更高，就自动改为「不指定版本」打开，
     并把事件 / result / error 原样转发，调用方代码无需修改。
     ============================================================ */
  (function installIdbShim() {
    if (!window.indexedDB || indexedDB.__nanoSafeOpen) return;
    var nativeOpen = indexedDB.open.bind(indexedDB);

    function safeOpen(name, version) {
      var self = {
        _inner: null,
        _handlers: {},
        _listeners: {},
        _retried: false
      };

      ['result', 'error', 'readyState', 'source', 'transaction'].forEach(function (prop) {
        Object.defineProperty(self, prop, {
          configurable: true,
          enumerable: true,
          get: function () { return self._inner ? self._inner[prop] : undefined; }
        });
      });

      ['onupgradeneeded', 'onsuccess', 'onerror', 'onblocked'].forEach(function (prop) {
        Object.defineProperty(self, prop, {
          configurable: true,
          enumerable: true,
          get: function () { return self._handlers[prop] || null; },
          set: function (fn) { self._handlers[prop] = typeof fn === 'function' ? fn : null; }
        });
      });

      function dispatch(type, event) {
        var key = 'on' + type;
        var handler = self._handlers[key];
        if (typeof handler === 'function') {
          try { handler.call(self, event); } catch (e) { setTimeout(function () { throw e; }, 0); }
        }
        var list = self._listeners[type];
        if (list && list.length) {
          list.slice().forEach(function (fn) {
            try { fn.call(self, event); } catch (e) { setTimeout(function () { throw e; }, 0); }
          });
        }
      }

      self.addEventListener = function (type, fn) {
        if (typeof fn !== 'function') return;
        (self._listeners[type] = self._listeners[type] || []).push(fn);
      };
      self.removeEventListener = function (type, fn) {
        var list = self._listeners[type];
        if (!list) return;
        var i = list.indexOf(fn);
        if (i !== -1) list.splice(i, 1);
      };

      function bind(inner) {
        self._inner = inner;
        inner.onupgradeneeded = function (e) { dispatch('upgradeneeded', e); };
        inner.onsuccess = function (e) { dispatch('success', e); };
        inner.onblocked = function (e) { dispatch('blocked', e); };
        inner.onerror = function (e) {
          var err = inner.error;
          // 版本降级：不把错误抛给业务代码，改成「不指定版本」重开一次
          if (err && err.name === 'VersionError' && version != null && !self._retried) {
            self._retried = true;
            try { inner.onerror = null; } catch (e2) {}
            try { inner.onupgradeneeded = inner.onsuccess = inner.onblocked = null; } catch (e3) {}
            var retry = nativeOpen(name);
            bind(retry);
            return;
          }
          dispatch('error', e);
        };
      }

      function realOpen(useVersion) {
        var req;
        try { req = useVersion == null ? nativeOpen(name) : nativeOpen(name, useVersion); }
        catch (e) {
          self._inner = { error: e, readyState: 'done' };
          setTimeout(function () { dispatch('error', { target: self, error: e }); }, 0);
          return;
        }
        bind(req);
      }

      // 直接按调用方版本打开；只有真的遇到 VersionError 才无版本重试。
      // 不再先调 indexedDB.databases()：这个预检在移动端经常要几十到几百毫秒，
      // 而每个页面启动都要开好几个库，会明显拖慢首屏和聊天加载。
      realOpen(version);

      return self;
    }

    indexedDB.open = function (name, version) {
      if (version === undefined || version === null) return nativeOpen(name);
      return safeOpen(name, version);
    };
    try { indexedDB.__nanoSafeOpen = true; } catch (e) {}
  })();

  var script = document.currentScript;
  var root = './';
  try {
    if (script && script.src) root = new URL('../', script.src).href;
  } catch (e) {}
  window.NANO_ROOT = root;

  // 申请持久化存储：iOS/安卓在存储紧张时可能回收 IndexedDB，表现为“大退一次图片就没了”。
  // 申请失败不影响使用，只是没拿到免回收保护。
  try {
    if (navigator.storage && navigator.storage.persist && !navigator.storage.__nanoPersistRequested) {
      navigator.storage.__nanoPersistRequested = true;
      navigator.storage.persist().catch(function () {});
    }
  } catch (e) {}

  // 锁脸参考统一读取：localStorage 优先，旧的大图只写进 IndexedDB 时回退到 localforage。
  // 所有生图入口（私聊 / 日程 / 朋友圈 / INS / 线下 / 群聊）共用这一份，避免各页面各读各的。
  function faceRefKey(id) { return 'chat_setting_faceRef_' + String(id || ''); }
  function faceRefSync(id) {
    try {
      var raw = localStorage.getItem(faceRefKey(id));
      if (!raw) return '';
      try { return String(JSON.parse(raw) || ''); } catch (e) { return String(raw || ''); }
    } catch (e) { return ''; }
  }
  function faceRefGet(id) {
    var local = faceRefSync(id);
    if (local) return Promise.resolve(local);
    try {
      if (typeof localforage !== 'undefined' && typeof localforage.getItem === 'function') {
        return localforage.getItem(faceRefKey(id)).then(function (v) {
          return v ? String(v) : '';
        }).catch(function () { return ''; });
      }
    } catch (e) {}
    // 少数页面没有加载 localforage：直接读它默认的 IndexedDB 库，旧的大图也能取到。
    return new Promise(function (resolve) {
      try {
        if (typeof indexedDB === 'undefined') { resolve(''); return; }
        var req = indexedDB.open('localforage');
        // 库不存在时不要顺手创建空库，否则会破坏 localforage 自己的建表流程。
        req.onupgradeneeded = function (e) {
          try { e.target.transaction.abort(); } catch (err) {}
          resolve('');
        };
        req.onsuccess = function (e) {
          try {
            var db = e.target.result;
            if (!db.objectStoreNames.contains('keyvaluepairs')) { try { db.close(); } catch (err) {} resolve(''); return; }
            var g = db.transaction('keyvaluepairs', 'readonly').objectStore('keyvaluepairs').get(faceRefKey(id));
            g.onsuccess = function () { try { db.close(); } catch (err) {} resolve(g.result ? String(g.result) : ''); };
            g.onerror = function () { try { db.close(); } catch (err) {} resolve(''); };
          } catch (err) { resolve(''); }
        };
        req.onerror = function () { resolve(''); };
        req.onblocked = function () { resolve(''); };
      } catch (e) { resolve(''); }
    });
  }
  window.NanoFaceRef = { key: faceRefKey, sync: faceRefSync, get: faceRefGet };

  // ============================================================
  // 统一锁脸（单人 / 双人 / 多人）
  // ------------------------------------------------------------
  // 只锁「五官 + 脸型 + 肤色 + 发色/发型」，不锁姿势、位置、头部角度、表情、
  // 服装、身材、背景和构图。双人/多人时把每张参考图对应到具体的人，避免换脸/混脸。
  // 线上私聊、线下、INS、朋友圈、旅途、日程、群聊都走这一份，避免各处各写一套。
  // ============================================================
  function chatSettingKey(id, key) { return 'chat_setting_' + key + '_' + String(id || ''); }
  function chatSettingSync(id, key, def) {
    try {
      var raw = localStorage.getItem(chatSettingKey(id, key));
      if (raw === null || raw === '') return def;
      try { var v = JSON.parse(raw); return v == null ? def : v; } catch (e) { return raw; }
    } catch (e) { return def; }
  }
  function chatSettingAsync(id, key, def) {
    var v = chatSettingSync(id, key, '');
    if (v !== '' && v != null) return Promise.resolve(v);
    try {
      if (typeof localforage !== 'undefined' && typeof localforage.getItem === 'function') {
        return localforage.getItem(chatSettingKey(id, key)).then(function (x) {
          return (x == null || x === '') ? def : x;
        }).catch(function () { return def; });
      }
    } catch (e) {}
    return Promise.resolve(def);
  }
  // 用户的生图外貌提示词：优先当前 user(mask) 的专用 key，旧全局 key 兜底。
  function userImagePrompt() {
    try {
      var mask = currentMaskData();
      var mid = mask && mask.id != null ? String(mask.id) : '';
      if (mid) {
        var v = localStorage.getItem('nano_user_image_prompt_' + mid);
        if (v != null && v !== '') return String(v).trim();
      }
      return String(localStorage.getItem('nano_user_image_prompt') || '').trim();
    } catch (e) { return ''; }
  }
  function currentMaskData() {
    try {
      var raw = localStorage.getItem('nano_mask_data');
      if (!raw) return null;
      var d = JSON.parse(raw), arr = (d && d.masks) || [];
      for (var i = 0; i < arr.length; i++) {
        if (String(arr[i].id) === String(d.currentMaskId)) return arr[i];
      }
      return arr[0] || null;
    } catch (e) { return null; }
  }
  function maskAvatarById(id) {
    return new Promise(function (resolve) {
      try {
        var req = indexedDB.open('MaskAvatarDB', 1);
        req.onupgradeneeded = function (e) {
          try { var db = e.target.result; if (!db.objectStoreNames.contains('avatars')) db.createObjectStore('avatars', { keyPath: 'id' }); } catch (err) {}
        };
        req.onsuccess = function (e) {
          try {
            var db = e.target.result;
            if (!db.objectStoreNames.contains('avatars')) { db.close(); resolve(''); return; }
            var g = db.transaction('avatars', 'readonly').objectStore('avatars').get(id);
            g.onsuccess = function () { try { db.close(); } catch (err) {} resolve(g.result ? String(g.result.data || '') : ''); };
            g.onerror = function () { try { db.close(); } catch (err) {} resolve(''); };
          } catch (err) { resolve(''); }
        };
        req.onerror = function () { resolve(''); };
      } catch (e) { resolve(''); }
    });
  }
  var __faceLockChars = null, __faceLockCharsAt = 0;
  function allCharacterList() {
    if (__faceLockChars && Date.now() - __faceLockCharsAt < 20000) return Promise.resolve(__faceLockChars);
    return new Promise(function (resolve) {
      try {
        var req = indexedDB.open('nano_characters_db', 1);
        req.onupgradeneeded = function (e) {
          try { var db = e.target.result; if (!db.objectStoreNames.contains('characters')) db.createObjectStore('characters', { keyPath: 'id' }); } catch (err) {}
        };
        req.onsuccess = function (e) {
          try {
            var db = e.target.result;
            if (!db.objectStoreNames.contains('characters')) { db.close(); resolve(__faceLockChars || []); return; }
            var g = db.transaction('characters', 'readonly').objectStore('characters').getAll();
            g.onsuccess = function () {
              try { db.close(); } catch (err) {}
              __faceLockChars = g.result || [];
              __faceLockCharsAt = Date.now();
              resolve(__faceLockChars);
            };
            g.onerror = function () { try { db.close(); } catch (err) {} resolve(__faceLockChars || []); };
          } catch (err) { resolve(__faceLockChars || []); }
        };
        req.onerror = function () { resolve(__faceLockChars || []); };
      } catch (e) { resolve([]); }
    });
  }
  function genderTagOf(value) {
    var s = String(value || '').trim();
    if (!s || s === '未知' || s === '未设定' || s === '其他') return '';
    if (/男|male|boy|man/i.test(s)) return 'male';
    if (/女|female|girl|woman/i.test(s)) return 'female';
    return '';
  }
  function appendGenderTag(look, gender) {
    var s = String(look || '').trim();
    if (!s || !gender) return s;
    if (/男|male|boy|man|女|female|girl|woman/i.test(s)) return s;
    return gender + ', ' + s;
  }
  // 从完整人设里挑出外貌相关的句子，避免把性格 / 剧情也塞进生图提示词。
  function appearanceSnippet(text) {
    var s = String(text || '').trim();
    if (!s) return '';
    try {
      var kw = /(发型|头发|发色|长发|短发|卷发|直发|黑发|棕发|金发|银发|白发|红发|栗色|亚麻|刘海|发梢|瞳色|眼睛|眼|肤色|皮肤|耳钉|耳环|耳饰|穿刺|项链|戒指|纹身|身高|体型|身材|脸型|五官|唇|眉|衣服|服装|穿着|外套|裙|衬衫|毛衣|内衣|配饰|眼镜|帽子|hair|eyes?|skin|earrings?|piercing|necklace|tattoo|glasses|outfit|dress|shirt|height|body|build)/i;
      var parts = s.split(/[\n。；;]+/).map(function (x) { return String(x || '').trim(); }).filter(Boolean);
      var picked = parts.filter(function (x) { return kw.test(x); });
      if (picked.length) return picked.join('；').slice(0, 1200);
      // 没有明显外貌关键词时，短设定仍可交给模型提取；长设定不硬塞。
      return s.length <= 240 ? s : '';
    } catch (e) { return s.slice(0, 240); }
  }
  function faceLockNote(labels) {
    labels = (labels || []).filter(Boolean);
    if (!labels.length) return '';
    var mapping = labels.map(function (n, i) { return '第' + (i + 1) + '张=' + n; }).join('，');
    var note = '【锁脸 · 只锁五官】锁脸参考始终使用设置里的锁脸图，不使用上一张生成图；只锁定' + (labels.length > 1 ? '每个人的' : '') +
      '五官、脸型、肤色、发色与发型；视角、镜头、姿势、头部角度、表情、服装、身材、动作、位置、背景和场景都不要照搬参考图，必须按本次画面描述自由变化。';
    if (labels.length > 1) {
      note += '参考图对应：' + mapping + '；如果只提供一张左右/网格拼接图，就按从左到右、从上到下依次对应。画面里出现这些人时，每个人的脸必须分别与对应参考图一致，不能混合、互换或换成另一个人。';
    } else {
      note += '参考图是「' + labels[0] + '」本人：脸要和参考图一致，但姿势、服装、场景、镜头可以换。';
    }
    return note;
  }
  function loadFaceImage(src) {
    return new Promise(function (resolve, reject) {
      try {
        var img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = function () { resolve(img); };
        img.onerror = function () { reject(new Error('image load failed')); };
        img.src = src;
      } catch (e) { reject(e); }
    });
  }
  // 只接受单张参考图的网关：把多人参考按顺序拼成一张（从左到右、从上到下）。
  async function combineFaceRefs(refs) {
    try {
      var imgs = await Promise.all(refs.map(loadFaceImage));
      if (!imgs.length) return refs[0] || '';
      var n = imgs.length;
      var cols = n <= 2 ? n : (n <= 4 ? 2 : 3);
      var rows = Math.ceil(n / cols);
      var tile = 512;
      var cv = document.createElement('canvas');
      cv.width = cols * tile; cv.height = rows * tile;
      var ctx = cv.getContext('2d');
      ctx.fillStyle = '#f2f2f2';
      ctx.fillRect(0, 0, cv.width, cv.height);
      imgs.forEach(function (img, i) {
        var x = (i % cols) * tile, y = Math.floor(i / cols) * tile;
        var scale = Math.max(tile / (img.width || 1), tile / (img.height || 1));
        var w = (img.width || 1) * scale, h = (img.height || 1) * scale;
        ctx.drawImage(img, x + (tile - w) / 2, y + (tile - h) / 2, w, h);
      });
      return cv.toDataURL('image/jpeg', 0.92);
    } catch (e) {
      return refs[0] || '';
    }
  }
  function normNat(v) {
    return String(v || '').replace(/\s+/g, '').replace(/国$/, '');
  }
  function isCrossCountryMask(mask, ch) {
    if (!ch) return false;
    var a = normNat(mask && mask.nationality) || '中国';
    var b = normNat(ch.nationality || ch.country);
    if (!b || b === '未知' || b === '未设定') return false;
    return a !== b;
  }
  function hasRemoteFlag(charId) {
    try {
      var f = JSON.parse(localStorage.getItem('nano_travel_remote_' + String(charId || '')) || 'null');
      return !!(f && Date.now() - Number(f.at || 0) < 120 * 86400000);
    } catch (e) { return false; }
  }
  function isSceneOnlyText(text) {
    var s = String(text || '');
    if (/(无人|空镜|只拍场景|只有风景|不要人物|没有人物|无人物)/.test(s)) return true;
    var personCue = /(我|自己|人物|人像|脸|五官|自拍|全身|半身|特写|站|坐|躺|走|跑|笑|看镜头|穿|戴|抱|牵|回头|侧脸|男朋友|女朋友|男友|女友|老公|老婆|对象|恋人|伴侣|双人|两人|我们|一起|合照|合影|他|她)/;
    var sceneCue = /(夕阳|日落|天空|云|海|海浪|沙滩|街景|街道|咖啡|桌面|电脑|食物|美食|花|树|猫|狗|雨|雪|风景|山|湖|夜景|窗|房间|书|手机)/;
    return sceneCue.test(s) && !personCue.test(s);
  }
  function faceHasName(text, names) {
    var s = String(text || '');
    for (var i = 0; i < (names || []).length; i++) {
      var n = String(names[i] || '').trim();
      if (!n) continue;
      if (/^[A-Za-z0-9_]+$/.test(n)) {
        if (n.length < 2) continue;
        var re = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp('(^|[^A-Za-z0-9_])' + re + '([^A-Za-z0-9_]|$)', 'i').test(s)) return true;
      } else if (s.indexOf(n) >= 0) return true;
    }
    return false;
  }
  function facePronounIsChar(text, charGender, userGender) {
    var m = String(text || '').match(/(^|[^其])(他|她|TA)(?![们人])/i);
    if (!m) return false;
    var p = (m[2] === '她') ? 'female' : ((m[2] === '他') ? 'male' : '');
    if (p && charGender && userGender && p === userGender && p !== charGender) return false;
    return true;
  }

  // 返回：refs（按提示词顺序）、labels、faceRef（兼容只收单图的网关）、note
  async function buildFaceLocks(charId, prompt, opts) {
    opts = opts || {};
    var perspective = (opts.perspective === 'user') ? 'user' : 'char';
    var rawText = String(prompt || '');
    // 聊天生图会把整段提示词（含【人物严格对应】等说明、最近对话上下文）交给生图模型；
    // 但判断“画面里到底有谁”只能看真正的画面描述，不能用说明文字里的“你/user/用户”误判。
    var sceneMarker = '【画面描述】';
    var sceneAt = rawText.indexOf(sceneMarker);
    var text = sceneAt >= 0
      ? rawText.slice(sceneAt + sceneMarker.length).replace(/^[\s\n]+/, '')
      : rawText;
    text = text.replace(/【人物严格对应】[^\n]*/g, '').replace(/【最近的对话上下文[^\n]*/g, '');
    var maxRefs = Math.max(1, Math.min(6, parseInt(opts.maxRefs, 10) || 4));
    var charRef = '';
    try { charRef = await faceRefGet(charId); } catch (e) {}
    // 用户如果明确清除了「锁脸参考」，不要再拿合照参考图顶上。
    var noFaceRef = !!chatSettingSync(charId, 'noFaceRef', false);
    if (!charRef && !noFaceRef) { try { charRef = String(await chatSettingAsync(charId, 'coupleFaceChar', '') || ''); } catch (e) {} }
    var charName = String(opts.charName || '当前角色');
    var mask = currentMaskData();
    var chars = [];
    try { chars = await allCharacterList(); } catch (e) {}
    var charObj = null;
    for (var ci = 0; ci < chars.length; ci++) {
      if (chars[ci] && String(chars[ci].id) === String(charId)) { charObj = chars[ci]; break; }
    }
    // 调用方直接传了角色对象时优先兜底，避免 chatId 与角色 id 不一致时读不到人设/性别。
    if (!charObj && opts.char) charObj = opts.char;
    if (charObj && charObj.name && charName === '当前角色') charName = String(charObj.name);
    var userNameOpt = String(opts.userName || '').trim();
    var maskNameOpt = String(mask && mask.name || '').trim();
    var userName = userNameOpt || maskNameOpt || '用户本人';
    var charNames = [charName, (charObj && charObj.name) ? String(charObj.name) : ''].filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    var userNames = [userNameOpt, maskNameOpt, (mask && mask.nick) ? String(mask.nick) : ''].filter(function (x, i, a) { return x && x !== '用户本人' && a.indexOf(x) === i; });
    var charGender = genderTagOf(charObj && (charObj.gender || charObj.sex));
    var userGender = genderTagOf(mask && (mask.gender || mask.sex));
    var extraNames = [];
    var sceneOnly = false;
    var userPresent = false;
    var charPresent = false;

    function markerCast(str, persp) {
      var s = String(str || '').trim();
      if (/(无人|空镜|无人物|只拍场景|只有风景|不要人物|没有人物|不要画人)/.test(s)) return { scene: true, char: false, user: false };
      var hasUser = false, hasChar = false;
      if (persp === 'user') {
        // 不能按性别认定主体：用户可以是任何性别、角色也可以是任何性别。
        hasUser = /(?:^|[^a-zA-Z])user(?:[^a-zA-Z]|$)|用户|我|俺|本人|自己/i.test(s)
          || faceHasName(s, userNames);
        hasChar = /(?:^|[^a-zA-Z])char(?:[^a-zA-Z]|$)|角色|对方|你|您|他|她/i.test(s)
          || faceHasName(s, charNames);
      } else {
        hasUser = /(?:^|[^a-zA-Z])user(?:[^a-zA-Z]|$)|用户|对方|你|您/i.test(s) || faceHasName(s, userNames);
        hasChar = /我|自己|角色|咱/.test(s) || faceHasName(s, charNames);
        if (!hasChar && /他|她|TA/i.test(s) && facePronounIsChar(s, charGender, userGender)) hasChar = true;
        if (!hasUser && /他|她|TA/i.test(s) && !facePronounIsChar(s, charGender, userGender)) hasUser = true;
      }
      if (/(我们|咱们)/.test(s)) { hasUser = true; hasChar = true; }
      if (/(没有用户|不含用户|不要用户|不见用户|不是用户)/.test(s)) hasUser = false;
      return { scene: false, char: hasChar, user: hasUser };
    }

    // 出场人物优先读明确的「人物：...」；没有才按人称/关键词兜底。
    var mm = text.match(/(?:^|[\n。；;])\s*(?:【)?人物(?:】)?[：:]\s*([^\n。；;]+)/);
    var marker = mm ? String(mm[1] || '').trim() : '';
    var enCouple = /(couple|together|holding hands|hug|hugging|embrace|kiss|date|two people|2 people|1girl.*1boy|1boy.*1girl|companion|accompany)/i;
    var enSolo = /(solo|alone|single person|only one|selfie)/i;
    var screen = /(视频|电话|屏幕|直播|截图)/;
    var groupCue = /(大家|所有人|全部人|全群|群里|群成员|我们几个|几个人一起|everyone|whole group|all of us)/i;

    if (marker) {
      var cast = markerCast(marker, perspective);
      sceneOnly = cast.scene;
      charPresent = cast.char;
      userPresent = cast.user;
    } else {
      sceneOnly = isSceneOnlyText(text);
      if (!sceneOnly) {
        var together = /(我们|咱们|我俩|你俩|你们俩|我们俩|我们两个|两人|两个人|双人|合照|合影|同框|在一起|约会|牵手|拥抱|抱着你|牵着你|搂着你|亲你|吻你|靠着你|贴着你|和你一起|与你一起|你和我|我和你|他和我|我和他|她和我|我和她)/.test(text);
        if (perspective === 'user') {
          // 用户自己写的提示词：我/user/女生 = 用户；你/他/她/角色/名字 = 角色；双方同时出现才是双人。
          var uClean = text.replace(/(?:不要|禁止|别画|别出现|不能出现|不得出现|不想要|没有|排除|去掉)[^，,。；;]{0,14}/g, ' ');
          var uCue = /(?:^|[^a-zA-Z])user(?:[^a-zA-Z]|$)|用户|我|俺|本人|自己/i.test(uClean)
            || faceHasName(uClean, userNames);
          var cCue = /(?:^|[^a-zA-Z])char(?:[^a-zA-Z]|$)|角色|对方|你|您|他|她/i.test(uClean)
            || faceHasName(uClean, charNames);
          var uTogether = together || (uCue && cCue && /(和|与|跟|同框|一起)/.test(uClean));
          // 用户提示词里的「user」「char」也可能被当成普通单词，按主体词再兜底一次。
          if (uTogether || (uCue && cCue)) { userPresent = true; charPresent = true; }
          else if (uCue) { userPresent = true; charPresent = false; }
          else if (cCue) { userPresent = false; charPresent = true; }
          else {
            var personish = /(我|你|他|她|自己|人物|人像|脸|五官|单人|一人|两个人|自拍|全身|半身|特写|坐|站|躺|趴|走|跑|靠|抱|牵|吻|笑|看镜头|穿|戴|睡|醒|回头|背影)/.test(text);
            if (personish) { userPresent = true; charPresent = false; }
            else { sceneOnly = true; userPresent = false; charPresent = false; }
          }
        } else {
          // 角色 AI 写的提示词：我/自己/名字 = 角色；你/用户 = 用户；双方同时出现才是双人。
          // 先去掉「给你看/发给你/想你」这类只是说话对象的“你”，避免把观众当成画面人物。
          var detect = text.replace(/(给|发|拍给|分享给|告诉|问|让|帮|对)你(?:看|发|说|讲|听|分享|一下)?/g, ' ')
            .replace(/(想|念|爱|等|找|逗|骗)你/g, ' ')
            .replace(/和你(?:聊天|说话|视频|语音|通话)/g, ' ');
          var detectClean = detect.replace(/(?:没有|不要|禁止|不出现|不得出现|看不见|不含)[^，,。；;]{0,10}(?:你|您|用户|user)[^，,。；;]{0,2}/gi, ' ');
          var explicitTogether = together || /(和你|与你|陪你|抱着你|牵着你|搂着你|亲你|吻你|靠着你|贴着你|看着你|你和我|我和你)/.test(detectClean);
          var uCue2 = /(?:^|[^a-zA-Z])user(?:[^a-zA-Z]|$)|用户|对方|你|您/i.test(detectClean)
            || faceHasName(detectClean, userNames)
            || /(男朋友|女朋友|男友|女友|老公|老婆|对象|恋人|爱人|伴侣|未婚夫|未婚妻)/.test(detectClean);
          var cCue2 = /我|自己|角色|咱/.test(detectClean)
            || faceHasName(detectClean, charNames)
            || (/(^|[^其])(他|她|TA)(?![们人])/i.test(detectClean) && facePronounIsChar(detectClean, charGender, userGender));
          if (explicitTogether || (uCue2 && cCue2)) { userPresent = true; charPresent = true; }
          else if (uCue2) { userPresent = true; charPresent = false; }
          else if (cCue2) { userPresent = false; charPresent = true; }
          else { userPresent = false; charPresent = true; }
          if (enSolo.test(detect) && !explicitTogether) userPresent = false;
          // 没有「人物：」标记时，异地/异国默认不把用户画进同一张照片；明确在一起才例外。
          var cross = isCrossCountryMask(mask, charObj) || hasRemoteFlag(charId);
          var togetherScene = !!(opts.offline || opts.together || enCouple.test(text) || /(同行者|同行)/.test(text)
            || (/(一起|约会|见面|旅行|旅游|出游|出去玩)/.test(text) && /(男朋友|女朋友|男友|女友|老公|老婆|对象|恋人|爱人|伴侣)/.test(text)));
          if (cross && !togetherScene && !explicitTogether) userPresent = false;
        }
      }
    }
    // 群聊默认是线上：除非剧情明确写到线下见面/现场，否则照片里不放用户。
    if (!sceneOnly && opts.groupOnline && !marker && !/(线下|见面|来到|现场|在一起|同居|约会|同框|合照|合影)/.test(text)) userPresent = false;
    // 多人/NPC：只补提示词里真的写了名字的角色；群聊在没有「人物：」时可以用成员表兜底。
    if (!sceneOnly) {
      (chars || []).forEach(function (c) {
        if (!c || c.id == null || String(c.id) === String(charId)) return;
        var nm = String(c.name || '').trim();
        if (nm.length < 2) return;
        var idx = text.indexOf(nm);
        if (idx >= 0 && !extraNames.some(function (x) { return String(x.id) === String(c.id); })) {
          extraNames.push({ id: c.id, name: nm, idx: idx });
        }
      });
    }
    var sceneUserPresent = userPresent;
    var sceneCharPresent = charPresent;
    var refs = [], labels = [];
    var userHasRef = false, charHasRef = false;
    if (!sceneOnly) {
      if (userPresent) {
        var userRef = '';
        try { userRef = String(await chatSettingAsync(charId, 'coupleFaceUser', '') || ''); } catch (e) {}
        var noUserFallback = !!chatSettingSync(charId, 'noCoupleFaceUser', false);
        if (!userRef && mask && !noUserFallback) {
          if (mask.id != null) { try { userRef = await maskAvatarById(mask.id); } catch (e) {} }
          if (!userRef) userRef = String(mask.avatar || '');
        }
        if (userRef) { refs.push(userRef); labels.push(userName); userHasRef = true; }
      }
      if (charPresent && charRef) {
        refs.push(charRef);
        labels.push(charName);
        charHasRef = true;
      }
    }
    // 多人：只补提示词里真的写了名字的角色；群聊在没有「人物：」时可以用成员表兜底。
    if (!sceneOnly) {
      var wanted = extraNames.slice();
      if (!marker && groupCue.test(text)) {
        var seen = {};
        if (charId != null) seen[String(charId)] = 1;
        wanted.forEach(function (x) { seen[String(x.id)] = 1; });
        (opts.extraIds || []).forEach(function (id) {
          id = (id == null ? '' : String(id));
          if (!id || seen[id]) return;
          seen[id] = 1;
          var nm = '';
          try { if (opts.nameOf) nm = String(opts.nameOf(id) || ''); } catch (e) {}
          wanted.push({ id: id, name: nm || '同伴', idx: 9999 });
        });
      }
      wanted.sort(function (a, b) { return (a.idx - b.idx) || String(a.name).localeCompare(String(b.name)); });
      for (var wi = 0; wi < wanted.length && refs.length < maxRefs; wi++) {
        var r = '';
        try { r = await faceRefGet(wanted[wi].id); } catch (e) {}
        if (r) { refs.push(r); labels.push(wanted[wi].name); }
      }
    }
    var singleRef = refs[0] || '';
    if (refs.length > 1 && refs.every(function (x) { return String(x).indexOf('data:') === 0; })) {
      singleRef = await combineFaceRefs(refs);
    }
    var castNames = [];
    if (userPresent) castNames.push(userName);
    if (charPresent) castNames.push(charName);
    extraNames.forEach(function (x) { if (x && x.name && castNames.indexOf(x.name) < 0) castNames.push(x.name); });
    var subjectLock = '';
    if (sceneOnly) {
      subjectLock = '【主体锁定】画面中不得出现任何人物，只画场景/物品。';
    } else if (userPresent && charPresent) {
      subjectLock = '【主体锁定】画面中只有 ' + charName + ' 和 ' + userName + ' 两人（双人）；必须同时参考双方锁脸图/外貌设定，禁止只画其中一人，禁止把两人的脸互换。';
    } else if (userPresent) {
      subjectLock = '【主体锁定】画面中只有用户本人 ' + userName + ' 一人；必须参考用户锁脸图/用户外貌设定，禁止出现 ' + charName + '，禁止出现任何第二个人，禁止双人合照。';
    } else if (charPresent) {
      subjectLock = '【主体锁定】画面中只有角色 ' + charName + ' 一人；必须参考角色锁脸图/角色外貌设定，禁止出现 ' + userName + '，禁止出现任何第二个人，禁止双人合照。';
    } else {
      subjectLock = '【主体锁定】严格按画面描述，不要加入未提到的人物。';
    }
    var castLine = '';
    if (sceneOnly) {
      castLine = '【出场人物】无人，只拍场景，不要画人。';
    } else if (marker) {
      castLine = '【出场人物】' + (castNames.length ? castNames.join('、') : marker) + '。按这个名单画，不要加入名单之外的人。';
    } else {
      var cast = castNames.join('、');
      var unnamedPool = text.replace(/(男朋友|女朋友|男友|女友)/g, '');
      var unnamed = extraNames.length === 0 && /(朋友|同事|同学|大家|人群|路人|当地人|其他人|多人|几个|一群|friends|people|group|company)/i.test(unnamedPool);
      castLine = '【出场人物】' + (cast || '按画面描述') + (unnamed ? '，以及画面描述里提到的其他人物（不要求锁脸）' : '') + '。';
    }
    var note = [subjectLock, castLine, faceLockNote(labels)].filter(Boolean).join('\n');
    // 参考图优先；某个人没有参考图（或用户清除了参考图）时，改用外貌文字提示词。
    var lookParts = [];
    var characters = [];
    var userGender = genderTagOf(mask && (mask.gender || mask.sex));
    var charGender = genderTagOf(charObj && (charObj.gender || charObj.sex));
    if (!sceneOnly) {
      if (sceneUserPresent) {
        var userLook = '';
        try {
          var userScope = String(await chatSettingAsync(charId, 'imagePromptUserScope', 'global') || 'global');
          if (userScope === 'char') userLook = String(await chatSettingAsync(charId, 'imagePromptUser', '') || '').trim();
          else userLook = userImagePrompt();
        } catch (e) {}
        // 用户只在「人设」里写了外貌（没有单独填生图外貌提示词）时，NAI 也要读到。
        // 只把这段作为 char_caption 的兜底，非 NAI 的平铺文字仍优先用专门的外貌提示词。
        var userLookFallback = '';
        if (!userLook) {
          try { userLookFallback = appearanceSnippet(mask && (mask.imagePrompt || mask.appearance || mask.setting)); } catch (e) {}
        }
        var userCaption = appendGenderTag(userLook || userLookFallback, userGender);
        if (userLook) {
          // 非 NAI 的平铺文字：有参考图时以参考图优先，不再把文字外貌混进正文。
          if (!userHasRef) lookParts.push('用户本人：' + userLook);
        }
        if (userCaption) {
          // NAI V4 的 char_captions：即使有参考图也保留分角色外貌，避免两人融合。
          characters.push({ name: opts.userName || '用户本人', isUser: true, prompt: userCaption });
        }
      }
      if (sceneCharPresent) {
        var charLook = '';
        try { charLook = String(await chatSettingAsync(charId, 'imagePrompt', '') || '').trim(); } catch (e) {}
        var charLookFallback = '';
        if (!charLook) {
          try {
            charLookFallback = appearanceSnippet(charObj && (charObj.imagePrompt || charObj.appearance || charObj.setting || charObj.desc || charObj.persona));
          } catch (e) {}
        }
        var charLookRaw = charLook || charLookFallback;
        var charCaption = appendGenderTag(charLookRaw, charGender);
        if (charGender) {
          var gLabel = charGender === 'male' ? '男性（male）' : '女性（female）';
          charCaption = '性别：' + gLabel + (charCaption ? ('；' + charCaption) : '');
        }
        if (charLook) {
          if (!charHasRef) lookParts.push(charName + '：' + charLook);
        }
        if (charCaption) {
          characters.push({ name: charName, isUser: false, prompt: charCaption });
        }
      }
    }
    var appearance = lookParts.join('\n');
    return { refs: refs, labels: labels, faceRef: singleRef, note: note, appearance: appearance, characters: characters, sceneOnly: sceneOnly, userPresent: userPresent, charPresent: charPresent };
  }
  // 有些模型不写 <think>，直接把英文思维链 / “Thinking: …” 当正文开头。
  // 这里把开头的推理段挪出来，避免流式或非流式时整段 CoT 漏进气泡。
  function extractLeadingReasoning(raw) {
    let s = String(raw || '');
    let moved = '';
    const pushMoved = function (v) {
      v = String(v || '').trim();
      if (!v) return;
      moved += (moved ? '\n\n' : '') + v;
    };
    const labelRe = /^\s*(?:#{1,6}\s*)?(?:\*\*)?(?:thinking(?:\s*process)?|reasoning|analysis|thoughts?|scratchpad|plan|let me (?:think|analy[sz]e)|i (?:need|should|will) to|we (?:need|should)|the user|first,|okay,|alright,|思考(?:过程)?|思维链|分析(?:过程)?|推理(?:过程)?)(?:\*\*)?\s*[:：]/i;
    for (let n = 0; n < 3; n++) {
      const m = s.match(labelRe);
      if (!m) break;
      const rest = s.slice(m[0].length);
      const blank = rest.search(/\r?\n\s*\r?\n/);
      if (blank >= 0) {
        pushMoved(rest.slice(0, blank));
        s = rest.slice(blank).replace(/^\s+/, '');
        continue;
      }
      const marker = rest.search(/\r?\n\s*(?:\[heart|\[plot|<heart|<plot|正文\s*[:：]?)/i);
      if (marker < 0) break;
      pushMoved(rest.slice(0, marker));
      s = rest.slice(marker).replace(/^\s+/, '');
    }
    // 开头连续几段“几乎全是英文 + 推理口吻”，后面才是中文正文：整段挪走。
    const blocks = s.split(/\r?\n\s*\r?\n/);
    if (blocks.length > 1) {
      let cut = 0;
      const picked = [];
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        const zh = (b.match(/[\u3400-\u9fff]/g) || []).length;
        const en = (b.match(/[A-Za-z]/g) || []).length;
        const reason = /(?:should|need|let me|we need|i need|the user|character|scene|analy[sz]|plan|reply|respond|first,|next,|then,|okay|alright|prompt|instruction|format|tag|unpack|system|constraint)/i.test(b);
        const metaHits = (b.match(/用户|角色|场景|设定|本轮|剧情|回应|回复|分析|判断|需要|应该/g) || []).length;
        const zhReason = zh > 8 && metaHits >= 3 && b.length <= 260
          && !/[“”「」『』"]/.test(b)
          && /(?:应该|需要|回应|回复|分析|判断|推进|用户|本轮)/.test(b);
        if (zh > 6) {
          if (zhReason) { picked.push(b); cut = i + 1; continue; }
          break;
        }
        // 模型偶尔会把分析写成「"""Unpacking hidden prompt tags"""」这种短标题，
        // 再在下一段开始英文分析。短标题本身没有 "analyze/need" 之类的词，
        // 旧逻辑会在第一段就 break，导致整段 CoT 漏进正文气泡。
        const metaLabel = en > 0 && b.length <= 120 &&
          /(?:prompt|instruction|constraint|format|tag|unpack|system|rule|thought|reason|analysis|thinking)/i.test(b);
        if (metaLabel) { picked.push(b); cut = i + 1; continue; }
        if (en > 40 && reason && en > zh * 3) { picked.push(b); cut = i + 1; continue; }
        break;
      }
      if (cut > 0) {
        pushMoved(picked.join('\n\n'));
        s = blocks.slice(cut).join('\n\n');
      }
    }
    // 有些模型会先写正文，又在后面补一大段英文/中文“分析、格式检查、prompt tags”，
    // 这会整段漏进气泡。从第一个明显的分析段落起，把它和后面的内容都移到 reasoning。
    try {
      const paras = s.split(/\r?\n\s*\r?\n/);
      for (let i = 1; i < paras.length; i++) {
        const p = paras[i].trim();
        if (!p) continue;
        const zh = (p.match(/[\u3400-\u9fff]/g) || []).length;
        const en = (p.match(/[A-Za-z]/g) || []).length;
        const metaStart = /^["'`“”]{0,3}\s*(?:unpacking|i am analy|i'm analy|i will analy|let me analy|analysis|reasoning|thinking|scratchpad|system prompt|prompt tags|formatting instructions|用户|系统提示|分析|思维链|格式要求)/i.test(p);
        const metaWords = /(?:prompt|instruction|constraint|format|tag|system|analy[sz]|reasoning|thinking|compliance|reconcile)/i.test(p)
          || /(?:提示词|系统|格式|标签|分析|思维链|约束|回复策略)/.test(p);
        if (metaStart && metaWords && (zh === 0 ? en > 20 : en > zh * 2)) {
          pushMoved(paras.slice(i).join('\n\n'));
          s = paras.slice(0, i).join('\n\n');
          break;
        }
      }
    } catch (e) {}
    return { text: s.trim(), reasoning: moved.trim() };
  }
  window.NanoFaceLock = { build: buildFaceLocks, note: faceLockNote, getRef: faceRefGet, setting: chatSettingAsync };
  window.NanoText = { extractLeadingReasoning: extractLeadingReasoning };

  // ============================================================
  // 生图提示词预设（正面 / 反面 / 画师串）
  // ------------------------------------------------------------
  // 之前只有 NAI 和生图室会读取 API 里的提示词预设，普通生图（私聊、群聊、
  // 朋友圈、INS、日程、旅途、自定义 App）经常只发画面描述，画风串和反面词全丢。
  // 这里做一份公共读取器，所有生图入口都能用同一套预设。
  // ============================================================
  function promptJoinValue(v) {
    if (Array.isArray(v)) return v.map(function (x) { return String(x == null ? '' : x).trim(); }).filter(Boolean).join(', ');
    return String(v == null ? '' : v).trim();
  }
  function readPromptPresetsLocal() {
    try {
      var raw = localStorage.getItem('nano_api_prompts');
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function readPromptPresets() {
    var local = readPromptPresetsLocal();
    return new Promise(function (resolve) {
      var done = false;
      function finish(v) { if (done) return; done = true; resolve(v || local || {}); }
      if (typeof indexedDB === 'undefined') { finish(local); return; }
      function openExisting() {
        try {
          // 不要用固定版本号创建库：其他模块（表情包等）也用 nano_api_db，
          // 这里只读；库不存在就让 onupgradeneeded 回滚，绝不建一个缺 store 的库。
          var req = indexedDB.open('nano_api_db');
          req.onupgradeneeded = function (e) { try { e.target.transaction.abort(); } catch (err) {} finish(local); };
          req.onerror = function () { finish(local); };
          req.onblocked = function () { finish(local); };
          req.onsuccess = function (e) {
            var db = e.target.result;
            try { db.onversionchange = function () { try { db.close(); } catch (err) {} }; } catch (err) {}
            try {
              if (!db.objectStoreNames.contains('api_data')) { try { db.close(); } catch (err) {} finish(local); return; }
              var g = db.transaction('api_data', 'readonly').objectStore('api_data').get('nano_api_prompts');
              g.onsuccess = function () { var v = g.result ? (g.result.value || g.result) : local; try { db.close(); } catch (err) {} finish(v); };
              g.onerror = function () { try { db.close(); } catch (err) {} finish(local); };
            } catch (err) { try { db.close(); } catch (e2) {} finish(local); }
          };
        } catch (e) { finish(local); }
      }
      try {
        if (indexedDB.databases) {
          indexedDB.databases().then(function (list) {
            var has = (list || []).some(function (d) { return d && d.name === 'nano_api_db'; });
            if (has) openExisting(); else finish(local);
          }).catch(openExisting);
        } else {
          openExisting();
        }
      } catch (e) { finish(local); }
    });
  }
  function augmentImagePrompt(prompt, opts) {
    opts = opts || {};
    return readPromptPresets().then(function (p) {
      var positive = promptJoinValue(p && p.positive);
      var negative = promptJoinValue(p && p.negative);
      var out = String(prompt == null ? '' : prompt).trim();
      if (positive && out.indexOf(positive) < 0) out = positive + (opts.separator || ', ') + out;
      // 绝不把反面词拼进正面提示词：很多模型会把“避免：”后面的英文 tag 当成正面内容，
      // 反而导致画面出现反面词里的元素。反面词只通过独立的 negative_prompt 参数传。
      return { prompt: out, positive: positive, negative: negative };
    }).catch(function () {
      return { prompt: String(prompt == null ? '' : prompt), positive: '', negative: '' };
    });
  }
  window.NanoImagePrompt = { read: readPromptPresets, augment: augmentImagePrompt, join: promptJoinValue };

  // 生图接口经常返回会过期的临时 URL。消息里如果只存这个 URL，过几天就会变成问号；
  // 所以在入库前尽量抓成 dataURL（直连 → wsrv 图片代理），失败才保留原地址。
  var imageCache = {};
  function blobToDataUrl(blob) {
    return new Promise(function (resolve) {
      try {
        var fr = new FileReader();
        fr.onload = function () { resolve(String(fr.result || '')); };
        fr.onerror = function () { resolve(''); };
        fr.readAsDataURL(blob);
      } catch (e) { resolve(''); }
    });
  }
  function fetchImageBlob(u, timeout) {
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () { if (!done) { done = true; resolve(null); } }, timeout || 10000);
      try {
        fetch(u, { mode: 'cors', cache: 'no-store', credentials: 'omit' }).then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.blob();
        }).then(function (b) {
          if (!b || !/^image\//i.test(b.type || '') || b.size > 8 * 1024 * 1024) throw new Error('bad image');
          if (done) return;
          done = true; clearTimeout(timer); resolve(b);
        }).catch(function () {
          if (done) return;
          done = true; clearTimeout(timer); resolve(null);
        });
      } catch (e) { if (!done) { done = true; clearTimeout(timer); resolve(null); } }
    });
  }
  // 国内直连 wsrv / 生图 CDN 经常被墙或不允许跨域，图片就永远转不成 base64，
  // 临时 URL 一过期就变成问号。走自己的 Worker 代理最稳：手机只要能连上 Worker，
  // 由 Worker 去取图（优先经过 wsrv 压缩）再回传，浏览器侧不存在 CORS 问题。
  function imageProxyBase() {
    try {
      var b = String(localStorage.getItem('nano_push_endpoint') || localStorage.getItem('nano_peek_url') || '').trim().replace(/\/+$/, '');
      if (b) return b.replace(/\/peek$/i, '');
    } catch (e) {}
    return 'https://nanopush.nano315.online';
  }
  function imageProxyToken() {
    try {
      var t = String(localStorage.getItem('nano_peek_token') || localStorage.getItem('nano_push_token') || '').trim();
      if (!t) {
        t = 'pk_' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
        localStorage.setItem('nano_peek_token', t);
        if (!localStorage.getItem('nano_peek_token_initial')) localStorage.setItem('nano_peek_token_initial', t);
      }
      return t;
    } catch (e) { return ''; }
  }
  // 统一把转存后的图片压到「够看又便宜」的尺寸：生图原图动辄 2~5MB，
  // 聊天消息和图库各存一份就会把 IndexedDB 配额撑爆，写入失败后整条消息/图片都会消失。
  function shrinkDataUrl(dataUrl, maxSide, quality) {
    return new Promise(function (resolve) {
      try {
        if (!/^data:image\//i.test(String(dataUrl || ''))) return resolve(dataUrl || '');
        var img = new Image();
        img.onload = function () {
          try {
            var w = img.naturalWidth || img.width || 0;
            var h = img.naturalHeight || img.height || 0;
            if (!w || !h) return resolve(dataUrl);
            var scale = Math.min(1, (maxSide || 1400) / Math.max(w, h));
            if (scale >= 0.999 && dataUrl.length < 700 * 1024) return resolve(dataUrl);
            var c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(w * scale));
            c.height = Math.max(1, Math.round(h * scale));
            var ctx = c.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, c.width, c.height);
            ctx.drawImage(img, 0, 0, c.width, c.height);
            var out = c.toDataURL('image/jpeg', quality || 0.85);
            resolve(out && out.length < dataUrl.length ? out : dataUrl);
          } catch (e) { resolve(dataUrl); }
        };
        img.onerror = function () { resolve(dataUrl); };
        img.src = dataUrl;
      } catch (e) { resolve(dataUrl || ''); }
    });
  }
  function imageToDataUrl(u) {
    u = String(u || '').trim();
    if (!u) return Promise.resolve('');
    if (/^data:image\//i.test(u)) return Promise.resolve(u);
    // 用户相机 / 本地选图常常是 blob: 临时地址，刷新就失效，先转成 base64。
    if (/^blob:/i.test(u)) {
      if (imageCache[u]) return imageCache[u];
      var bp = fetchImageBlob(u, 8000).then(function (b) {
        return b ? blobToDataUrl(b).then(function (d) { return shrinkDataUrl(d, 1400, 0.85); }) : '';
      }).catch(function () { return ''; });
      imageCache[u] = bp;
      bp.then(function (v) { if (!v) delete imageCache[u]; });
      return bp;
    }
    if (!/^https?:\/\//i.test(u)) return Promise.resolve('');
    if (imageCache[u]) return imageCache[u];
    var attempts = [u];
    var proxyBase = imageProxyBase();
    if (proxyBase) {
      attempts.push(proxyBase + '/img?url=' + encodeURIComponent(u) + '&token=' + encodeURIComponent(imageProxyToken()));
    }
    attempts.push(
      'https://wsrv.nl/?url=' + encodeURIComponent(u) + '&w=1400&output=jpg&q=85',
      'https://images.weserv.nl/?url=' + encodeURIComponent(u) + '&w=1400&output=jpg&q=85'
    );
    var p = (async function () {
      for (var i = 0; i < attempts.length; i++) {
        var blob = await fetchImageBlob(attempts[i], i === 0 ? 8000 : 10000);
        if (blob) {
          var data = await blobToDataUrl(blob);
          if (data) return await shrinkDataUrl(data, 1400, 0.85);
        }
      }
      return '';
    })();
    imageCache[u] = p;
    p.then(function (v) { if (!v) delete imageCache[u]; });
    return p;
  }
  window.NanoImageCache = { toDataUrl: imageToDataUrl, shrinkDataUrl: shrinkDataUrl };

  // ============================================================
  // 图片保存（线下 / 线上 / 朋友圈 / INS / 生图室共用）
  // ------------------------------------------------------------
  // iOS 的 navigator.share 必须在点击手势里「同步」调用，先 fetch 再 share 会丢失手势，
  // 于是退回到 <a download>，而 Safari 会跳到全屏图片页，用户以为 Nano 退出了。
  // 这里在打开大图时先预热 blob；点击保存时若是 data: 图片就直接同步转 File，
  // 若是网络图片则优先用已预热的缓存，保证系统半屏分享面板真的弹出来。
  // ============================================================
  var __saveImageCache = {};
  var __saveImagePending = {};
  function saveIsIOS() {
    try {
      return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    } catch (e) { return false; }
  }
  function saveMimeFromUrl(u) {
    var m = /^data:([^;,]+)/i.exec(String(u || ''));
    if (m) return m[1] || 'image/png';
    m = /\.(png|jpe?g|webp|gif|bmp)(?:[?#]|$)/i.exec(String(u || ''));
    if (m) return 'image/' + (m[1].toLowerCase() === 'jpg' ? 'jpeg' : m[1].toLowerCase());
    return 'image/png';
  }
  function saveExtFor(type) {
    var t = String(type || 'image/png').toLowerCase();
    if (t.indexOf('jpeg') > -1 || t.indexOf('jpg') > -1) return 'jpg';
    if (t.indexOf('webp') > -1) return 'webp';
    if (t.indexOf('gif') > -1) return 'gif';
    if (t.indexOf('bmp') > -1) return 'bmp';
    return 'png';
  }
  function saveDefaultName(type) {
    return 'nano-' + Date.now() + '.' + saveExtFor(type);
  }
  function saveMakeFile(blob, name, url) {
    var type = (blob && blob.type) || saveMimeFromUrl(url) || 'image/png';
    var fname = String(name || '').trim() || saveDefaultName(type);
    try { return new File([blob], fname, { type: type }); } catch (e) { return blob; }
  }
  function saveDataUrlToFile(dataUrl, name) {
    var u = String(dataUrl || '').trim();
    var m = /^data:([^;,]*)((?:;[^,]*)?),([\s\S]*)$/i.exec(u);
    if (!m) return null;
    var type = m[1] || 'image/png';
    var params = m[2] || '';
    var body = m[3] || '';
    try {
      var bytes;
      if (/;base64/i.test(params)) {
        var bin = atob(body);
        bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      } else {
        var dec = decodeURIComponent(body);
        bytes = new Uint8Array(dec.length);
        for (var j = 0; j < dec.length; j++) bytes[j] = dec.charCodeAt(j);
      }
      var blob = new Blob([bytes], { type: type });
      return saveMakeFile(blob, name, u);
    } catch (e) { return null; }
  }
  function saveShareFile(file) {
    try {
      if (!navigator.share) return Promise.resolve(false);
      if (navigator.canShare && !navigator.canShare({ files: [file] })) return Promise.resolve(false);
      return navigator.share({ files: [file] }).then(function () { return true; }, function (e) {
        return !!(e && e.name === 'AbortError');
      });
    } catch (e) { return Promise.resolve(false); }
  }
  function saveDownloadFile(file) {
    try {
      var u = URL.createObjectURL(file);
      var a = document.createElement('a');
      a.href = u;
      a.download = (file && file.name) || saveDefaultName(file && file.type);
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { try { URL.revokeObjectURL(u); } catch (e) {} }, 5000);
      return true;
    } catch (e) { return false; }
  }
  // 打开大图时调用：提前把图片抓成 File，点击保存时才能同步 share。
  function saveWarmImage(url, name) {
    var u = String(url || '').trim();
    if (!u) return Promise.resolve(null);
    if (__saveImageCache[u]) return Promise.resolve(__saveImageCache[u]);
    if (__saveImagePending[u]) return __saveImagePending[u];
    var fromData = saveDataUrlToFile(u, name);
    if (fromData) { __saveImageCache[u] = fromData; return Promise.resolve(fromData); }
    if (!/^https?:\/\//i.test(u) && !/^blob:/i.test(u)) return Promise.resolve(null);
    try {
      var pending = fetch(u, { mode: 'cors', cache: 'no-store', credentials: 'omit' }).then(function (r) {
        if (!r || !r.ok) throw new Error('HTTP ' + (r && r.status));
        return r.blob();
      }).then(function (blob) {
        if (!blob || !blob.size) throw new Error('empty');
        var file = saveMakeFile(blob, name, u);
        __saveImageCache[u] = file;
        return file;
      }).catch(function () { return null; });
      __saveImagePending[u] = pending;
      pending.then(function () { try { delete __saveImagePending[u]; } catch (e) {} });
      return pending;
    } catch (e) { return Promise.resolve(null); }
  }
  function saveImageBlobOrUrl(src, opts) {
    opts = opts || {};
    var isBlob = (typeof Blob !== 'undefined') && (src instanceof Blob);
    var name = String(opts.name || '').trim();
    function finish(file) {
      if (!file) return Promise.resolve(false);
      if (saveIsIOS()) {
        // 支持系统分享时只走半屏面板；分享失败也不再退回 <a download>，
        // 否则 Safari 会跳全屏图片页，看起来像退出了 Nano。
        if (navigator.share) return saveShareFile(file);
        return Promise.resolve(saveDownloadFile(file));
      }
      return Promise.resolve(saveDownloadFile(file));
    }
    if (isBlob) {
      var bfile = saveMakeFile(src, name, '');
      return finish(bfile);
    }
    var u = String(src || '').trim();
    if (!u) return Promise.resolve(false);
    // data: 图片可以同步转 File；缓存过的图片直接同步 share（必须发生在点击手势内）。
    var cached = __saveImageCache[u] || saveDataUrlToFile(u, name);
    if (cached) {
      if (name) { try { cached = saveMakeFile(cached, name, u); } catch (e) {} }
      return finish(cached);
    }
    return saveWarmImage(u, name).then(finish);
  }
  window.NanoSaveImage = {
    isIOS: saveIsIOS,
    warm: saveWarmImage,
    save: saveImageBlobOrUrl,
    blob: function (blob, name) { return saveImageBlobOrUrl(blob, { name: name }); }
  };

  // 全局 API 日志：设置页「后台日志」读取。异步加载，不阻塞首屏。
  try {
    if (!window.NanoApiLogs) {
      var logScript = document.createElement('script');
      logScript.src = root + 'js/api-logs.js?v=20261218a';
      logScript.async = false;
      (document.head || document.documentElement).appendChild(logScript);
    }
  } catch (e) {}

  function enabled() {
    try {
      var v = localStorage.getItem('nano_top_inset_enabled');
      if (v === '1') return true;
      if (v === '0') return false;
    } catch (e) {}
    try { return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || ''); } catch (e) { return false; }
  }

  function standalone() {
    try {
      var w = window;
      try {
        if (window.parent && window.parent !== window && window.parent.navigator) w = window.parent;
      } catch (e) {}
      if (w.navigator && w.navigator.standalone === true) return true;
      if (w.matchMedia && (w.matchMedia('(display-mode: standalone)').matches ||
          w.matchMedia('(display-mode: fullscreen)').matches ||
          w.matchMedia('(display-mode: minimal-ui)').matches)) return true;
    } catch (e) {}
    return false;
  }

  function insets() {
    var top = 0, bottom = 0;
    try {
      var probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;visibility:hidden;' +
        'padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);';
      document.body.appendChild(probe);
      var cs = getComputedStyle(probe);
      top = parseFloat(cs.paddingTop) || 0;
      bottom = parseFloat(cs.paddingBottom) || 0;
      probe.parentNode.removeChild(probe);
    } catch (e) {}

    var custom = NaN;
    try { custom = parseFloat(localStorage.getItem('nano_top_inset')); } catch (e) {}

    var nativeTop = window.__NANO_NATIVE_TOP_INSET__;
    var nativeBottom = window.__NANO_NATIVE_BOTTOM_INSET__;
    // 只有 APK / 已安装的全屏 PWA 才需要顶部安全区；普通浏览器和内嵌 WebView
    // 的页面本来就在浏览器顶栏下面，再读 env 会在进入功能页时把顶栏压下去一大截。
    var isStandalone = standalone();
    if (isFinite(nativeTop) && nativeTop >= 0) top = nativeTop;
    else if (!isStandalone) top = 0;
    else if (enabled() && isFinite(custom) && custom >= 0) top = custom;
    else if (top > 0) top = Math.min(top, 54);
    else if (enabled() && /iPhone|iPad|iPod/i.test(navigator.userAgent || '')) top = 48;
    else top = 0;   // 安卓全屏 PWA 状态栏隐藏，不再兜底 40
    if (isFinite(nativeBottom) && nativeBottom >= 0) bottom = nativeBottom;

    return { top: Math.round(top), bottom: Math.round(bottom) };
  }

  function apply() {
    try {
      var de = document.documentElement;
      // 内嵌在宿主壳里的页面：宿主已经按 PWA / APK / 普通浏览器算好并注入了安全区像素值，
      // iframe 里的 env() 往往会误报（例如普通浏览器里仍返回刘海高度），这里不要覆盖宿主的值。
      if (window.parent && window.parent !== window) {
        try {
          if (de.style.getPropertyValue('--safe-top')) return;
        } catch (e) {}
      }
      var v = insets();
      de.style.setProperty('--safe-top', v.top + 'px');
      de.style.setProperty('--safe-t', v.top + 'px');
      de.style.setProperty('--safe-inset-top', v.top + 'px');
      de.style.setProperty('--safe-bottom', v.bottom + 'px');
      de.style.setProperty('--safe-b', v.bottom + 'px');
      de.style.setProperty('--nano-safe-bottom', v.bottom + 'px');
    } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', apply, { once: true });
  } else {
    apply();
  }
  window.addEventListener('pageshow', apply);
  window.addEventListener('resize', apply);
  window.addEventListener('orientationchange', apply);
  try { if (window.visualViewport) window.visualViewport.addEventListener('resize', apply); } catch (e) {}

  // 通知宿主页面「这一帧已经可以显示」，用来尽早收起「正在打开…」。
  // nano-runtime 是每个子页面最早加载的脚本，不用等其它重脚本全部执行完。
  function notifyFrameReady() {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'nanoFrameReady' }, '*');
      }
    } catch (e) {}
  }
  if (document.readyState === 'complete') notifyFrameReady();
  else {
    document.addEventListener('DOMContentLoaded', notifyFrameReady, { once: true });
    window.addEventListener('load', notifyFrameReady, { once: true });
  }
})();

/* ============================================================
   Nano 网站图标：默认使用 icons/icon-bunny-192.png / icon-bunny-512.png，
   可在设置里切换甜甜圈/小兔子或上传替换；用于网站图标、网页通知等，不影响桌面 App（小助手）图标。
   ============================================================ */
(function () {
  'use strict';
  var KEY = 'nano_app_icon_v1';
  var root = '';
  try { root = String(window.NANO_ROOT || new URL('../', (document.currentScript && document.currentScript.src) || location.href).href); } catch (e) { root = window.NANO_ROOT || './'; }
  if (root && root.slice(-1) !== '/') root += '/';
  var PRESETS = [
    { id: 'bunny', name: '小兔子', desc: '新版图标（默认）', file192: 'icons/icon-bunny-192.png', file512: 'icons/icon-bunny-512.png' },
    { id: 'donut', name: '甜甜圈', desc: '之前的经典图标', file192: 'icons/icon-donut-192.png', file512: 'icons/icon-donut-512.png' }
  ];
  function read() {
    try { return String(localStorage.getItem(KEY) || ''); } catch (e) { return ''; }
  }
  function isCustomValue(v) {
    return /^(data:image\/|blob:|https?:)/i.test(String(v || ''));
  }
  function getPresetId() {
    var v = read();
    if (!v || isCustomValue(v) || v === 'custom') return 'bunny';
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === v) return v;
    return 'bunny';
  }
  function presetById(id) {
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) return PRESETS[i];
    return PRESETS[0];
  }
  function defaultUrl(size) {
    return root + presetById('bunny')[Number(size) >= 512 ? 'file512' : 'file192'];
  }
  function resolveUrl(size) {
    var v = read();
    if (isCustomValue(v)) return v;
    var p = presetById(getPresetId());
    return root + p[Number(size) >= 512 ? 'file512' : 'file192'];
  }
  function apply(doc) {
    doc = doc || document;
    if (!doc) return;
    var u192 = resolveUrl(192);
    var u512 = resolveUrl(512);
    try {
      var links = doc.querySelectorAll('link[rel~="icon"],link[rel="apple-touch-icon"]');
      if (links.length) {
        Array.prototype.forEach.call(links, function (link) {
          var rel = String(link.getAttribute('rel') || '').toLowerCase();
          if (rel === 'apple-touch-icon' && /512/.test(String(link.getAttribute('sizes') || ''))) {
            link.setAttribute('href', u512);
          } else {
            link.setAttribute('href', u192);
          }
        });
      } else if (doc.head) {
        var icon = doc.createElement('link');
        icon.rel = 'icon';
        icon.href = u192;
        doc.head.appendChild(icon);
      }
      Array.prototype.forEach.call(doc.querySelectorAll('img[data-nano-app-icon]'), function (img) {
        img.setAttribute('src', u192);
      });
    } catch (e) {}
  }
  function notify() {
    try { window.dispatchEvent(new CustomEvent('nano-app-icon-changed')); } catch (e) {}
  }
  function resizeFile(file, size) {
    size = Math.max(64, parseInt(size, 10) || 256);
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('读取失败')); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('图片无法解析')); };
        img.onload = function () {
          try {
            var w = img.naturalWidth || img.width || 1;
            var h = img.naturalHeight || img.height || 1;
            var side = Math.min(w, h);
            var sx = (w - side) / 2, sy = (h - side) / 2;
            var canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            var ctx = canvas.getContext('2d');
            ctx.imageSmoothingEnabled = true;
            try { ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size); }
            catch (e) { ctx.drawImage(img, 0, 0, size, size); }
            resolve(canvas.toDataURL('image/png'));
          } catch (e) { reject(e); }
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  var api = {
    key: KEY,
    root: root,
    presets: PRESETS,
    get: read,
    getUrl: resolveUrl,
    defaultUrl: defaultUrl,
    getPreset: getPresetId,
    isCustom: function () { return isCustomValue(read()); },
    isPreset: function (id) { return getPresetId() === id && !api.isCustom(); },
    apply: apply,
    setPreset: function (id) {
      var p = presetById(id);
      try { localStorage.setItem(KEY, String(p.id)); } catch (e) { return false; }
      apply();
      notify();
      return true;
    },
    save: function (dataUrl) {
      if (!dataUrl) return api.reset();
      try { localStorage.setItem(KEY, String(dataUrl)); } catch (e) { return false; }
      apply();
      notify();
      return true;
    },
    reset: function () {
      api.setPreset('bunny');
      return true;
    },
    resizeFile: resizeFile
  };
  window.NanoAppIcon = api;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { apply(); }, { once: true });
  } else {
    apply();
  }
  window.addEventListener('pageshow', function () { apply(); });
  window.addEventListener('storage', function (e) {
    if (e && e.key === KEY) {
      apply();
      notify();
    }
  });
})();
