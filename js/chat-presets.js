(function () {
  'use strict';

  var STORAGE_KEY = 'nano_chat_presets_v1';
  var DEBUG_KEY = 'nano_last_prompt_debug_v1';
  var COLLAPSE_MIGRATION_KEY = 'nano_chat_presets_collapse_v2';
  var IDB_NAME = 'nano_app_storage';
  var IDB_VER = 1;
  var IDB_STORE = 'kv';
  var lastWriteOk = true;
  var lastWriteError = '';
  var lastWritePromise = Promise.resolve(true);
  var MARKER_IDS = ['worldInfoBefore', 'worldInfoAfter', 'charDescription', 'charPersonality', 'scenario', 'personaDescription', 'dialogueExamples', 'chatHistory', 'charSetting', 'userSetting', 'worldbook', 'charState', 'time'];
  var PLACEMENT_NAMES = ['DISPLAY', 'USER_INPUT', 'AI_OUTPUT', 'SLASH_COMMAND', 'WORLD_INFO', 'WORLD_INFO', 'REASONING'];

  // ------------------------------------------------------------
  // 存储：IndexedDB（nano_app_storage/kv）为主，localStorage 只做一次性迁移与降级兜底。
  // 预设（酒馆 Prompt 块 / 正则 / 长文本）体积很大，放在 5MB 的 localStorage 会一直爆配额。
  // 对外保持同步 API（read/write/list/active/getActiveFor），页面启动时异步预热缓存。
  // ------------------------------------------------------------
  function emptyDoc() { return { activeId: '', activeOnlineId: '', activeOfflineId: '', presets: [] }; }
  function idbSupported() { try { return typeof indexedDB !== 'undefined' && !!indexedDB; } catch (e) { return false; } }

  var idbPromise = null;
  function openIdb() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise(function (resolve, reject) {
      try {
        var req = indexedDB.open(IDB_NAME, IDB_VER);
        req.onupgradeneeded = function (e) {
          var db = e.target.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        };
        req.onsuccess = function (e) { resolve(e.target.result); };
        req.onerror = function () { reject(req.error || new Error('idb open failed')); };
      } catch (e) { reject(e); }
    }).catch(function (e) { idbPromise = null; throw e; });
    return idbPromise;
  }
  function idbGet(key) {
    if (!idbSupported()) return Promise.resolve(null);
    return openIdb().then(function (db) {
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(IDB_STORE, 'readonly');
          var r = tx.objectStore(IDB_STORE).get(key);
          r.onsuccess = function () { resolve(r.result === undefined ? null : r.result); };
          r.onerror = function () { resolve(null); };
        } catch (e) { resolve(null); }
      });
    }).catch(function () { return null; });
  }
  function idbSet(key, value) {
    if (!idbSupported()) return Promise.resolve(false);
    return openIdb().then(function (db) {
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).put(value, key);
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
          tx.onabort = function () { resolve(false); };
        } catch (e) { resolve(false); }
      });
    }).catch(function () { return false; });
  }
  function idbDel(key) {
    if (!idbSupported()) return Promise.resolve(false);
    return openIdb().then(function (db) {
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).delete(key);
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
          tx.onabort = function () { resolve(false); };
        } catch (e) { resolve(false); }
      });
    }).catch(function () { return false; });
  }

  function normalizeDoc(parsed) {
    var data = emptyDoc();
    if (parsed && typeof parsed === 'object') {
      data.activeId = str(parsed.activeId);
      data.activeOnlineId = parsed.activeOnlineId !== undefined ? str(parsed.activeOnlineId) : data.activeId;
      data.activeOfflineId = parsed.activeOfflineId !== undefined ? str(parsed.activeOfflineId) : data.activeId;
      data.presets = Array.isArray(parsed.presets) ? parsed.presets.map(normalize) : [];
      if (parsed.updatedAt) data.updatedAt = Number(parsed.updatedAt) || 0;
    }
    var presetOf = function (id) { return id ? data.presets.filter(function (p) { return p.id === id; })[0] : null; };
    var pOnline = presetOf(data.activeOnlineId);
    if (pOnline && pOnline.online === false) data.activeOnlineId = '';
    var pOffline = presetOf(data.activeOfflineId);
    if (pOffline && pOffline.offline === false) data.activeOfflineId = '';
    data.activeId = data.activeOnlineId || data.activeOfflineId || '';
    return data;
  }

  function applyCollapseMigration(data, rawExists) {
    try {
      if (rawExists && !localStorage.getItem(COLLAPSE_MIGRATION_KEY)) {
        data.presets.forEach(function (p) {
          (p.blocks || []).forEach(function (b) { b.collapsed = true; });
          (p.regexScripts || []).forEach(function (r) { r.collapsed = true; });
        });
        try { localStorage.setItem(COLLAPSE_MIGRATION_KEY, '1'); } catch (e3) {}
        return true;
      }
    } catch (e) {}
    return false;
  }

  function readLegacyLocal() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        var doc = normalizeDoc(parsed);
        applyCollapseMigration(doc, true);
        return doc;
      }
    } catch (e) {}
    return null;
  }

  function cloneDoc(d) { try { return JSON.parse(JSON.stringify(d)); } catch (e) { return emptyDoc(); } }

  var cache = null;
  var cacheHydrated = false;
  var readyResolve = null;
  var readyPromise = new Promise(function (resolve) { readyResolve = resolve; });

  function ensureCache() {
    if (!cache) cache = readLegacyLocal() || emptyDoc();
    return cache;
  }
  function notifyChange() {
    try { window.dispatchEvent(new CustomEvent('nano-chat-presets-updated')); } catch (e) {}
  }

  // 启动：先用 localStorage 旧数据兜底，再异步读 IndexedDB 并完成迁移。
  (function initStorage() {
    var legacy = null;
    try { legacy = readLegacyLocal(); } catch (e) {}
    cache = legacy || emptyDoc();
    var legacyRawExists = false;
    try { legacyRawExists = !!localStorage.getItem(STORAGE_KEY); } catch (e) {}
    if (!idbSupported()) {
      cacheHydrated = true;
      if (readyResolve) readyResolve(cache);
      return;
    }
    idbGet(STORAGE_KEY).then(function (stored) {
      var idbDoc = (stored && typeof stored === 'object' && Array.isArray(stored.presets)) ? normalizeDoc(stored) : null;
      if (idbDoc && idbDoc.presets.length) {
        // IndexedDB 已有预设：以 IDB 为准，只把 localStorage 里独有 id 的旧预设补进去。
        if (legacy && legacy.presets.length) {
          var byId = {};
          idbDoc.presets.forEach(function (p) { byId[p.id] = p; });
          var added = false;
          legacy.presets.forEach(function (p) { if (p && p.id && !byId[p.id]) { idbDoc.presets.push(p); added = true; } });
          if (!idbDoc.activeOnlineId && legacy.activeOnlineId) idbDoc.activeOnlineId = legacy.activeOnlineId;
          if (!idbDoc.activeOfflineId && legacy.activeOfflineId) idbDoc.activeOfflineId = legacy.activeOfflineId;
          cache = normalizeDoc(idbDoc);
          if (added) {
            cache.updatedAt = Date.now();
            return idbSet(STORAGE_KEY, cloneDoc(cache)).then(function (ok) {
              if (ok) { try { localStorage.removeItem(STORAGE_KEY); } catch (e) {} }
            });
          }
        } else {
          cache = idbDoc;
        }
        try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
        return;
      }
      if (legacy && legacy.presets.length) {
        // 旧版本存在 localStorage 的预设：迁移进 IndexedDB，成功后删掉 localStorage 释放配额。
        cache = normalizeDoc(legacy);
        cache.updatedAt = Date.now();
        return idbSet(STORAGE_KEY, cloneDoc(cache)).then(function (ok) {
          if (ok) {
            try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
          }
        });
      }
      if (idbDoc) {
        cache = idbDoc;
      } else if (legacyRawExists) {
        // localStorage 残留空数据：清掉，避免继续占配额。
        try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
      }
    }).catch(function () {}).then(function () {
      cacheHydrated = true;
      if (readyResolve) readyResolve(cache);
      notifyChange();
      // 释放旧版调试记录占用的 localStorage 配额（已改存 IndexedDB）。
      try {
        if (localStorage.getItem(DEBUG_KEY)) {
          idbGet(DEBUG_KEY).then(function (oldDbg) {
            if (oldDbg) { try { localStorage.removeItem(DEBUG_KEY); } catch (e) {} }
          });
        }
      } catch (e) {}
    });
  })();

  function ready() { return readyPromise; }

  function read() {
    var data = ensureCache();
    var out = cloneDoc(data);
    // 校验 active id 有效性 & 模式匹配：线下专属预设不能被当成线上启用项
    var presetOf = function (id) { return id ? out.presets.filter(function (p) { return p.id === id; })[0] : null; };
    var pOnline = presetOf(out.activeOnlineId);
    if (pOnline && pOnline.online === false) out.activeOnlineId = '';
    var pOffline = presetOf(out.activeOfflineId);
    if (pOffline && pOffline.offline === false) out.activeOfflineId = '';
    out.activeId = out.activeOnlineId || out.activeOfflineId || '';
    return out;
  }

  function write(data) {
    data = data && typeof data === 'object' ? data : { presets: [] };
    data = normalizeDoc(data);
    data.updatedAt = Date.now();
    cache = data;
    if (idbSupported()) {
      lastWriteOk = true;
      lastWriteError = '';
      lastWritePromise = idbSet(STORAGE_KEY, cloneDoc(data)).then(function (ok) {
        if (!ok) {
          lastWriteOk = false;
          lastWriteError = 'IndexedDB 写入失败';
        } else {
          try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
        }
        return ok;
      });
    } else {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        lastWriteOk = true;
        lastWriteError = '';
        lastWritePromise = Promise.resolve(true);
      } catch (e) {
        lastWriteOk = false;
        lastWriteError = e && e.message ? e.message : String(e || '');
        lastWritePromise = Promise.resolve(false);
      }
    }
    notifyChange();
    return data;
  }

  function flush() { return lastWritePromise || Promise.resolve(true); }

  function uid() {
    return 'cp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }
  function str(v) { return v == null ? '' : String(v); }
  function numOrBlank(v) {
    if (v === '' || v == null) return '';
    var n = Number(v);
    return isFinite(n) ? String(n) : '';
  }

  function normalizeBlock(b, idx) {
    b = b && typeof b === 'object' ? b : {};
    var identifier = str(b.identifier || b.id).trim() || ('custom_' + idx + '_' + Math.random().toString(36).slice(2, 6));
    var isMarker = b.marker === true || MARKER_IDS.indexOf(identifier) >= 0;
    return {
      id: str(b.id).trim() || ('blk_' + idx + '_' + Math.random().toString(36).slice(2, 6)),
      identifier: identifier,
      name: str(b.name).trim() || identifier,
      role: (b.role === 'user' || b.role === 'assistant') ? b.role : 'system',
      content: str(b.content),
      enabled: b.enabled !== false,
      marker: isMarker,
      injection_position: b.injection_position === 1 ? 1 : 0,
      injection_depth: parseInt(b.injection_depth, 10) || 4,
      injection_order: parseInt(b.injection_order, 10) || 100,
      system_prompt: b.system_prompt !== false,
      collapsed: b.collapsed !== false
    };
  }

  function normalizePlacements(v) {
    if (Array.isArray(v)) {
      var out = [];
      v.forEach(function (x) {
        var name = normalizePlacementOne(x);
        if (name && out.indexOf(name) < 0) out.push(name);
      });
      return out;
    }
    var one = normalizePlacementOne(v);
    if (!one) return [];
    return [one];
  }
  function normalizePlacementOne(x) {
    if (x == null || x === '') return '';
    if (typeof x === 'number') return PLACEMENT_NAMES[x] || '';
    var s = String(x).trim();
    if (/^\d+$/.test(s)) return PLACEMENT_NAMES[parseInt(s, 10)] || '';
    var u = s.toUpperCase().replace(/[\s-]+/g, '_');
    if (u === 'DISPLAY' || u === 'USER_INPUT' || u === 'AI_OUTPUT' || u === 'SLASH_COMMAND' || u === 'WORLD_INFO' || u === 'REASONING') return u;
    return '';
  }
  function normalizeRegexScript(raw, idx) {
    if (!raw || typeof raw !== 'object') return null;
    var hasFindField = Object.prototype.hasOwnProperty.call(raw, 'findRegex') ||
      Object.prototype.hasOwnProperty.call(raw, 'find_regex') ||
      Object.prototype.hasOwnProperty.call(raw, 'find') ||
      Object.prototype.hasOwnProperty.call(raw, 'pattern') ||
      Object.prototype.hasOwnProperty.call(raw, 'regex');
    var findRegex = raw.findRegex != null ? raw.findRegex
      : (raw.find_regex != null ? raw.find_regex
      : (raw.find != null ? raw.find
      : (raw.pattern != null ? raw.pattern
      : (raw.regex != null ? raw.regex : ''))));
    // 新建的正则草稿允许 findRegex 暂时为空；只有既没有字段也不像正则的对象才丢弃。
    if (!str(findRegex).trim() && !hasFindField) return null;
    var replaceString = raw.replaceString != null ? raw.replaceString
      : (raw.replace_string != null ? raw.replace_string
      : (raw.replace != null ? raw.replace : ''));
    var placement = normalizePlacements(raw.placement != null ? raw.placement : raw.placements);
    if (!placement.length) placement = ['AI_OUTPUT'];
    return {
      id: str(raw.id).trim() || ('rx_' + idx + '_' + Math.random().toString(36).slice(2, 6)),
      name: str(raw.scriptName || raw.script_name || raw.name || raw.title).trim() || ('正则 ' + (idx + 1)),
      findRegex: str(findRegex),
      replaceString: str(replaceString),
      placement: placement,
      enabled: raw.disabled !== true && raw.enabled !== false,
      trimStrings: Array.isArray(raw.trimStrings) ? raw.trimStrings.map(str).filter(Boolean) : [],
      markdownOnly: raw.markdownOnly === true,
      promptOnly: raw.promptOnly === true,
      asBar: raw.asBar === true ? true : (raw.asBar === false ? false : null),
      runOnEdit: raw.runOnEdit !== false,
      collapsed: raw.collapsed !== false,
      source: str(raw.source) || 'tavern'
    };
  }
  function normalizeRegexList(list) {
    if (typeof list === 'string') {
      try { list = JSON.parse(list); } catch (e) { list = []; }
    }
    if (!Array.isArray(list)) return [];
    return list.map(normalizeRegexScript).filter(Boolean);
  }
  function extractRegexScripts(obj) {
    if (!obj) return [];
    if (typeof obj === 'string') {
      try { return extractRegexScripts(JSON.parse(obj)); } catch (e) { return []; }
    }
    if (Array.isArray(obj)) return normalizeRegexList(obj);
    if (typeof obj !== 'object') return [];
    var candidates = [];
    function push(v) {
      if (v == null) return;
      if (Array.isArray(v)) { candidates.push(v); return; }
      if (typeof v === 'string') {
        try { var arr = JSON.parse(v); if (Array.isArray(arr)) candidates.push(arr); } catch (e) {}
        return;
      }
      if (typeof v === 'object') {
        if (Array.isArray(v.scripts)) candidates.push(v.scripts);
        if (Array.isArray(v.regex_scripts)) candidates.push(v.regex_scripts);
        if (Array.isArray(v.regexes)) candidates.push(v.regexes);
      }
    }
    push(obj.regex_scripts);
    push(obj.regexScripts);
    push(obj.regex);
    push(obj.scripts);
    push(obj.regexes);
    push(obj.extension_settings && obj.extension_settings.regex);
    push(obj.extensions && obj.extensions.regex_scripts);
    push(obj.extensions && obj.extensions.regexScripts);
    push(obj.extensions && obj.extensions.regex);
    if (obj.data && typeof obj.data === 'object') {
      push(obj.data.regex_scripts);
      push(obj.data.regexScripts);
      push(obj.data.regex);
      push(obj.data.extensions && obj.data.extensions.regex_scripts);
      push(obj.data.extensions && obj.data.extensions.regexScripts);
      push(obj.data.extensions && obj.data.extensions.regex);
    }
    if (!candidates.length && obj.preset && typeof obj.preset === 'object' && obj.preset !== obj) {
      return extractRegexScripts(obj.preset);
    }
    if (!candidates.length && (obj.findRegex != null || obj.find_regex != null || obj.find != null)) {
      candidates.push([obj]);
    }
    if (!candidates.length) return [];
    // 合并所有位置的脚本并去重，避免只取最长一组时漏掉部分正则。
    var merged = [], seen = {};
    candidates.forEach(function (arr) {
      (Array.isArray(arr) ? arr : []).forEach(function (x) {
        var key = String(x && (x.id || ((x.findRegex || x.find_regex || x.find || '') + '|' + (x.replaceString || x.replace_string || x.replace || ''))));
        if (seen[key]) return;
        seen[key] = 1;
        merged.push(x);
      });
    });
    return normalizeRegexList(merged);
  }
  function isRegexFile(obj) {
    if (!obj) return false;
    if (Array.isArray(obj)) {
      return obj.some(function (x) {
        return x && typeof x === 'object' && (x.findRegex != null || x.find_regex != null || x.find != null || x.regex != null) && (x.scriptName != null || x.replaceString != null || x.replace != null || x.name != null);
      });
    }
    if (typeof obj !== 'object') return false;
    if (Array.isArray(obj.prompts) || Array.isArray(obj.prompt_order) || Array.isArray(obj.blocks)) return false;
    if (obj.findRegex != null || obj.find_regex != null) return true;
    if (Array.isArray(obj.regex_scripts) || Array.isArray(obj.regexScripts)) return true;
    if (Array.isArray(obj.scripts) && obj.scripts.some(function (x) { return x && typeof x === 'object' && (x.findRegex != null || x.find_regex != null || x.find != null); })) return true;
    if (obj.regex && typeof obj.regex === 'object' && Array.isArray(obj.regex.scripts)) return true;
    if (obj.extension_settings && obj.extension_settings.regex && Array.isArray(obj.extension_settings.regex.scripts)) return true;
    if (obj.extensions && (Array.isArray(obj.extensions.regex_scripts) || Array.isArray(obj.extensions.regexScripts))) return true;
    return false;
  }

  function normalize(p) {
    p = p && typeof p === 'object' ? p : {};
    var regexScripts = normalizeRegexList(p.regexScripts || p.regex_scripts);
    return {
      id: str(p.id) || uid(),
      name: str(p.name).trim() || '未命名预设',
      online: p.online !== false,
      offline: p.offline !== false,
      st: p.st === true,
      main: str(p.main),
      rules: str(p.rules),
      post: str(p.post),
      temperature: numOrBlank(p.temperature),
      maxTokens: numOrBlank(p.maxTokens),
      topP: numOrBlank(p.topP != null ? p.topP : p.top_p),
      frequencyPenalty: numOrBlank(p.frequencyPenalty != null ? p.frequencyPenalty : p.frequency_penalty),
      presencePenalty: numOrBlank(p.presencePenalty != null ? p.presencePenalty : p.presence_penalty),
      stop: Array.isArray(p.stop) ? p.stop.join('\n') : str(p.stop),
      // Nano 专用预设项（留空则跟随线上/线下设置；填了则预设优先）
      wordCount: numOrBlank(p.wordCount != null ? p.wordCount : p.nanoWordCount),
      person: str(p.person != null ? p.person : p.nanoPerson).trim(),
      cot: str(p.cot != null ? p.cot : p.nanoCot),
      blocks: Array.isArray(p.blocks) ? p.blocks.map(normalizeBlock).filter(Boolean) : [],
      regexEnabled: p.regexEnabled !== false,
      regexScripts: regexScripts
    };
  }

  function list() { return read().presets; }

  function create(patch) {
    var p = normalize(patch || {});
    if (!patch || !patch.id) p.id = uid();
    return p;
  }

  function active() {
    var data = read();
    var id = data.activeOnlineId || data.activeOfflineId || '';
    if (!id) return null;
    return data.presets.filter(function (p) { return p.id === id; })[0] || null;
  }

  function getActiveFor(mode, charId) {
    var data = read();
    var modeOk = function (p) {
      if (!p) return false;
      return mode === 'offline' ? p.offline !== false : p.online !== false;
    };
    try {
      var map = JSON.parse(localStorage.getItem('nano_chat_preset_bindings_v1') || '{}') || {};
      var bound = charId ? map[String(charId)] : '';
      if (bound) {
        var bp = data.presets.filter(function (x) { return x.id === bound; })[0];
        if (bp && modeOk(bp)) return bp;
      }
    } catch (e) {}
    var id = mode === 'offline' ? data.activeOfflineId : data.activeOnlineId;
    if (!id) return null;
    var found = data.presets.filter(function (p) { return p.id === id; })[0] || null;
    return modeOk(found) ? found : null;
  }

  function nowText() {
    try {
      var d = new Date();
      return d.toLocaleDateString() + ' ' + d.toLocaleTimeString();
    } catch (e) { return ''; }
  }

  function renderText(text, ctx) {
    ctx = ctx || {};
    var s = str(text);
    var map = {
      char: ctx.char || ctx.charName || '',
      user: ctx.user || ctx.userName || '',
      description: ctx.description || ctx.charSetting || '',
      charSetting: ctx.charSetting || ctx.description || '',
      personality: ctx.personality || '',
      scenario: ctx.scenario || '',
      persona: ctx.persona || ctx.personaDescription || '',
      userSetting: ctx.userSetting || ctx.persona || ctx.personaDescription || '',
      userPersona: ctx.userSetting || ctx.persona || ctx.personaDescription || '',
      worldbook: ctx.worldbook || ctx.worldInfo || '',
      worldInfo: ctx.worldbook || ctx.worldInfo || '',
      memory: ctx.memory || '',
      charState: ctx.charState || ctx.state || '',
      state: ctx.charState || ctx.state || '',
      mesExamples: ctx.mesExamples || ctx.examples || '',
      charPrompt: ctx.charPrompt || '',
      time: ctx.time || new Date().toLocaleTimeString(),
      date: ctx.date || new Date().toLocaleDateString(),
      datetime: ctx.datetime || nowText()
    };
    Object.keys(map).forEach(function (k) {
      var re = new RegExp('\\{\\{\\s*' + k + '\\s*\\}\\}', 'gi');
      s = s.replace(re, function () { return String(map[k] || ''); });
    });
    return s;
  }

  // 标准酒馆占位：Nano 的默认系统提示已经自动注入这些内容，占位块只表示位置/导出兼容。
  var ST_POSITION_MARKERS = ['worldInfoBefore', 'worldInfoAfter', 'charDescription', 'charPersonality', 'scenario', 'personaDescription', 'dialogueExamples', 'chatHistory'];
  function markerContent(b, ctx) {
    if (!b) return '';
    var id = str(b.identifier || '');
    if (id === 'charSetting') return ctx.charSetting || ctx.description || '';
    if (id === 'userSetting') return ctx.userSetting || ctx.persona || ctx.personaDescription || '';
    if (id === 'worldbook') return ctx.worldbook || ctx.worldInfo || '';
    if (id === 'charState') return ctx.charState || ctx.state || '';
    if (id === 'time') return ctx.time || nowText();
    if (ST_POSITION_MARKERS.indexOf(id) >= 0) return '';
    // 自定义占位块：内容可编辑，按普通块注入
    return b.content || '';
  }

  function compileBlocks(p, ctx) {
    if (!p) return '';
    ctx = ctx || {};
    var ordered = (p.blocks || []).filter(function (b) {
      if (!b || b.enabled === false) return false;
      if (b.marker) return str(markerContent(b, ctx)).trim();
      return str(b.content).trim();
    });
    if (!ordered.length) return '';
    var out = ordered.map(function (b) {
      var raw = b.marker ? markerContent(b, ctx) : b.content;
      var content = renderText(raw, ctx).trim();
      if (!content) return '';
      return content;
    }).filter(Boolean);
    return out.join('\n\n');
  }

  // 提取 Nano 专用预设覆盖值：只返回预设里真正填写的项（留空=跟随设置）。
  function getNanoOverrides(p, ctx) {
    var out = {};
    if (!p) return out;
    var wc = parseInt(p.wordCount, 10);
    if (isFinite(wc) && wc > 0) out.wordCount = Math.max(100, Math.min(50000, wc));
    var per = str(p.person).trim();
    if (per && /^(auto|first|second|third)$/i.test(per)) out.person = per.toLowerCase();
    var cot = renderText(str(p.cot), ctx || {}).trim();
    if (cot) out.cot = cot;
    return out;
  }

  function buildBlock(p, mode, ctx) {
    if (!p) return '';
    var name = p.name || '自定义预设';
    var parts = [];
    if (str(p.main).trim()) parts.push('【对话预设 · ' + name + ' · 主指令】\n' + renderText(p.main, ctx).trim());
    if (str(p.rules).trim()) parts.push('【对话预设 · ' + name + ' · 规则与文风】\n' + renderText(p.rules, ctx).trim());
    var compiled = compileBlocks(p, ctx);
    if (compiled) {
      parts.push('【酒馆预设 · ' + name + ' · Prompt 块】\n' + compiled);
    }
    var ov = getNanoOverrides(p, ctx);
    var nanoParts = [];
    if (ov.wordCount) {
      nanoParts.push('目标字数（预设优先，覆盖设置）：本次回复正文不少于约 ' + ov.wordCount + ' 字、目标 ' + ov.wordCount + ' 字；必须写满后再收尾，不得只写几百字就停下或省略。');
    }
    if (ov.person) {
      var pm = { auto: '由模型根据上下文自然决定', first: '第一人称（我）', second: '第二人称（你）', third: '第三人称（他/她/角色名）' };
      nanoParts.push('人称要求（预设优先，覆盖设置）：' + (pm[ov.person] || pm.auto) + '。');
    }
    if (ov.cot) {
      nanoParts.push('思维链：已由本预设覆盖配置（详见系统提示中的思维链预设段落，必须严格按它逐项读取并输出 <think>）。');
    }
    if (nanoParts.length) {
      parts.push('【Nano 专用预设 · ' + name + ' · 覆盖线上/线下设置】\n' + nanoParts.join('\n'));
    }
    return parts.join('\n\n');
  }

  function buildPost(p, ctx) {
    if (!p || !str(p.post).trim()) return '';
    return '【对话预设 · ' + (p.name || '自定义预设') + ' · 末尾强指令（优先级高，必须执行）】\n' + renderText(p.post, ctx).trim();
  }

  function parseStop(v) {
    if (Array.isArray(v)) return v.map(str).map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 8);
    return str(v).split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 8);
  }

  function getParams(p) {
    if (!p) return null;
    var out = {};
    if (p.temperature !== '' && p.temperature != null) {
      var t = parseFloat(p.temperature);
      if (isFinite(t)) out.temperature = Math.max(0, Math.min(2, t));
    }
    if (p.topP !== '' && p.topP != null) {
      var tp = parseFloat(p.topP);
      if (isFinite(tp)) out.topP = Math.max(0, Math.min(1, tp));
    }
    if (p.frequencyPenalty !== '' && p.frequencyPenalty != null) {
      var fp = parseFloat(p.frequencyPenalty);
      if (isFinite(fp)) out.frequencyPenalty = Math.max(-2, Math.min(2, fp));
    }
    if (p.presencePenalty !== '' && p.presencePenalty != null) {
      var pp = parseFloat(p.presencePenalty);
      if (isFinite(pp)) out.presencePenalty = Math.max(-2, Math.min(2, pp));
    }
    if (p.maxTokens !== '' && p.maxTokens != null) {
      var m = parseInt(p.maxTokens, 10);
      if (isFinite(m) && m > 0) out.maxTokens = m;
    }
    var stop = parseStop(p.stop);
    if (stop.length) out.stop = stop;
    return out;
  }

  function isSillyTavernPreset(obj) {
    if (!obj || typeof obj !== 'object') return false;
    if (Array.isArray(obj.blocks)) return false;
    var src = (obj.preset && typeof obj.preset === 'object' && Array.isArray(obj.preset.prompts)) ? obj.preset : obj;
    if (Array.isArray(src.prompts) && src.prompts.some(function (p) { return p && (p.identifier || p.name) && ('content' in p || 'marker' in p || 'system_prompt' in p); })) return true;
    if (Array.isArray(src.prompt_order) && src.prompt_order.length) return true;
    return false;
  }

  function fromSillyTavern(obj, fileName) {
    var src = (obj && obj.preset && typeof obj.preset === 'object' && (Array.isArray(obj.preset.prompts) || Array.isArray(obj.preset.prompt_order))) ? obj.preset : obj;
    src = src || {};
    var rawPrompts = Array.isArray(src.prompts) ? src.prompts.filter(function (p) { return p && typeof p === 'object'; }) : [];
    var byId = {};
    rawPrompts.forEach(function (p, idx) {
      var id = str(p.identifier || p.id || p.name || ('block_' + idx));
      if (!byId[id]) byId[id] = p;
    });
    var orderEntries = [];
    if (Array.isArray(src.prompt_order) && src.prompt_order.length) {
      var first = src.prompt_order[0];
      if (first && Array.isArray(first.order)) orderEntries = first.order;
      else if (first && (first.identifier || first.id)) orderEntries = src.prompt_order;
      else {
        // 可能有多组角色顺序：合并所有出现的 identifier，取第一个出现的
        src.prompt_order.forEach(function (grp) {
          if (grp && Array.isArray(grp.order)) grp.order.forEach(function (o) { orderEntries.push(o); });
        });
      }
    }
    var used = {};
    var blocks = [];
    function pushBlock(p, enabledOverride) {
      var id = str(p.identifier || p.id || p.name || '').trim() || ('block_' + blocks.length);
      if (used[id]) id = id + '_' + blocks.length;
      used[id] = true;
      var marker = p.marker === true || MARKER_IDS.indexOf(str(p.identifier || '')) >= 0 || MARKER_IDS.indexOf(str(p.name || '')) >= 0;
      blocks.push(normalizeBlock({
        id: 'st_' + blocks.length,
        identifier: id,
        name: p.name || p.identifier || id,
        role: p.role || 'system',
        content: p.content || '',
        enabled: enabledOverride !== false && p.enabled !== false,
        marker: marker,
        injection_position: p.injection_position,
        injection_depth: p.injection_depth,
        injection_order: p.injection_order,
        system_prompt: p.system_prompt
      }, blocks.length));
    }
    orderEntries.forEach(function (o) {
      if (!o) return;
      var id = str(o.identifier || o.id || '').trim();
      if (!id || !byId[id]) return;
      if (used[id]) return;
      pushBlock(byId[id], o.enabled !== false);
    });
    rawPrompts.forEach(function (p, idx) {
      var id = str(p.identifier || p.id || p.name || ('block_' + idx)).trim();
      if (used[id]) return;
      if (id && byId[id] && byId[id] !== p) return;
      pushBlock(p, p.enabled !== false);
    });
    var baseName = str(src.name || src.preset_name || '').trim();
    if (!baseName && fileName) baseName = str(fileName).replace(/\.[^.]+$/, '');
    var regexScripts = extractRegexScripts(src);
    if (!regexScripts.length) regexScripts = extractRegexScripts(obj);
    var params = {
      temperature: numOrBlank(src.temperature),
      topP: numOrBlank(src.top_p != null ? src.top_p : src.topP),
      frequencyPenalty: numOrBlank(src.frequency_penalty != null ? src.frequency_penalty : src.frequencyPenalty),
      presencePenalty: numOrBlank(src.presence_penalty != null ? src.presence_penalty : src.presencePenalty),
      maxTokens: numOrBlank(src.openai_max_tokens != null ? src.openai_max_tokens : (src.max_tokens != null ? src.max_tokens : src.max_completion_tokens)),
      stop: Array.isArray(src.stop) ? src.stop.join('\n') : str(src.stop),
      wordCount: numOrBlank(src.nanoWordCount != null ? src.nanoWordCount : src.wordCount),
      person: str(src.nanoPerson != null ? src.nanoPerson : (src.person || '')).trim(),
      cot: str(src.nanoCot != null ? src.nanoCot : (src.cot || ''))
    };
    return normalize(Object.assign({ name: baseName || '酒馆预设', online: true, offline: true, st: true, blocks: blocks, regexEnabled: true, regexScripts: regexScripts }, params));
  }

  function toSillyTavern(p) {
    p = normalize(p);
    var blocks = (p.blocks || []).slice();
    if (!blocks.some(function (b) { return str(b.content).trim() && !b.marker; })) {
      if (str(p.main).trim()) blocks.unshift(normalizeBlock({ identifier: 'main', name: 'Main Prompt', role: 'system', content: p.main }, 0));
      if (str(p.rules).trim()) blocks.push(normalizeBlock({ identifier: 'nanoRules', name: 'Nano Rules', role: 'system', content: p.rules }, blocks.length));
      if (str(p.post).trim()) blocks.push(normalizeBlock({ identifier: 'jailbreak', name: 'Post History Instructions', role: 'system', content: p.post }, blocks.length));
    }
    var prompts = blocks.map(function (b) {
      return {
        identifier: b.identifier,
        name: b.name,
        role: b.role,
        content: b.content,
        system_prompt: b.system_prompt !== false,
        marker: b.marker === true,
        injection_position: b.injection_position,
        injection_depth: b.injection_depth,
        injection_order: b.injection_order
      };
    });
    var order = blocks.map(function (b) { return { identifier: b.identifier, enabled: b.enabled !== false }; });
    var out = {
      name: p.name,
      temperature: Number(p.temperature) || 0.7,
      top_p: p.topP === '' ? 1 : Number(p.topP),
      frequency_penalty: p.frequencyPenalty === '' ? 0 : Number(p.frequencyPenalty),
      presence_penalty: p.presencePenalty === '' ? 0 : Number(p.presencePenalty),
      openai_max_tokens: p.maxTokens === '' ? 300 : Number(p.maxTokens),
      max_tokens: p.maxTokens === '' ? 300 : Number(p.maxTokens),
      prompts: prompts,
      prompt_order: [{ character_id: 100000, order: order }],
      nanoWordCount: p.wordCount === '' ? '' : Number(p.wordCount),
      nanoPerson: p.person || '',
      nanoCot: p.cot || ''
    };
    if (str(p.stop).trim()) out.stop = parseStop(p.stop);
    if (p.regexScripts && p.regexScripts.length) {
      out.regex_scripts = p.regexScripts.map(function (r) {
        return {
          id: r.id,
          scriptName: r.name,
          findRegex: r.findRegex,
          replaceString: r.replaceString,
          placement: (r.placement && r.placement.length) ? r.placement : ['AI_OUTPUT'],
          disabled: r.enabled === false,
          markdownOnly: r.markdownOnly === true,
          promptOnly: r.promptOnly === true,
          trimStrings: r.trimStrings || []
        };
      });
    }
    return out;
  }

  function sanitizeContent(c) {
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) {
      return c.map(function (part) {
        if (!part) return '';
        if (typeof part === 'string') return part;
        if (part.type === 'text') return str(part.text);
        if (part.type === 'image_url') return '[图片]';
        return '[附件]';
      }).filter(Boolean).join('\n');
    }
    return str(c);
  }

  var COMPRESS_KEY = 'nano_context_compress_v1';
  function clampInt(v, min, max, def) {
    var n = parseInt(v, 10);
    if (!isFinite(n)) return def;
    return Math.max(min, Math.min(max, n));
  }
  function defaultCompressConfig() {
    return { enabled: true, keepRecent: 24, olderKeep: 48, snippetChars: 80 };
  }
  function getCompressConfig() {
    var cfg = defaultCompressConfig();
    try {
      var raw = localStorage.getItem(COMPRESS_KEY);
      if (raw) {
        var o = JSON.parse(raw);
        if (o && typeof o === 'object') {
          if (typeof o.enabled === 'boolean') cfg.enabled = o.enabled;
          cfg.keepRecent = clampInt(o.keepRecent, 4, 100, cfg.keepRecent);
          cfg.olderKeep = clampInt(o.olderKeep, 0, 200, cfg.olderKeep);
          cfg.snippetChars = clampInt(o.snippetChars, 20, 200, cfg.snippetChars);
        }
      }
    } catch (e) {}
    return cfg;
  }
  function setCompressConfig(patch) {
    var cfg = getCompressConfig();
    if (patch && typeof patch === 'object') {
      if (typeof patch.enabled === 'boolean') cfg.enabled = patch.enabled;
      if (patch.keepRecent != null) cfg.keepRecent = clampInt(patch.keepRecent, 4, 100, cfg.keepRecent);
      if (patch.olderKeep != null) cfg.olderKeep = clampInt(patch.olderKeep, 0, 200, cfg.olderKeep);
      if (patch.snippetChars != null) cfg.snippetChars = clampInt(patch.snippetChars, 20, 200, cfg.snippetChars);
    }
    try { localStorage.setItem(COMPRESS_KEY, JSON.stringify(cfg)); } catch (e) {}
    return cfg;
  }
  function messageTextForSummary(c) {
    return sanitizeContent(c).replace(/\s+/g, ' ').trim();
  }
  // 对话压缩发送：最近 N 条保留原文；更早的消息压缩成「角色/用户：短片段」摘要；
  // 超过 olderKeep 上限的更早内容直接省略，由长期记忆与动态状态承接。
  function compressHistory(messages, opts) {
    opts = opts || {};
    var cfg = opts.config || getCompressConfig();
    var list = Array.isArray(messages) ? messages : [];
    var result = { messages: list, changed: false, info: null };
    if (!cfg || cfg.enabled === false) return result;
    var keepRecent = clampInt(cfg.keepRecent, 4, 100, 24);
    var olderKeep = clampInt(cfg.olderKeep, 0, 200, 48);
    var snippetChars = clampInt(cfg.snippetChars, 20, 200, 80);
    if (list.length <= keepRecent) return result;
    var recentStart = list.length - keepRecent;
    var olderAll = list.slice(0, recentStart);
    var totalOlder = olderAll.length;
    var older = olderKeep > 0 ? olderAll.slice(-olderKeep) : [];
    var charName = opts.charName || '角色';
    var userName = opts.userName || '用户';
    var lines = [];
    older.forEach(function (m) {
      if (!m) return;
      var role = str(m.role);
      var label = role === 'assistant' ? charName : (role === 'system' ? '系统' : userName);
      var text = messageTextForSummary(m.content);
      if (!text) return;
      if (text.length > snippetChars) text = text.slice(0, snippetChars) + '…';
      lines.push(label + '：' + text);
    });
    if (!lines.length) return result;
    var dropped = Math.max(0, totalOlder - older.length);
    var summaryText = '【对话压缩 · 更早的 ' + totalOlder + ' 条消息的摘要（已压缩成关键片段；更早内容以长期记忆和动态状态为准）】'
      + (dropped ? '\n（其中最早 ' + dropped + ' 条已省略，只保留长期记忆里的要点）' : '')
      + '\n' + lines.join('\n');
    var recent = list.slice(recentStart);
    var compression = {
      enabled: true,
      originalCount: list.length,
      sentCount: 1 + recent.length,
      compressedCount: totalOlder,
      keptOlderCount: older.length,
      droppedCount: dropped,
      keepRecent: keepRecent,
      olderKeep: olderKeep,
      snippetChars: snippetChars
    };
    var out = [{ role: 'system', content: summaryText, __compressed: true, __compressedCount: totalOlder, __droppedCount: dropped }].concat(recent);
    try {
      var beforeText = list.map(function (m) { return messageTextForSummary(m && m.content); }).join('\n');
      var afterText = out.map(function (m) { return messageTextForSummary(m && m.content); }).join('\n');
      compression.originalChars = beforeText.length;
      compression.sentChars = afterText.length;
      compression.savedChars = Math.max(0, beforeText.length - afterText.length);
      compression.savedTokens = Math.max(0, estimateTokens(beforeText) - estimateTokens(afterText));
    } catch (e) {}
    result.messages = out;
    result.changed = true;
    result.info = compression;
    return result;
  }

  function estimateTokens(text) {
    var s = str(text);
    if (!s) return 0;
    var cjk = (s.match(/[\u3400-\u9FFF\uF900-\uFAFF\u3040-\u30FF\uAC00-\uD7AF]/g) || []).length;
    var ascii = (s.match(/[A-Za-z0-9_]/g) || []).length;
    var other = Math.max(0, s.length - cjk - ascii);
    return Math.max(1, Math.ceil(cjk * 0.85 + ascii / 4 + other / 2));
  }
  function estimateContentTokens(content) {
    if (typeof content === 'string') return estimateTokens(content);
    if (Array.isArray(content)) {
      var total = 0;
      content.forEach(function (part) {
        if (!part) return;
        if (typeof part === 'string') { total += estimateTokens(part); return; }
        if (part.type === 'text') { total += estimateTokens(part.text || ''); return; }
        if (part.type === 'image_url' || part.type === 'image') { total += 1024; return; }
        total += 32;
      });
      return total;
    }
    return estimateTokens(sanitizeContent(content));
  }
  function numField(v) {
    if (v === '' || v == null) return null;
    var n = Number(v);
    return isFinite(n) && n >= 0 ? n : null;
  }
  function normalizeUsage(u) {
    if (!u || typeof u !== 'object') return null;
    var p = numField(u.prompt_tokens != null ? u.prompt_tokens : (u.input_tokens != null ? u.input_tokens : u.promptTokens));
    var c = numField(u.completion_tokens != null ? u.completion_tokens : (u.output_tokens != null ? u.output_tokens : u.completionTokens));
    var t = numField(u.total_tokens != null ? u.total_tokens : u.totalTokens);
    var cached = numField(u.cache_read_input_tokens != null ? u.cache_read_input_tokens : (u.prompt_tokens_details && u.prompt_tokens_details.cached_tokens));
    if (p == null && c == null && t == null) return null;
    if (t == null && p != null && c != null) t = p + c;
    return { promptTokens: p, completionTokens: c, totalTokens: t, cachedTokens: cached || 0 };
  }
  function normalizeWorldbookEntry(x) {
    if (!x || typeof x !== 'object') return null;
    var content = str(x.content).slice(0, 12000);
    var title = str(x.title).trim();
    var keywords = str(x.keywords || '');
    var matched = Array.isArray(x.matchedKeywords) ? x.matchedKeywords.map(str).filter(Boolean).slice(0, 20) : [];
    return {
      worldId: str(x.worldId),
      worldName: str(x.worldName || x.world || '未命名世界书').trim() || '未命名世界书',
      worldScope: str(x.worldScope || x.scope || 'global'),
      title: title,
      keywords: keywords,
      matchedKeywords: matched,
      trigger: str(x.trigger || ''),
      position: str(x.position || 'after_char'),
      forced: x.forced === true,
      chars: content.length,
      tokens: estimateTokens((title ? title + '\n' : '') + content),
      content: content,
      count: Math.max(1, parseInt(x.count, 10) || 1)
    };
  }
  function normalizeWorldbooks(list) {
    var out = [], seen = {};
    (Array.isArray(list) ? list : []).forEach(function (x) {
      var n = normalizeWorldbookEntry(x);
      if (!n) return;
      var key = n.worldId + '|' + n.worldName + '|' + n.title + '|' + n.keywords + '|' + n.content.slice(0, 120);
      if (seen[key]) { seen[key].count += 1; return; }
      seen[key] = n;
      out.push(n);
    });
    return out;
  }

  var DEBUG_SCOPE_PREFIX = 'nano_prompt_debug_scope_v1:';
  var DEBUG_SCOPE_INDEX_KEY = 'nano_prompt_debug_scope_index_v1';
  var MAX_DEBUG_SCOPES = 8;
  var lastDebug = null;
  var lastDebugByScope = {};

  function rememberDebugScope(scope) {
    try {
      var arr = [];
      try { arr = JSON.parse(localStorage.getItem(DEBUG_SCOPE_INDEX_KEY) || '[]'); } catch (e) { arr = []; }
      if (!Array.isArray(arr)) arr = [];
      arr = arr.filter(function (x) { return x && x !== scope; });
      arr.push(scope);
      while (arr.length > MAX_DEBUG_SCOPES) {
        var old = arr.shift();
        try { idbDel(DEBUG_SCOPE_PREFIX + old); } catch (e) {}
      }
      localStorage.setItem(DEBUG_SCOPE_INDEX_KEY, JSON.stringify(arr));
    } catch (e) {}
  }

  function persistDebug(data, updateGlobal) {
    try {
      if (updateGlobal) {
        lastDebug = data;
        try { window.__nanoLastPromptDebug = data; } catch (e) {}
        idbSet(DEBUG_KEY, data).then(function (ok) {
          if (ok) { try { localStorage.removeItem(DEBUG_KEY); } catch (e) {} }
        });
      }
      if (data && data.scope) {
        lastDebugByScope[data.scope] = data;
        idbSet(DEBUG_SCOPE_PREFIX + data.scope, data);
        rememberDebugScope(data.scope);
      }
    } catch (e) {}
  }

  function recordDebug(info) {
    try {
      info = info || {};
      var systemStr = str(info.system);
      var rawMessages = Array.isArray(info.messages) ? info.messages : [];
      // 线上 history[0] 通常就是 system prompt 本身，调试记录里已经单独展示，
      // 这里去掉重复项，避免 Token 估算把系统提示词算两遍。
      if (rawMessages.length && rawMessages[0] && str(rawMessages[0].role) === 'system' &&
          sanitizeContent(rawMessages[0].content).trim() === systemStr.trim()) {
        rawMessages = rawMessages.slice(1);
      }
      var worldbooks = normalizeWorldbooks(info.worldbooks);
      var sysTokens = estimateTokens(systemStr);
      var msgTokens = 0;
      var sanitizedMessages = rawMessages.slice(-100).map(function (m) {
        msgTokens += estimateContentTokens(m && m.content);
        return { role: str(m && m.role), content: sanitizeContent(m && m.content).slice(0, 12000) };
      });
      var wbTokens = worldbooks.reduce(function (s, w) { return s + (w.tokens || 0); }, 0);
      var data = {
        id: 'dbg_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
        time: Date.now(),
        scope: str(info.scope),
        mode: info.mode || 'online',
        charName: str(info.charName),
        model: str(info.model),
        preset: str(info.preset),
        params: info.params || null,
        system: systemStr.slice(0, 160000),
        messages: sanitizedMessages,
        worldbooks: worldbooks,
        stats: {
          systemChars: systemStr.length,
          systemTokens: sysTokens,
          messageCount: rawMessages.length,
          messageTokens: msgTokens,
          worldbookCount: worldbooks.length,
          worldbookTokens: wbTokens
        },
        estimated: {
          promptTokens: sysTokens + msgTokens,
          completionTokens: 0,
          totalTokens: sysTokens + msgTokens
        },
        usage: normalizeUsage(info.usage),
        compression: (info.compression && typeof info.compression === 'object') ? info.compression : null,
        durationMs: 0,
        finish: '',
        responseChars: 0,
        error: ''
      };
      // 调试面板可能很大，放 IndexedDB，不能再塞 localStorage 把配额占满。
      persistDebug(data, true);
      return data.id;
    } catch (e) { return ''; }
  }

  function findDebugById(id, scope) {
    if (id && lastDebug && lastDebug.id === id) return lastDebug;
    if (scope && lastDebugByScope[scope] && (!id || lastDebugByScope[scope].id === id)) return lastDebugByScope[scope];
    var keys = Object.keys(lastDebugByScope);
    for (var i = 0; i < keys.length; i++) {
      var d = lastDebugByScope[keys[i]];
      if (d && d.id === id) return d;
    }
    if (scope && lastDebug && lastDebug.scope === scope) return lastDebug;
    return null;
  }

  function updateDebug(id, patch) {
    try {
      patch = patch || {};
      var d = findDebugById(str(id), str(patch.scope));
      if (!d) return false;
      if (patch.usage) {
        var u = normalizeUsage(patch.usage);
        if (u) d.usage = u;
      }
      if (patch.finish != null) d.finish = str(patch.finish);
      if (patch.error != null) d.error = str(patch.error).slice(0, 600);
      if (patch.responseText != null) {
        var rt = str(patch.responseText);
        d.responseChars = rt.length;
        d.estimated = d.estimated || {};
        d.estimated.completionTokens = estimateTokens(rt);
        d.estimated.totalTokens = (d.estimated.promptTokens || 0) + d.estimated.completionTokens;
      }
      if (patch.durationMs != null && patch.durationMs >= 0) d.durationMs = Number(patch.durationMs) || 0;
      else if (!d.durationMs) d.durationMs = Math.max(0, Date.now() - (Number(d.time) || Date.now()));
      persistDebug(d, !!(lastDebug && lastDebug.id === d.id));
      return true;
    } catch (e) { return false; }
  }

  function readDebug() {
    var fromLocal = function () {
      try {
        var raw = localStorage.getItem(DEBUG_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (e) { return null; }
    };
    if (!idbSupported()) return Promise.resolve(lastDebug || fromLocal());
    return idbGet(DEBUG_KEY).then(function (d) {
      return d || lastDebug || fromLocal();
    }).catch(function () { return lastDebug || fromLocal(); });
  }

  function readDebugFor(scope) {
    scope = str(scope);
    if (!scope) return readDebug();
    if (lastDebugByScope[scope]) return Promise.resolve(lastDebugByScope[scope]);
    var fallback = function () {
      return lastDebugByScope[scope] || ((lastDebug && (!lastDebug.scope || lastDebug.scope === scope)) ? lastDebug : null);
    };
    if (!idbSupported()) return Promise.resolve(fallback());
    return Promise.all([idbGet(DEBUG_SCOPE_PREFIX + scope), idbGet(DEBUG_KEY)]).then(function (arr) {
      var d = arr[0];
      if (!d && arr[1] && (!arr[1].scope || arr[1].scope === scope)) d = arr[1];
      if (d) lastDebugByScope[scope] = d;
      return d || null;
    }).catch(function () { return fallback(); });
  }

  window.NanoChatPresets = {
    STORAGE_KEY: STORAGE_KEY,
    DEBUG_KEY: DEBUG_KEY,
    DEBUG_SCOPE_PREFIX: DEBUG_SCOPE_PREFIX,
    estimateTokens: estimateTokens,
    estimateContentTokens: estimateContentTokens,
    normalizeUsage: normalizeUsage,
    COMPRESS_KEY: COMPRESS_KEY,
    defaultCompressConfig: defaultCompressConfig,
    getCompressConfig: getCompressConfig,
    setCompressConfig: setCompressConfig,
    compressHistory: compressHistory,
    updateDebug: updateDebug,
    readDebugFor: readDebugFor,
    get lastWriteOk() { return lastWriteOk; },
    get lastWriteError() { return lastWriteError; },
    ready: ready,
    flush: flush,
    MARKER_IDS: MARKER_IDS,
    uid: uid,
    normalize: normalize,
    normalizeBlock: normalizeBlock,
    markerContent: markerContent,
    ST_POSITION_MARKERS: ST_POSITION_MARKERS,
    read: read,
    write: write,
    list: list,
    create: create,
    active: active,
    getActiveFor: getActiveFor,
    renderText: renderText,
    compileBlocks: compileBlocks,
    buildBlock: buildBlock,
    buildPost: buildPost,
    parseStop: parseStop,
    getParams: getParams,
    getNanoOverrides: getNanoOverrides,
    isSillyTavernPreset: isSillyTavernPreset,
    fromSillyTavern: fromSillyTavern,
    toSillyTavern: toSillyTavern,
    isRegexFile: isRegexFile,
    extractRegexScripts: extractRegexScripts,
    normalizeRegexList: normalizeRegexList,
    normalizeRegexScript: normalizeRegexScript,
    recordDebug: recordDebug,
    readDebug: readDebug
  };
})();
