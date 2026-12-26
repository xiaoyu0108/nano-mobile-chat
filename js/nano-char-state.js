// nano-char-state.js — 角色动态状态账本（线上 + 线下共用）
// 静态人设卡只作为初始背景；本模块记录随剧情推进的当前时间/身份/地点/关系/感情浓度/周边人物，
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
  function clampNum(v, min, max) {
    var n = Number(v);
    if (!isFinite(n)) n = min;
    return Math.max(min, Math.min(max, Math.round(n * 10) / 10));
  }

  var STAGE_RANK = {
    '初识/陌生': 0,
    '同学': 1,
    '朋友': 2,
    '好友': 3,
    '暧昧/暗恋': 4,
    '复合/恋人': 5,
    '恋人': 5,
    '同居': 6,
    '订婚': 7,
    '已婚/夫妻': 8
  };
  var STAGE_BASE = {
    0: { aff: 8, fam: 5 },
    1: { aff: 15, fam: 15 },
    2: { aff: 22, fam: 22 },
    3: { aff: 35, fam: 38 },
    4: { aff: 50, fam: 48 },
    5: { aff: 66, fam: 62 },
    6: { aff: 76, fam: 72 },
    7: { aff: 82, fam: 78 },
    8: { aff: 88, fam: 84 }
  };
  var STAGE_CAP = { 0: 32, 1: 42, 2: 52, 3: 66, 4: 80, 5: 92, 6: 96, 7: 98, 8: 100 };

  function rankOf(stage) {
    if (stage && Object.prototype.hasOwnProperty.call(STAGE_RANK, stage)) return STAGE_RANK[stage];
    if (stage && /离婚|分手|前任/.test(stage)) return -1;
    return -1;
  }

  function emptyState() {
    return {
      v: 2,
      updatedAt: 0,
      time: '',
      identity: '',
      location: '',
      growthPlace: '',
      bondType: '',
      relationshipStage: '',
      relationship: '',
      affection: 12,
      familiarity: 8,
      hostility: 0,
      mindset: '',
      characterView: '',
      growth: '',
      opinions: [],
      directives: [],
      basis: '',
      social: [],
      events: [],
      threads: [],
      superseded: [],
      notes: ''
    };
  }
  function normalizeDirectives(v) {
    var out = [];
    var arr = Array.isArray(v) ? v : (typeof v === 'string' ? v.split(/\r?\n/) : []);
    arr.forEach(function (x) {
      var o = null;
      if (typeof x === 'string') {
        var parts = x.split(/[｜|]/).map(function (s) { return String(s || '').trim(); });
        if (parts[0]) o = { text: parts[0], kind: parts[1] || '希望', reason: parts[3] || '', strength: parseInt(parts[2], 10) || 3, count: 1, updatedAt: 0 };
      } else if (x && typeof x === 'object') {
        var txt = String(x.text || x.content || x.directive || '').trim();
        if (txt) o = {
          text: txt.slice(0, 160),
          kind: /禁|不要|不能|不许|避免/.test(String(x.kind || '') + txt) ? '禁止' : String(x.kind || '希望').slice(0, 12),
          reason: String(x.reason || '').trim().slice(0, 200),
          strength: clampNum(x.strength == null ? 3 : x.strength, 1, 5),
          count: Math.max(1, parseInt(x.count, 10) || 1),
          updatedAt: Number(x.updatedAt) || 0
        };
      }
      if (o && o.text && !out.some(function (y) { return y.text === o.text; })) out.push(o);
    });
    return out.slice(-30);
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
      // 修正旧版本误把事件动作（如「纹身了」「吃饭了」）当成地点保存下来的数据。
      if (e.location && ACTION_WORDS.test(e.location)) {
        var badLoc = e.location;
        e.location = '';
        e.events = normList(st.events, MAX_EVENTS);
        if (e.events.indexOf('事件：' + badLoc) < 0) e.events.push('事件：' + badLoc);
        if (e.events.length > MAX_EVENTS) e.events = e.events.slice(e.events.length - MAX_EVENTS);
      }
      e.growthPlace = String(st.growthPlace || '').trim().slice(0, 200);
      e.bondType = String(st.bondType || '').trim().slice(0, 30);
      e.relationshipStage = String(st.relationshipStage || '').trim().slice(0, 80);
      e.relationship = String(st.relationship || '').trim().slice(0, 260);
      e.mindset = String(st.mindset || '').trim().slice(0, 300);
      e.characterView = String(st.characterView || '').trim().slice(0, 700);
      e.growth = String(st.growth || '').trim().slice(0, 700);
      e.basis = String(st.basis || '').trim().slice(0, 400);
      e.notes = String(st.notes || '').trim().slice(0, 500);
      e.opinions = normList(st.opinions, 20);
      e.directives = normalizeDirectives(st.directives);
      e.social = normList(st.social, MAX_SOCIAL);
      e.events = normList(st.events, MAX_EVENTS);
      e.threads = normList(st.threads, MAX_THREADS);
      e.superseded = normList(st.superseded, MAX_SUPERSEDED);
      var hasAff = st.affection !== '' && st.affection != null && isFinite(Number(st.affection));
      var hasFam = st.familiarity !== '' && st.familiarity != null && isFinite(Number(st.familiarity));
      var hasHos = st.hostility !== '' && st.hostility != null && isFinite(Number(st.hostility));
      if (hasAff) e.affection = clampNum(st.affection, 0, 100);
      if (hasFam) e.familiarity = clampNum(st.familiarity, 0, 100);
      if (hasHos) e.hostility = clampNum(st.hostility, 0, 100);
      var rk = rankOf(e.relationshipStage);
      if (rk >= 0) {
        if (!hasAff) e.affection = STAGE_BASE[rk].aff;
        if (!hasFam) e.familiarity = STAGE_BASE[rk].fam;
      }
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
    var src = String(t || '').replace(/\r/g, '');
    return src.split(/[。！？!?；;\n]+/).map(function (s) { return s.trim(); }).filter(Boolean);
  }
  function isNonReality(sentence) {
    return /(如果|假如|要是|假设|做梦|梦见|梦里|假装|扮演|电影|电视剧|小说|剧本|台词|游戏里|以前|曾经|小时候|那时候|当年|当时|之前我们|后来发现)/.test(sentence);
  }

  // 关系阶段：只认明确的恋爱/婚姻事件。
  // 「老公 / 老婆 / 丈夫 / 妻子」常只是情侣间的爱称，绝不能因此判定为已婚。
  var STAGES = [
    { re: /(已婚|(?:我们|和我|和你|跟我|跟你|已经|正式|刚刚|刚)[^。！？]{0,8}(?:结婚|领证|登记结婚)|(?:结婚|领证)(?:了|啦)|婚礼|成婚|嫁给|娶了|结为夫妻)/, stage: '已婚/夫妻', exclusions: /(朋友|同事|同学|哥哥|姐姐|弟弟|妹妹|表哥|表姐|表妹|表哥|爸妈|父母|别人|他们|她们)[^。！？]{0,6}(?:结婚|领证|婚礼)/ },
    { re: /(订婚|求婚成功|接受求婚|未婚夫|未婚妻|订婚戒指)/, stage: '订婚' },
    { re: /(同居|住在一起|搬到一起|一起生活|搬来和我住|搬来和你住)/, stage: '同居' },
    { re: /(复合|和好了|重新在一起|我们在一起|在一起了|谈恋爱|谈恋爱了|恋爱中|恋人关系|情侣|成为.*恋人|(?:我的|成了|成为|交了|有了)[^。！？]{0,3}(?:男朋友|女朋友)|男朋友关系|女朋友关系)/, stage: '恋人' },
    { re: /(表白|告白了|喜欢你|爱上你|心动|暧昧|暗恋)/, stage: '暧昧/暗恋' },
    { re: /(我们[^。！？]{0,4}(?:好朋友|闺蜜|挚友|知己)|我的(?:好)?(?:闺蜜|兄弟|挚友|知己)|成为(?:好朋友|闺蜜|挚友|知己)|最好的朋友)/, stage: '好友' },
    { re: /(我们[^。！？]{0,4}(?:成了|成为|是)?朋友|成为朋友|做朋友|我的(?:好)?朋友|我们只是朋友)/, stage: '朋友' },
    { re: /(我们是同学|同班同学|和你是同学|我们同班|我们是同桌|成为同学|我的同桌)/, stage: '同学' },
    { re: /(初次见面|第一次见面|刚认识|陌生人|第一次见)/, stage: '初识/陌生' }
  ];

  // 明确的关系倒退（分手/离婚）才允许降低阶段；普通聊天提到「前男友/分手」不算。
  var BREAKUP_RE = /(我们分手|分手吧|分手了|已经分手|决定分手|提出分手|彻底分手|变成前任|成为前任|现在是前任|我们离婚|离婚了|已经离婚|决定离婚|办离婚|我们只是朋友|只是普通朋友|还是做朋友|退回朋友|不合适做情侣)/;

  // 地点提取：必须是明确的地名/场所，不能把「纹身了」「吃饭了」这种事件动作当地点。
  var PLACE_SUFFIX = '(?:市|省|区|县|镇|村|大学|学院|高中|初中|中学|小学|学校|公司|机场|火车站|车站|地铁站|医院|公寓|小区|宿舍楼|宿舍|酒店|宾馆|民宿|餐厅|饭店|咖啡厅|咖啡馆|奶茶店|公园|图书馆|商场|超市|教学楼|教室|办公室|门口|楼下|广场|健身房|网吧|酒吧|电影院|影院|便利店|花店|书店|工作室|画室|球场|操场|食堂|礼堂|实验室)';
  var ACTION_WORDS = /(纹身|吃饭|睡觉|洗澡|上班|上学|工作|玩|逛街|看|买|做|见|聊|洗|剪|烫|染|化妆|健身|运动|旅行|旅游|出差|回家|出来|起来|下去|过来|过去|一下|一会儿|一会|这里|那里|哪儿|什么|事情|开心|难受|生气|害怕|紧张|累|哭|笑|了|着|过)/;

  function findLocation(t) {
    var found = '';
    var lm;
    try {
      var locRe = new RegExp('(?:回到了?|回到|来到了?|来到|到达了?|到达|抵达了?|抵达|搬到了?|搬到|搬去|赶往|飞到|飞去|飞往|开车去|走进|走到|站在|坐在|去|到)\\s*([\\u4e00-\\u9fa5A-Za-z0-9·]{1,12}' + PLACE_SUFFIX + ')', 'g');
      while ((lm = locRe.exec(t))) {
        var cand = String(lm[1] || '').replace(/^[，。,.!?！？、\s]+|[了啦吧呢啊呀哦的\s]+$/g, '');
        if (!cand || cand.length < 2) continue;
        if (ACTION_WORDS.test(cand)) continue;
        if (/^(?:这里|那里|这儿|那儿|哪|我|你|他|她|它|身边|怀里|床上|房间里|梦中|心里)/.test(cand)) continue;
        found = cand;
      }
      if (!found) {
        var bareRe = /(?:回到了?|回到|来到了?|来到|到达了?|到达|抵达了?|抵达|搬到|搬去|赶往|飞到|飞去|飞往|去|到)\s*([\u4e00-\u9fa5]{2,4})(?=[，。！？,.!?\s]|$)/g;
        while ((lm = bareRe.exec(t))) {
          var c2 = String(lm[1] || '').trim().replace(/[了啦吧呢啊呀哦的]+$/g, '');
          if (!c2 || c2.length < 2) continue;
          if (ACTION_WORDS.test(c2)) continue;
          if (/^(?:这里|那里|这儿|那儿|哪|我|你|他|她|它|这个|那个|什么|一下)/.test(c2)) continue;
          found = c2;
        }
      }
      if (!found) {
        var locRe2 = new RegExp('(?:在|位于)\\s*([\\u4e00-\\u9fa5A-Za-z0-9·]{1,10}' + PLACE_SUFFIX + ')', 'g');
        while ((lm = locRe2.exec(t))) {
          var c3 = String(lm[1] || '').replace(/^[，。,.!?！？、\s]+|[，。,.!?！？、\s]+$/g, '');
          if (!c3 || c3.length < 2) continue;
          if (ACTION_WORDS.test(c3)) continue;
          if (/^(?:这里|那里|哪|我家|你家|他家|她家|心里|梦里)/.test(c3)) continue;
          found = c3;
        }
      }
    } catch (e) {}
    return found;
  }

  function posDelta(text, role) {
    var s = String(text || '');
    if (!s.trim()) return 0;
    var negHits = (s.match(/(滚|闭嘴|讨厌你|烦死|分手|离婚|拉黑|别联系|不想理你|别理我|生气|失望|心寒|你根本不在乎|不相信你|骗我|恶心|贱|废物|滚开)/g) || []).length;
    var posHits = (s.match(/(喜欢你|爱你|想你|抱抱|亲亲|宝贝|宝宝|亲爱的|心疼|辛苦|注意身体|早点休息|照顾好自己|别太累|陪你|一直在|谢谢|幸好有你|有你真好|相信你|支持你|对不起|抱歉|原谅|和好|乖|可爱|好看|帅|厉害|晚安|早安|多喝水|想见你|见你|等你|只有你|最爱你|喜欢和你|开心|幸福|温柔|可靠)/g) || []).length;
    var deepHits = (s.match(/(难过|伤心|哭|委屈|害怕|焦虑|压力|崩溃|秘密|心事|小时候|家里|家人|以前|其实我|我跟你说|只告诉你|信任|依赖|失眠|孤独|未来|以后|我们以后)/g) || []).length;
    var len = s.replace(/\s+/g, '').length;
    if (negHits > 0) {
      var dn = role === 'user' ? Math.min(6, 1.8 + negHits * 1.4) : Math.min(1.5, 0.5 + negHits * 0.5);
      return -dn;
    }
    var up = 0;
    if (role === 'user') {
      up += Math.min(2.2, posHits * 0.7 + (deepHits ? 0.8 : 0) + (len >= 4 ? 0.2 : 0));
    } else {
      up += Math.min(0.8, posHits * 0.18 + (deepHits ? 0.15 : 0) + (len >= 4 ? 0.06 : 0));
    }
    return up;
  }

  function famDelta(text, role) {
    var s = String(text || '');
    if (!s.trim()) return 0;
    var negHits = (s.match(/(滚|闭嘴|讨厌你|烦死|分手|离婚|拉黑|别联系|不想理你|别理我|生气|失望|心寒|骗我|恶心)/g) || []).length;
    var deepHits = (s.match(/(难过|伤心|哭|委屈|害怕|焦虑|压力|崩溃|秘密|心事|小时候|家里|家人|以前|其实我|我跟你说|只告诉你|信任|依赖|失眠|孤独|未来|以后|我们以后|爱好|喜欢什么|习惯)/g) || []).length;
    var len = s.replace(/\s+/g, '').length;
    if (negHits > 0) return role === 'user' ? -Math.min(2.5, 0.6 + negHits * 0.6) : -0.3;
    var up = 0;
    if (role === 'user') up = Math.min(1.8, (deepHits ? 0.8 + deepHits * 0.25 : 0) + (len >= 4 ? 0.28 : 0));
    else up = Math.min(0.6, (deepHits ? 0.2 : 0) + (len >= 4 ? 0.08 : 0));
    return up;
  }

  // 旧版关键词语法状态机：不再默认运行，只保留为 legacyRegex 兜底，避免关键词误判。
  function legacyIngest(scope, text, opts) {
    if (!scope || !text) return null;
    opts = opts || {};
    var role = opts.role === 'user' ? 'user' : 'assistant';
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

    // 2) 地点（严格匹配真实地名/场所；事件动作不会被当成地点）
    var locFound = findLocation(t);
    if (locFound && st.location !== locFound) {
      if (st.location) addUnique(st.superseded, '之前所在地：' + st.location, MAX_SUPERSEDED);
      st.location = locFound;
      changedEvent = '地点变化：' + locFound;
    }

    // 3) 身份 / 人生阶段
    var idSentence = '';
    sentences.forEach(function (sentence) {
      if (/(毕业|考上|上大学|上了大学|读大学|研究生|读研|硕士|博士|入职|工作|上班|实习|升职|加薪|转正|创业|辞职|离职|失业|转学|搬走|搬家|结婚|生孩子|怀孕)/.test(sentence)) {
        if (/(毕业|考上|上大学|读大学|研究生|读研|硕士|博士|入职|实习|升职|加薪|转正|创业|辞职|离职|失业|转学|搬家)/.test(sentence)) idSentence = sentence;
      }
    });
    if (idSentence && !isNonReality(idSentence)) {
      var idText = clipSentence(idSentence, 90);
      if (st.identity && st.identity !== idText && /(毕业|考上|上大学|读大学|研究生|读研|入职|升职|转正|创业|辞职|离职|失业|转学)/.test(idSentence)) {
        addUnique(st.superseded, '旧身份/阶段：' + st.identity, MAX_SUPERSEDED);
      }
      if (st.identity !== idText) { st.identity = idText; if (!changedEvent) changedEvent = '身份变化：' + idText; }
    }

    // 4) 关系阶段（防误判 + 防倒退）
    var curRank = rankOf(st.relationshipStage);
    var relStage = '';
    var relSentence = '';
    var relRank = -99;
    var breakupSentence = '';
    sentences.forEach(function (sentence) {
      if (isNonReality(sentence)) return;
      if (BREAKUP_RE.test(sentence)) { if (!breakupSentence) breakupSentence = sentence; return; }
      if (/老婆|老公|丈夫|妻子/.test(sentence) && !/(结婚|领证|已婚|婚礼|成婚|嫁给|娶了|结为夫妻)/.test(sentence)) {
        // 爱称/称呼不改变关系阶段
      }
      for (var si = 0; si < STAGES.length; si++) {
        var def = STAGES[si];
        if (def.exclusions && def.exclusions.test(sentence)) continue;
        if (def.re.test(sentence)) {
          var rk = rankOf(def.stage);
          if (rk >= 0 && rk > relRank) {
            relRank = rk;
            relStage = def.stage;
            relSentence = sentence;
          }
          break;
        }
      }
    });
    if (breakupSentence && curRank >= 4) {
      var isDivorce = /离婚/.test(breakupSentence);
      var newStage = isDivorce ? '离婚/前任' : '分手/前任';
      if (newStage !== st.relationshipStage) {
        addUnique(st.superseded, '旧关系阶段：' + st.relationshipStage, MAX_SUPERSEDED);
        st.relationshipStage = newStage;
        st.relationship = clipSentence(breakupSentence, 100);
        st.affection = Math.min(st.affection, 24);
        st.familiarity = Math.max(15, Math.round(st.familiarity * 0.7 * 10) / 10);
        changedEvent = changedEvent || ('关系变化：' + newStage);
      }
    } else if (relStage) {
      var allowDowngrade = false;
      if (curRank >= 0) {
        if (relRank < curRank) {
          // 普通聊天提到「朋友」「同学」不能把恋人/夫妻降级；只有明确表示退回朋友才允许。
          allowDowngrade = /(只是朋友|普通朋友|做朋友|退回朋友|不是情侣|没在一起|不合适)/.test(relSentence);
          if (!allowDowngrade) relStage = '';
        }
      }
      if (relStage && relStage !== st.relationshipStage) {
        if (st.relationshipStage) addUnique(st.superseded, '旧关系阶段：' + st.relationshipStage, MAX_SUPERSEDED);
        var prevRank = curRank;
        st.relationshipStage = relStage;
        var relNote = clipSentence(relSentence, 100);
        if (relNote) st.relationship = relNote;
        var newRank = rankOf(relStage);
        if (newRank >= 0) {
          var base = STAGE_BASE[newRank];
          if (newRank > prevRank) {
            st.affection = Math.max(st.affection, base.aff);
            st.familiarity = Math.max(st.familiarity, base.fam);
          } else if (newRank < prevRank) {
            st.affection = Math.min(st.affection, base.aff + 10);
            st.familiarity = Math.min(st.familiarity, base.fam + 15);
          }
        }
        changedEvent = changedEvent || ('关系变化：' + relStage);
      }
    }

    // 5) 感情浓度：好感度 / 熟悉度随互动缓慢变化
    var capRank = rankOf(st.relationshipStage);
    var affCap = capRank >= 0 ? STAGE_CAP[capRank] : 60;
    var famCap = capRank >= 0 ? STAGE_CAP[capRank] : 55;
    var da = posDelta(t, role);
    var df = famDelta(t, role);
    if (da) {
      var nextAff = st.affection + da;
      if (da > 0) nextAff = Math.min(nextAff, affCap);
      st.affection = clampNum(nextAff, 0, 100);
    }
    if (df) {
      var nextFam = st.familiarity + df;
      if (df > 0) nextFam = Math.min(nextFam, famCap);
      st.familiarity = clampNum(nextFam, 0, 100);
    }

    // 6) 周边人物
    var socialRe = /(?:我(?:的)?(?:朋友|同学|同事|室友|闺蜜|兄弟|妈妈|爸爸|姐姐|哥哥|弟弟|妹妹|老师|上司|老板|男朋友|女朋友|未婚夫|未婚妻|丈夫|妻子)|认识了|遇见了?|新来的)\s*([\u4e00-\u9fa5]{2,4})/g;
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

    // 7) 未解决线索 / 约定（含未来的见面计划）
    sentences.forEach(function (sentence) {
      if (/(决定|打算|准备|约定|答应|说好|要去|得去|需要去|明天要|第二天要|周末要|下周要|回头要|等会要|待会要)/.test(sentence)) {
        addUnique(st.threads, clipSentence(sentence, 100), MAX_THREADS);
      } else if (/(明天|今晚|等会|待会|回头|改天|下次|周末|下周|过几天|过会儿|一会|到时候)/.test(sentence) &&
        /(来找你|去找你|来找我|去找我|见面|见一面|过来|来见|接你|一起吃饭|约会|来家里|碰面)/.test(sentence)) {
        addUnique(st.threads, clipSentence(sentence, 100), MAX_THREADS);
      }
    });

    // 8) 重要事件 & 心态变化
    sentences.forEach(function (sentence) {
      if (isNonReality(sentence)) return;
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

  // 默认不再用关键词直接改状态；需要旧兜底时显式传 legacyRegex。
  function ingest(scope, text, opts) {
    if (opts && opts.legacyRegex) return legacyIngest(scope, text, opts);
    return null;
  }

  // 由记忆总结同一次 LLM 输出调用：只更新 patch 里明确给出的字段，并限制每次变化幅度。
  function applyPatch(scope, patch, meta) {
    if (!scope || !patch || typeof patch !== 'object') return null;
    if (Array.isArray(patch)) patch = patch[0] || {};
    var st = load(scope);
    var before = JSON.stringify(st);
    var changed = [];
    function has(k) { return Object.prototype.hasOwnProperty.call(patch, k); }
    function setText(key, max, label, opts) {
      if (!has(key)) return;
      var v = String(patch[key] == null ? '' : patch[key]).trim().slice(0, max);
      if (!v || v === st[key]) return;
      var old = st[key];
      if (opts && opts.supersede && old) addUnique(st.superseded, opts.supersede + old, MAX_SUPERSEDED);
      st[key] = v;
      changed.push(label || key);
      if (opts && opts.event) addUnique(st.events, clipSentence(opts.event.replace('{old}', old || '未明确').replace('{new}', v), 90), MAX_EVENTS);
    }
    setText('time', 120, '时间');
    setText('identity', 200, '身份', { supersede: '旧身份/阶段：' });
    setText('location', 160, '地点', { supersede: '之前所在地：' });
    setText('growthPlace', 200, '成长地');
    setText('bondType', 30, '关系类型');
    setText('relationshipStage', 80, '关系阶段', { supersede: '旧关系阶段：', event: '关系变化：{old} → {new}' });
    setText('relationship', 260, '关系细节');
    setText('mindset', 300, '心态');
    setText('characterView', 700, '角色看法');
    setText('growth', 700, '成长');
    setText('notes', 500, '备注');

    function applyNum(key, maxDelta, label) {
      if (!has(key)) return;
      var raw = patch[key];
      if (raw === '' || raw == null) return;
      var n = Number(raw);
      if (!isFinite(n)) return;
      n = clampNum(n, 0, 100);
      var old = Number(st[key]) || 0;
      var next = clampNum(Math.max(old - maxDelta, Math.min(old + maxDelta, n)), 0, 100);
      if (Math.abs(next - old) >= 0.1) {
        st[key] = next;
        changed.push(label + ' ' + old + '→' + next);
      }
    }
    // 爱/熟悉/怨恨都慢慢变化：一次总结最多只走一小步，避免无依据暴涨或清零。
    applyNum('affection', 12, '好感/爱意');
    applyNum('familiarity', 8, '熟悉度');
    applyNum('hostility', 12, '怨气/敌意');

    if (Array.isArray(patch.events)) {
      patch.events.forEach(function (x) { var s = clipSentence(String(x || '').replace(/\s+/g, ' ').trim(), 120); if (s) addUnique(st.events, s, MAX_EVENTS); });
    } else if (typeof patch.events === 'string' && patch.events.trim()) {
      addUnique(st.events, clipSentence(patch.events.trim(), 120), MAX_EVENTS);
    }
    if (Array.isArray(patch.social)) {
      patch.social.forEach(function (x) {
        var entry = String(x || '').replace(/\s+/g, ' ').trim().slice(0, 180);
        if (!entry) return;
        var nm = entry.split(/[｜|]/)[0].trim();
        if (!nm) return;
        var idx = st.social.findIndex(function (y) { return String(y).split(/[｜|]/)[0].trim() === nm; });
        if (idx >= 0) st.social[idx] = entry; else addUnique(st.social, entry, MAX_SOCIAL);
      });
    }
    if (Array.isArray(patch.opinions)) {
      patch.opinions.forEach(function (x) { var s = clipSentence(String(x || '').trim(), 160); if (s) addUnique(st.opinions, s, 20); });
    }
    if (Array.isArray(patch.threads)) {
      patch.threads.forEach(function (x) { var s = clipSentence(String(x || '').trim(), 120); if (s) addUnique(st.threads, s, MAX_THREADS); });
    }
    if (Array.isArray(patch.resolvedThreads)) {
      st.threads = st.threads.filter(function (t) {
        return !patch.resolvedThreads.some(function (r) { var s = String(r || '').trim(); return s && (t.indexOf(s) > -1 || s.indexOf(t) > -1); });
      });
    }
    if (Array.isArray(patch.superseded)) {
      patch.superseded.forEach(function (x) { var s = clipSentence(String(x || '').trim(), 120); if (s) addUnique(st.superseded, s, MAX_SUPERSEDED); });
    }
    var dirs = normalizeDirectives(patch.directives);
    dirs.forEach(function (d) {
      var idx = st.directives.findIndex(function (y) { return String(y.text || '').trim() === d.text; });
      if (idx >= 0) {
        var old = st.directives[idx];
        old.count = (Number(old.count) || 1) + 1;
        old.strength = clampNum(Math.max(Number(old.strength) || 3, d.strength, old.count >= 3 ? ((Number(old.strength) || 3) + 1) : 0), 1, 5);
        if (d.kind === '禁止') old.kind = '禁止';
        if (d.reason) old.reason = d.reason;
        old.updatedAt = Date.now();
      } else {
        d.count = 1;
        d.updatedAt = Date.now();
        st.directives.push(d);
      }
    });
    if (st.directives.length > 30) st.directives = st.directives.slice(-30);

    if (has('evidence') || has('basis')) {
      var ev = String(patch.evidence || patch.basis || '').trim().slice(0, 380);
      if (ev) { st.basis = ev; changed.push('依据'); }
    } else if (changed.length) {
      var autoBasis = '本次状态变化：' + changed.join('；');
      if (st.basis && st.basis.indexOf(autoBasis) < 0) st.basis = clipSentence(autoBasis + (st.basis ? ('；上次依据：' + st.basis) : ''), 380);
    }

    st.v = 2;
    var after = JSON.stringify(st);
    if (after !== before) return save(scope, st);
    return st;
  }

  function buildSummaryContext(scope) {
    var st = load(scope);
    return JSON.stringify({
      time: st.time,
      identity: st.identity,
      location: st.location,
      growthPlace: st.growthPlace,
      bondType: st.bondType,
      relationshipStage: st.relationshipStage,
      relationship: st.relationship,
      affection: st.affection,
      familiarity: st.familiarity,
      hostility: st.hostility,
      mindset: st.mindset,
      characterView: st.characterView,
      growth: st.growth,
      opinions: st.opinions,
      directives: st.directives,
      social: st.social.slice(-12),
      events: st.events.slice(-15),
      threads: st.threads.slice(-10),
      superseded: st.superseded.slice(-10),
      basis: st.basis
    }, null, 2);
  }

  function affLabel(n) {
    if (n <= 20) return '还很疏离/克制，只是刚认识或普通关系，不要自来熟、不要一上来就亲密称呼';
    if (n <= 40) return '有一点好感和在意，会留意对方，但仍有分寸、会试探';
    if (n <= 60) return '明显亲近，会主动关心、分享日常、偶尔撒娇或吃醋';
    if (n <= 80) return '很亲密，会直白表达想念与依赖、主动靠近、在意对方对自己的态度';
    return '深爱且高度依赖，把对方放在很重要的位置，语气自然亲昵、会袒露脆弱';
  }
  function famLabel(n) {
    if (n <= 20) return '还不了解对方，很多习惯/经历不知道，需要多问多了解';
    if (n <= 40) return '记得对方的基本信息和一些喜好，仍在慢慢熟悉';
    if (n <= 60) return '熟悉对方的习惯、作息和小情绪，聊天有来有回';
    if (n <= 80) return '很有默契，记得对方说过的小事，能自然接梗和照顾';
    return '像相处很久的人一样自然，了解对方的细节与底线';
  }

  function hosLabel(n) {
    if (n <= 10) return '基本没有怨气，偶尔不满也能就事论事';
    if (n <= 30) return '心里有些芥蒂/不满，会记着但不会轻易爆发';
    if (n <= 55) return '明显有怨气/敌意，会防备、冷淡、翻旧账或带刺';
    if (n <= 78) return '怨恨很深，会主动疏远、指责、报复或拒绝亲近';
    return '强烈怨恨/敌对，关系可能已经破裂，很难再信任';
  }

  function buildPromptBlock(scope, meta) {
    meta = meta || {};
    var st = load(scope);
    var charName = meta.charName || '角色';
    var userName = meta.userName || '用户';
    var has = !!(st.time || st.identity || st.location || st.growthPlace || st.bondType || st.relationshipStage || st.relationship || st.mindset || st.characterView || st.growth || st.notes ||
      st.opinions.length || st.directives.length || st.social.length || st.events.length || st.threads.length || st.superseded.length);
    var out = '【当前动态状态 · 最高优先级（' + charName + ' 随剧情推进后的现状）】\n';
    if (!has) {
      out += '（尚未记录明确变化：当前先按角色卡初始设定开始；一旦剧情出现时间推进、升学/毕业/工作、搬家/到达新地点、关系推进、新人物等变化，必须立刻以最新剧情为准，不能永远停留在角色卡的初始年龄/学校/城市/关系。）\n';
    } else {
      if (st.time) out += '· 当前时间/阶段：' + st.time + '\n';
      if (st.identity) out += '· 当前身份（年龄/学校/职业等）：' + st.identity + '\n';
      if (st.location) out += '· 当前所在地（以这里为准，不要瞬移）：' + st.location + '\n';
      if (st.growthPlace) out += '· 成长地/出身：' + st.growthPlace + '\n';
      if (st.bondType || st.relationshipStage) out += '· 与' + userName + '的关系定位：' + [st.bondType, st.relationshipStage].filter(Boolean).join(' · ') + (st.relationship ? '（' + st.relationship + '）' : '') + '\n';
      else if (st.relationship) out += '· 与' + userName + '的关系：' + st.relationship + '\n';
      if (st.mindset) out += '· 当前心态/性格变化：' + st.mindset + '\n';
      if (st.characterView) out += '· ' + charName + '对' + userName + '和这段关系的独立看法：' + st.characterView + '\n';
      if (st.growth) out += '· ' + charName + '的成长轨迹：' + st.growth + '\n';
      if (st.opinions.length) out += '· ' + charName + '自己的观点/立场：\n' + st.opinions.slice(-12).map(function (x) { return '  - ' + x; }).join('\n') + '\n';
      if (st.directives.length) {
        out += '· ' + userName + '反复强调的雷区/期望（必须记住，并结合自己的思考体现在长期行为里）：\n';
        out += st.directives.slice(-15).map(function (d) {
          return '  - [' + d.kind + '｜强度' + d.strength + '｜强调' + (d.count || 1) + '次] ' + d.text + (d.reason ? ('（' + d.reason + '）') : '');
        }).join('\n') + '\n';
      }
      if (st.basis) out += '· 最近一次状态变化依据：' + st.basis + '\n';
      if (st.notes) out += '· 其他备注：' + st.notes + '\n';
      if (st.social.length) out += '· 周边人物（姓名｜关系/状态/位置）：\n' + st.social.slice(-12).map(function (x) { return '  - ' + x; }).join('\n') + '\n';
      if (st.events.length) out += '· 已经发生的重要经历（不可遗忘/不可倒退）：\n' + st.events.slice(-18).map(function (x) { return '  - ' + x; }).join('\n') + '\n';
      if (st.threads.length) out += '· 未完成约定/线索（注意时间：还没到约定时间就不算已经发生）：\n' + st.threads.slice(-10).map(function (x) { return '  - ' + x; }).join('\n') + '\n';
      if (st.superseded.length) out += '· 已经过时的旧设定（禁止再当作现在使用）：\n' + st.superseded.slice(-12).map(function (x) { return '  - ' + x; }).join('\n') + '\n';
    }
    out += '· 对' + userName + '的好感/爱意：' + st.affection + '/100（' + affLabel(st.affection) + '）\n';
    out += '· 对' + userName + '的熟悉度：' + st.familiarity + '/100（' + famLabel(st.familiarity) + '）\n';
    out += '· 对' + userName + '的怨气/敌意：' + st.hostility + '/100（' + hosLabel(st.hostility) + '）\n';
    if (st.hostility >= 45 && st.affection >= 50) out += '· 当前是爱恨交织：既在意又有真实伤害/怨气，不要只表现甜美，也不要只有恨。\n';
    if (st.relationshipStage !== '已婚/夫妻' && st.relationshipStage !== '离婚/前任') {
      out += '· 注意：' + userName + '叫你「老婆/老公/宝贝」或你叫对方爱称，都只是情趣称呼，不等于结婚；没有「结婚/领证/已婚」等明确事件时，关系阶段不能写成已婚/夫妻。\n';
    }
    out += '\n【动态状态与感情浓度使用规则 · 必须严格遵守】\n'
      + '1. 角色卡里的年龄、年级、学校、城市、职业、人际关系只是“最初设定/背景来源”。如果和上面的【当前动态状态】冲突，一律以上面的当前状态为准；禁止把高中生/原学校/原城市/初始关系阶段当成现在。\n'
      + '2. 未写明确移动过程不得瞬间传送：当前所在地就是角色此刻所在城市/地点；异地只能打电话/发消息，或先写路程与耗时才能到达对方所在地。上一轮刚说离开某地，下一轮不能无过程瞬移到另一地。\n'
      + '3. 心声、思维、状态栏、称呼、动作、生活细节都必须与当前年龄/身份/关系阶段/所在地/周边人物一致；不要反复用初始人设的口吻对待已经推进后的关系。\n'
      + '4. 不要忘记已经发生的重要经历；不得把关系、身份、年龄倒退回角色卡初始状态。\n'
      + '5. 感情必须一步一个脚印、有依据：态度、主动程度、称呼亲密度、是否撒娇/吃醋/依赖、愿意分享多少隐私，必须匹配当前好感、熟悉度和怨气。低好感/低熟悉度保持分寸，不要像相处多年；只有持续的陪伴、关心、共同经历才慢慢升温。吵架、冷暴力、欺骗、背叛会真实产生怨气甚至恨意，不会自动被“爱”抹平。\n'
      + '6. 你是有自己思考的独立的人，不是永远爱对方、永远顺从：爱情、亲情、友情都可以成长，也可以停滞、恶化或决裂。关系推进、疏远、怨恨都必须有具体事件作依据；禁止无缘无故突然深情、突然原谅、突然爱上，也禁止无缘无故突然恨对方。想法可以随经历变化，但要讲得出为什么。\n'
      + '7. 未到约定时间的见面（例如「明天来找你」「周末去见你」）只是约定，不是已经见面；在约定时间到达、双方真的见面之前，绝不能说「我到了/我在楼下/开门」，也不要重复发送线下邀请。\n'
      + '8. 用户反复强调的雷区/期望要记住：长期行为里主动避开雷区、回应合理期望；但你有自己的判断，可以解释、犹豫、商量或表达不同意见，不要变成没主见的应声虫。\n'
      + '9. 当前所在地/阶段/心态变化时，在正文里自然体现这些变化；系统会在总结时根据真实聊天记录同步更新状态，不会凭空改变浓度。';
    return out;
  }

  var CSS_ID = 'nanoCharStateConsoleCss';
  function ensureEditorStyles() {
    try {
      if (document.getElementById(CSS_ID)) return;
      var style = document.createElement('style');
      style.id = CSS_ID;
      style.textContent = `
.ncs-card{width:min(720px,100%);max-width:100%;box-sizing:border-box;max-height:88vh;overflow-x:hidden;overflow-y:auto;overscroll-behavior-x:contain;background:#fff;border-radius:18px;padding:0 0 14px;box-shadow:0 18px 50px rgba(0,0,0,.25);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#2f2930}
.ncs-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:16px 16px 8px}
.ncs-title{font-size:17px;font-weight:750;line-height:1.3}
.ncs-sub{font-size:11.5px;color:#857a82;line-height:1.5;margin-top:3px}
.ncs-x{width:32px;height:32px;border:0;border-radius:50%;background:#f2f2f4;color:#666;font-size:18px;line-height:1;cursor:pointer;flex:0 0 auto}
.ncs-tabs{display:flex;gap:6px;padding:0 16px 12px;border-bottom:1px solid #f0edf0}
.ncs-tab{border:0;background:#f5f3f5;color:#6f626c;border-radius:999px;padding:7px 14px;font-size:12.5px;font-weight:650;cursor:pointer}
.ncs-tab.active{background:#d97fa6;color:#fff}
.ncs-pane{padding:14px 16px 0;min-width:0;max-width:100%;box-sizing:border-box;overflow-x:hidden}
.ncs-pane[hidden]{display:none}
.ncs-intro{font-size:11.5px;line-height:1.6;color:#857a82;margin-bottom:12px}
.ncs-field{display:block;margin-bottom:9px;font-size:12px;color:#5b4a57;font-weight:600}
.ncs-input,.ncs-textarea{width:100%;box-sizing:border-box;margin-top:4px;border:1px solid #e2dbe2;border-radius:10px;padding:8px 9px;font-size:12px;line-height:1.5;font-family:inherit;color:#2f2930;background:#fff}
.ncs-textarea{resize:vertical}
.ncs-row3{display:flex;gap:8px;margin-bottom:9px;flex-wrap:wrap}
.ncs-row3>label{flex:1;min-width:120px;font-size:12px;color:#5b4a57;font-weight:600}
.ncs-actions{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}
.ncs-btn{height:42px;border:0;border-radius:11px;font-weight:700;cursor:pointer;font-size:13px;padding:0 14px}
.ncs-btn.primary{flex:2;min-width:140px;background:#d97fa6;color:#fff}
.ncs-btn.danger{flex:1;background:#fff1f0;color:#c0392b}
.ncs-btn.ghost{flex:1;background:#f2f2f4;color:#666}
.ncs-tok-body{min-height:120px;padding-bottom:6px;min-width:0;max-width:100%;box-sizing:border-box;overflow-x:hidden}
.ncs-tok-empty{padding:34px 16px;text-align:center;color:#9a8d97;font-size:12.5px;line-height:1.7;background:#faf8fa;border:1px dashed #e8e0e6;border-radius:14px;overflow-wrap:anywhere;word-break:break-word}
.ncs-tok-cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-bottom:12px;max-width:100%}
.ncs-tok-card{background:#faf8fa;border:1px solid #f0e9ef;border-radius:12px;padding:10px 10px 9px;min-width:0;max-width:100%;box-sizing:border-box;overflow:hidden}
.ncs-tok-k{font-size:10.5px;color:#8a7d87;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ncs-tok-v{font-size:19px;font-weight:800;color:#3a2f37;line-height:1.3;margin-top:2px;font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ncs-tok-tag{display:inline-block;font-size:10px;padding:1px 6px;border-radius:999px;margin-top:3px;background:#eef6ff;color:#3478c9;font-weight:650}
.ncs-tok-tag.est{background:#fff4e5;color:#b36b00}
.ncs-tok-meta{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 12px;font-size:11.5px;line-height:1.6;color:#6f626c;background:#faf8fa;border:1px solid #f0e9ef;border-radius:12px;padding:10px 12px;margin-bottom:12px;max-width:100%;box-sizing:border-box}
.ncs-tok-meta>div{min-width:0;max-width:100%;overflow-wrap:anywhere;word-break:break-word}
.ncs-tok-meta b{color:#3a2f37;font-weight:700}
.ncs-sec-title{font-size:12.5px;font-weight:750;color:#3a2f37;margin:14px 0 7px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;min-width:0;overflow-wrap:anywhere}
.ncs-sec-title small{font-size:11px;font-weight:500;color:#9a8d97}
.ncs-bars{background:#faf8fa;border:1px solid #f0e9ef;border-radius:12px;padding:10px 12px;margin-bottom:10px;max-width:100%;box-sizing:border-box}
.ncs-bar-row{font-size:11.5px;color:#5d505a;margin-bottom:8px;min-width:0;max-width:100%}
.ncs-bar-row:last-child{margin-bottom:0}
.ncs-bar-head{display:flex;justify-content:space-between;gap:8px;margin-bottom:3px;flex-wrap:wrap;min-width:0}
.ncs-bar-head>span{min-width:0;max-width:100%;overflow-wrap:anywhere;word-break:break-word}
.ncs-bar-track{height:5px;border-radius:999px;background:#ece5eb;overflow:hidden}
.ncs-bar-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#d97fa6,#9d84e8)}
.ncs-wb-group{background:#faf8fa;border:1px solid #f0e9ef;border-radius:12px;padding:9px 11px;margin-bottom:8px;max-width:100%;box-sizing:border-box}
.ncs-wb-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:750;color:#3a2f37;margin-bottom:5px;flex-wrap:wrap;min-width:0;overflow-wrap:anywhere}
.ncs-wb-badges{display:flex;gap:5px;flex-wrap:wrap;min-width:0;max-width:100%}
.ncs-badge{display:inline-block;font-size:10px;padding:1px 6px;border-radius:999px;background:#f0ebf1;color:#6f5d6a;font-weight:650}
.ncs-badge.pink{background:#fdeef4;color:#b95682}
.ncs-badge.green{background:#eaf8ef;color:#27834f}
.ncs-badge.blue{background:#eef5ff;color:#3478c9}
.ncs-wb-entry{border-top:1px dashed #e8dfe7;padding:6px 0 4px;min-width:0;max-width:100%}
.ncs-wb-entry:first-of-type{border-top:0}
.ncs-wb-entry>summary{cursor:pointer;font-size:11.5px;color:#4b3e47;display:flex;gap:6px;align-items:center;flex-wrap:wrap;list-style:none;min-width:0}
.ncs-wb-entry>summary::-webkit-details-marker,.ncs-details>summary::-webkit-details-marker,.ncs-msg>summary::-webkit-details-marker{display:none}
.ncs-wb-entry>summary .ncs-wb-title{font-weight:700;color:#3a2f37;min-width:0;max-width:100%;overflow-wrap:anywhere;word-break:break-word}
.ncs-wb-entry>summary .ncs-wb-kw{color:#8a7d87;font-size:10.5px;min-width:0;max-width:100%;overflow-wrap:anywhere;word-break:break-word}
.ncs-pre{margin:7px 0 2px;padding:9px 10px;border-radius:9px;background:#fff;border:1px solid #eee6ed;font-size:11px;line-height:1.6;color:#433640;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;max-height:320px;max-width:100%;box-sizing:border-box;overflow-x:hidden;overflow-y:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.ncs-details{background:#faf8fa;border:1px solid #f0e9ef;border-radius:12px;padding:9px 11px;margin-bottom:8px;max-width:100%;box-sizing:border-box}
.ncs-details>summary{cursor:pointer;font-size:12px;font-weight:750;color:#3a2f37;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;list-style:none;min-width:0}
.ncs-details>summary>span{min-width:0;max-width:100%;overflow-wrap:anywhere;word-break:break-word}
.ncs-details>summary .ncs-d-sum{font-size:11px;font-weight:500;color:#9a8d97}
.ncs-msg{border-top:1px dashed #e8dfe7;padding:6px 0 4px;margin-top:6px;min-width:0;max-width:100%}
.ncs-msg>summary{cursor:pointer;font-size:11.5px;color:#5d505a;display:flex;gap:6px;align-items:center;flex-wrap:wrap;list-style:none;min-width:0}
.ncs-msg>summary>span{min-width:0;max-width:100%;overflow-wrap:anywhere;word-break:break-word}
.ncs-role{display:inline-block;font-size:10px;font-weight:750;padding:1px 6px;border-radius:999px;background:#ece8ee;color:#6a5a66}
.ncs-role.system{background:#eef5ff;color:#3478c9}
.ncs-role.user{background:#eaf8ef;color:#27834f}
.ncs-role.assistant{background:#fdeef4;color:#b95682}
.ncs-tok-foot{display:flex;gap:8px;margin-top:12px;position:sticky;bottom:0;background:linear-gradient(180deg,rgba(255,255,255,0),#fff 30%);padding-top:10px}
.ncs-tok-foot .ncs-btn{flex:1;height:38px}
.ncs-compress-box{background:#f7f9fc;border:1px solid #e3ebf5;border-radius:12px;padding:10px 12px;margin-bottom:12px;max-width:100%;box-sizing:border-box;overflow-wrap:anywhere}
.ncs-compress-top{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:750;color:#33445a}
.ncs-compress-top label{display:flex;align-items:center;gap:6px;cursor:pointer;font-weight:650}
.ncs-compress-row{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.ncs-compress-row label{font-size:11px;color:#5d6b7d;display:flex;align-items:center;gap:4px}
.ncs-compress-input{width:58px;height:28px;box-sizing:border-box;border:1px solid #dbe4ef;border-radius:8px;padding:0 6px;font-size:11px;color:#33445a;background:#fff}
.ncs-compress-hint{font-size:10.5px;color:#7d8b9c;line-height:1.55;margin-top:6px}
.ncs-compress-note{background:#f0f8f3;border:1px solid #d5ecdf;color:#27734a;border-radius:12px;padding:9px 11px;font-size:11.5px;line-height:1.6;margin-bottom:10px;overflow-wrap:anywhere;word-break:break-word}
@media(max-width:560px){.ncs-tok-cards{grid-template-columns:repeat(2,minmax(0,1fr))}.ncs-tok-meta{grid-template-columns:1fr}}
`;
      document.head.appendChild(style);
    } catch (e) {}
  }

  function openEditor(scope, meta) {
    meta = meta || {};
    ensureEditorStyles();
    var old = document.getElementById('nanoCharStateModal');
    if (old) old.remove();
    var st = load(scope);
    var ov = document.createElement('div');
    ov.id = 'nanoCharStateModal';
    ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(20,18,22,.45);display:flex;align-items:center;justify-content:center;padding:14px;box-sizing:border-box;';
    function escapeAttr(s) {
      return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
    function escHtml(s) {
      return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function field(id, label, value, rows) {
      return '<label class="ncs-field">' + escapeAttr(label) +
        (rows > 1
          ? '<textarea class="ncs-textarea" id="' + id + '" rows="' + rows + '">' + escapeAttr(value) + '</textarea>'
          : '<input class="ncs-input" id="' + id + '" value="' + escapeAttr(value) + '">') +
        '</label>';
    }
    var charName = meta.charName || '角色';
    ov.innerHTML = '<div class="ncs-card">'
      + '<div class="ncs-head"><div><div class="ncs-title">' + escapeAttr(charName) + ' · 角色状态</div>'
      + '<div class="ncs-sub">角色动态状态账本 / 本轮 Token · 世界书 · 发送内容</div></div>'
      + '<button type="button" class="ncs-x" id="ncsX" aria-label="关闭">×</button></div>'
      + '<div class="ncs-tabs" role="tablist">'
      + '<button type="button" class="ncs-tab active" data-ncs-tab="state" role="tab" aria-selected="true">角色状态</button>'
      + '<button type="button" class="ncs-tab" data-ncs-tab="debug" role="tab" aria-selected="false">Token 控制台</button>'
      + '</div>'
      + '<div class="ncs-pane" data-ncs-pane="state">'
      + '<div class="ncs-intro">这里记录剧情推进后的“现在”，会以最高优先级覆盖角色卡初始年龄/学校/城市/关系。留空则继续按角色卡作为起点；每次记忆总结时会根据真实聊天内容同步更新这里，不再用关键词乱改。</div>'
      + field('ncsTime', '当前时间/阶段（例：大学二年级 · 冬季 / 工作第二年 · 周五晚上）', st.time, 1)
      + field('ncsIdentity', '当前身份（年龄、学校/职业、人生阶段）', st.identity, 1)
      + field('ncsLocation', '当前所在地（城市 + 具体地点，例如：上海 · 浦东机场）', st.location, 1)
      + field('ncsGrowthPlace', '成长地/出身（例：在杭州长大，外婆家在苏州）', st.growthPlace, 1)
      + field('ncsBondType', '与用户的关系类型（爱情 / 亲情 / 友情 / 其他）', st.bondType, 1)
      + field('ncsRelStage', '与用户的关系阶段（例：高中同学 → 朋友 / 挚友 / 恋人 / 家人 / 决裂 / 已分手）', st.relationshipStage, 1)
      + field('ncsRel', '关系状态/称呼/细节', st.relationship, 2)
      + '<div class="ncs-row3">'
      + '<label>好感/爱意（0-100）<input class="ncs-input" id="ncsAff" type="number" min="0" max="100" step="1" value="' + escapeAttr(st.affection) + '"></label>'
      + '<label>熟悉度（0-100）<input class="ncs-input" id="ncsFam" type="number" min="0" max="100" step="1" value="' + escapeAttr(st.familiarity) + '"></label>'
      + '<label>怨气/敌意（0-100）<input class="ncs-input" id="ncsHos" type="number" min="0" max="100" step="1" value="' + escapeAttr(st.hostility) + '"></label>'
      + '</div>'
      + field('ncsMindset', '当前心态/性格变化', st.mindset, 2)
      + field('ncsCharView', '角色对用户/这段关系的独立看法', st.characterView, 3)
      + field('ncsGrowth', '角色的成长轨迹（想法、性格、价值观的变化）', st.growth, 3)
      + field('ncsOpinions', '角色自己的观点/见解（每行一个）', st.opinions.join('\n'), 2)
      + field('ncsDirectives', '用户反复强调的雷区/期望（每行：内容｜禁止或希望｜强度1-5｜原因）', st.directives.map(function (d) { return d.text + '｜' + d.kind + '｜' + d.strength + '｜' + (d.reason || ''); }).join('\n'), 3)
      + field('ncsBasis', '最近一次状态变化的依据', st.basis, 2)
      + field('ncsSocial', '周边人物（每行一个：名字｜关系｜位置/最近状态）', st.social.join('\n'), 3)
      + field('ncsEvents', '重要经历/里程碑（每行一个，已发生的事）', st.events.join('\n'), 4)
      + field('ncsThreads', '未完成约定/线索（每行一个）', st.threads.join('\n'), 2)
      + field('ncsSuperseded', '已过时/禁止再用的旧设定（每行一个，例如：高中生 / 在上海读书）', st.superseded.join('\n'), 2)
      + field('ncsNotes', '其他补充备注', st.notes, 2)
      + '<div class="ncs-actions">'
      + '<button type="button" class="ncs-btn primary" id="ncsSave">保存并立即生效</button>'
      + '<button type="button" class="ncs-btn danger" id="ncsReset">清空状态</button>'
      + '<button type="button" class="ncs-btn ghost" id="ncsClose">取消</button>'
      + '</div></div>'
      + '<div class="ncs-pane" data-ncs-pane="debug" hidden>'
      + '<div class="ncs-tok-body" id="ncsDebugBody"><div class="ncs-tok-empty">切换到本页即可查看本轮发送记录</div></div>'
      + '<div class="ncs-tok-foot"><button type="button" class="ncs-btn ghost" id="ncsDebugRefresh">刷新</button><button type="button" class="ncs-btn primary" id="ncsDebugClose">关闭</button></div>'
      + '</div>'
      + '</div>';
    document.body.appendChild(ov);

    function close() { try { ov.remove(); } catch (e) {} }
    function val(id) { var el = ov.querySelector('#' + id); return el ? String(el.value || '') : ''; }
    function fmtNum(n) {
      n = Number(n);
      if (!isFinite(n)) return '—';
      n = Math.round(n);
      try { return n.toLocaleString(); } catch (e) { return String(n); }
    }
    function estTok(text) {
      try {
        if (window.NanoChatPresets && NanoChatPresets.estimateTokens) return NanoChatPresets.estimateTokens(text);
      } catch (e) {}
      var s = String(text || '');
      return s ? Math.max(1, Math.ceil(s.length / 2)) : 0;
    }
    function scopeLabel(sc) {
      sc = String(sc || '');
      if (sc === 'local') return '单人绑定';
      if (sc === 'online') return '线上';
      if (sc === 'global' || sc === 'offline') return '全局';
      return sc || '全局';
    }
    function card(k, v, tag, cls) {
      return '<div class="ncs-tok-card"><div class="ncs-tok-k">' + escHtml(k) + '</div><div class="ncs-tok-v">' + escHtml(v) + '</div>'
        + (tag ? '<span class="ncs-tok-tag ' + (cls || '') + '">' + escHtml(tag) + '</span>' : '') + '</div>';
    }
    function barRow(label, value, max, sub) {
      var v = Number(value) || 0;
      var pct = max > 0 ? Math.max(2, Math.min(100, Math.round(v / max * 100))) : 0;
      if (!v) pct = 0;
      return '<div class="ncs-bar-row"><div class="ncs-bar-head"><span>' + escHtml(label) + '</span><span>' + fmtNum(v) + ' tokens' + (sub ? ' · ' + escHtml(sub) : '') + '</span></div>'
        + '<div class="ncs-bar-track"><div class="ncs-bar-fill" style="width:' + pct + '%"></div></div></div>';
    }
    function getCompressCfg() {
      try {
        if (window.NanoChatPresets && NanoChatPresets.getCompressConfig) return NanoChatPresets.getCompressConfig();
      } catch (e) {}
      return { enabled: true, keepRecent: 24, olderKeep: 48, snippetChars: 80 };
    }
    function compressSettingsHtml() {
      var c = getCompressCfg();
      return '<div class="ncs-compress-box" data-ncs-compress>'
        + '<div class="ncs-compress-top"><span>对话压缩发送</span><label><input type="checkbox" id="ncsCompressOn"' + (c.enabled ? ' checked' : '') + '> 开启</label></div>'
        + '<div class="ncs-compress-row">'
        + '<label>最近原文 <input class="ncs-compress-input" id="ncsCompressKeep" type="number" min="4" max="100" value="' + (c.keepRecent || 24) + '"> 条</label>'
        + '<label>更早压缩 <input class="ncs-compress-input" id="ncsCompressOlder" type="number" min="0" max="200" value="' + (c.olderKeep == null ? 48 : c.olderKeep) + '"> 条</label>'
        + '<label>每条摘要 <input class="ncs-compress-input" id="ncsCompressSnippet" type="number" min="20" max="200" value="' + (c.snippetChars || 80) + '"> 字</label>'
        + '</div>'
        + '<div class="ncs-compress-hint">开启后：最近 N 条保留原文发送；更早的消息压缩成「角色/用户：短片段」摘要；超过「更早压缩」上限的旧消息交给长期记忆和动态状态，不再原样发送。修改后下一轮生效。</div>'
        + '</div>';
    }
    function bindCompressControls(body) {
      var box = body.querySelector('[data-ncs-compress]');
      if (!box) return;
      var on = box.querySelector('#ncsCompressOn');
      var keep = box.querySelector('#ncsCompressKeep');
      var older = box.querySelector('#ncsCompressOlder');
      var snip = box.querySelector('#ncsCompressSnippet');
      var save = function () {
        try {
          if (window.NanoChatPresets && NanoChatPresets.setCompressConfig) {
            NanoChatPresets.setCompressConfig({
              enabled: !!(on && on.checked),
              keepRecent: keep ? keep.value : 24,
              olderKeep: older ? older.value : 48,
              snippetChars: snip ? snip.value : 80
            });
            if (window.showToast) showToast('对话压缩设置已保存，下一轮生效');
          }
        } catch (e) {}
      };
      [on, keep, older, snip].forEach(function (el) {
        if (el) el.addEventListener('change', save);
      });
    }
    function renderDebugData(body, d) {
      if (!d) {
        body.innerHTML = compressSettingsHtml()
          + '<div class="ncs-tok-empty">本会话还没有可显示的本轮记录。<br>发一条消息后，再打开这里就能看到：本轮 Token 用量、触发的世界书条目、实际发送的 System Prompt 与消息内容。</div>';
        bindCompressControls(body);
        return;
      }
      var modeLabel = d.mode === 'offline' ? '线下' : '线上';
      var est = d.estimated || {};
      var stats = d.stats || {};
      var usage = d.usage || null;
      var hasPrompt = !!(usage && usage.promptTokens != null);
      var hasComp = !!(usage && usage.completionTokens != null);
      var hasTotal = !!(usage && usage.totalTokens != null);
      var promptVal = hasPrompt ? usage.promptTokens : (Number(est.promptTokens) || 0);
      var compVal = hasComp ? usage.completionTokens : (Number(est.completionTokens) || 0);
      var totalVal = hasTotal ? usage.totalTokens : (promptVal + compVal);
      var sysText = String(d.system || '');
      var messages = Array.isArray(d.messages) ? d.messages : [];
      var worldbooks = Array.isArray(d.worldbooks) ? d.worldbooks : [];
      var sysTokens = stats.systemTokens != null ? Number(stats.systemTokens) : estTok(sysText);
      var msgTokens = stats.messageTokens != null ? Number(stats.messageTokens) : messages.reduce(function (sum, m) { return sum + estTok(m && m.content); }, 0);
      var wbTokens = stats.worldbookTokens != null ? Number(stats.worldbookTokens) : worldbooks.reduce(function (sum, w) { return sum + (Number(w && w.tokens) || 0); }, 0);
      var msgCount = stats.messageCount != null ? Number(stats.messageCount) : messages.length;
      var wbCount = stats.worldbookCount != null ? Number(stats.worldbookCount) : worldbooks.length;
      var maxBar = Math.max(1, sysTokens, msgTokens, wbTokens);
      var duration = d.durationMs > 0 ? (d.durationMs >= 1000 ? (d.durationMs / 1000).toFixed(1) + ' s' : Math.round(d.durationMs) + ' ms') : '—';
      var html = compressSettingsHtml();
      html += '<div class="ncs-tok-cards">'
        + card('输入 Tokens', fmtNum(promptVal), hasPrompt ? 'API 返回' : '本地估算', hasPrompt ? '' : 'est')
        + card('输出 Tokens', hasComp || est.completionTokens ? fmtNum(compVal) : '—', hasComp ? 'API 返回' : (est.completionTokens ? '本地估算' : '等待完成'), hasComp ? '' : 'est')
        + card('总计 Tokens', fmtNum(totalVal), hasTotal ? 'API 返回' : '本地估算', hasTotal ? '' : 'est')
        + card('本轮耗时', duration, d.finish ? ('finish: ' + d.finish) : '—', '')
        + '</div>';
      if (d.compression && d.compression.enabled) {
        var cp = d.compression;
        html += '<div class="ncs-compress-note">本轮已压缩发送：原始 ' + fmtNum(cp.originalCount) + ' 条 → 实际发送 ' + fmtNum(cp.sentCount) + ' 条'
          + '（压缩 ' + fmtNum(cp.compressedCount) + ' 条，其中省略最早 ' + fmtNum(cp.droppedCount || 0) + ' 条），'
          + '约省 ' + fmtNum(cp.savedTokens || 0) + ' tokens。</div>';
      }
      if (d.error) {
        html += '<div class="ncs-tok-empty" style="text-align:left;background:#fff5f5;border-color:#f2d2d2;color:#b0392b;margin-bottom:10px;padding:12px 14px">本轮请求出错：' + escHtml(d.error) + '</div>';
      }
      html += '<div class="ncs-tok-meta">'
        + '<div><b>模式：</b>' + escHtml(modeLabel) + '</div>'
        + '<div><b>时间：</b>' + escHtml(d.time ? new Date(d.time).toLocaleString() : '—') + '</div>'
        + '<div><b>模型：</b>' + escHtml(d.model || '—') + '</div>'
        + '<div><b>启用预设：</b>' + escHtml(d.preset || '未启用 / 内置默认') + '</div>'
        + (d.params ? '<div style="grid-column:1/-1"><b>生成参数：</b>' + escHtml(JSON.stringify(d.params)) + '</div>' : '')
        + (d.responseChars ? '<div><b>回复字符：</b>' + escHtml(fmtNum(d.responseChars)) + '</div>' : '')
        + (usage && usage.cachedTokens ? '<div><b>缓存命中：</b>' + escHtml(fmtNum(usage.cachedTokens)) + ' tokens</div>' : '')
        + '</div>';
      html += '<div class="ncs-sec-title">本轮发送组成 <small>世界书条目已包含在发送内容内</small></div>';
      html += '<div class="ncs-bars">'
        + barRow('System Prompt', sysTokens, maxBar, fmtNum(stats.systemChars != null ? stats.systemChars : sysText.length) + ' 字')
        + barRow('对话消息（' + msgCount + ' 条）', msgTokens, maxBar, fmtNum(msgCount) + ' 条')
        + barRow('触发世界书条目（' + wbCount + ' 条）', wbTokens, maxBar, '约 ' + fmtNum(wbTokens) + ' tokens')
        + '</div>';
      html += '<div class="ncs-sec-title">触发的世界书 <small>' + wbCount + ' 条条目</small></div>';
      if (!Array.isArray(d.worldbooks)) {
        html += '<div class="ncs-tok-empty" style="padding:16px">这条记录来自旧版本，未包含世界书触发信息；发一轮新消息后再看即可。</div>';
      } else if (!worldbooks.length) {
        html += '<div class="ncs-tok-empty" style="padding:16px">本轮没有触发任何世界书条目（可能世界书被关闭、关键词未命中，或当前角色没有绑定世界书）。</div>';
      } else {
        var groups = [], groupMap = {};
        worldbooks.forEach(function (w) {
          var key = (w.worldId || '') + '|' + (w.worldName || '') + '|' + (w.worldScope || '');
          if (!groupMap[key]) {
            groupMap[key] = { name: w.worldName || '未命名世界书', scope: w.worldScope || 'global', entries: [], tokens: 0 };
            groups.push(groupMap[key]);
          }
          groupMap[key].entries.push(w);
          groupMap[key].tokens += Number(w.tokens) || 0;
        });
        groups.forEach(function (g) {
          html += '<div class="ncs-wb-group"><div class="ncs-wb-head"><span>' + escHtml(g.name) + '</span>'
            + '<span class="ncs-wb-badges"><span class="ncs-badge blue">' + escHtml(scopeLabel(g.scope)) + '</span>'
            + '<span class="ncs-badge">' + g.entries.length + ' 条</span><span class="ncs-badge">约 ' + fmtNum(g.tokens) + ' tokens</span></span></div>';
          g.entries.forEach(function (w) {
            var title = w.title || '（无标题条目）';
            var trig = w.trigger || '已触发';
            var trigCls = /命中/.test(trig) ? 'green' : (/常驻/.test(trig) ? 'blue' : 'pink');
            var kwText = (w.matchedKeywords && w.matchedKeywords.length)
              ? ('命中关键词：' + w.matchedKeywords.join('、'))
              : (w.keywords ? ('关键词：' + w.keywords) : '');
            html += '<details class="ncs-wb-entry"><summary>'
              + '<span class="ncs-wb-title">' + escHtml(title) + '</span>'
              + '<span class="ncs-badge ' + trigCls + '">' + escHtml(trig) + '</span>'
              + (w.count > 1 ? '<span class="ncs-badge">注入 ' + w.count + ' 次</span>' : '')
              + '<span class="ncs-badge">约 ' + fmtNum(w.tokens) + ' tokens</span>'
              + (kwText ? '<span class="ncs-wb-kw">' + escHtml(kwText) + '</span>' : '')
              + '</summary><pre class="ncs-pre">' + escHtml(w.content || '') + '</pre></details>';
          });
          html += '</div>';
        });
      }
      html += '<div class="ncs-sec-title">发送请求内容 <small>点击展开查看</small></div>';
      html += '<details class="ncs-details"><summary><span>System Prompt（最终系统提示词）</span>'
        + '<span class="ncs-d-sum">' + sysText.length + ' 字 · 约 ' + fmtNum(sysTokens) + ' tokens</span></summary>'
        + '<pre class="ncs-pre">' + escHtml(sysText || '（空）') + '</pre></details>';
      var msgHtml = '';
      messages.forEach(function (m, i) {
        var role = (m && m.role) || 'system';
        var content = String((m && m.content) || '');
        msgHtml += '<details class="ncs-msg"><summary><span class="ncs-role ' + escHtml(role) + '">' + escHtml(role) + '</span>'
          + '<span>#' + (i + 1) + '</span><span>' + content.length + ' 字 · 约 ' + fmtNum(estTok(content)) + ' tokens</span></summary>'
          + '<pre class="ncs-pre">' + escHtml(content) + '</pre></details>';
      });
      html += '<details class="ncs-details"><summary><span>发送消息历史</span>'
        + '<span class="ncs-d-sum">' + messages.length + ' 条 · 约 ' + fmtNum(msgTokens) + ' tokens</span></summary>'
        + (msgHtml || '<div class="ncs-tok-empty" style="padding:14px;margin-top:8px">没有消息</div>') + '</details>';
      if (d.params) {
        html += '<details class="ncs-details"><summary><span>生成参数</span><span class="ncs-d-sum">temperature / max tokens / stop 等</span></summary>'
          + '<pre class="ncs-pre">' + escHtml(JSON.stringify(d.params, null, 2)) + '</pre></details>';
      }
      body.innerHTML = html;
      bindCompressControls(body);
    }
    function renderDebug() {
      var body = ov.querySelector('#ncsDebugBody');
      if (!body) return;
      body.innerHTML = '<div class="ncs-tok-empty">读取本轮记录中…</div>';
      var loader = null;
      try {
        if (window.NanoChatPresets) {
          if (NanoChatPresets.readDebugFor) loader = NanoChatPresets.readDebugFor(scope);
          else if (NanoChatPresets.readDebug) loader = NanoChatPresets.readDebug();
        }
      } catch (e) {}
      Promise.resolve(loader).then(function (d) { renderDebugData(body, d); }).catch(function () { renderDebugData(body, null); });
    }
    function switchTab(tab) {
      var active = tab === 'debug' ? 'debug' : 'state';
      ov.querySelectorAll('[data-ncs-tab]').forEach(function (b) {
        var on = b.getAttribute('data-ncs-tab') === active;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      ov.querySelectorAll('[data-ncs-pane]').forEach(function (p) {
        p.hidden = p.getAttribute('data-ncs-pane') !== active;
      });
      if (active === 'debug') renderDebug();
    }
    ov.querySelectorAll('[data-ncs-tab]').forEach(function (b) {
      b.addEventListener('click', function () { switchTab(b.getAttribute('data-ncs-tab')); });
    });
    ov.querySelector('#ncsX').onclick = close;
    ov.querySelector('#ncsClose').onclick = close;
    ov.querySelector('#ncsDebugClose').onclick = close;
    ov.querySelector('#ncsDebugRefresh').onclick = function () { renderDebug(); };
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    ov.querySelector('#ncsReset').onclick = function () {
      if (!confirm('清空当前动态状态记录？清空后会重新按角色卡初始设定起步。')) return;
      save(scope, emptyState());
      close();
      if (window.showToast) showToast('已清空角色动态状态');
      if (typeof meta.onSaved === 'function') meta.onSaved(emptyState());
    };
    ov.querySelector('#ncsSave').onclick = function () {
      var next = {
        v: 2,
        time: val('ncsTime'),
        identity: val('ncsIdentity'),
        location: val('ncsLocation'),
        growthPlace: val('ncsGrowthPlace'),
        bondType: val('ncsBondType'),
        relationshipStage: val('ncsRelStage'),
        relationship: val('ncsRel'),
        affection: val('ncsAff'),
        familiarity: val('ncsFam'),
        hostility: val('ncsHos'),
        mindset: val('ncsMindset'),
        characterView: val('ncsCharView'),
        growth: val('ncsGrowth'),
        opinions: val('ncsOpinions').split(/\r?\n/),
        directives: val('ncsDirectives').split(/\r?\n/),
        basis: val('ncsBasis'),
        social: val('ncsSocial').split(/\r?\n/),
        events: val('ncsEvents').split(/\r?\n/),
        threads: val('ncsThreads').split(/\r?\n/),
        superseded: val('ncsSuperseded').split(/\r?\n/),
        notes: val('ncsNotes')
      };
      var saved = save(scope, next);
      close();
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
    applyPatch: applyPatch,
    buildSummaryContext: buildSummaryContext,
    seedFromMessages: seedFromMessages,
    buildPromptBlock: buildPromptBlock,
    openEditor: openEditor,
    reset: function (scope) { return save(scope, emptyState()); },
    labels: function (st) {
      st = normalize(st);
      return { affection: affLabel(st.affection), familiarity: famLabel(st.familiarity), hostility: hosLabel(st.hostility) };
    }
  };
})();
