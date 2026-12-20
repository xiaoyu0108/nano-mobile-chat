/* ============================================================
   mem-link.js — 大号 / 小号 记忆库互通
   ------------------------------------------------------------
   背景：角色的「小号试探」会在角色库里生成一个独立角色
   （isAltProbe:true 且 altOriginId=<大号 id>）。它其实和「大号」
   是同一个人，但原本各存一份 memlist_<charId>，记忆互不可见。

   融合规则（同一个人共用一个记忆库）：
     - 家族 = 大号 id + 所有 altOriginId===大号id 的小号 id
     - 读取：返回整个家族记忆的并集（按 id 去重）——大号能看到
       小号的记忆，小号也能看到大号的记忆。
     - 写入：统一写进「大号」的 memlist_<originId>，即
       「小号的记忆计入大号记忆库」；小号旧数据仍会被读取合并。

   本文件不依赖任何模块，自带 IndexedDB 读写，供聊天 / 线下 /
   iMessage / 辅助场景 / 记忆宫殿等复用。
   ============================================================ */
(function () {
  'use strict';
  if (window.NanoMemLink) return;

  var CHAR_DB = 'nano_characters_db';
  var MEM_DB = 'nano_vector_memory_db';

  var _charMap = null;
  var _originCache = {};

  function openDB(name, upgrade) {
    return new Promise(function (resolve) {
      try {
        var req = indexedDB.open(name);
        req.onupgradeneeded = function (e) { try { upgrade && upgrade(e.target.result, e.target.transaction); } catch (_) {} };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { resolve(null); };
        req.onblocked = function () { resolve(null); };
      } catch (e) { resolve(null); }
    });
  }

  function loadChars() {
    if (_charMap) return Promise.resolve(_charMap);
    return openDB(CHAR_DB, function (db) {
      if (!db.objectStoreNames.contains('characters')) db.createObjectStore('characters', { keyPath: 'id' });
    }).then(function (db) {
      return new Promise(function (resolve) {
        if (!db) { _charMap = {}; resolve(_charMap); return; }
        try {
          var r = db.transaction('characters', 'readonly').objectStore('characters').getAll();
          r.onsuccess = function () {
            var m = {};
            (r.result || []).forEach(function (c) { if (c && c.id != null) m[String(c.id)] = c; });
            _charMap = m; resolve(m);
            try { db.close(); } catch (e) {}
          };
          r.onerror = function () { _charMap = {}; resolve(_charMap); try { db.close(); } catch (e) {} };
        } catch (e) { _charMap = {}; resolve(_charMap); try { db.close(); } catch (e2) {} }
      });
    });
  }

  function originIdOfSync(charId) {
    if (charId == null) return charId;
    var id = String(charId);
    if (_originCache[id] !== undefined) return _originCache[id];
    var c = _charMap && _charMap[id];
    var origin = id;
    if (c && c.isAltProbe && c.altOriginId && _charMap[String(c.altOriginId)]) origin = String(c.altOriginId);
    _originCache[id] = origin;
    return origin;
  }

  function originIdOf(charId) {
    return loadChars().then(function () { return originIdOfSync(charId); });
  }

  // 家族成员 id：[大号, 该大号名下所有小号]
  function familyIdsSync(charId) {
    var origin = originIdOfSync(charId);
    var ids = [origin];
    if (_charMap) {
      Object.keys(_charMap).forEach(function (id) {
        var c = _charMap[id];
        if (c && c.isAltProbe && c.altOriginId && String(c.altOriginId) === origin && id !== origin) ids.push(id);
      });
    }
    return ids;
  }

  function familyIds(charId) {
    return loadChars().then(function () { return familyIdsSync(charId); });
  }

  function memOpen() {
    return openDB(MEM_DB, function (db) {
      if (!db.objectStoreNames.contains('memories')) db.createObjectStore('memories', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('config')) db.createObjectStore('config', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('chat_state')) db.createObjectStore('chat_state', { keyPath: 'chatId' });
      if (!db.objectStoreNames.contains('chat_messages')) db.createObjectStore('chat_messages', { keyPath: 'chatId' });
    });
  }

  function dbGetList(db, key) {
    return new Promise(function (resolve) {
      if (!db) { resolve([]); return; }
      try {
        var r = db.transaction('config', 'readonly').objectStore('config').get(key);
        r.onsuccess = function () { resolve((r.result && Array.isArray(r.result.value)) ? r.result.value : []); };
        r.onerror = function () { resolve([]); };
      } catch (e) { resolve([]); }
    });
  }

  function dbPutList(db, key, value) {
    return new Promise(function (resolve) {
      if (!db) { resolve(false); return; }
      try {
        var tx = db.transaction('config', 'readwrite');
        tx.objectStore('config').put({ key: key, value: value });
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { resolve(false); };
      } catch (e) { resolve(false); }
    });
  }

  function keyOf(it) {
    if (!it) return null;
    if (it.id != null && it.id !== '') return 'i:' + it.id;
    var txt = String(it.content || it.text || '').trim();
    if (!txt) return null;
    return 't:' + (it.chatId || '') + ':' + txt;
  }

  // 读取整个家族的记忆并集（去重）
  function readList(charId) {
    return loadChars().then(function () {
      var ids = familyIdsSync(charId);
      return memOpen().then(function (db) {
        return Promise.all(ids.map(function (id) { return dbGetList(db, 'memlist_' + id); })).then(function (lists) {
          // 顺手正常化旧数据里被虚标的 4~5 星日常记忆（只改一次，写回原库）。
          var fixes = [];
          lists.forEach(function (list, idx) {
            if (Array.isArray(list) && rebalanceImportance(list)) {
              fixes.push(dbPutList(db, 'memlist_' + ids[idx], list));
            }
          });
          return Promise.all(fixes).then(function () {
            var seen = {}, out = [];
            lists.forEach(function (list) {
              (list || []).forEach(function (it) {
                if (!it) return;
                var k = keyOf(it);
                if (k && seen[k]) return;
                if (k) seen[k] = 1;
                out.push(it);
              });
            });
            try { db.close(); } catch (e) {}
            return out;
          });
        });
      });
    }).catch(function () { return []; });
  }

  // 写入统一归到「大号」的记忆库
  function append(charId, items) {
    items = Array.isArray(items) ? items : [items];
    items = items.filter(Boolean);
    if (!items.length) return Promise.resolve(false);
    return originIdOf(charId).then(function (origin) {
      return memOpen().then(function (db) {
        return dbGetList(db, 'memlist_' + origin).then(function (list) {
          var seen = {}, seenText = {};
          list.forEach(function (it) {
            var k = keyOf(it);
            if (k) seen[k] = 1;
            var txt = normalize(textOf(it));
            if (txt) seenText[String((it && it.groupId) || '') + '|' + txt] = 1;
          });
          items.forEach(function (it) {
            var k = keyOf(it);
            if (k && seen[k]) return;
            var txt = normalize(textOf(it));
            var tk = txt ? (String((it && it.groupId) || '') + '|' + txt) : '';
            if (tk && seenText[tk]) return;
            if (k) seen[k] = 1;
            if (tk) seenText[tk] = 1;
            list.push(it);
          });
          return dbPutList(db, 'memlist_' + origin, list).then(function (ok) { try { db.close(); } catch (e) {} return ok; });
        });
      });
    }).catch(function () { return false; });
  }

  // 记录“这条记忆真的被召回进上下文了”，给检索一个很轻的熟悉度加成（不改星级）。
  var _recallTouchCache = {};
  function markRecalled(charId, items) {
    items = Array.isArray(items) ? items.filter(Boolean) : [];
    if (!items.length || charId == null) return Promise.resolve(false);
    var sig = items.map(function (it) {
      return String(it && it.id != null && it.id !== '' ? it.id : normalize(textOf(it)).slice(0, 60));
    }).sort().join('|');
    var now = Date.now();
    var cacheKey = String(charId);
    var prev = _recallTouchCache[cacheKey];
    if (prev && prev.sig === sig && now - prev.at < 10 * 60 * 1000) return Promise.resolve(false);
    _recallTouchCache[cacheKey] = { sig: sig, at: now };
    return originIdOf(charId).then(function (origin) {
      return memOpen().then(function (db) {
        return dbGetList(db, 'memlist_' + origin).then(function (list) {
          var changed = false;
          var byId = {}, byTxt = {};
          (list || []).forEach(function (it) {
            if (!it) return;
            if (it.id != null && it.id !== '') byId[String(it.id)] = it;
            var t = normalize(textOf(it));
            if (t) byTxt[t] = it;
          });
          items.forEach(function (src) {
            if (!src) return;
            var hit = null;
            if (src.id != null && src.id !== '') hit = byId[String(src.id)];
            if (!hit) {
              var t = normalize(textOf(src));
              if (t) hit = byTxt[t];
            }
            if (!hit) return;
            hit.accessCount = Math.min(999, (Math.max(0, Number(hit.accessCount) || 0)) + 1);
            hit.lastRecalledAt = now;
            changed = true;
          });
          if (!changed) { try { db.close(); } catch (e) {} return false; }
          return dbPutList(db, 'memlist_' + origin, list).then(function (ok) {
            try { db.close(); } catch (e) {}
            return ok;
          });
        });
      });
    }).catch(function () { return false; });
  }

  function memTs(it) {
    if (!it) return 0;
    var n = Number(it.ts || it.at || it.time);
    if (isFinite(n) && n > 0) return n;
    var d = Date.parse(it.date || it.time || '');
    return isFinite(d) ? d : 0;
  }

  function textOf(it) {
    return String((it && (it.content || it.text)) || '').trim();
  }

  function normalize(s) {
    return String(s || '').toLowerCase()
      .replace(/[\s，。！？、,.!?;；:："'“”‘’（）()【】\[\]…—\-_/\\|]+/g, ' ')
      .trim();
  }

  // 查询清洗：图片 base64、URL、思考标签、超长串不参与检索，避免查询词被噪音撑满。
  function sanitizeQueryText(q) {
    var s = String(q || '');
    s = s.replace(/data:[^\s"'<>]+/gi, ' ')
      .replace(/https?:\/\/\S+/gi, ' ')
      .replace(/<think>[\s\S]*?<\/think>/gi, ' ')
      .replace(/\[(?:图片|语音|视频|表情|卡片|image|voice|video)\]/gi, ' ')
      .replace(/[A-Za-z0-9+/=_-]{120,}/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (s.length > 1600) s = s.slice(-1600);
    return s;
  }

  function queryTerms(q) {
    q = normalize(sanitizeQueryText(q));
    if (!q) return [];
    var out = {};
    // 常见虚词/口水词不作为检索关键词，避免日常记忆被无关内容大量命中。
    var stop = {
      '今天': 1, '明天': 1, '昨天': 1, '我们': 1, '你们': 1, '他们': 1, '什么': 1, '怎么': 1,
      '这个': 1, '那个': 1, '这样': 1, '那样': 1, '现在': 1, '刚才': 1, '已经': 1, '可以': 1,
      '但是': 1, '然后': 1, '所以': 1, '因为': 1, '觉得': 1, '知道': 1, '时候': 1, '自己': 1,
      '对方': 1, '没有': 1, '就是': 1, '还是': 1, '一起': 1, '一点': 1, '一下': 1, '出来': 1,
      '过来': 1, '起来': 1, '看到': 1, '说话': 1, '真的': 1, '不是': 1, '一个': 1, '一种': 1,
      '这里': 1, '那里': 1, '有点': 1, '好像': 1, '应该': 1, '如果': 1, '虽然': 1, '不过': 1
    };
    // 单字停用词：只有「猫/雨/茶」这类实词才保留，给中文同义/单字概念留一条轻量召回路径。
    var singleStop = {};
    String('的了是我你他她它们在不有和就都也很还这那要会能对吧啊呢吗嘛哦呀啦着过把被给让到上下里外好等个些么之与及或但因所以为于将已得地来去说看想做').split('').forEach(function (ch) { singleStop[ch] = 1; });
    function addTerm(t) {
      if (!t || t.length < 2 || t.length > 24) return;
      if (/^[a-z0-9]+$/.test(t)) { out[t] = 1; return; }
      if (stop[t]) return;
      out[t] = 1;
    }
    // 从最后一条（当前发言）往回处理，词数超限时优先保留最新说的话，不被旧的长剧情挤掉。
    q.split(/\s+/).filter(Boolean).reverse().forEach(function (p) {
      if (/^[a-z0-9]+$/.test(p)) {
        if (p.length >= 2 && p.length <= 32) out[p] = 1;
        return;
      }
      if (p.length <= 6) addTerm(p);
      for (var n = 2; n <= Math.min(3, p.length); n++) {
        for (var i = 0; i + n <= p.length; i++) addTerm(p.slice(i, i + n));
      }
      for (var j = p.length - 1; j >= 0; j--) {
        var ch = p.charAt(j);
        if (/[\u3400-\u9fff]/.test(ch) && !singleStop[ch]) out[ch] = 1;
      }
    });
    return Object.keys(out).slice(0, 140);
  }

  // 轻量 IDF 统计：越少见的词越能区分记忆，避免“吃饭/喜欢”这类高频词把结果带偏。
  function buildTermStats(pool, terms) {
    var stats = { n: pool.length || 1, df: {} };
    if (!terms || !terms.length || !pool.length) return stats;
    var texts = pool.map(function (it) { return normalize(textOf(it)); });
    terms.forEach(function (t) {
      var df = 0;
      for (var i = 0; i < texts.length; i++) if (texts[i].indexOf(t) > -1) df++;
      stats.df[t] = df;
    });
    return stats;
  }

  function termHits(it, terms, stats) {
    if (!terms || !terms.length) return { score: 0, count: 0 };
    var txt = normalize(textOf(it));
    var score = 0, count = 0;
    for (var i = 0; i < terms.length; i++) {
      var t = terms[i];
      if (t && txt.indexOf(t) > -1) {
        var idf = 1;
        if (stats && stats.n) {
          var df = stats.df[t] || 0;
          idf = Math.log(1 + (stats.n + 1) / (df + 1)) + 0.35;
        }
        var baseWeight = t.length <= 1 ? 1.8 : Math.min(6, t.length + 1);
        score += baseWeight * idf;
        count++;
      }
    }
    return { score: score, count: count };
  }

  function isSpecial(it) {
    if (!it) return false;
    var t = String(it.type || '') + ' ' + textOf(it);
    if (Number(it.importance) < 4 && !it.sourceText) return false;
    return /原话|承诺|答应|约定|表白|吵架|和好|分手|道歉|说过|重要事件|纪念日|求婚|结婚|订婚|未婚妻|未婚夫|领证|婚礼|一直爱|永远|不会离开|等你|别走|回来|对不起|原谅/.test(t);
  }

  function isStageSummary(it) {
    return /阶段总结|关系定位|人物成长|当前时段/.test(String((it && it.type) || ''));
  }

  function scoreItem(it, terms, now, stats) {
    var s = (Number(it && it.importance) || 3) * 8;
    var ts = memTs(it);
    if (ts > 0) {
      var days = Math.max(0, now - ts) / 86400000;
      s += Math.max(0, 16 - Math.min(16, days / 15));
    }
    if (terms && terms.length) {
      var h = termHits(it, terms, stats);
      s += Math.min(120, h.score * 12);
      if (!h.count) s -= 18;
    }
    var access = Math.max(0, Number(it && it.accessCount) || 0);
    if (access > 0) s += Math.min(8, Math.log(1 + access) / Math.LN2 * 1.5);
    if (isSpecial(it)) s += 24;
    if (it && (it.sourceText || it.sourceSpeaker)) s += 18;
    return s;
  }

  // 召回分两层：
  //  1) 常驻核心：最新一条【阶段总结】+ 少量 4~5 星重大事件/关系锚点（有数量上限，避免越滚越大）；
  //  2) 情景回忆：其余 2~3 星日常 + 被挤出核心的旧高星，只在当前对话命中关键词时按相关性带出。
  function buildRecall(list, opts) {
    opts = opts || {};
    var now = Number(opts.now) || Date.now();
    var terms = queryTerms(opts.query || '');
    var maxItems = Math.max(4, Math.min(80, Number(opts.maxItems) || 32));
    var maxAnchors = Math.max(2, Math.min(20, Number(opts.maxAnchors) || 10));
    var maxCore = Math.max(2, Math.min(16, Number(opts.maxCore) || 10));
    var includeGroups = !!opts.includeGroups;
    var priv = (list || []).filter(function (it) { return it && (includeGroups || !it.groupId); });
    var seen = {};
    var out = [];
    var coreAdded = 0;
    function keyOfItem(it) {
      var txt = normalize(textOf(it));
      if (txt) return 't:' + txt;
      return String(it.id != null && it.id !== '' ? ('i:' + it.id) : 'x:');
    }
    function add(it) {
      var k = keyOfItem(it);
      if (seen[k]) return false;
      seen[k] = 1;
      out.push(it);
      return true;
    }
    function addCore(it) {
      if (!it || coreAdded >= maxCore) return;
      if (add(it)) coreAdded++;
    }
    var anchors = priv.filter(isSpecial).sort(function (a, b) { return memTs(b) - memTs(a); }).slice(0, maxAnchors);
    anchors.forEach(add);
    // 最新的阶段总结是“当前关系/成长”的稳定画像，每轮常驻；旧阶段总结交给关键词按需回忆。
    var stages = priv.filter(isStageSummary).sort(function (a, b) { return memTs(b) - memTs(a); });
    if (stages.length) addCore(stages[0]);
    // 其余 4~5 星重大事件/成长按星级和新鲜度补足常驻名额，但不无限膨胀。
    priv.filter(function (it) { return Number(it.importance) >= 4 && !isStageSummary(it); })
      .sort(function (a, b) {
        var d = (Number(b.importance) || 0) - (Number(a.importance) || 0);
        return d || (memTs(b) - memTs(a));
      })
      .forEach(addCore);
    // 剩下的全部进入情景检索池（日常 2~3 星、旧阶段总结、超额的旧 4~5 星）。
    var pool = priv.filter(function (it) { return !seen[keyOfItem(it)]; });
    var stats = buildTermStats(pool, terms);
    if (terms.length && pool.length) {
      pool.map(function (it) {
        var h = termHits(it, terms, stats);
        var ts = memTs(it);
        var days = ts > 0 ? Math.max(0, now - ts) / 86400000 : 9999;
        var access = Math.max(0, Number(it.accessCount) || 0);
        // 关键词相关性为主；重要性、近期、被回忆次数只做小幅加权，旧的精准记忆不会被时近性压掉。
        var familiarity = Math.min(8, Math.log(1 + access) / Math.LN2 * 1.5);
        var recency = Math.max(0, 6 - Math.min(6, days / 30));
        var impBonus = (Number(it.importance) || 3) * 1.5;
        var rank = h.score * 4 + impBonus + recency + familiarity;
        return { it: it, h: h, rank: rank, ts: ts };
      })
        .filter(function (r) { return r.h.count > 0 && r.h.score >= 3.5; })
        .sort(function (a, b) {
          if (b.rank !== a.rank) return b.rank - a.rank;
          return b.ts - a.ts;
        })
        .forEach(function (r) { if (out.length < maxItems) add(r.it); });
    } else if (!terms.length) {
      // 没有任何可用关键词时才退回最近的少量情景记忆。
      pool.slice().sort(function (a, b) { return memTs(b) - memTs(a); }).slice(0, 8).forEach(add);
    }
    return {
      items: out.sort(function (a, b) { return memTs(b) - memTs(a); }),
      anchors: anchors,
      terms: terms
    };
  }

  // 旧数据里大量日常记忆被模型虚标成 4~5 星，导致每轮全部常驻、失去分级意义。
  // 这里做一次保守回收：只有阶段总结/重大事件/关键成长等仍保留 4~5 星，
  // 普通日常与闲聊降回 2~3 星，交给关键词检索按需带出。只处理非手动记忆。
  function rebalanceImportance(list) {
    var changed = false;
    (list || []).forEach(function (it) {
      if (!it) return;
      var imp = Number(it.importance) || 0;
      if (imp < 4) return;
      if (it.source === 'manual') return;
      if (it.sourceText || it.sourceSpeaker) return;
      var ty = String(it.type || '');
      var txt = String(it.text || it.content || '');
      if (/阶段总结|关系定位|人物成长|当前时段|重要事件|重大事件|关键事件|关系变化|关系进展|长期承诺|重要约定|重大成长|原话|情感|承诺|约定/.test(ty)) return;
      if (/表白|求婚|结婚|订婚|未婚妻|未婚夫|领证|婚礼|分手|复合|和好|决裂|绝交|秘密|禁忌|刻骨铭心|重大|同居|搬家|辞职|入学|毕业|见家长|纪念日/.test(ty + ' ' + txt)) return;
      it.importance = /偏好|口味|喜欢|讨厌|不吃|过敏|作息|习惯|口头禅|日常|闲聊|吃饭|零食|天气|逛街|电影|歌曲|音乐/.test(ty + ' ' + txt) ? 2 : 3;
      changed = true;
    });
    return changed;
  }

  function findQuote(list, query) {
    var q = String(query || '').trim();
    var qn = normalize(q);
    var pool = (list || []).filter(Boolean);
    var terms = q ? queryTerms(q) : [];
    var best = null, bestScore = -1;
    pool.forEach(function (it) {
      var txt = textOf(it), tn = normalize(txt);
      var s = Number(it.importance) || 0;
      if (isSpecial(it)) s += 20;
      if (q) {
        var matched = false;
        if (txt.indexOf(q) > -1) { s += 100; matched = true; }
        else if (qn && tn.indexOf(qn) > -1) { s += 70; matched = true; }
        var hits = 0;
        terms.forEach(function (t) { if (t && tn.indexOf(t) > -1) hits++; });
        if (hits) { s += hits * 5; matched = true; }
        if (!matched) return;
      }
      if (s > bestScore) { bestScore = s; best = it; }
    });
    return best;
  }

  // ============================================================
  // 记忆提炼：原始聊天/私信/问答 → 1~3 条简体中文记忆
  // 外语内容先翻译成中文再概括，不照抄原文。
  // ============================================================
  function readApiConfig() {
    function fromLocal() {
      try {
        var raw = localStorage.getItem('nano_api_config');
        return raw ? JSON.parse(raw) : null;
      } catch (e) { return null; }
    }
    return openDB('nano_api_db', function (db) {
      if (!db.objectStoreNames.contains('api_data')) db.createObjectStore('api_data', { keyPath: 'key' });
    }).then(function (db) {
      if (!db) return fromLocal();
      return new Promise(function (resolve) {
        try {
          var r = db.transaction('api_data', 'readonly').objectStore('api_data').get('nano_api_config');
          r.onsuccess = function () {
            var v = (r.result && r.result.value) || fromLocal();
            try { db.close(); } catch (e) {}
            resolve(v);
          };
          r.onerror = function () { try { db.close(); } catch (e) {} resolve(fromLocal()); };
        } catch (e) { try { db.close(); } catch (e2) {} resolve(fromLocal()); }
      });
    }).catch(fromLocal);
  }

  function apiBase(u) {
    var s = String(u || '').trim().replace(/\/+$/, '');
    if (s && !/\/v1$/i.test(s)) s += '/v1';
    return s;
  }

  function parseApiContent(text) {
    var d = null;
    try { d = JSON.parse(text); } catch (e) { return ''; }
    var ch = d && d.choices && d.choices[0];
    var msg = (ch && ch.message) || {};
    var c = msg.content;
    if (!c && ch) c = ch.text;
    if (!c) c = msg.reasoning_content;
    if (Array.isArray(c)) c = c.map(function (x) { return (x && (x.text || x.content)) || ''; }).join('');
    return String(c || '').trim();
  }

  function callMainApi(sys, userText, maxTokens) {
    return readApiConfig().then(function (cfg) {
      if (!cfg || !cfg.mainUrl || !cfg.mainKey) return '';
      var opts = {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + String(cfg.mainKey).trim(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: cfg.mainModel || '',
          messages: [{ role: 'system', content: sys }, { role: 'user', content: userText }],
          stream: false,
          temperature: 0.4,
          max_tokens: maxTokens || 900
        })
      };
      var timer = null;
      var controller = null;
      if (typeof AbortController !== 'undefined') {
        controller = new AbortController();
        opts.signal = controller.signal;
        timer = setTimeout(function () { try { controller.abort(); } catch (e) {} }, 30000);
      }
      return fetch(apiBase(cfg.mainUrl) + '/chat/completions', opts).then(function (res) {
        return res.text().then(function (text) { return res.ok ? parseApiContent(text) : ''; });
      }).catch(function () { return ''; }).then(function (out) {
        if (timer) clearTimeout(timer);
        return out || '';
      });
    });
  }

  // 是否明显是外语：提炼失败时用它判断能不能退回原文，避免把外语原文写进记忆。
  function looksForeign(text) {
    var s = String(text || '');
    if (!s.trim()) return false;
    if (/[\u3040-\u30ff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff\u0e00-\u0e7f\u0900-\u097f]/.test(s)) return true;
    var cjk = (s.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g) || []).length;
    var latin = (s.match(/[A-Za-z]/g) || []).length;
    return latin >= 12 && latin > cjk;
  }

  function cleanLines(out) {
    return String(out || '').replace(/\r/g, '').split(/\n+/).map(function (line) {
      return String(line || '')
        .replace(/^\s*(?:[-*•]|\d+[.、)])\s*/, '')
        .replace(/^【[^】]*】\s*/, '')
        .trim();
    }).filter(Boolean).slice(0, 3);
  }

  // 把一段原始记录提炼成 1~3 条简体中文记忆；外语先翻译再概括，不照抄原文。
  // opts: { charName, kind }；失败返回 []。
  function distill(text, opts) {
    opts = opts || {};
    var src = String(text || '').trim();
    if (!src) return Promise.resolve([]);
    var charName = String(opts.charName || '').trim();
    var kind = String(opts.kind || '聊天').trim();
    var who = charName ? ('「' + charName + '」') : '我';
    var sys = '你是记忆整理助手。下面是一段' + kind + '记录。请以' + who + '的第一人称「我」，提炼出 1~3 条真正值得长期记住的事，用于我的长期记忆库。\n'
      + '要求：\n'
      + '1. 全部用简体中文书写。原文是外语或夹杂外语时，先翻译、再用简体中文概括；绝不能保留外语原文，也不能逐句照抄。\n'
      + '2. 只保留关键事件、对方的偏好/习惯/雷区、承诺约定、关系与情绪变化、重要细节。\n'
      + '3. 不要复述整段对话；每条独立一行，直接写内容（不要类型/重要度前缀），每条 50~140 字，最多 3 条。\n'
      + '4. 只输出记忆条目，不要解释、不要分点标题。';
    // 允许调用方传入自己的请求函数（例如 Q&A 在 iframe 内需要用父页面代理请求）。
    var caller = (typeof opts.request === 'function') ? opts.request : callMainApi;
    return caller(sys, src.slice(0, 6000), 900).then(function (out) {
      return cleanLines(out);
    });
  }

  window.NanoMemLink = {
    distill: distill,
    looksForeign: looksForeign,
    memTs: memTs,
    textOf: textOf,
    isSpecial: isSpecial,
    buildRecall: buildRecall,
    markRecalled: markRecalled,
    findQuote: findQuote,
    originIdOf: originIdOf,
    originIdOfSync: originIdOfSync,
    familyIds: familyIds,
    familyIdsSync: familyIdsSync,
    readList: readList,
    append: append,
    getChar: function (charId) {
      return loadChars().then(function () { return (_charMap && _charMap[String(charId)]) || null; });
    },
    readMessages: function (charId) {
      return memOpen().then(function (db) {
        return new Promise(function (resolve) {
          if (!db) { resolve([]); return; }
          try {
            var r = db.transaction('chat_messages', 'readonly').objectStore('chat_messages').get(String(charId));
            r.onsuccess = function () {
              var rec = r.result;
              resolve((rec && Array.isArray(rec.messages)) ? rec.messages : []);
              try { db.close(); } catch (e) {}
            };
            r.onerror = function () { resolve([]); try { db.close(); } catch (e) {} };
          } catch (e) { resolve([]); try { db.close(); } catch (e2) {} }
        });
      }).catch(function () { return []; });
    },
    invalidate: function () { _charMap = null; _originCache = {}; }
  };
})();
