// nano-character-prefs.js — 角色网名 + 角色专属心声美化预设
(function () {
  'use strict';
  var NICK_KEY = 'nano_char_nicknames_v1';
  var HEART_KEY = 'nano_char_heart_overrides_v1';

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function readMap(key) {
    try { var o = JSON.parse(lsGet(key) || '{}'); return o && typeof o === 'object' ? o : {}; }
    catch (e) { return {}; }
  }
  function writeMap(key, map) { return lsSet(key, JSON.stringify(map || {})); }
  function cleanNick(v) { return String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').trim().slice(0, 24); }

  // ===== 网名 =====
  function normKeys(ident) {
    var out = [];
    if (ident && typeof ident === 'object') {
      if (ident.id) out.push('id:' + String(ident.id));
      if (ident.name) out.push('name:' + String(ident.name));
      if (ident.charName) out.push('name:' + String(ident.charName));
    } else if (ident) {
      out.push('id:' + String(ident));
      out.push('name:' + String(ident));
    }
    return out;
  }
  function getNickname(ident) {
    var map = readMap(NICK_KEY);
    var keys = normKeys(ident);
    for (var i = 0; i < keys.length; i++) {
      if (map[keys[i]]) return String(map[keys[i]]);
    }
    if (ident && typeof ident === 'object' && ident.nickname) return String(ident.nickname);
    return '';
  }
  function displayName(ident) {
    var nick = getNickname(ident);
    if (nick) return nick;
    if (ident && typeof ident === 'object') return String(ident.name || ident.remark || '');
    return String(ident || '');
  }
  function setNickname(ident, nickname, opts) {
    opts = opts || {};
    var nick = cleanNick(nickname);
    var map = readMap(NICK_KEY);
    var idKey = '', nameKey = '';
    if (ident && typeof ident === 'object') {
      if (ident.id) idKey = 'id:' + String(ident.id);
      if (ident.name) nameKey = 'name:' + String(ident.name);
    } else if (ident) {
      idKey = 'id:' + String(ident);
      nameKey = 'name:' + String(ident);
    }
    if (idKey) { if (nick) map[idKey] = nick; else delete map[idKey]; }
    if (nameKey) { if (nick) map[nameKey] = nick; else delete map[nameKey]; }
    writeMap(NICK_KEY, map);
    // 同步写回角色库记录的 nickname 字段（供刷新后 / 其它读取角色库的页面使用）
    try {
      var dbId = '';
      if (ident && typeof ident === 'object') dbId = String(ident.id || '');
      else if (/^c[0-9a-z_]/i.test(String(ident || ''))) dbId = String(ident);
      if (dbId && window.indexedDB) {
        var req = indexedDB.open('nano_characters_db', 1);
        req.onupgradeneeded = function () { try { if (!req.result.objectStoreNames.contains('characters')) req.result.createObjectStore('characters', { keyPath: 'id' }); } catch (e) {} };
        req.onsuccess = function () {
          try {
            var db = req.result;
            var tx = db.transaction('characters', 'readwrite');
            var st = tx.objectStore('characters');
            var g = st.get(dbId);
            g.onsuccess = function () {
              var rec = g.result;
              if (rec) { rec.nickname = nick; try { st.put(rec); } catch (e) {} }
            };
          } catch (e) {}
        };
        req.onerror = function () {};
      }
    } catch (e) {}
    try { window.dispatchEvent(new CustomEvent('nano-nickname-updated', { detail: { ident: ident, nickname: nick } })); } catch (e) {}
    return nick;
  }
  function aliasNickname(obj) {
    var keys = normKeys(obj);
    var map = readMap(NICK_KEY);
    for (var i = 0; i < keys.length; i++) if (map[keys[i]]) return String(map[keys[i]]);
    return '';
  }
  function stripAndApply(text, charId, charName) {
    var out = String(text == null ? '' : text);
    var last = '';
    out = out.replace(/[\[【]\s*(?:网名|昵称|nickname|改名|改网名)\s*[:：]\s*([^\]】\n]{1,24})\s*[\]】]/gi, function (m, v) {
      var nn = cleanNick(v);
      if (nn) last = nn;
      return '';
    });
    if (last) {
      setNickname({ id: charId || '', name: charName || '' }, last);
      try { if (window.showToast) showToast((charName || '角色') + ' 把网名改成了「' + last + '」'); } catch (e) {}
    }
    return out;
  }
  function nicknamePrompt(charName, currentNickname) {
    var cur = currentNickname || charName || '角色';
    return '【你的网名（线上社交平台通用）】\n你现在的网名是「' + cur + '」。你可以自主修改自己的网名：当你想换网名、或用户要求你改名时，在回复中单独一行输出 [网名:新网名]（只写新网名，≤12字；只想改社交平台网名时也可以）。系统会自动更新你在 Ins / Halo / 朋友圈等社交平台使用的网名，并把它作为你之后的网名。不要频繁无故改名。';
  }

  // ===== 心声/线上/线下美化（按角色覆盖） =====
  // 覆盖记录可能包含整份美化 CSS（体积大），localStorage 容易写满导致“选了没反应”。
  // 现在以 IndexedDB（NanoCharPrefsDB / overrides）为准，localStorage 仅作为同步缓存；
  // 页面启动时异步水合缓存，通知各页面重新套用。
  var OVERRIDE_DB = 'NanoCharPrefsDB';
  var OVERRIDE_STORE = 'overrides';
  var _overrideCache = null;

  function scopeScope(scope, chatId) {
    return String(scope || 'online') + ':' + String(chatId || '');
  }
  function normOverride(rec) {
    if (!rec) return null;
    if (typeof rec === 'string') return { id: '', name: '', css: rec, updatedAt: 0, deleted: false };
    if (typeof rec !== 'object') return null;
    return {
      id: String(rec.id || ''),
      name: String(rec.name || ''),
      css: String(rec.css || ''),
      updatedAt: Number(rec.updatedAt) || 0,
      deleted: !!rec.deleted
    };
  }
  function readLegacyRecords() {
    var map = readMap(HEART_KEY);
    var out = {};
    Object.keys(map || {}).forEach(function (k) {
      var r = normOverride(map[k]);
      if (r && !r.deleted) out[k] = r;
    });
    return out;
  }
  function overrideCache() {
    if (!_overrideCache) _overrideCache = readLegacyRecords();
    return _overrideCache;
  }
  function openOverrideDB() {
    return new Promise(function (resolve) {
      try {
        if (!window.indexedDB) { resolve(null); return; }
        var req = indexedDB.open(OVERRIDE_DB, 1);
        req.onupgradeneeded = function (e) {
          try {
            var d = e.target.result;
            if (!d.objectStoreNames.contains(OVERRIDE_STORE)) d.createObjectStore(OVERRIDE_STORE, { keyPath: 'key' });
          } catch (err) {}
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { resolve(null); };
        req.onblocked = function () { resolve(null); };
      } catch (e) { resolve(null); }
    });
  }
  function idbAllOverrides() {
    return openOverrideDB().then(function (db) {
      if (!db) return {};
      return new Promise(function (resolve) {
        var out = {};
        try {
          var r = db.transaction(OVERRIDE_STORE, 'readonly').objectStore(OVERRIDE_STORE).getAll();
          r.onsuccess = function () {
            (Array.isArray(r.result) ? r.result : []).forEach(function (rec) {
              if (!rec || !rec.key) return;
              var n = normOverride(rec);
              if (n) out[rec.key] = n;
            });
            try { db.close(); } catch (e) {}
            resolve(out);
          };
          r.onerror = function () { try { db.close(); } catch (e) {} resolve({}); };
        } catch (e) { try { db.close(); } catch (e2) {} resolve({}); }
      });
    });
  }
  function idbPutOverride(key, rec) {
    return openOverrideDB().then(function (db) {
      if (!db) return false;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(OVERRIDE_STORE, 'readwrite');
          tx.objectStore(OVERRIDE_STORE).put(Object.assign({ key: key }, rec));
          tx.oncomplete = function () { try { db.close(); } catch (e) {} resolve(true); };
          tx.onerror = function () { try { db.close(); } catch (e) {} resolve(false); };
          tx.onabort = function () { try { db.close(); } catch (e) {} resolve(false); };
        } catch (e) { try { db.close(); } catch (e2) {} resolve(false); }
      });
    });
  }
  function idbPutManyOverrides(list) {
    return openOverrideDB().then(function (db) {
      if (!db || !list || !list.length) return false;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(OVERRIDE_STORE, 'readwrite');
          var st = tx.objectStore(OVERRIDE_STORE);
          list.forEach(function (item) { try { st.put(item); } catch (e) {} });
          tx.oncomplete = function () { try { db.close(); } catch (e) {} resolve(true); };
          tx.onerror = function () { try { db.close(); } catch (e) {} resolve(false); };
          tx.onabort = function () { try { db.close(); } catch (e) {} resolve(false); };
        } catch (e) { try { db.close(); } catch (e2) {} resolve(false); }
      });
    });
  }
  function syncCacheToLocalStorage() {
    var cache = overrideCache();
    var clean = {};
    Object.keys(cache).forEach(function (k) {
      var r = cache[k];
      if (!r || r.deleted) return;
      clean[k] = { id: r.id, name: r.name, css: r.css, updatedAt: r.updatedAt || 0 };
    });
    if (writeMap(HEART_KEY, clean)) return true;
    // 本地存储已满：清掉旧缓存，后续统一由 IndexedDB 读取，避免旧数据盖住新配置
    try { localStorage.removeItem(HEART_KEY); } catch (e) {}
    return false;
  }
  function heartRefresh() {
    var prevSig = JSON.stringify(overrideCache());
    return idbAllOverrides().then(function (idbMap) {
      var lsMap = readLegacyRecords();
      var merged = {};
      var allKeys = {};
      Object.keys(lsMap).forEach(function (k) { allKeys[k] = 1; });
      Object.keys(idbMap).forEach(function (k) { allKeys[k] = 1; });
      Object.keys(allKeys).forEach(function (k) {
        var a = lsMap[k] || null;
        var b = idbMap[k] || null;
        var pick;
        if (!a) pick = b;
        else if (!b) pick = a;
        else pick = (b.updatedAt || 0) >= (a.updatedAt || 0) ? b : a;
        if (pick && !pick.deleted) merged[k] = pick;
      });
      _overrideCache = merged;
      // 把 localStorage 里的旧记录 / 更新记录补写进 IDB
      var backfill = [];
      Object.keys(merged).forEach(function (k) {
        var r = merged[k];
        var idbRec = idbMap[k];
        if (!idbRec || (r.updatedAt || 0) > (idbRec.updatedAt || 0) || idbRec.deleted) {
          backfill.push({ key: k, id: r.id, name: r.name, css: r.css, updatedAt: r.updatedAt || 0, deleted: false });
        }
      });
      if (backfill.length) idbPutManyOverrides(backfill);
      syncCacheToLocalStorage();
      if (JSON.stringify(merged) !== prevSig) {
        try { window.dispatchEvent(new CustomEvent('nano-char-heart-updated', { detail: { refresh: true } })); } catch (e) {}
      }
      return merged;
    });
  }
  function heartGet(scope, chatId) {
    var cache = overrideCache();
    var k1 = scopeScope(scope, chatId);
    if (cache[k1]) return cache[k1];
    // 旧键只用于心声；不能串到线上/线下美化，否则会把其他局部配置误当成美化覆盖
    if (String(scope || '') === 'heart' && chatId) {
      var legacyKey = 'char:' + String(chatId);
      if (cache[legacyKey]) return cache[legacyKey];
    }
    return null;
  }
  function heartGetCss(scope, chatId) {
    var hit = heartGet(scope, chatId);
    if (!hit) return null;
    if (typeof hit === 'string') return hit;
    return hit.css != null ? String(hit.css) : null;
  }
  function heartSet(scope, chatId, preset) {
    return new Promise(function (resolve) {
      var cache = overrideCache();
      var key = scopeScope(scope, chatId);
      var isClear = !preset || (!preset.id && !preset.css);
      var now = Date.now();
      var rec = null;
      var tomb = { id: '', name: '', css: '', deleted: true, updatedAt: now };
      if (isClear) {
        delete cache[key];
        if (String(scope || '') === 'heart' && chatId) delete cache['char:' + String(chatId)];
      } else {
        rec = { id: String(preset.id || ''), name: String(preset.name || ''), css: String(preset.css || ''), updatedAt: now, deleted: false };
        cache[key] = rec;
      }
      var lsOk = syncCacheToLocalStorage();
      var idbWork = idbPutOverride(key, isClear ? tomb : rec);
      if (isClear && String(scope || '') === 'heart' && chatId) {
        idbWork = Promise.all([idbWork, idbPutOverride('char:' + String(chatId), tomb)]).then(function (arr) { return arr[0] && arr[1]; });
      }
      idbWork.then(function (idbOk) {
        try { window.dispatchEvent(new CustomEvent('nano-char-heart-updated', { detail: { scope: scope, chatId: chatId, preset: rec, refresh: true } })); } catch (e) {}
        resolve((lsOk || idbOk) ? (isClear ? null : rec) : false);
      }).catch(function () {
        try { window.dispatchEvent(new CustomEvent('nano-char-heart-updated', { detail: { scope: scope, chatId: chatId, preset: rec, refresh: true } })); } catch (e) {}
        resolve(lsOk ? (isClear ? null : rec) : false);
      });
    });
  }
  function heartList() {
    return new Promise(function (resolve) {
      try {
        var req = indexedDB.open('NanoVoiceDB', 1);
        req.onupgradeneeded = function () { try { if (!req.result.objectStoreNames.contains('templates')) req.result.createObjectStore('templates', { keyPath: 'id' }); } catch (e) {} };
        req.onsuccess = function () {
          try {
            var db = req.result;
            var r = db.transaction('templates', 'readonly').objectStore('templates').getAll();
            r.onsuccess = function () { resolve(Array.isArray(r.result) ? r.result : []); };
            r.onerror = function () { resolve([]); };
          } catch (e) { resolve([]); }
        };
        req.onerror = function () { resolve([]); };
      } catch (e) { resolve([]); }
    });
  }

  function transformHeartCssForOffline(css) {
    var s = String(css || '');
    if (!s) return '';
    // 心声美化预设主要是给线上弹窗写的；线下心声状态栏做一次选择器映射，尽量复用同一套美化。
    return s
      .replace(/\.nano-voice-layer\b/g, 'body')
      .replace(/\.nano-voice-modal\b/g, '.nano-status[data-status="心声"]')
      .replace(/\.iv-thought\b/g, '.nano-status-body')
      .replace(/\.iv-subject-text\b/g, '.nano-status-body')
      .replace(/\.iv-name\b/g, '.nano-status-title')
      .replace(/\.iv-header\b/g, '.nano-status-head');
  }

  window.NanoCharPrefs = {
    nicknameGet: getNickname,
    displayName: displayName,
    nicknameSet: setNickname,
    nicknameExtract: stripAndApply,
    nicknamePrompt: nicknamePrompt,
    heartGet: heartGet,
    heartGetCss: heartGetCss,
    heartSet: heartSet,
    heartRefresh: heartRefresh,
    heartList: heartList,
    transformHeartCssForOffline: transformHeartCssForOffline
  };
  window.NanoNickname = {
    get: getNickname,
    displayName: displayName,
    set: setNickname,
    extractAndApply: stripAndApply,
    promptBlock: nicknamePrompt
  };
  try { heartRefresh(); } catch (e) {}
})();
