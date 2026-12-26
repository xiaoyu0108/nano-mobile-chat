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

  // ===== 心声美化（按角色覆盖） =====
  function scopeScope(scope, chatId) {
    return String(scope || 'online') + ':' + String(chatId || '');
  }
  function heartRecords() { var o = readMap(HEART_KEY); return o && typeof o === 'object' ? o : {}; }
  function heartGet(scope, chatId) {
    var map = heartRecords();
    var k1 = scopeScope(scope, chatId);
    if (map[k1]) return map[k1];
    // 旧键只用于心声；不能串到线上/线下美化，否则会把其他局部配置误当成美化覆盖
    if (String(scope || '') === 'heart' && chatId) {
      var legacyKey = 'char:' + String(chatId);
      if (map[legacyKey]) return map[legacyKey];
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
    var map = heartRecords();
    var key = scopeScope(scope, chatId);
    if (!preset || (!preset.id && !preset.css)) {
      delete map[key];
      if (String(scope || '') === 'heart' && chatId) delete map['char:' + String(chatId)];
      if (!writeMap(HEART_KEY, map)) return false;
      try { window.dispatchEvent(new CustomEvent('nano-char-heart-updated', { detail: { scope: scope, chatId: chatId } })); } catch (e) {}
      return null;
    }
    var rec = { id: String(preset.id || ''), name: String(preset.name || ''), css: String(preset.css || ''), updatedAt: Date.now() };
    map[key] = rec;
    if (!writeMap(HEART_KEY, map)) return false;
    try { window.dispatchEvent(new CustomEvent('nano-char-heart-updated', { detail: { scope: scope, chatId: chatId, preset: rec } })); } catch (e) {}
    return rec;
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
})();
