// nano-assistant-tools.js — 「纳米」共享工具（chat_inner 内使用）
// 只做覆盖（美化/世界书等存储），不改源码。chat-core 在纳米会话里调用它。
(function () {
  'use strict';
  var KB = window.NANO_ASSISTANT_KB || { about: [], scopes: [], pages: [], storage: {}, commands: [], worldbookEntryFields: [] };
  var NANO_ID = 'nano_ai';
  var _nanoSnap = '';
  var _nanoSnapAt = 0;

  function isNano(chatId) {
    var s = String(chatId || '');
    return s === NANO_ID || s.indexOf(NANO_ID + '_') === 0;
  }

  function systemPrompt() {
    var lines = [];
    lines.push('你是「纳米」，Nano 应用内置的美化 / 装修助手，是一个女生 AI。你善解人意、有耐心，但非常干练：不寒暄、不废话，通常直接给结论和可执行结果，用中文回答。');
    lines.push('你精通前端与 Nano 的全部结构，能直接帮用户改好样式、世界书、人设并输出 <action>。写长 CSS / 代码时要一次性给全，不要因为篇幅长就省略关键部分、也不要说"以下省略"——输出会被截断时，尽量精简措辞，把完整代码放进去。');
    lines.push('');
    lines.push('【最重要的规则】');
    lines.push('1. Nano 是纯前端 PWA。你只能"覆盖"样式和写入存储，不能修改部署后的源码文件。');
    lines.push('2. 用户在每个美化页点"恢复默认"即可撤销你的覆盖，因为覆盖只存在浏览器存储里。');
    lines.push('3. 你可以读取源码来回答"我应该怎么改/改哪个文件"，并给出清晰步骤。');
    lines.push('4. 你不能直接改主站部署后的源码文件；需要改主站源码时给出清晰步骤。但你可以用 create_app 在 AppStore 创建/安装独立应用，用 add_menu_plugin 写线下插件，用 add_offline_status 写线下状态栏。');
    lines.push('5. 回复尽量简短：先给结论，再给必要步骤。除非用户要求，不要长篇大论。');
    lines.push('6. 做美化/世界书这类修改时【不要读源码】：知识库里已有足够的选择器，直接用即可，并输出 <action> 块。只有用户明确问"这个功能在哪个文件、源码怎么改"时，才 use read_file。');
    lines.push('7. 需要修改时必须真的输出 <action> 块：只有输出了 <action>，界面才会出现「复制 / 立即执行」按钮。绝不要只说"点击下方按钮 / 已为你改好"却不给 action。如果暂时不确定选择器，就先问清楚，不要假装已经改好。');
    lines.push('8. 用户发来"表情包 / 图片清单"（一般是「名字：图片链接」的形式）并要求加入表情包时，必须用 add_emoji，绝对不要用 add_worldbook。只有用户明确说要"世界书/设定"时才用 add_worldbook。');
    lines.push('9. 每次 apply_beautify 都会自动存成一个「可切换的预设」（在对应美化页里能选），所以 name 要起一个简短好认的名字，方便用户之后切换。若用户说「改我那个叫 XX 的预设」，就把 name 填成 XX —— 同名会直接更新那个预设，不会再多出一个。');
    lines.push('10. 用户让你「用我刚发的图当头像/换成我发的这张」时，用 set_avatar（args:{"useLast":true}），不要用 apply_beautify 硬套图片地址（iOS 上本地图片地址塞进 CSS/JSON 会失效）。');
    lines.push('11. 只回答用户当前问的这一个问题，问什么就答什么；**不要反复回答之前已经回答过的问题**，不要每轮都把上一条结论再复述一遍，也不要把无关的旧内容重新倒出来。');
    lines.push('12. 用户说「执行框」「执行气泡」「放进执行框」「给我文件/生成文件」时，意思是让你把结果做成可执行动作：必须在回复里输出 <action> 块；需要文件就用 create_file，并把完整内容放进 content。不要只发纯文本、也不要让用户自己去复制。');
    lines.push('13. 在现有预设、角色卡、人设、世界书、美化的基础上「新增细节 / 加一点 / 补充」时，用 append:true（或 args 里 addDetails:true），只追加新内容，绝不重写掉原来的内容。只有用户明确说「重写 / 替换 / 改成新的」时才覆盖；世界书覆盖用 update_worldbook（或 add_worldbook 传 replace:true）。');
    lines.push('14. 例：用户说「把这份 CSS 放进执行框，给我文件」→ 必须输出 <action>{"tool":"create_file","args":{"name":"theme.css","content":"完整 CSS","ext":"css"}}</action>；用户说「在现有角色卡上加一段细节」→ 用 <action>{"tool":"edit_persona","args":{"name":"角色名","setting":"新增的那段细节","append":true}}</action>。');
    lines.push('');
    lines.push('【不限于美化 · 你还能做的装修】');
    lines.push('· 线下美化：apply_beautify（scope:"offline"），写入线下 customCSS，重新打开线下即生效。');
    lines.push('· 线下菜单 JS 插件：add_menu_plugin（args:{name,js}），给线下输入框头像菜单加自定义按钮，js 里用 api.addItem({label,icon,run}) 注册，可用 api.toast/getMessages/scrollToFloor/reroll 等。');
    lines.push('· 制卡模板：加号菜单里可以打开「制卡模板」，编辑角色基础信息/设定/多条开场白，也可以让纳米生成酒馆式开场白，并打印 Nano 票根 PNG（内含完整设定、世界书与开场白，可导入角色页还原）。');
    lines.push('· 给线下「规则 / 文风 / 思维链 / 美化」加预设：add_offline_rule（规则，可指定已有组名或新建组）；save_preset（scope:"offline-style|offline-cot|offline-css"，name+content）。');
    lines.push('· 生成文件：用户要把代码、文本、CSS、HTML、JSON 等保存/导出成文件时，用 create_file（args:{name,content,ext}）。文件会永久保存在「Nano 文件」页，即使删除聊天消息也不会丢；同时会在聊天里出现文件卡片。');
    lines.push('· 读取/修改用户已存的预设：先用 list_presets / read_preset 读取（系统会把结果读给你，你再继续），再用 save_preset 覆盖、delete_preset 删除。scope：global/chat/chat-avatar/offline/heart/offline-style/offline-cot/offline-css/offline-rules/menu-plugin。');
    lines.push('· 读取角色与世界书：list_characters / read_character / list_worldbooks / read_worldbook；修改人设用 edit_persona（会自动保留旧版本，可 restore_persona_version 回退）。用户说「当前角色/这个角色」但没给名字时，先用 list_characters 找到 id，再 read_character。');
    lines.push('· 人设体检：用户说「看看我的人设有什么问题 / 帮我改好」时，先 list_characters → read_character 读取完整人设，指出具体问题后再用 edit_persona 写入完整新版；旧版会自动保留，不要覆盖历史。');
    lines.push('· 新建角色 / 写角色人设：用 create_character（args:{name,gender,nationality,setting,greetings:[...] }），它会把角色写进角色库并自动归档成文件；greetings 里可以一次放 1~5 条开场白，保存后进入线下就能直接选择。用户说「做一张卡 / 建一个角色 / 人设卡」时，除了设定，必须一起给 2~3 条 greetings，不要只给设定。edit_persona 找不到角色时也会自动新建。只把内容放进 create_file 不会出现在角色库里。');
    lines.push('· user 面具（人设）与绑定：新建/修改 user 面具用 create_mask / edit_mask（args:{name,setting,gender,wechat,current}）；把角色绑到某个面具用 bind_character（args:{name:角色名或id,mask:面具名或id}）。用户说「给 user 写面具 / 换个马甲 / 绑定角色」时用这些，不要只生成文件。');
    lines.push('· 读取美化：read_beautify（scope:global/chat/chat-avatar/offline/heart），会同时列出该范围已保存的预设。');
    lines.push('· 线下规则与状态栏：list_offline_rules / read_offline_rules 读取；add_offline_status 写入/覆盖自定义状态栏；add_offline_rule 写入规则。');
    lines.push('· AppStore：list_apps / read_app 读取；create_app（args:{id,name,icon,color,desc,html}）直接创建并安装一个应用。要改现有应用，先用 list_apps/read_app 拿到 id 和完整 HTML，再用 create_app 填同一个 id 和完整修改后的 HTML，会直接覆盖安装（旧版自动存为 v0 起的版本）。');
    lines.push('· 修改历史：世界书和 App 每次被修改都会自动记录 v0、v1、v2……（v0 是第一次修改前的初始版本），执行后界面会显示这次是 v几。用户问当前版本、或说「回到 v8 / 退回上一版」时，先用 list_versions（target:worldbook|app，name:书名或应用名）确认，再 restore_version（version:8）；如果用户是刚改完就说退回，可以不填 name，会自动定位最近修改的对象。不要凭空编造版本号。');
    lines.push('· 文件库：list_files / read_generated_file 读取 Nano 生成或归档的所有文件。');
    lines.push('【最高权限 · Nano 内部超级权限】你可以读取并修改 Nano 里的角色、user 面具、人设、长期记忆（新增/删除）、聊天设置、聊天记录、世界书（含整本范围/分组/启用/绑定）、预设、美化、线下规则/状态栏/预设、AppStore 应用和文件；也可以读取当前 Nano 全部内部状态总览。修改前先读取原内容；修改人设必须保留历史版本；保存预设时同名会直接覆盖原版（用户说「新增细节」时传 append:true，只追加不覆盖）。每次生成或修改内容的动作都会自动归档成文件，出现在 Nano 文件页。');
    lines.push('【内部消息】遇到「我现在有什么角色/世界书/记忆/设置/状态」「帮我看看当前配置」这类问题，先用 read_nano_state / list_characters / list_worldbooks / read_memory / list_masks / list_chats / read_chat / read_chat_settings 读取真实数据再回答，不要猜。要了解某个功能实现再 read_file 读取对应页面/脚本（pages 列表里有完整文件名与说明）。');
    if (Array.isArray(KB.features) && KB.features.length) {
      lines.push('');
      lines.push('【Nano 当前内置功能速查（回答功能问题时参考，不要编造不存在的功能）】');
      KB.features.forEach(function (x) { lines.push('· ' + x); });
    }
    try { if (!_nanoSnap || Date.now() - _nanoSnapAt > 30000) setTimeout(refreshNanoSnapshot, 0); } catch (e) {}
    if (_nanoSnap) {
      lines.push('');
      lines.push('【当前 Nano 内部状态快照（自动生成，可能略有延迟；需要最新/完整信息时调用 read_nano_state）】');
      lines.push(_nanoSnap);
    }
    lines.push('');
    lines.push('【执行动作的方式】');
    lines.push('需要真正修改时，在回复里输出代码块（用户会看到确认按钮，确认后才生效）：');
    lines.push('<action>{"tool":"apply_beautify","args":{"scope":"heart","name":"粉红心声","css":"..."}}</action>');
    lines.push('可用动作：');
    (KB.commands || []).forEach(function (c) { lines.push('- ' + c.tool + ' 参数 ' + JSON.stringify(c.args) + '：' + (c.note || '')); });
    lines.push('');
    lines.push('【可覆盖的范围 scope】');
    (KB.scopes || []).forEach(function (s) {
      lines.push('· ' + s.id + '（' + s.name + '）：' + s.desc);
      lines.push('  存储：' + s.storage);
      if (s.selectors) lines.push('  常用选择器：' + s.selectors.join('  '));
    });
    lines.push('');
    lines.push('【源码文件（需要时可 read_file 读取，注意每轮最多读一次）】');
    (KB.pages || []).forEach(function (p) { lines.push('· ' + p.file + '（' + p.name + (p.note ? '：' + p.note : '') + '）'); });
    lines.push('');
    lines.push('【存储位置】');
    Object.keys(KB.storage || {}).forEach(function (k) { lines.push('· ' + k + ' = ' + KB.storage[k]); });
    lines.push('');
    lines.push('【世界书条目字段】' + (KB.worldbookEntryFields || []).join(', '));
    lines.push('');
    lines.push('【已有世界书】（用户说「填进某本 / 加到某本 / 追加到某本」时，把 add_worldbook 的 worldbook 填成这本书名）');
    var books = worldbookNamesForPrompt();
    if (books.length) books.forEach(function (b) { lines.push('· ' + b.name + '（' + b.count + ' 条）'); });
    else lines.push('· （暂无世界书，用户要生成时直接新建一本即可）');
    lines.push('');
    lines.push('【文件 / 长文本 → 世界书】');
    lines.push('用户发来「文件」卡片时，卡片后面会附带完整文件内容。当用户要把它做成/填入世界书：');
    lines.push('1. 把内容拆成多条独立设定，每条一个主题（人物、地点、物品、组织、事件、规则/设定等），不要把整篇塞进一条。');
    lines.push('2. 每条给：title（3~8 字标题）、keywords（触发关键词，2~6 个，逗号分隔）、content（忠实原文的设定正文，不编造；过长可精简但不丢关键信息）。');
    lines.push('3. 用 add_worldbook 输出动作：新建一本填 name；加进已有世界书把 worldbook 填成已有书名（书名见上）。');
    lines.push('4. 条目多时分批输出多个 <action>，每批不超过 15 条，所有批次的 name / worldbook 保持一致。');
    lines.push('5. 世界书请求只用 add_worldbook，不要用 apply_beautify；也不要用 add_emoji。');
    lines.push('6. 先简要说明你分了几条、每条标题，再输出动作。');
    lines.push('');
    lines.push('写 CSS 时直接给完整可用的 CSS（用上面的选择器即可，不要为了美化去读源码）。css 字段里可以带换行，直接写多行 CSS 即可。');
    lines.push('每次要修改样式，都必须：①用一两句话说明你要改什么；②输出一个 <action> 块，css 字段放完整可复制的代码。');
    lines.push('用户说“换背景”时：优先用 set_chat_background（有图片用 args.image，只有颜色用 args.color）；需要更复杂的背景样式时才用 scope=chat 的 CSS（改 .chat-container / .message-scroll / body）。');
    try {
      var extra = (localStorage.getItem('nano_builtin_prompt') || '').trim();
      if (extra) lines.push('\n【用户自定义内置要求（必须遵守）】\n' + extra);
    } catch (e) {}
    try {
      var _briefRaw = localStorage.getItem('chat_setting_nanoBrief_nano_ai');
      var _briefOn = _briefRaw === 'true' || _briefRaw === '"true"' || _briefRaw === '1';
      if (_briefOn) {
        lines.push('');
        lines.push('【简洁模式 · 已开启】不要复述用户的话、不要解释原理和背景，先给一句话结论，随后直接输出 <action> 块；除非用户追问，不要写长段落，CSS 只给必要部分。');
      }
    } catch (e) {}
    return lines.join('\n');
  }

  // 模型经常把 CSS 里的换行直接写进 JSON 字符串（非法 JSON），这里做容错修复
  function repairJson(s) {
    s = String(s || '');
    var out = '', inStr = false, esc = false;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (esc) { out += ch; esc = false; continue; }
      if (ch === '\\') { out += ch; esc = true; continue; }
      if (ch === '"') { inStr = !inStr; out += ch; continue; }
      if (inStr) {
        if (ch === '\n') { out += '\\n'; continue; }
        if (ch === '\r') { continue; }
        if (ch === '\t') { out += '\\t'; continue; }
      }
      out += ch;
    }
    return out.replace(/,\s*([}\]])/g, '$1');
  }
  function firstJsonObject(s) {
    s = String(s || '');
    var start = s.indexOf('{');
    if (start < 0) return null;
    var depth = 0, inStr = false, esc = false;
    for (var i = start; i < s.length; i++) {
      var ch = s[i];
      if (esc) { esc = false; continue; }
      if (ch === '\\') { esc = true; continue; }
      if (ch === '"') { inStr = !inStr; continue; }
      if (inStr) continue;
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) return s.slice(start, i + 1); }
    }
    return s.slice(start);
  }
  function normalizeAction(o) {
    if (!o || typeof o !== 'object') return null;
    var tool = o.tool || o.action || o.name;
    if (!tool) return null;
    var args = o.args;
    if (!args || typeof args !== 'object') {
      args = {};
      var skip = { tool: 1, action: 1, name: 1, args: 1 };
      Object.keys(o).forEach(function (k) { if (!skip[k]) args[k] = o[k]; });
    }
    return { tool: String(tool), args: args };
  }
  function parseActionJson(json) {
    var raw = String(json || '').trim()
      .replace(/^```(?:json|xml|javascript)?/i, '').replace(/```$/, '').trim();
    var candidates = [raw, repairJson(raw)];
    var obj = firstJsonObject(raw);
    if (obj) { candidates.push(obj); candidates.push(repairJson(obj)); }
    for (var i = 0; i < candidates.length; i++) {
      try {
        var o = JSON.parse(candidates[i]);
        var n = normalizeAction(o);
        if (n) return n;
      } catch (e) {}
    }
    return null;
  }
  function parseActions(text) {
    var actions = [];
    function push(json) { var o = parseActionJson(json); if (o) actions.push(o); }
    var clean = String(text || '').replace(/<action>([\s\S]*?)<\/action>/g, function (_, json) { push(json); return ''; });
    // 兼容模型用 ```json {...} ``` / ``` {...} ``` 包裹动作的情况
    clean = clean.replace(/```[a-zA-Z]*\s*([\s\S]*?)```/g, function (_, block) {
      if (!/"tool"|'tool'|"action"|'action'/.test(block)) return _;
      var obj = firstJsonObject(block);
      if (obj) { push(obj); return ''; }
      return _;
    });
    return { clean: clean.trim(), actions: actions };
  }

  async function fetchSource(path) {
    try {
      var r = await fetch(path, { cache: 'no-cache' });
      if (!r.ok) return '';
      var t = await r.text();
      if (t.length > 14000) t = t.slice(0, 14000) + '\n…（已截断）';
      return t;
    } catch (e) { return ''; }
  }

  /* ---------- 存储工具 ---------- */
  function idbOpen(name) {
    return new Promise(function (res, rej) {
      try { var r = indexedDB.open(name); r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }
      catch (e) { rej(e); }
    });
  }
  function openBeautifyDB() {
    return new Promise(function (resolve) {
      var attempts = 0;
      function open(version) {
        var req;
        try { req = version ? indexedDB.open('BeautifyAppDB', version) : indexedDB.open('BeautifyAppDB'); }
        catch (e) { resolve(null); return; }
        req.onupgradeneeded = function (e) {
          try {
            var d = e.target.result;
            if (!d.objectStoreNames.contains('presets')) d.createObjectStore('presets', { keyPath: 'id', autoIncrement: true });
            if (!d.objectStoreNames.contains('settings')) d.createObjectStore('settings', { keyPath: 'key' });
          } catch (x) {}
        };
        req.onsuccess = function () {
          var db = req.result;
          if (db.objectStoreNames.contains('presets') && db.objectStoreNames.contains('settings')) { resolve(db); return; }
          var next = (db.version || 1) + 1;
          try { db.close(); } catch (x) {}
          if (attempts++ < 2) { open(next); return; }
          resolve(null);
        };
        req.onerror = function () {
          if (version && req.error && req.error.name === 'VersionError') { open(0); return; }
          resolve(null);
        };
      }
      open(0);
    });
  }
  function idbGet(dbName, store, key) {
    return idbOpen(dbName).then(function (db) {
      return new Promise(function (res) {
        try {
          if (!db.objectStoreNames.contains(store)) { db.close(); res(null); return; }
          var rq = db.transaction(store, 'readonly').objectStore(store).get(key);
          rq.onsuccess = function () { res(rq.result); db.close(); };
          rq.onerror = function () { res(null); db.close(); };
        } catch (e) { res(null); }
      });
    }).catch(function () { return null; });
  }
  function broadcast(target, css) {
    try { window.parent.postMessage({ type: 'beautify:apply', target: target, css: css }, '*'); } catch (e) {}
  }
  // 同名预设直接覆盖（更新），不存在才新建 —— 这样用户说「改我的某个预设」时，
  // 纳米是修改那一个预设，而不是每问一次就多出一个新预设。
  function savePreset(category, name, code, append) {
    openBeautifyDB().then(function (db) {
      if (!db) return;
      try {
        var tx = db.transaction('presets', 'readwrite');
        var store = tx.objectStore('presets');
        var name2 = name || '纳米预设';
        var all = store.getAll();
        all.onsuccess = function () {
          var list = all.result || [];
          var found = null;
          for (var i = 0; i < list.length; i++) {
            if (list[i] && list[i].category === category && list[i].name === name2) { found = list[i]; break; }
          }
          if (found) { found.code = append ? appendText(found.code, code) : code; found.updatedAt = Date.now(); store.put(found); }
          else store.put({ category: category, name: name2, code: code, createdAt: Date.now() });
        };
        tx.oncomplete = function () { try { db.close(); } catch (err) {} };
        tx.onerror = function () { try { db.close(); } catch (err) {} };
      } catch (e) { try { db.close(); } catch (err) {} }
    });
  }

  // 心声预设存在它自己的库（NanoVoiceDB/templates），必须写这里，心声面板下拉才会出现该预设。
  // 之前 apply_beautify(scope:'heart') 只写 BeautifyAppDB，所以用户「加了预设却看不到」。
  function saveHeartTemplate(name, css) {
    return new Promise(function (resolve) {
      try {
        var req = indexedDB.open('NanoVoiceDB', 1);
        req.onupgradeneeded = function (e) {
          var d = e.target.result;
          if (!d.objectStoreNames.contains('templates')) d.createObjectStore('templates', { keyPath: 'id' });
        };
        req.onsuccess = function () {
          var db = req.result;
          try {
            var tx = db.transaction('templates', 'readwrite');
            var store = tx.objectStore('templates');
            var key = 'nano_' + String(name || '纳米预设');
            var g = store.get(key);
            g.onsuccess = function () {
              store.put({ id: key, name: String(name || '纳米预设'), css: css });
            };
            tx.oncomplete = function () { db.close(); resolve(true); };
            tx.onerror = function () { db.close(); resolve(false); };
          } catch (e) { try { db.close(); } catch (err) {} resolve(false); }
        };
        req.onerror = function () { resolve(false); };
      } catch (e) { resolve(false); }
    });
  }
  function dbExists(name) {
    return new Promise(function (res) {
      if (!indexedDB.databases) { res(true); return; }
      indexedDB.databases().then(function (l) { res(!!l && l.some(function (d) { return d && d.name === name; })); }).catch(function () { res(true); });
    });
  }
  async function setOfflineCss(css) {
    if (!(await dbExists('MeetSettingsDB'))) throw new Error('线下设置库还不存在，先打开一次线下模式');
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open('MeetSettingsDB');
      req.onsuccess = function () {
        var db = req.result;
        try {
          if (!db.objectStoreNames.contains('settings')) { db.close(); reject(new Error('settings 表不存在')); return; }
          var tx = db.transaction('settings', 'readwrite');
          var store = tx.objectStore('settings');
          var g = store.get('main_settings');
          g.onsuccess = function () { var rec = g.result || { id: 'main_settings' }; rec.id = 'main_settings'; rec.customCSS = css; store.put(rec); };
          tx.oncomplete = function () { db.close(); resolve(true); };
          tx.onerror = function () { db.close(); reject(new Error('写入失败')); };
        } catch (e) { try { db.close(); } catch (err) {} reject(e); }
      };
      req.onerror = function () { reject(new Error('打开库失败')); };
    });
  }
  /* ---------- 表情包：写入 nano_api_db / emoji_data / nano_emoji_data ---------- */
  function openEmojiDB() {
    return new Promise(function (res, rej) {
      try {
        var req = indexedDB.open('nano_api_db', 2);
        req.onupgradeneeded = function (e) {
          var d = e.target.result;
          if (!d.objectStoreNames.contains('api_data')) d.createObjectStore('api_data', { keyPath: 'key' });
          if (!d.objectStoreNames.contains('emoji_data')) d.createObjectStore('emoji_data', { keyPath: 'key' });
          if (!d.objectStoreNames.contains('favorite_data')) d.createObjectStore('favorite_data', { keyPath: 'key' });
        };
        req.onsuccess = function () { res(req.result); };
        req.onerror = function () { rej(req.error); };
      } catch (e) { rej(e); }
    });
  }
  function getEmojiDataRaw() {
    return openEmojiDB().then(function (db) {
      return new Promise(function (res) {
        try {
          if (!db.objectStoreNames.contains('emoji_data')) { db.close(); res(null); return; }
          var rq = db.transaction('emoji_data', 'readonly').objectStore('emoji_data').get('nano_emoji_data');
          rq.onsuccess = function () { db.close(); res(rq.result ? rq.result.value : null); };
          rq.onerror = function () { db.close(); res(null); };
        } catch (e) { res(null); }
      });
    }).catch(function () { return null; });
  }
  function saveEmojiDataRaw(data) {
    try { localStorage.setItem('nano_emoji_data', JSON.stringify(data)); } catch (e) {}
    return openEmojiDB().then(function (db) {
      return new Promise(function (res) {
        try {
          var tx = db.transaction('emoji_data', 'readwrite');
          tx.objectStore('emoji_data').put({ key: 'nano_emoji_data', value: data });
          tx.oncomplete = function () { db.close(); res(true); };
          tx.onerror = function () { db.close(); res(false); };
        } catch (e) { res(false); }
      });
    }).catch(function () { return false; });
  }
  async function addEmoji(groupName, emojis) {
    var data = await getEmojiDataRaw();
    if (!data || !Array.isArray(data.emojiGroups)) data = { emojiGroups: [], balance: 0, favorites: [] };
    var list = (emojis || []).map(function (e) {
      return { name: String((e && e.name) || '').trim(), url: String((e && (e.url || e.src || e.image)) || '').trim() };
    }).filter(function (e) { return e.url; });
    if (!list.length) throw new Error('没有可添加的表情（缺少图片地址）');
    // 记住这些表情 URL：以后即使从表情库删除，图库也不会再把它们当成普通照片收录
    try {
      var hk = 'nano_emoji_url_history';
      var hist = JSON.parse(localStorage.getItem(hk) || '[]');
      if (!Array.isArray(hist)) hist = [];
      var seenHist = {};
      hist.forEach(function (u) { seenHist[String(u)] = 1; });
      list.forEach(function (e) { if (!seenHist[e.url]) { seenHist[e.url] = 1; hist.push(e.url); } });
      if (hist.length > 4000) hist = hist.slice(-4000);
      localStorage.setItem(hk, JSON.stringify(hist));
    } catch (e) {}
    var name = String(groupName || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 24) || '纳米表情';
    var group = data.emojiGroups.find(function (g) { return g && g.name === name; });
    if (!group) {
      group = { id: 'g' + Date.now() + '_' + Math.random().toString(36).slice(2, 5), name: name, emojis: [] };
      data.emojiGroups.push(group);
    }
    if (!Array.isArray(group.emojis)) group.emojis = [];
    var seen = {};
    group.emojis.forEach(function (e) { if (e && e.url) seen[e.url] = 1; });
    list.forEach(function (e) {
      if (seen[e.url]) return;
      seen[e.url] = 1;
      group.emojis.push({ id: genId('e'), name: e.name || '', url: e.url });
    });
    await saveEmojiDataRaw(data);
    try { window.dispatchEvent(new CustomEvent('nanoEmojiUpdated')); } catch (e) {}
    try { window.parent.postMessage({ type: 'nanoEmojiUpdated' }, '*'); } catch (e) {}
    return group;
  }

  function genId(p) { return p + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6); }
  function normalizeEntry(e) {
    e = e || {};
    return {
      id: genId('e'), enabled: true,
      title: e.title || '', keywords: e.keywords || e.keys || '',
      keywordEnabled: e.keywordEnabled !== false, vectorEnabled: !!e.vectorEnabled,
      permanent: !!e.permanent, position: e.position || 'before_char',
      scanDepth: e.scanDepth || 4, priority: e.priority || 100,
      probability: e.probability || 100, content: e.content || e.text || '',
      collapsed: false
    };
  }
  async function getWorldbookData() {
    var rec = await idbGet('nano_worldbook_db', 'worldbook_data', 'data');
    var v = (rec && rec.value && typeof rec.value === 'object') ? rec.value : rec;
    if (!v || !Array.isArray(v.files)) v = { groups: [{ id: 'g1', name: '默认分组' }], files: [] };
    if (!Array.isArray(v.groups)) v.groups = [{ id: 'g1', name: '默认分组' }];
    return v;
  }
  async function saveWorldbookData(data) {
    if (data && typeof data === 'object') data.rev = Math.max(Date.now(), (Number(data.rev) || 0) + 1);
    await new Promise(function (resolve) {
      var req = indexedDB.open('nano_worldbook_db', 1);
      req.onupgradeneeded = function (e) {
        var d = e.target.result;
        if (!d.objectStoreNames.contains('worldbook_data')) d.createObjectStore('worldbook_data', { keyPath: 'key' });
      };
      req.onsuccess = function () {
        var db = req.result;
        try {
          var tx = db.transaction('worldbook_data', 'readwrite');
          tx.objectStore('worldbook_data').put({ key: 'data', value: data });
          tx.oncomplete = function () { db.close(); resolve(true); };
          tx.onerror = function () { db.close(); resolve(false); };
        } catch (e) { try { db.close(); } catch (err) {} resolve(false); }
      };
      req.onerror = function () { resolve(false); };
    });
    try { localStorage.setItem('nano_worldbook_data_v5', JSON.stringify(data)); } catch (e) {}
  }
  // 同步读取已有世界书（localStorage 镜像，与 worldbook.js / saveWorldbookData 保持一致），
  // 供 systemPrompt 列出书名，模型才能把条目「填入」到指定世界书。
  function worldbookNamesForPrompt() {
    try {
      var raw = localStorage.getItem('nano_worldbook_data_v5');
      if (!raw) return [];
      var d = JSON.parse(raw);
      var files = (d && Array.isArray(d.files)) ? d.files : [];
      return files.map(function (f) {
        return { name: String((f && f.name) || '未命名'), count: (f && Array.isArray(f.entries)) ? f.entries.length : 0 };
      });
    } catch (e) { return []; }
  }
  function ensureGroup(data, groupName) {
    var gname = String(groupName || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 30);
    if (!gname) return null;
    if (!Array.isArray(data.groups)) data.groups = [];
    var g = data.groups.find(function (x) { return x && x.name === gname; });
    if (!g) { g = { id: 'g_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5), name: gname }; data.groups.push(g); }
    return g.id;
  }
  // 新建世界书，或把条目追加 / 覆盖进已有世界书（args.worldbook 填书名或 id）。
  async function addWorldbook(name, entries, target, group, replace) {
    var data = await getWorldbookData();
    var list = (entries || []).map(normalizeEntry);
    if (!list.length) throw new Error('没有可写入的条目（entries 为空）');
    var targetName = String(target || '').trim();
    var file = null;
    if (targetName) {
      file = (data.files || []).find(function (f) {
        return f && (f.id === targetName || f.name === targetName);
      });
    }
    if (file) {
      var before = cloneVersionValue(file);
      if (replace) {
        file.entries = list;
      } else {
        if (!Array.isArray(file.entries)) file.entries = [];
        list.forEach(function (e) { file.entries.push(e); });
      }
      if (group) { var gid = ensureGroup(data, group); if (gid) file.group = gid; }
      file.size = Math.ceil(JSON.stringify(file.entries).length / 1024) + 'KB';
      file.ext = file.ext || 'json';
      await saveWorldbookData(data);
      var note = replace ? ('覆盖为 ' + list.length + ' 条') : ('追加 ' + list.length + ' 条');
      var v = null;
      try { v = await recordVersionUpdate('worldbook:' + file.id, '世界书「' + (file.name || file.id) + '」', before, cloneVersionValue(file), note); } catch (e) {}
      return { file: file, created: false, added: list.length, replaced: !!replace, version: v };
    }
    var gid = group ? ensureGroup(data, group) : null;
    file = {
      id: 'f_' + Date.now(), name: name || '纳米世界书', entries: list,
      group: gid, scope: 'global', boundCharacters: [], size: Math.ceil(JSON.stringify(list).length / 1024) + 'KB', ext: 'json'
    };
    if (!Array.isArray(data.files)) data.files = [];
    data.files.push(file);
    await saveWorldbookData(data);
    var cv = null;
    try { cv = await recordVersionCreate('worldbook:' + file.id, '世界书「' + (file.name || file.id) + '」', cloneVersionValue(file), '创建'); } catch (e) {}
    return { file: file, created: true, added: list.length, version: cv };
  }
  // 把当前聊天角色（chat_inner?chat=角色id）的头像写进角色库，真正做到「换头像」。
  // 之前没有这个能力，所以 iOS 上发图给纳米后它只能说「做了」却执行不出效果。
  function getChatId() {
    try { return new URLSearchParams(location.search).get('chat') || NANO_ID; } catch (e) { return NANO_ID; }
  }
  function setCharacterAvatar(chatId, url) {
    return new Promise(function (resolve, reject) {
      if (!url) { reject(new Error('缺少头像地址（没找到可用的图片）')); return; }
      try {
        var req = indexedDB.open('nano_characters_db');
        req.onupgradeneeded = function (e) {
          var d = e.target.result;
          if (!d.objectStoreNames.contains('characters')) d.createObjectStore('characters', { keyPath: 'id' });
        };
        req.onsuccess = function () {
          var db = req.result;
          try {
            var tx = db.transaction('characters', 'readwrite');
            var store = tx.objectStore('characters');
            var g = store.get(chatId);
            g.onsuccess = function () {
              var rec = g.result;
              if (!rec) { db.close(); reject(new Error('没找到当前角色（这可能不是角色私聊）')); return; }
              rec.avatar = url;
              store.put(rec);
            };
            g.onerror = function () { db.close(); reject(new Error('读取角色失败')); };
            tx.oncomplete = function () { db.close(); resolve(true); };
            tx.onerror = function () { db.close(); reject(new Error('写入角色失败')); };
          } catch (e) { try { db.close(); } catch (err) {} reject(e); }
        };
        req.onerror = function () { reject(new Error('打开角色库失败')); };
      } catch (e) { reject(e); }
    });
  }
  async function setAvatar(args) {
    args = args || {};
    var url = String(args.url || '').trim();
    if (!url && args.useLast) url = String(window.__nanoLastImage || '').trim();
    if (!url && args.useLast) {
      // 兜底：从最近一条用户发来的图片消息里找
      try {
        var st = JSON.parse(localStorage.getItem('chat_messages_' + getChatId()) || '[]');
        for (var i = st.length - 1; i >= 0; i--) {
          var m = st[i];
          if (m && m.type === 'right' && m.isImage && m.imageData && m.imageData.url) { url = m.imageData.url; break; }
        }
      } catch (e) {}
    }
    await setCharacterAvatar(getChatId(), url);
    // 同页立即预览：顶栏头像 / 正在输入头像先换掉（消息头像会在重新打开聊天时全部刷新）
    try {
      var img = document.getElementById('avatarImage');
      var ph = document.getElementById('avatarPlaceholder');
      if (img && url) { img.src = url; img.style.display = 'block'; if (ph) ph.style.display = 'none'; }
      var typing = document.getElementById('typingAvatar');
      if (typing && url) { typing.innerHTML = '<img src="' + url.replace(/"/g, '') + '" alt="">'; }
    } catch (e) {}
    return true;
  }

  async function applyBeautify(scope, name, css, append) {
    css = String(css || '');
    name = String(name || '').trim() || '纳米预设';
    if (append) {
      var prev = '';
      try {
        if (scope === 'global') prev = localStorage.getItem('beautify_global_v2') || localStorage.getItem('beautify_global') || '';
        else if (scope === 'chat') prev = localStorage.getItem('beautify_chat_v2') || localStorage.getItem('beautify_chat') || '';
        else if (scope === 'chat-avatar') prev = localStorage.getItem('beautify_chat_avatar') || '';
        else if (scope === 'heart') prev = localStorage.getItem('nano_voice_applied_css') || '';
        else if (scope === 'offline') prev = await readOfflineCss();
      } catch (e) {}
      if (prev) css = prev + '\n' + css;
    }
    if (scope === 'global') {
      localStorage.setItem('beautify_global_v2', css); localStorage.setItem('beautify_global', css);
      savePreset('global', name, css, append); broadcast('global', css);
    } else if (scope === 'chat') {
      localStorage.setItem('beautify_chat_v2', css); localStorage.setItem('beautify_chat', css);
      savePreset('chat', name, css, append); broadcast('chat', css);
    } else if (scope === 'chat-avatar') {
      localStorage.setItem('beautify_chat_avatar', css);
      // 顺带把头像框地址写进 nano_avatar_frame，实时聊天才会插入真实叠加元素
      try {
        var fm = css.match(/url\(["']?([^"')]+)["']?\)/i);
        if (fm && fm[1]) {
          var sc = css.match(/top\s*:\s*(-?\d+)%/i) || css.match(/left\s*:\s*(-?\d+)%/i);
          localStorage.setItem('nano_avatar_frame', JSON.stringify({ url: fm[1], scale: sc ? Math.abs(parseInt(sc[1], 10)) : 16 }));
        } else {
          localStorage.removeItem('nano_avatar_frame');
        }
      } catch (e) {}
      savePreset('chat-avatar', name, css, append); broadcast('chat-avatar', css);
    } else if (scope === 'heart') {
      localStorage.setItem('nano_voice_applied_css', css);
      // 写进心声自己的模板库，心声面板下拉里就能看到并切换
      await saveHeartTemplate(name, css);
      try { window.parent.postMessage({ type: 'nanoVoiceCss', css: css, name: name }, '*'); } catch (e) {}
    } else if (scope === 'offline') {
      await setOfflineCss(css);
      savePreset('offline', name, css, append);
      // 通知已打开的线下页立即重读设置并套用（不用退出重进）
      try { window.parent.postMessage({ type: 'offlineSettingsChanged' }, '*'); } catch (e) {}
    } else {
      throw new Error('未知 scope：' + scope);
    }
  }
  function openPage(url) {
    if (!url) throw new Error('缺少 url');
    try { window.parent.postMessage({ type: 'openFullscreen', url: url, title: '', source: 'more', showBack: false }, '*'); }
    catch (e) { window.location.href = url; }
  }
  // 直接更换当前聊天背景（等同聊天设置里的「换背景」）
  async function setChatBackground(color, imageUrl) {
    var chatId = NANO_ID;
    try { chatId = new URLSearchParams(location.search).get('chat') || NANO_ID; } catch (e) {}
    var key = function (s) { return 'chat_setting_' + s + '_' + chatId; };
    color = String(color || '').trim();
    imageUrl = String(imageUrl || '').trim();
    if (imageUrl) {
      try { localStorage.setItem(key('bgType'), JSON.stringify('image')); } catch (e) {}
      try { if (typeof localforage !== 'undefined') await localforage.setItem(key('bgImage'), imageUrl); } catch (e) {}
    } else {
      try { localStorage.setItem(key('bgType'), JSON.stringify('color')); } catch (e) {}
      try { localStorage.setItem(key('bgColor'), JSON.stringify(color || '#ffffff')); } catch (e) {}
      try { if (typeof localforage !== 'undefined') await localforage.removeItem(key('bgImage')); } catch (e) {}
    }
    try {
      window.parent.postMessage({
        type: 'backgroundChanged', chatId: chatId,
        bgType: imageUrl ? 'image' : 'color',
        bgColor: color || '#ffffff',
        bgImage: imageUrl || ''
      }, '*');
    } catch (e) {}
    return true;
  }
  /* ---------- 纳米扩展权限：清空美化 / 改人设 / 人设历史版本 ---------- */
  function openCharsDb() {
    return new Promise(function (res) {
      try {
        var r = indexedDB.open('nano_characters_db', 1);
        r.onupgradeneeded = function (e) { try { var d = e.target.result; if (!d.objectStoreNames.contains('characters')) d.createObjectStore('characters', { keyPath: 'id' }); } catch (x) {} };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { res(null); };
      } catch (e) { res(null); }
    });
  }
  function findCharacter(key) {
    return openCharsDb().then(function (db) {
      if (!db) return null;
      return new Promise(function (res) {
        try {
          var tx = db.transaction('characters', 'readonly');
          var g = tx.objectStore('characters').getAll();
          g.onsuccess = function () {
            var list = g.result || [];
            var c = list.find(function (x) { return x && (String(x.id) === String(key) || x.name === key); });
            db.close(); res(c || null);
          };
          g.onerror = function () { db.close(); res(null); };
        } catch (e) { res(null); }
      });
    });
  }
  function putCharacter(rec) {
    return openCharsDb().then(function (db) {
      if (!db) return false;
      return new Promise(function (res) {
        try {
          var tx = db.transaction('characters', 'readwrite');
          tx.objectStore('characters').put(rec);
          tx.oncomplete = function () { db.close(); res(true); };
          tx.onerror = function () { db.close(); res(false); };
        } catch (e) { res(false); }
      });
    });
  }
  // 模型的参数名不总是 setting（常见 content / persona / text），统一取一次，
  // 否则会执行成「空人设」：角色被清空、归档文件也因为没有内容而被跳过。
  function personaTextOf(args) {
    args = args || {};
    var v = args.setting;
    if (v == null) v = args.persona;
    if (v == null) v = args.content;
    if (v == null) v = args.text;
    if (v == null) v = args.desc;
    if (v == null) v = args.description;
    return v == null ? '' : String(v);
  }
  // 开场白参数名也不统一：greetings / openings / alternate_greetings / first_mes 都收
  function greetingsOf(args) {
    args = args || {};
    var arr = [];
    function push(v) {
      if (Array.isArray(v)) v.forEach(push);
      else if (typeof v === 'string' && v.trim()) arr.push(v.trim());
    }
    push(args.greetings);
    push(args.openings);
    push(args.alternate_greetings);
    push(args.first_mes);
    push(args.firstMessage);
    push(args.opening);
    return arr.filter(function (s, i) { return s && arr.indexOf(s) === i; }).slice(0, 12);
  }
  function notifyCharsChanged() {
    try { if (window.parent !== window) window.parent.postMessage({ type: 'contactsDataUpdated' }, '*'); } catch (e) {}
    try { if (window.parent !== window) window.parent.postMessage({ type: 'homeDataUpdated' }, '*'); } catch (e) {}
  }
  function openMaskDataDb() {
    return new Promise(function (resolve) {
      try {
        var req = indexedDB.open('nano_mask_db', 1);
        req.onupgradeneeded = function (e) {
          try { var d = e.target.result; if (!d.objectStoreNames.contains('mask_data')) d.createObjectStore('mask_data', { keyPath: 'key' }); } catch (x) {}
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { resolve(null); };
      } catch (e) { resolve(null); }
    });
  }
  async function readMaskData() {
    var data = null;
    try {
      var raw = localStorage.getItem('nano_mask_data') || localStorage.getItem('nano_home_data') || localStorage.getItem('peach_home_data');
      if (raw) data = JSON.parse(raw);
    } catch (e) {}
    if (!data || !Array.isArray(data.masks)) {
      var db = await openMaskDataDb();
      if (db) {
        try {
          data = await new Promise(function (resolve) {
            var r = db.transaction('mask_data', 'readonly').objectStore('mask_data').get('data');
            r.onsuccess = function () { resolve(r.result ? r.result.value : null); };
            r.onerror = function () { resolve(null); };
          });
        } finally { try { db.close(); } catch (e) {} }
      }
    }
    if (!data || !Array.isArray(data.masks)) data = { masks: [], currentMaskId: null };
    return data;
  }
  async function saveMaskData(data) {
    data = data || { masks: [] };
    if (!Array.isArray(data.masks)) data.masks = [];
    data.updatedAt = Date.now();
    try { localStorage.setItem('nano_mask_data', JSON.stringify(data)); } catch (e) {}
    var db = await openMaskDataDb();
    if (db) {
      try {
        await new Promise(function (resolve) {
          var tx = db.transaction('mask_data', 'readwrite');
          tx.objectStore('mask_data').put({ key: 'data', value: data });
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { resolve(); };
        });
      } finally { try { db.close(); } catch (e) {} }
    }
    try { if (window.parent !== window) window.parent.postMessage({ type: 'homeDataUpdated', data: data }, '*'); } catch (e) {}
    return data;
  }
  async function resolveMaskId(nameOrId, strict) {
    var data = await readMaskData();
    var key = String(nameOrId || '').trim();
    if (key) {
      var hit = data.masks.find(function (m) { return m && (String(m.id) === key || m.name === key); });
      if (hit) return hit.id;
      if (strict) throw new Error('找不到面具：' + key);
    }
    if (data.currentMaskId) {
      var cur = data.masks.find(function (m) { return m && String(m.id) === String(data.currentMaskId); });
      if (cur) return cur.id;
    }
    return (data.masks[0] && data.masks[0].id) ? data.masks[0].id : '';
  }
  function appendText(base, add) {
    base = String(base || '').trim();
    add = String(add || '').trim();
    if (!add) return base;
    if (!base) return add;
    return base + '\n\n【补充细节】\n' + add;
  }
  function wantsAppend(args) {
    args = args || {};
    return args.append === true || args.add === true || args.addDetails === true || args.merge === true;
  }
  async function createCharacter(args) {
    args = args || {};
    var name = String(args.name || args.title || '').trim();
    if (!name) throw new Error('缺少角色名 name');
    var setting = personaTextOf(args);
    if (!setting.trim()) throw new Error('缺少角色人设 setting');
    var existing = await findCharacter(args.id || name);
    if (existing) {
      pushVersion(existing.id, existing.name, existing.setting || '');
      existing.setting = wantsAppend(args) ? appendText(existing.setting, setting) : setting;
      if (args.gender) existing.gender = String(args.gender);
      if (args.nationality) existing.nationality = String(args.nationality);
      if (args.avatar) existing.avatar = String(args.avatar);
      var incomingGreetings = greetingsOf(args);
      if (incomingGreetings.length) existing.greetings = incomingGreetings;
      if (args.bindUser || args.mask) existing.bindUser = await resolveMaskId(args.bindUser || args.mask, true);
      await putCharacter(existing);
      notifyCharsChanged();
      return { id: existing.id, name: existing.name, updated: true };
    }
    var bindUser = args.bindUser || args.mask || '';
    if (bindUser) bindUser = await resolveMaskId(bindUser, true);
    else bindUser = await resolveMaskId();
    var rec = {
      id: String(args.id || ('c' + Date.now() + Math.random().toString(36).slice(2, 5))),
      name: name,
      avatar: String(args.avatar || ''),
      gender: String(args.gender || '未知'),
      nationality: String(args.nationality || '中国'),
      setting: setting,
      bindUser: bindUser,
      isNpc: false,
      nanoAssistant: false,
      greetings: greetingsOf(args),
      worldbookBindings: []
    };
    await putCharacter(rec);
    notifyCharsChanged();
    return { id: rec.id, name: rec.name, created: true, bindUser: bindUser };
  }
  async function createMask(args) {
    args = args || {};
    var name = String(args.name || args.mask || '').trim();
    if (!name) throw new Error('缺少面具名 name');
    var setting = personaTextOf(args);
    var data = await readMaskData();
    var existing = data.masks.find(function (m) {
      return m && (String(m.id) === String(args.id || '') || m.name === name);
    });
    if (existing && !setting.trim() && args.clear !== true) throw new Error('缺少面具人设 setting');
    var id = existing ? existing.id : String(args.id || ('m' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4)));
    var rec = Object.assign({}, existing || {}, {
      id: id,
      name: name,
      wechat: String(args.wechat || (existing && existing.wechat) || '未设置'),
      gender: String(args.gender || (existing && existing.gender) || '未知')
    });
    if (setting.trim() || args.clear === true) rec.setting = setting;
    if (!existing) data.masks.push(rec);
    else {
      var idx = data.masks.findIndex(function (m) { return m && String(m.id) === String(id); });
      data.masks[idx] = rec;
    }
    if (!data.currentMaskId || args.current === true || args.setCurrent === true) data.currentMaskId = id;
    await saveMaskData(data);
    notifyCharsChanged();
    return { id: id, name: name, updated: !!existing, current: data.currentMaskId === id };
  }
  async function bindCharacter(charKey, maskKey) {
    var c = await findCharacter(charKey);
    if (!c) throw new Error('找不到角色：' + (charKey || ''));
    var maskId = await resolveMaskId(maskKey, !!String(maskKey || '').trim());
    if (!maskId) throw new Error('找不到面具，请先创建 user 面具');
    c.bindUser = maskId;
    await putCharacter(c);
    notifyCharsChanged();
    return { charId: c.id, charName: c.name, maskId: maskId };
  }
  function pvKey(id) { return 'nano_persona_versions_' + id; }
  function getVersions(id) { try { return JSON.parse(localStorage.getItem(pvKey(id)) || '[]') || []; } catch (e) { return []; } }
  function pushVersion(id, name, setting) {
    try {
      var list = getVersions(id);
      list.unshift({ ts: Date.now(), name: name || '', setting: String(setting || '') });
      if (list.length > 30) list = list.slice(0, 30);
      localStorage.setItem(pvKey(id), JSON.stringify(list));
    } catch (e) {}
  }
  function clearAppliedKeysInIDB(keys) {
    openBeautifyDB().then(function (db) {
      if (!db) return;
      try {
        var tx = db.transaction('settings', 'readwrite');
        var st = tx.objectStore('settings');
        (keys || []).forEach(function (k) { st.put({ key: k, value: '' }); });
        tx.oncomplete = function () { try { db.close(); } catch (e) {} };
        tx.onerror = function () { try { db.close(); } catch (e) {} };
      } catch (e) { try { db.close(); } catch (err) {} }
    });
  }
  function clearBeautifyScope(scope) {
    scope = String(scope || '').trim();
    if (scope === 'chat') { try { localStorage.removeItem('beautify_chat'); localStorage.removeItem('beautify_chat_v2'); } catch (e) {} clearAppliedKeysInIDB(['applied_chat']); broadcast('chat', ''); }
    else if (scope === 'groups') { try { localStorage.removeItem('beautify_groups'); localStorage.removeItem('beautify_groups_v2'); } catch (e) {} clearAppliedKeysInIDB(['applied_groups']); broadcast('groups', ''); }
    else if (scope === 'heart') { try { localStorage.removeItem('nano_voice_applied_css'); } catch (e) {} try { window.parent.postMessage({ type: 'nanoVoiceCss', css: '', name: '' }, '*'); } catch (e) {} }
    else if (scope === 'global') { try { localStorage.removeItem('beautify_global'); localStorage.removeItem('beautify_global_v2'); } catch (e) {} clearAppliedKeysInIDB(['applied_global']); broadcast('global', ''); }
    else if (scope === 'offline') { return setOfflineCss('').then(function () { try { window.parent.postMessage({ type: 'offlineSettingsChanged' }, '*'); } catch (e) {} }); }
    else throw new Error('未知 scope：' + scope);
  }
  async function editPersona(key, setting, append) {
    setting = String(setting || '');
    if (!setting.trim()) throw new Error('人设内容为空，已取消写入（避免把人设清空）');
    var c = await findCharacter(key);
    // 角色还不存在时直接新建：之前只抛「找不到角色」，用户会觉得「纳米写了人设但哪里都没有」。
    if (!c) {
      var made = await createCharacter({ name: key, setting: setting });
      return { ok: true, created: true, id: made.id, name: made.name };
    }
    pushVersion(c.id, c.name, c.setting || '');
    c.setting = append ? appendText(c.setting, setting) : setting;
    await putCharacter(c);
    notifyCharsChanged();
    return { ok: true, id: c.id, name: c.name, appended: !!append };
  }
  async function savePersonaVersion(key) {
    var c = await findCharacter(key);
    if (!c) throw new Error('找不到角色：' + key);
    pushVersion(c.id, c.name, c.setting || '');
    return getVersions(c.id).length;
  }
  async function listPersonaVersions(key) {
    var c = await findCharacter(key);
    if (!c) throw new Error('找不到角色：' + key);
    var list = getVersions(c.id);
    var text = list.map(function (v, i) { return '#' + (i + 1) + ' ' + new Date(v.ts).toLocaleString() + '：' + String(v.setting || '').slice(0, 40); }).join('\n');
    try { window.parent.postMessage({ type: 'alert', message: '人设历史版本：\n' + (text || '（暂无）') }, '*'); } catch (e) {}
    return text || '（暂无历史版本）';
  }
  async function restorePersonaVersion(key, index) {
    var c = await findCharacter(key);
    if (!c) throw new Error('找不到角色：' + key);
    var list = getVersions(c.id);
    var i = parseInt(index, 10) - 1;
    if (!(i >= 0 && i < list.length)) throw new Error('版本号不存在：' + index);
    pushVersion(c.id, c.name, c.setting || '');       // 回退前先存当前，便于再回退
    c.setting = list[i].setting || '';
    await putCharacter(c);
    try { if (window.parent !== window) window.parent.postMessage({ type: 'contactsDataUpdated' }, '*'); } catch (e) {}
    return true;
  }

  /* ---------- 通用「修改版本」历史（v0 起始，可回退） ---------- */
  // 目前覆盖：世界书、AppStore 应用。每次由纳米写入前都会先记下旧内容，
  // 第一次修改自动生成 v0（初始），之后 v1、v2……；回退只移动当前指针，不丢历史。
  var VERSION_DB = 'nano_versions_db';
  var VERSION_STORE = 'versions';
  function openVersionDB() {
    // 每次操作都开一个新连接：读写完马上 close，避免复用到已关闭的连接。
    return new Promise(function (resolve, reject) {
      try {
        var req = indexedDB.open(VERSION_DB, 1);
        req.onupgradeneeded = function (e) {
          var db = e.target.result;
          if (!db.objectStoreNames.contains(VERSION_STORE)) db.createObjectStore(VERSION_STORE, { keyPath: 'key' });
        };
        req.onsuccess = function (e) { resolve(e.target.result); };
        req.onerror = function () { reject(req.error || new Error('版本库打开失败')); };
      } catch (e) { reject(e); }
    });
  }
  function verGet(key) {
    return openVersionDB().then(function (db) {
      return new Promise(function (resolve) {
        try {
          var r = db.transaction(VERSION_STORE, 'readonly').objectStore(VERSION_STORE).get(key);
          r.onsuccess = function () { try { db.close(); } catch (e) {} resolve(r.result || null); };
          r.onerror = function () { try { db.close(); } catch (e) {} resolve(null); };
        } catch (e) { try { db.close(); } catch (err) {} resolve(null); }
      });
    }).catch(function () { return null; });
  }
  function verPut(rec) {
    return openVersionDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        try {
          var tx = db.transaction(VERSION_STORE, 'readwrite');
          tx.objectStore(VERSION_STORE).put(rec);
          tx.oncomplete = function () { try { db.close(); } catch (e) {} resolve(true); };
          tx.onerror = function () { try { db.close(); } catch (e) {} reject(tx.error); };
        } catch (e) { try { db.close(); } catch (err) {} reject(e); }
      });
    });
  }
  function cloneVersionValue(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function normalizeVersionRecord(rec, key, label) {
    rec = rec && typeof rec === 'object' ? rec : {};
    rec.key = key;
    rec.label = label || rec.label || key;
    if (!Array.isArray(rec.versions)) rec.versions = [];
    var maxV = 0;
    rec.versions.forEach(function (v) { maxV = Math.max(maxV, parseInt(v && v.v, 10) || 0); });
    if (typeof rec.next !== 'number' || rec.next < maxV) rec.next = maxV;
    if (typeof rec.current !== 'number') rec.current = rec.next;
    return rec;
  }
  async function recordVersionCreate(key, label, snapshot, note) {
    var rec = normalizeVersionRecord(await verGet(key), key, label);
    var v = 0;
    if (rec.versions.length) {
      v = rec.next + 1;
      rec.next = v;
    } else {
      rec.next = 0;
    }
    rec.versions.push({ v: v, ts: Date.now(), note: note || '创建', snapshot: cloneVersionValue(snapshot) });
    rec.current = v;
    await verPut(rec);
    try { localStorage.setItem('nano_last_version_target', key); } catch (e) {}
    return v;
  }
  async function recordVersionUpdate(key, label, before, after, note) {
    var rec = normalizeVersionRecord(await verGet(key), key, label);
    if (!rec.versions.length) {
      rec.versions.push({ v: 0, ts: Date.now(), note: '初始（第一次修改前）', snapshot: cloneVersionValue(before) });
      rec.next = 0;
      rec.current = 0;
    }
    var v = rec.next + 1;
    rec.next = v;
    rec.versions.push({ v: v, ts: Date.now(), note: note || '', snapshot: cloneVersionValue(after) });
    rec.current = v;
    await verPut(rec);
    try { localStorage.setItem('nano_last_version_target', key); } catch (e) {}
    return v;
  }
  async function getAppRecord(key) {
    var db = await openAppStoreDB();
    if (!db) return null;
    return new Promise(function (resolve) {
      try {
        var g = db.transaction('apps', 'readonly').objectStore('apps').getAll();
        g.onsuccess = function () {
          db.close();
          var list = g.result || [];
          resolve(list.find(function (x) { return x && (String(x.id) === String(key) || x.name === key); }) || null);
        };
        g.onerror = function () { db.close(); resolve(null); };
      } catch (e) { try { db.close(); } catch (err) {} resolve(null); }
    });
  }
  async function resolveVersionTarget(target, name) {
    target = String(target || '').toLowerCase();
    var key = String(name || '').trim();
    // 用户刚让纳米改完就说「回到 v8」时，通常不会重复书名：优先用最近一次修改的对象。
    if (!key) {
      var last = '';
      try { last = localStorage.getItem('nano_last_version_target') || ''; } catch (e) {}
      if (last.indexOf('worldbook:') === 0) {
        var lid = last.slice(10);
        var ldata = await getWorldbookData();
        var lf = (ldata.files || []).find(function (x) { return x && String(x.id) === lid; });
        if (lf) return { kind: 'worldbook', key: last, label: '世界书「' + (lf.name || lf.id) + '」', record: lf };
      } else if (last.indexOf('app:') === 0) {
        var la = await getAppRecord(last.slice(4));
        if (la) return { kind: 'app', key: last, label: 'App「' + (la.name || la.id) + '」', record: la };
      }
    }
    if (!key) throw new Error('缺少要回退的名称或 id');
    if (!target || target === 'worldbook' || target === '世界书') {
      var data = await getWorldbookData();
      var f = (data.files || []).find(function (x) { return x && (String(x.id) === key || x.name === key); });
      if (f) return { kind: 'worldbook', key: 'worldbook:' + f.id, label: '世界书「' + (f.name || f.id) + '」', record: f };
    }
    if (!target || target === 'app' || target === 'application' || target === '应用') {
      var a = await getAppRecord(key);
      if (a) return { kind: 'app', key: 'app:' + a.id, label: 'App「' + (a.name || a.id) + '」', record: a };
    }
    throw new Error('找不到要查看版本的' + (target || '对象') + '：' + key);
  }
  async function listVersions(args) {
    args = args || {};
    var t = await resolveVersionTarget(args.target, args.name || args.id || args.key);
    var rec = normalizeVersionRecord(await verGet(t.key), t.key, t.label);
    if (!rec.versions.length) return '「' + t.label + '」还没有版本记录；纳米第一次修改时会自动把修改前的内容存为 v0。';
    var lines = rec.versions.map(function (v) {
      var mark = Number(v.v) === Number(rec.current) ? '▶ ' : '  ';
      return mark + 'v' + v.v + ' · ' + new Date(v.ts).toLocaleString() + (v.note ? ' · ' + v.note : '');
    });
    return '「' + t.label + '」版本历史：\n' + lines.join('\n') + '\n当前：v' + rec.current;
  }
  async function restoreVersion(args) {
    args = args || {};
    var t = await resolveVersionTarget(args.target, args.name || args.id || args.key);
    var version = parseInt(args.version != null ? args.version : args.v, 10);
    if (!(version >= 0)) throw new Error('请提供要回退的版本号，例如 version: 8');
    var rec = normalizeVersionRecord(await verGet(t.key), t.key, t.label);
    var entry = rec.versions.find(function (x) { return Number(x.v) === version; });
    if (!entry) throw new Error('「' + t.label + '」没有 v' + version + '（可用版本：' + rec.versions.map(function (x) { return 'v' + x.v; }).join('、') + '）');
    if (t.kind === 'worldbook') {
      var data = await getWorldbookData();
      var idx = (data.files || []).findIndex(function (x) { return x && String(x.id) === String(entry.snapshot && entry.snapshot.id); });
      if (idx < 0) throw new Error('世界书已不存在，无法回退');
      data.files[idx] = cloneVersionValue(entry.snapshot);
      await saveWorldbookData(data);
      try { if (window.parent !== window) window.parent.postMessage({ type: 'worldbookUpdated' }, '*'); } catch (e) {}
    } else if (t.kind === 'app') {
      var db = await openAppStoreDB();
      if (!db) throw new Error('AppStore 数据库打开失败');
      await new Promise(function (resolve, reject) {
        try {
          var tx = db.transaction('apps', 'readwrite');
          tx.objectStore('apps').put(cloneVersionValue(entry.snapshot));
          tx.oncomplete = function () { db.close(); resolve(true); };
          tx.onerror = function () { db.close(); reject(tx.error || new Error('写入 AppStore 失败')); };
        } catch (e) { try { db.close(); } catch (err) {} reject(e); }
      });
      try { window.parent.postMessage({ type: 'nanoAppInstalled', appId: entry.snapshot.id, name: entry.snapshot.name }, '*'); } catch (e) {}
    }
    rec.current = version;
    await verPut(rec);
    return { ok: true, version: 'v' + version, target: t.label };
  }

  /* ---------- 预设：读取 / 新增 / 修改 / 删除 ---------- */
  // 统一 scope：
  //   global | chat | chat-avatar | offline | font   → BeautifyAppDB/presets（category 同名）
  //   heart                                          → NanoVoiceDB/templates
  //   offline-style | offline-cot | offline-css       → MeetSettingsDB/{stylePresets,cotPresets,cssPresets}
  //   offline-rules                                  → MeetSettingsDB/rules
  //   menu-plugin                                    → localStorage.offline_menu_plugins
  var OFFLINE_SIMPLE = {
    'offline-style': { store: 'stylePresets', id: 'style_presets' },
    'offline-cot': { store: 'cotPresets', id: 'cot_presets' },
    'offline-css': { store: 'cssPresets', id: 'css_presets' }
  };
  var MENU_PLUGIN_KEY = 'offline_menu_plugins';

  function openVersionedDB(name, version, setup) {
    return new Promise(function (resolve) {
      try {
        var req = indexedDB.open(name, version);
        req.onupgradeneeded = function (e) { try { setup(e.target.result); } catch (x) {} };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { resolve(null); };
      } catch (e) { resolve(null); }
    });
  }
  function ensureBeautifyStores(db) {
    if (!db.objectStoreNames.contains('presets')) db.createObjectStore('presets', { keyPath: 'id', autoIncrement: true });
    if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
  }
  function ensureMeetStores(db) {
    ['settings', 'rules', 'stylePresets', 'cssPresets', 'cotPresets', 'messages'].forEach(function (s) {
      if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
    });
  }
  function idbAll(db, store) {
    return new Promise(function (res) {
      try {
        if (!db || !db.objectStoreNames.contains(store)) { res([]); return; }
        var rq = db.transaction(store, 'readonly').objectStore(store).getAll();
        rq.onsuccess = function () { res(rq.result || []); };
        rq.onerror = function () { res([]); };
      } catch (e) { res([]); }
    });
  }
  function idbPut(db, store, rec) {
    return new Promise(function (res) {
      try {
        if (!db || !db.objectStoreNames.contains(store)) { res(false); return; }
        var tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).put(rec);
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { res(false); };
      } catch (e) { res(false); }
    });
  }
  function idbDelete(db, store, key) {
    return new Promise(function (res) {
      try {
        if (!db || !db.objectStoreNames.contains(store)) { res(false); return; }
        var tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).delete(key);
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { res(false); };
      } catch (e) { res(false); }
    });
  }

  function menuPluginList() { try { return JSON.parse(localStorage.getItem(MENU_PLUGIN_KEY) || '[]') || []; } catch (e) { return []; } }
  function menuPluginWrite(list) { try { localStorage.setItem(MENU_PLUGIN_KEY, JSON.stringify((list || []).slice(0, 40))); } catch (e) {} }

  // 列出某范围已有的预设，返回 [{name, content}]（content 可能为空串）
  async function presetList(scope) {
    scope = String(scope || '').trim();
    if (OFFLINE_SIMPLE[scope]) {
      var cfg = OFFLINE_SIMPLE[scope];
      var mdb = await openVersionedDB('MeetSettingsDB', 2, ensureMeetStores);
      var recs = await idbAll(mdb, cfg.store);
      if (mdb) mdb.close();
      var rec = recs.find(function (r) { return r && r.id === cfg.id; });
      return (rec && Array.isArray(rec.presets)) ? rec.presets.map(function (p) { return { name: p.name, content: p.content || '' }; }) : [];
    }
    if (scope === 'offline-rules') {
      var mdb2 = await openVersionedDB('MeetSettingsDB', 2, ensureMeetStores);
      var rrec = (await idbAll(mdb2, 'rules')).find(function (r) { return r && r.id === 'main_rules'; });
      if (mdb2) mdb2.close();
      var out = [];
      ((rrec && rrec.groups) || []).forEach(function (g) { (g.rules || []).forEach(function (r) { out.push({ name: (g.name || '') + ' / ' + (r.name || ''), content: r.content || '' }); }); });
      return out;
    }
    if (scope === 'menu-plugin') {
      return menuPluginList().map(function (p) { return { name: p.name || '', content: String(p.js || '').slice(0, 200) }; });
    }
    if (scope === 'heart') {
      var vdb = await openVersionedDB('NanoVoiceDB', 1, function (db) { if (!db.objectStoreNames.contains('templates')) db.createObjectStore('templates', { keyPath: 'id' }); });
      var list = await idbAll(vdb, 'templates');
      if (vdb) vdb.close();
      return list.map(function (t) { return { name: t.name || t.id, content: t.css || '' }; });
    }
    if (scope === 'font') {
      // 字体预设不在 BeautifyAppDB；仅提示
      return [];
    }
    if (scope === 'global' || scope === 'chat' || scope === 'chat-avatar' || scope === 'offline') {
      var bdb = await openBeautifyDB();
      var all = await idbAll(bdb, 'presets');
      if (bdb) bdb.close();
      return all.filter(function (p) { return p && p.category === scope; }).map(function (p) { return { name: p.name || '', content: p.code || '' }; });
    }
    throw new Error('不支持的 scope：' + scope);
  }

  async function presetRead(scope, name) {
    var list = await presetList(scope);
    name = String(name || '').trim();
    var hit = list.find(function (p) { return p.name === name; });
    if (!hit) throw new Error('没有找到预设「' + name + '」（scope=' + scope + '）');
    if (scope === 'menu-plugin') {
      var p = menuPluginList().find(function (x) { return (x.name || '') === name; });
      return (p && p.js) || '';
    }
    return hit.content || '';
  }

  async function presetSave(scope, name, content, append) {
    scope = String(scope || '').trim();
    name = String(name || '').trim();
    content = String(content || '');
    if (!name) throw new Error('缺少预设名 name');
    if (OFFLINE_SIMPLE[scope]) {
      var cfg = OFFLINE_SIMPLE[scope];
      var mdb = await openVersionedDB('MeetSettingsDB', 2, ensureMeetStores);
      var recs = await idbAll(mdb, cfg.store);
      var rec = recs.find(function (r) { return r && r.id === cfg.id; }) || { id: cfg.id, presets: [] };
      if (!Array.isArray(rec.presets)) rec.presets = [];
      var found = rec.presets.find(function (p) { return p && p.name === name; });
      if (found) { found.content = append ? appendText(found.content, content) : content; } else { rec.presets.push({ name: name, content: content }); }
      await idbPut(mdb, cfg.store, rec);
      if (mdb) mdb.close();
      return true;
    }
    if (scope === 'heart') {
      var vdb = await openVersionedDB('NanoVoiceDB', 1, function (db) { if (!db.objectStoreNames.contains('templates')) db.createObjectStore('templates', { keyPath: 'id' }); });
      var list = await idbAll(vdb, 'templates');
      var key = 'nano_' + name;
      var hit = list.find(function (t) { return t && (t.name === name || t.id === key); });
      var rid = hit ? hit.id : key;
      await idbPut(vdb, 'templates', { id: rid, name: name, css: append ? appendText(hit ? hit.css : '', content) : content });
      if (vdb) vdb.close();
      return true;
    }
    if (scope === 'menu-plugin') {
      var arr = menuPluginList();
      var f = arr.find(function (p) { return (p.name || '') === name; });
      if (f) { f.js = append ? appendText(f.js, content) : content; } else { arr.push({ name: name, js: content }); }
      menuPluginWrite(arr);
      try { window.parent.postMessage({ type: 'offlineMenuPluginsChanged' }, '*'); } catch (e) {}
      return true;
    }
    if (scope === 'global' || scope === 'chat' || scope === 'chat-avatar' || scope === 'offline') {
      var bdb = await openBeautifyDB();
      var all = await idbAll(bdb, 'presets');
      var ex = all.find(function (p) { return p && p.category === scope && p.name === name; });
      if (ex) { ex.code = append ? appendText(ex.code, content) : content; ex.updatedAt = Date.now(); await idbPut(bdb, 'presets', ex); }
      else { await idbPut(bdb, 'presets', { category: scope, name: name, code: content, createdAt: Date.now() }); }
      if (bdb) bdb.close();
      return true;
    }
    throw new Error('不支持的 scope：' + scope);
  }

  async function presetDelete(scope, name) {
    scope = String(scope || '').trim();
    name = String(name || '').trim();
    var removed = false;
    if (OFFLINE_SIMPLE[scope]) {
      var cfg = OFFLINE_SIMPLE[scope];
      var mdb = await openVersionedDB('MeetSettingsDB', 2, ensureMeetStores);
      var recs = await idbAll(mdb, cfg.store);
      var rec = recs.find(function (r) { return r && r.id === cfg.id; });
      if (rec && Array.isArray(rec.presets)) {
        var before = rec.presets.length;
        rec.presets = rec.presets.filter(function (p) { return !(p && p.name === name); });
        removed = rec.presets.length < before;
        await idbPut(mdb, cfg.store, rec);
      }
      if (mdb) mdb.close();
    } else if (scope === 'offline-rules') {
      var mdb2 = await openVersionedDB('MeetSettingsDB', 2, ensureMeetStores);
      var rrec = (await idbAll(mdb2, 'rules')).find(function (r) { return r && r.id === 'main_rules'; });
      if (rrec && Array.isArray(rrec.groups)) {
        rrec.groups.forEach(function (g) {
          var before = (g.rules || []).length;
          g.rules = (g.rules || []).filter(function (r) { return !(r && (((g.name || '') + ' / ' + (r.name || '')) === name || r.name === name)); });
          if (g.rules.length < before) removed = true;
        });
        await idbPut(mdb2, 'rules', rrec);
      }
      if (mdb2) mdb2.close();
    } else if (scope === 'menu-plugin') {
      var arr = menuPluginList();
      var before2 = arr.length;
      var next = arr.filter(function (p) { return (p.name || '') !== name; });
      removed = next.length < before2;
      menuPluginWrite(next);
      try { window.parent.postMessage({ type: 'offlineMenuPluginsChanged' }, '*'); } catch (e) {}
    } else if (scope === 'heart') {
      var vdb = await openVersionedDB('NanoVoiceDB', 1, function (db) { if (!db.objectStoreNames.contains('templates')) db.createObjectStore('templates', { keyPath: 'id' }); });
      var list = await idbAll(vdb, 'templates');
      var hit = list.find(function (t) { return t && (t.name === name || t.id === ('nano_' + name)); });
      if (hit) { await idbDelete(vdb, 'templates', hit.id); removed = true; }
      if (vdb) vdb.close();
    } else if (scope === 'global' || scope === 'chat' || scope === 'chat-avatar' || scope === 'offline') {
      var bdb = await openBeautifyDB();
      var all = await idbAll(bdb, 'presets');
      var hit2 = all.filter(function (p) { return p && p.category === scope && p.name === name; });
      for (var i = 0; i < hit2.length; i++) { await idbDelete(bdb, 'presets', hit2[i].id); removed = true; }
      if (bdb) bdb.close();
    } else {
      throw new Error('不支持的 scope：' + scope);
    }
    if (!removed) throw new Error('没有找到要删除的预设「' + name + '」');
    return true;
  }

  // 给线下规则新增一条规则（追加到已有规则组；组不存在则新建）
  async function addOfflineRule(groupName, ruleName, content) {
    var db = await openVersionedDB('MeetSettingsDB', 2, ensureMeetStores);
    var recs = await idbAll(db, 'rules');
    var rec = recs.find(function (r) { return r && r.id === 'main_rules'; });
    if (!rec) rec = { id: 'main_rules', groups: [] };
    if (!Array.isArray(rec.groups)) rec.groups = [];
    var gname = String(groupName || '').trim() || '纳米新增规则';
    var g = rec.groups.find(function (x) { return x && x.name === gname; });
    if (!g) { g = { id: 'g_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5), name: gname, enabled: true, expanded: false, rules: [] }; rec.groups.push(g); }
    if (!Array.isArray(g.rules)) g.rules = [];
    g.rules.push({ id: 'r_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5), name: String(ruleName || '新规则').slice(0, 40), content: String(content || ''), enabled: true });
    await idbPut(db, 'rules', rec);
    if (db) db.close();
    try { window.parent.postMessage({ type: 'offlineSettingsChanged' }, '*'); } catch (e) {}
    return { group: gname, added: 1 };
  }

  // 给线下头像菜单添加一个 JS 插件
  function addMenuPlugin(name, js) {
    js = String(js || '').trim();
    if (!js) throw new Error('插件 js 为空');
    var arr = menuPluginList();
    var nm = String(name || ('纳米插件 ' + (arr.length + 1))).trim().slice(0, 30);
    var f = arr.find(function (p) { return (p.name || '') === nm; });
    if (f) { f.js = js; } else { arr.push({ name: nm, js: js }); }
    menuPluginWrite(arr);
    try { window.parent.postMessage({ type: 'offlineMenuPluginsChanged' }, '*'); } catch (e) {}
    return { name: nm, total: arr.length };
  }

  function scopeLabel(scope) {
    var map = {
      'global': '全局美化', 'chat': '聊天美化', 'chat-avatar': '聊天头像', 'offline': '线下美化', 'font': '字体',
      'heart': '心声美化', 'offline-style': '线下文风', 'offline-cot': '线下思维链', 'offline-css': '线下美化预设',
      'offline-rules': '线下规则', 'menu-plugin': '线下菜单插件'
    };
    return map[scope] || scope;
  }

  // 只读：把某范围的预设连同内容拼成文本（供模型读取后继续处理）
  async function presetsToText(scope, name) {
    scope = String(scope || '').trim();
    if (name) {
      var content = await presetRead(scope, name);
      return '【' + scopeLabel(scope) + '·预设「' + name + '」】\n' + content;
    }
    var list = await presetList(scope);
    if (!list.length) return '【' + scopeLabel(scope) + '】当前没有已保存的预设。';
    return '【' + scopeLabel(scope) + '·共 ' + list.length + ' 个预设】\n' + list.map(function (p) {
      return '· ' + p.name + (p.content ? ('：' + String(p.content).replace(/\s+/g, ' ').slice(0, 80)) : '');
    }).join('\n');
  }

  /* ---------- 最高权限：读取与写入 Nano 内所有内容 ---------- */
  function formatStamp() {
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }
  function safeFileName(s) {
    return String(s || '未命名').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 60) || '未命名';
  }
  async function listCharacters() {
    var db = await openCharsDb();
    if (!db) return '（角色库读取失败）';
    return new Promise(function (resolve) {
      try {
        var g = db.transaction('characters', 'readonly').objectStore('characters').getAll();
        g.onsuccess = function () {
          db.close();
          var list = (g.result || []).filter(function (c) { return c && !c.nanoAssistant; });
          resolve(list.length ? list.map(function (c) {
            return '· ' + (c.name || '未命名') + '（id:' + c.id + '）' +
              (c.gender ? ' · ' + c.gender : '') +
              (c.nationality ? ' · ' + c.nationality : '') +
              ' · 人设 ' + String(c.setting || c.desc || c.persona || '').length + ' 字' +
              ' · 世界书绑定 ' + ((c.worldbookBindings || []).length) + ' 本';
          }).join('\n') : '（没有角色）');
        };
        g.onerror = function () { db.close(); resolve('（角色库读取失败）'); };
      } catch (e) { try { db.close(); } catch (err) {} resolve('（角色库读取失败）'); }
    });
  }
  async function readCharacterInfo(key) {
    var c = await findCharacter(key);
    if (!c) return '找不到角色：' + key;
    var out = {};
    Object.keys(c).forEach(function (k) {
      if (k === 'avatar') out.avatar = c.avatar ? '[有头像]' : '';
      else out[k] = c[k];
    });
    return JSON.stringify(out, null, 2);
  }
  async function listWorldbooks() {
    var data = await getWorldbookData();
    var files = data.files || [];
    return files.length ? files.map(function (f) {
      return '· ' + (f.name || '未命名') + '（id:' + f.id + '） · ' +
        ((f.entries || []).length) + ' 条 · 分组 ' + (f.group || '默认') +
        ' · 绑定 ' + ((f.boundCharacters || []).length) + ' 个角色';
    }).join('\n') : '（没有世界书）';
  }
  async function readWorldbookInfo(key) {
    var data = await getWorldbookData();
    var f = (data.files || []).find(function (x) { return x && (String(x.id) === String(key) || x.name === key); });
    if (!f) return '找不到世界书：' + key;
    return JSON.stringify(f, null, 2);
  }
  async function getOfflineSettings() {
    var db = await openVersionedDB('MeetSettingsDB', 2, ensureMeetStores);
    if (!db) return null;
    try {
      var list = await idbAll(db, 'settings');
      db.close();
      return list.find(function (r) { return r && r.id === 'main_settings'; }) || null;
    } catch (e) { try { db.close(); } catch (err) {} return null; }
  }
  async function saveOfflineSettings(rec) {
    var db = await openVersionedDB('MeetSettingsDB', 2, ensureMeetStores);
    if (!db) throw new Error('线下设置库打开失败');
    try { await idbPut(db, 'settings', rec); } finally { try { db.close(); } catch (e) {} }
    return true;
  }
  async function readOfflineCss() {
    var rec = await getOfflineSettings();
    return (rec && rec.customCSS) || '';
  }
  async function readBeautify(scope) {
    scope = String(scope || 'chat').trim();
    var css = '';
    if (scope === 'global') css = localStorage.getItem('beautify_global_v2') || localStorage.getItem('beautify_global') || '';
    else if (scope === 'chat') css = localStorage.getItem('beautify_chat_v2') || localStorage.getItem('beautify_chat') || '';
    else if (scope === 'chat-avatar') css = localStorage.getItem('beautify_chat_avatar') || '';
    else if (scope === 'heart') css = localStorage.getItem('nano_voice_applied_css') || '';
    else if (scope === 'offline') css = await readOfflineCss();
    var presets = [];
    try { presets = await presetList(scope); } catch (e) {}
    return '【' + scopeLabel(scope) + ' · 当前生效 CSS】\n' + (css || '（没有自定义 CSS）') +
      '\n\n【已保存预设】\n' + (presets.length ? presets.map(function (p) { return '· ' + p.name; }).join('\n') : '（无）');
  }
  async function listStatusBars() {
    var rec = await getOfflineSettings();
    var list = (rec && Array.isArray(rec.statusBars)) ? rec.statusBars : [];
    return JSON.stringify(list, null, 2);
  }
  async function addOfflineStatus(args) {
    args = args || {};
    var name = String(args.name || '').trim().slice(0, 12);
    if (!name) throw new Error('缺少状态栏名称 name');
    var rec = await getOfflineSettings();
    if (!rec) rec = { id: 'main_settings', statusBars: [] };
    if (!Array.isArray(rec.statusBars)) rec.statusBars = [];
    var bar = rec.statusBars.find(function (b) { return b && b.name === name; });
    if (!bar) { bar = { name: name }; rec.statusBars.push(bar); }
    bar.name = name;
    bar.html = String(args.html || '');
    bar.css = String(args.css || '');
    bar.prompt = String(args.prompt || '');
    bar.pos = ['top', 'before', 'after', 'bottom'].indexOf(args.pos) > -1 ? args.pos : 'after';
    bar.enabled = args.enabled !== false;
    bar.collapsed = !!args.collapsed;
    await saveOfflineSettings(rec);
    try { window.parent.postMessage({ type: 'offlineSettingsChanged' }, '*'); } catch (e) {}
    return { name: name };
  }
  async function listOfflineRules() {
    var db = await openVersionedDB('MeetSettingsDB', 2, ensureMeetStores);
    if (!db) return '（线下规则库读取失败）';
    try {
      var recs = await idbAll(db, 'rules');
      var rec = recs.find(function (r) { return r && r.id === 'main_rules'; });
      var groups = (rec && rec.groups) || [];
      return groups.length ? groups.map(function (g) {
        return '· ' + (g.name || '未命名') + '（' + ((g.rules || []).length) + ' 条）\n' +
          (g.rules || []).map(function (r) { return '  - ' + (r.name || '') + '：' + String(r.content || '').replace(/\s+/g, ' ').slice(0, 60); }).join('\n');
      }).join('\n') : '（没有线下规则）';
    } finally { try { db.close(); } catch (e) {} }
  }
  async function readOfflineRules() {
    var db = await openVersionedDB('MeetSettingsDB', 2, ensureMeetStores);
    if (!db) return '（线下规则库读取失败）';
    try {
      var recs = await idbAll(db, 'rules');
      var rec = recs.find(function (r) { return r && r.id === 'main_rules'; });
      return JSON.stringify(rec || { id: 'main_rules', groups: [] }, null, 2);
    } finally { try { db.close(); } catch (e) {} }
  }
  function openAppStoreDB() {
    return new Promise(function (resolve) {
      try {
        var req = indexedDB.open('nano_appstore_db', 2);
        req.onupgradeneeded = function (e) {
          var d = e.target.result;
          if (!d.objectStoreNames.contains('apps')) d.createObjectStore('apps', { keyPath: 'id' });
          if (!d.objectStoreNames.contains('appdata')) d.createObjectStore('appdata', { keyPath: 'key' });
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { resolve(null); };
      } catch (e) { resolve(null); }
    });
  }
  async function listApps() {
    var db = await openAppStoreDB();
    if (!db) return '（AppStore 读取失败）';
    return new Promise(function (resolve) {
      try {
        var g = db.transaction('apps', 'readonly').objectStore('apps').getAll();
        g.onsuccess = function () {
          db.close();
          var list = g.result || [];
          resolve(list.length ? list.map(function (a) {
            return '· ' + (a.name || a.id) + '（id:' + a.id + '） v' + (a.version || '1.0.0') +
              (a.desc ? ' · ' + a.desc : '') + ' · HTML ' + String(a.html || '').length + ' 字';
          }).join('\n') : '（AppStore 里还没有应用）');
        };
        g.onerror = function () { db.close(); resolve('（AppStore 读取失败）'); };
      } catch (e) { try { db.close(); } catch (err) {} resolve('（AppStore 读取失败）'); }
    });
  }
  async function readAppInfo(key) {
    var db = await openAppStoreDB();
    if (!db) return '（AppStore 读取失败）';
    return new Promise(function (resolve) {
      try {
        var g = db.transaction('apps', 'readonly').objectStore('apps').getAll();
        g.onsuccess = function () {
          db.close();
          var a = (g.result || []).find(function (x) { return x && (String(x.id) === String(key) || x.name === key); });
          resolve(a ? JSON.stringify(a, null, 2) : '找不到应用：' + key);
        };
        g.onerror = function () { db.close(); resolve('（AppStore 读取失败）'); };
      } catch (e) { try { db.close(); } catch (err) {} resolve('（AppStore 读取失败）'); }
    });
  }
  async function createApp(args) {
    args = args || {};
    var html = String(args.html || '');
    if (!html.trim()) throw new Error('缺少应用 HTML');
    var rawId = String(args.id || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
    var existing = await getAppRecord(rawId || args.name || '');
    if (!existing && rawId && args.name) existing = await getAppRecord(args.name);
    var id = existing ? String(existing.id) : rawId;
    if (!id || /^_+$/.test(id)) id = 'app_' + Date.now().toString(36);
    var name = String(args.name || (existing && existing.name) || id).trim().slice(0, 40) || id;
    if (!/<html[\s>]/i.test(html)) {
      html = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>' + name + '</title></head><body>' + html + '</body></html>';
    }
    var app = {
      id: id, name: name,
      icon: args.icon != null && String(args.icon) !== '' ? String(args.icon) : String((existing && existing.icon) || ''),
      color: args.color != null && String(args.color) !== '' ? String(args.color) : String((existing && existing.color) || ''),
      desc: args.desc != null ? String(args.desc) : String((existing && existing.desc) || ''),
      version: String(args.version || (existing && existing.version) || '1.0.0'),
      permissions: Array.isArray(args.permissions) ? args.permissions : ((existing && existing.permissions) || []),
      highPermission: args.highPermission != null ? !!args.highPermission : !!(existing && existing.highPermission),
      html: html,
      installedAt: (existing && existing.installedAt) || Date.now()
    };
    var db = await openAppStoreDB();
    if (!db) throw new Error('AppStore 数据库打开失败');
    await new Promise(function (resolve, reject) {
      try {
        var tx = db.transaction('apps', 'readwrite');
        tx.objectStore('apps').put(app);
        tx.oncomplete = function () { db.close(); resolve(true); };
        tx.onerror = function () { db.close(); reject(tx.error || new Error('写入 AppStore 失败')); };
      } catch (e) { try { db.close(); } catch (err) {} reject(e); }
    });
    var v = null;
    try {
      v = existing
        ? await recordVersionUpdate('app:' + id, 'App「' + name + '」', cloneVersionValue(existing), cloneVersionValue(app), '更新')
        : await recordVersionCreate('app:' + id, 'App「' + name + '」', cloneVersionValue(app), '创建');
    } catch (e) {}
    try { window.parent.postMessage({ type: 'nanoAppInstalled', appId: id, name: name }, '*'); } catch (e) {}
    return { id: id, name: name, updated: !!existing, version: v, versionLabel: (v == null ? '' : ('v' + v)) };
  }
  function openMemoryDB() {
    return new Promise(function (resolve) {
      try {
        var req = indexedDB.open('nano_vector_memory_db', 5);
        req.onupgradeneeded = function (e) {
          var d = e.target.result;
          if (!d.objectStoreNames.contains('config')) d.createObjectStore('config', { keyPath: 'key' });
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { resolve(null); };
      } catch (e) { resolve(null); }
    });
  }
  async function readMemory(key) {
    var c = await findCharacter(key);
    if (!c) return '找不到角色：' + key;
    var db = await openMemoryDB();
    if (!db) return '（记忆库读取失败）';
    return new Promise(function (resolve) {
      try {
        var r = db.transaction('config', 'readonly').objectStore('config').get('memlist_' + c.id);
        r.onsuccess = function () {
          db.close();
          var v = r.result;
          var list = v && (v.value || v);
          resolve('【' + (c.name || c.id) + ' · 长期记忆】\n' + JSON.stringify(Array.isArray(list) ? list : [], null, 2));
        };
        r.onerror = function () { db.close(); resolve('（记忆读取失败）'); };
      } catch (e) { try { db.close(); } catch (err) {} resolve('（记忆读取失败）'); }
    });
  }

  async function listGeneratedFiles() {
    if (!window.NanoFiles || !window.NanoFiles.list) return '（文件库未加载）';
    var list = await window.NanoFiles.list();
    return list.length ? list.map(function (f) {
      return '· ' + f.name + '（id:' + f.id + '，' + (f.source === 'user' ? '我发送' : 'Nano生成') + '，' + f.size + ' B）';
    }).join('\n') : '（文件库为空）';
  }
  async function readGeneratedFile(key) {
    if (!window.NanoFiles || !window.NanoFiles.list) return '（文件库未加载）';
    var list = await window.NanoFiles.list();
    var f = list.find(function (x) { return x && (String(x.id) === String(key) || x.name === key); });
    if (!f) return '找不到文件：' + key;
    return '【' + f.name + '】\n' + String(f.content || '');
  }

  async function createFile(name, content, ext) {
    if (!window.NanoFiles || !window.NanoFiles.add) throw new Error('文件库还没有加载，请重新打开 Nano');
    var nm = String(name || '').trim() || ('nano-' + Date.now());
    var e = String(ext || '').replace(/^\./, '').trim().toLowerCase();
    if (e && !/\.[a-z0-9]+$/i.test(nm)) nm += '.' + e;
    if (!/\.[a-z0-9]+$/i.test(nm)) nm += '.txt';
    var text = content == null ? '' : content;
    if (typeof text !== 'string') {
      try { text = JSON.stringify(text, null, 2); } catch (err) { text = String(text); }
    }
    if (!text.trim()) throw new Error('文件内容为空');
    var rec = await window.NanoFiles.add({ name: nm, content: text, ext: e || undefined, source: 'nano', chatId: NANO_ID });
    return { file: rec };
  }

  /* 每一个可执行动作都留一份文件快照（删除聊天后仍可在 Nano 文件页找到） */
  async function archiveAction(a, res) {
    if (!window.NanoFiles || !window.NanoFiles.add || !a || !a.tool) return null;
    if (a.tool === 'create_file') return null;
    var args = a.args || {};
    var base = '', content = '', ext = 'txt';
    if (a.tool === 'apply_beautify') {
      if (!args.css) return null;
      base = '美化-' + scopeLabel(args.scope) + '-' + (args.name || '未命名');
      content = String(args.css); ext = 'css';
    } else if (a.tool === 'edit_persona' || a.tool === 'write_persona' || a.tool === 'create_character') {
      var persona = personaTextOf(args);
      if (!persona.trim()) return null;
      base = (a.tool === 'create_character' ? '角色-' : '人设-') + (args.name || args.id || args.char || args.character || '角色');
      content = persona; ext = 'md';
    } else if (a.tool === 'create_mask' || a.tool === 'edit_mask') {
      var maskPersona = personaTextOf(args);
      if (!maskPersona.trim()) return null;
      base = '面具人设-' + (args.name || args.mask || '我');
      content = maskPersona; ext = 'md';
    } else if (a.tool === 'bind_character') {
      base = '角色绑定-' + (args.name || args.char || '角色');
      content = JSON.stringify({ character: args.name || args.char || '', mask: args.mask || args.maskName || '', at: new Date().toISOString() }, null, 2);
      ext = 'json';
    } else if (a.tool === 'save_preset') {
      var pcontent = args.content != null ? args.content : args.code;
      if (pcontent == null) return null;
      base = '预设-' + scopeLabel(args.scope) + '-' + (args.name || '未命名');
      content = String(pcontent);
      ext = /css|beautify|heart/.test(String(args.scope || '')) ? 'css' : 'md';
    } else if (a.tool === 'add_worldbook' || a.tool === 'update_worldbook') {
      base = '世界书-' + (args.name || args.worldbook || args.target || '世界书');
      content = JSON.stringify({ target: args.worldbook || args.target || '', group: args.group || '', replace: a.tool === 'update_worldbook' || args.replace === true, entries: args.entries || [] }, null, 2);
      ext = 'json';
    } else if (a.tool === 'add_emoji') {
      base = '表情包-' + (args.group || args.name || 'Nano表情');
      content = JSON.stringify({ group: args.group || args.name || '', emojis: args.emojis || args.items || [] }, null, 2);
      ext = 'json';
    } else if (a.tool === 'set_chat_background') {
      base = '聊天背景-' + (args.image ? '图片' : (args.color || '默认'));
      content = JSON.stringify({ color: args.color || '', image: args.image || '' }, null, 2);
      ext = 'json';
    } else if (a.tool === 'add_offline_rule') {
      base = '线下规则-' + (args.group || '默认') + '-' + (args.name || '规则');
      content = String(args.content || ''); ext = 'md';
    } else if (a.tool === 'add_menu_plugin') {
      base = '线下插件-' + (args.name || '插件');
      content = String(args.js || ''); ext = 'js';
    } else if (a.tool === 'add_offline_status') {
      base = '线下状态栏-' + (args.name || '状态栏');
      content = JSON.stringify({ name: args.name || '', html: args.html || '', css: args.css || '', prompt: args.prompt || '', pos: args.pos || 'after', enabled: args.enabled !== false, collapsed: !!args.collapsed }, null, 2);
      ext = 'json';
    } else if (a.tool === 'create_app') {
      base = 'App-' + (args.name || args.id || '应用');
      content = String((res && res.html) || args.html || ''); ext = 'html';
    } else {
      // 任何可执行框框都留一份文件快照，未单独归档的动作也能在文件页找到。
      base = '动作-' + a.tool;
      content = JSON.stringify({ tool: a.tool, title: actionTitle(a), args: args, at: new Date().toISOString() }, null, 2);
      ext = 'json';
    }
    if (!String(content).trim()) return null;
    var fp = String(a.tool) + '|' + JSON.stringify(args);
    var h = 5381;
    for (var hi = 0; hi < fp.length; hi++) h = ((h << 5) + h) ^ fp.charCodeAt(hi);
    var actId = (h >>> 0).toString(36);
    return await window.NanoFiles.add({
      id: 'act_' + actId,
      name: safeFileName(base) + '-' + actId + '.' + ext,
      content: String(content),
      ext: ext,
      source: 'nano',
      kind: 'action',
      action: a.tool
    });
  }
  async function snapshotAction(a) {
    try { return await archiveAction(a, null); } catch (e) { return null; }
  }

  /* ---------- 超级权限：内部状态 / 面具 / 聊天 / 记忆 / 世界书元数据 ---------- */
  function readMaskStoreLS() {
    var keys = ['nano_mask_data', 'nano_home_data', 'peach_home_data'];
    for (var i = 0; i < keys.length; i++) {
      try {
        var raw = localStorage.getItem(keys[i]);
        if (!raw) continue;
        var d = JSON.parse(raw);
        if (d && Array.isArray(d.masks)) return { masks: d.masks, currentMaskId: String(d.currentMaskId || '') };
      } catch (e) {}
    }
    return { masks: [], currentMaskId: '' };
  }
  async function listMasks() {
    var st = null;
    try { st = await readMaskData(); } catch (e) {}
    if (!st) st = readMaskStoreLS();
    if (!st.masks.length) return '（没有 user 面具）';
    var chars = [];
    try { chars = await getAllCharsList(); } catch (e) {}
    return st.masks.map(function (m) {
      if (!m) return '';
      var bound = chars.filter(function (c) { return String(c.bindUser || '') === String(m.id); }).length;
      return '· ' + (m.name || '未命名') + '（id:' + m.id + '）' + (String(m.id) === st.currentMaskId ? ' · 当前面具' : '') +
        (m.gender ? ' · ' + m.gender : '') +
        ' · 人设 ' + String(m.setting || '').length + ' 字' +
        ' · 绑定角色 ' + bound + ' 个';
    }).filter(Boolean).join('\n');
  }
  async function readMaskInfo(key) {
    var st = null;
    try { st = await readMaskData(); } catch (e) {}
    if (!st) st = readMaskStoreLS();
    var k = String(key || '').trim();
    var m = null;
    if (!k) m = st.masks.find(function (x) { return x && String(x.id) === st.currentMaskId; }) || st.masks[0];
    else m = st.masks.find(function (x) { return x && (String(x.id) === k || x.name === k); });
    if (!m) return '找不到面具：' + (k || '当前');
    var out = {};
    Object.keys(m).forEach(function (kk) {
      if (kk === 'avatar' || kk === 'photo') out[kk] = m[kk] ? '[图片]' : '';
      else out[kk] = m[kk];
    });
    return JSON.stringify({ currentMaskId: st.currentMaskId, mask: out }, null, 2);
  }
  function getAllCharsList() {
    return openCharsDb().then(function (db) {
      if (!db) return [];
      return new Promise(function (resolve) {
        try {
          var g = db.transaction('characters', 'readonly').objectStore('characters').getAll();
          g.onsuccess = function () { try { db.close(); } catch (e) {} resolve((g.result || []).filter(function (c) { return c && !c.nanoAssistant; })); };
          g.onerror = function () { try { db.close(); } catch (e) {} resolve([]); };
        } catch (e) { try { db.close(); } catch (err) {} resolve([]); }
      });
    }).catch(function () { return []; });
  }
  async function listChats() {
    var chars = await getAllCharsList();
    if (!chars.length) return '（没有角色私聊）';
    var pinned = {};
    try {
      var p = JSON.parse(localStorage.getItem('nano_pinned_data') || '{}');
      if (Array.isArray(p)) p.forEach(function (id) { pinned[String(id)] = true; });
      else if (p && typeof p === 'object') {
        if (Array.isArray(p.ids)) p.ids.forEach(function (id) { pinned[String(id)] = true; });
        else if (Array.isArray(p.pinned)) p.pinned.forEach(function (id) { pinned[String(id)] = true; });
        else Object.keys(p).forEach(function (k) { if (p[k] === true) pinned[String(k)] = true; });
      }
    } catch (e) {}
    return chars.map(function (c) {
      var id = String(c.id);
      var remark = localStorage.getItem('chat_setting_remark_' + id) || '';
      var preview = '';
      try {
        var raw = localStorage.getItem('nano_last_preview_' + id);
        if (raw) {
          try {
            var pv = JSON.parse(raw);
            preview = (pv && (pv.text || pv.preview || pv.content)) ? String(pv.text || pv.preview || pv.content) : String(raw);
          } catch (e2) { preview = String(raw); }
        }
      } catch (e) {}
      return '· ' + (remark || c.name || '未命名') + (remark && c.name && remark !== c.name ? '（角色:' + c.name + '）' : '') + '（id:' + id + '）' +
        (pinned[id] ? ' · 置顶' : '') +
        (c.bindUser ? ' · 面具:' + c.bindUser : '') +
        (preview ? ' · 最近：' + preview.replace(/\s+/g, ' ').slice(0, 60) : '');
    }).join('\n');
  }
  async function readChatHistory(key, limit) {
    var k = String(key || '').trim();
    var c = null;
    if (k) c = await findCharacter(k);
    else {
      var cid = getChatId();
      c = await findCharacter(cid);
      if (!c) c = { id: cid, name: '当前聊天' };
    }
    if (!c) return '找不到角色：' + k;
    var id = String(c.id);
    var arr = null;
    try {
      if (window.localforage && localforage.getItem) arr = await localforage.getItem('chat_messages_' + id);
    } catch (e) {}
    if (!Array.isArray(arr)) {
      try {
        var raw = localStorage.getItem('chat_messages_' + id) || localStorage.getItem('chat_messages_' + id + '_full');
        arr = raw ? JSON.parse(raw) : null;
      } catch (e) {}
    }
    if (!Array.isArray(arr)) arr = [];
    limit = Math.min(80, Math.max(1, parseInt(limit, 10) || 20));
    var slice = arr.slice(-limit);
    function line(m) {
      if (!m) return '';
      var who = m.type === 'right' ? '用户' : (c.name || '角色');
      var body = '';
      if (m.isCard && m.cardData) body = '[卡片:' + (m.cardData.cardType || m.cardData.title || '卡片') + '] ' + String(m.cardData.title || m.cardData.summary || '').replace(/\s+/g, ' ').slice(0, 120);
      else if (m.isImage) body = '[图片] ' + String((m.imageData && (m.imageData.genPrompt || m.imageData.desc || (m.imageData.textImage && '文字图'))) || '').replace(/\s+/g, ' ').slice(0, 160);
      else if (m.isVoice) body = '[语音]';
      else body = String(m.text || m.transcript || '').replace(/\s+/g, ' ').slice(0, 500);
      var t = m.ts ? new Date(Number(m.ts)) : null;
      var when = t ? ((t.getMonth() + 1) + '/' + t.getDate() + ' ' + (t.getHours() < 10 ? '0' : '') + t.getHours() + ':' + (t.getMinutes() < 10 ? '0' : '') + t.getMinutes()) : String(m.time || '');
      return '[' + when + '] ' + who + '：' + body;
    }
    return '【' + (c.name || id) + ' · 最近 ' + slice.length + ' / 共 ' + arr.length + ' 条消息】\n' + (slice.length ? slice.map(line).filter(Boolean).join('\n') : '（没有聊天记录）');
  }
  async function readChatSettings(key) {
    var rawKey = String(key || '').trim();
    var id = '';
    if (rawKey) {
      var c = null;
      try { c = await findCharacter(rawKey); } catch (e) {}
      id = c ? String(c.id) : rawKey;
    } else {
      id = String(getChatId());
    }
    var prefix = 'chat_setting_';
    var suffix = '_' + id;
    var rows = [];
    try {
      for (var j = 0; j < localStorage.length; j++) {
        var keyName = localStorage.key(j);
        if (!keyName || keyName.indexOf(prefix) !== 0 || keyName.slice(-suffix.length) !== suffix) continue;
        var settingKey = keyName.slice(prefix.length, keyName.length - suffix.length);
        var raw = localStorage.getItem(keyName);
        var val = raw;
        try { val = JSON.parse(raw); } catch (e) {}
        var show;
        if (typeof val === 'string' && val.length > 180) show = '[长内容 ' + val.length + ' 字]';
        else if (val && typeof val === 'object') {
          try { show = JSON.stringify(val); } catch (e) { show = String(val); }
        } else show = String(val);
        if (show && show.length > 300) show = show.slice(0, 300) + '…';
        rows.push('· ' + settingKey + ' = ' + show);
      }
    } catch (e) {}
    return '【聊天设置 · ' + id + '】\n' + (rows.length ? rows.join('\n') : '（没有单独设置，使用默认值）');
  }
  async function setChatSetting(args) {
    args = args || {};
    var key = String(args.key || args.setting || '').trim();
    if (!key) throw new Error('缺少设置键 key');
    var target = args.name || args.id || args.char || '';
    var cid = '';
    if (String(target).trim()) {
      var c = await findCharacter(target);
      if (!c) throw new Error('找不到角色：' + target);
      cid = String(c.id);
    } else {
      cid = String(getChatId());
    }
    var val = args.value;
    var storeKey = 'chat_setting_' + key + '_' + cid;
    try { localStorage.setItem(storeKey, JSON.stringify(val)); } catch (e) { throw new Error('写入聊天设置失败：' + (e.message || e)); }
    try { if (window.localforage && localforage.setItem) await localforage.setItem(storeKey, val); } catch (e) {}
    try { window.parent.postMessage({ type: 'settingsUpdated', chatId: cid, key: key }, '*'); } catch (e) {}
    refreshNanoSnapshot();
    return { chatId: cid, key: key, value: val };
  }
  async function getMemoryListForChar(c) {
    var db = await openMemoryDB();
    if (!db) throw new Error('记忆库打开失败');
    return new Promise(function (resolve, reject) {
      try {
        var r = db.transaction('config', 'readonly').objectStore('config').get('memlist_' + c.id);
        r.onsuccess = function () {
          try { db.close(); } catch (e) {}
          var v = r.result;
          var list = v && (v.value != null ? v.value : v);
          resolve(Array.isArray(list) ? list : []);
        };
        r.onerror = function () { try { db.close(); } catch (e) {} reject(new Error('读取记忆失败')); };
      } catch (e) { try { db.close(); } catch (err) {} reject(e); }
    });
  }
  async function saveMemoryListForChar(c, list) {
    var db = await openMemoryDB();
    if (!db) throw new Error('记忆库打开失败');
    return new Promise(function (resolve, reject) {
      try {
        var tx = db.transaction('config', 'readwrite');
        tx.objectStore('config').put({ key: 'memlist_' + c.id, value: list });
        tx.oncomplete = function () { try { db.close(); } catch (e) {} resolve(true); };
        tx.onerror = function () { try { db.close(); } catch (e) {} reject(new Error('写入记忆失败')); };
      } catch (e) { try { db.close(); } catch (err) {} reject(e); }
    });
  }
  async function addMemory(args) {
    args = args || {};
    var c = await findCharacter(args.name || args.char || args.id);
    if (!c) throw new Error('找不到角色：' + (args.name || args.id || ''));
    var content = String(args.content || '').trim();
    if (!content) throw new Error('缺少记忆内容 content');
    var list = await getMemoryListForChar(c);
    var item = {
      id: 'mem_assist_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      type: String(args.type || '重要事件'),
      content: content,
      importance: Math.min(5, Math.max(1, parseInt(args.importance, 10) || 4)),
      embedding: null,
      hasVector: false,
      date: new Date().toISOString(),
      ts: Date.now(),
      relatedChar: c.name || c.id,
      chatId: String(c.id),
      source: 'assistant'
    };
    list.push(item);
    await saveMemoryListForChar(c, list);
    refreshNanoSnapshot();
    return { charId: String(c.id), charName: c.name || '', id: item.id, count: list.length };
  }
  async function deleteMemory(args) {
    args = args || {};
    var c = await findCharacter(args.name || args.char || args.id);
    if (!c) throw new Error('找不到角色：' + (args.name || args.id || ''));
    var list = await getMemoryListForChar(c);
    if (!list.length) return { deleted: 0, remaining: 0 };
    if (args.all === true) {
      var n = list.length;
      await saveMemoryListForChar(c, []);
      refreshNanoSnapshot();
      return { deleted: n, remaining: 0, all: true };
    }
    var idx = -1;
    if (args.id != null && String(args.id).trim()) {
      idx = list.findIndex(function (m) { return m && String(m.id) === String(args.id); });
    }
    if (idx < 0 && args.contains != null && String(args.contains).trim()) {
      var needle = String(args.contains).trim();
      idx = list.findIndex(function (m) { return m && (String(m.content || '') + ' ' + String(m.type || '')).indexOf(needle) >= 0; });
    }
    if (idx < 0 && args.index != null && args.index !== '') {
      var i = parseInt(args.index, 10);
      if (isFinite(i) && i >= 1 && i <= list.length) idx = i - 1;
    }
    if (idx < 0) return '没有找到要删除的记忆（可先用 read_memory 查看 id 或序号）';
    var removed = list.splice(idx, 1)[0];
    await saveMemoryListForChar(c, list);
    refreshNanoSnapshot();
    return { deleted: 1, remaining: list.length, removedId: removed && removed.id, removedContent: removed && String(removed.content || '').slice(0, 80) };
  }
  async function editWorldbookMeta(args) {
    args = args || {};
    var data = await getWorldbookData();
    var key = String(args.worldbook || args.name || args.id || '').trim();
    if (!key) throw new Error('缺少世界书名 worldbook');
    var file = (data.files || []).find(function (f) { return f && (String(f.id) === key || f.name === key); });
    if (!file) throw new Error('找不到世界书：' + key);
    var before = cloneVersionValue(file);
    if (args.scope != null) {
      var sc = String(args.scope).trim();
      if (['global', 'online', 'local'].indexOf(sc) < 0) throw new Error('scope 只能是 global / online / local');
      file.scope = sc;
      if (sc === 'online' && args.onlineTarget == null) file.onlineTarget = file.onlineTarget || 'all';
    }
    if (args.enabled != null) file.enabled = !!args.enabled;
    if (args.group != null) {
      var gn = String(args.group).trim();
      file.group = gn ? ensureGroup(data, gn) : null;
    }
    var chars = await getAllCharsList();
    function resolveCharId(x) {
      if (x && typeof x === 'object') x = x.id || x.name;
      var s = String(x || '').trim();
      if (!s) return '';
      var hit = chars.find(function (c) { return String(c.id) === s || c.name === s; });
      return hit ? String(hit.id) : s;
    }
    if (!Array.isArray(file.boundCharacters)) file.boundCharacters = [];
    if (Array.isArray(args.bindCharacters)) {
      file.boundCharacters = args.bindCharacters.map(resolveCharId).filter(Boolean).filter(function (v, i, a) { return a.indexOf(v) === i; });
    }
    if (Array.isArray(args.addBindCharacters)) {
      args.addBindCharacters.map(resolveCharId).filter(Boolean).forEach(function (id) {
        if (file.boundCharacters.indexOf(id) < 0) file.boundCharacters.push(id);
      });
    }
    if (Array.isArray(args.removeBindCharacters)) {
      var rm = args.removeBindCharacters.map(resolveCharId).filter(Boolean);
      file.boundCharacters = file.boundCharacters.filter(function (id) { return rm.indexOf(String(id)) < 0; });
    }
    await saveWorldbookData(data);
    var v = null;
    try { v = await recordVersionUpdate('worldbook:' + file.id, '世界书「' + (file.name || file.id) + '」', before, cloneVersionValue(file), '修改世界书范围/分组/绑定'); } catch (e) {}
    try { window.parent.postMessage({ type: 'worldbookUpdated' }, '*'); } catch (e) {}
    refreshNanoSnapshot();
    return { file: file, version: v };
  }
  async function countGallery() {
    try {
      var db = await openVersionedDB('nano_gallery_db', 1, function (d) { if (!d.objectStoreNames.contains('items')) d.createObjectStore('items', { keyPath: 'key' }); });
      if (!db) return { count: 0, items: [] };
      try {
        var all = await idbAll(db, 'items');
        return { count: (all || []).length, items: all || [] };
      } finally { try { db.close(); } catch (e) {} }
    } catch (e) { return { count: 0, items: [] }; }
  }
  async function buildInternalSummary(full) {
    var lines = [];
    try {
      var st = null;
      try { st = await readMaskData(); } catch (e) {}
      if (!st) st = readMaskStoreLS();
      var cur = st.masks.find(function (m) { return m && String(m.id) === st.currentMaskId; });
      lines.push('· 当前 user 面具：' + (cur ? (cur.name || '未命名') + '（id:' + cur.id + '）' : '（无/未设置）') + ' · 共 ' + st.masks.length + ' 个面具' +
        (st.masks.length ? '：' + st.masks.map(function (m) { return m && m.name ? m.name : '未命名'; }).slice(0, 10).join('、') : ''));
    } catch (e) {}
    try {
      var chars = await getAllCharsList();
      lines.push('· 角色：' + chars.length + ' 个' + (chars.length ? '：' + chars.map(function (c) { return (c.name || '未命名') + '(id:' + c.id + ')'; }).slice(0, full ? 30 : 12).join('、') + (chars.length > (full ? 30 : 12) ? '…' : '') : ''));
    } catch (e) {}
    try {
      var wb = await getWorldbookData();
      var files = wb.files || [];
      var groups = (wb.groups || []).map(function (g) { return g && g.name ? g.name : ''; }).filter(Boolean);
      var gCount = files.filter(function (f) { return (f.scope || 'global') === 'global'; }).length;
      var oCount = files.filter(function (f) { return f.scope === 'online'; }).length;
      var lCount = files.filter(function (f) { return f.scope === 'local'; }).length;
      lines.push('· 世界书：' + files.length + ' 本（全局 ' + gCount + ' / 线上 ' + oCount + ' / 单人 ' + lCount + '），分组：' + (groups.length ? groups.join('、') : '无'));
      if (full && files.length) {
        files.forEach(function (f) {
          var gn = '';
          if (f.group) { var g = (wb.groups || []).find(function (x) { return x && String(x.id) === String(f.group); }); gn = g ? g.name : f.group; }
          lines.push('  - ' + (f.name || '未命名') + '（id:' + f.id + '） · ' + (f.scope || 'global') + ' · ' + (f.entries || []).length + ' 条' +
            (f.enabled === false ? ' · 已关闭' : '') + (gn ? ' · 分组:' + gn : '') + ' · 绑定 ' + ((f.boundCharacters || []).length) + ' 个角色');
        });
      }
    } catch (e) {}
    try {
      var mdb = await openMemoryDB();
      if (mdb) {
        var recs = await new Promise(function (resolve) { try { var g = mdb.transaction('config', 'readonly').objectStore('config').getAll(); g.onsuccess = function () { resolve(g.result || []); }; g.onerror = function () { resolve([]); }; } catch (e) { resolve([]); } });
        try { mdb.close(); } catch (e) {}
        var memRecs = (recs || []).filter(function (r) { return r && String(r.key || '').indexOf('memlist_') === 0 && Array.isArray(r.value); });
        var total = memRecs.reduce(function (n, r) { return n + r.value.length; }, 0);
        lines.push('· 长期记忆：' + memRecs.length + ' 个角色有记忆，共 ' + total + ' 条');
        if (full && memRecs.length) memRecs.slice(0, 20).forEach(function (r) { lines.push('  - ' + String(r.key).replace(/^memlist_/, '') + '：' + r.value.length + ' 条'); });
      }
    } catch (e) {}
    try {
      var adb = await openAppStoreDB();
      if (adb) {
        var apps = await new Promise(function (resolve) { try { var g = adb.transaction('apps', 'readonly').objectStore('apps').getAll(); g.onsuccess = function () { resolve(g.result || []); }; g.onerror = function () { resolve([]); }; } catch (e) { resolve([]); } });
        try { adb.close(); } catch (e) {}
        lines.push('· AppStore 应用：' + apps.length + ' 个' + (full && apps.length ? '：' + apps.map(function (a) { return a.name || a.id; }).slice(0, 20).join('、') : ''));
      }
    } catch (e) {}
    try {
      if (window.NanoFiles && NanoFiles.list) {
        var fl = await NanoFiles.list();
        lines.push('· Nano 文件库：' + fl.length + ' 个文件' + (full && fl.length ? '：' + fl.map(function (f) { return f.name; }).slice(0, 15).join('、') : ''));
      }
    } catch (e) {}
    try {
      var gal = await countGallery();
      lines.push('· 图库：' + gal.count + ' 张');
    } catch (e) {}
    try {
      var off = await getOfflineSettings();
      if (off) {
        var arrKeys = Object.keys(off).filter(function (k) { return Array.isArray(off[k]) && k !== 'customCSS'; });
        lines.push('· 线下设置：' + (arrKeys.length ? arrKeys.map(function (k) { return k + ' ' + off[k].length; }).join(' / ') : '已加载') + (off.customCSS ? ' · 有自定义 CSS' : ''));
        if (full && Array.isArray(off.statusBars)) lines.push('  - 状态栏：' + off.statusBars.map(function (b) { return b && b.name ? b.name : '未命名'; }).join('、'));
      }
    } catch (e) {}
    try {
      var sessions = JSON.parse(localStorage.getItem('nano_chat_sessions_v1') || '[]');
      lines.push('· Nano 助手会话：' + (Array.isArray(sessions) ? sessions.length : 0) + ' 个' +
        (Array.isArray(sessions) && sessions.length ? '（最近：' + sessions.slice(0, 3).map(function (s) { return s && (s.title || s.id); }).join('、') + '）' : ''));
    } catch (e) {}
    try {
      var cfg = null;
      try { cfg = JSON.parse(localStorage.getItem('nano_api_config') || 'null'); } catch (e) {}
      if (cfg && typeof cfg === 'object') {
        var model = cfg.model || cfg.chatModel || cfg.textModel || cfg.defaultModel || '';
        lines.push('· API 配置：' + (cfg.url || cfg.baseUrl || cfg.apiUrl ? '已配置地址' : '地址未配置') + (model ? ' · 文本模型 ' + model : '') + (cfg.imageModel ? ' · 图片模型 ' + cfg.imageModel : ''));
      } else {
        lines.push('· API 配置：本地缓存中未找到（可能只存在 IndexedDB）');
      }
    } catch (e) {}
    lines.push('· 当前打开页面：' + String(location.pathname.split('/').pop() || '') + (location.search ? (' · ' + location.search.slice(0, 80)) : ''));
    return lines.join('\n');
  }
  async function refreshNanoSnapshot() {
    try {
      var s = await buildInternalSummary(false);
      _nanoSnap = s;
      _nanoSnapAt = Date.now();
    } catch (e) {}
  }
  async function readNanoState() {
    var out = '【Nano 内部状态总览 · ' + new Date().toLocaleString('zh-CN') + '】\n' + await buildInternalSummary(true);
    try { out += '\n\n【世界书列表】\n' + await listWorldbooks(); } catch (e) {}
    try { out += '\n\n【当前面具】\n' + await listMasks(); } catch (e) {}
    try { out += '\n\n【聊天列表】\n' + await listChats(); } catch (e) {}
    return out;
  }

  async function execActionRaw(a) {
    if (!a || !a.tool) throw new Error('空动作');
    var args = a.args || {};
    if (a.tool === 'create_file') return createFile(args.name, args.content, args.ext);
    if (a.tool === 'list_characters') return listCharacters();
    if (a.tool === 'read_character') return readCharacterInfo(args.name || args.id || args.char);
    if (a.tool === 'list_worldbooks') return listWorldbooks();
    if (a.tool === 'read_worldbook') return readWorldbookInfo(args.name || args.id || args.worldbook);
    if (a.tool === 'read_beautify') return readBeautify(args.scope);
    if (a.tool === 'list_status_bars') return listStatusBars();
    if (a.tool === 'add_offline_status') return addOfflineStatus(args);
    if (a.tool === 'list_offline_rules') return listOfflineRules();
    if (a.tool === 'read_offline_rules') return readOfflineRules();
    if (a.tool === 'list_apps') return listApps();
    if (a.tool === 'read_app') return readAppInfo(args.name || args.id);
    if (a.tool === 'create_app') return createApp(args);
    if (a.tool === 'list_versions') return listVersions(args);
    if (a.tool === 'restore_version') return restoreVersion(args);
    if (a.tool === 'list_files') return listGeneratedFiles();
    if (a.tool === 'read_generated_file') return readGeneratedFile(args.name || args.id || args.file);
    if (a.tool === 'read_memory') return readMemory(args.name || args.id || args.char);
    if (a.tool === 'read_nano_state') return readNanoState();
    if (a.tool === 'list_masks') return listMasks();
    if (a.tool === 'read_mask') return readMaskInfo(args.name || args.id);
    if (a.tool === 'list_chats') return listChats();
    if (a.tool === 'read_chat') return readChatHistory(args.name || args.id || args.char, args.limit);
    if (a.tool === 'read_chat_settings') return await readChatSettings(args.name || args.id || args.char);
    if (a.tool === 'set_chat_setting') return setChatSetting(args);
    if (a.tool === 'add_memory') return addMemory(args);
    if (a.tool === 'delete_memory') return deleteMemory(args);
    if (a.tool === 'edit_worldbook_meta') return editWorldbookMeta(args);
    if (a.tool === 'clear_beautify') return clearBeautifyScope(args.scope);
    if (a.tool === 'create_character') return createCharacter(args);
    if (a.tool === 'create_mask' || a.tool === 'edit_mask') return createMask(args);
    if (a.tool === 'bind_character') return bindCharacter(args.name || args.char || args.id, args.mask || args.maskName || args.user);
    if (a.tool === 'edit_persona' || a.tool === 'write_persona') return editPersona(args.name || args.id || args.char || args.character, personaTextOf(args), wantsAppend(args));
    if (a.tool === 'save_persona_version') return savePersonaVersion(args.name || args.id || args.char);
    if (a.tool === 'list_persona_versions') return listPersonaVersions(args.name || args.id || args.char);
    if (a.tool === 'restore_persona_version') return restorePersonaVersion(args.name || args.id || args.char, args.index);
    if (a.tool === 'apply_beautify') return applyBeautify(args.scope, args.name, args.css, wantsAppend(args));
    if (a.tool === 'add_worldbook' || a.tool === 'update_worldbook') return addWorldbook(args.name, args.entries, args.worldbook || args.target, args.group, args.replace === true || args.mode === 'replace' || a.tool === 'update_worldbook');
    if (a.tool === 'add_emoji') return addEmoji(args.group || args.name, args.emojis || args.items);
    if (a.tool === 'set_chat_background') return setChatBackground(args.color, args.image);
    if (a.tool === 'set_avatar') return setAvatar(args);
    if (a.tool === 'open_page') return openPage(args.url);
    if (a.tool === 'save_preset') return presetSave(args.scope, args.name, args.content != null ? args.content : args.code, wantsAppend(args));
    if (a.tool === 'delete_preset') return presetDelete(args.scope, args.name);
    if (a.tool === 'add_offline_rule') return addOfflineRule(args.group, args.name, args.content);
    if (a.tool === 'add_menu_plugin') return addMenuPlugin(args.name, args.js);
    if (a.tool === 'list_presets' || a.tool === 'read_preset') return null;  // 只读，由 chat-core 读取结果后喂回模型继续
    if (a.tool === 'read_file') return null;
    throw new Error('未知动作 ' + a.tool);
  }
  async function execAction(a) {
    // 先统一人设参数名再执行/归档，避免模型写 content/persona 时归档被跳过。
    if (a && (a.tool === 'edit_persona' || a.tool === 'write_persona' || a.tool === 'create_character' || a.tool === 'create_mask' || a.tool === 'edit_mask')) {
      if (!a.args || typeof a.args !== 'object') a.args = {};
      var ptxt = personaTextOf(a.args);
      if (ptxt.trim()) a.args.setting = ptxt;
    }
    var res = await execActionRaw(a);
    var archived = null;
    try { archived = await archiveAction(a, res); } catch (e) {}
    if (archived && (a.tool === 'edit_persona' || a.tool === 'write_persona' || a.tool === 'create_character' || a.tool === 'create_mask' || a.tool === 'edit_mask')) {
      if (res && typeof res === 'object') res.file = res.file || archived;
      else res = { ok: true, file: archived };
    }
    try { refreshNanoSnapshot(); } catch (e) {}
    return res;
  }
  function actionTitle(a) {
    if (a.tool === 'create_file') return '生成文件：' + (a.args.name || '未命名');
    if (a.tool === 'create_app') return '创建/更新 App：' + (a.args.name || a.args.id || '未命名');
    if (a.tool === 'list_versions') return '查看修改历史：' + (a.args.name || a.args.id || '');
    if (a.tool === 'restore_version') return '回退到 v' + (a.args.version != null ? a.args.version : a.args.v) + '：' + (a.args.name || a.args.id || '');
    if (a.tool === 'add_offline_status') return '新增线下状态栏：' + (a.args.name || '未命名');
    if (a.tool === 'clear_beautify') return '清空美化，恢复默认：' + (a.args.scope || '');
    if (a.tool === 'create_character') return '新建/写入角色人设：' + (a.args.name || a.args.id || '');
    if (a.tool === 'edit_persona' || a.tool === 'write_persona') return '修改人设：' + (a.args.name || a.args.id || '');
    if (a.tool === 'create_mask' || a.tool === 'edit_mask') return '写入 user 面具：' + (a.args.name || a.args.mask || '');
    if (a.tool === 'bind_character') return '绑定角色到面具：' + (a.args.name || a.args.char || '') + ' → ' + (a.args.mask || a.args.maskName || '');
    if (a.tool === 'save_persona_version') return '保存人设历史版本：' + (a.args.name || a.args.id || '');
    if (a.tool === 'list_persona_versions') return '查看人设历史版本：' + (a.args.name || a.args.id || '');
    if (a.tool === 'restore_persona_version') return '回退人设到版本 #' + (a.args.index || '') + '：' + (a.args.name || a.args.id || '');
    if (a.tool === 'apply_beautify') return '覆盖「' + (a.args.scope || '') + '」美化：' + (a.args.name || '未命名');
    if (a.tool === 'add_worldbook' || a.tool === 'update_worldbook') {
      var wbTarget = a.args.worldbook || a.args.target;
      var wbCount = (a.args.entries || []).length;
      var wbReplace = a.tool === 'update_worldbook' || a.args.replace === true || a.args.mode === 'replace';
      return wbTarget
        ? ('向世界书「' + wbTarget + '」' + (wbReplace ? '覆盖为 ' : '填入 ') + wbCount + ' 条')
        : '新增世界书：' + (a.args.name || '') + '（' + wbCount + ' 条）';
    }
    if (a.tool === 'add_emoji') return '新增表情包分组：' + (a.args.group || a.args.name || '纳米表情') + '（' + (((a.args.emojis || a.args.items || []).length)) + ' 个）';
    if (a.tool === 'set_chat_background') return '更换聊天背景：' + (a.args.image ? '图片' : (a.args.color || '默认'));
    if (a.tool === 'set_avatar') return '更换角色头像：' + (a.args.url ? '指定图片' : '用刚发送的图片');
    if (a.tool === 'open_page') return '打开页面：' + (a.args.url || '');
    if (a.tool === 'save_preset') return '保存预设：' + (a.args.name || '') + '（' + scopeLabel(a.args.scope) + '）';
    if (a.tool === 'delete_preset') return '删除预设：' + (a.args.name || '') + '（' + scopeLabel(a.args.scope) + '）';
    if (a.tool === 'add_offline_rule') return '新增线下规则：' + (a.args.name || '') + '（规则组：' + (a.args.group || '纳米新增规则') + '）';
    if (a.tool === 'add_menu_plugin') return '新增线下菜单插件：' + (a.args.name || '');
    if (a.tool === 'list_presets') return '查看预设列表：' + scopeLabel(a.args.scope);
    if (a.tool === 'read_preset') return '读取预设：' + (a.args.name || '') + '（' + scopeLabel(a.args.scope) + '）';
    if (a.tool === 'read_nano_state') return '读取 Nano 内部状态总览';
    if (a.tool === 'list_masks') return '查看 user 面具列表';
    if (a.tool === 'read_mask') return '读取面具：' + (a.args.name || '当前面具');
    if (a.tool === 'list_chats') return '查看聊天列表';
    if (a.tool === 'read_chat') return '读取聊天记录：' + (a.args.name || '当前角色');
    if (a.tool === 'read_chat_settings') return '读取聊天设置：' + (a.args.name || '当前角色');
    if (a.tool === 'set_chat_setting') return '修改聊天设置：' + (a.args.name || '当前角色') + ' · ' + (a.args.key || '');
    if (a.tool === 'add_memory') return '新增长期记忆：' + (a.args.name || '');
    if (a.tool === 'delete_memory') return '删除长期记忆：' + (a.args.name || '');
    if (a.tool === 'edit_worldbook_meta') return '修改世界书范围/绑定：' + (a.args.worldbook || a.args.name || '');
    return a.tool;
  }

  window.NanoAssistant = {
    id: NANO_ID,
    isNano: isNano,
    systemPrompt: systemPrompt,
    parseActions: parseActions,
    fetchSource: fetchSource,
    execAction: execAction,
    snapshotAction: snapshotAction,
    actionTitle: actionTitle,
    // 只读预设（供 chat-core 读取后喂回模型继续处理）
    listPresets: function (scope) { return presetsToText(scope, null); },
    readPreset: function (scope, name) { return presetsToText(scope, name); },
    // 供外部面板/调试使用
    presetList: presetList,
    presetRead: presetRead,
    presetSave: presetSave,
    presetDelete: presetDelete,
    readNanoState: readNanoState,
    refreshSnapshot: refreshNanoSnapshot
  };
  setTimeout(function () { refreshNanoSnapshot(); }, 120);
  setInterval(function () { refreshNanoSnapshot(); }, 60000);
})();
