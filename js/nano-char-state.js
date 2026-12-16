// nano-char-state.js — 角色动态状态账本（线上 + 线下共用）
// 静态人设卡只作为初始背景；本模块记录随剧情推进的当前时间/身份/地点/关系/周边人物，
// 并在每轮提示词里作为最高优先级现状覆盖角色卡初始设定。
(function () {
  'use strict';
  if (window.NanoCharState) return;

  var KEY_PREFIX = 'nano_char_state_v1_';
  var MAX_EVENTS = 30;
  var MAX_SOCIAL = 30;
  var MAX_THREADS = 20;
  var MAX_SUPERSEDED = 20;

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }

  function emptyState() {
    return {
      v: 1,
      updatedAt: 0,
      time: '',
      identity: '',
      location: '',
      relationshipStage: '',
      relationship: '',
      mindset: '',
      social: [],
      events: [],
      threads: [],
      superseded: [],
      notes: ''
    };
  }
  function normList(v, max) {
    var out = [];
    if (Array.isArray(v)) {
      v.forEach(function (x) { var s = String(x == null ? '' : x).trim(); if (s && out.indexOf(s) < 0) out.push(s); });
    } else if (typeof v === 'string') {
      v.split(/\r?\n/).forEach(function (x) { var s = x.trim(); if (s && out.indexOf(s) < 0) out.push(s); });
    }
    if (max && out.length > max) out = out.slice(out.length - max);
    return out;
  }
  function normalize(st) {
    var e = emptyState();
    if (st && typeof st === 'object') {
      e.updatedAt = Number(st.updatedAt) || 0;
      e.time = String(st.time || '').trim().slice(0, 120);
      e.identity = String(st.identity || '').trim().slice(0, 200);
      e.location = String(st.location || '').trim().slice(0, 160);
      e.relationshipStage = String(st.relationshipStage || '').trim().slice(0, 80);
      e.relationship = String(st.relationship || '').trim().slice(0, 260);
      e.mindset = String(st.mindset || '').trim().slice(0, 260);
      e.notes = String(st.notes || '').trim().slice(0, 500);
      e.social = normList(st.social, MAX_SOCIAL);
      e.events = normList(st.events, MAX_EVENTS);
      e.threads = normList(st.threads, MAX_THREADS);
      e.superseded = normList(st.superseded, MAX_SUPERSEDED);
    }
    return e;
  }

  function scopeKey(mode, chatId, scene) {
    if (mode === 'offline') return 'offline:' + String(chatId || '') + ':' + String(scene || 'story');
    return 'online:' + String(chatId || '');
  }
  function load(scope) {
    var raw = lsGet(KEY_PREFIX + scope);
    if (!raw) return emptyState();
    try { return normalize(JSON.parse(raw)); } catch (e) { return emptyState(); }
  }
  function save(scope, st) {
    st = normalize(st);
    st.updatedAt = Date.now();
    lsSet(KEY_PREFIX + scope, JSON.stringify(st));
    try { window.dispatchEvent(new CustomEvent('nano-char-state-updated', { detail: { scope: scope, state: st } })); } catch (e) {}
    return st;
  }
  function addUnique(list, item, max) {
    item = String(item || '').trim();
    if (!item) return false;
    var i = list.indexOf(item);
    if (i >= 0) { list.splice(i, 1); list.push(item); return false; }
    list.push(item);
    if (max && list.length > max) list.splice(0, list.length - max);
    return true;
  }
  function clipSentence(s, max) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    if (s.length <= max) return s;
    return s.slice(0, max) + '…';
  }
  function splitSentences(t) {
    return String(t || '').replace(/\r/g, '').split(/(?<=[。！？!?；;\n])/).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  var STAGES = [
    { re: /(已?离婚|前夫|前妻)/, stage: '离婚/前任' },
    { re: /(已?分手|分手了|变成前任|成为前任|前任)/, stage: '分手/前任' },
    { re: /(结婚|婚礼|领证|成婚|嫁给|娶了|已婚|老公|老婆|丈夫|妻子)/, stage: '已婚/夫妻' },
    { re: /(订婚|求婚成功|接受求婚|未婚夫|未婚妻|订婚戒指)/, stage: '订婚' },
    { re: /(同居|住在一起|搬到一起|一起生活)/, stage: '同居' },
    { re: /(复合|和好了|重新在一起)/, stage: '复合/恋人' },
    { re: /(我们在一起|在一起了|谈恋爱|谈恋爱了|交往|恋爱中|男朋友|女朋友|恋人|恋人关系|情侣|成为.*恋人)/, stage: '恋人' },
    { re: /(表白|告白了|喜欢你|爱上你|心动|暧昧|暗恋)/, stage: '暧昧/暗恋' },
    { re: /(好朋友|闺蜜|兄弟|挚友|好友)/, stage: '好友' },
    { re: /(朋友)/, stage: '朋友' },
    { re: /(同桌|同班|同学)/, stage: '同学' },
    { re: /(初次见面|第一次见面|刚认识|陌生人)/, stage: '初识/陌生' }
  ];

  function ingest(scope, text, opts) {
    if (!scope || !text) return null;
    var raw = String(text);
    if (!raw.trim()) return null;
    if (/^\s*\[[^\]]*(?:语音|call|voice)[^\]]*\]/i.test(raw) && raw.length < 30) return null;
    var st = load(scope);
    var before = JSON.stringify(st);
    var t = raw.slice(0, 6000);
    var sentences = splitSentences(t);
    var changedEvent = '';

    // 1) 时间
    var timeRe = /((?:19|20)\d{2}\s*年(?:\s*\d{1,2}\s*月)?(?:\s*\d{1,2}\s*[日号])?|\d{1,2}\s*月\s*\d{1,2}\s*[日号]|(?:今天|今晚|昨天晚上|昨天|明天|第二天|次日|当晚|几天后|数日后|一周后|一个月后|半年后|一年后|几年后|[0-9一二三四五六七八九十两半几]+\s*(?:天|周|个月|年)(?:后|以后|之后))|(?:周|星期)[一二三四五六日天]|(?:清晨|早上|上午|中午|下午|傍晚|晚上|深夜|凌晨))/;
    var tm = t.match(timeRe);
    if (tm) {
      var tval = tm[1].replace(/\s+/g, '');
      if (st.time !== tval) { st.time = tval; }
    }

    // 2) 地点：取句子里最后一次明确的“到达/回到/搬到/在…城市或地点”
    var locFound = '';
    var locRe = /(?:回到了?|回到|来到了?|来到|到达了?|到达|抵达了?|抵达|搬到了?|搬到|搬去|赶往|飞到|飞去|飞往|开车去|去了?|走进|走进|站在|坐在|来到位于)\s*([\u4e00-\u9fa5A-Za-z0-9·]{1,14}(?:市|省|区|县|镇|村|大学|学院|高中|初中|中学|小学|学校|公司|机场|车站|医院|公寓|小区|宿舍|酒店|餐厅|咖啡厅|咖啡馆|公园|图书馆|商场|超市|教学楼|教室|办公室|宿舍楼|门口|楼下)?)/g;
    var lm;
    while ((lm = locRe.exec(t))) {
      var cand = String(lm[1] || '').replace(/^[，。,.!?！？、\s]+|[，。,.!?！？、\s]+$/g, '');
      if (!cand) continue;
      if (/^(?:这里|那里|这儿|那儿|哪|我|你|他|她|它|身边|怀里|家里|床上|房间里|梦中|心里)/.test(cand)) continue;
      if (cand.length < 2) continue;
      locFound = cand;
    }
    if (!locFound) {
      var locRe2 = /(?:在|位于)\s*([\u4e00-\u9fa5A-Za-z]{2,10}(?:市|省|区|县|镇|大学|学院|高中|学校|公司|机场|车站|医院|公寓|小区|宿舍|酒店|餐厅|咖啡厅|咖啡馆|公园|图书馆|教学楼|教室|办公室))/g;
      while ((lm = locRe2.exec(t))) {
        if (/^(?:这里|那里|哪|我家|你家|他家|她家|心里|梦里)/.test(lm[1])) continue;
        locFound = lm[1];
      }
    }
    if (locFound && st.location !== locFound) {
      if (st.location) addUnique(st.superseded, '之前所在地：' + st.location, MAX_SUPERSEDED);
      st.location = locFound;
      changedEvent = '地点变化：' + locFound;
    }

    // 3) 身份 / 人生阶段
    var idSentence = '';
    sentences.forEach(function (sentence) {
      if (/(毕业|考上|上大学|上了大学|读大学|上大学|研究生|读研|硕士|博士|入职|工作|上班|实习|升职|加薪|转正|创业|辞职|离职|失业|转学|搬走|搬家|结婚|生孩子|怀孕)/.test(sentence)) {
        if (/(毕业|考上|上大学|读大学|研究生|读研|硕士|博士|入职|实习|升职|加薪|转正|创业|辞职|离职|失业|转学|搬家)/.test(sentence)) idSentence = sentence;
      }
    });
    if (idSentence) {
      var idText = clipSentence(idSentence, 90);
      if (st.identity && st.identity !== idText && /(毕业|考上|上大学|读大学|研究生|读研|入职|升职|转正|创业|辞职|离职|失业|转学)/.test(idSentence)) {
        addUnique(st.superseded, '旧身份/阶段：' + st.identity, MAX_SUPERSEDED);
      }
      if (st.identity !== idText) { st.identity = idText; if (!changedEvent) changedEvent = '身份变化：' + idText; }
    }

    // 4) 关系阶段
    var relStage = '';
    var relSentence = '';
    for (var si = 0; si < STAGES.length; si++) {
      for (var sj = 0; sj < sentences.length; sj++) {
        if (STAGES[si].re.test(sentences[sj])) {
          relStage = STAGES[si].stage;
          relSentence = sentences[sj];
          break;
        }
      }
      if (relStage) break;
    }
    if (relStage && relStage !== st.relationshipStage) {
      if (st.relationshipStage) addUnique(st.superseded, '旧关系阶段：' + st.relationshipStage, MAX_SUPERSEDED);
      st.relationshipStage = relStage;
      var relNote = clipSentence(relSentence, 100);
      if (relNote) st.relationship = relNote;
      if (!changedEvent) changedEvent = '关系变化：' + relStage;
    }

    // 5) 周边人物
    var socialRe = /(?:我(?:的)?(?:朋友|同学|同事|室友|闺蜜|兄弟|妈妈|爸爸|姐姐|哥哥|弟弟|妹妹|老师|上司|老板|男朋友|女朋友|未婚夫|未婚妻|丈夫|妻子|老公|老婆)|认识了|遇见了?|遇见了?|新来的)\s*([\u4e00-\u9fa5]{2,4})/g;
    var sm;
    while ((sm = socialRe.exec(t))) {
      var nm = String(sm[1] || '');
      if (!nm || /^(?:这里|那里|什么|一个|这个|那个|朋友|同学|同事|老师|后|起来|到了|我的)/.test(nm)) continue;
      var ctx = t.slice(Math.max(0, sm.index - 12), Math.min(t.length, sm.index + sm[0].length + 24)).replace(/\s+/g, ' ').trim();
      var entry = nm + '｜' + clipSentence(ctx, 70);
      var foundIdx = -1;
      for (var k = 0; k < st.social.length; k++) {
        if (String(st.social[k]).split('｜')[0] === nm) { foundIdx = k; break; }
      }
      if (foundIdx >= 0) st.social[foundIdx] = entry;
      else addUnique(st.social, entry, MAX_SOCIAL);
    }

    // 6) 未解决线索 / 约定
    sentences.forEach(function (sentence) {
      if (/(决定|打算|准备|约定|答应|说好|要去|得去|需要去|明天要|第二天要|周末要|下周要|回头要|等会要)/.test(sentence)) {
        addUnique(st.threads, clipSentence(sentence, 100), MAX_THREADS);
      }
    });

    // 7) 重要事件 & 心态变化
    sentences.forEach(function (sentence) {
      if (/(毕业|考上|上大学|读大学|入职|升职|加薪|辞职|离职|创业|见面|来到|回到|离开|搬到|搬家|表白|在一起|同居|订婚|求婚|结婚|领证|怀孕|吵架|冷战|分手|复合|和好|约定|答应|决定|发生|遇到|认识)/.test(sentence)) {
        addUnique(st.events, clipSentence(sentence, 90), MAX_EVENTS);
      }
      if (/(我终于明白|我意识到|我突然明白|心里|心情|不再像以前|变了|开始明白|愧疚|后悔|释然)/.test(sentence)) {
        var ms = clipSentence(sentence, 100);
        if (ms) st.mindset = ms;
      }
    });

    if (changedEvent) addUnique(st.events, clipSentence(changedEvent, 90), MAX_EVENTS);

    var after = JSON.stringify(st);
    if (after !== before) {
      st.updatedAt = Date.now();
      save(scope, st);
      return st;
    }
    return null;
  }

  function buildPromptBlock(scope, meta) {
    meta = meta || {};
    var st = load(scope);
    var charName = meta.charName || '角色';
    var userName = meta.userName || '用户';
    var has = !!(st.time || st.identity || st.location || st.relationshipStage || st.relationship || st.mindset || st.notes ||
      st.social.length || st.events.length || st.threads.length || st.superseded.length);
    var out = '【当前动态状态 · 最高优先级（' + charName + ' 随剧情推进后的现状）】\n';
    if (!has) {
      out += '（尚未记录明确变化：当前先按角色卡初始设定开始；一旦剧情出现时间推进、升学/毕业/工作、搬家/到达新地点、关系推进、新人物等变化，必须立刻以最新剧情为准，不能永远停留在角色卡的初始年龄/学校/城市/关系。）\n';
    } else {
      if (st.time) out += '· 当前时间/阶段：' + st.time + '\n';
      if (st.identity) out += '· 当前身份（年龄/学校/职业等）：' + st.identity + '\n';
      if (st.location) out += '· 当前所在地（以这里为准，不要瞬移）：' + st.location + '\n';
      if (st.relationshipStage) out += '· 与' + userName + '的关系阶段：' + st.relationshipStage + (st.relationship ? '（' + st.relationship + '）' : '') + '\n';
      else if (st.relationship) out += '· 与' + userName + '的关系：' + st.relationship + '\n';
      if (st.mindset) out += '· 当前心态/性格变化：' + st.mindset + '\n';
      if (st.notes) out += '· 其他备注：' + st.notes + '\n';
      if (st.social.length) out += '· 周边人物（姓名｜关系/状态/位置）：\n' + st.social.slice(-12).map(function (x) { return '  - ' + x; }).join('\n') + '\n';
      if (st.events.length) out += '· 已经发生的重要经历（不可遗忘/不可倒退）：\n' + st.events.slice(-15).map(function (x) { return '  - ' + x; }).join('\n') + '\n';
      if (st.threads.length) out += '· 未完成约定/线索：\n' + st.threads.slice(-10).map(function (x) { return '  - ' + x; }).join('\n') + '\n';
      if (st.superseded.length) out += '· 已经过时的旧设定（禁止再当作现在使用）：\n' + st.superseded.slice(-12).map(function (x) { return '  - ' + x; }).join('\n') + '\n';
    }
    out += `\n【动态状态使用规则 · 必须严格遵守】
1. 角色卡里的年龄、年级、学校、城市、职业、人际关系只是“最初设定/背景来源”。如果和上面的【当前动态状态】冲突，一律以上面的当前状态为准；禁止把高中生/原学校/原城市/初始关系阶段当成现在。
2. 未写明确移动过程不得瞬间传送：当前所在地就是角色此刻所在城市/地点；异地只能打电话/发消息，或先写路程与耗时才能到达对方所在地。上一轮刚说离开某地，下一轮不能无过程瞬移到另一地。
3. 心声、思维、状态栏、称呼、动作、生活细节都必须与当前年龄/身份/关系阶段/所在地/周边人物一致；不要反复用初始人设的口吻对待已经推进后的关系。
4. 不要忘记已经发生的重要经历；不得把关系、身份、年龄倒退回角色卡初始状态。
5. 用户或剧情明确推进时间/地点/身份/关系/新人物时，在正文里自然体现这些变化；系统会自动记录并作为下一轮现状。`;
    return out;
  }

  function openEditor(scope, meta) {
    meta = meta || {};
    var old = document.getElementById('nanoCharStateModal');
    if (old) old.remove();
    var st = load(scope);
    var ov = document.createElement('div');
    ov.id = 'nanoCharStateModal';
    ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(20,18,22,.45);display:flex;align-items:center;justify-content:center;padding:14px;box-sizing:border-box;';
    function field(id, label, value, rows) {
      return '<label style="display:block;margin-bottom:9px;font-size:12px;color:#5b4a57;font-weight:600">' + label +
        (rows > 1
          ? '<textarea id="' + id + '" rows="' + rows + '" style="width:100%;box-sizing:border-box;margin-top:4px;border:1px solid #e2dbe2;border-radius:10px;padding:8px 9px;font-size:12px;line-height:1.5;font-family:inherit;resize:vertical">' + escapeAttr(value) + '</textarea>'
          : '<input id="' + id + '" value="' + escapeAttr(value) + '" style="width:100%;box-sizing:border-box;margin-top:4px;border:1px solid #e2dbe2;border-radius:10px;padding:8px 9px;font-size:12px;font-family:inherit">') +
        '</label>';
    }
    function escapeAttr(s) {
      return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
    ov.innerHTML = '<div style="width:min(560px,100%);max-height:88vh;overflow:auto;background:#fff;border-radius:16px;padding:16px;box-shadow:0 18px 50px rgba(0,0,0,.25);font-family:-apple-system,BlinkMacSystemFont,sans-serif">'
      + '<div style="font-size:17px;font-weight:700;color:#2f2930;margin-bottom:4px">' + escapeAttr((meta.charName || '角色') + ' · 当前动态状态') + '</div>'
      + '<div style="font-size:11.5px;line-height:1.6;color:#857a82;margin-bottom:12px">这里记录剧情推进后的“现在”，会以最高优先级覆盖角色卡初始年龄/学校/城市/关系。留空则继续按角色卡作为起点；系统也会自动根据聊天内容尝试更新。</div>'
      + field('ncsTime', '当前时间/阶段（例：大学二年级 · 冬季 / 工作第二年 · 周五晚上）', st.time, 1)
      + field('ncsIdentity', '当前身份（年龄、学校/职业、人生阶段）', st.identity, 1)
      + field('ncsLocation', '当前所在地（城市 + 具体地点，例如：上海 · 浦东机场）', st.location, 1)
      + field('ncsRelStage', '与用户的关系阶段（例：高中同学 → 恋人 / 同居 / 已婚）', st.relationshipStage, 1)
      + field('ncsRel', '关系状态/称呼/细节', st.relationship, 2)
      + field('ncsMindset', '当前心态/性格变化', st.mindset, 2)
      + field('ncsSocial', '周边人物（每行一个：名字｜关系｜位置/最近状态）', st.social.join('\n'), 3)
      + field('ncsEvents', '重要经历/里程碑（每行一个，已发生的事）', st.events.join('\n'), 4)
      + field('ncsThreads', '未完成约定/线索（每行一个）', st.threads.join('\n'), 2)
      + field('ncsSuperseded', '已过时/禁止再用的旧设定（每行一个，例如：高中生 / 在上海读书）', st.superseded.join('\n'), 2)
      + field('ncsNotes', '其他补充备注', st.notes, 2)
      + '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">'
      + '<button type="button" id="ncsSave" style="flex:2;min-width:140px;height:42px;border:0;border-radius:11px;background:#d97fa6;color:#fff;font-weight:700;cursor:pointer">保存并立即生效</button>'
      + '<button type="button" id="ncsReset" style="flex:1;height:42px;border:0;border-radius:11px;background:#fff1f0;color:#c0392b;font-weight:700;cursor:pointer">清空状态</button>'
      + '<button type="button" id="ncsClose" style="flex:1;height:42px;border:0;border-radius:11px;background:#f2f2f4;color:#666;font-weight:700;cursor:pointer">取消</button>'
      + '</div></div>';
    document.body.appendChild(ov);
    function val(id) { var el = ov.querySelector('#' + id); return el ? String(el.value || '') : ''; }
    ov.querySelector('#ncsClose').onclick = function () { try { ov.remove(); } catch (e) {} };
    ov.addEventListener('click', function (e) { if (e.target === ov) { try { ov.remove(); } catch (e2) {} } });
    ov.querySelector('#ncsReset').onclick = function () {
      if (!confirm('清空当前动态状态记录？清空后会重新按角色卡初始设定起步。')) return;
      save(scope, emptyState());
      try { ov.remove(); } catch (e) {}
      if (window.showToast) showToast('已清空角色动态状态');
      if (typeof meta.onSaved === 'function') meta.onSaved(emptyState());
    };
    ov.querySelector('#ncsSave').onclick = function () {
      var next = {
        v: 1,
        time: val('ncsTime'),
        identity: val('ncsIdentity'),
        location: val('ncsLocation'),
        relationshipStage: val('ncsRelStage'),
        relationship: val('ncsRel'),
        mindset: val('ncsMindset'),
        social: val('ncsSocial').split(/\r?\n/),
        events: val('ncsEvents').split(/\r?\n/),
        threads: val('ncsThreads').split(/\r?\n/),
        superseded: val('ncsSuperseded').split(/\r?\n/),
        notes: val('ncsNotes')
      };
      var saved = save(scope, next);
      try { ov.remove(); } catch (e) {}
      if (window.showToast) showToast('角色动态状态已保存，下一轮立即生效');
      if (typeof meta.onSaved === 'function') meta.onSaved(saved);
    };
  }

  // 从已有聊天记录回填状态（只处理最后若干条，避免首次使用时完全空白）。
  function seedFromMessages(scope, messages, limit) {
    try {
      var arr = Array.isArray(messages) ? messages : [];
      var n = limit || 40;
      var slice = arr.slice(-n);
      var st = load(scope);
      if (st.updatedAt || st.time || st.identity || st.location || st.relationshipStage ||
          st.social.length || st.events.length) return; // 已有状态不重复扫旧记录
      slice.forEach(function (m) {
        if (!m) return;
        var txt = String(m.rawContent != null ? m.rawContent : (m.content != null ? m.content : (m.text != null ? m.text : ''))).trim();
        if (!txt) return;
        if (m.isCard || m.isImage || m.isVoice) return;
        var role = (m.role === 'user' || m.type === 'right') ? 'user' : 'assistant';
        ingest(scope, txt, { role: role });
      });
    } catch (e) {}
  }

  window.NanoCharState = {
    scopeKey: scopeKey,
    get: load,
    set: save,
    ingest: ingest,
    seedFromMessages: seedFromMessages,
    buildPromptBlock: buildPromptBlock,
    openEditor: openEditor,
    reset: function (scope) { return save(scope, emptyState()); }
  };
})();
