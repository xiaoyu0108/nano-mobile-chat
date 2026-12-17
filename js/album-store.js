// ============================================================
// album-store.js — 角色相册共享存储（聊天页 / 相册页共用）
// 照片、实况、视频都存 IndexedDB；聊天时按角色范围 + 描述挑选。
// ============================================================
(function () {
  'use strict';
  if (window.NanoAlbumStore) return;

  const DB_NAME = 'nano_album_db';
  const DB_VER = 1;
  const STORE = 'items';

  function openDb() {
    return new Promise(function (resolve, reject) {
      try {
        // 不锁死版本号：避免其它页面升级过数据库后这里打不开、删除/保存全部失败。
        const req = indexedDB.open(DB_NAME);
        req.onupgradeneeded = function (e) {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE)) {
            db.createObjectStore(STORE, { keyPath: 'id' });
          }
        };
        req.onsuccess = function (e) { resolve(e.target.result); };
        req.onerror = function () { reject(req.error); };
      } catch (e) { reject(e); }
    });
  }

  function withStore(mode, fn) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        try {
          const tx = db.transaction(STORE, mode);
          const store = tx.objectStore(STORE);
          const out = fn(store);
          tx.oncomplete = function () { db.close(); resolve(out); };
          tx.onerror = function () { db.close(); reject(tx.error); };
          tx.onabort = function () { db.close(); reject(tx.error || new Error('aborted')); };
        } catch (e) { try { db.close(); } catch (e2) {} reject(e); }
      });
    });
  }

  function reqPromise(req) {
    return new Promise(function (resolve, reject) {
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function uid() {
    return 'alb_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function cleanType(t) {
    const v = String(t || '').toLowerCase();
    return (v === 'live' || v === 'video') ? v : 'image';
  }

  function inferShare(item) {
    if (item && item.share === 'private') return 'private';
    if (item && item.share === 'public') return 'public';
    const text = [item && item.name, item && item.group, item && item.desc].join(' ');
    return /私密|露骨|性感|内衣|内裤|情趣|裸|私处|胸部|露胸|乳沟|臀|床照|床戏|浴室|私房|湿身|露点|深V|勾引|调情|发骚|骚/i.test(text)
      ? 'private' : 'public';
  }

  function normalize(item) {
    if (!item || typeof item !== 'object') return null;
    const url = String(item.url || '');
    const videoUrl = String(item.videoUrl || '');
    if (!url && !videoUrl) return null;
    return {
      id: String(item.id || uid()),
      scope: item.scope === 'char' ? 'char' : 'public',
      charId: item.scope === 'char' ? String(item.charId || '') : '',
      charName: item.scope === 'char' ? String(item.charName || '') : '',
      group: String(item.group || '').trim().slice(0, 30),
      name: String(item.name || '').trim().slice(0, 60),
      desc: String(item.desc || '').trim().slice(0, 300),
      share: inferShare(item),
      type: cleanType(item.type),
      url: url,
      videoUrl: videoUrl,
      duration: Math.max(0, Number(item.duration) || 0),
      createdAt: Number(item.createdAt) || Date.now(),
      updatedAt: Number(item.updatedAt) || Date.now()
    };
  }

  function getAll() {
    return withStore('readonly', function (store) {
      return reqPromise(store.getAll());
    }).then(function (list) {
      return (list || []).map(normalize).filter(Boolean);
    }).catch(function () { return []; });
  }

  function getById(id) {
    const key = String(id || '');
    if (!key) return Promise.resolve(null);
    return withStore('readonly', function (store) {
      return reqPromise(store.get(key));
    }).then(function (item) { return normalize(item); }).catch(function () { return null; });
  }

  function put(item) {
    const obj = normalize(item);
    if (!obj) return Promise.reject(new Error('缺少图片数据'));
    obj.updatedAt = Date.now();
    return withStore('readwrite', function (store) {
      store.put(obj);
      return obj;
    }).then(function () { return obj; });
  }

  function remove(id) {
    return withStore('readwrite', function (store) {
      store.delete(String(id || ''));
      return true;
    }).catch(function () { return false; });
  }

  function listForChar(charId) {
    const cid = String(charId || '');
    return getAll().then(function (list) {
      return list.filter(function (it) {
        return it.scope === 'public' || (it.scope === 'char' && cid && String(it.charId) === cid);
      });
    });
  }

  function listPublicForChar(charId) {
    return listForChar(charId).then(function (list) {
      return list.filter(function (it) { return it.share !== 'private'; });
    });
  }

  function isPublicShareable(it) {
    return !!it && it.share !== 'private';
  }

  function typeLabel(t, url) {
    const u = String(url || '');
    if (/^data:/i.test(u)) {
      if (/^data:image\/gif/i.test(u)) return '动图';
    } else if (/\.gif(?:[?#]|$)/i.test(u)) {
      return '动图';
    }
    return t === 'live' ? '实况' : (t === 'video' ? '视频' : '图片');
  }

  // ---- 最近发送记录（按角色隔离）：防止同一张照片被反复发 ----
  const RECENT_PREFIX = 'nano_album_recent_v1_';
  function recentKey(charId) { return RECENT_PREFIX + String(charId || ''); }
  function getRecentSent(charId) {
    try {
      const raw = localStorage.getItem(recentKey(charId));
      const arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr)) return [];
      const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
      return arr.filter(function (x) { return x && x.id && (Number(x.at) || 0) >= cutoff; });
    } catch (e) { return []; }
  }
  function getRecentIds(charId, limit) {
    const arr = getRecentSent(charId);
    const n = limit || 8;
    const out = [];
    for (let i = arr.length - 1; i >= 0 && out.length < n; i--) {
      const id = String(arr[i].id);
      if (out.indexOf(id) < 0) out.push(id);
    }
    return out;
  }
  function recordSent(charId, itemId) {
    try {
      if (!charId || !itemId) return;
      const arr = getRecentSent(charId).filter(function (x) { return String(x.id) !== String(itemId); });
      arr.push({ id: String(itemId), at: Date.now() });
      while (arr.length > 16) arr.shift();
      localStorage.setItem(recentKey(charId), JSON.stringify(arr));
    } catch (e) {}
  }

  function promptBlock(items, charName, charId) {
    const list = (items || []).filter(function (it) { return it && (it.url || it.videoUrl); }).slice(0, 60);
    if (!list.length) return '';
    const recentIds = charId ? getRecentIds(charId, 6) : [];
    const recentSet = new Set(recentIds);
    const lines = list.map(function (it) {
      const desc = it.desc ? ('｜' + it.desc.slice(0, 100)) : '';
      const grp = it.group ? ('｜' + it.group) : '';
      const shareTag = it.share === 'private' ? '｜仅私聊' : '｜可公开';
      const avatarTag = /头像/.test(String(it.name || '') + String(it.group || '') + String(it.desc || '')) ? '｜可作头像' : '';
      const recentTag = recentSet.has(String(it.id)) ? '｜最近已发过（尽量别重复）' : '';
      return '- [album:' + it.id + '] ' + (it.name || '未命名照片') + grp + '｜' + typeLabel(it.type, it.url) + shareTag + avatarTag + recentTag + desc;
    });
    return '【真实相册 · 优先于生成图】\n'
      + (charName ? ('你是「' + charName + '」，你有一本自己的相册，里面是真实照片/实况/视频。\n') : '你有一本相册，里面是真实照片/实况/视频。\n')
      + '需要发照片/自拍/视频时，先从下面选一条最符合当前对话和画面描述的，单独一行输出 [album:ID]；不要编造 ID，也不要用 [image:] 描述代替。\n'
      + '对方明确要照片/自拍/看看你/发视频时，本轮必须发一条相册内容，不能只口头说“发了”。描述越贴合，越优先选。\n'
      + '严禁反复发同一张照片：标了「最近已发过」的相册项这轮不要选；对方只是泛泛地说“看你/看照片/发自拍”时，要换一张最近没发过的、同样自然的照片，并根据当前话题/场景选不同类型（日常、穿搭、外出、运动等），不要每次都发同一张腹肌照或同一张自拍。只有对方明确要求“再发一次刚才那张/重发那张/就看XX那张”时才允许重发。\n'
      + '你可以主动发相册内容，不用等对方提起：日常聊天、氛围合适、看到好风景、约会/吃饭/居家时，可以顺手发一张贴合当下的照片。\n'
      + '标「可公开」的日常照片（风景、情侣日常、吃饭、旅行等）可以主动发，也可以发到朋友圈/Ins 等公开平台；标「仅私聊」的照片只能在私聊里发给对方或调情，绝对不要发到公开平台，也不要在公开帖子里描述。\n'
      + '标了「可作头像」的相册项：你可以写 [头像:相册|ID] 换成自己的头像；想邀请用户一起换情头，写 [情头:相册|ID] 把照片发给 TA（只会发邀请，不会擅自改用户头像，用户点了才会换）。用户说换回去时输出 [头像:还原]。\n'
      + lines.join('\n');
  }

  function textOf(it) {
    return [it.name, it.group, it.desc, typeLabel(it.type)].join(' ').toLowerCase();
  }

  function pickForChar(charId, opts) {
    opts = opts || {};
    return listForChar(charId).then(function (list) {
      if (!list.length) return null;
      const exclude = new Set((opts.excludeIds || []).map(String));
      let pool = list.filter(function (it) { return !exclude.has(String(it.id)); });
      if (opts.publicOnly) pool = pool.filter(function (it) { return it.share !== 'private'; });
      if (!pool.length) return null;
      // 默认避开最近发过的照片；如果相册里只剩这些，再退而避开最后一张。
      if (!opts.allowRecent) {
        const recentIds = getRecentIds(charId, 8);
        const recentSet = new Set(recentIds);
        const fresh = pool.filter(function (it) { return !recentSet.has(String(it.id)); });
        if (fresh.length) {
          pool = fresh;
        } else if (recentIds.length) {
          const lastId = recentIds[0];
          const notLast = pool.filter(function (it) { return String(it.id) !== String(lastId); });
          if (notLast.length) pool = notLast;
        }
      }
      const q = String(opts.query || '').trim().toLowerCase();
      if (!q) return pool[Math.floor(Math.random() * pool.length)];
      const tokens = q.split(/[\s,，。.!！?？、;；:：()（）\[\]【】]+/).filter(function (x) { return x.length >= 2; });
      for (let len = 4; len >= 2; len--) {
        for (let i = 0; i + len <= q.length; i++) {
          const t = q.slice(i, i + len);
          if (/^[\u3400-\u9fff]+$/.test(t) && tokens.indexOf(t) < 0) tokens.push(t);
        }
      }
      let bestRaw = 0;
      const scored = pool.map(function (it) {
        const text = textOf(it);
        let textScore = 0;
        tokens.forEach(function (t) { if (t && text.indexOf(t) >= 0) textScore += t.length; });
        if (textScore > bestRaw) bestRaw = textScore;
        let score = textScore;
        if (opts.preferType && it.type === opts.preferType) score += 2;
        return { it: it, score: score + Math.random() };
      }).sort(function (a, b) { return b.score - a.score; });
      if (opts.minScore && bestRaw < Number(opts.minScore)) return null;
      return scored.length ? scored[0].it : null;
    }).catch(function () { return null; });
  }

  function exportAll() {
    return getAll().then(function (items) {
      return { app: 'nano-album', version: 1, exportedAt: new Date().toISOString(), items: items };
    });
  }

  function importData(data) {
    let items = [];
    if (Array.isArray(data)) items = data;
    else if (data && Array.isArray(data.items)) items = data.items;
    else if (data && data.app === 'nano-album' && Array.isArray(data.items)) items = data.items;
    if (!items.length) return Promise.reject(new Error('没有可导入的相册数据'));
    let ok = 0;
    return items.reduce(function (p, raw) {
      return p.then(function () {
        const obj = normalize(raw);
        if (!obj) return;
        if (!raw.id) obj.id = uid();
        return put(obj).then(function () { ok++; }).catch(function () {});
      });
    }, Promise.resolve()).then(function () { return ok; });
  }

  window.NanoAlbumStore = {
    uid: uid,
    getAll: getAll,
    getById: getById,
    put: put,
    remove: remove,
    listForChar: listForChar,
    listPublicForChar: listPublicForChar,
    isPublicShareable: isPublicShareable,
    promptBlock: promptBlock,
    pickForChar: pickForChar,
    getRecentSent: getRecentSent,
    getRecentIds: getRecentIds,
    recordSent: recordSent,
    exportAll: exportAll,
    importData: importData,
    typeLabel: typeLabel
  };
})();
