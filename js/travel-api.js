/* ============================================================
   js/travel-api.js — 「旅途」主 API / 生图 / 图库 / 向量化
   ------------------------------------------------------------
   配置来源（与 App「API」一致）：
     IndexedDB: nano_api_db  -> api_data -> key = 'nano_api_config'
       { mainUrl, mainKey, mainModel, imgUrl, imgKey, imgModel, imgSize }
     localStorage: nano_api_config（兜底）
   记忆配置（与 App「记忆」一致）：
     IndexedDB: nano_vector_memory_db -> config
       llmUrl / llmKey / llmModel / embUrl / embKey / embModel
   调用方式：
     TravelAPI.callChat({messages, json, maxTokens, temperature})
     TravelAPI.embed(text)
     TravelAPI.generateImage({prompt, charId, size})
   ============================================================ */
(function () {
  'use strict';
  if (window.NanoTravelAPI) return;

  // 一起去的生成中断：页面上的「中断」按钮调用 abortChat()，
  // 直接取消当前 fetch（父窗口代理通道也会在本地立即结束等待）。
  var activeChatAbort = null;
  function abortChat() {
    try { if (activeChatAbort) activeChatAbort.abort(); } catch (e) {}
    activeChatAbort = null;
  }

  function trim(u) { return String(u || '').trim().replace(/\/+$/, ''); }
  function uid(p) { return (p || 'ta') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  function openDB(name, version, upgrade) {
    return new Promise(function (resolve) {
      try {
        var req = version ? indexedDB.open(name, version) : indexedDB.open(name);
        req.onupgradeneeded = function (e) { try { upgrade && upgrade(e.target.result, e.target.transaction); } catch (err) {} };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { resolve(null); };
        req.onblocked = function () { resolve(null); };
      } catch (e) { resolve(null); }
    });
  }

  function readApiConfig() {
    return openDB('nano_api_db', 0, function (db) {
      if (!db.objectStoreNames.contains('api_data')) db.createObjectStore('api_data', { keyPath: 'key' });
    }).then(function (db) {
      return new Promise(function (resolve) {
        if (!db) { resolve(null); return; }
        try {
          var r = db.transaction('api_data', 'readonly').objectStore('api_data').get('nano_api_config');
          r.onsuccess = function () {
            var rec = r.result;
            var v = rec ? (rec.value && typeof rec.value === 'object' ? rec.value : rec) : null;
            if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) {} }
            resolve(v && typeof v === 'object' ? v : null);
            try { db.close(); } catch (e) {}
          };
          r.onerror = function () { resolve(null); try { db.close(); } catch (e) {} };
        } catch (e) { resolve(null); try { db.close(); } catch (e2) {} }
      });
    }).then(function (o) {
      if (!o) { try { o = JSON.parse(localStorage.getItem('nano_api_config') || 'null'); } catch (e) { o = null; } }
      if (o && o.value && typeof o.value === 'object' && !o.mainUrl) o = o.value;
      return o || {};
    }).catch(function () {
      try { return JSON.parse(localStorage.getItem('nano_api_config') || 'null') || {}; } catch (e) { return {}; }
    });
  }

  function readMemoryConfig() {
    return openDB('nano_vector_memory_db').then(function (db) {
      return new Promise(function (resolve) {
        if (!db) { resolve({}); return; }
        try {
          var tx = db.transaction('config', 'readonly');
          var st = tx.objectStore('config');
          var out = {};
          var keys = ['llmUrl', 'llmKey', 'llmModel', 'embUrl', 'embKey', 'embModel'];
          var left = keys.length;
          keys.forEach(function (k) {
            var r = st.get(k);
            r.onsuccess = function () { out[k] = r.result ? r.result.value : ''; if (--left === 0) { resolve(out); try { db.close(); } catch (e) {} } };
            r.onerror = function () { if (--left === 0) { resolve(out); try { db.close(); } catch (e) {} } };
          });
        } catch (e) { resolve({}); try { db.close(); } catch (e2) {} }
      });
    }).catch(function () { return {}; });
  }

  // 与主聊天保持一致：本地/局域网时把 localhost 换成当前主机
  function resolveApiHost(rawUrl) {
    try {
      var s = String(rawUrl || '').trim();
      if (!s) return s;
      var u = new URL(s);
      var host = u.hostname;
      var cur = window.location.hostname;
      var isLan = cur && (/^(localhost|127\.0\.0\.1|\[::1\]|::1)$/.test(cur) || /^10\./.test(cur) || /^192\.168\./.test(cur) || /^172\.(1[6-9]|2\d|3[01])\./.test(cur) || /\.local$/.test(cur));
      if ((host === 'localhost' || host === '127.0.0.1' || host === '[::1]') && isLan) u.hostname = cur;
      // new URL() 会带结尾斜杠，必须剥掉，否则后面拼 /v1 会变成 //v1，网关会返回网页。
      return u.toString().replace(/\/+$/, '').replace(/([^:])\/{2,}/g, '$1/');
    } catch (e) { return rawUrl; }
  }
  // 统一补全 /v1，兼容用户把完整端点填进配置
  function toV1Base(u) {
    var s = String(u || '').trim().replace(/\/+$/, '').replace(/([^:])\/{2,}/g, '$1/');
    s = s.replace(/\/chat\/completions$/i, '');
    s = s.replace(/\/embeddings$/i, '');
    s = s.replace(/\/images\/(generations|edits)$/i, '/v1');
    if (!/(?:\/v1|\/openai)$/i.test(s)) s = s + '/v1';
    return s;
  }
  function textEndpoint(base) {
    var u = trim(base);
    if (!u) return '';
    return toV1Base(resolveApiHost(u)) + '/chat/completions';
  }
  function imageEndpoint(base) {
    var u = trim(base);
    if (!u) return '';
    return toV1Base(resolveApiHost(u)) + '/images/generations';
  }
  function embedEndpoint(base) {
    var u = trim(base);
    if (!u) return '';
    return toV1Base(resolveApiHost(u)) + '/embeddings';
  }

  function waitParentResult(token, resultKey, timeout, signal) {
    return new Promise(function (resolve, reject) {
      var done = false;
      function finish(fromMsg, directResult) {
        if (done) return;
        done = true;
        window.removeEventListener('message', onMsg);
        if (signal) signal.removeEventListener('abort', onAbort);
        setTimeout(function () {
          try {
            if (directResult && typeof directResult === 'object') { resolve(directResult); return; }
            var raw = localStorage.getItem(resultKey);
            if (!raw) throw new Error('后台没有返回结果');
            localStorage.removeItem(resultKey);
            resolve(JSON.parse(raw));
          } catch (e) { reject(e); }
        }, fromMsg ? 40 : 0);
      }
      function onAbort() {
        if (done) return;
        done = true;
        window.removeEventListener('message', onMsg);
        try { if (window.parent && window.parent !== window) window.parent.postMessage({ type: 'chatApiAbort', token: token }, '*'); } catch (e) {}
        var e = new Error('已中断生成');
        e.aborted = true;
        reject(e);
      }
      function onMsg(ev) {
        if (!ev || !ev.data || ev.data.type !== 'chatApiDone' || ev.data.token !== token) return;
        // 结果会随消息一起返回；localStorage 满或不可用时也能拿到，避免白扣 API。
        finish(true, ev.data.result);
      }
      window.addEventListener('message', onMsg);
      if (signal) {
        if (signal.aborted) { onAbort(); return; }
        signal.addEventListener('abort', onAbort, { once: true });
      }
      setTimeout(function () {
        if (done) return;
        done = true;
        window.removeEventListener('message', onMsg);
        if (signal) signal.removeEventListener('abort', onAbort);
        var e = new Error('后台仍在生成，可稍后回来查看');
        e.background = true;
        reject(e);
      }, timeout || 120000);
    });
  }
  function requestViaParent(url, headers, body, token, resultKey, signal) {
    return new Promise(function (resolve, reject) {
      if (!(window.parent && window.parent !== window)) {
        reject(new Error('没有可用的代理窗口'));
        return;
      }
      setTimeout(function () {
        try {
          window.parent.postMessage({
            type: 'chatApiFetch', token: token, resultKey: resultKey,
            url: url, method: 'POST', headers: headers, body: body
          }, '*');
        } catch (e) { reject(e); return; }
        waitParentResult(token, resultKey, 120000, signal).then(function (r) {
          if (!r.ok) {
            var msg = r.error || ('HTTP ' + (r.status || ''));
            if (!r.error && r.text) msg += '\n' + String(r.text).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 400);
            reject(new Error(msg));
            return;
          }
          var txt = String(r.text || '');
          if (/^\s*<(?:!doctype\s+html|html[\s>])/i.test(txt)) {
            reject(new Error('API 地址返回了网页，不是接口。请检查主 API 地址（应填到 /v1）：' + url));
            return;
          }
          resolve(txt);
        }, reject);
      }, 20);
    });
  }
  function postJson(url, headers, body, tag, signal) {
    // 内嵌页面统一走父窗口代理，只发一次请求；避免「同页请求失败 → 父窗口再发一次」
    // 导致上游已经扣费但前端又重复扣一次。独立打开时才直连。
    function direct() {
      return fetch(url, { method: 'POST', headers: headers, body: body, signal: signal }).then(function (r) {
        return r.text().then(function (t) {
          if (!r.ok) {
            throw new Error('HTTP ' + r.status + (t ? ' · ' + String(t).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 300) : ''));
          }
          if (/^\s*<(?:!doctype\s+html|html[\s>])/i.test(String(t || ''))) {
            throw new Error('API 地址返回了网页，不是接口。请检查主 API 地址（应填到 /v1）：' + url);
          }
          return t;
        });
      });
    }
    if (!(window.parent && window.parent !== window)) return direct();
    if (signal && signal.aborted) {
      var ae0 = new Error('已中断生成');
      ae0.aborted = true;
      return Promise.reject(ae0);
    }
    var token = (tag || 'travel') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    var resultKey = 'travel_result_' + token;
    return requestViaParent(url, headers, body, token, resultKey, signal);
  }

  function repairJsonText(text) {
    var t = String(text == null ? '' : text).replace(/^\uFEFF/, '').trim();
    t = t.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
    var first = t.search(/[\[{]/);
    if (first > 0) t = t.slice(first);
    var out = '', stack = [], inStr = false, esc = false, started = false;
    for (var i = 0; i < t.length; i++) {
      var ch = t[i];
      if (inStr) {
        if (esc) { out += ch; esc = false; }
        else if (ch === '\\') { out += ch; esc = true; }
        else if (ch === '"') { out += ch; inStr = false; }
        else if (ch === '\n') out += '\\n';
        else if (ch === '\r') {}
        else if (ch === '\t') out += '\\t';
        else out += ch;
      } else {
        if (ch === '"') { inStr = true; out += ch; }
        else if (ch === '{') { started = true; stack.push('}'); out += ch; }
        else if (ch === '[') { started = true; stack.push(']'); out += ch; }
        else if (ch === '}' || ch === ']') {
          if (stack.length && stack[stack.length - 1] === ch) stack.pop();
          out += ch;
          if (started && !stack.length) break;
        } else out += ch;
      }
    }
    if (inStr) { if (esc) out = out.slice(0, -1); out += '"'; }
    while (stack.length) out += stack.pop();
    return out.replace(/,\s*([}\]])/g, '$1');
  }
  function looseJson(text) {
    var raw = String(text == null ? '' : text).trim();
    if (!raw) return null;
    var candidates = [raw];
    var a = raw.indexOf('{'), b = raw.lastIndexOf('}'), c = raw.indexOf('['), d = raw.lastIndexOf(']');
    var s = Math.min.apply(null, [a, c].filter(function (i) { return i >= 0; }));
    var e = Math.max(b, d);
    if (s >= 0 && e > s) candidates.push(raw.slice(s, e + 1));
    candidates.push(repairJsonText(raw));
    for (var i = 0; i < candidates.length; i++) {
      try { return JSON.parse(candidates[i]); } catch (err) {}
    }
    return null;
  }

  function anthropicBody(model, messages, maxTokens, temperature) {
    var sys = [], msgs = [];
    (messages || []).forEach(function (m) {
      if (!m) return;
      if (m.role === 'system') { sys.push(String(m.content || '')); return; }
      var role = m.role === 'assistant' ? 'assistant' : 'user';
      var c = m.content;
      if (Array.isArray(c)) {
        var blocks = [];
        c.forEach(function (p) {
          if (!p) return;
          if (p.type === 'text') blocks.push({ type: 'text', text: String(p.text || '') });
          else if (p.type === 'image_url') {
            var url = String((p.image_url && p.image_url.url) || '');
            var mm = url.match(/^data:([^;,]+);base64,(.+)$/);
            if (mm) blocks.push({ type: 'image', source: { type: 'base64', media_type: mm[1], data: mm[2] } });
            else if (/^https?:\/\//i.test(url)) blocks.push({ type: 'image', source: { type: 'url', url: url } });
          } else if (typeof p === 'string') blocks.push({ type: 'text', text: p });
        });
        msgs.push({ role: role, content: blocks });
      } else {
        msgs.push({ role: role, content: String(c == null ? '' : c) });
      }
    });
    if (!msgs.length) msgs.push({ role: 'user', content: '（继续）' });
    if (msgs[0] && msgs[0].role === 'assistant') msgs.unshift({ role: 'user', content: '（继续）' });
    var out = { model: model, max_tokens: maxTokens, temperature: temperature, messages: msgs };
    if (sys.length) out.system = sys.join('\n\n').slice(0, 24000);
    return out;
  }
  function anthropicUrl(base) {
    var u = String(base || '').replace(/\/+$/, '');
    if (/\/messages$/i.test(u)) return u;
    return u + '/messages';
  }

  async function callChat(opts) {
    opts = opts || {};
    var cfg = await readApiConfig();
    var url = opts.url || cfg.mainUrl || '';
    var key = opts.key != null ? opts.key : (cfg.mainKey || '');
    var model = opts.model || cfg.mainModel || 'gpt-4o-mini';
    if (!url) throw new Error('还没有配置主 API，请到「API → 主 API」填写地址、Key 和模型');
    var endpoint = textEndpoint(url);
    var isAnthropic = String(cfg.mainApiType || '').toLowerCase() === 'anthropic';
    if (isAnthropic) endpoint = anthropicUrl(toV1Base(resolveApiHost(url)));
    var headers = { 'Content-Type': 'application/json' };
    if (isAnthropic) {
      headers['x-api-key'] = key;
      headers['anthropic-version'] = '2023-06-01';
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
    } else if (key) headers.Authorization = 'Bearer ' + key;
    var ctrl = null;
    var ownsCtrl = false;
    if (opts.signal) ctrl = opts.signal;
    else {
      try { ctrl = new AbortController(); ownsCtrl = true; } catch (e) { ctrl = null; }
    }
    if (ownsCtrl && ctrl) activeChatAbort = ctrl;
    function abortedError() {
      var e = new Error('已中断生成');
      e.aborted = true;
      return e;
    }
    if (ctrl && ctrl.aborted) throw abortedError();
    var bodyObj = isAnthropic
      ? anthropicBody(model, opts.messages, Math.max(400, Number(opts.maxTokens) || 2200), opts.temperature == null ? 0.85 : opts.temperature)
      : {
          model: model,
          temperature: opts.temperature == null ? 0.85 : opts.temperature,
          max_tokens: Math.max(400, Number(opts.maxTokens) || 2200),
          stream: false,
          messages: Array.isArray(opts.messages) ? opts.messages : []
        };
    if (opts.json && !isAnthropic) bodyObj.response_format = { type: 'json_object' };
    async function once(withJson) {
      var b = Object.assign({}, bodyObj);
      if (!withJson) delete b.response_format;
      var raw = await postJson(endpoint, headers, JSON.stringify(b), 'travelchat', ctrl ? ctrl.signal : null);
      var j = {};
      try { j = JSON.parse(raw || '{}'); } catch (e) { j = {}; }
      if (j && !j.choices && Array.isArray(j.content)) {
        var atxt = j.content.map(function (x) { return (x && (x.text || x.content)) || ''; }).join('');
        j = { choices: [{ message: { content: atxt }, finish_reason: j.stop_reason === 'max_tokens' ? 'length' : (j.stop_reason || 'stop') }] };
      }
      if ((!j || !j.choices) && /(^|\n)\s*data:\s*/i.test(String(raw || ''))) {
        var ctext = '', creason = '', cfinish = '';
        String(raw || '').split(/\r?\n/).forEach(function (line) {
          var lm = line.match(/^\s*data:\s?(.*)$/);
          if (!lm) return;
          var p = String(lm[1] || '').trim();
          if (!p || p === '[DONE]') return;
          var o = null;
          try { o = JSON.parse(p); } catch (e2) { return; }
          var ch0 = (o && o.choices && o.choices[0]) || {};
          var d0 = ch0.delta || ch0.message || {};
          if (typeof d0.content === 'string') ctext += d0.content;
          else if (Array.isArray(d0.content)) ctext += d0.content.map(function (x) { return (x && (x.text || x.content)) || ''; }).join('');
          if (typeof d0.reasoning_content === 'string') creason += d0.reasoning_content;
          if (ch0.finish_reason) cfinish = ch0.finish_reason;
        });
        j = { choices: [{ message: { content: ctext, reasoning_content: creason }, finish_reason: cfinish }] };
      }
      var ch = (j.choices && j.choices[0]) || {};
      var txt = (ch.message && ch.message.content) || ch.text || '';
      if (Array.isArray(txt)) {
        txt = txt.map(function (p) { return typeof p === 'string' ? p : ((p && (p.text || p.content)) || ''); }).join('');
      }
      if (!txt && ch.message && ch.message.reasoning_content) txt = ch.message.reasoning_content;
      return { txt: String(txt || ''), finish: ch.finish_reason || '' };
    }
    var out;
    try {
      out = await once(!!opts.json);
    } catch (e) {
      var aborted = !!(ctrl && ctrl.aborted) || !!(e && (e.name === 'AbortError' || e.aborted));
      if (aborted) throw abortedError();
      // 只请求一次：JSON 模式失败也不自动去掉 response_format 重发。
      throw e;
    } finally {
      if (ownsCtrl && activeChatAbort === ctrl) activeChatAbort = null;
    }
    // 一次调用生成完整内容；截断或空内容不再自动重复生成，交给上层提示用户重试。
    if (!out.txt.trim()) throw new Error('主 API 没有返回内容');
    return out.txt.trim();
  }

  async function callJson(opts) {
    var txt = await callChat(Object.assign({}, opts || {}, { json: true }));
    var data = looseJson(txt);
    if (data == null) throw new Error('主 API 返回的不是可解析的 JSON');
    return data;
  }

  async function embed(text) {
    var cfg = await readMemoryConfig();
    if (!cfg.embUrl || !cfg.embKey || !cfg.embModel) return null;
    var endpoint = embedEndpoint(cfg.embUrl);
    var headers = { 'Content-Type': 'application/json' };
    if (cfg.embKey) headers.Authorization = 'Bearer ' + cfg.embKey;
    try {
      var raw = await postJson(endpoint, headers, JSON.stringify({ model: cfg.embModel, input: String(text || ''), encoding_format: 'float' }), 'travelemb');
      var j = JSON.parse(raw || '{}');
      var v = j && j.data && j.data[0] && j.data[0].embedding;
      return Array.isArray(v) ? v : null;
    } catch (e) { return null; }
  }

  async function faceRefFor(charId) {
    try { if (window.NanoFaceRef && NanoFaceRef.get) return await NanoFaceRef.get(String(charId || '')); } catch (e) {}
    try {
      if (typeof localforage !== 'undefined' && localforage.getItem) {
        var v = await localforage.getItem('chat_setting_faceRef_' + String(charId || ''));
        if (v) return String(v);
      }
    } catch (e) {}
    try { return String(localStorage.getItem('chat_setting_faceRef_' + String(charId || '')) || ''); } catch (e) { return ''; }
  }

  function parseImageText(txt, prompt) {
    var j = {};
    try { j = JSON.parse(String(txt || '{}')); } catch (e) { throw new Error('生图接口返回的内容不是 JSON'); }
    var item = j && j.data && j.data[0];
    var src = item && (item.url || (item.b64_json ? 'data:image/png;base64,' + item.b64_json : ''));
    if (!src && j) {
      if (j.url) src = j.url;
      else if (j.image) src = j.image;
      else if (j.b64_json) src = 'data:image/png;base64,' + j.b64_json;
      else if (Array.isArray(j.images) && j.images.length) {
        var im = j.images[0];
        src = typeof im === 'string' ? im : (im && (im.url || im.image)) || '';
      }
    }
    if (!src) throw new Error('生图接口没有返回图片地址');
    return { src: src, kind: 'api', prompt: prompt || '' };
  }

  async function finalizeImage(out, prompt, charName) {
    if (!out || !out.src) return out;
    var src = out.src;
    try {
      if (window.NanoImageCache && /^https?:\/\//i.test(src)) {
        var local = await NanoImageCache.toDataUrl(src);
        if (local) src = local;
      }
      // 旅行照片会被长期保存：先压到 1280 长边，避免原图几 MB 写爆 IndexedDB，
      // 写入失败后只剩 localStorage 兜底，用户就会看到照片“被销毁”。
      if (src && /^data:image\//i.test(src) && src.length > 500000 && window.NanoImageCache && NanoImageCache.shrinkDataUrl) {
        var small = await NanoImageCache.shrinkDataUrl(src, 1280, 0.82);
        if (small) src = small;
      }
    } catch (e) {}
    out.src = src;
    try {
      if (window.NanoGallery) {
        NanoGallery.add({
          url: src, source: '旅途', charName: charName || '',
          prompt: String(prompt || '').slice(0, 500), generated: true
        });
      }
    } catch (e) {}
    return out;
  }

  async function generateImage(opts) {
    opts = opts || {};
    var cfg = await readApiConfig();
    var imgUrl = opts.url || cfg.imgUrl || '';
    if (!imgUrl) throw new Error('还没有配置生图 API，请到「API → 生图」填写地址、Key 和模型');
    var key = opts.key != null ? opts.key : (cfg.imgKey || '');
    var model = opts.model || cfg.imgModel || '';
    var size = opts.size || cfg.imgSize || '1024x1024';
    var prompt = String(opts.prompt || '').trim();
    if (!prompt) throw new Error('生图提示词为空');
    // 普通生图也要带上 API 的正面 / 反面提示词，而不是只依赖 AI 写的那句场景描述。
    var imagePresets = { prompt: prompt, negative: '' };
    try {
      if (window.NanoImagePrompt && NanoImagePrompt.augment) {
        imagePresets = await NanoImagePrompt.augment(prompt, { appendNegative: true });
        prompt = imagePresets.prompt;
      }
    } catch (e) {}
    var faceRef = '';
    var faceRefs = [];
    var note = '';
    try {
      if (opts.charId && window.NanoFaceLock && NanoFaceLock.build) {
        var lock = await NanoFaceLock.build(opts.charId, prompt, { charName: opts.charName || '', maxRefs: 4, offline: !!opts.offline, together: !!opts.together });
        faceRef = lock.faceRef || '';
        faceRefs = lock.refs || [];
        note = lock.note ? (lock.note + '\n') : '';
      } else {
        faceRef = await faceRefFor(opts.charId || '');
        faceRefs = faceRef ? [faceRef] : [];
        note = faceRef
          ? '【锁脸 · 只锁五官】参考图只用于保持长相（五官、脸型、肤色、发色）一致；请忽略参考图的姿势、角度、表情、服装、背景与构图，按当前场景重新构图。\n'
          : '';
      }
    } catch (e) {
      try { faceRef = await faceRefFor(opts.charId || ''); } catch (e2) { faceRef = ''; }
      faceRefs = faceRef ? [faceRef] : [];
      note = faceRef
        ? '【锁脸 · 只锁五官】参考图只用于保持长相（五官、脸型、肤色、发色）一致；请忽略参考图的姿势、角度、表情、服装、背景与构图，按当前场景重新构图。\n'
        : '';
    }
    // 有锁脸参考时先走图生图 /images/edits：不少中转站只在 edits 里认真使用参考图，
    // 普通 /images/generations 的 image 字段会被忽略，旅途照片就会“没锁脸”。
    var dataRefs = (faceRefs || []).filter(function (x) { return String(x).indexOf('data:') === 0; });
    if (dataRefs.length) {
      // 只发一次图生图；失败就当作这次没有照片，不再自动改用普通生图扣第二次。
      var ffd = new FormData();
      ffd.append('model', model);
      ffd.append('prompt', note + prompt);
      ffd.append('n', '1');
      ffd.append('size', size);
      dataRefs.forEach(function (ref, idx) {
        var fc = ref.indexOf(',');
        var fbin = atob(ref.slice(fc + 1));
        var fu8 = new Uint8Array(fbin.length);
        for (var fi = 0; fi < fbin.length; fi++) fu8[fi] = fbin.charCodeAt(fi);
        var fmime = (ref.slice(5, fc).split(';')[0]) || 'image/png';
        ffd.append('image', new Blob([fu8], { type: fmime }), 'reference-' + (idx + 1) + '.png');
      });
      var base = toV1Base(resolveApiHost(imgUrl));
      var er = await fetch(base + '/images/edits', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key },
        body: ffd
      });
      if (!er.ok) throw new Error('图生图接口返回 HTTP ' + er.status);
      var ed = await er.json();
      var eit = ed && ed.data && ed.data[0];
      var esrc = eit && (eit.url || (eit.b64_json ? 'data:image/png;base64,' + eit.b64_json : ''));
      if (!esrc) throw new Error('图生图接口没有返回图片');
      return finalizeImage({ src: esrc, kind: 'api', prompt: prompt }, prompt, opts.charName || '');
    }
    var body = { model: model || undefined, prompt: note + prompt, n: 1, size: size };
    var refPayload = faceRefs.filter(Boolean);
    if (refPayload.length) {
      var singleRef = faceRef || refPayload[0];
      body.image = singleRef;
      body.reference_image = refPayload.slice();
      body.input_reference_image = refPayload.slice();
      body.reference_images = refPayload.slice();
      body.ref_image = singleRef;
    }
    var headers = { 'Content-Type': 'application/json' };
    if (key) headers.Authorization = 'Bearer ' + key;
    var raw;
    raw = await postJson(imageEndpoint(imgUrl), headers, JSON.stringify(body), 'travelimg');
    return finalizeImage(parseImageText(raw, prompt), prompt, opts.charName || '');
  }

  window.NanoTravelAPI = {
    uid: uid,
    readApiConfig: readApiConfig,
    readMemoryConfig: readMemoryConfig,
    callChat: callChat,
    callJson: callJson,
    abortChat: abortChat,
    embed: embed,
    generateImage: generateImage,
    finalizeImage: finalizeImage,
    faceRefFor: faceRefFor,
    looseJson: looseJson,
    textEndpoint: textEndpoint,
    imageEndpoint: imageEndpoint
  };
})();
