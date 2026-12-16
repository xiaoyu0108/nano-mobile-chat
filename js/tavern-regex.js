/* ============================================================
   js/tavern-regex.js
   酒馆角色卡内嵌正则（extensions.regex_scripts）解析与执行
   - 只给「线下 · 单人」使用：群聊 / 线上不调用
   - 只做字符串替换，不执行卡里的任何 JS
   - 替换结果是块级 HTML 时，自动包成 [bar:名称]…[/bar]，
     交给线下现有的状态栏清洗 / 作用域 CSS 渲染
   ============================================================ */
(function () {
  'use strict';
  if (window.NanoTavernRegex) return;

  var PLACEMENT_MAP = {
    0: 'DISPLAY',
    1: 'USER_INPUT',
    2: 'AI_OUTPUT',
    3: 'SLASH_COMMAND',
    4: 'WORLD_INFO',
    5: 'WORLD_INFO',
    6: 'REASONING'
  };

  function asArray(v) {
    if (Array.isArray(v)) return v;
    if (v == null) return [];
    return [v];
  }

  function normalizePlacements(v) {
    var out = [];
    asArray(v).forEach(function (x) {
      if (x == null || x === '') return;
      if (typeof x === 'number' || /^\d+$/.test(String(x))) {
        var nm = PLACEMENT_MAP[Number(x)];
        if (nm) out.push(nm);
        return;
      }
      var s = String(x).trim().toUpperCase();
      if (s) out.push(s);
    });
    if (!out.length) out.push('AI_OUTPUT');
    return out;
  }

  function isScriptObject(v) {
    return !!(v && typeof v === 'object' && !Array.isArray(v) && (
      v.findRegex != null || v.find_regex != null || v.find != null || v.pattern != null || v.regex != null
    ));
  }

  function pickRawList(card) {
    if (!card) return [];
    // 直接导入酒馆正则 JSON（数组 / {scripts:[]} / 单条正则对象）也要能识别。
    if (Array.isArray(card)) {
      var arrDirect = card.filter(function (x) { return x && typeof x === 'object'; });
      if (arrDirect.some(isScriptObject)) return arrDirect;
    }
    if (typeof card === 'string' && card.trim()) {
      try { return pickRawList(JSON.parse(card)); } catch (e) { return []; }
    }
    if (isScriptObject(card)) return [card];
    var lists = [];
    function push(v) {
      if (Array.isArray(v)) { lists.push(v); return; }
      if (v && typeof v === 'object') {
        if (isScriptObject(v)) { lists.push([v]); return; }
        if (Array.isArray(v.scripts)) { lists.push(v.scripts); return; }
        if (Array.isArray(v.regexes)) { lists.push(v.regexes); return; }
        if (Array.isArray(v.regex_scripts)) { lists.push(v.regex_scripts); return; }
        // 少数卡把脚本存成 { id: { findRegex, replaceString } } 的对象
        var vals = Object.keys(v).map(function (k) { return v[k]; }).filter(isScriptObject);
        if (vals.length) lists.push(vals);
        return;
      }
      if (typeof v === 'string' && v.trim()) {
        try {
          var arr = JSON.parse(v);
          push(arr);
        } catch (e) {}
      }
    }
    push(card.regex_scripts);
    push(card.regexScripts);
    push(card.regex);
    push(card.scripts);
    if (card.data && typeof card.data === 'object' && card.data !== card) {
      push(card.data.regex_scripts);
      push(card.data.regexScripts);
      push(card.data.regex);
      push(card.data.scripts);
    }
    if (card.extensions && typeof card.extensions === 'object') {
      push(card.extensions.regex_scripts);
      push(card.extensions.regexScripts);
      push(card.extensions.regex);
    }
    if (card.data && card.data.extensions && typeof card.data.extensions === 'object') {
      push(card.data.extensions.regex_scripts);
      push(card.data.extensions.regexScripts);
      push(card.data.extensions.regex);
    }
    if (card.extension_settings && typeof card.extension_settings === 'object') {
      push(card.extension_settings.regex);
      push(card.extension_settings.regex_scripts);
    }
    if (!lists.length && card.preset && typeof card.preset === 'object') {
      return pickRawList(card.preset);
    }
    // 有些卡把正则拆在多个位置（根字段 + data.extensions + extensions），
    // 以前只取最长的一组会导致「有些正则漏识别」；现在合并全部候选并去重。
    var out = [], seen = {};
    lists.forEach(function (list) {
      (Array.isArray(list) ? list : []).forEach(function (s) {
        if (!isScriptObject(s)) return;
        var fr = String(s.findRegex != null ? s.findRegex : (s.find_regex != null ? s.find_regex : (s.find != null ? s.find : s.pattern != null ? s.pattern : s.regex != null ? s.regex : '')));
        var rs = String(s.replaceString != null ? s.replaceString : (s.replace_string != null ? s.replace_string : (s.replace != null ? s.replace : '')));
        var key = String(s.id || '') + '|' + fr + '|' + rs;
        if (seen[key]) return;
        seen[key] = 1;
        out.push(s);
      });
    });
    return out;
  }

  function normalizeScript(raw, idx) {
    if (!raw || typeof raw !== 'object') return null;
    var findRegex = raw.findRegex != null ? raw.findRegex
      : (raw.find_regex != null ? raw.find_regex
      : (raw.find != null ? raw.find
      : (raw.pattern != null ? raw.pattern
      : (raw.regex != null ? raw.regex : ''))));
    if (!findRegex) return null;
    var replaceString = raw.replaceString != null ? raw.replaceString
      : (raw.replace_string != null ? raw.replace_string
      : (raw.replace != null ? raw.replace : ''));
    var placement = normalizePlacements(raw.placement != null ? raw.placement : raw.placements);
    var trimStrings = Array.isArray(raw.trimStrings)
      ? raw.trimStrings.filter(function (x) { return typeof x === 'string' && x !== ''; })
      : [];
    return {
      id: String(raw.id || ('rx_' + idx + '_' + Math.random().toString(36).slice(2, 6))),
      name: String(raw.scriptName || raw.script_name || raw.name || raw.title || ('正则 ' + (idx + 1))).trim(),
      findRegex: String(findRegex),
      replaceString: String(replaceString),
      placement: placement,
      enabled: raw.disabled !== true && raw.enabled !== false,
      trimStrings: trimStrings,
      markdownOnly: raw.markdownOnly === true,
      promptOnly: raw.promptOnly === true,
      asBar: raw.asBar === true ? true : (raw.asBar === false ? false : null),
      runOnEdit: raw.runOnEdit !== false,
      minDepth: raw.minDepth != null ? raw.minDepth : null,
      maxDepth: raw.maxDepth != null ? raw.maxDepth : null,
      source: 'tavern'
    };
  }

  function extract(card) {
    return pickRawList(card).map(normalizeScript).filter(Boolean);
  }

  function normalizeFlags(flags, forceGlobal) {
    var f = String(flags || '').toLowerCase().replace(/[^gimsuy]/g, '');
    // 粘滞 y 在逐条匹配时会卡住；统一去掉，需要全局就补 g。
    f = f.replace(/y/g, '');
    if (forceGlobal && f.indexOf('g') === -1) f += 'g';
    return f;
  }

  function parseRegex(raw, forceGlobal) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return null;
    var source = s;
    var flags = '';
    var m = s.match(/^\/([\s\S]+)\/([a-z]*)$/);
    if (m) {
      source = m[1];
      flags = m[2];
    }
    try {
      return new RegExp(source, normalizeFlags(flags, forceGlobal));
    } catch (e) {
      return null;
    }
  }

  function decodeEntities(s) {
    var t = String(s == null ? '' : s);
    if (!/&(?:lt|gt|amp|quot|#\d+|#x[0-9a-f]+);/i.test(t)) return t;
    try {
      var ta = document.createElement('textarea');
      ta.innerHTML = t;
      return ta.value;
    } catch (e) {
      return t
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&amp;/gi, '&');
    }
  }

  function looksLikeBlockHtml(v) {
    var s = decodeEntities(v);
    if (!s || s.indexOf('<') === -1) return false;
    if (/<\s*(?:div|section|article|header|footer|aside|main|figure|blockquote|table|thead|tbody|tr|td|th|ul|ol|li|p|h[1-6]|details|summary|style|audio|video)\b/i.test(s)) return true;
    if (/class\s*=\s*["'][^"']*(?:status|panel|bar|card|meter|affection|好感|状态|面板|属性)/i.test(s)) return true;
    // 有些状态栏只用 span + 内联样式 / 自定义 class，没有块级标签；长度够长时也按状态栏渲染。
    if (s.length > 40 && /<[a-z][^>]*\b(?:style|class)\s*=/i.test(s)) return true;
    return false;
  }

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // 开场白按「条目」解析：first_mes 一条，alternate_greetings 的每个元素各一条。
  // 支持数组、JSON 字符串数组、{content/text/message} 对象；空条目/重复条目丢弃。
  function normalizeGreetings(value) {
    var out = [];
    var seen = {};
    function pushOne(v) {
      if (v == null) return;
      if (Array.isArray(v)) { v.forEach(pushOne); return; }
      if (typeof v === 'string') {
        var s = v.trim();
        if (!s) return;
        // 有些卡把 alternate_greetings 存成 JSON 字符串：按条目拆开，而不是整段当一个开场白。
        if (/^[\[{]/.test(s)) {
          try {
            var parsed = JSON.parse(s);
            if (parsed != null && typeof parsed === 'object') { pushOne(parsed); return; }
          } catch (e) {}
        }
        if (seen[s]) return;
        seen[s] = true;
        out.push(s);
        return;
      }
      if (typeof v === 'object') {
        var t = v.content != null ? v.content
          : (v.text != null ? v.text
          : (v.message != null ? v.message
          : (v.greeting != null ? v.greeting
          : (v.mes != null ? v.mes
          : (v.value != null ? v.value : null)))));
        if (typeof t === 'string') pushOne(t);
        else if (Array.isArray(t)) pushOne(t);
      }
    }
    pushOne(value);
    return out;
  }

  function firstNonEmpty(list) {
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      if (v == null || v === '') continue;
      if (Array.isArray(v) && !v.length) continue;
      return v;
    }
    return null;
  }

  function extractGreetings(card) {
    if (!card) return [];
    var d = (card.data && typeof card.data === 'object') ? card.data : card;
    // 同一个开场白可能有多个别名字段（first_mes / first_message / greeting…），
    // 只取第一个非空值，避免把同一段内容解析成多个开场白。
    var firstVal = firstNonEmpty([d.first_mes, d.first_message, d.firstMessage, d.char_greeting, d.firstGreeting, d.greeting]);
    var altVal = firstNonEmpty([d.alternate_greetings, d.alternateGreetings, d.alternate_greeting, d.alternateGreeting]);
    var hasAlt = altVal != null;
    var legacyVal = hasAlt ? null : firstNonEmpty([d.greetings, d.greeting_list]);
    var values = [];
    if (firstVal != null) values.push(firstVal);
    if (altVal != null) values.push(altVal);
    if (legacyVal != null) values.push(legacyVal);
    return normalizeGreetings(values);
  }

  function b64Encode(str) {
    var s = String(str == null ? '' : str);
    try {
      var bytes = new TextEncoder().encode(s);
      var bin = '';
      for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin);
    } catch (e) {
      try { return btoa(unescape(encodeURIComponent(s))); } catch (e2) { return ''; }
    }
  }

  // 原始酒馆状态栏 HTML 用标记存进消息；渲染时放进独立 iframe，格式原样保留。
  function rawBarMarker(html) {
    return '[[nano-tavern-raw:' + b64Encode(html) + ']]';
  }

  // 把酒馆状态栏 HTML 适配成 Nano 自己的状态栏列表：
  // - 不注入酒馆 CSS / 定位，避免 position:fixed、100vw、宽表格把屏幕撑破
  // - 只保留文字结构和简单的 key/value，交给 Nano 的排版渲染
  function adaptBarHtml(html) {
    var raw = String(html == null ? '' : html);
    if (!raw) return '';
    if (/tavern-bar-(?:list|text|row|k|v)/.test(raw)) return raw;
    try {
      var tmp = document.createElement('div');
      tmp.innerHTML = raw;
      tmp.querySelectorAll('script,style,link,meta,iframe,object,embed,audio,video,noscript,template,svg,canvas').forEach(function (n) {
        try { n.remove(); } catch (e) {}
      });
      var lines = [];
      var media = [];
      function textOf(el) { return String((el && el.textContent) || '').replace(/\s+/g, ' ').trim(); }
      function walk(node) {
        if (!node) return;
        if (node.nodeType === 3) {
          var t = String(node.nodeValue || '').replace(/\s+/g, ' ').trim();
          if (t) lines.push(t);
          return;
        }
        if (node.nodeType !== 1) return;
        var tag = String(node.tagName || '').toUpperCase();
        if (/^(SCRIPT|STYLE|LINK|META|IFRAME|OBJECT|EMBED|AUDIO|VIDEO|NOSCRIPT|TEMPLATE|SVG|CANVAS)$/.test(tag)) return;
        if (node.hasAttribute && node.hasAttribute('hidden')) return;
        if (node.getAttribute && node.getAttribute('aria-hidden') === 'true') return;
        var inline = String((node.getAttribute && node.getAttribute('style')) || '').toLowerCase();
        if (/display\s*:\s*none|visibility\s*:\s*hidden/.test(inline)) return;
        if (tag === 'BR') { lines.push(''); return; }
        if (tag === 'IMG') {
          var src = node.getAttribute('src');
          if (src) {
            var alt = String(node.getAttribute('alt') || '').trim();
            media.push('<img src="' + escHtml(src) + '" alt="' + escHtml(alt) + '" loading="lazy">');
          } else {
            var alt2 = node.getAttribute('alt');
            if (alt2 && alt2.trim()) lines.push(alt2.trim());
          }
          return;
        }
        if (tag === 'TR') {
          var cells = Array.prototype.slice.call(node.children || []).filter(function (c) {
            return /^(TD|TH)$/i.test(String(c.tagName || ''));
          });
          if (cells.length) {
            var parts = cells.map(textOf).filter(Boolean);
            if (parts.length) lines.push(parts.join('：'));
            return;
          }
        }
        if (tag === 'LI') {
          var li = textOf(node);
          if (li) lines.push('• ' + li);
          return;
        }
        var block = /^(DIV|P|H[1-6]|SECTION|ARTICLE|HEADER|FOOTER|ASIDE|UL|OL|DL|DT|DD|TABLE|TBODY|THEAD|TFOOT|BLOCKQUOTE|FIGURE|FIGCAPTION|DETAILS|SUMMARY|TR)$/.test(tag);
        Array.prototype.forEach.call(node.childNodes || [], walk);
        if (block) lines.push('');
      }
      walk(tmp);
      var clean = [];
      lines.forEach(function (line) {
        line = String(line || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();
        if (line && clean[clean.length - 1] !== line) clean.push(line);
      });
      if (!clean.length) return '';
      return rowsToHtml(linesToRows(clean), media);
    } catch (e) { return ''; }
  }

  function linesToRows(clean) {
    var rows = [];
    (clean || []).forEach(function (line) {
      var m = line.match(/^(.{1,18}?)\s*[:：]\s*(.+)$/);
      var ci = line.search(/[:：]/);
      var prev = ci > 0 ? line.charAt(ci - 1) : '';
      var next = ci >= 0 ? line.charAt(ci + 1) : '';
      var timeColon = /\d/.test(prev) && /\d/.test(next);
      if (m && !timeColon && m[1].trim() && m[1].indexOf('//') === -1) rows.push({ k: m[1].trim(), v: m[2].trim() });
      else rows.push({ k: '', v: line });
    });
    return rows;
  }

  function rowsToHtml(rows, media) {
    var hasKey = (rows || []).some(function (r) { return !!r.k; });
    var mediaHtml = (media && media.length) ? ('<div class="tavern-bar-media">' + media.join('') + '</div>') : '';
    if (hasKey) {
      return '<div class="tavern-bar-list">' + rows.map(function (r) {
        return r.k
          ? '<div class="tavern-bar-row"><span class="tavern-bar-k">' + escHtml(r.k) + '</span><span class="tavern-bar-v">' + escHtml(r.v) + '</span></div>'
          : '<div class="tavern-bar-row tavern-bar-row-plain"><span class="tavern-bar-v">' + escHtml(r.v) + '</span></div>';
      }).join('') + '</div>' + mediaHtml;
    }
    return '<div class="tavern-bar-text">' + rows.map(function (r) { return escHtml(r.v); }).join('<br>') + '</div>' + mediaHtml;
  }

  // 有些卡的状态栏不是 HTML，而是一段多行纯文本（手账 / 记录 / 心情 / 时间 / 地点 / OOTD…）。
  // 识别出来后也交给 Nano 的状态栏排版，而不是留在正文里当普通聊天文字。
  function looksLikePlainStatus(text) {
    var lines = String(text == null ? '' : text).split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    if (lines.length < 5) return false;
    var sigRe = /^(?:[▶►•·*\-\s]*)(手账|记录|心情|日期|时间|地点|天气|状态|穿搭|OOTD|好感度?|体力|情绪|服装|场景|位置|身份|关系|目标|任务)(?:\s*[:：\/|｜\-]\s*.*)?$/i;
    var sig = 0;
    var kv = 0;
    lines.forEach(function (line) {
      if (sigRe.test(line)) sig++;
      var m = line.match(/^(.{1,12}?)\s*[:：]\s*(.+)$/);
      var ci = line.search(/[:：]/);
      var prev = ci > 0 ? line.charAt(ci - 1) : '';
      var next = ci >= 0 ? line.charAt(ci + 1) : '';
      if (m && !(/\d/.test(prev) && /\d/.test(next))) kv++;
    });
    return sig >= 3 || (kv >= 3 && lines.length >= 5);
  }

  function adaptBarText(text) {
    var lines = String(text == null ? '' : text).split(/\r?\n/)
      .map(function (l) { return l.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim(); })
      .filter(function (l) { return !!l; });
    if (!lines.length) return '';
    return rowsToHtml(linesToRows(lines), []);
  }

  function safeBarName(v) {
    var s = String(v == null ? '' : v).replace(/[\[\]【】\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim();
    return (s || '状态栏').slice(0, 24);
  }

  function expandReplacement(repl, match, groups, named, offset, str) {
    return String(repl == null ? '' : repl).replace(/\$(\$|&|`|'|\d{1,2}|<[^>]+>)/g, function (all, tok) {
      if (tok === '$') return '$';
      if (tok === '&') return match;
      if (tok === '`') return str.slice(0, offset);
      if (tok === "'") return str.slice(offset + match.length);
      if (tok.charAt(0) === '<') {
        var key = tok.slice(1, -1);
        return (named && named[key] != null) ? named[key] : '';
      }
      var n = parseInt(tok, 10);
      if (n === 0) return match;
      if (n > 0 && n <= groups.length) return groups[n - 1] == null ? '' : groups[n - 1];
      if (tok.length === 2) {
        var n1 = parseInt(tok.charAt(0), 10);
        if (n1 > 0 && n1 <= groups.length) {
          return (groups[n1 - 1] == null ? '' : groups[n1 - 1]) + tok.charAt(1);
        }
      }
      return all;
    });
  }

  function macroReplace(s, opts) {
    opts = opts || {};
    return String(s == null ? '' : s)
      .replace(/\{\{\s*char\s*\}\}/gi, opts.charName || '')
      .replace(/\{\{\s*user\s*\}\}/gi, opts.userName || '');
  }

  function detectPlaceholder(script) {
    if (!script || !script.findRegex) return '';
    var src = String(script.findRegex);
    var m = src.match(/<\s*([A-Za-z][\w:-]*)\s*\\?\/\s*>/);
    if (m) return '<' + m[1] + '/>';
    m = src.match(/<\s*([A-Za-z][\w:-]*)\s*>[\s\S]*?<\s*\\?\/\s*\1\s*>/);
    if (m && /placeholder|status|state|panel|bar/i.test(m[1])) return '<' + m[1] + '>…</' + m[1] + '>';
    // 方括号占位符（findRegex 里必须是字面量 \[...\]，避免把 [a-z] 这种字符类误判）
    m = src.match(/\\\[\s*([A-Za-z][\w:-]*)\s*\\\]/);
    if (m) return '[' + m[1] + ']';
    return '';
  }

  function activeScripts(scripts) {
    return (Array.isArray(scripts) ? scripts : []).filter(function (s) {
      return s && s.enabled !== false;
    });
  }

  function apply(text, scripts, placement, opts) {
    var s = String(text == null ? '' : text);
    var list = activeScripts(scripts);
    if (!s || !list.length || !placement) return s;
    opts = opts || {};
    var want = asArray(placement);
    // AI 输出时把“仅显示层”的脚本也一起应用（酒馆状态栏常用 MD_DISPLAY）。
    if (want.indexOf('AI_OUTPUT') !== -1 && want.indexOf('DISPLAY') === -1) want.push('DISPLAY');

    list.forEach(function (script) {
      if (!script || script.enabled === false) return;
      if (!Array.isArray(script.placement)) return;
      if (!want.some(function (p) { return script.placement.indexOf(p) !== -1; })) return;
      // promptOnly 的脚本只影响提示词，不参与显示层替换。
      if (script.promptOnly === true && script.markdownOnly !== true) return;
      var re = parseRegex(script.findRegex, true);
      if (!re) return;
      var repl = macroReplace(script.replaceString, opts)
        .replace(/\{\{\s*match\s*\}\}/gi, '$$&')
        .replace(/\{\{\s*original\s*\}\}/gi, '$$&');
      var forceBar = script.asBar === true;
      var blockHtml = forceBar || (script.asBar !== false && looksLikeBlockHtml(repl));
      var barName = safeBarName(script.name);
      var out = '';
      var last = 0;
      var m;
      re.lastIndex = 0;
      while ((m = re.exec(s))) {
        var expanded = expandReplacement(repl, m[0], m.slice(1), m.groups, m.index, s);
        // SillyTavern 会在最后再替换一次 {{char}} / {{user}}；捕获内容里带宏时也要生效。
        var html = macroReplace(decodeEntities(expanded), opts);
        // 匹配太长又引用了原文时，可能是“整段包一层”的脚本；不要吞掉正文。
        var tooBroad = m[0].length > 240 && /\$[&`'\d]/.test(repl);
        if (blockHtml && html && !tooBroad && looksLikeBlockHtml(html)) {
          // 原样保留酒馆状态栏 HTML/CSS，渲染层用独立 iframe 承载，避免污染/撑破 Nano 页面。
          out += s.slice(last, m.index) + '\n[bar:' + barName + ']\n' + rawBarMarker(html) + '\n[/bar]\n';
        } else {
          out += s.slice(last, m.index) + html;
        }
        last = m.index + m[0].length;
        if (m[0] === '') re.lastIndex++;
      }
      out += s.slice(last);
      s = out;

      if (script.trimStrings && script.trimStrings.length) {
        script.trimStrings.forEach(function (t) {
          if (t) s = s.split(t).join('');
        });
      }
    });
    return s;
  }

  function placeholderPrompt(scripts) {
    var list = activeScripts(scripts);
    var out = [];
    list.forEach(function (script) {
      if (!script || script.enabled === false) return;
      if (script.placement.indexOf('AI_OUTPUT') === -1 && script.placement.indexOf('DISPLAY') === -1) return;
      if (!looksLikeBlockHtml(macroReplace(script.replaceString, {}))) return;
      var ph = detectPlaceholder(script);
      if (ph && out.indexOf(ph) === -1) out.push(ph);
    });
    return out;
  }

  // 模型/开场白偶尔会漏掉状态栏占位符，导致正则匹配不到、状态栏不出现。
  // 对能识别出字面占位符的脚本，缺了就补在末尾，让正则至少能渲染出状态栏结构。
  function ensurePlaceholders(text, scripts) {
    var s = String(text == null ? '' : text);
    var list = activeScripts(scripts);
    if (!s || !list.length) return s;
    list.forEach(function (script) {
      if (!script || script.enabled === false) return;
      if (script.placement.indexOf('AI_OUTPUT') === -1 && script.placement.indexOf('DISPLAY') === -1) return;
      if (!looksLikeBlockHtml(macroReplace(script.replaceString, {}))) return;
      var ph = detectPlaceholder(script);
      if (!ph) return;
      var present = false;
      try {
        if (/^<[^>]+>$/.test(ph)) {
          var tag = ph.replace(/^<\s*/, '').replace(/\s*\/?>$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          present = new RegExp('<\\s*' + tag + '\\s*\\/?\\s*>', 'i').test(s);
        } else if (/^\[[^\]]+\]$/.test(ph)) {
          present = s.indexOf(ph) !== -1;
        }
      } catch (e) {}
      if (!present) s += (s.trim() ? '\n' : '') + ph;
    });
    return s;
  }

  window.NanoTavernRegex = {
    extract: extract,
    extractGreetings: extractGreetings,
    normalizeGreetings: normalizeGreetings,
    apply: apply,
    activeScripts: activeScripts,
    looksLikeBlockHtml: looksLikeBlockHtml,
    placeholderPrompt: placeholderPrompt,
    ensurePlaceholders: ensurePlaceholders,
    adaptBarHtml: adaptBarHtml,
    adaptBarText: adaptBarText,
    looksLikePlainStatus: looksLikePlainStatus,
    rawBarMarker: rawBarMarker,
    detectPlaceholder: detectPlaceholder
  };
})();
