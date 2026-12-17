// chat-alts.js — 聊天小号（当前用户人设 Mask 的马甲）
// 小号归属当前 mask，不跨人设共享；角色不知道小号是大号本人。
(function () {
  'use strict';
  if (window.NanoChatAlts) return;
  var KEY = 'nano_chat_alt_accounts_v1';

  function readHome() {
    var keys = ['nano_mask_data', 'nano_home_data', 'peach_home_data'];
    for (var i = 0; i < keys.length; i++) {
      try {
        var raw = localStorage.getItem(keys[i]);
        if (!raw) continue;
        var d = JSON.parse(raw);
        if (d && Array.isArray(d.masks)) return d;
      } catch (e) {}
    }
    return null;
  }
  function owner() {
    try {
      var h = readHome();
      if (h && h.currentMaskId != null) return String(h.currentMaskId);
      if (h && h.masks && h.masks.length && h.masks[0] && h.masks[0].id != null) return String(h.masks[0].id);
    } catch (e) {}
    return 'default';
  }
  function emptyStore() { return { accounts: {}, active: {} }; }
  function readAll() {
    try {
      var o = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (o && typeof o === 'object') {
        if (!o.accounts || typeof o.accounts !== 'object') o.accounts = {};
        if (!o.active || typeof o.active !== 'object') o.active = {};
        return o;
      }
    } catch (e) {}
    return emptyStore();
  }
  function writeAll(d) {
    try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) {}
    try { window.dispatchEvent(new CustomEvent('nano-chat-alts-updated')); } catch (e) {}
  }
  function clean(acc) {
    acc = acc || {};
    return {
      id: String(acc.id || '').trim(),
      name: String(acc.name || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 20),
      gender: String(acc.gender || '').trim().slice(0, 10),
      setting: String(acc.setting || '').trim().slice(0, 2000),
      avatar: typeof acc.avatar === 'string' ? acc.avatar.slice(0, 400000) : '',
      wechat: String(acc.wechat || '').trim().slice(0, 40),
      createdAt: Number(acc.createdAt) || Date.now()
    };
  }
  function list(ownerId) {
    var d = readAll();
    var o = String(ownerId != null ? ownerId : owner());
    var arr = d.accounts[o];
    return Array.isArray(arr) ? arr.map(clean) : [];
  }
  function activeId(ownerId) {
    var d = readAll();
    var o = String(ownerId != null ? ownerId : owner());
    var id = String(d.active[o] || '');
    if (!id) return '';
    return list(o).some(function (a) { return a.id === id; }) ? id : '';
  }
  function setActive(id, ownerId) {
    var d = readAll();
    var o = String(ownerId != null ? ownerId : owner());
    var nid = String(id || '');
    if (nid && !(d.accounts[o] || []).some(function (a) { return a && String(a.id) === nid; })) nid = '';
    if (nid) d.active[o] = nid; else delete d.active[o];
    writeAll(d);
    return nid;
  }
  function get(id, ownerId) {
    if (!id) return null;
    var arr = list(ownerId);
    for (var i = 0; i < arr.length; i++) if (String(arr[i].id) === String(id)) return arr[i];
    return null;
  }
  function resolve(id) {
    if (!id) return null;
    var a = get(id);
    if (!a) {
      // 兜底：如果当前人设 id 读取不一致，跨 owner 查找同一个小号，保证小号会话不会掉回大号身份
      try {
        var d = readAll();
        var owners = Object.keys(d.accounts || {});
        for (var i = 0; i < owners.length && !a; i++) {
          var arr = d.accounts[owners[i]];
          if (!Array.isArray(arr)) continue;
          for (var j = 0; j < arr.length; j++) {
            if (arr[j] && String(arr[j].id) === String(id)) { a = clean(arr[j]); break; }
          }
        }
      } catch (e) {}
    }
    if (!a) return null;
    return Object.assign({}, a, { owner: owner() });
  }
  function save(acc) {
    var d = readAll();
    var o = owner();
    if (!Array.isArray(d.accounts[o])) d.accounts[o] = [];
    var rec = clean(acc);
    if (!rec.id) rec.id = 'ualt_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    if (!rec.name) return null;
    var idx = d.accounts[o].findIndex(function (x) { return x && String(x.id) === rec.id; });
    if (idx >= 0) {
      var old = clean(d.accounts[o][idx]);
      rec.createdAt = old.createdAt || rec.createdAt;
      d.accounts[o][idx] = rec;
    } else {
      d.accounts[o].push(rec);
    }
    writeAll(d);
    return rec;
  }
  function remove(id) {
    var d = readAll();
    var o = owner();
    if (!Array.isArray(d.accounts[o])) return;
    d.accounts[o] = d.accounts[o].filter(function (x) { return !x || String(x.id) !== String(id); });
    if (String(d.active[o] || '') === String(id)) delete d.active[o];
    writeAll(d);
  }

  // ---- 小号会话记录（每个小号聊过哪些角色，方便再次进入） ----
  var THREAD_KEY = 'nano_chat_alt_threads_v1';
  function readThreads() {
    try {
      var o = JSON.parse(localStorage.getItem(THREAD_KEY) || 'null');
      if (o && typeof o === 'object') return o;
    } catch (e) {}
    return {};
  }
  function writeThreads(o) {
    try { localStorage.setItem(THREAD_KEY, JSON.stringify(o)); } catch (e) {}
  }
  function recordThread(altId, charRec) {
    if (!altId || !charRec || !charRec.id) return;
    var o = owner();
    var all = readThreads();
    if (!all[o]) all[o] = {};
    if (!Array.isArray(all[o][altId])) all[o][altId] = [];
    var arr = all[o][altId];
    var id = String(charRec.id);
    arr = arr.filter(function (x) { return x && String(x.charId) !== id; });
    arr.unshift({
      charId: id,
      name: charRec.name || '',
      avatar: charRec.avatar || '',
      ts: Date.now()
    });
    all[o][altId] = arr.slice(0, 30);
    writeThreads(all);
    try { window.dispatchEvent(new CustomEvent('nano-chat-alts-updated')); } catch (e) {}
  }
  function listThreads(altId) {
    var all = readThreads();
    var o = owner();
    var arr = all[o] && Array.isArray(all[o][altId]) ? all[o][altId] : [];
    return arr.map(function (x) { return Object.assign({}, x); });
  }

  // 角色记忆库写入：角色只记得「有个叫 XX 的陌生人加了我」，不知道这是用户的小号
  function recordAltMet(altId, charRec) {
    try {
      var alt = get(altId);
      if (!alt || !charRec || !charRec.id) return;
      var charId = String(charRec.id);
      var altName = String(alt.name || '陌生人');
      var content = '有一个叫「' + altName + '」的陌生人通过搜索微信号加了' + '我，我通过了TA的好友申请。' + (alt.setting ? ('TA看起来' + String(alt.setting).slice(0, 120)) : '');
      var item = {
        id: 'mem_altmet_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        type: '重要事件',
        content: content,
        importance: 4,
        embedding: null,
        hasVector: false,
        ts: Date.now(),
        date: new Date().toISOString(),
        relatedChar: charRec.name || '',
        chatId: charId,
        counterpart: altName,
        source: 'meet_alt'
      };
      if (!window.indexedDB || !window.NanoMemLink) {
        return;
      }
      Promise.resolve(window.NanoMemLink.append(charId, [item])).catch(function () {});
    } catch (e) {}
  }

  window.NanoChatAlts = {
    owner: owner,
    list: list,
    activeId: activeId,
    setActive: setActive,
    get: get,
    resolve: resolve,
    save: save,
    remove: remove,
    recordThread: recordThread,
    listThreads: listThreads,
    recordAltMet: recordAltMet
  };
})();
