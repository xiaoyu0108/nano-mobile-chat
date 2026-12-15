(function () {
  'use strict';

  var STORAGE_KEY = 'nano_chat_presets_v1';
  var DEBUG_KEY = 'nano_last_prompt_debug_v1';
  var MARKER_IDS = ['worldInfoBefore', 'worldInfoAfter', 'charDescription', 'charPersonality', 'scenario', 'personaDescription', 'dialogueExamples', 'chatHistory'];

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
      collapsed: b.collapsed === true
    };
  }

  function normalize(p) {
    p = p && typeof p === 'object' ? p : {};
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
      blocks: Array.isArray(p.blocks) ? p.blocks.map(normalizeBlock).filter(Boolean) : []
    };
  }

  function read() {
    var data = { activeId: '', activeOnlineId: '', activeOfflineId: '', presets: [] };
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          data.activeId = str(parsed.activeId);
          data.activeOnlineId = parsed.activeOnlineId !== undefined ? str(parsed.activeOnlineId) : data.activeId;
          data.activeOfflineId = parsed.activeOfflineId !== undefined ? str(parsed.activeOfflineId) : data.activeId;
          data.presets = Array.isArray(parsed.presets) ? parsed.presets.map(normalize) : [];
        }
      }
    } catch (e) { data = { activeId: '', activeOnlineId: '', activeOfflineId: '', presets: [] }; }
    var has = function (id) { return !!id && data.presets.some(function (p) { return p.id === id; }); };
    if (data.activeOnlineId && !has(data.activeOnlineId)) data.activeOnlineId = '';
    if (data.activeOfflineId && !has(data.activeOfflineId)) data.activeOfflineId = '';
    data.activeId = data.activeOnlineId || data.activeOfflineId || '';
    return data;
  }

  function write(data) {
    data = data && typeof data === 'object' ? data : { presets: [] };
    data.presets = Array.isArray(data.presets) ? data.presets.map(normalize) : [];
    data.activeOnlineId = str(data.activeOnlineId);
    data.activeOfflineId = str(data.activeOfflineId);
    data.activeId = data.activeOnlineId || data.activeOfflineId || '';
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch (e) {}
    return data;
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
    try {
      var map = JSON.parse(localStorage.getItem('nano_chat_preset_bindings_v1') || '{}') || {};
      var bound = charId ? map[String(charId)] : '';
      if (bound) {
        var bp = data.presets.filter(function (x) { return x.id === bound; })[0];
        if (bp) return bp;
      }
    } catch (e) {}
    var id = mode === 'offline' ? data.activeOfflineId : data.activeOnlineId;
    if (!id) return null;
    return data.presets.filter(function (p) { return p.id === id; })[0] || null;
  }

  function renderText(text, ctx) {
    ctx = ctx || {};
    var s = str(text);
    var map = {
      char: ctx.char || ctx.charName || '',
      user: ctx.user || ctx.userName || '',
      description: ctx.description || '',
      personality: ctx.personality || '',
      scenario: ctx.scenario || '',
      persona: ctx.persona || ctx.personaDescription || '',
      mesExamples: ctx.mesExamples || ctx.examples || '',
      charPrompt: ctx.charPrompt || '',
      userPersona: ctx.persona || '',
      time: new Date().toLocaleTimeString(),
      date: new Date().toLocaleDateString()
    };
    Object.keys(map).forEach(function (k) {
      var re = new RegExp('\\{\\{\\s*' + k + '\\s*\\}\\}', 'gi');
      s = s.replace(re, function () { return String(map[k] || ''); });
    });
    return s;
  }

  function compileBlocks(p, ctx) {
    if (!p) return '';
    var pool = (p.blocks || []).filter(function (b) {
      return b && b.enabled !== false && !b.marker && str(b.content).trim();
    });
    if (!pool.length) return '';
    var ordered = pool.slice();
    // ST 兼容：尽量保持录入顺序；同 injection_order 的按原顺序稳定排序
    ordered.forEach(function (b, i) { b.__i = i; });
    var out = ordered.map(function (b) {
      var content = renderText(b.content, ctx).trim();
      if (!content) return '';
      var role = b.role && b.role !== 'system' ? ('[' + b.role + '] ') : '';
      return content;
    }).filter(Boolean);
    return out.join('\n\n');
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
    var params = {
      temperature: numOrBlank(src.temperature),
      topP: numOrBlank(src.top_p != null ? src.top_p : src.topP),
      frequencyPenalty: numOrBlank(src.frequency_penalty != null ? src.frequency_penalty : src.frequencyPenalty),
      presencePenalty: numOrBlank(src.presence_penalty != null ? src.presence_penalty : src.presencePenalty),
      maxTokens: numOrBlank(src.openai_max_tokens != null ? src.openai_max_tokens : (src.max_tokens != null ? src.max_tokens : src.max_completion_tokens)),
      stop: Array.isArray(src.stop) ? src.stop.join('\n') : str(src.stop)
    };
    return normalize(Object.assign({ name: baseName || '酒馆预设', online: true, offline: true, st: true, blocks: blocks }, params));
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
      prompt_order: [{ character_id: 100000, order: order }]
    };
    if (str(p.stop).trim()) out.stop = parseStop(p.stop);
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

  function recordDebug(info) {
    try {
      info = info || {};
      var data = {
        time: Date.now(),
        mode: info.mode || 'online',
        charName: str(info.charName),
        model: str(info.model),
        preset: str(info.preset),
        params: info.params || null,
        system: str(info.system).slice(0, 160000),
        messages: (Array.isArray(info.messages) ? info.messages : []).slice(-100).map(function (m) {
          return { role: str(m && m.role), content: sanitizeContent(m && m.content).slice(0, 12000) };
        })
      };
      localStorage.setItem(DEBUG_KEY, JSON.stringify(data));
      try { window.__nanoLastPromptDebug = data; } catch (e) {}
    } catch (e) {}
  }

  function readDebug() {
    try {
      var raw = localStorage.getItem(DEBUG_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  window.NanoChatPresets = {
    STORAGE_KEY: STORAGE_KEY,
    DEBUG_KEY: DEBUG_KEY,
    MARKER_IDS: MARKER_IDS,
    uid: uid,
    normalize: normalize,
    normalizeBlock: normalizeBlock,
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
    isSillyTavernPreset: isSillyTavernPreset,
    fromSillyTavern: fromSillyTavern,
    toSillyTavern: toSillyTavern,
    recordDebug: recordDebug,
    readDebug: readDebug
  };
})();
