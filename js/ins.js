// ============================================================
// ins.js - Forum 主逻辑（对接 mask / character / api 存储）
// ============================================================
(function () {
'use strict';

// ==================== 存储读取层 ====================
const MASK_HOME_KEY = 'nano_mask_data';
const MASK_LEGACY_KEYS = ['nano_home_data', 'peach_home_data'];
const MASK_AVATAR_DB = 'MaskAvatarDB';
const MASK_AVATAR_STORE = 'avatars';

function readHomeData() {
  for (let i = 0; i < MASK_LEGACY_KEYS.length + 1; i++) {
    const key = i === 0 ? MASK_HOME_KEY : MASK_LEGACY_KEYS[i - 1];
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && Array.isArray(d.masks)) return d;
      }
    } catch (e) {}
  }
  return null;
}

function getCurrentMask() {
  const home = readHomeData();
  if (!home || !home.currentMaskId) return null;
  return (home.masks || []).find(m => m.id === home.currentMaskId) || null;
}

function getMaskAvatar(maskId) {
  return new Promise(function (resolve) {
    try {
      const req = indexedDB.open(MASK_AVATAR_DB, 1);
      req.onupgradeneeded = function (e) {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(MASK_AVATAR_STORE)) {
          db.createObjectStore(MASK_AVATAR_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = function (e) {
        try {
          const db = e.target.result;
          const r = db.transaction(MASK_AVATAR_STORE, 'readonly')
            .objectStore(MASK_AVATAR_STORE).get(maskId);
          r.onsuccess = function () { resolve(r.result ? (r.result.data || '') : ''); };
          r.onerror = function () { resolve(''); };
        } catch (err) { resolve(''); }
      };
      req.onerror = function () { resolve(''); };
    } catch (e) { resolve(''); }
  });
}

const CHAR_DB = 'nano_characters_db';
const CHAR_STORE = 'characters';

function openCharDB() {
  return new Promise(function (resolve, reject) {
    try {
      // 不锁死版本号：角色库可能被其它页面升级过，固定 version=1 会打不开。
      const req = indexedDB.open(CHAR_DB);
      req.onupgradeneeded = function (e) {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(CHAR_STORE)) {
          db.createObjectStore(CHAR_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = function (e) { resolve(e.target.result); };
      req.onerror = function (e) { reject(e.target.error); };
    } catch (e) { reject(e); }
  });
}

function getCharacters() {
  return openCharDB().then(function (db) {
    return new Promise(function (resolve) {
      try {
        const r = db.transaction(CHAR_STORE, 'readonly').objectStore(CHAR_STORE).getAll();
        r.onsuccess = function () { resolve(r.result || []); };
        r.onerror = function () { resolve([]); };
      } catch (e) { resolve([]); }
    });
  }).catch(function () { return []; });
}

const API_DB = 'nano_api_db';
const API_STORE = 'api_data';

function openApiDB() {
  return new Promise(function (resolve, reject) {
    try {
      const req = indexedDB.open(API_DB, 2);
      req.onupgradeneeded = function (e) {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(API_STORE)) {
          db.createObjectStore(API_STORE, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('emoji_data')) {
          db.createObjectStore('emoji_data', { keyPath: 'key' });
        }
      };
      req.onsuccess = function (e) { resolve(e.target.result); };
      req.onerror = function (e) { reject(e.target.error); };
    } catch (e) { reject(e); }
  });
}

function apiGet(key) {
  return openApiDB().then(function (db) {
    return new Promise(function (resolve) {
      try {
        const r = db.transaction(API_STORE, 'readonly').objectStore(API_STORE).get(key);
        r.onsuccess = function () { resolve(r.result ? r.result.value : null); };
        r.onerror = function () { resolve(null); };
      } catch (e) { resolve(null); }
    });
  }).catch(function () { return null; });
}

async function getMainApiConfig() {
  const cfg = await apiGet('nano_api_config');
  const assign = await apiGet('nano_api_assign') || {};
  const presets = await apiGet('nano_api_presets_data') || {};
  let base = cfg ? {
    url: cfg.mainUrl || '', key: cfg.mainKey || '',
    model: cfg.mainModel || '', temp: cfg.mainTemp != null ? cfg.mainTemp : 0.7
  } : { url: '', key: '', model: '', temp: 0.7 };
  const presetName = assign.chatSingle || assign.chatGroup || '';
  if (presetName && presets['main_' + presetName]) {
    const p = presets['main_' + presetName];
    if (p.url) base.url = p.url;
    if (p.key) base.key = p.key;
    if (p.modelValue) base.model = p.modelValue;
  }
  return base;
}

async function callApiWith(conf, messages) {
  if (!conf || !conf.url || !conf.key) throw new Error('未配置 API，请先在 API 设置里填写中转地址和 Key');
  try {
    if (window.NanoPrompts && NanoPrompts.inject) messages = NanoPrompts.inject(messages, 'ins', { keepFormat: true });
  } catch (e) {}
  let base = String(conf.url).trim().replace(/\/+$/, '');
    if (!/(?:\/v1|\/openai)$/i.test(base)) base += '/v1';
  const endpoint = base + '/chat/completions';
  let resp;
  try {
    resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + conf.key },
      body: JSON.stringify({ model: conf.model || '', temperature: conf.temp, messages: messages })
    });
  } catch (e) {
    throw new Error('网络请求失败：' + (e && e.message ? e.message : e) + '\n请求地址：' + endpoint + '\n模型：' + (conf.model || '(未填写)'));
  }
  if (!resp.ok) {
    let detail = '';
    try { const err = await resp.json(); detail = (err.error && err.error.message) || err.message || JSON.stringify(err); } catch (e) { try { detail = await resp.text(); } catch (e2) {} }
    throw new Error('HTTP ' + resp.status + ' ' + (detail ? '\n服务端信息：' + String(detail).slice(0, 300) : '') + '\n请求地址：' + endpoint + '\n模型：' + (conf.model || '(未填写)'));
  }
  let data;
  try { data = await resp.json(); } catch (e) { throw new Error('返回内容不是合法 JSON：' + (e && e.message ? e.message : e)); }
  return (data.choices && data.choices[0] && data.choices[0].message) ? data.choices[0].message.content || '' : '';
}

async function callMainApi(messages) {
  return callApiWith(await getMainApiConfig(), messages);
}

// 统一使用主 API；副 API 已移除（可在悬浮球切换主 API 预设）
async function callChatApi(messages) {
  return callMainApi(messages);
}

// ==================== 全局状态 ====================
let userProfile = {
  id: null, name: '你的昵称', handle: '@yourname', bio: '', setting: '',
  avatarColor: 'me', avatarImage: null, verified: false
};
let insAltAccounts = [];
let activeInsAltId = '';
let charInsProfiles = {};
function currentInsAccount() {
  if (activeInsAltId) {
    const a = insAltAccounts.find(x => x && String(x.id) === String(activeInsAltId));
    if (a) return a;
  }
  return {
    id: 'main', name: userProfile.name, handle: userProfile.handle || '',
    bio: userProfile.bio || '', setting: userProfile.setting || '',
    avatarColor: userProfile.avatarColor || 'me', avatarImage: userProfile.avatarImage || null,
    knownCharIds: [], isAlt: false
  };
}
function insMeName() { return currentInsAccount().name; }
function insMeAvatar() { return currentInsAccount().avatarImage || ''; }
function insIsMinePost(p) {
  if (!p) return false;
  if (p.accountId) return String(p.accountId) === String(activeInsAltId || 'main');
  // 旧帖子没有 accountId，默认属于大号；切到小号时不能再显示大号的内容。
  if (activeInsAltId) return false;
  return normName(p.user) === normName(userProfile.name);
}
function insIsMyName(n) {
  if (normName(n) === normName(userProfile.name)) return true;
  return insAltAccounts.some(a => a && normName(a.name) === normName(n));
}
function insPostOwnerName(post) {
  if (post && (post.accountIsAlt || (post.accountId && String(post.accountId) !== 'main'))) {
    return post.user || '';
  }
  return userProfile.name || '';
}
function insIdentityBlock() {
  const acc = currentInsAccount();
  if (activeInsAltId) {
    const s = String(acc.setting || acc.bio || '').trim();
    return '【用户的小号身份】账号名「' + (acc.name || '') + '」' + (s ? ('，人设：' + s.slice(0, 600)) : '') + '。这是用户的马甲，不是大号「' + userProfile.name + '」；不要把 TA 当成大号本人，也不要提大号的名字、称呼或与大号的共同经历。';
  }
  return userPersonaBlock();
}
function insAltByName(n) {
  return insAltAccounts.find(a => a && normName(a.name) === normName(n)) || null;
}
function insCharNetName(name) {
  try { if (window.NanoCharPrefs) { const gn = NanoCharPrefs.nicknameGet(name); if (gn) return gn; } } catch (e) {}
  const p = charInsProfiles[name];
  return (p && p.nickname) ? p.nickname : name;
}
function insDisplayName(name) {
  const c = currentUserChars.find(function (x) { return x && normName(x.name) === normName(name); });
  return c ? insCharNetName(c.name) : name;
}
function insCharBio(name, setting) {
  const p = charInsProfiles[name];
  if (p && p.bio) return p.bio;
  return shortSignature(setting || '') || '这个人很神秘。';
}
function insCharHandle(name) {
  const p = charInsProfiles[name];
  if (p && p.handle) return p.handle;
  return '@' + String(name || '').toLowerCase().replace(/\s+/g, '');
}
function settleInsCharProfileTags(text, charName) {
  let out = String(text || '');
  let changed = false;
  out = out.replace(/\[(?:INS昵称|ins昵称|网名)\s*[:：]\s*([^\]\n]{1,20})\]/gi, function (_, v) {
    charInsProfiles[charName] = Object.assign({}, charInsProfiles[charName] || {}, { nickname: String(v || '').trim() });
    try { if (window.NanoCharPrefs) NanoCharPrefs.nicknameSet(charName, String(v || '').trim()); } catch (e) {}
    changed = true;
    return '';
  });
  out = out.replace(/\[(?:INSID|INS账号|ins号|INS号)\s*[:：]\s*([^\]\n]{1,30})\]/gi, function (_, v) {
    let h = String(v || '').trim();
    if (h && h.charAt(0) !== '@') h = '@' + h;
    charInsProfiles[charName] = Object.assign({}, charInsProfiles[charName] || {}, { handle: h });
    changed = true;
    return '';
  });
  out = out.replace(/\[(?:INS签名|ins签名|个签|签名)\s*[:：]\s*([^\]\n]{1,60})\]/gi, function (_, v) {
    charInsProfiles[charName] = Object.assign({}, charInsProfiles[charName] || {}, { bio: String(v || '').trim() });
    changed = true;
    return '';
  });
  if (changed) {
    try { saveInsChatState(); } catch (e) {}
    try { if (charProfileName === charName) renderCharProfileView(); } catch (e) {}
  }
  return out.trim();
}
function editInsCharProfile(name) {
  const p = charInsProfiles[name] || {};
  const nn = window.prompt('TA 在 INS 的网名', p.nickname || name);
  if (nn === null) return;
  const hd = window.prompt('TA 在 INS 的 ID（@...）', p.handle || ('@' + String(name || '').toLowerCase().replace(/\s+/g, '')));
  if (hd === null) return;
  const bio = window.prompt('TA 在 INS 的个性签名', p.bio || '');
  if (bio === null) return;
  let handle = String(hd || '').trim();
  if (handle && handle.charAt(0) !== '@') handle = '@' + handle;
  charInsProfiles[name] = Object.assign({}, p, {
    nickname: String(nn || '').trim() || name,
    handle: handle,
    bio: String(bio || '').trim()
  });
  try { if (window.NanoCharPrefs) NanoCharPrefs.nicknameSet(name, String(nn || '').trim()); } catch (e) {}
  saveInsChatState();
  if (charProfileName === name) renderCharProfileView();
  showToast('TA 的 INS 资料已更新');
}

let currentUserChars = [];
let charAvatarMap = {};

let posts = [];
let savedPosts = [];
let currentPost = null, replyTarget = null, replyTargetReply = null;
let currentChatUser = null;
let menuPostId = null;
let dmActiveTab = 'friends';
let profileTab = 'posts';
let pendingAvatarColor = 'me';
let pendingAvatarImage = null;
let tagsImage = [];
let tagsText = [];
let publishMedia = [];
let detailFrom = 'home';
let currentTag = '';
let recommendTags = ['设计灵感', '摄影', '生活碎片', '极简空间', '咖啡时间', '旅行记录'];
let sharePostId = null;
let shareTab = 'chat';
let charProfileName = '';
let charProfileFrom = 'home';
let tagDescriptions = {};
let currentTagDesc = '';
let tagManageMode = false;
let insImageSettings = { enabled: false, chars: [], npc: false, stranger: false, round: 0 };
let insBusy = { forum: false, tag: false, comments: false, dm: false };
// 只在当前页面内存里保存「本次/最近生成过的随机 NPC」，不落 localStorage，不当固定库用。
const transientNpcs = [];
let insBackground = false;
let followedUsers = [];
const IMG_SETTINGS_KEY = 'nano_ins_image_settings';

function loadImageSettings() {
  try {
    const raw = localStorage.getItem(IMG_SETTINGS_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (d && typeof d === 'object') {
        insImageSettings = {
          enabled: !!d.enabled,
          chars: Array.isArray(d.chars) ? d.chars.slice() : [],
          npc: !!d.npc,
          stranger: !!d.stranger,
          round: typeof d.round === 'number' ? d.round : 0
        };
      }
    }
  } catch (e) {}
}
function saveImageSettings() {
  try { localStorage.setItem(IMG_SETTINGS_KEY, JSON.stringify(insImageSettings)); } catch (e) {}
}
// 只有开启「允许生图」的角色才能在任何 App 里生图（Ins / 朋友圈 / 日程 / 旅途等）。
function charAllowsImage(id) {
  try {
    const raw = localStorage.getItem('chat_setting_allowImage_' + String(id || ''));
    if (raw === null) return false;
    let v = raw;
    try { v = JSON.parse(raw); } catch (e) {}
    return v === true || v === 1 || v === 'true' || v === '1';
  } catch (e) { return false; }
}

const TAG_DESC_KEY = 'nano_ins_tag_descriptions';
const RECOMMEND_TAGS_KEY = 'nano_ins_recommend_tags';
function loadTagDescriptions() {
  try {
    const raw = localStorage.getItem(TAG_DESC_KEY);
    if (raw) { const d = JSON.parse(raw); if (d && typeof d === 'object') tagDescriptions = d; }
  } catch (e) {}
}
function saveTagDescriptions() {
  try { localStorage.setItem(TAG_DESC_KEY, JSON.stringify(tagDescriptions || {})); } catch (e) {}
}
function getTagDesc(tag) { return (tag && tagDescriptions[tag]) || ''; }
function loadRecommendTags() {
  try {
    const raw = localStorage.getItem(RECOMMEND_TAGS_KEY);
    if (raw) { const a = JSON.parse(raw); if (Array.isArray(a) && a.length) recommendTags = a; }
  } catch (e) {}
}
function saveRecommendTags() {
  try { localStorage.setItem(RECOMMEND_TAGS_KEY, JSON.stringify(recommendTags || [])); } catch (e) {}
}

const AVATAR_COLORS = ['c1', 'c2', 'c3', 'c4', 'c5'];
const COLOR_OPTIONS = [
  { key: 'me', style: 'linear-gradient(135deg,#f09433,#e6683c,#dc2743,#cc2366,#bc1888)' },
  { key: 'c1', style: 'linear-gradient(135deg,#f8b04d,#ef476f)' },
  { key: 'c2', style: 'linear-gradient(135deg,#3897f0,#a343d4)' },
  { key: 'c3', style: 'linear-gradient(135deg,#27ae60,#3897f0)' },
  { key: 'c4', style: 'linear-gradient(135deg,#e74c3c,#f8b04d)' },
  { key: 'c5', style: 'linear-gradient(135deg,#a343d4,#e1306c)' }
];

// 把较长的“人设”压成一句短短的个性签名
function shortSignature(s) {
  const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const first = t.split(/[。！？!?\n；;]/)[0].trim() || t;
  return first.length > 26 ? first.slice(0, 26) + '…' : first;
}

// 文字图：正方形白底黑字（帖子图片默认用这种，而不是无意义的渐变图）
function makeTextImage(text) {
  const raw = String(text == null ? '' : text).replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim() || '记录';
  const lines = [];
  let cur = '', w = 0;
  const maxUnits = 9;
  for (const ch of raw.slice(0, 80)) {
    const u = /[\x00-\xff]/.test(ch) ? 0.55 : 1;
    if (cur && w + u > maxUnits) { lines.push(cur); cur = ''; w = 0; }
    cur += ch; w += u;
    if (lines.length >= 6) break;
  }
  if (cur && lines.length < 6) lines.push(cur);
  const n = lines.length || 1;
  const fs = n <= 2 ? 58 : n <= 3 ? 50 : n <= 4 ? 42 : 34;
  const lh = fs * 1.4;
  const startY = 300 - ((n - 1) * lh) / 2 + fs * 0.35;
  let texts = '';
  lines.forEach((ln, i) => {
    texts += '<text x="300" y="' + (startY + i * lh).toFixed(1) + '" text-anchor="middle" ' +
      'font-family="Georgia,\'Songti SC\',\'SimSun\',serif" font-size="' + fs + '" fill="#111">' +
      escapeHtml(ln) + '</text>';
  });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600">' +
    '<rect width="600" height="600" fill="#ffffff"/>' +
    '<rect x="22" y="22" width="556" height="556" fill="none" stroke="#ececec" stroke-width="2"/>' +
    texts + '</svg>';
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

// 图片加载失败（如生图临时链接过期）时，退化成白底黑字文字图，避免帖子图片“消失”
function insImgFallback(el) {
  try {
    el.onerror = null;
    el.src = makeTextImage(el.getAttribute('data-fb') || '记录');
  } catch (e) {}
}
window.insImgFallback = insImgFallback;

// ==================== 生图（按设置随机生成真实照片） ====================
function buildPostImagePrompt(post) {
  const t = ((post && post.title) || '') + ' ' + ((post && post.body) || '');
  return '为一条社交媒体帖子配图。帖子内容：' + t.slice(0, 160) +
    '。画面必须和帖子写的是同一件事、同一个瞬间：帖子里的地点、动作、食物、物品和氛围都要在照片里看得到，图和字能互相解释，不要配一张和帖子无关的图。' +
    '人物规则：照片里出现谁由帖子内容和角色设定决定；帖子写到和恋人/对象/朋友一起、且两人真的在同一个地方时，可以把对方自然放进画面（手、背影、侧脸、衣角、同款食物、并排的影子），也可以专门拍对方一个人的日常（做饭、看书、睡觉的侧影或背影），像真实的日常随手拍，不用每次都拍双人正脸；帖子没提到用户、或角色与用户异地/异国/隔着屏幕时，不要画用户同框。可以只画角色一人，也可以画角色和其他人。' +
    '要求：真实感强的照片风格，构图自然，光影舒服，不要文字、不要水印。';
}

async function generateInsImage(prompt, opts) {
  const cfg = await apiGet('nano_api_config');
  const imgUrl = cfg && (cfg.imgUrl || '').trim();
  const imgKey = cfg && (cfg.imgKey || '').trim();
  const imgModel = cfg && (cfg.imgModel || '').trim();
  const imgSize = (cfg && cfg.imgSize) || '1024x1024';
  if (!imgUrl || !imgKey || !imgModel) throw new Error('未配置生图 API');
  let base = imgUrl.replace(/\/+$/, '');
  if (/\/images\/generations$/i.test(base)) base = base.replace(/\/images\/generations$/i, '');
  if (!/\/v\d+$/i.test(base) && !/\/chat\/completions$/i.test(base)) base += '/v1';
  base = base.replace(/\/+$/, '');
  const endpoint = base + '/images/generations';
  const editsEndpoint = base + '/images/edits';

  // ===== 锁脸参考 + 人种护栏（角色设了锁脸就走图生图）=====
  let faceRef = '';
  let subject = '';
  if (opts && opts.charId) {
    try {
      if (window.NanoFaceRef && NanoFaceRef.get) faceRef = await NanoFaceRef.get(opts.charId);
      else {
        const raw = localStorage.getItem('chat_setting_faceRef_' + opts.charId);
        if (raw) { try { faceRef = JSON.parse(raw); } catch (e) { faceRef = raw; } }
      }
    } catch (e) {}
  }
  if (opts && opts.char) {
    const ch = opts.char;
    const bits = [];
    const nat = String(ch.nationality || '').trim();
    const sex = String(ch.gender || '').trim();
    if (nat && nat !== '未知' && nat !== '未设定') bits.push('国籍/人种：' + nat);
    if (sex && sex !== '未知') bits.push('性别：' + sex);
    if (bits.length) subject = '画面主角是「' + (ch.name || '角色') + '」（' + bits.join('，') + '）。必须严格按此国籍/人种与性别特征绘制，禁止画成其他国籍或西方人。';
  }

  // 单人 / 双人 / 多人锁脸统一走 NanoFaceLock：只锁五官，不锁姿势与服装。
  let faceRefs = faceRef ? [faceRef] : [];
  let faceNote = '';
  if (opts && opts.charId && window.NanoFaceLock && NanoFaceLock.build) {
    try {
      const lock = await NanoFaceLock.build(opts.charId, prompt, {
        charName: (opts.char && opts.char.name) || '',
        char: opts.char || null,
        maxRefs: 4
      });
      if (lock.faceRef) faceRef = lock.faceRef;
      faceRefs = (lock.refs && lock.refs.length) ? lock.refs : faceRefs;
      faceNote = lock.note || '';
      if (lock.appearance) faceNote += (faceNote ? '\n' : '') + lock.appearance;
    } catch (e) {}
  }

  let pos = '', neg = '';
  try {
    const pr = await apiGet('nano_api_prompts');
    if (pr) {
      if (Array.isArray(pr.positive)) pos = pr.positive.filter(Boolean).join('，');
      else if (typeof pr.positive === 'string') pos = pr.positive.trim();
      if (Array.isArray(pr.negative)) neg = pr.negative.filter(Boolean).join('，');
      else if (typeof pr.negative === 'string') neg = pr.negative.trim();
    }
  } catch (e) {}

  // 有锁脸参考优先走图生图 /images/edits（multipart），失败再退回文生图
  const dataRefs = (faceRefs || []).filter(function (x) { return String(x).indexOf('data:') === 0; });
  if (dataRefs.length) {
    try {
      const ffd = new FormData();
      ffd.append('model', imgModel);
      ffd.append('prompt', [pos, prompt, subject, faceNote].filter(Boolean).join('，'));
      ffd.append('n', '1');
      ffd.append('size', imgSize);
      dataRefs.forEach(function (ref, idx) {
        const fc = ref.indexOf(',');
        const fbin = atob(ref.slice(fc + 1));
        const fu8 = new Uint8Array(fbin.length);
        for (let fi = 0; fi < fbin.length; fi++) fu8[fi] = fbin.charCodeAt(fi);
        const fmime = (ref.slice(5, fc).split(';')[0]) || 'image/png';
        ffd.append('image', new Blob([fu8], { type: fmime }), 'reference-' + (idx + 1) + '.png');
      });
      const fr = await fetch(editsEndpoint, {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + imgKey },
        body: ffd
      });
      if (fr.ok) {
        const fd = await fr.json();
        const fit = fd && fd.data && fd.data[0];
        if (fit && fit.b64_json) return await shrinkDataURL('data:image/png;base64,' + fit.b64_json);
        if (fit && fit.url) {
          try { return await shrinkDataURL(await urlToDataURL(fit.url)); } catch (e) { return fit.url; }
        }
      }
    } catch (e) { console.warn('[INS生图] 锁脸图生图失败，改用普通生图:', e && e.message); }
  }

  const full = (pos ? pos + '，' : '') + (subject ? subject + '，' : '') + prompt + (faceNote ? ('\n' + faceNote) : '');
  const body = { model: imgModel, prompt: full, n: 1, size: imgSize };
  if (neg) body.negative_prompt = neg;
  const refPayload = faceRefs.filter(Boolean);
  if (refPayload.length) {
    const singleRef = faceRef || refPayload[0];
    body.image = singleRef;
    body.reference_image = refPayload.slice();
    body.input_reference_image = refPayload.slice();
    body.reference_images = refPayload.slice();
    body.ref_image = singleRef;
  }
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + imgKey },
    body: JSON.stringify(body)
  });
  if (!resp.ok) throw new Error('HTTP ' + resp.status);
  const data = await resp.json();
  const item = data && data.data && data.data[0];
  if (item && item.b64_json) return await shrinkDataURL('data:image/png;base64,' + item.b64_json);
  if (item && item.url) {
    // 很多生图接口返回的是会过期的临时 URL，这里转成 dataURL 存下来，避免重开后图片失效
    try { return await shrinkDataURL(await urlToDataURL(item.url)); }
    catch (e) { return item.url; }
  }
  throw new Error('生图接口未返回图片');
}

async function urlToDataURL(url) {
  // 直连被 CORS 拦下时走公共图片代理；生图临时 URL 过期前必须落成本地 dataURL。
  if (window.NanoImageCache) {
    try {
      const cached = await NanoImageCache.toDataUrl(url);
      if (cached) return cached;
    } catch (e) {}
  }
  const resp = await fetch(url, { mode: 'cors' });
  if (!resp.ok) throw new Error('HTTP ' + resp.status);
  const blob = await resp.blob();
  return await new Promise(function (resolve, reject) {
    const fr = new FileReader();
    fr.onload = function () { resolve(String(fr.result)); };
    fr.onerror = function () { reject(fr.error); };
    fr.readAsDataURL(blob);
  });
}

// 压缩图片体积，保证能塞进本地存储且加载更快
function shrinkDataURL(dataURL, maxSize, quality) {
  return new Promise(function (resolve) {
    try {
      if (!dataURL || dataURL.indexOf('data:image/') !== 0 || dataURL.indexOf('data:image/svg') === 0) return resolve(dataURL);
      if (dataURL.length < 120000) return resolve(dataURL);
      const img = new Image();
      img.onload = function () {
        try {
          let w = img.width, h = img.height;
          const scale = Math.min(1, (maxSize || 1024) / Math.max(w, h));
          w = Math.max(1, Math.round(w * scale));
          h = Math.max(1, Math.round(h * scale));
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          c.getContext('2d').drawImage(img, 0, 0, w, h);
          resolve(c.toDataURL('image/jpeg', quality || 0.82));
        } catch (e) { resolve(dataURL); }
      };
      img.onerror = function () { resolve(dataURL); };
      img.src = dataURL;
    } catch (e) { resolve(dataURL); }
  });
}

// 按设置给生成的帖子随机配真实图片
async function maybeGeneratePostImages(made) {
  loadImageSettings();
  if (!insImageSettings.enabled || !made || !made.length) return;
  // 每 3 轮生成一次图片（不是每轮都生图）
  insImageSettings.round = (typeof insImageSettings.round === 'number' ? insImageSettings.round : 0) + 1;
  saveImageSettings();
  if (insImageSettings.round % 3 !== 0) return;
  const charIds = insImageSettings.chars || [];
  const enabledChars = {};
  getSelectableChars().forEach(c => {
    if (!c) return;
    const cid = String(c.id || c.name);
    if (charIds.indexOf(cid) > -1 && charAllowsImage(cid)) enabledChars[normName(c.name)] = 1;
  });
  const strangerNames = {};
  strangerRosterList().forEach(s => { strangerNames[normName(s.name)] = 1; });
  // 一次刷新最多生成 1 张人物图：只挑 1 个候选，并且只调用一次生图 API
  let target = null;
  for (const p of made) {
    if (p && p.albumId) continue;
    const key = normName(p.user);
    let prob = 0;
    if (enabledChars[key]) prob = 0.6;
    else if (strangerNames[key]) prob = insImageSettings.stranger ? 0.3 : 0;
    else prob = insImageSettings.npc ? 0.22 : 0;
    if (prob > 0 && Math.random() <= prob) { target = p; break; }
  }
  if (!target) return;
  let firstErr = '';
  try {
    const authorChar = getSelectableChars().find(c => c && normName(c.name) === normName(target.user));
    const genOpts = authorChar ? { charId: String(authorChar.id || authorChar.name), char: authorChar } : null;
    const url = await generateInsImage(buildPostImagePrompt(target), genOpts);
    if (url) {
      target.image = url; target.genPrompt = target.title || target.body || '';
      try { if (window.NanoGallery) window.NanoGallery.add({ url: url, source: 'Ins', charName: target.user || '', prompt: target.genPrompt, generated: true }); } catch (e) {}
    }
  } catch (e) {
    firstErr = (e && e.message ? e.message : String(e));
  }
  if (firstErr) showError('生图失败', '生图设置已开启，但调用生图接口出错：\n' + firstErr);
}

// ==================== 工具 ====================
function letterOf(name) { return (name || '?').trim().charAt(0).toUpperCase(); }

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function formatCommentText(text) {
  return escapeHtml(text).replace(/^((?:回复|@)\s*[^：:\s]{1,20}\s*[：:])/, '<span class="reply-mention">$1</span>');
}

// 顶栏下方的好友栏：展示好友（角色）的头像 + 名字
function renderStories() {
  const wrap = document.querySelector('#home .stories');
  if (!wrap) return;
  const chars = (currentUserChars && currentUserChars.length) ? currentUserChars : [];
  let html = '<div class="story my-story" onclick="go(\'profile\')"><div class="avatar-ring">' +
    '<div class="letter-avatar me" id="storyAvatar" style="width:60px;height:60px;font-size:24px">你</div>' +
    '</div><span>你的动态</span><i class="plus">+</i></div>';
  chars.slice(0, 12).forEach(function (c, i) {
    const name = c.name || '好友';
    const av = charAvatarMap[name] || ((c.avatar && String(c.avatar).length > 20) ? c.avatar : '');
    const cls = 'c' + ((i % 5) + 1);
    const style = 'width:60px;height:60px;font-size:24px';
    const inner = av
      ? '<div class="letter-avatar ' + cls + '" style="' + style + ';background-image:url(\'' +
          String(av).replace(/'/g, '%27') + '\');background-size:cover;background-position:center;color:transparent">' +
          escapeHtml(letterOf(name)) + '</div>'
      : '<div class="letter-avatar ' + cls + '" style="' + style + '">' + escapeHtml(letterOf(name)) + '</div>';
    html += '<div class="story story-person" data-profile="' + escapeHtml(name) + '"><div class="avatar-ring">' + inner + '</div><span>' + escapeHtml(name) + '</span></div>';
  });
  wrap.innerHTML = html;
}

function colorFor(name) {
  if (name === userProfile.name) return userProfile.avatarColor || 'me';
  let h = 0; const s = name || '';
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

function colorBg(name) {
  const colors = {
    c1: 'linear-gradient(135deg,#f8b04d,#ef476f)',
    c2: 'linear-gradient(135deg,#3897f0,#a343d4)',
    c3: 'linear-gradient(135deg,#27ae60,#3897f0)',
    c4: 'linear-gradient(135deg,#e74c3c,#f8b04d)',
    c5: 'linear-gradient(135deg,#a343d4,#e1306c)',
    me: 'linear-gradient(135deg,#f09433,#e6683c,#dc2743,#cc2366,#bc1888)'
  };
  return colors[colorFor(name)] || colors.c2;
}

// ==================== 顶栏 ====================
function updateTopbar(pageId) {
  const brand = document.getElementById('topBrand');
  const actionBtns = document.getElementById('topActions').querySelectorAll('button');
  actionBtns.forEach(b => b.style.display = 'flex');
  const map = { home: 'Forum', search: 'Search', activity: 'Activity' };
  brand.textContent = map[pageId] || 'Forum';
  if (pageId !== 'home') actionBtns.forEach(b => b.style.display = 'none');
  if (pageId === 'activity') actionBtns[1].style.display = 'flex';
}

function openHome() { go('home'); }

// 点击 Forum / 返回：回到 App 的「发现」页（discover.html），与朋友圈返回一致
function backToDiscover() {
  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'backToDiscover' }, '*');
      return;
    }
  } catch (e) {}
  window.location.href='../index.html';
}

function goBack() {
  const active = document.querySelector('.page.active');
  if (!active) return;
  const id = active.id;
  if (id === 'detail') { detailBack(); return; }
  if (id === 'publish') { openHome(); return; }
  if (id === 'chat') { go('dm'); return; }
  if (id === 'tagResult') { go('search'); return; }
  if (id === 'charProfile') { charProfileBack(); return; }
  if (id === 'dm' || id === 'profile' || id === 'activity' || id === 'search') { openHome(); return; }
  if (id === 'home') { backToDiscover(); return; }
}

function detailBack() {
  if (detailFrom === 'profile') go('profile');
  else if (detailFrom === 'tag') go('tagResult');
  else if (detailFrom === 'charProfile') { renderCharProfileView(); go('charProfile'); }
  else go('home');
}

// 右滑返回：交给页面自己按内部层级退回（详情→来源、私信→私信列表、根页→发现页）
window.__nanoInternalBack = function () {
  const active = document.querySelector('.page.active');
  if (!active) return false;
  goBack();
  return true;
};

// ==================== 头像 HTML ====================
function avatarHTML(name, sizeClass, extraStyle, linkable) {
  const alt = insAltByName(name);
  const isMe = !!alt || name === userProfile.name;
  const colorKey = alt ? (alt.avatarColor || 'me') : (isMe ? (userProfile.avatarColor || 'me') : colorFor(name));
  const cls = 'letter-avatar ' + colorKey + ' ' + (sizeClass || '') + (linkable ? ' avatar-link' : '');
  const style = extraStyle || '';
  const linkAttr = linkable ? ` data-profile="${escapeHtml(name)}"` : '';
  const meImg = alt ? alt.avatarImage : (isMe ? userProfile.avatarImage : '');

  if (meImg) {
    return `<div class="${cls}"${linkAttr} style="background-image:url('${meImg}');background-size:cover;background-position:center;color:transparent;${style}">${letterOf(name)}</div>`;
  }
  if (!isMe && charAvatarMap[name]) {
    return `<div class="${cls}"${linkAttr} style="background-image:url('${charAvatarMap[name]}');background-size:cover;background-position:center;color:transparent;${style}">${letterOf(name)}</div>`;
  }
  return `<div class="${cls}"${linkAttr} style="${style}">${letterOf(name)}</div>`;
}

// ==================== 帖子渲染 ====================
function renderTagsHTML(tags) {
  if (!tags || !tags.length) return '';
  return `<div class="post-tags">${tags.map(t => `<span class="tag-chip-sm" onclick="event.stopPropagation();openTagResult('${t}')">#${t}</span>`).join('')}</div>`;
}

function likesLineHTML(p) {
  const count = Number(p && p.likes) || 0;
  const names = Array.isArray(p && p.likedBy) ? p.likedBy.filter(Boolean).slice(0, 4) : [];
  if (names.length) return '<div class="likes">' + names.map(escapeHtml).join('、') + ' 等 ' + count.toLocaleString() + ' 个赞</div>';
  return '<div class="likes">' + (count ? (count.toLocaleString() + ' 个赞') : '还没有赞') + '</div>';
}

function normalizePostMedia(p) {
  const out = [];
  const list = Array.isArray(p && p.images) ? p.images : [];
  list.forEach(function (m) {
    if (!m) return;
    if (typeof m === 'string') out.push({ kind: 'image', url: m });
    else if (m.url || m.videoUrl) out.push({
      kind: (m.kind === 'live' || m.kind === 'video') ? m.kind : 'image',
      url: String(m.url || ''),
      videoUrl: String(m.videoUrl || ''),
      duration: Number(m.duration) || 0,
      textImage: !!m.textImage
    });
  });
  if (!out.length && p && p.image) out.push({ kind: 'image', url: p.image });
  return out;
}
function mediaBadge(m) {
  if (m.kind === 'live') return '<span class="pm-badge live">LIVE</span>';
  if (m.kind === 'video') return '<span class="pm-badge">视频</span>';
  if (m.textImage) return '<span class="pm-badge">文字图</span>';
  return '';
}
function postMediaHTML(p, media) {
  const list = media || normalizePostMedia(p);
  if (!list.length) return '';
  const cells = list.map(function (m, i) {
    const isVid = (m.kind === 'live' || m.kind === 'video') && !!m.videoUrl;
    if (isVid) {
      const live = m.kind === 'live';
      const videoHtml = '<video src="' + String(m.videoUrl || '').replace(/"/g, '&quot;') + '"'
        + (m.url ? (' poster="' + String(m.url).replace(/"/g, '&quot;') + '"') : '')
        + ' playsinline webkit-playsinline'
        + (live ? ' muted loop autoplay preload="auto"' : ' controls preload="metadata"')
        + ' onclick="event.stopPropagation()"></video>';
      return '<div class="post-media-cell' + (live ? ' is-live' : '') + '" onclick="event.stopPropagation();openInsImageViewer(' + p.id + ',' + i + ')">'
        + videoHtml + mediaBadge(m) + '</div>';
    }
    const thumb = m.url || '';
    return '<div class="post-media-cell" onclick="event.stopPropagation();openInsImageViewer(' + p.id + ',' + i + ')">'
      + '<img src="' + String(thumb || '').replace(/"/g, '&quot;') + '" alt="" onerror="insImgFallback(this)">'
      + mediaBadge(m)
      + '</div>';
  }).join('');
  return '<div class="post-media-grid' + (list.length === 1 ? ' single' : '') + '">' + cells + '</div>';
}
function pollHTML(p) {
  if (!p || !p.poll || !Array.isArray(p.poll.options) || !p.poll.options.length) return '';
  const total = p.poll.options.reduce(function (n, o) { return n + (Array.isArray(o.votes) ? o.votes.length : 0); }, 0);
  const me = normName(insMeName());
  const rows = p.poll.options.map(function (o, i) {
    const count = Array.isArray(o.votes) ? o.votes.length : 0;
    const pct = total ? Math.round(count * 100 / total) : 0;
    const voted = Array.isArray(o.votes) && o.votes.some(function (n) { return normName(n) === me; });
    return '<button class="poll-option' + (voted ? ' voted' : '') + '" onclick="event.stopPropagation();pollVote(' + p.id + ',' + i + ')">'
      + '<span class="poll-fill" style="width:' + pct + '%"></span>'
      + '<span class="poll-text">' + escapeHtml(o.text || '') + (voted ? ' ✓' : '') + '</span>'
      + '<span class="poll-count">' + count + ' · ' + pct + '%</span></button>';
  }).join('');
  return '<div class="post-poll" onclick="event.stopPropagation()">'
    + '<div class="poll-question">投票：' + escapeHtml(p.poll.question || '') + '</div>'
    + rows + '<div class="poll-total">' + total + ' 人参与</div></div>';
}
function chainHTML(p) {
  if (!p || !p.chain || !p.chain.title) return '';
  const entries = Array.isArray(p.chain.entries) ? p.chain.entries : [];
  const me = normName(insMeName());
  const joined = entries.some(function (e) { return normName(e.name) === me; });
  const rows = entries.length
    ? entries.map(function (e, i) { return '<li><b>' + escapeHtml(e.name) + '</b>' + (e.text ? ('：' + escapeHtml(e.text)) : '') + '</li>'; }).join('')
    : '<li class="chain-empty">还没有人接龙</li>';
  return '<div class="post-chain" onclick="event.stopPropagation()">'
    + '<div class="chain-title">接龙：' + escapeHtml(p.chain.title) + '</div>'
    + '<ol>' + rows + '</ol>'
    + '<button class="chain-join' + (joined ? ' joined' : '') + '" onclick="chainJoin(' + p.id + ')"' + (joined ? ' disabled' : '') + '>'
    + (joined ? '已接龙' : '我要接龙') + '</button></div>';
}
function postExtrasHTML(p) { return pollHTML(p) + chainHTML(p); }

function pollVote(postId, index) {
  const p = posts.find(function (x) { return String(x.id) === String(postId); });
  if (!p || !p.poll || !p.poll.options[index]) return;
  const me = userProfile.name;
  const mk = normName(me);
  const was = (p.poll.options[index].votes || []).some(function (n) { return normName(n) === mk; });
  p.poll.options.forEach(function (o) {
    if (!Array.isArray(o.votes)) o.votes = [];
    o.votes = o.votes.filter(function (n) { return normName(n) !== mk; });
  });
  if (!was) p.poll.options[index].votes.push(me);
  saveInsChatState();
  renderFeed();
  if (currentPost && String(currentPost.id) === String(p.id)) renderDetail();
  showToast(was ? '已取消投票' : '投票成功');
}
function chainJoin(postId) {
  const p = posts.find(function (x) { return String(x.id) === String(postId); });
  if (!p || !p.chain) return;
  if (!Array.isArray(p.chain.entries)) p.chain.entries = [];
  const me = userProfile.name;
  if (p.chain.entries.some(function (e) { return normName(e.name) === normName(me); })) { showToast('你已经接龙了'); return; }
  let text = '';
  try { text = window.prompt('接龙内容（可留空）', '我参与') || ''; } catch (e) {}
  p.chain.entries.push({ name: me, text: text, at: Date.now() });
  saveInsChatState();
  renderFeed();
  if (currentPost && String(currentPost.id) === String(p.id)) renderDetail();
  showToast('已接龙');
}

function postInnerHTML(p) {
  const __media = normalizePostMedia(p);
  if (__media.length) {
    return `
      ${postMediaHTML(p, __media)}
      ${p.title ? `<div class="post-img-title">${p.title}</div>` : ''}
      <div class="post-body">
        <div class="actions">
          <button onclick="toggleLike(this)"><svg class="icon action-icon" viewBox="0 0 24 24"><path d="M20.8 8.8c0 5.5-8.8 10.2-8.8 10.2S3.2 14.3 3.2 8.8A4.8 4.8 0 0 1 12 6.1a4.8 4.8 0 0 1 8.8 2.7Z"/></svg></button>
          <button onclick="openDetail(${p.id},'home')"><svg class="icon action-icon" viewBox="0 0 24 24"><path d="M20 11.5a7.7 7.7 0 0 1-8 7.5 8.7 8.7 0 0 1-3.4-.7L4 20l1.3-4.1A7.2 7.2 0 0 1 4 11.5 7.7 7.7 0 0 1 12 4a7.7 7.7 0 0 1 8 7.5Z"/></svg></button>
          <button onclick="openShare(${p.id})"><svg class="icon action-icon" viewBox="0 0 24 24"><path d="m21 3-7.2 18-3.5-7.3L3 10.2z"/><path d="M21 3 10.3 13.7"/></svg></button>
          <button class="right" onclick="savePost(this,${p.id})"><svg class="icon action-icon ${savedPosts.includes(p.id) ? 'fill' : ''}" viewBox="0 0 24 24"><path d="M6 4h12v17l-6-3.5L6 21z"/></svg></button>
        </div>
        ${likesLineHTML(p)}
        ${p.body ? `<div class="caption"><b>${escapeHtml(insDisplayName(p.user))}</b> ${p.body}</div>` : ''}
        ${renderTagsHTML(p.tags)}
        ${postExtrasHTML(p)}
        <div class="comments" onclick="openDetail(${p.id},'home')">查看全部 ${p.comments.length} 条评论</div>
        <div class="time">刚刚</div>
      </div>
    `;
  }
  return `
    <div class="post-text-block" onclick="openDetail(${p.id},'home')">
      ${p.title ? `<div class="post-text-title">${p.title}</div>` : ''}
      ${p.body ? `<div class="post-text-body">${p.body}</div>` : ''}
      ${renderTagsHTML(p.tags)}
      ${postExtrasHTML(p)}
    </div>
    <div class="post-body">
      <div class="actions">
        <button onclick="toggleLike(this)"><svg class="icon action-icon" viewBox="0 0 24 24"><path d="M20.8 8.8c0 5.5-8.8 10.2-8.8 10.2S3.2 14.3 3.2 8.8A4.8 4.8 0 0 1 12 6.1a4.8 4.8 0 0 1 8.8 2.7Z"/></svg></button>
        <button onclick="openDetail(${p.id},'home')"><svg class="icon action-icon" viewBox="0 0 24 24"><path d="M20 11.5a7.7 7.7 0 0 1-8 7.5 8.7 8.7 0 0 1-3.4-.7L4 20l1.3-4.1A7.2 7.2 0 0 1 4 11.5 7.7 7.7 0 0 1 12 4a7.7 7.7 0 0 1 8 7.5Z"/></svg></button>
        <button onclick="openShare(${p.id})"><svg class="icon action-icon" viewBox="0 0 24 24"><path d="m21 3-7.2 18-3.5-7.3L3 10.2z"/><path d="M21 3 10.3 13.7"/></svg></button>
        <button class="right" onclick="savePost(this,${p.id})"><svg class="icon action-icon ${savedPosts.includes(p.id) ? 'fill' : ''}" viewBox="0 0 24 24"><path d="M6 4h12v17l-6-3.5L6 21z"/></svg></button>
      </div>
      ${likesLineHTML(p)}
      <div class="comments" onclick="openDetail(${p.id},'home')">查看全部 ${p.comments.length} 条评论</div>
      <div class="time">刚刚</div>
    </div>
  `;
}

// ==================== 图片大图查看器 ====================
let insViewPostId = '';
let insViewPrompt = '';
let insViewMedia = [];
let insViewIndex = 0;
function insPostById(id) {
  return posts.find(function (p) { return p && String(p.id) === String(id); }) || null;
}
function insPromptForPost(p) {
  const saved = String((p && (p.genPrompt || p.imagePrompt)) || '').trim();
  return saved || buildPostImagePrompt(p || {});
}
function renderInsViewer() {
  const p = insPostById(insViewPostId);
  const viewer = document.getElementById('insImageViewer');
  const img = document.getElementById('insIvImg');
  const vid = document.getElementById('insIvVideo');
  if (!p || !viewer || !img || !vid || !insViewMedia.length) return;
  const m = insViewMedia[Math.max(0, Math.min(insViewIndex, insViewMedia.length - 1))] || insViewMedia[0];
  try { vid.pause(); vid.removeAttribute('src'); } catch (e) {}
  const isVideo = (m.kind === 'video' || m.kind === 'live') && !!m.videoUrl;
  if (isVideo) {
    const live = m.kind === 'live';
    img.hidden = true; vid.hidden = false;
    vid.playsInline = true;
    vid.setAttribute('playsinline', ''); vid.setAttribute('webkit-playsinline', '');
    if (live) {
      vid.muted = true; vid.loop = true; vid.autoplay = true; vid.controls = false;
      vid.setAttribute('muted', ''); vid.setAttribute('autoplay', ''); vid.setAttribute('loop', '');
    } else {
      vid.muted = false; vid.loop = false; vid.autoplay = false; vid.controls = true;
      vid.removeAttribute('muted'); vid.removeAttribute('autoplay'); vid.removeAttribute('loop');
    }
    vid.src = m.videoUrl;
    if (m.url) vid.poster = m.url;
    try { vid.load(); } catch (e) {}
    try { vid.play().catch(function () {}); } catch (e) {}
  } else {
    vid.hidden = true; img.hidden = false;
    img.src = m.url;
  }
  const count = document.getElementById('insIvCount');
  if (count) count.textContent = (insViewIndex + 1) + ' / ' + insViewMedia.length;
  const nav = document.getElementById('insIvNav');
  if (nav) nav.style.display = insViewMedia.length > 1 ? 'flex' : 'none';
  const generated = !!(p.genPrompt || (!p.images && p.image));
  const viewBtn = document.getElementById('insIvView');
  const rerollBtn = document.getElementById('insIvReroll');
  if (viewBtn) viewBtn.style.display = generated ? '' : 'none';
  if (rerollBtn) rerollBtn.style.display = generated ? '' : 'none';
  try { if (window.NanoSaveImage && m.url) window.NanoSaveImage.warm(m.url); } catch (e) {}
  insViewPrompt = insPromptForPost(p);
}
function openInsImageViewer(id, index) {
  const p = insPostById(id);
  if (!p) return;
  const media = normalizePostMedia(p);
  if (!media.length) return;
  const viewer = document.getElementById('insImageViewer');
  if (!viewer) return;
  insViewPostId = p.id;
  insViewMedia = media;
  insViewIndex = Math.max(0, Math.min(Number(index) || 0, media.length - 1));
  renderInsViewer();
  viewer.classList.add('show');
}
function insViewerStep(delta) {
  if (!insViewMedia.length) return;
  insViewIndex = (insViewIndex + delta + insViewMedia.length) % insViewMedia.length;
  renderInsViewer();
}
function closeInsImageViewer() {
  const viewer = document.getElementById('insImageViewer');
  const vid = document.getElementById('insIvVideo');
  if (vid) { try { vid.pause(); vid.removeAttribute('src'); } catch (e) {} }
  if (viewer) viewer.classList.remove('show');
  closeInsIvSheet();
}
function openInsIvSheet() {
  const p = insPostById(insViewPostId);
  if (!p) return;
  const ta = document.getElementById('insIvPromptInput');
  if (ta) ta.value = insPromptForPost(p);
  const sheet = document.getElementById('insIvSheet');
  if (sheet) sheet.classList.add('show');
  if (ta) setTimeout(function () { try { ta.focus(); } catch (e) {} }, 80);
}
function closeInsIvSheet() {
  const sheet = document.getElementById('insIvSheet');
  if (sheet) sheet.classList.remove('show');
}
async function rerollInsImage() {
  const p = insPostById(insViewPostId);
  if (!p) return;
  const ta = document.getElementById('insIvPromptInput');
  const prompt = String((ta && ta.value) || '').trim() || insPromptForPost(p);
  closeInsIvSheet();
  showLoading('正在重新生成图片…');
  try {
    const author = getSelectableChars().find(function (c) { return normName(c.name) === normName(p.user); });
    const opts = author ? { charId: String(author.id || author.name), char: author } : null;
    const url = await generateInsImage(prompt, opts);
    if (!url) throw new Error('生图接口没有返回图片');
    if (Array.isArray(p.images) && p.images.length) {
      const idx = Math.max(0, Math.min(insViewIndex, p.images.length - 1));
      const old = (typeof p.images[idx] === 'object' && p.images[idx]) ? p.images[idx] : {};
      p.images[idx] = Object.assign({}, old, { kind: 'image', url: url, videoUrl: '', textImage: false });
      p.image = (typeof p.images[0] === 'string') ? p.images[0] : (p.images[0] && p.images[0].url) || url;
      insViewMedia = normalizePostMedia(p);
    } else {
      p.image = url;
      insViewMedia = [{ kind: 'image', url: url }];
    }
    p.genPrompt = prompt;
    if (insViewMedia[insViewIndex]) insViewMedia[insViewIndex].url = url;
    renderInsViewer();
    insViewPrompt = prompt;
    saveInsChatState();
    try { renderFeed(); } catch (e) {}
    try { if (currentPost && String(currentPost.id) === String(p.id)) renderDetail(); } catch (e) {}
    showToast('已重新生成');
  } catch (e) {
    showError('生图失败', (e && e.message) ? e.message : String(e));
  } finally {
    hideLoading();
  }
}
async function downloadInsViewerImage() {
  const p = insPostById(insViewPostId);
  const m = insViewMedia[insViewIndex] || null;
  if (m && (m.kind === 'video' || m.kind === 'live') && m.videoUrl) {
    try {
      const a = document.createElement('a');
      a.href = m.videoUrl;
      a.download = 'ins-media-' + Date.now() + '.mp4';
      document.body.appendChild(a); a.click(); a.remove();
      showToast('已开始保存');
      return;
    } catch (e) {}
  }
  const src = (m && m.url) || (p && p.image);
  if (!src) return;
  // iOS：打开大图时已预热 File，这里同步调用系统分享半屏，不会跳全屏页退出 Nano。
  if (window.NanoSaveImage) {
    const name = 'ins-image-' + Date.now() + '.jpg';
    const ok = await window.NanoSaveImage.save(src, { name: name });
    if (ok) { showToast('已保存图片'); return; }
  }
  try {
    let blob = null;
    if (/^data:image\//i.test(src)) {
      const r = await fetch(src);
      blob = await r.blob();
    } else {
      const r = await fetch(src, { mode: 'cors', cache: 'no-store' });
      if (r.ok) blob = await r.blob();
    }
    if (blob && blob.size) {
      const type = blob.type || 'image/jpeg';
      const ext = (type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
      const file = new File([blob], 'ins-image-' + Date.now() + '.' + ext, { type: type });
      if (navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file] });
        return;
      }
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href; a.download = file.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { try { URL.revokeObjectURL(href); } catch (e) {} }, 4000);
      showToast('已保存图片');
      return;
    }
  } catch (e) {}
  try {
    // iOS 不再用 <a target=_blank> 兜底：会跳到全屏图片页，看起来像退出 Nano。
    if (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
      showToast('保存失败，请长按图片保存');
      return;
    }
    const a = document.createElement('a');
    a.href = src; a.download = 'ins-image.jpg'; a.target = '_blank'; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
  } catch (e) {
    showToast('保存失败');
  }
}
(function bindInsImageViewer() {
  const on = function (id, fn) {
    const el = document.getElementById(id);
    if (el) el.addEventListener('click', fn);
  };
  on('insIvClose', closeInsImageViewer);
  on('insIvView', openInsIvSheet);
  on('insIvReroll', openInsIvSheet);
  on('insIvDownload', downloadInsViewerImage);
  on('insIvPrev', function () { insViewerStep(-1); });
  on('insIvNext', function () { insViewerStep(1); });
  on('insIvSheetClose', closeInsIvSheet);
  on('insIvCancel', closeInsIvSheet);
  on('insIvGo', rerollInsImage);
  const viewer = document.getElementById('insImageViewer');
  if (viewer) viewer.addEventListener('click', function (e) { if (e.target === viewer) closeInsImageViewer(); });
  const sheet = document.getElementById('insIvSheet');
  if (sheet) sheet.addEventListener('click', function (e) { if (e.target === sheet) closeInsIvSheet(); });
})();

function renderFeed() {
  document.getElementById('feed').innerHTML = posts.map(p => `
    <article class="post" data-post-id="${p.id}">
      <div class="post-head">
        ${avatarHTML(p.user, '', '', true)}
        <div class="user-meta" onclick="openDetail(${p.id},'home')">
          <div class="username">${escapeHtml(insDisplayName(p.user))}</div>
          <div class="location">${p.location}</div>
        </div>
        <button class="more" onclick="event.stopPropagation();openMenu(${p.id})" aria-label="更多"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg></button>
      </div>
      ${postInnerHTML(p)}
    </article>
  `).join('');
}

function openDetail(id, from) {
  detailFrom = from || 'home';
  currentPost = posts.find(p => p.id === id) || posts[0];
  replyTarget = null; replyTargetReply = null;
  renderDetail();
  go('detail');
}

function renderDetail() {
  const p = currentPost;
  const input = document.getElementById('commentInput');
  const btn = document.getElementById('commentSendBtn');
  const cmEl = document.getElementById('commentAvatarLetter');
  const __acc = currentInsAccount();
  if (__acc.avatarImage) {
    cmEl.textContent = ''; cmEl.className = 'letter-avatar';
    cmEl.style.backgroundImage = `url('${__acc.avatarImage}')`;
    cmEl.style.backgroundSize = 'cover'; cmEl.style.backgroundPosition = 'center';
  } else {
    cmEl.textContent = letterOf(__acc.name || userProfile.name);
    cmEl.className = 'letter-avatar ' + (__acc.avatarColor || 'me');
    cmEl.style.backgroundImage = '';
  }
  if (replyTargetReply) { input.placeholder = '回复 ' + replyTargetReply.user + '…'; btn.textContent = '回复'; }
  else if (replyTarget) { input.placeholder = '回复 ' + replyTarget.user + '…'; btn.textContent = '回复'; }
  else { input.placeholder = '添加评论…'; btn.textContent = '发送'; }
  input.value = '';

  let commentsHTML = '';
  if (p.comments.length) {
    commentsHTML = p.comments.map(c => {
      let repliesHTML = '';
      if (c.replies && c.replies.length) {
        repliesHTML = `<div class="reply-list">${c.replies.map((r, ri) => `
          <div class="reply">
            ${avatarHTML(r.user, 'sm', '', true)}
            <div style="flex:1">
              <div class="comment-user">${escapeHtml(insDisplayName(r.user))}</div>
              <div class="comment-text">${formatCommentText(r.text)}</div>
              <div class="comment-meta"><span>刚刚</span><button class="reply-btn" onclick="setReplyToReply(${c.id},${ri})">回复</button></div>
            </div>
          </div>`).join('')}</div>`;
      }
      return `<div class="comment">
        ${avatarHTML(c.user, '', '', true)}
        <div class="comment-main">
          <div class="comment-user">${escapeHtml(insDisplayName(c.user))}</div>
          <div class="comment-text">${formatCommentText(c.text)}</div>
          <div class="comment-meta"><span>刚刚</span><button class="reply-btn" onclick="setReply(${c.id})">回复</button></div>
          ${repliesHTML}
        </div>
      </div>`;
    }).join('');
  } else {
    commentsHTML = '<div style="color:#999;font-size:13px;padding:25px 0;text-align:center">还没有评论</div>';
  }

  document.getElementById('detailContent').innerHTML = `
    <article class="detail-post">
      <div class="post-head">
        ${avatarHTML(p.user, '', '', true)}
        <div class="user-meta">
          <div class="username">${escapeHtml(insDisplayName(p.user))}</div>
          <div class="location">${p.location}</div>
        </div>
      </div>
      ${postInnerHTML(p)}
    </article>
    <div class="comments-head">
      <h3>评论</h3>
      <button class="comment-refresh" onclick="refreshComments()" title="刷新评论">
        <svg class="icon" viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v6h-6"/></svg>
      </button>
    </div>
    ${commentsHTML}
  `;
}

// ==================== 评论 ====================
function setReply(id) {
  replyTarget = currentPost.comments.find(c => c.id === id);
  replyTargetReply = null;
  renderDetail();
  document.getElementById('commentInput').focus();
}

function setReplyToReply(commentId, replyIndex) {
  const c = currentPost.comments.find(x => x.id === commentId);
  if (!c || !c.replies || !c.replies[replyIndex]) return;
  replyTarget = null;
  replyTargetReply = Object.assign({}, c.replies[replyIndex], { _commentId: commentId, _replyIndex: replyIndex });
  renderDetail();
  document.getElementById('commentInput').focus();
}

function sendComment() {
  const input = document.getElementById('commentInput');
  const text = input.value.trim();
  if (!text) { showToast('请输入内容'); return; }
  const meName = insMeName();
  if (replyTargetReply && replyTargetReply._commentId !== undefined) {
    const c = currentPost.comments.find(x => x.id === replyTargetReply._commentId);
    if (c && c.replies) c.replies.push({ user: meName, text: '回复 ' + replyTargetReply.user + '：' + text });
  } else if (replyTarget) {
    if (!replyTarget.replies) replyTarget.replies = [];
    replyTarget.replies.push({ user: meName, text: '回复 ' + replyTarget.user + '：' + text });
  } else {
    currentPost.comments.push({ id: Date.now(), user: meName, text: text, replies: [] });
  }
  replyTarget = null; replyTargetReply = null;
  saveInsChatState();
  renderDetail(); renderFeed(); showToast('已发送');
}

try{ if(window.NanoRefresh) window.NanoRefresh.define({ id:'ins', name:'Instagram', url:'ins.html', title:'Instagram' }); }catch(e){}
async function refreshComments() {
  if (!currentPost) return;
  if (insBusy.comments) { showToast('正在生成评论中，请稍候…'); return; }
  insBusy.comments = true;
  try{ if(window.NanoRefresh) NanoRefresh.start({ key:'ins-comments', label:'刷新评论' }); }catch(e){}
  const post = currentPost;
  // 刷新评论不会清除之前的评论：旧评论全部保留，本次只在后面追加新的互动。
  if (!Array.isArray(post.comments)) post.comments = [];
  showLoading('正在生成评论互动…');
  try {
    const allChars = getSelectableChars();
    // 评论只围绕这条动态的作者生成 NPC：charA 的世界书人物不能出现在 charB 的评论区。
    const authorChar = allChars.find(c => c && normName(c.name) === normName(post.user)) || null;
    const isUserAuthor = insIsMinePost(post);
    const scope = authorChar ? ('char_' + String(authorChar.id || authorChar.name))
      : (isUserAuthor ? 'user' : ('post_' + normName(post.user)));
    const bound = authorChar ? [authorChar] : (isUserAuthor ? allChars : []);
    // 一次 API 生成评论：不再单独调用 API 生成 NPC/陌生网友花名册。
    // 本地有缓存就复用，没有则允许模型在本次评论输出里现场虚构。
    const npcs = pickRandom(generateContextNPCs(scope), 3);
    const strangers = pickRandom(strangerRosterList(scope), 5);
    if (!bound.length && !npcs.length && !strangers.length && !post.user) {
      showToast('没有可互动的角色，请先绑定角色或配置 API');
      return;
    }
    let newCount = 0;
    try {
      const socialContext = (isUserAuthor && !post.accountIsAlt) ? await loadUserPostSocialContext(allChars) : '';
      newCount = await generateCommentsForPost(post, bound, npcs, strangers, 10, socialContext);
    } catch (e) {
      // 旧评论一直保留着，生成失败也不用回滚任何内容。
      showToast('评论生成失败');
      try{ if(window.NanoRefresh) NanoRefresh.fail(e, { key:'ins-comments' }); }catch(err){}
    }
    saveInsChatState();
    renderDetail(); renderFeed();
    const added = Math.max(0, Number(newCount) || 0);
    showToast(added > 0 ? ('已生成 ' + added + ' 条评论互动') : '暂无新评论');
    notifyInsDone('Instagram', '评论刷新完成，+' + added + ' 条互动');
    try{ if(window.NanoRefresh) NanoRefresh.success('评论互动已更新，点「去看看」查看', { key:'ins-comments' }); }catch(e){}
  } finally {
    insBusy.comments = false;
    hideLoading();
  }
}

function toggleLike(btn) {
  const svg = btn.querySelector('svg');
  if (svg.style.fill === 'rgb(237, 73, 86)') { svg.style.fill = ''; svg.style.stroke = ''; }
  else { svg.style.fill = '#ed4956'; svg.style.stroke = '#ed4956'; }
}

function savePost(btn, id) {
  if (id === undefined) id = currentPost.id;
  const svg = btn.querySelector('svg');
  if (savedPosts.includes(id)) {
    savedPosts = savedPosts.filter(x => x !== id); svg.classList.remove('fill'); showToast('已取消收藏');
  } else {
    savedPosts.push(id); svg.classList.add('fill'); showToast('已收藏');
  }
  saveInsChatState();
  if (profileTab === 'saved') renderProfileGrid();
}

// ==================== 帖子操作 ====================
function openMenu(postId) { menuPostId = postId; document.getElementById('menuModal').classList.add('show'); }
function closeModal(id) { document.getElementById(id).classList.remove('show'); }

function deletePost() {
  closeModal('menuModal');
  if (menuPostId) {
    const idx = posts.findIndex(p => p.id === menuPostId);
    if (idx > -1) { posts.splice(idx, 1); saveInsChatState(); renderFeed(); renderProfileGrid(); renderDiscover(); showToast('帖子已删除'); }
    menuPostId = null;
  }
}

// ==================== 分享（仅私信 Message） ====================
function openShare(postId) {
  sharePostId = postId;
  shareTab = 'msg';
  updateShareTabs();
  renderShareList();
  document.getElementById('shareModal').classList.add('show');
}

function updateShareTabs() {
  document.querySelectorAll('.share-tab').forEach(function (b) {
    b.classList.toggle('active', b.getAttribute('data-share-tab') === shareTab);
  });
  const title = document.getElementById('shareTitle');
  if (title) title.textContent = shareTab === 'chat' ? '分享到线上聊天' : '分享到私信';
}

function switchShareTab(tab) {
  shareTab = tab === 'chat' ? 'chat' : 'msg';
  updateShareTabs();
  renderShareList();
}

function renderShareList() {
  const wrap = document.getElementById('shareList');
  if (!wrap) return;
  if (shareTab === 'chat') {
    wrap.innerHTML = '<div class="tag-empty" style="padding:30px 0">正在读取角色库…</div>';
    getCharacters().then(function (list) {
      const chars = (list || []).filter(function (c) { return c && c.name && !c.nanoAssistant; });
      if (!chars.length) {
        wrap.innerHTML = '<div class="tag-empty" style="padding:30px 0">角色库里还没有角色</div>';
        return;
      }
      wrap.innerHTML = chars.map(function (c) {
        const id = String(c.id || '').replace(/'/g, '&#39;');
        const name = String(c.name || '').replace(/'/g, '&#39;');
        return '<div class="share-row" onclick="shareToChat(\'' + id + '\',\'' + name + '\')">'
          + avatarHTML(c.name, '', 'width:44px;height:44px;font-size:18px')
          + '<div class="info"><div class="name">' + escapeHtml(c.name) + '</div><div class="sub">发送到线上聊天</div></div>'
          + '<span class="send-ic">发送</span></div>';
      }).join('');
    });
    return;
  }
  const list = friends.concat(strangers);
  if (!list.length) {
    wrap.innerHTML = '<div class="tag-empty" style="padding:30px 0">暂无可分享的好友</div>';
    return;
  }
  wrap.innerHTML = list.map(u => `
    <div class="share-row" onclick="doShare('${u.id}','${u.name}','msg')">
      ${avatarHTML(u.name, '', 'width:44px;height:44px;font-size:18px')}
      <div class="info">
        <div class="name">${escapeHtml(u.name)}</div>
        <div class="sub">发送到 Message</div>
      </div>
      <span class="send-ic">发送</span>
    </div>`).join('');
}

function shareToChat(charId, charName) {
  const p = posts.find(function (x) { return String(x.id) === String(sharePostId); }) || posts[0];
  if (!p) return;
  const comments = [];
  (p.comments || []).slice(-40).forEach(function (c) {
    if (!c) return;
    comments.push({ user: c.user || '', text: c.text || '', toUser: '' });
    (c.replies || []).slice(-5).forEach(function (r) {
      if (r) comments.push({ user: r.user || '', text: r.text || '', toUser: c.user || '' });
    });
  });
  const media = normalizePostMedia(p).map(function (m) { return m.kind || 'image'; });
  const card = {
    cardType: 'insPost',
    postId: p.id,
    user: p.user || '',
    title: p.title || '',
    body: p.body || '',
    tags: (p.tags || []).slice(0, 8),
    comments: comments.slice(0, 40),
    media: media.slice(0, 12),
    poll: p.poll ? { question: p.poll.question || '', options: (p.poll.options || []).map(function (o) { return { text: o.text || '', votes: (o.votes || []).length }; }) } : null,
    chain: p.chain ? { title: p.chain.title || '', entries: (p.chain.entries || []).slice(-20).map(function (e) { return { name: e.name || '', text: e.text || '' }; }) } : null,
    at: Date.now()
  };
  let q = {};
  try { q = JSON.parse(localStorage.getItem('nano_pending_ins_cards') || '{}') || {}; } catch (e) { q = {}; }
  const key = String(charId);
  if (!Array.isArray(q[key])) q[key] = [];
  q[key].push({ card: card, ts: Date.now() });
  try { localStorage.setItem('nano_pending_ins_cards', JSON.stringify(q)); } catch (e) {}
  closeModal('shareModal');
  closeModal('menuModal');
  showToast('已分享到和 ' + (charName || '角色') + ' 的线上聊天');
}

function doShare(chatId, name) {
  closeModal('shareModal');
  closeModal('menuModal');
  const p = posts.find(x => x.id === sharePostId) || posts[0];
  const shareComments = [];
  (p.comments || []).slice(-40).forEach(function (c) {
    if (!c) return;
    shareComments.push({ user: c.user || '', text: c.text || '' });
    (c.replies || []).slice(-5).forEach(function (r) { if (r) shareComments.push({ user: r.user || '', text: r.text || '' }); });
  });
  const shareMsg = {
    from: 'out', type: 'post', postId: p.id, postUser: p.user,
    postTitle: p.title || '', postBody: p.body || '',
    postImage: p.image || null, postTags: p.tags || [],
    postComments: shareComments.slice(0, 40),
    postMedia: normalizePostMedia(p).map(function (m) { return m.kind || 'image'; }).slice(0, 12),
    postPoll: p.poll || null,
    postChain: p.chain || null
  };
    insHist(chatId).push(shareMsg);

  saveInsChatState();
  // 分享只负责把帖子卡片发过去，不再自动调用 API 让 TA 立刻回复。
  showToast('已分享到 ' + name + ' 的私信');
  const u = friends.concat(strangers).find(x => x.id === chatId);
  if (u) openChat(chatId, u.name, u.handle, u.verified, strangers.some(s => s.id === chatId) ? 'stranger' : 'friend');
}

// ==================== Discover ====================
function renderDiscover() {
  const tagWrap = document.getElementById('discoverTags');
  if (tagWrap) {
    tagWrap.innerHTML = recommendTags.map(t =>
      `<span class="tag-chip" onclick="openTagResult('${t}')">#${t}</span>`
    ).join('');
  }

  const list = document.getElementById('discoverList');
  if (!list) return;
  const pool = posts.slice();
  const picked = [];
  const n = Math.min(6, pool.length);
  for (let i = 0; i < n; i++) {
    const idx = Math.floor(Math.random() * pool.length);
    picked.push(pool.splice(idx, 1)[0]);
  }
  if (!picked.length) {
    list.innerHTML = '<div style="color:#aaa;font-size:13px;padding:30px 0;text-align:center">暂无推荐内容</div>';
    return;
  }
  list.innerHTML = picked.map(p => {
    const thumb = p.image
      ? `<img class="dc-thumb" src="${p.image}">`
      : `<div class="dc-text-thumb">${(p.title || p.body || '').slice(0, 30)}</div>`;
    return `<div class="discover-card" onclick="openDetail(${p.id},'discover')">
      ${thumb}
      <div class="dc-info">
        <div class="dc-user">${escapeHtml(insDisplayName(p.user))} · ${p.location || ''}</div>
        <div class="dc-title">${p.title || '无标题'}</div>
        <div class="dc-body">${(p.body || '').slice(0, 60)}</div>
      </div>
    </div>`;
  }).join('');
}

// 通过 API 生成若干条论坛帖子（一次生成正文 + 点赞 + 评论区互动）
async function generateInsPosts(count, topic) {
  const chars = getSelectableChars();
  if (!chars.length) return [];
  // 一次 API 完成帖子+点赞+评论：不再单独调用 API 生成 NPC 花名册。
  // 本地有熟人就复用，没有就让模型在本轮输出里虚构。
  let npcs = pickRandom(generateContextNPCs('feed'), 4);
  // 默认 4 个作者；角色 >=4 时只让这些角色发帖，不足 4 个由可能认识的 NPC 补齐。
  const total = count || Math.max(4, chars.length);
  const charNames = chars.map(c => c.name).filter(Boolean);
  const npcNames = npcs.map(c => c.name).filter(Boolean);
  const charQuota = Math.min(charNames.length, total);
  const npcQuota = Math.max(0, total - charQuota);
  const allowedNames = charNames.concat(npcNames);
  const tagPool = topic ? [topic] : recommendTags;
  const sys = '你是一个活跃的开放社交平台用户群体（类似 Instagram），不是只给熟人看的朋友圈。请一次性生成 ' + total + ' 条有展示感、表达完整的帖子：这一批约一半写短帖（100 字以下，2~4 句，也要有意思），一半写中等长度（100~220 字，把一件具体的事/观点/心情讲完整，有细节、有画面）；偶尔挑 1 条写成 300~500 字长文；不要每次只说一句话。少写过度私密细节，多写生活方式、审美、旅行、美食、健身、作品、当下心情；可以中英混排、emoji 或定位。' +
    '每条自带 2~4 个点赞（likes 写 2~4 个名字）和 4 条左右评论互动（comments，3~4 条）；除作者本人外，至少 3 条评论必须来自 NPC/陌生网友，不能只有作者自己评论。评论者中陌生网友用网名/账号名、语气像公开平台路人，不必亲近；只有评论区里真正发过言的人才能被回复，作者没留言时不能回复作者；绝对不能替用户发言。' +
    '如果给出的可用名单不足，允许你在这一轮里直接虚构 2~4 个与作者可能认识的 NPC 或陌生网友名字（真实姓名或网名），但绝对不能使用用户本人或任何已选角色。' +
    '当角色的人设/关系适合时，可以偶尔发一条和恋人/对象（用户）在一起的日常帖，写成具体的生活瞬间（一起吃饭、散步、居家、旅行），正文里自然带出画面（例如对方牵着我的手、他把外套披在我身上）；也可以写对方一个人的日常（在厨房、沙发、书桌前的侧影或背影）。这样配图时会把对方的手/背影/侧脸/角落带进画面。但不要每条都写恋爱，也不要公开对方的隐私；异地/异国或隔着屏幕时不要写成同框。' +
    '只返回 JSON 数组，格式：[{"user":"用户名","location":"地点","title":"标题","body":"正文","tags":["话题1","话题2"],"likes":["名字1","名字2"],"comments":[{"user":"评论者","toUser":"回复对象或空","text":"内容"}]}]，' +
    '不要 Markdown、不要解释、不要多余文字。user 优先从给定用户名里选；名单不足时可现场虚构真实姓名/网名的朋友 NPC 发帖。' + GLOBAL_PLATFORM_NOTE + DIVERSE_PLATFORM_NOTE;
  const recentTexts = (posts || []).slice(0, 12).map(function (p) {
    return (p && ((p.title || '') + ' ' + (p.body || ''))) || '';
  }).filter(Boolean);
  const recentMotifs = insRepeatedMotifs(recentTexts, 8);
  const recentDigest = (posts || []).slice(0, 10).map(function (p) {
    if (!p) return '';
    return '· ' + (p.user || '') + '：' + String(p.title || p.body || '').replace(/\s+/g, ' ').slice(0, 90);
  }).filter(Boolean).join('\n');
  const userMsg = '话题方向：' + tagPool.join('、') +
    '\n已选角色（优先每人 1 条）：' + charNames.join('、') +
    (npcQuota > 0 ? ('\n已选角色不足 ' + total + ' 条，剩余 ' + npcQuota + ' 条由朋友 NPC 补足' + (npcNames.length ? ('：' + npcNames.join('、')) : '（名单为空，可现场虚构真实姓名/网名）')) : '\n已选角色数量足够，全部由已选角色发帖') +
    '\n评论者/点赞者可用：' + (allowedNames.length ? allowedNames.join('、') : '（无预设名单，可现场虚构真实姓名/网名）') +
    '\n【最近发过的 Ins（本次必须避开同样的事/梗/句式，不要反复发一个主题）】\n' + (recentDigest || '（暂无）') +
    (recentMotifs ? ('\n最近反复出现的词/梗：' + recentMotifs + '，本批必须彻底换素材。') : '') +
    '\n【平台气质】Ins 是公开主页，可以接上角色最近的生活，也可以完全发散（审美、旅行、美食、健身、作品、吐槽、追星、好物、随手拍）；不要求每条都和聊天有关，但同一批里人物、主题、场景、句式必须明显不同。' +
    '\n【最高优先级】已选角色（char）之间绝对不允许互相评论、回复、点赞或接话，即使人设/世界书/角色关系明确写了认识也不行。char 只能和用户或 NPC/陌生网友互动；char 发的帖子下只允许 NPC/陌生网友和作者本人出现，作者本人只回复用户。' +
    '\n【NPC 归属】每个 NPC 只属于自己的关系角色：A 的熟人只能出现在 A 的帖子下，绝对不要把 A 的 NPC 写到 B / C 的评论区或点赞里。';
  let out = '';
  try { out = await callChatApi([{ role: 'system', content: sys }, { role: 'user', content: userMsg }], 'sub'); } catch (e) { out = ''; }
  const arrMatch = (out || '').match(/\[[\s\S]*\]/);
  const made = [];
  const charSet = new Set(charNames.map(normName));
  const canned = ['哈哈哈', '这个我懂', '太真实了', '想去+1', '好看', '下次一起'];
  if (arrMatch) {
    try {
      const arr = JSON.parse(arrMatch[0]);
      (arr || []).slice(0, total).forEach((p, i) => {
        if (!p) return;
        let name = matchAllowed(p.user, allowedNames);
        if (!name) {
          const rawName = String(p.user || '').trim().replace(/^@+/, '');
          if (!rawName || normName(rawName) === normName(userProfile.name)) return;
          if (getSelectableChars().some(c => c && normName(c.name) === normName(rawName))) return;
          if (isGenericNpcName(rawName)) return;
          name = rawName;
        }
        if (normName(name) === normName(userProfile.name)) return;
        const authorIsChar = charSet.has(normName(name));
        // 已选角色 >=4 时只让这些角色发帖，NPC 不能顶替。
        if (chars.length >= 4 && !authorIsChar) return;
        const hasImg = Math.random() > 0.5;
        const commentPool = npcNames.filter(n => normName(n) !== normName(name));
        const likePool = authorIsChar ? npcNames : allowedNames;
        const likedBy = [];
        (Array.isArray(p.likes) ? p.likes : []).forEach(n => {
          const hit = resolveInsInteractionName(n, likePool, name);
          if (!hit || normName(hit) === normName(name) || normName(hit) === normName(userProfile.name)) return;
          // char 的帖子下，其它 char 一律不能点赞。
          if (authorIsChar && charSet.has(normName(hit))) return;
          if (!likedBy.some(x => normName(x) === normName(hit))) likedBy.push(hit);
        });
        for (let li = 0; li < likePool.length && likedBy.length < 2; li++) {
          const n = likePool[li];
          if (normName(n) === normName(name) || normName(n) === normName(userProfile.name)) continue;
          if (authorIsChar && charSet.has(normName(n))) continue;
          if (!likedBy.some(x => normName(x) === normName(n))) likedBy.push(n);
        }
        likedBy.splice(4);
        let comments = filterCommentList(Array.isArray(p.comments) ? p.comments : [], name, allowedNames, []);
        comments = filterInsKnownReplies(comments, { user: name }, chars, npcs, []);
        comments = comments.slice(0, 4);
        for (let ci = 0; ci < commentPool.length && comments.length < 4; ci++) {
          const who = commentPool[(i + ci) % commentPool.length];
          if (comments.some(c => normName(c.user) === normName(who))) continue;
          comments.push({ user: who, text: canned[(i + ci) % canned.length] });
        }
        comments = comments.slice(0, 4);
        const post = {
          id: Date.now() + i + Math.floor(Math.random() * 999),
          user: name,
          location: p.location || '',
          image: hasImg ? makeTextImage(p.title || p.body || '记录') : null,
          likes: Math.floor(Math.random() * 600) + 20 + likedBy.length,
          likedBy: likedBy,
          title: p.title || '',
          body: p.body || '',
          tags: Array.isArray(p.tags) && p.tags.length ? p.tags : (topic ? [topic] : ['随笔']),
          comments: []
        };
        appendInteractions(post, comments, npcs);
        made.push(post);
      });
    } catch (e) {}
  }
  if (!made.length) {
    return [];
  }
  return made;
}

async function discoverRefresh() {
  showToast('正在刷新推荐…');
  try {
    const newPosts = await generateInsPosts(null, null);
    posts = newPosts.concat(posts);
    renderDiscover();
    renderFeed();
    showToast('已为你刷新推荐');
  } catch (e) {
    renderDiscover();
    showToast('刷新失败，已重排推荐');
  }
}

// ==================== AI 生成：人设 / NPC 花名册 ====================
const NPC_ROSTER_PREFIX = 'nano_ins_npcs_';
const NPC_ROLE_BLACKLIST = /(旅行者|游客|路人|路人甲|陌生人|神秘人|神秘|未知|某人|那位|这位|新朋友|网友|客人|顾客|邻居|同事|同学|老师|医生|护士|警官|警察|司机|阿姨|叔叔|大爷|大妈|女士|先生|小姐|老板|店主|店长|店员|朋友|好友|总裁|助理|前台|保安|服务生|路人角色|NPC|npc)/;

function normName(s) {
  return String(s == null ? '' : s).replace(/[\s~～!！?？.。·、,，]/g, '');
}

// 去掉「（女）」「(XX的朋友)」「【…】」等装饰后再比较，兼容模型多写的说明
function stripNameDecor(s) {
  return String(s == null ? '' : s).replace(/[（(【\[][^）)】\]]*[）)】\]]/g, '').trim();
}

// 在允许名单里宽松匹配一个名字，返回名单里的规范名字
function matchAllowed(name, allowedNames) {
  if (!name) return null;
  const list = (allowedNames || []).filter(Boolean);
  const key = normName(name);
  let hit = list.find(n => normName(n) === key);
  if (hit) return hit;
  const stripped = stripNameDecor(name);
  if (stripped && stripped !== String(name).trim()) {
    const key2 = normName(stripped);
    hit = list.find(n => normName(n) === key2);
    if (hit) return hit;
  }
  // 前缀匹配（模型可能写成「李思雨说」之类）
  hit = list.find(n => key.length >= 2 && (key.indexOf(normName(n)) === 0 || normName(n).indexOf(key) === 0));
  return hit || null;
}

// 帖子/点赞/评论一次生成时，允许模型在名单不足的情况下现场虚构 NPC/网友，
// 但绝不能把用户本人或其它已选角色当成互动者。
function resolveInsInteractionName(raw, allowedNames, authorName) {
  const n = String(raw == null ? '' : raw).trim().replace(/^@+/, '');
  if (!n) return '';
  if (normName(n) === normName(userProfile.name)) return '';
  if (authorName && normName(n) === normName(authorName)) return '';
  const hit = matchAllowed(n, allowedNames);
  if (hit) return hit;
  if (getSelectableChars().some(function (c) { return c && normName(c.name) === normName(n); })) return '';
  if (isGenericNpcName(n)) return '';
  return n;
}

function isGenericNpcName(name) {
  const n = String(name == null ? '' : name).trim();
  if (!n) return true;
  // 网名/账号名（luna.bakes、trail_mark 之类）允许更长；中文名仍按 2~12 字控制。
  const latinHandle = /^[A-Za-z0-9_.@\- ]+$/.test(n);
  if (latinHandle) {
    if (n.length < 2 || n.length > 24) return true;
  } else if (n.length < 2 || n.length > 12) {
    return true;
  }
  if (/^[阿小老]/.test(n) && n.length <= 3) return true;
  if (NPC_ROLE_BLACKLIST.test(n)) return true;
  return false;
}

function currentMaskId() { return (userProfile && userProfile.id) || 'default'; }
// NPC 池按「生成上下文」分开存：charA 的世界书 NPC 不能跑到 charB / charC 的评论区。
// scope 由调用方传：单角色用 char_<id>，一次批量生成用 set_<ids>，开放平台用 feed。
function normalizeRosterScope(scope) {
  return String(scope || 'user').replace(/[^\w\u4e00-\u9fa5:-]/g, '_').slice(0, 90) || 'user';
}
function rosterKey(scope) { return NPC_ROSTER_PREFIX + currentMaskId() + '_' + normalizeRosterScope(scope); }
function rosterSrcKey(scope) { return NPC_ROSTER_PREFIX + 'src_' + currentMaskId() + '_' + normalizeRosterScope(scope); }
function legacyRosterKey() { return NPC_ROSTER_PREFIX + currentMaskId(); }
function legacyRosterSrcKey() { return NPC_ROSTER_PREFIX + 'src_' + currentMaskId(); }

function readRosterArray(key) {
  try {
    const raw = localStorage.getItem(key);
    if (raw) { const a = JSON.parse(raw); if (Array.isArray(a)) return a; }
  } catch (e) {}
  return null;
}

function loadNpcRoster(scope) {
  if (scope) return readRosterArray(rosterKey(scope));
  // 不传 scope = 查所有上下文（只用于给评论/点赞者找头像和资料，不用于抽取候选）。
  const base = NPC_ROSTER_PREFIX + currentMaskId() + '_';
  const srcBase = NPC_ROSTER_PREFIX + 'src_' + currentMaskId() + '_';
  const seen = {}, out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || k.indexOf(base) !== 0 || k.indexOf(srcBase) === 0) continue;
      const arr = readRosterArray(k) || [];
      arr.forEach(n => {
        if (!n || !n.name || seen[normName(n.name)]) return;
        seen[normName(n.name)] = 1; out.push(n);
      });
    }
    // 兼容旧版全局池：只在“查全部”时用来显示头像，不再参与新的抽取。
    (readRosterArray(legacyRosterKey()) || []).forEach(n => {
      if (!n || !n.name || seen[normName(n.name)]) return;
      seen[normName(n.name)] = 1; out.push(n);
    });
  } catch (e) {}
  return out;
}

function loadNpcRosterSrc(scope) {
  return readRosterArray(scope ? rosterSrcKey(scope) : legacyRosterSrcKey()) || [];
}

function saveNpcRoster(list, ids, scope) {
  try {
    localStorage.setItem(rosterKey(scope), JSON.stringify(list || []));
    localStorage.setItem(rosterSrcKey(scope), JSON.stringify(ids || []));
  } catch (e) {}
}

// 旧版本在 AI 失败时会塞入固定名字（周予安 / 林知夏 / 沈叙白 / 陈晚晴），
// 导致每次都是同一批人。现在不再内置任何角色：NPC 必须由 AI 根据
// 人设、世界书、记忆库自己想名字；失败时宁可暂时没有 NPC 评论。
const LEGACY_FALLBACK_NPC_NAMES = { '周予安': 1, '林知夏': 1, '沈叙白': 1, '陈晚晴': 1, '许知远': 1, '顾清和': 1 };
function isLegacyFallbackNpc(name) {
  return !!LEGACY_FALLBACK_NPC_NAMES[String(name == null ? '' : name).trim()];
}
function fallbackNpcRoster() {
  return [];
}

// 同一个角色反复生成时，模型总爱用同样几个名字。把用过的 NPC 名字持久化，
// 下次生成时写进提示词并过滤，保证每次都是新面孔。
const NPC_USED_PREFIX = 'nano_ins_npc_used_';
function usedNpcKey(scope) {
  return NPC_USED_PREFIX + currentMaskId() + '_' + normalizeRosterScope(scope);
}
function loadUsedNpcNames(scope) {
  try {
    const raw = localStorage.getItem(usedNpcKey(scope));
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter(Boolean) : [];
  } catch (e) { return []; }
}
function rememberUsedNpcNames(scope, names) {
  try {
    const seen = {}, out = [];
    loadUsedNpcNames(scope).concat(names || []).forEach(function (n) {
      const s = String(n || '').trim();
      const k = normName(s);
      if (!k || seen[k]) return;
      seen[k] = 1; out.push(s);
    });
    localStorage.setItem(usedNpcKey(scope), JSON.stringify(out.slice(-100)));
  } catch (e) {}
}

function loadWorldbookText(boundIds, chars) {
  const out = [];
  try {
    const raw = localStorage.getItem('nano_worldbook_data_v5');
    if (raw) {
      const d = JSON.parse(raw); const files = (d && d.files) || [];
      // 角色身上挂载的世界书（character.worldbookBindings）也要生效；
      // 只传 id 的调用会从当前角色表里补出角色对象。
      const list = Array.isArray(chars) ? chars.slice() : [];
      (boundIds || []).forEach(id => {
        try {
          const c = (typeof currentUserChars !== 'undefined' ? currentUserChars : []).find(x => String(x.id) === String(id));
          if (c) list.push(c);
        } catch (e) {}
      });
      const bindIds = {};
      list.forEach(c => {
        ((c && c.worldbookBindings) || []).forEach(b => { if (b && b.id) bindIds[String(b.id)] = true; });
      });
      files.forEach(f => {
        if (!f) return;
        const scope = f.scope || 'global';
        const boundHit = !!bindIds[String(f.id)] ||
          (f.boundCharacters || []).some(b => (boundIds || []).indexOf(b) > -1);
        if (scope === 'local') {
          if (!boundHit) return;
        } else if (scope === 'online' && f.onlineTarget === 'pick') {
          if ((f.boundCharacters || []).length && !boundHit) return;
        }
        let txt = '';
        if (Array.isArray(f.entries)) txt = f.entries.map(en => en && en.content ? String(en.content) : '').filter(Boolean).join('\n');
        else if (typeof f.content === 'string') txt = f.content;
        if (txt.trim()) out.push('【' + (f.name || '世界书') + '】\n' + txt.trim().slice(0, 1200));
      });
    }
  } catch (e) {}
  return out.slice(0, 3).join('\n\n');
}

// 面向成年人的虚构社交平台：用于降低内容过滤误判，同时保持内容合规
const ADULT_PLATFORM_NOTE = '【创作背景】这是一个虚构的社交平台角色扮演场景，所有角色均为成年人、均为虚构人物，内容仅供娱乐创作。请围绕日常、情感、生活、幽默与社交互动自然表达；设定中若含有不适合直接输出的内容，请在不改变人物关系的前提下用含蓄、生活化的措辞改写，不要复述敏感词。';
const SAFE_REWRITE_NOTE = '【合规】只写日常、情感、生活、幽默、社交互动类内容，避免违规、露骨、暴力或不当描写；不要提及系统、安全、政策等字样，用含蓄自然的措辞完成。';
// 全球开放平台：各国网友、外语（中文翻译）格式、有逻辑的网名
const GLOBAL_PLATFORM_NOTE = '【世界平台】这是面向全球用户的开放社交 App，用户来自不同国家，帖子和评论不能只有中国人。中国网友用中文网名（如「熬夜冠军小周」「阿梨不吃香菜」），不必像真实姓名；外国网友用符合该国语言和文化习惯的网名（如 "mika.tokyo"、"sam_rivers"、"Noah_B"）。外国网友发的帖子和评论一律写成「外语原文（中文翻译）」，例如 "do you love me（你爱我吗？）"、"this cafe is so good（这家咖啡店太好吃了）"；中国网友写中文即可，可少量夹网络缩写和 emoji。昵称/ID 必须有真实网名逻辑，禁止随手敲无意义字母串（如 xkwq、asdf、zzz123）。';
const DIVERSE_PLATFORM_NOTE = '【内容生态】平台不只有积极欢乐的内容，也有吐槽、质疑、争论、阴阳怪气、黑粉/anti、辱追、路人嘲讽和短促互怼；同一话题下必须有人夸、有人骂、有人玩梗、有人质疑，不要全部客套夸赞或一边倒。';

function charKnows(a, b) {
  try {
    if (window.NanoSocialGraph && NanoSocialGraph.knows) return NanoSocialGraph.knows(a, b);
  } catch (e) {}
  const at = String((a && (a.setting || a.desc)) || '');
  const bt = String((b && (b.setting || b.desc)) || '');
  return !!((a && b) && ((b.name && at.indexOf(b.name) > -1) || (a.name && bt.indexOf(a.name) > -1)));
}

// 读取角色长期记忆，供 AI 推断「记忆里真实出现过的人」
function loadCharMemoryText(chars) {
  const ids = (chars || []).map(c => c && c.id).filter(Boolean);
  if (!ids.length) return Promise.resolve('');
  return new Promise(resolve => {
    try {
      const req = indexedDB.open('nano_vector_memory_db', 5);
      req.onupgradeneeded = e => {
        try {
          const d = e.target.result;
          if (!d.objectStoreNames.contains('config')) d.createObjectStore('config', { keyPath: 'key' });
        } catch (e2) {}
      };
      req.onsuccess = e => {
        try {
          const db = e.target.result;
          const store = db.transaction('config', 'readonly').objectStore('config');
          const out = [];
          let pending = ids.length;
          ids.forEach(id => {
            const r = store.get('memlist_' + id);
            const finish = txt => {
              if (txt) out.push(txt);
              if (--pending <= 0) { try { db.close(); } catch (e3) {} resolve(out.join('\n\n')); }
            };
            r.onsuccess = () => {
              const list = (r.result && Array.isArray(r.result.value)) ? r.result.value : [];
              const txt = list.slice(-12).map(m => String((m && (m.content || m.text)) || '').trim()).filter(Boolean).join('\n');
              const c = (chars || []).find(x => String(x.id) === String(id)) || {};
              finish(txt ? ('【' + (c.name || '角色') + ' 的记忆】\n' + txt) : '');
            };
            r.onerror = () => finish('');
          });
        } catch (e2) { resolve(''); }
      };
      req.onerror = () => resolve('');
    } catch (e) { resolve(''); }
  });
}

// 用户发 Ins 后，评论区可以出现的熟人 NPC：来自世界书、长期记忆和最近聊天。
function loadRecentChatTextForIns(chars, rounds) {
  const ids = (chars || []).map(c => c && c.id).filter(Boolean);
  if (!ids.length) return Promise.resolve('');
  const limit = Math.max(4, (Number(rounds) || 3) * 4);
  return new Promise(resolve => {
    try {
      const req = indexedDB.open('nano_vector_memory_db', 5);
      req.onupgradeneeded = e => {
        try {
          const d = e.target.result;
          if (!d.objectStoreNames.contains('memories')) {
            const ms = d.createObjectStore('memories', { keyPath: 'id' });
            ms.createIndex('chatId', 'chatId', { unique: false });
            ms.createIndex('type', 'type', { unique: false });
            ms.createIndex('hasVector', 'hasVector', { unique: false });
          }
          if (!d.objectStoreNames.contains('config')) d.createObjectStore('config', { keyPath: 'key' });
          if (!d.objectStoreNames.contains('chat_state')) d.createObjectStore('chat_state', { keyPath: 'chatId' });
          if (!d.objectStoreNames.contains('chat_messages')) d.createObjectStore('chat_messages', { keyPath: 'chatId' });
        } catch (e2) {}
      };
      req.onsuccess = e => {
        try {
          const db = e.target.result;
          if (!db.objectStoreNames.contains('chat_messages')) { try { db.close(); } catch (e3) {} resolve(''); return; }
          const store = db.transaction('chat_messages', 'readonly').objectStore('chat_messages');
          const out = [];
          let pending = ids.length;
          ids.forEach(id => {
            const r = store.get(String(id));
            r.onsuccess = () => {
              let rec = r.result;
              let msgs = (rec && Array.isArray(rec.messages)) ? rec.messages : [];
              if (!msgs.length) {
                try {
                  const raw = localStorage.getItem('chat_messages_' + id);
                  const local = raw ? JSON.parse(raw) : [];
                  if (Array.isArray(local)) msgs = local;
                } catch (e6) {}
              }
              const ch = (chars || []).find(c => String(c.id) === String(id)) || {};
              const chName = ch.name || '角色';
              const lines = msgs.filter(m => m && !m.recalled && !m.isTip && !m.isCard).slice(-limit).map(m => {
                let t = m.isVoice ? (m.transcript || m.text) : (m.isImage ? (m.imageData && m.imageData.desc ? '[' + m.imageData.desc + ']' : '[图片]') : (m.text || ''));
                t = String(t || '').replace(/\s+/g, ' ').trim();
                if (!t) return '';
                const who = m.type === 'right' ? (userProfile.name || '用户') : chName;
                return who + '：' + t.slice(0, 160);
              }).filter(Boolean).join('\n');
              if (lines) out.push('【' + chName + ' 与 ' + (userProfile.name || '用户') + ' 最近聊天】\n' + lines);
              if (--pending <= 0) { try { db.close(); } catch (e4) {} resolve(out.join('\n\n')); }
            };
            r.onerror = () => { if (--pending <= 0) { try { db.close(); } catch (e5) {} resolve(out.join('\n\n')); } };
          });
        } catch (e2) { resolve(''); }
      };
      req.onerror = () => resolve('');
    } catch (e) { resolve(''); }
  });
}

async function loadUserPostSocialContext(bound) {
  const chars = (bound || []).filter(c => c && c.name);
  if (!chars.length) return '';
  const ids = chars.map(c => c.id).filter(Boolean);
  const parts = [];
  try {
    const wb = loadWorldbookText(ids, chars);
    if (wb) parts.push('【世界书里的人物、关系与设定】\n' + wb);
  } catch (e) {}
  try {
    const mem = await loadCharMemoryText(chars);
    if (mem) parts.push('【角色长期记忆里真实出现过的人】\n' + mem);
  } catch (e) {}
  try {
    const recent = await loadRecentChatTextForIns(chars, 4);
    if (recent) parts.push('【角色与用户最近的聊天（里面提到的 NPC 可以来评论/点赞）】\n' + recent);
  } catch (e) {}
  try {
    const up = userProfile.setting || userProfile.bio || '';
    if (up) parts.push('【用户本人设定】\n' + String(up).slice(0, 700));
  } catch (e) {}
  return parts.join('\n\n').slice(0, 6500);
}

function buildPersonaBlock(allChars) {
  const lines = [];
  const seenNames = {};
  lines.push('【可扮演的角色 / NPC · 必须严格贴人设、不得 OOC】');
  lines.push('（以下为虚构设定，仅用于角色扮演；如含敏感词请在不改变角色关系的前提下自然改写，不要复述敏感词）');
  (allChars || []).forEach(c => {
    if (!c || !c.name) return;
    if (seenNames[normName(c.name)]) return;
    seenNames[normName(c.name)] = 1;
    lines.push('◇ ' + c.name + (c.gender && c.gender !== '未知' ? ('（' + c.gender + '）') : ''));
    lines.push((c.setting && String(c.setting).trim()) ? String(c.setting).trim().slice(0, 600) : '（暂无详细设定，按名字与语境自然扮演）');
  });
  const ids = (allChars || []).map(c => c.id).filter(Boolean);
  const wb = loadWorldbookText(ids, allChars);
  if (wb) lines.push('\n【世界书】\n' + wb);
  return lines.join('\n');
}

// 用户本人人设（生成帖子/评论/私信时必须读取，但禁止替用户发言）
function userPersonaBlock() {
  const s = userProfile.setting || '';
  let prof = '';
  try {
    const m = getCurrentMask && getCurrentMask();
    const real = String((m && m.name) || userProfile.name || '').trim();
    const nick = String((m && m.nickname) || '').trim();
    const sig = String((m && (m.signature || m.caption)) || userProfile.bio || '').trim();
    const parts = [];
    if (real) parts.push('本名：' + real);
    if (nick) parts.push('网名：' + nick + (nick !== real ? '（优先用网名称呼/显示）' : ''));
    if (sig) parts.push('个签：' + sig);
    if (parts.length) prof = '【用户资料】' + parts.join('；') + '\n';
  } catch (e) {}
  return prof + (s ? ('【用户本人的人设/背景（仅供理解语境，禁止替用户发言；如含敏感词请自然改写，不要复述）】\n' + String(s).slice(0, 700)) : '');
}

function dbNpcs() {
  return (currentUserChars || []).filter(c => c && c.name && c.isNpc && !c.nanoAssistant && !isGenericNpcName(c.name)).map(c => ({
    id: c.id || ('npc_' + normName(c.name)), name: c.name, avatar: c.avatar || '', type: 'npc',
    isNpc: true, setting: c.setting || '', gender: c.gender || ''
  }));
}

function rosterNpcs(scope) {
  const list = loadNpcRoster(scope) || [];
  return list.filter(n => n && n.name && !isGenericNpcName(n.name) && !isLegacyFallbackNpc(n.name)).map(n => ({
    id: n.id || ('npc_' + normName(n.name)), name: n.name, avatar: n.avatar || '', type: 'npc',
    isNpc: true, relation: n.relation || '', setting: n.setting || n.relation || '', gender: n.gender || ''
  }));
}

function postNpcProfiles() {
  const out = [];
  try {
    (posts || []).forEach(function (p) {
      ((p && p.npcProfiles) || []).forEach(function (n) { if (n && n.name) out.push(n); });
    });
  } catch (e) {}
  return out;
}

function generateContextNPCs(scope) {
  const seen = {}, out = [];
  dbNpcs().concat(rosterNpcs(scope)).concat(transientNpcs).concat(postNpcProfiles()).forEach(n => {
    if (!n || !n.name || seen[normName(n.name)]) return;
    seen[normName(n.name)] = 1; out.push(n);
  });
  return out.slice(0, 80);
}

// NPC 每次随机出现：只从本次页面里 AI 临时生成的人物中抽，不读固定池。
function pickNpcs(n, scope) {
  return pickRandom(transientNpcs, n);
}

// ==================== 平台陌生用户（Instagram 是开放平台，不只是好友圈） ====================
const STRANGER_ROSTER_PREFIX = 'nano_ins_strangers_';

// 陌生网友池按「作者」隔离：charA 的网友只出现在 charA 的帖子/评论区，
// 不会和 charB 共用同一批名字。scope 为空时才做跨作者查询（用于头像/资料回查）。
function strangerScopeToken(scope) {
  return String(scope || 'global').replace(/[^a-zA-Z0-9_-]/g, '_');
}
function strangerRosterKey(scope) {
  return STRANGER_ROSTER_PREFIX + currentMaskId() + '_' + strangerScopeToken(scope);
}
function loadStrangerRoster(scope) {
  try {
    const raw = localStorage.getItem(strangerRosterKey(scope));
    if (raw) { const a = JSON.parse(raw); if (Array.isArray(a)) return a; }
  } catch (e) {}
  return null;
}
function saveStrangerRoster(list, scope) {
  try { localStorage.setItem(strangerRosterKey(scope), JSON.stringify(list || [])); } catch (e) {}
}
function strangerRosterList(scope) {
  if (scope) {
    return (loadStrangerRoster(scope) || []).filter(s => s && s.name && !isGenericNpcName(s.name));
  }
  // 不指定 scope：合并该 mask 下所有作者的网友池（仅用于按名字反查头像/资料）
  const out = [];
  const seen = {};
  try {
    const prefix = STRANGER_ROSTER_PREFIX + currentMaskId() + '_';
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || k.indexOf(prefix) !== 0) continue;
      let arr = null;
      try { arr = JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { arr = null; }
      (Array.isArray(arr) ? arr : []).forEach(s => {
        if (!s || !s.name || isGenericNpcName(s.name)) return;
        const nk = normName(s.name);
        if (seen[nk]) return;
        seen[nk] = 1; out.push(s);
      });
    }
  } catch (e) {}
  return out;
}
function findStrangerByName(name, scope) {
  if (!name) return null;
  const key = normName(name);
  const local = scope ? strangerRosterList(scope) : null;
  const hit = local && local.find(s => normName(s.name) === key);
  if (hit) return hit;
  return strangerRosterList().find(s => normName(s.name) === key) || null;
}
function parseStrangerRoster(raw, exclude) {
  const text = String(raw || '').replace(/```[a-zA-Z]*/g, '').trim();
  let arr = null;
  const m = text.match(/\[[\s\S]*\]/);
  if (m) { try { arr = JSON.parse(m[0]); } catch (e) { arr = null; } }
  const ex = (exclude || []).map(normName);
  const seen = {};
  const out = [];
  (Array.isArray(arr) ? arr : []).forEach(n => {
    if (!n) return;
    const name = String(n.name || '').trim();
    if (!name || isGenericNpcName(name)) return;
    if (normName(name) === normName(userProfile.name)) return;
    if (ex.indexOf(normName(name)) > -1 || seen[normName(name)]) return;
    seen[normName(name)] = 1;
    out.push({
      name: name,
      setting: String(n.setting || '').trim(),
      location: String(n.location || '').trim(),
      gender: String(n.gender || '').trim(),
      handle: '@' + normName(name).toLowerCase()
    });
  });
  return out;
}
async function generateStrangerRoster(chars, want, exclude, scope) {
  const persona = buildPersonaBlock((chars || []).slice(0, 3));
  const system = '你是一个社交平台（类似 Instagram / 微博）的用户运营助手，负责构思平台上的普通陌生用户。他们不属于用户的熟人圈子，只是活跃在这个开放平台上的路人网友，均为成年人。' + ADULT_PLATFORM_NOTE;
  const userMsg = persona +
    '\n\n请生成 ' + (want || 8) + ' 个活跃在该平台的陌生用户（不是用户的熟人、不是朋友的朋友，就是开放平台上的普通网友）。\n' +
    '要求：\n' +
    '- 账号昵称真实自然且多元：可以是中国网友的昵称/网名（如「摄影师阿澈」「深夜写诗的人」），也可以是英文或生活化账号（如 "luna.bakes"、"trail_mark"）；外国网友的昵称要符合该国语言和文化习惯；\n' +
    '- 昵称必须有真实网名逻辑，禁止随手敲无意义字母串（如 xkwq、asdf、zzz123）；\n' +
    '- 每个人设、兴趣、职业、地域都不同，覆盖摄影、美食、旅行、健身、读书、游戏、音乐、职场、宠物等多元话题；\n' +
    '- 严禁「陌生人、网友、路人甲、新朋友、某人、测试用户」这类占位名；\n' +
    '- 不要与这些已有名字重复：' + ((exclude || []).join('、') || '（无）') + '。\n\n' +
    '严格输出 JSON 数组（不要 markdown、不要解释），格式：\n' +
    '[{"name":"luna.bakes","setting":"热爱烘焙的插画师，常在深夜分享甜品","location":"上海","gender":"女"}]';
  const raw = await callChatApi([{ role: 'system', content: system }, { role: 'user', content: userPersonaBlock() + '\n\n' + userMsg }], 'sub');
  return parseStrangerRoster(raw, exclude);
}
// 确保某个作者的陌生用户池至少有 min 个；force 时重新现场生成（不复用旧名单）。
async function ensureStrangerRoster(chars, min, exclude, scope, force) {
  let list = strangerRosterList(scope);
  if (!force && list.length >= (min || 6)) return list;
  // 绑定角色名不能被当成陌生网友，否则评论会被 char 过滤规则删掉。
  const allCharNames = getSelectableChars().map(c => c && c.name).filter(Boolean);
  const ex = allCharNames.concat(exclude || [], list.map(s => s.name));
  try {
    const more = await generateStrangerRoster(chars, Math.max(8, (min || 6) - list.length + 4), ex, scope);
    if (more.length) {
      saveStrangerRoster((force ? more : list.concat(more)).slice(0, 24), scope);
    }
    // 生成失败/为空时保留旧名单，至少还有网友能评论，不会只剩作者自己。
  } catch (e) {}
  return strangerRosterList(scope);
}
function pickStrangers(n, exclude, scope) {
  const ex = (exclude || []).map(normName);
  const pool = strangerRosterList(scope).filter(s => ex.indexOf(normName(s.name)) === -1);
  return pickRandom(pool, n);
}

// 可选择的角色：当前 user 绑定的普通 char、NPC、小号都出现在生成选择弹窗里。
function getSelectableChars() {
  return (currentUserChars || []).filter(c => c && c.name && !c.nanoAssistant);
}

function parseNpcRoster(raw, chars) {
  const text = String(raw || '').replace(/```[a-zA-Z]*/g, '').trim();
  let arr = null;
  const m = text.match(/\[[\s\S]*\]/);
  if (m) { try { arr = JSON.parse(m[0]); } catch (e) { arr = null; } }
  const block = (chars || []).map(c => c && c.name).filter(Boolean);
  block.push(userProfile.name);
  const out = [];
  (Array.isArray(arr) ? arr : []).forEach(n => {
    if (!n) return;
    const name = String(n.name || '').trim();
    if (isGenericNpcName(name)) return;
    if (block.some(b => normName(b) === normName(name))) return;
    out.push({
      id: 'npc_' + normName(name), name: name,
      relation: String(n.relation || '').trim(),
      setting: String(n.setting || '').trim(),
      gender: String(n.gender || '').trim()
    });
  });
  return out;
}

async function generateNpcRoster(chars, want, scope) {
  let persona = buildPersonaBlock(chars);
  const memText = await loadCharMemoryText(chars).catch(() => '');
  if (memText) persona += '\n\n【角色长期记忆（优先从这里提到的真实人物取材）】\n' + memText.slice(0, 2400);
  const userExtra = userProfile && (userProfile.persona || userProfile.desc || userProfile.bio || userProfile.setting);
  if (userProfile && userProfile.name) {
    persona += '\n\n【用户本人】' + userProfile.name + (userExtra ? ('：' + String(userExtra).slice(0, 600)) : '');
  }
  const system = '你是一个世界观设定助手，只负责根据角色人设、世界书与长期记忆，推断与该角色/用户有现实社会关系的具体人物（朋友、同学、同事、家人、邻居等）。必须给出真实感强的完整姓名，严禁使用「旅行者、咖啡店老板、新朋友、路人、X女士、阿明」这类通用占位称呼。所有人物均为成年人。' + ADULT_PLATFORM_NOTE;
  const allCharNames = getSelectableChars().map(c => c && c.name).filter(Boolean);
  const allCharKeys = new Set(allCharNames.map(normName));
  // 历史用过的名字（同一角色/同一 scope）：必须换新，不要让同一批人反复出现。
  const usedNames = loadUsedNpcNames(scope);
  const usedKeys = new Set(usedNames.map(normName));
  const userMsg = persona +
    '\n\n请列出 ' + (want || 5) + ' 个与上面这些角色或用户本人真实相识的具体人物（他们可能是同事/同学/朋友/家人/邻居/合作方等），供社交论坛互动使用。\n' +
    '要求：\n' +
    '- 每个名字必须是现实中正常的完整姓名（如「李思雨」「刘媛」「陈子豪」），不要用职业或关系当名字；\n' +
    '- 必须贴合上面的世界观、人设与记忆，优先使用记忆/世界书里已经出现过的人；全新人物也要说明 TA 与哪个角色、什么关系；\n' +
    '- 不要与上面已有的角色重名；也绝对不能使用这些已有角色名：' + (allCharNames.join('、') || '（无）') + '；\n' +
    (usedNames.length ? ('- 必须换一批新面孔，不要使用这些已经出现过的名字：' + usedNames.slice(-60).join('、') + '；\n') : '') +
    '- 不要与最近出现过的网友/朋友重名。\n\n' +
    '严格输出 JSON 数组（不要 markdown、不要解释），格式：\n' +
    '[{"name":"李思雨","relation":"XX的大学同学","setting":"一句话性格与背景","gender":"女"}]';
  const raw = await callChatApi([{ role: 'system', content: system }, { role: 'user', content: userPersonaBlock() + '\n\n' + userMsg }], 'sub');
  // 生成时排除所有绑定角色（char/NPC/小号），否则评论会被当成「char 互评」过滤掉。
  let list = parseNpcRoster(raw, chars).filter(n => n && !allCharKeys.has(normName(n.name)));
  // 模型没按要求避开时，本地再过滤一次，保证不会一直是同几个人。
  if (usedKeys.size) list = list.filter(n => !usedKeys.has(normName(n.name)));
  // 不再写入固定 NPC 库：每次生成只把这批随机 NPC 用于本次调用。
  // 仅保留一个页面内存池，方便当前页面的评论头像/资料查找；刷新/重开即丢失。
  if (list.length) {
    rememberUsedNpcNames(scope, list.map(function (n) { return n && n.name; }).filter(Boolean));
    list.forEach(function (n) {
      if (!n || !n.name) return;
      var key = normName(n.name);
      if (!transientNpcs.some(function (x) { return normName(x.name) === key; })) transientNpcs.push(n);
    });
    if (transientNpcs.length > 80) transientNpcs.splice(0, transientNpcs.length - 80);
    // 按作者保存一份，下一次生成失败时还能用上一批熟人兜底。
    if (scope) {
      try { saveNpcRoster(list.slice(0, 16), (chars || []).map(c => c && (c.id || c.name)).filter(Boolean), scope); } catch (e) {}
    }
  }
  return list;
}

function findCharByName(list, name) {
  if (!name) return null;
  const key = normName(name);
  return (list || []).find(c => c && c.name && normName(c.name) === key) || null;
}

function findNpcByName(npcs, name) {
  if (!name) return null;
  const key = normName(name);
  return (npcs || []).find(c => c && c.name && normName(c.name) === key) || null;
}

function resolveAuthor(name, chars, npcs, strangers) {
  const direct = findCharByName(chars, name) ||
    findNpcByName(npcs, name) ||
    (strangers ? findNpcByName(strangers, name) : null) ||
    findStrangerByName(name);
  if (direct) return direct;
  const stripped = stripNameDecor(name);
  if (stripped && stripped !== String(name == null ? '' : name).trim()) {
    const s = findCharByName(chars, stripped) ||
      findNpcByName(npcs, stripped) ||
      (strangers ? findNpcByName(strangers, stripped) : null) ||
      findStrangerByName(stripped);
    if (s) return s;
  }
  const all = (chars || []).concat(npcs || []).concat(strangers || []);
  const hit = matchAllowed(name, all.map(c => c && c.name).filter(Boolean));
  return hit ? (all.find(c => c && c.name === hit) || null) : null;
}

// ==================== AI 评论互动解析 ====================
// 帖子下已经出现过的参与者（作者之外的评论者 / 被回复者）
function postParticipantNames(post) {
  const out = [];
  ((post && post.comments) || []).forEach(c => {
    if (c && c.user) out.push(c.user);
    (c && c.replies || []).forEach(r => { if (r && r.user) out.push(r.user); });
  });
  return out;
}

// 评论区可用名单：发帖人 + 已有参与者 + 好友/NPC/陌生网友
// char 之间绝对不互动：只有用户本人发的帖子，char 才能以评论者身份出现。
function buildCommenterPool(post, bound, npcs, strangers) {
  const authorName = post && post.user;
  const isUserAuthor = insIsMinePost(post) || normName(authorName) === normName(userProfile.name);
  // 用全部角色判断「是不是 char」，避免某个其它 char 不在本次 bound 里就漏进评论区。
  const charNameSet = new Set(getSelectableChars().map(c => c && c.name).filter(Boolean).map(normName));
  const pool = [], seen = {};
  function add(n) {
    if (!n || insIsMyName(n) || seen[normName(n)]) return;
    seen[normName(n)] = 1; pool.push(n);
  }
  if (authorName) add(authorName);
  postParticipantNames(post).slice(-20).forEach(n => {
    // char 帖子里，已有参与者中的其它 char 不再放回名单，避免越滚越串。
    if (!isUserAuthor && charNameSet.has(normName(n)) && normName(n) !== normName(authorName)) return;
    add(n);
  });
  (bound || []).forEach(c => {
    if (!c || !c.name) return;
    if (normName(c.name) === normName(authorName)) return;
    // 只有用户本人发的帖子，char 才能评论用户；char/NPC 帖子里其它 char 一律不出现。
    if (isUserAuthor) add(c.name);
  });
  (npcs || []).forEach(c => { if (c && c.name) add(c.name); });
  (strangers || []).forEach(c => add(c && c.name));
  return pool;
}

function filterInsKnownReplies(list, post, bound, npcs, strangers) {
  const authorName = post && post.user;
  const isUserAuthor = insIsMinePost(post) || normName(authorName) === normName(userProfile.name);
  const charNameSet = new Set(getSelectableChars().map(c => c && c.name).filter(Boolean).map(normName));
  return (list || []).filter(c => {
    if (!c || !c.user) return false;
    const commenterIsChar = charNameSet.has(normName(c.user));
    const isAuthor = commenterIsChar && normName(c.user) === normName(authorName);
    // char 发的帖子：除作者本人外，其它 char 一个都不许出现。
    if (!isUserAuthor && commenterIsChar && !isAuthor) return false;
    // char 不能回复/点名另一个 char；用户和 NPC 不受限。
    if (commenterIsChar && c.toUser && charNameSet.has(normName(c.toUser)) && normName(c.toUser) !== normName(c.user)) return false;
    return true;
  });
}

function parseCommentLines(raw) {
  const out = [];
  String(raw || '').replace(/```[a-zA-Z]*/g, '').split(/\r?\n/).forEach(line => {
    let s = line.trim().replace(/^\s*(?:\d+[.、)]|[-*·])\s*/, '');
    if (!s || /^(LIKES|点赞)\s*[:：]/i.test(s)) return;
    const parts = s.split(/[|｜]/);
    if (parts.length >= 3) {
      out.push({ user: parts[0].trim(), toUser: parts[1].trim(), text: parts.slice(2).join('|').trim() });
    } else if (parts.length === 2) {
      out.push({ user: parts[0].trim(), text: parts[1].trim() });
    } else {
      const m = s.match(/^([^：:|｜]{1,20})\s*[：:]\s*([\s\S]+)$/);
      if (m) out.push({ user: m[1].trim(), text: m[2].trim() });
    }
  });
  return out.filter(c => c.user && c.text);
}

function splitInsReplySections(raw) {
  const out = { comments: [], votes: [], chain: [], dms: [] };
  let cur = 'comments';
  const header = /^\s*(?:[#=\-*]{0,3}\s*)?(?:[【\[]?\s*(投票互动|投票|poll|接龙互动|接龙|私信互动|私信|dm)\s*[】\]]?)\s*[:：]?\s*[#=\-*]{0,3}\s*$/i;
  const inline = /^\s*(?:[【\[]?\s*(投票互动|投票|poll|接龙互动|接龙|私信互动|私信|dm)\s*[】\]]?)\s*[:：]\s*(.+)$/i;
  String(raw || '').replace(/```[a-zA-Z]*/g, '').replace(/\r/g, '').split('\n').forEach(function (line) {
    const m = line.match(header);
    if (m) {
      const k = String(m[1] || '').toLowerCase();
      cur = (k === '投票' || k === '投票互动' || k === 'poll') ? 'votes'
        : ((k === '接龙' || k === '接龙互动') ? 'chain' : 'dms');
      return;
    }
    const im = line.match(inline);
    if (im) {
      const k = String(im[1] || '').toLowerCase();
      const dest = (k === '投票' || k === '投票互动' || k === 'poll') ? 'votes'
        : ((k === '接龙' || k === '接龙互动') ? 'chain' : 'dms');
      if (String(im[2] || '').trim()) out[dest].push(String(im[2]).trim());
      return;
    }
    if (cur === 'comments') out.comments.push(line);
    else if (String(line || '').trim()) out[cur].push(String(line).trim());
  });
  return { commentText: out.comments.join('\n'), votes: out.votes, chain: out.chain, dms: out.dms };
}

function insContactByName(name) {
  const n = normName(name);
  return friends.concat(strangers).find(function (c) { return c && normName(c.name) === n; }) || null;
}

function insBlockedKeySet(post) {
  const keys = new Set();
  ((post && post.hideChars) || []).forEach(function (m) {
    if (!m) return;
    if (typeof m === 'string') { keys.add(normName(m)); keys.add(String(m)); return; }
    if (m.name) keys.add(normName(m.name));
    if (m.id != null) { keys.add(String(m.id)); keys.add(normName(m.id)); }
  });
  return keys;
}
function insNameBlocked(keys, name) {
  if (!keys || !keys.size || !name) return false;
  return keys.has(normName(name)) || keys.has(String(name));
}

function applyInsReplyExtras(post, extras, pool) {
  const voted = [];
  const joined = [];
  const dmContacts = [];
  const blocked = insBlockedKeySet(post);
  const allChars = getSelectableChars();
  const charNameSet = new Set(allChars.map(function (c) { return c && c.name; }).filter(Boolean).map(normName));
  const allowed = new Set();
  (pool || []).forEach(function (n) { if (n) allowed.add(normName(n)); });
  (post.comments || []).forEach(function (c) { if (c && c.user) allowed.add(normName(c.user)); });
  let altKnown = null;
  if (post.accountIsAlt) {
    const alt = insAltAccounts.find(function (a) { return String(a.id) === String(post.accountId); });
    altKnown = new Set((post.accountKnownCharIds || (alt && alt.knownCharIds) || []).map(function (x) {
      const c = allChars.find(function (y) { return String(y.id) === String(x) || String(y.name) === String(x); });
      return normName(c ? c.name : x);
    }));
  }
  const okayName = function (n) {
    if (!n || insIsMyName(n)) return false;
    if (insNameBlocked(blocked, n)) return false;
    const isChar = charNameSet.has(normName(n));
    if (isChar) {
      if (altKnown && !altKnown.has(normName(n))) return false;
      return allowed.has(normName(n)) || !!insContactByName(n);
    }
    if (isGenericNpcName(n)) return false;
    // 非 char（NPC/陌生网友）：名单里的或模型现场虚构的都可以私信，后续按新陌生人建档。
    return true;
  };
  if (post.poll && Array.isArray(post.poll.options)) {
    (extras.votes || []).slice(0, 3).forEach(function (line) {
      const parts = String(line).split(/[|｜]/);
      const name = String(parts[0] || '').trim();
      const opt = String(parts.slice(1).join('|') || '').trim();
      if (!okayName(name) || !opt) return;
      let idx = post.poll.options.findIndex(function (o) { return String(o && o.text || '').trim() === opt; });
      if (idx < 0 && /^\d+$/.test(opt)) idx = Number(opt) - 1;
      if (idx < 0 || idx >= post.poll.options.length) return;
      const o = post.poll.options[idx];
      if (!Array.isArray(o.votes)) o.votes = [];
      if (!o.votes.some(function (v) { return normName(v) === normName(name); })) {
        o.votes.push(name);
        voted.push(name);
      }
    });
  }
  if (post.chain) {
    if (!Array.isArray(post.chain.entries)) post.chain.entries = [];
    (extras.chain || []).slice(0, 2).forEach(function (line) {
      const parts = String(line).split(/[|｜]/);
      const name = String(parts[0] || '').trim();
      const text = String(parts.slice(1).join('|') || '').trim();
      if (!okayName(name)) return;
      if (post.chain.entries.some(function (e) { return normName(e.name) === normName(name); })) return;
      post.chain.entries.push({ name: name, text: text || '我也来', at: Date.now() });
      joined.push(name);
    });
  }
  (extras.dms || []).slice(0, 2).forEach(function (line) {
    const parts = String(line).split(/[|｜]/);
    const name = String(parts[0] || '').trim();
    const text = String(parts.slice(1).join('|') || '').trim();
    if (!okayName(name) || !text) return;
    let contact = insContactByName(name);
    if (!contact) {
      if (charNameSet.has(normName(name))) return;
      contact = {
        id: 's_' + Date.now() + '_' + Math.floor(Math.random() * 999),
        name: name, handle: '@' + normName(name).toLowerCase(),
        preview: text.slice(0, 40), time: '刚刚', verified: false,
        setting: '', gender: ''
      };
      strangers.push(contact);
      insHist(contact.id);
      if (strangers.length > 40) strangers = strangers.slice(0, 40);
    }
    insHist(contact.id).push({ from: 'in', type: 'text', text: text });
    contact.preview = text;
    contact.time = '刚刚';
    if (!insIsReadingChat(contact.id)) insMarkUnread(contact.id);
    dmContacts.push(contact);
  });
  if (voted.length || joined.length || dmContacts.length) {
    try { saveInsChatState(); } catch (e) {}
    try { renderDMList(); } catch (e) {}
    try {
      if (currentChatUser && dmContacts.some(function (c) { return String(c.id) === String(currentChatUser.id); })) renderChatBody();
    } catch (e) {}
  }
  return { voted: voted, joined: joined, dms: dmContacts };
}

function filterCommentList(list, authorName, allowedNames, existingNames) {
  const allowedList = [];
  (allowedNames || []).forEach(n => {
    const nm = (n && n.name) ? n.name : n;
    if (nm && allowedList.indexOf(nm) === -1) allowedList.push(nm);
  });
  if (authorName && allowedList.indexOf(authorName) === -1) allowedList.push(authorName);

  // 只有评论区里真正发过言的人才能成为回复对象：作者/用户没留言时不能被回复。
  const targets = {};
  function addTarget(n) { if (n) targets[normName(n)] = n; }
  (existingNames || []).forEach(addTarget);
  (list || []).forEach(c => { if (c && c.user) addTarget(c.user); });

  // 名单外的名字：优先接受模型现场虚构的 NPC/网友，避免为了花名册再调一次 API。
  const kept = [];
  (list || []).forEach((c) => {
    if (!c || !c.user || !String(c.text || '').trim()) return;
    let canonUser = matchAllowed(c.user, allowedList);
    if (!canonUser) {
      const rawUser = String(c.user || '').trim().replace(/^@+/, '');
      const knownChar = getSelectableChars().some(function (ch) { return ch && normName(ch.name) === normName(rawUser); });
      if (!rawUser || knownChar || isGenericNpcName(rawUser)) return;
      // 名单不足时允许模型现场虚构 NPC/网友，避免为了花名册再单独调用一次 API。
      canonUser = rawUser;
    }
    if (insIsMyName(canonUser)) return;
    let text = String(c.text || '').trim();
    let to = c.toUser;
    if (!to) {
      const m = text.match(/^(?:回复|@)\s*([^\s：:，,、]{1,20})\s*[：:，,]?\s*([\s\S]+)$/);
      if (m) { to = m[1].trim(); text = m[2].trim(); }
    }
    const o = { user: canonUser, text: text };
    if (to) {
      const canonTo = matchAllowed(to, allowedList);
      let resolvedTo = targets[normName(to)] || (canonTo ? targets[normName(canonTo)] : null) || canonTo;
      if (!resolvedTo) {
        const rawTo = String(to || '').trim().replace(/^@+/, '');
        const knownChar = getSelectableChars().some(function (ch) { return ch && normName(ch.name) === normName(rawTo); });
        if (rawTo && !insIsMyName(rawTo) && !knownChar && !isGenericNpcName(rawTo)) {
          resolvedTo = rawTo;
        }
      }
      if (resolvedTo && normName(resolvedTo) !== normName(canonUser)) o.toUser = resolvedTo;
    }
    kept.push(o);
  });
  return kept;
}

// 找到用户在这条帖子下回复过的人（用于刷新时强制对方回应）
function insUserReplyTargets(post) {
  const uk = normName(insPostOwnerName(post));
  const targets = [];
  (post.comments || []).forEach(c => {
    if (!c) return;
    (c.replies || []).forEach(r => {
      if (!r || normName(r.user) !== uk) return;
      const m = String(r.text || '').match(/^\s*回复\s*([^：:，,、\s]{1,30})\s*[：:，,]/);
      if (m && m[1]) targets.push(m[1].trim());
    });
  });
  return targets;
}
function insHasUserComment(post) {
  const uk = normName(insPostOwnerName(post));
  return (post.comments || []).some(c => c && (normName(c.user) === uk || (c.replies || []).some(r => r && normName(r.user) === uk)));
}
// 用户在这条帖子下的每条评论/回复，按时间顺序配对后，返回还没被回应的那些。
// 一条回复只抵消一条用户评论，避免用户连发多条时只回第一条。
function insPendingUserComments(post) {
  const uk = normName(insPostOwnerName(post));
  const out = [];
  ((post && post.comments) || []).forEach(c => {
    if (!c) return;
    const queue = [];
    if (normName(c.user) === uk) {
      queue.push({ commentId: c.id, threadId: c.id, replyIndex: -1, target: '', text: String(c.text || '').trim() });
    }
    (c.replies || []).forEach((r, ri) => {
      if (!r) return;
      const m = String(r.text || '').match(/^\s*回复\s*([^：:，,、]{1,30})\s*[：:，,]\s*([\s\S]*)$/);
      if (normName(r.user) === uk) {
        queue.push({
          commentId: c.id, threadId: c.id, replyIndex: ri,
          target: m ? m[1].trim() : '',
          text: (m ? m[2] : (r.text || '')).trim()
        });
        return;
      }
      const toMe = (r.toUser && normName(r.toUser) === uk) || (m && normName(m[1].trim()) === uk);
      if (toMe && queue.length) queue.shift();
    });
    queue.forEach(x => out.push(x));
  });
  return out.filter(x => x.text);
}
function insUserCommentTexts(post) {
  return insPendingUserComments(post).map(x => x.text);
}
// 用户连发多条评论时，必须逐条、一对一回复：缺哪条就用本地短句兜底。
async function ensureInsUserReplies(post, parsed, pool, persona, pending) {
  const list = Array.isArray(pending) ? pending : insPendingUserComments(post);
  if (!list.length) return parsed;
  const ownerName = insPostOwnerName(post);
  const uk = normName(ownerName);
  const poolNames = (pool || []).filter(n => n && normName(n) !== uk);
  const authorName = post.user;
  function knownName(n) {
    return !!(n && normName(n) !== uk &&
      (normName(n) === normName(authorName) || poolNames.some(x => normName(x) === normName(n))));
  }
  function expectedFor(c) {
    if (c.target && knownName(c.target)) return c.target;
    if (authorName && normName(authorName) !== uk) return authorName;
    return poolNames.find(n => normName(n) !== normName(authorName)) || '';
  }
  const out = (parsed || []).slice();
  const used = {};
  const localReplies = ['看到啦', '哈哈哈', '好家伙', '这个我懂', '刚看到'];
  list.forEach((pc, pi) => {
    const expected = expectedFor(pc);
    if (!expected) return;
    let hit = -1;
    for (let i = 0; i < out.length; i++) {
      if (used[i]) continue;
      const c = out[i];
      if (!c || normName(c.toUser || '') !== uk) continue;
      if (normName(c.user || '') === normName(expected)) { hit = i; break; }
    }
    if (hit > -1) { used[hit] = 1; return; }
    out.push({
      user: expected,
      toUser: ownerName,
      text: localReplies[(pi + Math.floor(Math.random() * localReplies.length)) % localReplies.length]
    });
  });
  return out;
}

// 把「评论者|回复对象|内容」结果写入帖子的评论区（回复挂在被回复者的评论下）
// pendingUser：这次待回复的用户评论队列。回复用户时按队列一条对一条挂到对应评论下，
// 不再统统塞进「第一条用户评论」里。
function appendInteractions(post, parsed, npcPool, pendingUser) {
  const pendingQueue = (pendingUser || []).slice();
  // 把本次用到的 NPC 资料随帖子保存（不建全局库）：重开页面后仍能按名字找到头像/关系。
  try {
    if (npcPool && npcPool.length) {
      var mentioned = {};
      (parsed || []).forEach(function (c) {
        if (c && c.user) mentioned[normName(c.user)] = 1;
        if (c && c.toUser) mentioned[normName(c.toUser)] = 1;
      });
      var seen = {};
      var profiles = (post.npcProfiles || []).slice();
      profiles.forEach(function (n) { if (n && n.name) seen[normName(n.name)] = 1; });
      npcPool.forEach(function (n) {
        if (!n || !n.name || !mentioned[normName(n.name)] || seen[normName(n.name)]) return;
        seen[normName(n.name)] = 1;
        profiles.push({ name: n.name, relation: n.relation || '', setting: n.setting || '', gender: n.gender || '' });
      });
      if (profiles.length) post.npcProfiles = profiles;
    }
  } catch (e) {}
  if (!post.comments) post.comments = [];
  const stamp = Date.now() + '_' + Math.floor(Math.random() * 9999);
  (parsed || []).forEach((c, i) => {
    if (!c || !c.user || !String(c.text || '').trim()) return;
    if (c.toUser && normName(c.toUser) !== normName(c.user)) return;
    post.comments.push({ id: stamp + '_t' + i, user: c.user, text: String(c.text).trim(), replies: [] });
  });
  (parsed || []).forEach((c, i) => {
    if (!c || !c.user || !String(c.text || '').trim()) return;
    if (!c.toUser || normName(c.toUser) === normName(c.user)) return;
    const to = c.toUser;
    const isToUser = normName(to) === normName(insPostOwnerName(post));
    let target = null;
    // 回复用户：按待回复队列一一对应到那条用户评论所在的楼层。
    if (isToUser && pendingQueue.length) {
      const pc = pendingQueue.shift();
      target = post.comments.find(x => String(x.id) === String(pc.threadId));
    }
    // 只有非用户目标才按名字找楼层；否则多出来的「回复用户」会再次全塞进第一条用户评论。
    if (!target && !isToUser) target = post.comments.find(x => normName(x.user) === normName(to));
    if (!target && !isToUser) target = post.comments.find(x => (x.replies || []).some(r => normName(r.user) === normName(to)));
    if (target) {
      if (!target.replies) target.replies = [];
      target.replies.push({ user: c.user, text: '回复 ' + to + '：' + String(c.text).trim() });
    } else {
      post.comments.push({ id: stamp + '_r' + i, user: c.user, text: String(c.text).trim(), replies: [] });
    }
  });
}

function formatCommentLine(c) {
  const base = c.user + '：' + c.text;
  const reps = (c.replies || []).map(r => '  ↳ ' + r.text).join(' ');
  return base + (reps ? ' ' + reps : '');
}

// 找出最近帖子里反复出现的两字词/梗（如「吉他」「弦断」），明确要求模型换素材。
function insRepeatedMotifs(texts, limit) {
  const list = (texts || []).map(t => String(t || '')).filter(Boolean);
  if (list.length < 2) return '';
  const STOP = '今天 昨天 明天 现在 刚刚 已经 还是 就是 不是 没有 觉得 感觉 真的 有点 一点 一个 这个 那个 我们 你们 他们 自己 什么 怎么 这么 那么 可以 因为 所以 但是 然后 如果 时候 出来 起来 下去 上来 看到 知道 东西 事情 地方 朋友 一起 开始 结束 最后 应该 可能 不会 不要 不能 还有 以及 而且 或者 虽然 不过 其实 本来 后来 突然 一直 总是 每天 下次 这次'.split(/\s+/);
  const stop = new Set(STOP);
  const freq = {};
  list.forEach(t => {
    const clean = t.replace(/[^\u4e00-\u9fa5]/g, '');
    const seen = new Set();
    for (let i = 0; i < clean.length - 1; i++) {
      const g = clean.slice(i, i + 2);
      if (!g || stop.has(g) || seen.has(g)) continue;
      seen.add(g);
      freq[g] = (freq[g] || 0) + 1;
    }
  });
  const need = Math.max(2, Math.ceil(list.length * 0.6));
  return Object.keys(freq).filter(g => freq[g] >= need)
    .sort((a, b) => freq[b] - freq[a])
    .slice(0, limit || 8).join('、');
}

// 清理历史 char↔char 互动：绝对禁止 char 互评论/回复/点赞，即使用户人设里写了认识也不放开。
function sanitizeCharInteractionsIns() {
  const chars = getSelectableChars();
  const byName = {};
  chars.forEach(c => { if (c && c.name) byName[normName(c.name)] = c; });
  if (!Object.keys(byName).length) return false;
  const charSet = new Set(Object.keys(byName));
  let changed = false;
  (posts || []).forEach(p => {
    if (!p) return;
    const authorIsChar = charSet.has(normName(p.user));
    const isUserPost = insIsMinePost(p) || insIsMyName(p.user);
    // 要删掉一条评论时，把用户/作者在它下面的回复救出来，避免连用户自己发的内容一起消失。
    const rescueUserReplies = function(c) {
      (c && c.replies || []).forEach(r => {
        if (!r || r.__drop || r.__rescued) return;
        const ru = normName(r.user);
        if (!insIsMyName(r.user) && !(authorIsChar && ru === normName(p.user))) return;
        r.__rescued = true;
        p.comments.push({
          id: 'c_rescue_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          user: r.user, text: r.text || '', replies: []
        });
        changed = true;
      });
    };
    (p.comments || []).forEach(c => {
      if (!c) return;
      const commenterIsChar = charSet.has(normName(c.user));
      const isAuthorComment = authorIsChar && normName(c.user) === normName(p.user);
      // 非用户帖子：除作者本人外，其它 char 一个都不许评论。
      if (!isUserPost && commenterIsChar && !isAuthorComment) { rescueUserReplies(c); c.__drop = true; changed = true; }
      // char 不能回复/点名另一个 char。
      if (commenterIsChar && c.toUser && charSet.has(normName(c.toUser)) && normName(c.toUser) !== normName(c.user)) {
        rescueUserReplies(c); c.__drop = true; changed = true;
      }
      (c.replies || []).forEach(r => {
        if (!r) return;
        const replyIsChar = charSet.has(normName(r.user));
        const isAuthorReply = authorIsChar && normName(r.user) === normName(p.user);
        if (!isUserPost && replyIsChar && !isAuthorReply) { r.__drop = true; changed = true; }
        if (replyIsChar && r.toUser && charSet.has(normName(r.toUser)) && normName(r.toUser) !== normName(r.user)) {
          r.__drop = true; changed = true;
        }
      });
      if (c.replies) c.replies = c.replies.filter(r => r && !r.__drop);
    });
    const before = (p.comments || []).length;
    p.comments = (p.comments || []).filter(c => !c.__drop);
    if (p.comments.length !== before) changed = true;
    // 「回复xxx」必须是 xxx 真的在这条帖子下发过评论；否则清掉回复前缀，保留正文。
    if (p.comments.length) {
      const participants = new Set();
      p.comments.forEach(c => {
        if (c && c.user) participants.add(normName(c.user));
        (c && c.replies || []).forEach(r => { if (r && r.user) participants.add(normName(r.user)); });
      });
      p.comments.forEach(c => {
        (c && c.replies || []).forEach(r => {
          if (!r || !r.text) return;
          const m = String(r.text).match(/^回复\s*([^：:]{1,30})\s*[：:]\s*([\s\S]*)$/);
          if (m && m[1] && !participants.has(normName(m[1].trim()))) { r.text = m[2]; changed = true; }
        });
      });
    }
    // char 发的帖子：点赞者里不能出现其它 char。
    if (authorIsChar && Array.isArray(p.likedBy)) {
      const beforeLikes = p.likedBy.length;
      p.likedBy = p.likedBy.filter(n => !charSet.has(normName(n)));
      const removed = beforeLikes - p.likedBy.length;
      if (removed > 0) {
        changed = true;
        p.likes = Math.max(0, (Number(p.likes) || 0) - removed);
      }
    }
  });
  return changed;
}

async function generateCommentsForPost(post, bound, npcs, strangers, limit, socialContext) {
  // 小号只让绑定的 char 互动；被「提醒谁看」选中的 char 必须加入；被「谁不能看」屏蔽的 char 不出现。
  const __blocked = insBlockedKeySet(post);
  const __allChars = getSelectableChars();
  const __charNameSet = new Set(__allChars.map(function (c) { return c && c.name; }).filter(Boolean).map(normName));
  const __mustAll = (Array.isArray(post.mustChars) ? post.mustChars : []).filter(function (m) {
    if (!m) return false;
    return !insNameBlocked(__blocked, m.name || m.id) && !insNameBlocked(__blocked, m.id);
  });
  const __must = __mustAll;
  const __mustIds = new Set(__must.map(function (m) { return String((m && (m.id || m.name)) || ''); }));
  const __postAlt = post.accountIsAlt
    ? (insAltAccounts.find(function (a) { return String(a.id) === String(post.accountId); }) || currentInsAccount())
    : null;
  if (__postAlt) {
    const __known = new Set((__postAlt.knownCharIds || []).map(String));
    bound = __allChars.filter(function (c) {
      if (!c || !c.name) return false;
      if (insNameBlocked(__blocked, c.name) || insNameBlocked(__blocked, c.id)) return false;
      const id = String(c.id || c.name);
      return __known.has(id) || __known.has(String(c.name)) || __mustIds.has(id) || __mustIds.has(String(c.name));
    });
  } else {
    bound = (bound || []).filter(function (c) {
      return c && c.name && !insNameBlocked(__blocked, c.name) && !insNameBlocked(__blocked, c.id);
    });
  }
  npcs = (npcs || []).filter(function (n) { return n && n.name && !insNameBlocked(__blocked, n.name); });
  strangers = (strangers || []).filter(function (n) { return n && n.name && !insNameBlocked(__blocked, n.name); });
  const pool = buildCommenterPool(post, bound, npcs, strangers).filter(function (n) {
    return !insNameBlocked(__blocked, n);
  }).filter(function (n) {
    // 小号帖：未绑定的 char 不能混进来（NPC/陌生网友可以）。
    if (!__postAlt) return true;
    if (!__charNameSet.has(normName(n))) return true;
    const idMatch = __allChars.some(function (c) {
      if (!c || normName(c.name) !== normName(n)) return false;
      const id = String(c.id || c.name);
      return (__postAlt.knownCharIds || []).map(String).indexOf(id) > -1 || __mustIds.has(id) || __mustIds.has(String(c.name));
    });
    return idMatch && !insIsMyName(n);
  });
  if (!pool.length) return 0;
  let canInvent = pool.filter(n => normName(n) !== normName(post.user) && !insIsMyName(n)).length < 3;
  const persona = buildPersonaBlock((bound || []).concat(npcs || []).concat(strangers || []));
  const existing = (post.comments || []).slice(-30).map(formatCommentLine).join('\n');
  const existingNames = postParticipantNames(post);
  const newPool = pool.filter(n => !existingNames.some(x => normName(x) === normName(n)) && normName(n) !== normName(post.user));
  // 只把「还没被回复过」的用户评论列为必答项：每条都必须单独回，不能只回第一条。
  const pendingUser = insPendingUserComments(post);
  const hasUserComment = pendingUser.length > 0;
  const userCommentLines = pendingUser.map((c, i) =>
    'U' + (i + 1) + '｜' + (c.target ? ('用户 回复 ' + c.target) : '用户评论') + '：' + c.text);
  const userTargets = pendingUser.map(c => c.target)
    .filter((n, i, arr) => n && !insIsMyName(n) && arr.indexOf(n) === i);
  let system = '你是一个真实的人类，请同时扮演多个角色以及平台上的普通网友，在社交平台评论区自然地聊天。严格贴合各自人设、关系与世界书，保持活人感，绝不 OOC，禁止 AI 腔、解释和出戏。这是公开平台，评论可以来自熟人也可以来自陌生人：熟人更随意、更亲近；陌生人更直接、更爱玩梗或质疑，而且陌生网友大多用网名/账号名，不必表现得很熟。评论要短、口语、碎片化，像随手打字：可以玩梗、只回一句、只发一个表情或问一个具体细节；不要长评、客套话和升华总结；也不要每条都用同一个梗、同一种句式或复述同一句话。绝不能替用户发言；只有评论区里真正发过评论的人才能被回复。所有角色均为成年人。' + GLOBAL_PLATFORM_NOTE + DIVERSE_PLATFORM_NOTE + ADULT_PLATFORM_NOTE;
  let userMsg = (__postAlt ? '' : userPersonaBlock()) + '\n\n' + persona +
    '\n\n【本帖子可以出现的评论者】\n' + pool.map(n => '· ' + n).join('\n') +
    (canInvent ? '\n名单不足时，你可以为作者现场虚构 2~4 个与 TA 可能认识的 NPC 或陌生网友名字（真实姓名或网名），但绝不能使用用户本人或其它已选角色。' : '') +
    ((!__postAlt && socialContext) ? ('\n\n【世界书 / 长期记忆 / 最近聊天里真实出现过的熟人与 NPC】\n' + socialContext + '\n请优先让其中与用户或角色真实认识的具体人物来评论（名字原样使用），不要把他们写成陌生人；没有合适的人时再虚构。') : '') +
    '\n\n【这条帖子（所有评论必须紧扣它的具体内容，禁止跑题）】\n作者：' + post.user +
    '\n标题：' + (post.title || '（无标题）') + '\n正文：' + (post.body || '（无正文）') +
    (function () {
      const media = normalizePostMedia(post);
      if (!media.length) return '';
      const types = media.map(function (m) { return m.kind === 'live' ? '实况照片' : (m.kind === 'video' ? '视频' : '图片'); });
      return '\n媒体：' + types.join('、') + '（共 ' + media.length + ' 项；配图会随消息一起给你，评论可以自然提到画面细节，但不要编造看不清的东西）';
    })() +
    (post.poll ? ('\n投票：' + post.poll.question + '（选项：' + post.poll.options.map(function (o) { return o.text; }).join(' / ') + '）') : '') +
    (post.chain ? ('\n接龙：' + post.chain.title + (post.chain.entries && post.chain.entries.length ? ('（已接龙：' + post.chain.entries.map(function (e) { return e.name; }).join('、') + '）') : '（还没人接龙）')) : '') +
    ((post.tags && post.tags.length) ? ('\n话题：' + post.tags.map(t => '#' + t).join(' ')) : '') +
    (existing ? ('\n【已有评论（初始回复人，可继续回帖）】\n' + existing) : '') +
    (newPool.length ? ('\n【还没出现过的新回复人】\n' + newPool.map(n => '· ' + n).join('\n')) : '') +
    (hasUserComment ? ('\n【待回复的用户评论（必须逐条、一对一回复）】\n' + userCommentLines.filter(Boolean).join('\n') +
      (userTargets.length ? ('\n用户刚才回复了「' + userTargets.join('、') + '」，被回复的人必须回复用户。') : '')) : '') +
    '\n\n请生成 10 条左右（8~12 条）新的评论互动（数量要够，不要只写两三条；既要回复已有评论，也要有新的人加入）：\n' +
    '- 每条评论都要针对上面帖子的标题/正文/话题来写，可以引用其中的具体词、细节或观点，绝对不要跑题；\n' +
    (__postAlt
      ? '- 除作者本人外，评论可以来自上面「认识小号的 char」，也可以来自 NPC/陌生网友；但绝对不能出现不知道/未绑定的 char，也不要只有 char 私信而没有评论；\n'
      : '- 除作者本人外，至少 4 条评论必须来自 NPC/陌生网友，不能只有作者一个人说话；\n') +
    ((post.accountIsAlt || insIsMinePost(post))
      ? '- 绝对不能以用户身份（发帖人）发表评论；用户已经发过的评论保留，让角色/NPC/网友去回应它；\n'
      : '- 必须包含发帖人「' + post.user + '」的评论，作者要回应评论区；\n') +
    (existingNames.length ? '- 必须包含「初始回复人」（上面已有评论里出现过的人）继续回帖；\n' : '') +
    (newPool.length ? '- 至少 2 条必须来自「新回复人」（上面的新回复人名单）首次加入讨论；\n' : '- 至少 2 条必须是此前没在这条评论区出现过的新评论者；\n') +
    (hasUserComment ? ('- 下面有 ' + pendingUser.length + ' 条待回复的用户评论：必须逐条各生成 1 条回复（U1、U2……一条都不能漏），禁止只回第一条，禁止把多条回复合并到同一条评论下面，也不要只在同一条评论下面连写几句；\n' +
      '- 回复对象统一写「' + (insPostOwnerName(post) || '用户') + '」，但内容必须分别针对对应的那条用户评论；按 U1→U2→… 的顺序输出这些回复；作者和其他网友也可以回复用户/互相接话；\n') : '') +
    '- 回复对象必须是这条帖子评论区里真正发过评论的人；作者本人在评论区没留言时，绝对不能写「回复作者」；不要回复只点赞的人；\n' +
    ((post.accountIsAlt || insIsMinePost(post))
      ? '- 角色可以评论用户；但 char 绝对不能回复、点名或评论另一个 char；NPC 可以评论任何参与者；\n'
      : '- 这条帖子的作者是角色或 NPC：评论区只能出现 NPC/陌生网友和作者本人；其它 char 一个都不许出现；作者本人可以回复评论区里真正发过言的人（用户/NPC/陌生网友）；\n') +
    '- 陌生网友用网名/账号名，语气更像公开平台路人，不要写成很熟的私聊；熟人可以更随意亲近；NPC/陌生网友之间也可以互相回复；\n' +
    '- 评论者优先从上面的名字里选，名字原样使用；名单不足时可按上面的说明虚构 NPC/网友名字；严禁以用户身份发言；\n' +
    '- 每条不超过 25 字，口语化，像真人。\n\n' +
    '严格按下面格式输出（不要编号、不要解释）：\n评论者|回复对象|内容\n（不是回复别人时第二段留空，写成「评论者||内容」）\n\n'
    + '在全部评论之后，可选追加下面这些互动段落；没有的段落直接省略（这些不算评论条数）：\n'
    + (post.poll ? '===投票互动===\n角色名|选项原文字（最多 3 条；必须是评论者名单里的人）\n' : '')
    + (post.chain ? '===接龙互动===\n角色名|接龙内容（最多 2 条；必须是评论者名单里的人）\n' : '')
    + '===私信===\n角色名|私信内容（1~2 条；必须基于这条最新帖子写给发帖人；可以来自 char，也可以来自平台上的陌生网友；小号帖不能由不知道小号的 char 发）';
  const __acc = __postAlt || currentInsAccount();
  const __knownNames = (__acc.knownCharIds || []).map(function (id) {
    const c = __allChars.find(function (x) { return String(x.id) === String(id) || String(x.name) === String(id); });
    return c ? c.name : '';
  }).filter(Boolean);
  if (__postAlt) {
    userMsg += '\n\n【账号身份 · 用户的小号】\n这是用户的小号「' + (__acc.name || post.user) + '」，不是大号。小号人设：' + String(__acc.setting || __acc.bio || '（无）').slice(0, 400) + '\n'
      + '可互动的绑定 char：' + (__knownNames.join('、') || '（无）') + '。\n'
      + '【关键】绑定的 char 默认不认识这个大号背后的人就是用户本人：把小号「' + (__acc.name || post.user) + '」当作平台上独立的人/普通网友来互动，严禁认出 TA 是用户、严禁使用大号「' + userProfile.name + '」的名字、称呼或与大号的共同经历，也不要点破“小号/大号”。\n'
      + '只有在小号人设里明确写了“某个 char 已经认出/知道是我”时，那个 char 才可以知道；人设没写就一律当作不认识、不知道。\n'
      + '同一个 char 不能同时用大号身份和小号身份评论；小号帖下只绑定 char、NPC 和陌生网友可以出现，未绑定 char 一律不出现。\n';
  } else {
    userMsg += '\n\n【账号身份】这是用户的大号「' + userProfile.name + '」，char 按平时和用户的关系评论。\n';
  }
  if (__must.length) {
    userMsg += '【必须互动】以下 char 必须至少评论一条，不能被忽略：' + __must.map(function (m) { return m.name || m.id; }).join('、') + '。\n';
  }
  if (__blocked.size) {
    const __hideNames = [];
    ((post.hideChars) || []).forEach(function (m) {
      const nm = m && (m.name || m.id);
      if (nm && __hideNames.indexOf(String(nm)) < 0) __hideNames.push(String(nm));
    });
    userMsg += '【已屏蔽 · 绝对不能出现】以下 char 被发帖人屏蔽，不能出现在评论区、回复、点赞、投票、接龙或私信里：' + __hideNames.join('、') + '。\n';
  }
  const __acctId = String(post.accountId || 'main');
  const __prevPosts = posts.filter(function (p) { return p && p.id !== post.id && String(p.accountId || 'main') === __acctId; }).slice(-3);
  if (__prevPosts.length) {
    userMsg += '【同一账号最近发过的帖子（避免割裂）】\n' + __prevPosts.map(function (p) {
      return '· ' + (p.title || '（无标题）') + '：' + String(p.body || '').slice(0, 80);
    }).join('\n') + '\n可以自然衔接之前提过的事，但不要重复复述。\n';
  }
  // 一次评论 API 同时生成：约 10 条评论 + 可选的投票/接龙互动 + 1~2 条私信。
  // 不额外补调用、不本地 mock；失败就交给上层提示失败。
  const __allMedia = normalizePostMedia(post).filter(function (m) { return !!m.url; });
  const __baseMessages = [{ role: 'system', content: system }];
  let raw = '';
  if (__allMedia.length) {
    const __content = [{ type: 'text', text: userMsg + '\n\n（帖子配图已全部附在后面，请逐张结合画面内容评论。）' }]
      .concat(__allMedia.map(function (m) { return { type: 'image_url', image_url: { url: m.url } }; }));
    raw = await callChatApi(__baseMessages.concat([{ role: 'user', content: __content }]), 'sub');
  } else {
    raw = await callChatApi(__baseMessages.concat([{ role: 'user', content: userMsg }]), 'sub');
  }
  if (!raw) throw new Error('评论生成没有返回内容');
  const __sections = splitInsReplySections(raw);
  let parsed = filterInsKnownReplies(filterCommentList(parseCommentLines(__sections.commentText), post.user, pool, existingNames), post, bound, npcs, strangers);
  // 被「谁不能看」屏蔽的 char 不能出现在评论区。
  parsed = parsed.filter(c => c && !insNameBlocked(__blocked, c.user) && !insNameBlocked(__blocked, c.toUser));
  // 不做本地补评论：评论/投票/接龙/私信全部来自这一次 API 返回。
  const __extraApplied = applyInsReplyExtras(post, __sections, pool);
  if (!parsed.length && !__must.length && !insHasUserComment(post) && !__extraApplied.voted.length && !__extraApplied.joined.length && !__extraApplied.dms.length) return 0;
  const cap = Math.max(0, limit == null ? 10 : limit);
  // 截断时优先保留「回复用户」的条目，避免多条用户评论的回复被条数上限裁掉。
  const ownerNameForCap = insPostOwnerName(post);
  const uk = normName(ownerNameForCap);
  const toUserReplies = parsed.filter(c => c && normName(c.toUser || '') === uk);
  const restParsed = parsed.filter(c => !(c && normName(c.toUser || '') === uk));
  parsed = restParsed.slice(0, Math.max(0, cap - toUserReplies.length)).concat(toUserReplies);
  // 「提醒谁看」：勾选的 char 必须出现在评论区，模型漏掉时本地补一条紧贴帖子内容的评论。
  __must.forEach(function (m) {
    const nm = m && (m.name || m.id);
    if (!nm || insIsMyName(nm) || insNameBlocked(__blocked, nm)) return;
    if (parsed.some(function (c) { return normName(c.user) === normName(nm); })) return;
    const src = String(post.title || post.body || '').replace(/\s+/g, ' ').trim();
    const snippet = src ? ('「' + src.slice(0, 14) + '」这个我要说两句') : '来啦，这条我得留个言';
    parsed.push({ user: nm, toUser: '', text: snippet });
  });
  if (!parsed.length && !__extraApplied.dms.length) return 0;
  appendInteractions(post, parsed, (npcs || []).concat(strangers || []), pendingUser);
  // 用户发的帖子：所有绑定角色都应该来点赞/捧场，不能只有陌生人评论。
  try {
    const __isMyPost = post.accountIsAlt || insIsMinePost(post) || normName(post.user) === normName(userProfile.name);
    if (__isMyPost) {
      if (!Array.isArray(post.likedBy)) post.likedBy = [];
      (bound || []).forEach(c => {
        if (!c || !c.name) return;
        if (insNameBlocked(__blocked, c.name) || insNameBlocked(__blocked, c.id)) return;
        if (!post.likedBy.some(x => normName(x) === normName(c.name))) post.likedBy.push(c.name);
      });
      post.likedBy = post.likedBy.filter(n => !insNameBlocked(__blocked, n)).slice(0, 10);
      post.likes = Math.max(Number(post.likes) || 0, post.likedBy.length);
    }
  } catch (e) {}
  return parsed.length;
}

// ==================== AI 生成帖子 ====================
async function insAlbumMapForChars(chars) {
  const map = {};
  if (!window.NanoAlbumStore || typeof NanoAlbumStore.listPublicForChar !== 'function') return map;
  for (const c of (chars || [])) {
    if (!c || !c.name) continue;
    const cid = String(c.id || c.name);
    try {
      map[cid] = (await NanoAlbumStore.listPublicForChar(cid)).slice(0, 6);
    } catch (e) { map[cid] = []; }
  }
  return map;
}

function insAlbumTypeLabel(it) {
  try { return NanoAlbumStore.typeLabel(it.type, it.url); } catch (e) { return '图片'; }
}

function attachInsAlbumItems(parsed, albumMap, chars) {
  const byId = {};
  (chars || []).forEach(function (c) {
    if (!c || !c.name) return;
    byId[normName(c.name)] = String(c.id || c.name);
  });
  (parsed || []).forEach(function (p) {
    if (!p || !p.albumId) return;
    const cid = byId[normName(p.author)];
    if (!cid) return;
    const item = (albumMap[cid] || []).find(function (it) {
      return it && String(it.id) === String(p.albumId) && it.share !== 'private';
    });
    if (item) p.albumItem = item;
  });
}

function buildForumPrompt(chars, npcs, strangers, recent, opts) {
  opts = opts || {};
  const tag = opts.tag || '';
  const desc = opts.desc || '';
  const charList = (chars || []).filter(c => c && c.name);
  const npcList = (npcs || []).filter(c => c && c.name);
  const strangerList = (strangers || []).filter(c => c && c.name);
  const strangerCount = opts.strangerCount != null ? opts.strangerCount : 3;
  const count = opts.count != null ? opts.count : (4 + Math.floor(Math.random() * 2));
  const charQuota = Math.min(charList.length, count);
  const npcQuota = Math.max(0, count - charQuota);
  const persona = buildPersonaBlock(charList.concat(npcList).concat(strangerList));
  const lines = [];
  const recentTexts = (posts || []).slice(0, 12).map(p => (p && (p.body || p.title)) || '');
  const recentMotifs = insRepeatedMotifs(recentTexts, 8);
  const ownRecentDigest = charList.map(c => {
    const list = (posts || []).filter(p => p && normName(p.user) === normName(c.name))
      .slice(0, 2).map(p => String(p.body || p.title || '').replace(/\s+/g, ' ').slice(0, 110)).filter(Boolean);
    return list.length ? ('· ' + c.name + ' 最近发过：' + list.join(' / ')) : '';
  }).filter(Boolean).join('\n');
  const albumMap = opts.albumMap || {};
  const albumLines = charList.map(function (c) {
    const cid = String(c.id || c.name);
    const items = (albumMap[cid] || []).filter(function (it) { return it && it.share !== 'private'; }).slice(0, 4);
    if (!items.length) return '';
    return '【' + c.name + ' 的相册 · 可公开发帖】\n' + items.map(function (it) {
      return '- [album:' + it.id + '] ' + (it.name || '未命名照片')
        + (it.desc ? ('：' + String(it.desc).slice(0, 90)) : '')
        + '（' + insAlbumTypeLabel(it) + '）';
    }).join('\n');
  }).filter(Boolean).join('\n\n');
  lines.push('这是一个开放的社交平台（类似 Instagram）。平台上不只有用户的好友，还有大量陌生网友在这里发帖和互动。');
  lines.push('- 【反重复 · 最高优先级】同一位作者的新帖子不能重复 TA 最近发过的同一件事、同一个梗、同一种抱怨或同一句式；同一个生活小事最多出现一次。' +
    (recentMotifs ? ('最近平台反复出现：' + recentMotifs + '，本次必须避开这些词/梗。') : '') +
    '不要为了延续话题而把同一个小事件再发一遍，也不要换一种说法复述。');
  lines.push('【平台气质 · 必须和朋友圈区分开】这里是面向所有人的公开主页，不是只给熟人看的朋友圈：文案要有展示感，但不要每次只写一句话。这一批约一半写短帖（100 字以下，2~4 句，也要有意思），一半写中等长度（100~220 字，把一件具体的事、一个观点或一种心情讲完整，有细节、有画面）；偶尔挑 1 条写成 300~500 字长文——追星/演唱会 repo、好物分享/测评、情感经历、事情求助/避雷等；少写过度私密的家庭/职场细节和纯负能量发泄，多展示生活方式、审美、旅行、美食、健身、作品、当下心情；可以中英混排、emoji 或定位，但不要每条都长，也不要旅行博主腔和硬广。');
  lines.push(GLOBAL_PLATFORM_NOTE);
  lines.push(DIVERSE_PLATFORM_NOTE);
  lines.push('- 【话题必须多元】不要只写角色日常。本批帖子要像真实开放平台一样覆盖不同主题：追星/韩娱/内娱、idol 与演员、网红博主、普通打工人、学生、恋爱/情感、好物种草/测评、避雷/黑贴、旅行、美食、健身、宠物、游戏、职场吐槽、社会话题争论等，至少出现 2 种不同领域；');
  lines.push('- 【有夸有骂】评论区别清一色夸赞：可以出现真爱粉、黑粉、辱追、路人质疑、阴阳怪气、玩梗和短促互怼，但用网络口语，不写极端仇恨和违法内容；');
  lines.push('请一次性生成 ' + count + ' 条帖子，每条自带 2~4 个点赞和 4 条左右初始评论（3~4 条）：');
  lines.push('- 发帖人优先从上面列出的名字里选，名字原样使用；名单不足时可现场虚构真实姓名/网名的朋友 NPC 发帖；');
  if (charQuota > 0) lines.push('- 【发帖人优先级】先让已选角色发帖：' + charList.slice(0, charQuota).map(c => c.name).join('、') + ' 每人至少 1 条，作者不要重复；');
  if (npcQuota > 0) {
    lines.push('- 已选角色不足 ' + count + ' 条，剩下的 ' + npcQuota + ' 条由平台网友补足' +
      (npcList.length ? ('（可用名单：' + npcList.slice(0, Math.max(npcQuota, 1)).map(c => c.name).join('、') + '）') : '（名单为空，请现场虚构真实姓名/网名）') +
      '，不要空着，也不要重复作者；其中至少 1 条来自与用户无关的平台网友（网红博主、idol/演员、普通打工人、学生、恋爱博主、种草/测评、避雷/黑贴、追星路人等都可以），不要全写成用户熟人；');
  } else {
    lines.push('- 已选角色数量足够，' + count + ' 条全部由已选角色发，挑 ' + count + ' 位不同的人，作者不要重复；');
  }
  lines.push('- 陌生网友平时主要作为评论者/点赞者；需要补足平台网友帖时也可以发帖，但每批最多 1~2 条，绝不能是用户本人或已选角色；');
  if (tag) lines.push('- 所有帖子都必须围绕话题 #' + tag + '，并把它写进 TAGS；');
  if (desc) lines.push('- 话题描述与方向（必须严格符合）：' + desc + '；');
  lines.push('- 文案像真实的人在经营公开主页：这一批约一半短帖（100 字以下，2~4 句，也要有意思），一半中等（100~220 字，有具体细节和真实情绪）；偶尔挑 1 条写 300~500 字长文（追星/演唱会 repo、好物分享/测评、情感经历、求助/避雷）；不要每次只说一句话，也不要每条都长，不要旅行博主腔、硬广和每条都升华总结；');
  lines.push('- 每条帖子必须配 2~4 个点赞（LIKES 写 2~4 个名字）和 4 条左右初始评论（3~4 条）；评论者/点赞者优先从上面的名字里选，名单不足时可为作者现场虚构 NPC/陌生网友名字（真实姓名或网名），评论像随手打字，可以只回一句、发表情、歪楼，不要客服腔；除作者本人外，至少 3 条评论必须来自 NPC/陌生网友，不能只有作者自己评论；');
    lines.push('- 【最高优先级】已选角色（char）之间绝对不允许互相评论、回复、点赞或接话，即使人设/世界书/角色关系明确写了认识也不行。char 只能和用户或 NPC/陌生网友互动。');
    lines.push('- 【NPC 归属】每个 NPC 只属于自己的关系角色：A 的熟人只能出现在 A 的帖子下，绝对不要把 A 的 NPC 写到 B / C 的评论区或点赞里。');
  lines.push('- char 发的帖子：评论者/点赞者只能来自 NPC / 陌生网友和作者本人；其它 char 的名字一个都不许写。作者本人可以回复评论区里真正发过言的人；NPC/陌生网友之间可以自然接话，NPC 也可以回复作者。');
  lines.push('- 用户本人发的帖子（如果出现）：所有 char 都可以评论用户；但 char 绝对不能回复、点名或评论另一个 char；NPC 可以评论任何参与者。');
  lines.push('- 【回复对象】只有评论区里真正发过言的人才能被回复；作者本人没在评论区留言时，NPC 不能写「回复作者」；用户没留言时也不能回复用户。');
  lines.push('- 陌生网友大多用网名/账号名，语气像公开平台的路人，不必很亲近；熟人才更随意亲近。');
  lines.push('- 评论者回复别人时写成「评论者|回复对象|内容」，不是回复则写成「评论者||内容」；');
  lines.push('- 严禁以用户身份发帖、点赞或评论；');
  lines.push('- 每条评论不超过 25 字。');
  lines.push('- 【相册配图 · 优先】如果某条帖子要配图，优先从该作者上面的相册里选一张，输出 ALBUM: 相册ID，并让 BODY / TITLE 与照片的具体内容一致；文案可以很短，例如「和她。」「这里的风景好漂亮。」。相册里没有合适的再自行写画面。');
  lines.push('- 相册里标「仅私聊」的不会出现在这里，也绝对不要在公开帖子里描述露骨或私密画面。');
  lines.push('- 评论区必须围绕这条帖子的照片细节和文案接话，不要泛泛夸；提到画面时要和相册描述一致。');
  return ADULT_PLATFORM_NOTE + '\n' + SAFE_REWRITE_NOTE + '\n\n' + userPersonaBlock() + '\n\n' + persona +
    '\n\n【最近的帖子（本次必须避开重复的题材/事件/梗/句式，不要为了延续话题而重发）】\n' + (recent || '（暂无）') +
    (ownRecentDigest ? ('\n' + ownRecentDigest) : '') +
    (albumLines ? ('\n\n【角色相册 · 可公开发帖（优先选用）】\n' + albumLines) : '') +
    '\n\n' + lines.join('\n') +
    '\n\n严格按下面格式输出（不要 markdown、不要编号、不要多余解释）：\n' +
    '===POST===\nAUTHOR: 名字\nLOCATION: 地点（可留空）\nTITLE: 标题\nBODY: 正文\nALBUM: 相册ID（没有就留空）\nTAGS: 话题1,话题2\nLIKES: 名字1,名字2（可留空）\nCOMMENT: 评论者|回复对象|内容\nCOMMENT: 评论者||内容\n\n（下一条帖子重复 ===POST=== 结构）';
}

// Tag 话题页专用：只生成平台网友的帖子，不出现任何已绑定角色
function buildNetizenForumPrompt(npcs, strangers, recent, opts) {
  opts = opts || {};
  const tag = opts.tag || '';
  const desc = opts.desc || '';
  const count = opts.count != null ? opts.count : 4;
  const netizens = (npcs || []).concat(strangers || []).filter(c => c && c.name);
  const forbidden = getSelectableChars().map(c => c && c.name).filter(Boolean);
  const forbiddenKeys = new Set(forbidden.map(normName).concat([normName(userProfile.name)]));
  const seenNames = {};
  const nameList = [];
  netizens.forEach(c => {
    const k = normName(c.name);
    if (seenNames[k] || forbiddenKeys.has(k)) return;
    seenNames[k] = 1; nameList.push(c.name);
  });
  const usableNetizens = netizens.filter(c => !forbiddenKeys.has(normName(c.name)));
  const persona = usableNetizens.length
    ? ('【本批网友（可参考，也可现场虚构）】\n' + usableNetizens.map(c => '· ' + c.name + ((c.setting || c.relation) ? ('：' + String(c.setting || c.relation).slice(0, 120)) : '')).join('\n'))
    : '【本批网友】名单为空，请现场虚构不同国家、不同职业的网友。';
  const lines = [];
  const recentTexts = (posts || []).slice(0, 12).map(p => (p && (p.body || p.title)) || '');
  const recentMotifs = insRepeatedMotifs(recentTexts, 8);
  lines.push('这是一个面向全球用户的开放社交平台（类似 Instagram）。现在是 #' + tag + ' 话题搜索结果页：所有发帖人都是平台上的普通网友，不是用户的好友、不是用户绑定的角色，也不是 AI。');
  lines.push('- 【反重复 · 最高优先级】每个网友的新帖子不能重复最近帖子里已经写过的同一件事、同一个梗或同一句式；同一个生活小事最多出现一次。' +
    (recentMotifs ? ('最近平台反复出现：' + recentMotifs + '，本次必须避开这些词/梗。') : '') +
    '不要换一种说法复述同一条帖子。');
  lines.push('【铁律】本批帖子、评论、点赞里绝对不能出现用户绑定的任何角色（char），也不能出现用户本人「' + userProfile.name + '」' +
    (forbidden.length ? ('。禁止出现这些名字：' + forbidden.join('、')) : '') + '。char 不是网友，不能发帖、不能评论、不能点赞。');
  lines.push('请一次性生成 ' + count + ' 条帖子，由 ' + count + ' 个不同网友各发 1 条，作者不要重复。');
  lines.push('【作者与昵称】优先使用这些网友：' + (nameList.length ? nameList.join('、') : '（名单为空，请现场虚构）') + '；不够就现场虚构。中国网友用中文网名，外国网友用符合其国家语言习惯的网名；昵称必须有逻辑、像真人账号，禁止无意义字母串。');
  lines.push(GLOBAL_PLATFORM_NOTE);
  lines.push(DIVERSE_PLATFORM_NOTE);
  lines.push('【内容必须多元】话题下不能只有一种帖子：网红博主、idol/演员、普通人、打工人、学生、恋爱博主、追星/韩娱/内娱、好物种草/测评、避雷/黑贴、旅行、美食、健身、宠物、游戏、职场吐槽、争议话题等，至少覆盖 3 种不同领域，不要全是同一种类型。');
  lines.push('【有夸有骂】评论区不能全是夸：要有真爱粉、黑粉、辱追、路人质疑、阴阳怪气、玩梗、短促互怼和不同立场；用网络口语，不写极端仇恨和违法内容。');
  lines.push('【帖子长度】约一半短帖（100 字以下，2~4 句），一半 100~220 字；允许中英混排、emoji 和定位，但不要每条都很长，也不要硬广和旅行博主腔。');
  lines.push('【互动】每条帖子配 2~4 个点赞（LIKES 写 2~4 个名字）和 3~5 条初始评论；评论者用网友昵称，外国网友的评论必须写成「外语原文（中文翻译）」；评论要短、口语、碎片化，有夸有贬，可以只回一句、玩梗或质疑。');
  lines.push('【回复对象】只有评论区里真正发过言的人才能被回复；不要回复只点赞的人，也不要替用户或任何 char 发言。');
  if (tag) lines.push('- 所有帖子都必须围绕话题 #' + tag + '，并把它写进 TAGS；');
  if (desc) lines.push('- 话题描述与方向（必须严格符合）：' + desc + '；');
  return ADULT_PLATFORM_NOTE + '\n' + SAFE_REWRITE_NOTE + '\n\n' + persona +
    '\n\n【最近出现过的帖子（本次必须避开同一件事/同一个梗/同一句式，不要换说法复述）】\n' + (recent || '（暂无）') +
    '\n\n' + lines.join('\n') +
    '\n\n严格按下面格式输出（不要 markdown、不要编号、不要多余解释）：\n' +
    '===POST===\nAUTHOR: 名字\nLOCATION: 地点（可留空）\nTITLE: 标题\nBODY: 正文\nTAGS: 话题1,话题2\nLIKES: 名字1,名字2（可留空）\nCOMMENT: 评论者|回复对象|内容\nCOMMENT: 评论者||内容\n\n（下一条帖子重复 ===POST=== 结构）';
}

async function requestTagNetizenPosts(npcs, strangers, recent, opts) {
  const system = '你是全球社交平台上的真实网友群体。只扮演平台上的普通网友发帖和评论，绝不能出现用户绑定的角色（char），也不能替用户发言。帖子要像真实开放社区：不同国家、不同职业、不同立场，昵称像真人网名，外国网友统一用「外语原文（中文翻译）」格式。评论区要有夸有骂、有粉丝有黑粉、有路人玩梗和质疑，不能清一色客套夸赞。所有人物均为成年人。' + GLOBAL_PLATFORM_NOTE + DIVERSE_PLATFORM_NOTE + ADULT_PLATFORM_NOTE;
  const userMsg = buildNetizenForumPrompt(npcs, strangers, recent, opts);
  let raw = await callChatApi([{ role: 'system', content: system }, { role: 'user', content: userMsg }], 'main');
  lastForumRaw = String(raw || '');
  const refused = detectProviderRefusal(lastForumRaw);
  if (refused && !/===POST===/i.test(lastForumRaw)) throw new Error(refused);
  return parseForumPosts(raw);
}

function parseForumPosts(raw) {
  const text = String(raw || '').replace(/```[a-zA-Z]*/g, '');
  const blocks = text.split(/===\s*POST\s*===/i).map(s => s.trim()).filter(Boolean);
  const out = [];
  blocks.forEach(block => {
    const post = { author: '', location: '', title: '', body: '', tags: [], likes: [], comments: [], albumId: '' };
    let lastKey = '';
    block.split(/\r?\n/).forEach(line => {
      const m = line.match(/^\s*(AUTHOR|LOCATION|TITLE|BODY|ALBUM|TAGS|LIKES|COMMENT)\s*[:：]\s*(.*)$/i);
      if (!m) {
        // 长帖正文可能换行，没带字段名的行接在 BODY 后面。
        if (lastKey === 'BODY' && String(line).trim()) {
          post.body += (post.body ? '\n' : '') + String(line).trim();
        }
        return;
      }
      const key = m[1].toUpperCase();
      const val = m[2];
      lastKey = key;
      if (key === 'AUTHOR') post.author = val.trim();
      else if (key === 'LOCATION') post.location = val.trim();
      else if (key === 'TITLE') post.title = val.trim();
      else if (key === 'BODY') post.body = val.trim().replace(/\\n/g, '\n');
      else if (key === 'ALBUM') post.albumId = val.trim().replace(/^\[album\s*:\s*/i, '').replace(/^\[|\]$/g, '');
      else if (key === 'TAGS') post.tags = val.split(/[,，、;；\/]/).map(s => s.trim().replace(/^#/, '')).filter(Boolean);
      else if (key === 'LIKES') post.likes = val.split(/[,，、;；\/]/).map(s => s.trim()).filter(Boolean);
      else if (key === 'COMMENT') {
        const parts = val.split(/[|｜]/);
        if (parts.length >= 3) post.comments.push({ user: parts[0].trim(), toUser: parts[1].trim(), text: parts.slice(2).join('|').trim() });
        else if (parts.length === 2) post.comments.push({ user: parts[0].trim(), text: parts[1].trim() });
      }
    });
    if (post.author && (post.body || post.title)) out.push(post);
  });
  return out;
}

let lastForumRaw = '';

// 服务商安全策略/拒绝生成时，HTTP 往往仍是 200，但内容是拒绝说明
function detectProviderRefusal(text) {
  const t = String(text || '');
  if (!t.trim()) return '模型返回了空内容。';
  if (/Prohibited Use policy|sensitive words|could not be submitted|content policy|responsible AI|safety/i.test(t)) {
    return '请求被服务商的内容安全策略拒绝（不是格式问题）。\n' +
      '原因多半是角色人设 / 世界书 / 提示词里含有被判定为敏感的词。\n' +
      '建议：检查并改写人设或世界书里的敏感内容，或更换一个 API 再试。\n\n' +
      '服务商原话：' + t.slice(0, 300);
  }
  if (/^\s*(error|exception)\b/i.test(t) && t.length < 400) {
    return '服务商返回了错误信息：\n' + t.slice(0, 300);
  }
  return '';
}

async function requestForumPosts(chars, npcs, strangers, recent, opts) {
  const system = '你是社交平台上的真实人类。请发帖，评论区只能由 NPC 朋友、陌生网友和作者本人接话；已选角色（char）之间绝对不允许互相评论、回复、点赞或接话，即使人设/世界书/角色关系明确写了认识也不行。char 只能和用户或 NPC/陌生网友互动；char 发的帖子下，其它 char 一个都不许出现。作者可以回复评论区里真正发过言的人；只有发过评论的人才能被回复，作者/用户没留言时不能被回复；绝不能替用户发言。发帖要有公开平台的展示感：表达完整、有细节，这一批约一半短帖（100 字以下）、一半 100~220 字，偶尔 1 条 300~500 字长文，不要每次只说一句话；比朋友圈更少私密细节，允许陌生人参与。陌生网友多用网名/账号名，语气像公开平台路人，不必亲近。严格贴合各自人设、关系与世界书，保持活人感，绝不 OOC，禁止 AI 腔、解释和出戏。所有角色均为成年人。' + GLOBAL_PLATFORM_NOTE + DIVERSE_PLATFORM_NOTE + ADULT_PLATFORM_NOTE;
  const albumMap = await insAlbumMapForChars(chars);
  const userMsg = buildForumPrompt(chars, npcs, strangers, recent, Object.assign({}, opts, { albumMap: albumMap }));
  let raw = await callChatApi([{ role: 'system', content: system }, { role: 'user', content: userMsg }], 'main');
  lastForumRaw = String(raw || '');
  const refused = detectProviderRefusal(lastForumRaw);
  if (refused && !/===POST===/i.test(lastForumRaw)) throw new Error(refused);
  const parsed = parseForumPosts(raw);
  attachInsAlbumItems(parsed, albumMap, chars);
  return parsed;
}

// 生成无效时给出可诊断的说明
function explainInvalidPosts(parsed, allowedObjs) {
  const raw = lastForumRaw || '';
  if (!parsed.length) {
    return '模型没有按要求的格式返回帖子，无法解析出任何一条。\n\n' +
      '要求格式：每条以 ===POST=== 开头，包含 AUTHOR / BODY 等字段。\n\n' +
      '模型原始返回（截断到 600 字）：\n' + (raw.slice(0, 600) || '（空）');
  }
  const authors = parsed.map(p => p.author).filter(Boolean);
  const allowed = (allowedObjs || []).map(c => c && c.name).filter(Boolean);
  return '解析出了帖子，但发帖人不在允许的名单里，所以被丢弃。\n\n' +
    '模型给出的作者：' + (authors.join('、') || '（无）') + '\n' +
    '允许的作者：' + (allowed.join('、') || '（无）');
}

function buildPostsFromParsed(parsed, chars, npcs, strangers, opts) {
  opts = opts || {};
  const made = [];
  const netizenOnly = !!opts.netizenOnly;
  const allowNetizenAuthors = !!opts.allowNetizenAuthors || netizenOnly;
  const maxNetizenPosts = opts.maxNetizenPosts != null ? opts.maxNetizenPosts : (allowNetizenAuthors ? 2 : 0);
  let netizenMade = 0;
  const allowedNames = (chars || []).concat(npcs || []).concat(strangers || []).map(c => c && c.name).filter(Boolean);
  const charNameSet = new Set((chars || []).map(c => c && c.name).filter(Boolean).map(normName));
  const friendPool = (npcs || []).concat(strangers || []).map(c => c && c.name).filter(Boolean);
  const canned = ['哈哈哈', '这个我懂', '太真实了', '想去+1', '好看', '下次一起'];
  (parsed || []).forEach((p, i) => {
    let author = resolveAuthor(p.author, chars, npcs, strangers);
    // 已选角色不足 4 个时，允许模型现场虚构的「可能认识的 NPC」补位发帖；
    // 但绝不能拿未选中的 char 来顶替。
    if (!author) {
      const n = String(p.author || '').trim();
      if (!n || normName(n) === normName(userProfile.name)) return;
      if ((chars || []).length >= 4 && !allowNetizenAuthors) return;
      if (getSelectableChars().some(c => c && normName(c.name) === normName(n))) return;
      author = { name: n, avatar: '', isNpc: true, setting: '', relation: '' };
    }
    if (!author || normName(author.name) === normName(userProfile.name)) return;
    // tag 话题页只允许网友发帖：模型若写回任何已绑定角色，直接丢弃。
    if (netizenOnly && getSelectableChars().some(c => c && normName(c.name) === normName(author.name))) return;
    // 陌生网友平时只参与评论/点赞；补足平台网友帖时才允许发帖。
    if (!allowNetizenAuthors && (strangers || []).some(s => s && normName(s.name) === normName(author.name))) return;
    let tags = (p.tags || []).map(t => String(t).replace(/^#/, '').trim()).filter(Boolean);
    if (opts.forceTag && tags.indexOf(opts.forceTag) === -1) tags.unshift(opts.forceTag);
    if (!tags.length) tags = opts.forceTag ? [opts.forceTag] : ['随笔'];
    const authorIsChar = charNameSet.has(normName(author.name));
    // 已选角色 >=4 时，除预留的网友帖外，其余发帖人仍然只能是这些角色。
    if (!authorIsChar) {
      if (!netizenOnly && (chars || []).length >= 4 && !allowNetizenAuthors) return;
      if (!netizenOnly && (chars || []).length >= 4 && netizenMade >= maxNetizenPosts) return;
      netizenMade++;
    }
    const hasImg = Math.random() > 0.45;

    function cleanNames(list, pool) {
      const out = [];
      (list || []).forEach(n => {
        let hit = matchAllowed(n, pool);
        if (!hit) {
          const raw = String(n == null ? '' : n).trim().replace(/^@+/, '');
          if (!raw || normName(raw) === normName(userProfile.name) || normName(raw) === normName(author.name)) return;
          if (getSelectableChars().some(c => c && normName(c.name) === normName(raw))) return;
          if (isGenericNpcName(raw)) return;
          hit = raw; // 允许模型同一次输出里虚构 NPC/网友点赞
        }
        if (normName(hit) === normName(userProfile.name) || normName(hit) === normName(author.name)) return;
        if (authorIsChar && charNameSet.has(normName(hit))) return;
        if (!out.some(x => normName(x) === normName(hit))) out.push(hit);
      });
      return out;
    }
    const likePool = authorIsChar ? friendPool : allowedNames.filter(n => normName(n) !== normName(author.name));
    const likedBy = cleanNames(p.likes || [], likePool);
    for (let li = 0; li < likePool.length && likedBy.length < 2; li++) {
      const n = likePool[li];
      if (normName(n) === normName(author.name) || normName(n) === normName(userProfile.name)) continue;
      if (authorIsChar && charNameSet.has(normName(n))) continue;
      if (!likedBy.some(x => normName(x) === normName(n))) likedBy.push(n);
    }
    likedBy.splice(4);

    const comments = filterCommentList(p.comments || [], author.name, allowedNames, []);
    // char 之间绝对不互动：char 帖下只留作者本人，任何 char 都不能回复另一个 char。
    let safeComments = filterInsKnownReplies(comments, { user: author.name }, chars, npcs, strangers).slice(0, 4);
    const commentPool = friendPool.filter(n => normName(n) !== normName(author.name));
    for (let ci = 0; ci < commentPool.length && safeComments.length < 4; ci++) {
      const who = commentPool[(i + ci) % commentPool.length];
      if (safeComments.some(c => normName(c.user) === normName(who))) continue;
      safeComments.push({ user: who, text: canned[(i + ci) % canned.length] });
    }
    safeComments = safeComments.slice(0, 4);

    const albumItem = (p.albumItem && (p.albumItem.url || p.albumItem.videoUrl)) ? p.albumItem : null;
    const albumKind = albumItem ? (albumItem.type === 'live' ? 'live' : (albumItem.type === 'video' ? 'video' : 'image')) : '';
    const post = {
      id: Date.now() + i + Math.floor(Math.random() * 999),
      user: author.name,
      location: p.location || author.location || '',
      image: albumItem ? (albumItem.url || albumItem.videoUrl) : (hasImg ? makeTextImage(p.title || p.body || '记录') : null),
      images: albumItem ? [{ kind: albumKind, url: albumItem.url || albumItem.videoUrl, videoUrl: albumItem.videoUrl || '', textImage: false }] : [],
      albumId: albumItem ? albumItem.id : '',
      likes: Math.floor(Math.random() * 600) + 20 + likedBy.length,
      likedBy: likedBy,
      title: p.title || '',
      body: p.body || '',
      tags: tags,
      comments: []
    };
    appendInteractions(post, safeComments, (npcs || []).concat(strangers || []));
    made.push(post);
  });
  return made;
}

// 用户自己发的、还没人评论的帖子，补上 AI 互动
async function backfillUserPostComments(selected, npcs, strangers) {
  if ((!selected || !selected.length) && (!npcs || !npcs.length) && (!strangers || !strangers.length)) return;
  const targets = posts.filter(p => {
    if (normName(p.user) !== normName(userProfile.name)) return false;
    return (p.comments || []).filter(c => normName(c.user) !== normName(userProfile.name)).length === 0;
  }).slice(0, 2);
  for (const p of targets) {
    try { await generateCommentsForPost(p, selected, npcs, strangers); } catch (e) {}
  }
  if (targets.length) {
    saveInsChatState();
    renderFeed();
    if (currentPost && targets.indexOf(currentPost) > -1) renderDetail();
  }
}

// ==================== 论坛刷新（先选角色，再生成帖子） ====================
function openForumRefreshPicker() {
  const bound = getSelectableChars();
  if (!bound.length) { showToast('请先绑定角色再刷新帖子'); return; }
  const listEl = document.getElementById('forumRefreshCharList');
  const modal = document.getElementById('forumRefreshModal');
  if (!listEl || !modal) { runForumGenerate(bound); return; }
  listEl.innerHTML = '';
  bound.forEach(c => {
    const row = document.createElement('label');
    row.className = 'refresh-char-row';
    const cb = document.createElement('input');
    cb.type = 'checkbox'; cb.value = String(c.id || c.name); cb.checked = true;
    const nm = document.createElement('span');
    nm.className = 'refresh-char-name'; nm.textContent = c.name;
    row.appendChild(cb); row.appendChild(nm);
    listEl.appendChild(row);
  });
  modal.classList.add('show');
}

function confirmForumRefresh() {
  const ids = Array.prototype.slice.call(
    document.querySelectorAll('#forumRefreshCharList input[type="checkbox"]:checked')
  ).map(i => i.value);
  const modal = document.getElementById('forumRefreshModal');
  if (modal) modal.classList.remove('show');
  const bound = getSelectableChars();
  let picked = bound.filter(c => ids.indexOf(String(c.id || c.name)) > -1);
  if (!picked.length) { showToast('请至少勾选一个角色'); return; }
  runForumGenerate(picked);
}

async function runForumGenerate(selected) {
  if (insBusy.forum) { showToast('正在生成中，请稍候…'); return; }
  const boundAll = getSelectableChars();
  const picked = (selected && selected.length) ? selected : boundAll;
  if (!picked.length) { showToast('请先绑定角色再刷新帖子'); return; }
  const pickedKeys = new Set(picked.map(c => normName(c.name)));
  // 用户没勾选的角色（含 NPC / 小号）不能发帖、评论、点赞，也不能被当 NPC 补位。
  const excludedKeys = new Set(boundAll.filter(c => c && c.name && !pickedKeys.has(normName(c.name))).map(c => normName(c.name)));
  insBusy.forum = true;
  try{ if(window.NanoRefresh) NanoRefresh.start({ key:'ins-forum', label:'刷新帖子' }); }catch(e){}
  showLoading('正在生成帖子…');
  try {
    const feedScope = 'forum_' + picked.map(c => String(c.id || c.name)).sort().join('_');
    // 一次 API 生成帖子+点赞+评论：不再单独调用 API 生成 NPC/陌生网友花名册。
    // 本地有缓存就复用，没有就在帖子生成时由模型一并虚构。
    const npcs = pickRandom(generateContextNPCs(feedScope), 6).filter(n => n && !excludedKeys.has(normName(n.name)));
    const strangers = pickRandom(strangerRosterList(feedScope), 3).filter(n => n && !excludedKeys.has(normName(n.name)));

    const recent = posts.slice(0, 5).map(p => '· ' + p.user + '：' + (p.title || p.body || '')).join('\n');
    // 默认 4~6 个作者：已选角色各发一条，再额外加 1~2 条平台网友/路人帖，保证随机刷不单调。
    const total = Math.min(6, Math.max(4, picked.length + 2));
    let parsed = [];
    try {
      // 一次 API 生成正文 + 点赞 + 评论区互动；优先已选角色，不足由网友补足。
      parsed = await requestForumPosts(picked, npcs, strangers, recent, { count: total, strangerCount: 3 });
    } catch (e) {
      showError('帖子生成失败', '调用文本 API 出错：\n' + (e && e.message ? e.message : String(e)));
      try{ if(window.NanoRefresh) NanoRefresh.fail(e, { key:'ins-forum' }); }catch(err){}
      return;
    }
    if (!parsed.length) {
      showError('没有生成有效帖子', explainInvalidPosts(parsed, picked.concat(npcs, strangers)));
      try{ if(window.NanoRefresh) NanoRefresh.fail('没有生成有效帖子', { key:'ins-forum' }); }catch(err){}
      return;
    }
    // 先排已选角色的帖子，确保额外网友帖不会挤掉角色帖。
    parsed = parsed.filter(p => p && !excludedKeys.has(normName(p.author)));
    // 本地再兜一层：同一位作者的新帖若和最近的帖子完全一样，直接丢弃，逼迫换素材。
    const __recentPostText = {};
    (posts || []).slice(0, 30).forEach(p => {
      if (!p || !p.user) return;
      const k = normName(p.user);
      const t = String((p.body || p.title || '')).replace(/\s+/g, '');
      if (!t) return;
      if (!__recentPostText[k]) __recentPostText[k] = {};
      __recentPostText[k][t] = 1;
    });
    parsed = parsed.filter(p => {
      const t = String((p.body || p.title || '')).replace(/\s+/g, '');
      const map = __recentPostText[normName(p.author)];
      return !(t && map && map[t]);
    });
    parsed.forEach(p => {
      p.likes = (p.likes || []).filter(n => n && !excludedKeys.has(normName(n)));
      p.comments = (p.comments || []).filter(c => {
        if (!c || !c.user || excludedKeys.has(normName(c.user))) return false;
        if (c.toUser && excludedKeys.has(normName(c.toUser))) return false;
        return true;
      });
    });
    parsed.sort((a, b) => (pickedKeys.has(normName(b.author)) ? 1 : 0) - (pickedKeys.has(normName(a.author)) ? 1 : 0));
    const made = buildPostsFromParsed(parsed, picked, npcs, strangers, {
      allowNetizenAuthors: true, maxNetizenPosts: Math.max(1, total - picked.length)
    }).slice(0, total);
    const allowedAll = picked.concat(npcs, strangers);
    if (!made.length) { showError('帖子作者无法匹配', explainInvalidPosts(parsed, allowedAll)); try{ if(window.NanoRefresh) NanoRefresh.fail('帖子作者无法匹配', { key:'ins-forum' }); }catch(err){} return; }
    await maybeGeneratePostImages(made, 'forum');
    posts = made.concat(posts);
    saveInsChatState();
    renderFeed(); renderProfileGrid();
    // 不再在刷新后自动给旧帖子补评论，避免一次刷新产生额外 API 调用。
    saveInsChatState();
    showToast('已生成 ' + made.length + ' 条帖子');
    notifyInsDone('Instagram', '帖子刷新完成，新增 ' + made.length + ' 条');
    try{ if(window.NanoRefresh) NanoRefresh.success('已新增 ' + made.length + ' 条帖子，点「去看看」查看', { key:'ins-forum' }); }catch(e){}
  } finally {
    insBusy.forum = false;
    hideLoading();
  }
}

// ==================== 私信刷新 ====================
function pickRandom(arr, n) {
  const a = (arr || []).slice();
  const out = [];
  while (a.length && out.length < n) out.push(a.splice(Math.floor(Math.random() * a.length), 1)[0]);
  return out;
}

async function buildIncomingDM(name, setting, recent, charId) {
  let sys = '你正在扮演一个真实的人，在社交 App 上给好友发私信。贴合人设与关系，口语化、自然，像真人发微信。' + ADULT_PLATFORM_NOTE;
  // 与线上私聊 / Halo / iMessage 共用同一份长期记忆和世界书
  try {
    if (window.NanoMemLink && charId) {
      const list = await window.NanoMemLink.readList(charId);
      const mem = (list || []).filter(x => x && !x.groupId && (x.content || x.text)).slice(-24)
        .map(x => (x.type ? '【' + x.type + '】' : '') + (x.content || x.text)).join('\n');
      if (mem) sys += '\n【长期记忆 · 你与对方共同经历 / 已知的事】\n' + mem;
    }
    if (charId) {
      const wb = loadWorldbookText([charId]);
      if (wb) sys += '\n【世界书】\n' + wb;
    }
  } catch (e) {}
  let emojiNames = [];
  try { emojiNames = await getInsEmojiNames(); } catch (e) {}
  let emojiHint = '';
  if (emojiNames.length) {
    emojiHint = '\n你也可以在文字之后另起一行，用 [emoji:表情名称] 发一张表情包（最多一张）。可用名称：' +
      emojiNames.slice(0, 80).join('、') + '。名称必须与列表完全一致。';
  }
  const userMsg = '你的名字：' + name + '\n' +
    (setting ? ('你的人设：' + String(setting).slice(0, 500) + '\n') : '') +
    (userPersonaBlock() ? (userPersonaBlock() + '\n') : '') +
    '你正在给「' + userProfile.name + '」发一条主动私信。\n' +
    (recent ? ('最近的聊天记录：\n' + recent + '\n') : '') +
    '请输出这条私信内容（1~2 句，30 字内），不要引号、不要旁白、不要解释。' + emojiHint;
  try {
    const out = await callChatApi([{ role: 'system', content: sys }, { role: 'user', content: userMsg }], 'sub');
    const t = String(out || '').trim().replace(/^["「『]|["」』]$/g, '');
    if (t) return t.slice(0, 160);
  } catch (e) {}
  return '';
}

async function refreshFriendDMs(silent) {
  const res = await refreshDMsSingleCall('auto', 0, silent);
  return res.friends;
}

// 一次 API 同时生成好友私信 + 陌生人私信，保证一次刷新只调用一次文本 API
async function refreshDMsSingleCall(friendPick, wantStrangers, silent) {
  let pickedFriends = [];
  if (friendPick === 'auto') pickedFriends = pickRandom(friends, Math.min(3, friends.length));
  else if (Array.isArray(friendPick) && friendPick.length) {
    const keys = {};
    friendPick.forEach(x => { keys[String(x)] = 1; });
    pickedFriends = friends.filter(f => keys[String(f.id)] || keys[String(f.name)]);
  }
  const want = Math.max(0, parseInt(wantStrangers, 10) || 0);
  if (!pickedFriends.length && !want) return { friends: 0, strangers: 0 };

  const accNow = currentInsAccount();
  const myName = accNow.name || userProfile.name;
  const friendBlocks = pickedFriends.map(f => {
    const char = currentUserChars.find(c => c && (c.id === f.id || normName(c.name) === normName(f.name))) || {};
    const hist = insHist(f.id);
    const recent = hist.filter(m => m.type !== 'post').slice(-6)
      .map(m => (m.from === 'out' ? myName : f.name) + '：' + (m.text || ''))
      .filter(Boolean).join('\n');
    return '◇ ' + f.name + (char.gender && char.gender !== '未知' ? ('（' + char.gender + '）') : '') + '\n' +
      ((char.setting && String(char.setting).trim()) ? String(char.setting).trim().slice(0, 500) : '（暂无详细设定，按名字与语境自然扮演）') +
      (recent ? ('\n最近聊天：\n' + recent) : '');
  }).join('\n\n');

  const myPosts = posts.filter(p => insIsMinePost(p));
  const postText = myPosts.slice(0, 3).map(p => '· ' + (p.title || '') + ' ' + (p.body || '')).join('\n');
  const excludeNames = friends.map(f => f.name).concat(strangers.map(s => s.name));
  const excludeKeys = new Set(excludeNames.map(normName));
  let emojiNames = [];
  try { emojiNames = await getInsEmojiNames(); } catch (e) {}
  const emojiHint = emojiNames.length
    ? ('- 可以在私信末尾用 [emoji:表情名称] 附带一张表情包，可用名称：' + emojiNames.slice(0, 80).join('、') + '；\n')
    : '';

  const sys = '你正在同时扮演用户的好友和开放平台上的陌生网友，在社交 App 上给用户发主动私信。好友要贴合各自人设与最近聊天，口语化、自然；陌生网友是公开平台上看到用户后主动来搭话的人。所有人物均为成年人。' + GLOBAL_PLATFORM_NOTE + ADULT_PLATFORM_NOTE;
  const userMsg = insIdentityBlock() +
    (activeInsAltId ? '\n注意：这个小号认识的好友默认不知道 TA 就是大号用户本人，不要提大号名字或大号共同经历；只有小号人设明确写了认出的才例外。' : '') +
    '\n\n【要主动发私信的好友】\n' + (friendBlocks || '（无）') +
    '\n\n【用户最近发的帖子】\n' + (postText || '（用户还没有发过帖子）') +
    '\n\n请一次生成：\n' +
    (pickedFriends.length ? ('- ' + pickedFriends.length + ' 条好友私信，每个好友 1 条，to 必须原样写好友名字；\n') : '') +
    (want ? ('- ' + want + ' 个陌生网友的主动私信，昵称必须有真实网名逻辑，不能与已有好友/陌生人重复；\n') : '') +
    '- 好友私信 1~2 句、30 字内，自然接住最近聊天；陌生人私信也要自然，可以提到用户的帖子或用户人设；\n' +
    '- 外国好友/网友可以用「外语原文（中文翻译）」的格式，例如 "miss you（想你）"；中国好友/网友用中文即可；\n' +
    '- 不要替用户发言，不要解释、不要旁白；\n' +
    emojiHint +
    '- 不要与这些名字重复：' + (excludeNames.join('、') || '（无）') + '。\n\n' +
    '严格输出 JSON 数组（不要 markdown、不要解释）：\n' +
    '[{"type":"friend","to":"好友名字","text":"私信内容"},{"type":"stranger","name":"网友昵称","gender":"女","setting":"一句话身份/性格","message":"私信内容"}]';

  const raw = await callChatApi([{ role: 'system', content: sys }, { role: 'user', content: userMsg }], 'sub');
  const text = String(raw || '').replace(/```[a-zA-Z]*/g, '').trim();
  let arr = null;
  const m = text.match(/\[[\s\S]*\]/);
  if (m) { try { arr = JSON.parse(m[0]); } catch (e) { arr = null; } }
  if (!Array.isArray(arr)) {
    try {
      const o = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
      arr = (o && (o.messages || o.list || o.data || o.items || o.result)) || null;
    } catch (e) { arr = null; }
  }
  if (!Array.isArray(arr) || !arr.length) throw new Error('这次没有生成私信，请重试（可能是接口返回格式异常）');

  const out = { friends: 0, strangers: 0 };
  const deliveredFriends = {};
  const pickedFriendKeys = new Set(pickedFriends.map(f => normName(f.name)));
  const boundKeys = new Set(getSelectableChars().map(c => c && c.name).filter(Boolean).map(normName));
  for (const item of arr) {
    if (!item) continue;
    const type = String(item.type || '').toLowerCase();
    if (type === 'friend' || (!type && item.to)) {
      const to = String(item.to || '').trim();
      const msg = String(item.text || item.message || '').trim();
      if (!to || !msg) continue;
      const f = pickedFriends.find(x => normName(x.name) === normName(to));
      if (!f || deliveredFriends[f.id]) continue;
      deliveredFriends[f.id] = 1;
      let preview = await deliverIncoming(f.id, msg.slice(0, 160));
      const st = await maybePushSticker(f.id, 0.4);
      if (st) preview = st;
      f.preview = preview.slice(0, 40);
      f.time = '刚刚';
      out.friends++;
    } else {
      const name = String(item.name || '').trim();
      const msg = String(item.message || item.text || '').trim();
      if (!name || !msg) continue;
      if (isGenericNpcName(name) || insIsMyName(name)) continue;
      const nk = normName(name);
      if (excludeKeys.has(nk)) continue;
      // 没勾选的 char / NPC / 小号不能被当成陌生网友冒出来。
      if (boundKeys.has(nk) && !pickedFriendKeys.has(nk)) continue;
      excludeKeys.add(nk);
      const id = 's_' + Date.now() + '_' + Math.floor(Math.random() * 999);
      const stranger = {
        id: id, name: name, handle: '@' + nk.toLowerCase(),
        preview: msg.slice(0, 40), time: '刚刚', verified: false,
        setting: String(item.setting || '').trim(), gender: String(item.gender || '').trim()
      };
      strangers.push(stranger);
      insHist(id);
      let preview = await deliverIncoming(id, msg.slice(0, 160));
      const st = await maybePushSticker(id, 0.5);
      if (st) preview = st;
      stranger.preview = preview.slice(0, 40);
      out.strangers++;
    }
  }
  strangers = strangers.slice(0, 40);
  saveInsChatState();
  if (!silent) renderDMList();
  if (!out.friends && !out.strangers) throw new Error('这次没有生成私信，请重试');
  return out;
}

function parseStrangers(raw, exclude) {
  const text = String(raw || '').replace(/```[a-zA-Z]*/g, '').trim();
  let arr = null;
  const m = text.match(/\[[\s\S]*\]/);
  if (m) { try { arr = JSON.parse(m[0]); } catch (e) { arr = null; } }
  if (!Array.isArray(arr)) {
    // 兼容模型返回 {"strangers":[...]} / {"list":[...]} 这类对象
    try {
      const o = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
      arr = (o && (o.strangers || o.list || o.data || o.items || o.result)) || null;
    } catch (e) { arr = null; }
  }
  const ex = (exclude || []).map(normName);
  const seen = {};
  const out = [];
  (Array.isArray(arr) ? arr : []).forEach(n => {
    if (!n) return;
    const name = String(n.name || '').trim();
    const message = String(n.message || n.text || '').trim();
    if (!name || !message) return;
    if (isGenericNpcName(name)) return;
    if (insIsMyName(name)) return;
    if (ex.indexOf(normName(name)) > -1 || seen[normName(name)]) return;
    seen[normName(name)] = 1;
    out.push({ name: name, message: message.slice(0, 120), setting: String(n.setting || '').trim(), gender: String(n.gender || '').trim() });
  });
  return out.slice(0, 6);
}

async function refreshStrangerDMs(silent, count) {
  const wantCount = Math.max(1, parseInt(count, 10) || 6);
  const myPosts = posts.filter(p => insIsMinePost(p));
  const bound = getSelectableChars();
  const persona = buildPersonaBlock(bound.slice(0, 3));
  const userPersona = insIdentityBlock() + '\n';
  const postText = myPosts.slice(0, 3).map(p => '· ' + (p.title || '') + ' ' + (p.body || '')).join('\n');
  const exclude = friends.map(f => f.name).concat(strangers.map(s => s.name));

  let emojiNames = [];
  try { emojiNames = await getInsEmojiNames(); } catch (e) {}
  const emojiHint = emojiNames.length
    ? ('- 可以在 message 末尾用 [emoji:表情名称] 附带一张表情包，可用名称：' + emojiNames.slice(0, 80).join('、') + '；\n')
    : '';

  const sys = '你是一个社交论坛的陌生用户群体。请扮演多个真实感的陌生人，他们在论坛上看到用户后主动发私信。贴合用户的人设与世界书，口语化、自然，不要 AI 腔。所有人物均为成年人。' + ADULT_PLATFORM_NOTE;
  const userMsg = userPersona + persona +
    '\n\n【用户发的帖子】\n' + (postText || '（用户还没有发过帖子）') +
    '\n\n请生成 ' + wantCount + ' 个不同的陌生人给「' + (currentInsAccount().name || userProfile.name) + '」发的私信。\n' +
    '要求：\n' +
    '- 名字要有真实网名逻辑：中国网友多用中文网名，外国网友用符合该国语言和文化习惯的网名/姓名；禁止随手敲无意义字母串（如 xkwq、asdf、zzz123），不要「陌生人、网友、路人、新朋友」这类占位名；\n' +
    (postText ? '- 私信内容要自然提到或回应上面的某条帖子；\n' : '- 用户没有发帖，请根据用户人设编一个自然的搭讪/私信理由；\n') +
    '- 每个陌生人的私信不超过 30 字；\n' +
    emojiHint +
    '- 不要与这些已有名字重复：' + (exclude.join('、') || '（无）') + '。\n' +
    '- 支持陌生人【主动】加用户好友/微信：不必等用户开口，自然时可以主动提出（例如“加个微信吧”），并在该消息末尾加 [加好友]（系统会向用户发起好友申请，用户在 Meet 同意后即可私聊）；偶尔出现即可。\n\n' +
    '严格输出 JSON 数组（不要 markdown、不要解释）：[{"name":"名字","gender":"男","setting":"一句话身份/性格","message":"私信内容"}]';

  let newOnes = [];
  try {
    const raw = await callChatApi([{ role: 'system', content: sys }, { role: 'user', content: userMsg }], 'sub');
    newOnes = parseStrangers(raw, exclude);
  } catch (e) { throw e; }   // 失败就是失败：把错误抛给上层提示，不静默吞掉
  if (!newOnes.length) throw new Error('这次没有生成陌生人，请重试（可能是接口返回格式异常）');

  for (let i = 0; i < newOnes.length; i++) {
    const s = newOnes[i];
    const id = 's_' + Date.now() + '_' + i + '_' + Math.floor(Math.random() * 999);
    const stranger = {
      id: id, name: s.name, handle: '@' + normName(s.name).toLowerCase(),
      preview: s.message, time: '刚刚', verified: false,
      setting: s.setting || '', gender: s.gender || ''
    };
    strangers.push(stranger);
    insHist(id);
    const preview = await deliverIncoming(id, s.message);
    const st = await maybePushSticker(id, 0.5);
    stranger.preview = (st || preview).slice(0, 40);
  }
  strangers = strangers.slice(0, 40);
  saveInsChatState();
  if (!silent) renderDMList();
  return newOnes.length;
}

// ==================== 个人主页 ====================
function renderProfileGrid() {
  const grid = document.getElementById('profileGrid');
  if (!grid) return;
  const renderThumb = (p, from) => {
    if (p.image) return `<img src="${p.image}" data-fb="${escapeHtml((p.title || p.body || '记录').slice(0, 40))}" onerror="insImgFallback(this)" onclick="event.stopPropagation();openInsImageViewer(${p.id})">`;
    return `<div class="text-thumb" onclick="openDetail(${p.id},'${from}')">${(p.title || p.body || '').slice(0, 40)}</div>`;
  };
  if (profileTab === 'posts') {
    const myPosts = posts.filter(insIsMinePost);
    grid.innerHTML = myPosts.length ? myPosts.map(p => renderThumb(p, 'profile')).join('') : '<div class="profile-empty">还没有发布帖子</div>';
    document.getElementById('statPosts').textContent = myPosts.length;
  } else {
    const saved = posts.filter(p => savedPosts.includes(p.id));
    grid.innerHTML = saved.length ? saved.map(p => renderThumb(p, 'profile')).join('') : '<div class="profile-empty">还没有收藏帖子</div>';
  }
}

function switchProfileTab(tab) {
  profileTab = tab;
  document.getElementById('tabPosts').classList.toggle('active', tab === 'posts');
  document.getElementById('tabSaved').classList.toggle('active', tab === 'saved');
  renderProfileGrid();
}

// ==================== 我的主页 · 更多（生图设置 / 清空内容） ====================
function openProfileMenu() {
  loadImageSettings();
  try { renderAccountList(); } catch (e) {}
  const setChecked = (id, v) => { const el = document.getElementById(id); if (el) el.checked = !!v; };
  setChecked('pmImgEnabled', insImageSettings.enabled);
  setChecked('pmNpcImg', insImageSettings.npc);
  setChecked('pmStrangerImg', insImageSettings.stranger);
  const listEl = document.getElementById('pmCharList');
  if (listEl) {
    const chars = getSelectableChars();
    listEl.innerHTML = '';
    if (!chars.length) {
      listEl.innerHTML = '<div class="pm-empty">暂无绑定角色</div>';
    } else {
      chars.forEach(c => {
        const id = String(c.id || c.name);
        const row = document.createElement('div');
        row.className = 'pm-char-row' + (insImageSettings.chars.indexOf(id) > -1 ? ' on' : '');
        const av = document.createElement('div');
        av.className = 'pm-avatar';
        if (charAvatarMap[c.name]) {
          av.textContent = '';
          av.style.backgroundImage = "url('" + charAvatarMap[c.name] + "')";
          av.style.backgroundSize = 'cover'; av.style.backgroundPosition = 'center';
        } else {
          av.style.background = colorBg(c.name);
          av.textContent = letterOf(c.name);
        }
        const nm = document.createElement('div');
        nm.className = 'grow'; nm.textContent = c.name;
        const ck = document.createElement('div');
        ck.className = 'pm-check';
        ck.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 12.5 10 17.5 19 7"/></svg>';
        row.appendChild(av); row.appendChild(nm); row.appendChild(ck);
        row.addEventListener('click', function () {
          const on = insImageSettings.chars.indexOf(id) > -1;
          if (on) insImageSettings.chars = insImageSettings.chars.filter(x => x !== id);
          else insImageSettings.chars.push(id);
          row.classList.toggle('on', !on);
          saveImageSettings();
        });
        listEl.appendChild(row);
      });
    }
  }
  document.getElementById('profileMenuModal').classList.add('show');
}

let clearArmed = false;
function clearContent() {
  const label = document.getElementById('pmClearLabel');
  if (!clearArmed) {
    clearArmed = true;
    if (label) label.textContent = '再点一次确认清空';
    setTimeout(() => {
      clearArmed = false;
      if (label) label.textContent = '清空内容（帖子）';
    }, 2600);
    return;
  }
  clearArmed = false;
  if (label) label.textContent = '清空内容（帖子）';
  posts = [];
  savedPosts = [];
  saveInsChatState();
  renderFeed(); renderProfileGrid();
  if (document.getElementById('tagResult').classList.contains('active')) renderTagResult();
  if (document.getElementById('charProfile').classList.contains('active')) renderCharProfileView();
  closeModal('profileMenuModal');
  showToast('已清空帖子');
}

// ==================== 人物主页 ====================
function openCharProfile(name, from) {
  if (!name) return;
  if (normName(name) === normName(userProfile.name)) { go('profile'); return; }
  const active = document.querySelector('.page.active');
  charProfileFrom = from || (active ? active.id : 'home');
  charProfileName = name;
  go('charProfile');
}

function charProfileAvatarHTML(name) {
  const av = charAvatarMap[name] || '';
  if (av) {
    return `<div class="letter-avatar xl char-profile-avatar" style="background-image:url('${String(av).replace(/'/g, '%27')}');background-size:cover;background-position:center;color:transparent">${letterOf(name)}</div>`;
  }
  return `<div class="letter-avatar xl ${colorFor(name)} char-profile-avatar">${letterOf(name)}</div>`;
}

function renderCharProfileView() {
  const name = charProfileName;
  if (!name) return;
  const avWrap = document.getElementById('charProfileAvatarWrap');
  if (avWrap) avWrap.innerHTML = charProfileAvatarHTML(name);
  const displayName = insCharNetName(name);
  const nameEl = document.getElementById('charProfileName');
  if (nameEl) nameEl.textContent = displayName;
  const char = currentUserChars.find(c => normName(c.name) === normName(name)) ||
    findNpcByName(generateContextNPCs(), name) ||
    findStrangerByName(name) || {};
  const bioEl = document.getElementById('charProfileBio');
  if (bioEl) {
    const sig = insCharBio(name, char.setting || char.bio);
    bioEl.innerHTML = '<b>' + escapeHtml(displayName) + '</b><br><span class="char-ins-handle">' + escapeHtml(insCharHandle(name)) + '</span><br>' + escapeHtml(sig);
  }
  const act = document.getElementById('charProfileActions');
  if (act) {
    const followed = followedUsers.some(u => normName(u) === normName(name));
    act.innerHTML =
      '<button class="cp-btn cp-follow' + (followed ? ' followed' : '') + '" data-follow="' + escapeHtml(name) + '">' + (followed ? '已关注' : '关注') + '</button>' +
      '<button class="cp-btn cp-msg" data-dm="' + escapeHtml(name) + '">私信</button>' +
      '<button class="cp-btn cp-edit-ins" onclick="editInsCharProfile(decodeURIComponent(\'' + encodeURIComponent(String(name)) + '\'))">改 INS 资料</button>';
  }
  const myPosts = posts.filter(p => p.user === name);
  const stat = document.getElementById('charStatPosts');
  if (stat) stat.textContent = myPosts.length;
  const grid = document.getElementById('charProfileGrid');
  if (!grid) return;
  if (!myPosts.length) { grid.innerHTML = '<div class="profile-empty">还没有发布帖子</div>'; return; }
  grid.innerHTML = myPosts.map(p => {
    if (p.image) return `<img src="${p.image}" data-fb="${escapeHtml((p.title || p.body || '记录').slice(0, 40))}" onerror="insImgFallback(this)" onclick="event.stopPropagation();openInsImageViewer(${p.id})">`;
    return `<div class="text-thumb" onclick="openDetail(${p.id},'charProfile')">${escapeHtml((p.title || p.body || '').slice(0, 40))}</div>`;
  }).join('');
}

function charProfileBack() {
  const from = charProfileFrom;
  if (from === 'detail') { go('detail'); renderDetail(); return; }
  if (from === 'tagResult') { go('tagResult'); return; }
  if (from === 'search') { go('search'); return; }
  if (from === 'profile') { go('profile'); return; }
  if (from === 'chat') { go('chat'); return; }
  if (from === 'dm') { go('dm'); return; }
  go('home');
}

function toggleFollowUser(name) {
  if (!name) return;
  const key = normName(name);
  if (followedUsers.some(u => normName(u) === key)) {
    followedUsers = followedUsers.filter(u => normName(u) !== key);
    showToast('已取消关注 ' + name);
  } else {
    followedUsers.push(name);
    showToast('已关注 ' + name);
  }
  saveInsChatState();
  renderCharProfileView();
}

function startChatWith(name) {
  if (!name) return;
  const existing = friends.concat(strangers).find(u => normName(u.name) === normName(name));
  if (existing) {
    openChat(existing.id, existing.name, existing.handle, existing.verified,
      strangers.some(s => s.id === existing.id) ? 'stranger' : 'friend');
    return;
  }
  const char = currentUserChars.find(c => normName(c.name) === normName(name)) ||
    findNpcByName(generateContextNPCs(), name) ||
    findStrangerByName(name) || {};
  // 陌生网友放在“其他”页；好友（绑定的角色）放在“好友”页
  const isStranger = !!findStrangerByName(name) ||
    !currentUserChars.some(c => c && normName(c.name) === normName(name));
  const handle = '@' + normName(name).toLowerCase();
  const entry = {
    id: '', name: name, handle: handle, preview: '开始聊天吧', time: '刚刚',
    verified: false, setting: char.setting || '', gender: char.gender || ''
  };
  if (isStranger) {
    entry.id = 's_' + Date.now() + '_' + Math.floor(Math.random() * 999);
    strangers.push(entry);
    strangers = strangers.slice(0, 40);
  } else {
    entry.id = 'f_' + Date.now() + '_' + Math.floor(Math.random() * 999);
    friends.push(entry);
  }
  insHist(entry.id);
  saveInsChatState();
  renderDMList();
  switchDmTab(isStranger ? 'strangers' : 'friends');
  openChat(entry.id, name, handle, false, isStranger ? 'stranger' : 'friend');
}

// ==================== 编辑资料 ====================
function buildColorPicker() {
  const wrap = document.getElementById('avatarColors'); wrap.innerHTML = '';
  COLOR_OPTIONS.forEach(opt => {
    const d = document.createElement('div');
    d.className = 'color-dot' + (opt.key === pendingAvatarColor ? ' selected' : '');
    d.style.background = opt.style;
    d.onclick = () => { pendingAvatarColor = opt.key; pendingAvatarImage = null; buildColorPicker(); updateEditPreview(); };
    wrap.appendChild(d);
  });
}

function updateEditPreview() {
  const el = document.getElementById('editAvatarPreview');
  const opt = COLOR_OPTIONS.find(o => o.key === pendingAvatarColor) || COLOR_OPTIONS[0];
  if (pendingAvatarImage) {
    el.style.backgroundImage = `url('${pendingAvatarImage}')`;
    el.style.backgroundSize = 'cover'; el.style.backgroundPosition = 'center'; el.textContent = '';
  } else {
    el.style.backgroundImage = ''; el.style.background = opt.style; el.style.color = '#fff';
    el.textContent = letterOf(document.getElementById('editName').value || userProfile.name);
  }
}

let editingAltId = '';
let altKnownDraft = [];
let pendingAltAvatar = null;

function renderAccountList() {
  const box = document.getElementById('pmAccountList');
  if (!box) return;
  const accs = [{ id: '', name: userProfile.name || '我', handle: userProfile.handle || '@me', isAlt: false }]
    .concat(insAltAccounts.map(function (a) { return Object.assign({}, a, { isAlt: true }); }));
  box.innerHTML = accs.map(function (a) {
    const active = String(activeInsAltId || '') === String(a.id || '');
    return '<div class="pm-account-row' + (active ? ' active' : '') + '">'
      + '<div class="pm-account-meta"><b>' + escapeHtml(a.name || '未命名') + '</b><span>' + escapeHtml(a.handle || '') + (a.isAlt ? ' · 小号' : ' · 大号') + '</span></div>'
      + (a.isAlt ? '<button type="button" class="pm-account-btn" onclick="openAltModal(\'' + escapeHtml(String(a.id)) + '\')">编辑</button>' : '')
      + '<button type="button" class="pm-account-btn' + (active ? ' on' : '') + '" onclick="switchInsAccount(\'' + escapeHtml(String(a.id || '')) + '\')">' + (active ? '当前' : '切换') + '</button>'
      + '</div>';
  }).join('');
}

function switchInsAccount(id) {
  activeInsAltId = String(id || '');
  if (activeInsAltId && !insAltAccounts.some(a => String(a.id) === activeInsAltId)) activeInsAltId = '';
  saveInsChatState();
  refreshUserUI();
  renderFeed();
  renderProfileGrid();
  renderStories();
  renderDMList();
  try { renderMustCharList(); } catch (e) {}
  closeModal('profileMenuModal');
  showToast(activeInsAltId ? ('已切换到小号「' + currentInsAccount().name + '」') : '已切回大号');
}

function renderAltKnownChars(selected) {
  const chars = getSelectableChars();
  const idByName = new Map();
  chars.forEach(function (c) {
    if (c && c.name) idByName.set(normName(c.name), String(c.id || c.name));
  });
  altKnownDraft = Array.from(new Set((selected || []).map(function (v) {
    const s = String(v || '');
    return idByName.get(normName(s)) || s;
  }).filter(Boolean)));
  const box = document.getElementById('altKnownChars');
  const sel = document.getElementById('altKnownSelect');
  const nameMap = {};
  chars.forEach(function (c) {
    if (c) nameMap[String(c.id || c.name)] = c.name;
  });
  if (box) {
    box.innerHTML = altKnownDraft.length
      ? altKnownDraft.map(function (id) {
          return '<span class="alt-known-chip"><span>' + escapeHtml(nameMap[id] || id) + '</span>' +
            '<button type="button" data-alt-remove="' + escapeHtml(id) + '" aria-label="移除">×</button></span>';
        }).join('')
      : '<div class="must-char-empty">还没有绑定角色</div>';
    box.querySelectorAll('[data-alt-remove]').forEach(function (btn) {
      btn.onclick = function () { removeAltKnownChar(btn.getAttribute('data-alt-remove')); };
    });
  }
  if (sel) {
    const bound = new Set(altKnownDraft);
    const avail = chars.filter(function (c) { return c && !bound.has(String(c.id || c.name)); });
    sel.innerHTML = !chars.length
      ? '<option value="">角色库里还没有角色</option>'
      : (avail.length
        ? '<option value="">选择要绑定的角色…</option>' + avail.map(function (c) {
            return '<option value="' + escapeHtml(String(c.id || c.name)) + '">' + escapeHtml(c.name) + '</option>';
          }).join('')
        : '<option value="">角色已全部绑定</option>');
  }
}

function addAltKnownChar() {
  const sel = document.getElementById('altKnownSelect');
  if (!sel) return;
  const v = String(sel.value || '');
  if (!v) return;
  if (altKnownDraft.indexOf(v) < 0) altKnownDraft.push(v);
  renderAltKnownChars(altKnownDraft);
}

function removeAltKnownChar(id) {
  const v = String(id || '');
  altKnownDraft = altKnownDraft.filter(function (x) { return String(x) !== v; });
  renderAltKnownChars(altKnownDraft);
}

function triggerAltAvatarUpload() { const f = document.getElementById('altAvatarInput'); if (f) f.click(); }
function onAltAvatarPicked(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const rd = new FileReader();
  rd.onload = function (ev) {
    let url = String(ev.target.result || '');
    Promise.resolve(shrinkDataURL(url, 240, 0.88)).then(function (shrunk) {
      pendingAltAvatar = shrunk || url;
      const pv = document.getElementById('altAvatarPreview');
      if (pv) {
        pv.textContent = '';
        pv.style.backgroundImage = "url('" + pendingAltAvatar + "')";
        pv.style.backgroundSize = 'cover';
        pv.style.backgroundPosition = 'center';
      }
    }).catch(function () { pendingAltAvatar = url; });
  };
  rd.readAsDataURL(file);
  e.target.value = '';
}

function openAltModal(id) {
  editingAltId = String(id || '');
  const acc = insAltAccounts.find(a => String(a.id) === editingAltId) || null;
  pendingAltAvatar = acc ? (acc.avatarImage || null) : null;
  const title = document.getElementById('altModalTitle');
  if (title) title.textContent = acc ? '编辑小号' : '新建小号';
  const set = (id2, v) => { const el = document.getElementById(id2); if (el) el.value = v || ''; };
  set('altName', acc ? acc.name : '');
  set('altHandle', acc ? acc.handle : '');
  set('altBio', acc ? acc.bio : '');
  set('altPersona', acc ? acc.setting : '');
  const pv = document.getElementById('altAvatarPreview');
  if (pv) {
    pv.textContent = '';
    pv.style.backgroundImage = pendingAltAvatar ? "url('" + pendingAltAvatar + "')" : '';
    pv.style.backgroundSize = 'cover';
    pv.style.backgroundPosition = 'center';
    if (!pendingAltAvatar) pv.textContent = (acc && acc.name ? acc.name.charAt(0) : '你');
  }
  const del = document.getElementById('altDeleteBtn');
  if (del) del.style.display = acc ? '' : 'none';
  renderAltKnownChars(acc ? (acc.knownCharIds || []) : []);
  document.getElementById('altModal').classList.add('show');
}
function closeAltModal() {
  const m = document.getElementById('altModal');
  if (m) m.classList.remove('show');
  editingAltId = '';
  pendingAltAvatar = null;
}
function saveAltAccount() {
  const name = (document.getElementById('altName').value || '').trim();
  if (!name) { showToast('请给小号起一个昵称'); return; }
  const handle = (document.getElementById('altHandle').value || '').trim() || ('@' + name.toLowerCase().replace(/\s+/g, ''));
  const bio = (document.getElementById('altBio').value || '').trim();
  const setting = (document.getElementById('altPersona').value || '').trim();
  const known = altKnownDraft.slice();
  let acc = insAltAccounts.find(a => String(a.id) === editingAltId);
  if (!acc) {
    acc = { id: 'alt_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5), avatarColor: 'me' };
    insAltAccounts.push(acc);
  }
  acc.name = name;
  acc.handle = handle.startsWith('@') ? handle : ('@' + handle);
  acc.bio = bio;
  acc.setting = setting;
  acc.avatarImage = pendingAltAvatar || '';
  acc.knownCharIds = known;
  activeInsAltId = acc.id;
  saveInsChatState();
  closeAltModal();
  refreshUserUI();
  renderFeed();
  renderProfileGrid();
  renderStories();
  renderDMList();
  try { renderMustCharList(); } catch (e) {}
  showToast('小号已保存并切换');
}
function deleteAltAccount() {
  if (!editingAltId) return;
  const acc = insAltAccounts.find(a => String(a.id) === editingAltId);
  if (!acc) return;
  if (!confirm('删除小号「' + acc.name + '」？')) return;
  insAltAccounts = insAltAccounts.filter(a => String(a.id) !== editingAltId);
  if (String(activeInsAltId) === String(editingAltId)) activeInsAltId = '';
  saveInsChatState();
  closeAltModal();
  refreshUserUI();
  renderFeed();
  renderProfileGrid();
  renderStories();
  renderDMList();
  try { renderMustCharList(); } catch (e) {}
  showToast('小号已删除');
}

function openEditProfile() {
  if (activeInsAltId) { openAltModal(activeInsAltId); return; }
  pendingAvatarColor = userProfile.avatarColor || 'me';
  pendingAvatarImage = userProfile.avatarImage;
  document.getElementById('editName').value = userProfile.name;
  document.getElementById('editBio').value = userProfile.bio;
  buildColorPicker(); updateEditPreview();
  document.getElementById('editModal').classList.add('show');
}

function closeEditProfile() { document.getElementById('editModal').classList.remove('show'); }

function saveEditProfile() {
  const name = document.getElementById('editName').value.trim() || userProfile.name;
  const bio = document.getElementById('editBio').value.trim();
  userProfile.name = name; userProfile.bio = bio;
  userProfile.avatarColor = pendingAvatarColor; userProfile.avatarImage = pendingAvatarImage;
  closeEditProfile(); refreshUserUI(); showToast('资料已保存');
  writeBackToMask();
}

function writeBackToMask() {
  try {
    const home = readHomeData();
    if (!home || !userProfile.id) return;
    const idx = (home.masks || []).findIndex(m => m.id === userProfile.id);
    if (idx > -1) {
      home.masks[idx].nickname = userProfile.name;
      home.masks[idx].signature = userProfile.bio;  // 个性签名，不是人设
      home.masks[idx].caption = userProfile.bio;
      localStorage.setItem(MASK_HOME_KEY, JSON.stringify(home));
    }
  } catch (e) {}
}

document.getElementById('editName').addEventListener('input', updateEditPreview);

function triggerAvatarUpload() {
  if (activeInsAltId) { openAltModal(activeInsAltId); return; }
  document.getElementById('avatarUploadInput').click();
}

function onAvatarPicked(e) {
  const f = e.target.files[0]; if (!f) return;
  const reader = new FileReader();
  reader.onload = function (ev) {
    pendingAvatarImage = ev.target.result;
    pendingAvatarColor = userProfile.avatarColor || 'me';
    if (document.getElementById('editModal').classList.contains('show')) { updateEditPreview(); buildColorPicker(); }
    else { userProfile.avatarImage = ev.target.result; refreshUserUI(); showToast('头像已更新'); }
  };
  reader.readAsDataURL(f); e.target.value = '';
}

function refreshUserUI() {
  const acc = currentInsAccount();
  const l = letterOf(acc.name || userProfile.name);
  const opt = COLOR_OPTIONS.find(o => o.key === (acc.avatarColor || userProfile.avatarColor)) || COLOR_OPTIONS[0];
  ['profileAvatarLetter', 'navAvatarLetter', 'commentAvatarLetter', 'storyAvatar'].forEach(id => {
    const el = document.getElementById(id); if (!el) return;
    if (acc.avatarImage) {
      el.textContent = ''; el.style.backgroundImage = `url('${acc.avatarImage}')`;
      el.style.backgroundSize = 'cover'; el.style.backgroundPosition = 'center';
    } else {
      el.textContent = l; el.style.backgroundImage = ''; el.style.background = opt.style; el.style.color = '#fff';
    }
  });
  const sig = acc.bio || '这个人很懒，还没有写签名。';
  const pb = document.getElementById('profileBio');
  if (pb) pb.innerHTML = '<b>' + escapeHtml(acc.name || userProfile.name) + '</b>' + (acc.isAlt ? ' <span class="alt-tag">小号</span>' : '') + '<br>' + escapeHtml(sig).replace(/\n/g, '<br>');
  renderProfileGrid(); renderFeed();
}

// ==================== 发布 ====================
function switchPublishTab(tab) {
  document.getElementById('tabImagePost').classList.toggle('active', tab === 'image');
  document.getElementById('tabTextPost').classList.toggle('active', tab === 'text');
  document.getElementById('paneImage').classList.toggle('active', tab === 'image');
  document.getElementById('paneText').classList.toggle('active', tab === 'text');
}

function insIsVideo(file) {
  return /^video\//i.test(file.type || '') || /\.(mp4|mov|m4v|webm|ogv|avi|mkv|3gp)$/i.test(file.name || '');
}
function insReadFile(file) {
  return new Promise(function (resolve, reject) {
    const reader = new FileReader();
    reader.onload = function (ev) { resolve(String(ev.target.result || '')); };
    reader.onerror = function () { reject(new Error('读取文件失败')); };
    reader.readAsDataURL(file);
  });
}
function insReadVideoMeta(file) {
  return new Promise(function (resolve) {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    let done = false, timer = null;
    function cleanup() {
      try { video.removeAttribute('src'); video.load(); } catch (e) {}
      try { if (video.parentNode) video.parentNode.removeChild(video); } catch (e) {}
      try { URL.revokeObjectURL(url); } catch (e) {}
    }
    function finish(poster, duration) {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      cleanup();
      resolve({ poster: poster || '', duration: duration || 0 });
    }
    try {
      video.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
      document.body.appendChild(video);
    } catch (e) {}
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = function () {
      const dur = isFinite(video.duration) ? video.duration : 0;
      try { video.currentTime = Math.min(0.3, Math.max(0, dur / 2)); } catch (e) { finish('', dur); }
    };
    video.onseeked = function () {
      try {
        const w = video.videoWidth || 320;
        const h = video.videoHeight || 240;
        const scale = Math.min(1, 720 / Math.max(w, h));
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(w * scale));
        cv.height = Math.max(1, Math.round(h * scale));
        cv.getContext('2d').drawImage(video, 0, 0, cv.width, cv.height);
        finish(cv.toDataURL('image/jpeg', 0.84), isFinite(video.duration) ? video.duration : 0);
      } catch (e) { finish('', isFinite(video.duration) ? video.duration : 0); }
    };
    video.onerror = function () { finish('', 0); };
    timer = setTimeout(function () { finish('', isFinite(video.duration) ? video.duration : 0); }, 5000);
    video.src = url;
    try { video.load(); } catch (e) {}
  });
}

function renderPublishMedia() {
  const box = document.getElementById('publishMediaGrid');
  if (!box) return;
  box.innerHTML = publishMedia.map(function (m, i) {
    const badge = m.kind === 'live' ? 'LIVE' : (m.kind === 'video' ? '视频' : (m.kind === 'text' ? '文字图' : ''));
    const src = m.kind === 'video' ? (m.poster || '') : m.url;
    const isVid = (m.kind === 'live' || m.kind === 'video') && !!m.videoUrl;
    const previewHtml = isVid
      ? ('<video src="' + String(m.videoUrl || '').replace(/"/g, '&quot;') + '"'
        + (src ? (' poster="' + String(src).replace(/"/g, '&quot;') + '"') : '')
        + ' playsinline webkit-playsinline muted' + (m.kind === 'live' ? ' loop autoplay' : ' controls') + '></video>')
      : '<img src="' + String(src || '').replace(/"/g, '&quot;') + '" alt="">';
    return '<div class="publish-media-cell">'
      + previewHtml
      + (badge ? '<span class="pm-badge">' + badge + '</span>' : '')
      + '<button type="button" class="pm-del" onclick="removePublishMedia(' + i + ')">×</button>'
      + (m.kind !== 'text' ? '<select class="pm-type" onchange="setPublishMediaType(' + i + ', this.value)">'
        + '<option value="image"' + (m.kind === 'image' ? ' selected' : '') + '>图片</option>'
        + '<option value="live"' + (m.kind === 'live' ? ' selected' : '') + '>实况</option>'
        + '<option value="video"' + (m.kind === 'video' ? ' selected' : '') + '>视频</option>'
        + '</select>' : '')
      + '</div>';
  }).join('');
  const pick = document.getElementById('mediaPick');
  if (pick) pick.style.display = publishMedia.length ? 'none' : 'flex';
}
function removePublishMedia(i) {
  publishMedia.splice(i, 1);
  renderPublishMedia();
}
function setPublishMediaType(i, kind) {
  if (!publishMedia[i]) return;
  publishMedia[i].kind = (kind === 'live' || kind === 'video') ? kind : 'image';
  renderPublishMedia();
}
async function previewImage(e) {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  for (const f of files) {
    try {
      if (insIsVideo(f)) {
        if (f.size > 25 * 1024 * 1024) { showToast('视频超过 25MB，已跳过'); continue; }
        const data = await insReadFile(f);
        const meta = await insReadVideoMeta(f);
        publishMedia.push({ kind: 'video', url: meta.poster || '', poster: meta.poster || '', videoUrl: data, duration: meta.duration || 0 });
      } else {
        let d = await insReadFile(f);
        try { d = await shrinkDataURL(d, 1440, 0.85); } catch (err) {}
        publishMedia.push({ kind: 'image', url: d });
      }
    } catch (err) { showToast('文件读取失败，已跳过'); }
  }
  e.target.value = '';
  renderPublishMedia();
}

function togglePublishExtra(kind, on) {
  const box = document.getElementById(kind === 'poll' ? 'pollFields' : 'chainFields');
  if (box) box.hidden = !on;
  if (kind === 'poll' && on && !document.querySelectorAll('#pollOptions input').length) {
    addPollOption(); addPollOption();
  }
}
function addPollOption() {
  const box = document.getElementById('pollOptions');
  if (!box || box.querySelectorAll('input').length >= 8) return;
  const row = document.createElement('div');
  row.className = 'poll-option-row';
  row.innerHTML = '<input maxlength="40" placeholder="选项 ' + (box.querySelectorAll('input').length + 1) + '">'
    + '<button type="button" class="poll-option-del" onclick="this.parentNode.remove()">×</button>';
  box.appendChild(row);
}

function handleTagKey(e, which) {
  const arr = which === 'image' ? tagsImage : tagsText;
  if (e.key === 'Enter' || e.key === ',') {
    e.preventDefault();
    const v = e.target.value.trim().replace(/^#/, '');
    if (v && !arr.includes(v)) { arr.push(v); renderTags(which); }
    e.target.value = '';
  } else if (e.key === 'Backspace' && !e.target.value && arr.length) {
    arr.pop(); renderTags(which);
  }
}

function renderTags(which) {
  const wrap = document.getElementById(which === 'image' ? 'tagWrapImage' : 'tagWrapText');
  const input = document.getElementById(which === 'image' ? 'tagInputImage' : 'tagInputText');
  const arr = which === 'image' ? tagsImage : tagsText;
  wrap.querySelectorAll('.tag-pill').forEach(p => p.remove());
  arr.forEach((t, i) => {
    const pill = document.createElement('span');
    pill.className = 'tag-pill';
    pill.innerHTML = '#' + t + ' <span class="x">×</span>';
    pill.querySelector('.x').onclick = () => { arr.splice(i, 1); renderTags(which); };
    wrap.insertBefore(pill, input);
  });
}

function allowedCharsForAccount() {
  const all = getSelectableChars();
  if (!activeInsAltId) return all;
  const acc = currentInsAccount();
  const ids = new Set((acc.knownCharIds || []).map(String));
  return all.filter(function (c) { return ids.has(String(c.id)) || ids.has(String(c.name)); });
}
let publishMustDraft = [];
let publishHideDraft = [];

function addMustChar() {
  const sel = document.getElementById('mustCharSelect');
  if (!sel || !sel.value) { showToast('请先选择角色'); return; }
  const chars = allowedCharsForAccount();
  const c = chars.find(function (x) { return String(x.id || x.name) === String(sel.value); });
  if (!c) return;
  const item = { id: String(c.id || c.name), name: c.name };
  publishHideDraft = publishHideDraft.filter(function (x) { return String(x.id) !== item.id; });
  if (!publishMustDraft.some(function (x) { return String(x.id) === item.id; })) publishMustDraft.push(item);
  renderMustCharList();
}
function addHideChar() {
  const sel = document.getElementById('hideCharSelect');
  if (!sel || !sel.value) { showToast('请先选择角色'); return; }
  const chars = allowedCharsForAccount();
  const c = chars.find(function (x) { return String(x.id || x.name) === String(sel.value); });
  if (!c) return;
  const item = { id: String(c.id || c.name), name: c.name };
  publishMustDraft = publishMustDraft.filter(function (x) { return String(x.id) !== item.id; });
  if (!publishHideDraft.some(function (x) { return String(x.id) === item.id; })) publishHideDraft.push(item);
  renderMustCharList();
}
function removeMustChar(id) {
  publishMustDraft = publishMustDraft.filter(function (x) { return String(x.id) !== String(id); });
  renderMustCharList();
}
function removeHideChar(id) {
  publishHideDraft = publishHideDraft.filter(function (x) { return String(x.id) !== String(id); });
  renderMustCharList();
}
function renderMustCharList() {
  const box = document.getElementById('mustCharList');
  const hideBox = document.getElementById('hideCharList');
  const mustSel = document.getElementById('mustCharSelect');
  const hideSel = document.getElementById('hideCharSelect');
  if (!box && !hideBox && !mustSel && !hideSel) return;
  const chars = allowedCharsForAccount();
  const allowedIds = new Set(chars.map(function (c) { return String(c.id || c.name); }));
  publishMustDraft = publishMustDraft.filter(function (m) { return allowedIds.has(String(m.id)); });
  publishHideDraft = publishHideDraft.filter(function (m) { return allowedIds.has(String(m.id)); });
  const nameMap = {};
  chars.forEach(function (c) { const id = String(c.id || c.name); nameMap[id] = c.name; });
  const emptyText = activeInsAltId ? '这个小号还没有绑定认识的角色' : '角色库里还没有角色';
  const renderBox = function (el, list, kind) {
    if (!el) return;
    if (!chars.length) { el.innerHTML = '<div class="must-char-empty">' + emptyText + '</div>'; return; }
    if (!list.length) { el.innerHTML = '<div class="must-char-empty">暂未添加</div>'; return; }
    el.innerHTML = list.map(function (m) {
      return '<span class="vis-char-chip"><span>' + escapeHtml(nameMap[m.id] || m.name || m.id) + '</span>' +
        '<button type="button" data-vis-remove="' + escapeHtml(String(m.id)) + '" data-vis-kind="' + kind + '" aria-label="移除">×</button></span>';
    }).join('');
    el.querySelectorAll('[data-vis-remove]').forEach(function (btn) {
      btn.onclick = function () {
        if (kind === 'hide') removeHideChar(btn.getAttribute('data-vis-remove'));
        else removeMustChar(btn.getAttribute('data-vis-remove'));
      };
    });
  };
  renderBox(box, publishMustDraft, 'must');
  renderBox(hideBox, publishHideDraft, 'hide');
  const fillSelect = function (sel, added, placeholder, allAddedText) {
    if (!sel) return;
    if (!chars.length) { sel.innerHTML = '<option value="">' + emptyText + '</option>'; return; }
    const avail = chars.filter(function (c) {
      const id = String(c.id || c.name);
      return !added.some(function (x) { return String(x.id) === id; });
    });
    sel.innerHTML = avail.length
      ? '<option value="">' + placeholder + '</option>' + avail.map(function (c) {
          return '<option value="' + escapeHtml(String(c.id || c.name)) + '">' + escapeHtml(c.name) + '</option>';
        }).join('')
      : '<option value="">' + allAddedText + '</option>';
  };
  fillSelect(mustSel, publishMustDraft, '选择要提醒的角色…', '已全部添加');
  fillSelect(hideSel, publishHideDraft, '选择要屏蔽的角色…', '已全部添加');
}
function collectPublishExtras() {
  const extras = {};
  const pollToggle = document.getElementById('pollToggle');
  if (pollToggle && pollToggle.checked) {
    const q = (document.getElementById('pollQuestion').value || '').trim();
    const opts = Array.from(document.querySelectorAll('#pollOptions input'))
      .map(function (i) { return String(i.value || '').trim(); })
      .filter(Boolean).slice(0, 8);
    if (q && opts.length >= 2) extras.poll = { question: q, options: opts.map(function (t) { return { text: t, votes: [] }; }) };
    else if (q || opts.length) { showToast('投票至少需要主题和 2 个选项'); return null; }
  }
  const chainToggle = document.getElementById('chainToggle');
  if (chainToggle && chainToggle.checked) {
    const title = (document.getElementById('chainTitle').value || '').trim();
    if (title) extras.chain = { title: title, entries: [] };
  }
  const hide = publishHideDraft.map(function (m) { return { id: String(m.id), name: m.name || String(m.id) }; });
  const hideKeys = new Set(hide.map(function (m) { return normName(m.name); }).concat(hide.map(function (m) { return String(m.id); })));
  const must = publishMustDraft.map(function (m) { return { id: String(m.id), name: m.name || String(m.id) }; })
    .filter(function (m) { return !hideKeys.has(String(m.id)) && !hideKeys.has(normName(m.name)); });
  if (must.length) extras.mustChars = must;
  if (hide.length) extras.hideChars = hide;
  return extras;
}
function resetPublishExtras() {
  const pollToggle = document.getElementById('pollToggle');
  const chainToggle = document.getElementById('chainToggle');
  if (pollToggle) { pollToggle.checked = false; togglePublishExtra('poll', false); }
  if (chainToggle) { chainToggle.checked = false; togglePublishExtra('chain', false); }
  const q = document.getElementById('pollQuestion'); if (q) q.value = '';
  const opts = document.getElementById('pollOptions'); if (opts) opts.innerHTML = '';
  const ct = document.getElementById('chainTitle'); if (ct) ct.value = '';
  publishMustDraft = [];
  publishHideDraft = [];
  renderMustCharList();
}

function publishPost(type) {
  const extras = collectPublishExtras();
  if (extras === null) return;
  if (type === 'text') {
    const title = document.getElementById('textTitle').value.trim();
    const body = document.getElementById('textBody').value.trim();
    if (!title && !body) { showToast('请填写标题或正文'); return; }
    const __acc = currentInsAccount();
    const newPost = Object.assign({ id: Date.now(), user: __acc.name || userProfile.name, accountId: activeInsAltId || 'main', accountIsAlt: !!activeInsAltId, accountAvatar: __acc.avatarImage || '', accountKnownCharIds: (__acc.knownCharIds || []).slice(), location: '我的位置', image: null, images: [], likes: 0, title: title, body: body, tags: tagsText.slice(), comments: [] }, extras);
    posts.unshift(newPost);
    saveInsChatState();
    renderFeed(); profileTab = 'posts'; switchProfileTab('posts');
    document.getElementById('textTitle').value = ''; document.getElementById('textBody').value = '';
    tagsText = []; renderTags('text');
    resetPublishExtras();
    showToast('发布成功！');
    try {
      if (window.NanoFriend && window.NanoFriend.addSocialStranger && Math.random() < 0.25) {
        window.NanoFriend.addSocialStranger('ins', (title ? (title + ' ' + body) : body) || '图片动态');
      }
    } catch (e) {}
    // 不擅自调用 API：评论由用户点「刷新评论」时再生成。
    setTimeout(() => go('home'), 400);
  } else {
    const title = document.getElementById('postTitle').value.trim();
    const text = document.getElementById('postText').value.trim();
    if (!publishMedia.length) { showToast('请选择图片 / 视频 / 实况'); return; }
    const images = publishMedia.map(function (m) {
      return { kind: m.kind, url: m.url || '', videoUrl: m.videoUrl || '', duration: m.duration || 0, textImage: !!m.textImage };
    });
    const __acc = currentInsAccount();
    const newPost = Object.assign({
      id: Date.now(), user: __acc.name || userProfile.name, accountId: activeInsAltId || 'main', accountIsAlt: !!activeInsAltId, accountAvatar: __acc.avatarImage || '', accountKnownCharIds: (__acc.knownCharIds || []).slice(), location: '我的位置',
      image: (images[0] && images[0].url) || null, images: images,
      likes: 0, title: title, body: text, tags: tagsImage.slice(), comments: []
    }, extras);
    posts.unshift(newPost);
    saveInsChatState();
    renderFeed(); profileTab = 'posts'; switchProfileTab('posts');
    document.getElementById('postTitle').value = ''; document.getElementById('postText').value = '';
    publishMedia = []; renderPublishMedia();
    const mi = document.getElementById('mediaInput'); if (mi) mi.value = '';
    tagsImage = []; renderTags('image');
    resetPublishExtras();
    showToast('发布成功！');
    try {
      if (window.NanoFriend && window.NanoFriend.addSocialStranger && Math.random() < 0.25) {
        window.NanoFriend.addSocialStranger('ins', text || title || '图片动态');
      }
    } catch (e) {}
    // 不擅自调用 API：评论由用户点「刷新评论」时再生成。
    setTimeout(() => go('home'), 400);
  }
}

// 把标题/正文生成一张白底黑字的方形文字图，作为图片 Post
function useTextImagePost() {
  const title = document.getElementById('postTitle').value.trim();
  const text = document.getElementById('postText').value.trim();
  if (!title && !text) { showToast('请先填写标题或正文'); return; }
  publishMedia.push({ kind: 'text', textImage: true, url: makeTextImage(title ? (title + ' ' + text).trim() : text) });
  renderPublishMedia();
  showToast('已生成文字图');
}

// ==================== 搜索 / Tag ====================
function handleSearchKey(e) { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } }

function doSearch() {
  const v = document.getElementById('searchInput').value.trim().replace(/^#/, '');
  if (!v) { showToast('请输入 tag'); return; }
  document.getElementById('searchInput').value = '';
  openTagResult(v);
}

function openTagResult(tag) {
  currentTag = tag;
  currentTagDesc = getTagDesc(tag);
  document.getElementById('tagResultTitle').textContent = '#' + tag;
  const descEl = document.getElementById('tagResultDesc');
  if (descEl) {
    descEl.textContent = currentTagDesc || '';
    descEl.style.display = currentTagDesc ? 'block' : 'none';
  }
  renderTagResult();
  go('tagResult');
}

function renderTagResult() {
  const list = document.getElementById('tagResultList');
  const charKeys = new Set(getSelectableChars().map(c => c && c.name).filter(Boolean).map(normName));
  const matched = posts.filter(p => p.tags && p.tags.includes(currentTag) && !charKeys.has(normName(p.user)));
  if (!matched.length) {
    list.innerHTML = '<div class="tag-empty">还没有相关帖子<br><span style="font-size:12px;color:#ccc">点右上角刷新生成</span></div>';
    return;
  }
  list.innerHTML = matched.map(p => `
    <article class="post" data-post-id="${p.id}">
      <div class="post-head">
        ${avatarHTML(p.user, '', '', true)}
        <div class="user-meta" onclick="openDetail(${p.id},'tag')">
          <div class="username">${escapeHtml(insDisplayName(p.user))}</div>
          <div class="location">${p.location}</div>
        </div>
        <button class="more" onclick="event.stopPropagation();openMenu(${p.id})" aria-label="更多"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg></button>
      </div>
      ${postInnerHTML(p)}
    </article>
  `).join('');
}

async function refreshTagResult() {
  if (!currentTag) return;
  if (insBusy.tag) { showToast('正在生成中，请稍候…'); return; }
  insBusy.tag = true;
  currentTagDesc = getTagDesc(currentTag);
  showLoading('正在生成 #' + currentTag + ' 的帖子…');
  try {
    // 话题页只生成网友帖子：禁止出现任何已绑定角色（char）
    const tagScope = 'tag_' + String(currentTag || '');
    // 不把用户绑定的 char / NPC 带进话题页；只用平台陌生网友池，名单不足时由模型现场虚构。
    const npcs = [];
    const strangers = pickRandom(strangerRosterList(tagScope), 8);

    const recent = posts.slice(0, 5).map(p => '· ' + p.user + '：' + (p.title || p.body || '')).join('\n');
    const total = 4 + Math.floor(Math.random() * 2);
    let parsed = [];
    let made = [];
    try {
      parsed = await requestTagNetizenPosts(npcs, strangers, recent, {
        count: total, tag: currentTag, desc: currentTagDesc
      });
      made = buildPostsFromParsed(parsed, [], npcs, strangers, {
        forceTag: currentTag, netizenOnly: true, allowNetizenAuthors: true
      }).slice(0, total);
    } catch (e) {
      showError('话题帖子生成失败', '调用文本 API 出错：\n' + (e && e.message ? e.message : String(e)));
      made = [];
    }
    const allowedAll = npcs.concat(strangers);
    if (!made.length && parsed.length) {
      showError('帖子作者无法匹配', explainInvalidPosts(parsed, allowedAll));
    }
    const charKeys = new Set(getSelectableChars().map(c => c && c.name).filter(Boolean).map(normName));
    made = made.filter(p => p && p.user && !charKeys.has(normName(p.user)) && normName(p.user) !== normName(userProfile.name));
    // 本地去重：不要把最近已经出现过的同一篇帖子再发一遍。
    const __recentNetizenText = new Set((posts || []).slice(0, 30).map(p => String((p && (p.body || p.title)) || '').replace(/\s+/g, '')).filter(Boolean));
    made = made.filter(p => {
      const t = String((p.body || p.title || '')).replace(/\s+/g, '');
      return !(t && __recentNetizenText.has(t));
    });
    made = made.slice(0, 7);
    await maybeGeneratePostImages(made);
    posts = made.concat(posts);
    saveInsChatState();
    renderTagResult(); renderFeed();
    showToast('已生成 ' + made.length + ' 条 #' + currentTag + ' 网友帖');
    notifyInsDone('Instagram', '#' + currentTag + ' 已生成 ' + made.length + ' 条帖子');
  } finally {
    insBusy.tag = false;
    hideLoading();
  }
}

function renderRecommendTags() {
  const wrap = document.getElementById('recommendTagCloud');
  if (!wrap) return;
  wrap.innerHTML = recommendTags.map(t => {
    const safe = escapeHtml(t);
    if (tagManageMode) {
      return '<span class="tag-chip manage">#' + safe +
        '<span class="tag-del" data-del-tag="' + safe + '">×</span></span>';
    }
    return '<span class="tag-chip" data-tag="' + safe + '">#' + safe + '</span>';
  }).join('');
}

function toggleTagManage() {
  tagManageMode = !tagManageMode;
  const btn = document.getElementById('tagManageBtn');
  if (btn) btn.textContent = tagManageMode ? '完成' : '管理';
  renderRecommendTags();
}

function deleteTag(tag) {
  if (!tag) return;
  recommendTags = recommendTags.filter(t => t !== tag);
  if (tagDescriptions[tag]) { delete tagDescriptions[tag]; saveTagDescriptions(); }
  saveRecommendTags();
  renderRecommendTags();
  showToast('已删除 #' + tag);
}

function openAddTagModal() {
  document.getElementById('addTagInput').value = '';
  const descEl = document.getElementById('addTagDesc');
  if (descEl) descEl.value = '';
  document.getElementById('addTagModal').classList.add('show');
  setTimeout(() => document.getElementById('addTagInput').focus(), 50);
}

function confirmAddTag() {
  const input = document.getElementById('addTagInput');
  const v = input.value.trim().replace(/^#/, '');
  if (!v) { showToast('请输入话题名称'); return; }
  const descEl = document.getElementById('addTagDesc');
  const desc = descEl ? descEl.value.trim() : '';
  if (desc) { tagDescriptions[v] = desc; saveTagDescriptions(); }
  else if (tagDescriptions[v]) { delete tagDescriptions[v]; saveTagDescriptions(); }
  if (!recommendTags.includes(v)) { recommendTags.push(v); saveRecommendTags(); }
  renderRecommendTags();
  closeModal('addTagModal');
  showToast(desc ? ('已添加 #' + v + '（含描述）') : ('已添加 #' + v));
}

// ==================== 导航 ====================
function go(id, el) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById(id).classList.add('active');
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  if (el) { el.classList.add('active'); }
  else {
    const navMap = { home: 0, search: 1, activity: 2, dm: 3, profile: 4 };
    if (navMap[id] !== undefined) {
      const navs = document.querySelectorAll('.nav-item');
      if (navs[navMap[id]]) navs[navMap[id]].classList.add('active');
    }
  }
  document.body.classList.remove('fullscreen-active', 'dm-active', 'profile-active');
  if (id === 'detail' || id === 'chat' || id === 'publish' || id === 'tagResult' || id === 'charProfile') {
    document.body.classList.add('fullscreen-active');
  }
  if (id === 'dm') document.body.classList.add('dm-active');
  if (id === 'profile' || id === 'charProfile') document.body.classList.add('profile-active');
  if (id !== 'dm' && id !== 'profile' && id !== 'charProfile' && id !== 'detail' && id !== 'chat' && id !== 'publish' && id !== 'tagResult') {
    updateTopbar(id);
  }
  document.getElementById('content').scrollTop = 0;
  if (id !== 'chat') closeInsEmojiPanel();
  if (id === 'dm') renderDMList();
  if (id === 'profile') renderProfileGrid();
  if (id === 'charProfile') renderCharProfileView();
  if (id === 'chat') renderChatBody();
  if (id === 'search') { renderSuggestUsers(); renderRecommendTags(); }
}

function openPublish() { go('publish'); }

// ==================== 推荐用户 ====================
function renderSuggestUsers() {
  const wrap = document.getElementById('suggestUsers');
  if (!wrap) return;
  const chars = getSelectableChars().slice(0, 4).map(c => ({
    name: c.name,
    desc: [(c.nationality || ''), (c.gender || '')].filter(Boolean).join(' · ') || '你的好友'
  }));
  const strangers = strangerRosterList().slice(0, 4).map(s => ({
    name: s.name,
    desc: [s.location, s.gender].filter(Boolean).join(' · ') || '平台网友'
  }));
  let users = chars.concat(strangers);
  if (!users.length) {
    wrap.innerHTML = '<div class="empty-state" style="padding:20px 0;color:#8a8a8e;font-size:13px;text-align:center;">暂无推荐用户</div>';
    return;
  }
  wrap.innerHTML = users.map(u => `
    <div class="user-suggest-row">
      ${avatarHTML(u.name, '', 'width:42px;height:42px;font-size:17px', true)}
      <div class="info">
        <div class="name">${escapeHtml(u.name)}</div>
        <div class="sub">${escapeHtml(u.desc)}</div>
      </div>
      <button class="follow-mini" onclick="event.stopPropagation();showToast('已关注 ${escapeHtml(u.name)}')">关注</button>
    </div>`).join('');
}

// ==================== 私信 ====================
function switchDmTab(tab) {
  dmActiveTab = tab;
  document.getElementById('dmTabFriends').classList.toggle('active', tab === 'friends');
  document.getElementById('dmTabStrangers').classList.toggle('active', tab === 'strangers');
  document.getElementById('dmFriends').style.display = tab === 'friends' ? 'block' : 'none';
  document.getElementById('dmStrangers').style.display = tab === 'strangers' ? 'block' : 'none';
}

function renderDMList() {
  const vIcon = '<svg class="v" viewBox="0 0 24 24"><path d="M12 2l2.4 2.4 3.3-.6.6 3.3L21 9.6l-1.5 2.9L21 15.4l-2.7 1.5-.6 3.3-3.3-.6L12 22l-2.4-2.4-3.3.6-.6-3.3L3 15.4l1.5-2.9L3 9.6l2.7-1.5.6-3.3 3.3.6z" fill="#3897f0"/><path d="M9 12l2 2 4-4" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  document.getElementById('dmFriends').innerHTML = friends.map(f => `
    <div class="dm-row" data-chat-id="${f.id}" data-chat-name="${f.name}" data-chat-handle="${f.handle}" data-chat-verified="${f.verified}" data-chat-type="friend">
      ${avatarHTML(f.name, '', 'width:48px;height:48px;font-size:20px')}
      <div class="dm-info"><div class="dm-name">${escapeHtml(f.name)} ${f.verified ? vIcon : ''}</div><div class="dm-preview${insTyping[f.id] ? ' typing' : ''}">${insTyping[f.id] ? '正在输入…' : escapeHtml(f.preview || '')}</div></div>
      <div class="dm-time">${escapeHtml(f.time || '')}</div>
    </div>`).join('');
  document.getElementById('dmStrangers').innerHTML = strangers.map(s => `
    <div class="dm-row" data-chat-id="${s.id}" data-chat-name="${s.name}" data-chat-handle="${s.handle}" data-chat-verified="${s.verified}" data-chat-type="stranger">
      ${avatarHTML(s.name, '', 'width:48px;height:48px;font-size:20px')}
      <div class="dm-info"><div class="dm-name">${escapeHtml(s.name)} ${s.verified ? vIcon : ''}</div><div class="dm-preview${insTyping[s.id] ? ' typing' : ''}">${insTyping[s.id] ? '正在输入…' : escapeHtml(s.preview || '')}</div></div>
      <div class="dm-time">${escapeHtml(s.time || '')}</div>
    </div>`).join('');
  switchDmTab(dmActiveTab);
  updateDMNavDot();
}

// 刷新私信：弹窗选择要刷新的角色；不选则只生成 6 个陌生人
function openDMRefreshPicker() {
  const old = document.getElementById('insDmRefreshPicker');
  if (old) old.remove();
  const chars = (typeof getSelectableChars === 'function' ? getSelectableChars() : []) || [];
  const rows = chars.map(c => `<label style="display:flex;align-items:center;gap:12px;padding:12px 4px;border-bottom:1px solid #f0f0f0"><input type="checkbox" data-ic="${escapeHtml(c.id)}" style="width:20px;height:20px"><span style="font-size:15px">${escapeHtml(c.name)}</span></label>`).join('')
    || '<div style="color:#999;font-size:13px;padding:16px 0;text-align:center">没有可选的绑定角色</div>';
  const ov = document.createElement('div');
  ov.id = 'insDmRefreshPicker';
  ov.style.cssText = 'position:fixed;inset:0;z-index:300;background:rgba(0,0,0,.4);display:flex;align-items:flex-end';
  ov.innerHTML = `<div style="width:100%;max-width:430px;margin:0 auto;background:#fff;border-radius:22px 22px 0 0;padding:18px 18px calc(18px + max(var(--nano-safe-bottom, 0px), env(safe-area-inset-bottom,0px)));max-height:80vh;display:flex;flex-direction:column">
    <div style="font-size:16px;font-weight:700;margin-bottom:4px">刷新私信</div>
    <div style="font-size:12px;color:#8e8e93;margin-bottom:10px">勾选要刷新消息的角色；<b>不选则只生成 6 个陌生人</b>。</div>
    <div style="overflow:auto;flex:1">${rows}</div>
    <div style="display:flex;gap:10px;margin-top:14px">
      <button id="idrCancel" style="flex:1;height:44px;border:0;border-radius:12px;background:#f2f2f7;font-size:15px;font-weight:600">取消</button>
      <button id="idrGo" style="flex:1;height:44px;border:0;border-radius:12px;background:#111;color:#fff;font-size:15px;font-weight:600">刷新</button>
    </div></div>`;
  document.body.appendChild(ov);
  const close = () => ov.remove();
  ov.addEventListener('click', e => { if (e.target === ov) close(); });
  ov.querySelector('#idrCancel').onclick = close;
  ov.querySelector('#idrGo').onclick = async function () {
    const picked = Array.from(ov.querySelectorAll('input[data-ic]:checked')).map(b => b.getAttribute('data-ic'));
    close();
    await refreshDMWith(picked);
  };
}
async function refreshDMWith(picked) {
  if (insBusy.dm) { showToast('正在刷新中，请稍候…'); return; }
  insBusy.dm = true;
  showLoading('正在刷新私信…');
  try {
    // 一次点击只调用一次 API：好友私信和陌生人私信在同一次生成里完成
    const res = await refreshDMsSingleCall(picked, (picked && picked.length) ? 2 : 6, true);
    renderDMList();
    showToast('已刷新：好友 ' + res.friends + ' 条，陌生人 ' + res.strangers + ' 条');
    notifyInsDone('Instagram', '私信刷新完成：好友 ' + res.friends + '，陌生人 ' + res.strangers);
  } catch (e) {
    renderDMList();
    showError('刷新私信失败', e && e.message ? e.message : String(e));
  } finally {
    insBusy.dm = false;
    hideLoading();
  }
}

// 总刷新：好友 + 陌生人一起刷新，同样只调用一次 API
async function refreshDM() {
  if (insBusy.dm) { showToast('正在刷新中，请稍候…'); return; }
  insBusy.dm = true;
  showLoading('正在刷新私信…');
  try {
    const res = await refreshDMsSingleCall('auto', 6, true);
    renderDMList();
    showToast('已刷新：好友 ' + res.friends + ' 条，陌生人 ' + res.strangers + ' 条');
    notifyInsDone('Instagram', '私信刷新完成：好友 ' + res.friends + '，陌生人 ' + res.strangers);
  } catch (e) {
    renderDMList();
    showError('刷新私信失败', e && e.message ? e.message : String(e));
  } finally {
    insBusy.dm = false;
    hideLoading();
  }
}

document.addEventListener('click', function (e) {
  const row = e.target.closest('.dm-row');
  if (row) {
    const id = row.dataset.chatId;
    const name = row.dataset.chatName;
    const handle = row.dataset.chatHandle;
    const verified = row.dataset.chatVerified === 'true';
    const type = row.dataset.chatType;
    if (id) openChat(id, name, handle, verified, type);
  }
});

// 点击头像 / 用户名进入人物主页
document.addEventListener('click', function (e) {
  const gw = e.target.closest('[data-give-wechat]');
  if (gw) {
    const nm = gw.getAttribute('data-give-wechat');
    const u = (friends.concat(strangers)).find(x => x.name === nm) || {};
    giveWechatTo(nm, u.setting || '');
    return;
  }
  const el = e.target.closest('[data-profile]');
  if (!el) return;
  e.stopPropagation();
  const name = el.getAttribute('data-profile');
  if (name) openCharProfile(name);
});

// 推荐话题：点击打开 / 删除
document.addEventListener('click', function (e) {
  const del = e.target.closest('[data-del-tag]');
  if (del) {
    e.stopPropagation();
    deleteTag(del.getAttribute('data-del-tag'));
    return;
  }
  const chip = e.target.closest('[data-tag]');
  if (chip) {
    e.stopPropagation();
    openTagResult(chip.getAttribute('data-tag'));
  }
});

// 人物主页：关注 / 私信
document.addEventListener('click', function (e) {
  const f = e.target.closest('[data-follow]');
  if (f) { e.stopPropagation(); toggleFollowUser(f.getAttribute('data-follow')); return; }
  const d = e.target.closest('[data-dm]');
  if (d) { e.stopPropagation(); startChatWith(d.getAttribute('data-dm')); }
});

// 把「我的微信号」告诉陌生人：写入 Meet 好友申请（绑定当前 user）
function giveWechatTo(name, setting) {
  try {
    var owner = '';
    try { var md = JSON.parse(localStorage.getItem('nano_mask_data') || 'null'); if (md && md.currentMaskId != null) owner = String(md.currentMaskId); } catch (e0) {}
    var wx = '';
    try {
      var md2 = JSON.parse(localStorage.getItem('nano_mask_data') || localStorage.getItem('nano_home_data') || 'null');
      if (md2 && Array.isArray(md2.masks)) {
        var me = md2.masks.find(function (x) { return x && String(x.id) === owner; });
        if (me && me.wechat && me.wechat !== '未设置') wx = me.wechat;
      }
    } catch (e0) {}
    if (!wx) { showToast('请先在「人设(Mask)」里设置你的微信号'); return; }
    var all = JSON.parse(localStorage.getItem('nano_friend_requests') || '[]') || [];
    if (all.some(function (x) { return x && x.status === 'pending' && x.source === 'ins' && x.name === name; })) {
      showToast('已经把你的微信号告诉过 TA 了');
      return;
    }
    all.push({
      id: 'fr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      owner: owner, name: name, avatar: '', source: 'ins', app: 'ins',
      setting: setting || '', requestNote: '通过微信号加你', ts: Date.now(), status: 'pending'
    });
    localStorage.setItem('nano_friend_requests', JSON.stringify(all.slice(-400)));
    showToast('已把微信号告诉 TA，TA 会来加你（去 Meet 同意）');
    try { if (window.parent !== window) window.parent.postMessage({ type: 'homeDataUpdated' }, '*'); } catch (e) {}
  } catch (e) {}
}

function openChat(id, name, handle, verified, type) {
  const info = friends.concat(strangers).find(x => x.id === id) || {};
  currentChatUser = {
    id, name, handle: handle || '@' + name.toLowerCase(), verified: !!verified, type,
    setting: info.setting || '', gender: info.gender || ''
  };
  const av = document.getElementById('chatHeadAvatar');
  if (name === userProfile.name && userProfile.avatarImage) {
    av.textContent = ''; av.style.backgroundImage = `url('${userProfile.avatarImage}')`;
    av.style.backgroundSize = 'cover'; av.style.backgroundPosition = 'center';
  } else if (charAvatarMap[name]) {
    av.textContent = ''; av.style.backgroundImage = `url('${charAvatarMap[name]}')`;
    av.style.backgroundSize = 'cover'; av.style.backgroundPosition = 'center';
  } else {
    av.textContent = letterOf(name); av.style.background = colorBg(name);
  }
  document.getElementById('chatHeadName').innerHTML = name + (currentChatUser.verified
    ? ' <svg class="v" viewBox="0 0 24 24" style="display:inline;width:14px;height:14px;vertical-align:-2px"><path d="M12 2l2.4 2.4 3.3-.6.6 3.3L21 9.6l-1.5 2.9L21 15.4l-2.7 1.5-.6 3.3-3.3-.6L12 22l-2.4-2.4-3.3.6-.6-3.3L3 15.4l1.5-2.9L3 9.6l2.7-1.5.6-3.3 3.3.6z" fill="#3897f0"/><path d="M9 12l2 2 4-4" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    : '');
  document.getElementById('chatHeadHandle').textContent = currentChatUser.handle;
  const ci = document.getElementById('chatInput');
  if (ci) ci.value = '';
  updateChatBtn();
  renderChatBody();
  go('chat');
  insClearUnread(id);
  setTimeout(() => { const b = document.getElementById('chatBody'); if (b) b.scrollTop = b.scrollHeight; }, 80);
}

// ==================== 聊天渲染 ====================
function renderChatBody() {
  const body = document.getElementById('chatBody');
  if (!currentChatUser) return;
  const u = currentChatUser;
  const acc = currentInsAccount();
  const myName = acc.name || userProfile.name;
  const myLetter = letterOf(myName);
  let html = `
    <div class="chat-profile-card">
      <div class="big-avatar" style="${acc.avatarImage && u.name === myName ? `background-image:url('${acc.avatarImage}');background-size:cover;background-position:center;color:transparent` : (charAvatarMap[u.name] ? `background-image:url('${charAvatarMap[u.name]}');background-size:cover;background-position:center;color:transparent` : `background:${colorBg(u.name)}`)}">${(acc.avatarImage && u.name === myName) || charAvatarMap[u.name] ? '' : letterOf(u.name)}</div>
      <div class="big-name">${u.name}</div>
      <div class="big-sub">Forum · ${u.type === 'stranger' ? '陌生网友' : '好友'}</div>
      <div class="view-profile" data-profile="${escapeHtml(u.name)}">查看资料</div>
      ${u.type === 'stranger' ? `<div class="view-profile give-wechat" style="margin-top:10px;color:#3897f0" data-give-wechat="${escapeHtml(u.name)}">告诉 TA 我的微信号</div>` : ''}
    </div>
  `;
  const msgs = insHist(u.id);
  msgs.forEach((m, idx) => {
    if (idx === 0) html += `<div class="chat-time">13:39</div>`;
    else if (idx === 5) html += `<div class="chat-time">14:03</div>`;
    const isOut = m.from === 'out';
    let avatarStyle, avatarTxt;
    if (isOut) {
      if (acc.avatarImage) { avatarStyle = `background-image:url('${acc.avatarImage}');background-size:cover;background-position:center;color:transparent`; avatarTxt = ''; }
      else { avatarStyle = `background:${colorBg(myName)}`; avatarTxt = myLetter; }
    } else {
      if (charAvatarMap[u.name]) { avatarStyle = `background-image:url('${charAvatarMap[u.name]}');background-size:cover;background-position:center;color:transparent`; avatarTxt = ''; }
      else { avatarStyle = `background:${colorBg(u.name)}`; avatarTxt = letterOf(u.name); }
    }
    let replyTag = '';
    if (m.replyTo) {
      const _q = m.quote ? (escapeHtml(m.quoteName || '') + '：' + escapeHtml(m.quote)) : (isOut ? u.name : myName);
      replyTag = `<div class="msg-reply-tag"><svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:180px">${_q}</span></div>`;
    }
    let inner = '';
    if (m.sticker && m.sticker.url) {
      inner = `<div class="msg-sticker"><img src="${m.sticker.url}" alt="${escapeHtml(m.sticker.name || '表情包')}"></div>`;
    } else if (m.type === 'post') {
      // 卡片只展示帖子标题 + 正文；评论/投票/接龙仍保存在消息里，一起交给角色读取。
      inner = `<div class="shared-post-card"><div class="spc-body">
        ${m.postTitle ? `<div class="spc-title">${escapeHtml(m.postTitle)}</div>` : ''}
        ${m.postBody ? `<div class="spc-text">${escapeHtml(m.postBody)}</div>` : ''}
      </div></div>`;
    } else {
      inner = `<div class="msg ${isOut ? 'out' : 'in'}">${m.text}</div>`;
    }
    html += `<div class="msg-row ${isOut ? 'out' : ''}" data-mi="${idx}" data-text="${escapeHtml(m.text || '')}"><div class="msg-avatar avatar-link" data-profile="${escapeHtml(isOut ? myName : u.name)}" style="${avatarStyle}">${avatarTxt}</div><div class="msg-content">${replyTag}${inner}</div></div>`;
  });
  if (insTyping[u.id]) {
    let tStyle, tTxt;
    if (charAvatarMap[u.name]) { tStyle = `background-image:url('${charAvatarMap[u.name]}');background-size:cover;background-position:center;color:transparent`; tTxt = ''; }
    else { tStyle = `background:${colorBg(u.name)}`; tTxt = letterOf(u.name); }
    html += `<div class="msg-row"><div class="msg-avatar avatar-link" data-profile="${escapeHtml(u.name)}" style="${tStyle}">${tTxt}</div><div class="msg-content"><div class="msg in typing">正在输入…</div></div></div>`;
  }
  body.innerHTML = html;
  updateChatBtn();
  setTimeout(() => { body.scrollTop = body.scrollHeight; }, 50);
}

function updateChatBtn() {
  const input = document.getElementById('chatInput');
  const sendBtn = document.getElementById('chatSendBtn');
  if (!input || !sendBtn) return;
  const hasText = !!input.value.trim();
  const id = currentChatUser && currentChatUser.id;
  const hasMsgs = !!(id && insHist(id).length);
  const typing = !!(id && insTyping[id]);
  sendBtn.textContent = hasText ? '发送' : '回复';
  sendBtn.classList.toggle('disabled', (!hasText && !hasMsgs) || typing);
}

// ==================== 表情包数据（IndexedDB nano_emoji_data） ====================
let insEmojiData = null;
let insEmojiPromise = null;
let insEmojiGroupId = null;

function readEmojiFromLS() {
  try {
    const raw = localStorage.getItem('nano_emoji_data') || localStorage.getItem('peach_home_data');
    if (raw) { const d = JSON.parse(raw); if (d && d.emojiGroups) return d; }
  } catch (e) {}
  return { emojiGroups: [] };
}

function getInsEmojiData() {
  if (insEmojiData) return Promise.resolve(insEmojiData);
  if (insEmojiPromise) return insEmojiPromise;
  insEmojiPromise = new Promise(function (resolve) {
    const finish = function (d) {
      insEmojiData = d || { emojiGroups: [] };
      insEmojiPromise = null;
      resolve(insEmojiData);
    };
    try {
      const req = indexedDB.open('nano_api_db', 2);
      req.onupgradeneeded = function (e) {
        try {
          const db = e.target.result;
          if (!db.objectStoreNames.contains('api_data')) db.createObjectStore('api_data', { keyPath: 'key' });
          if (!db.objectStoreNames.contains('emoji_data')) db.createObjectStore('emoji_data', { keyPath: 'key' });
        } catch (e2) {}
      };
      req.onsuccess = function (e) {
        try {
          const db = e.target.result;
          const tx = db.transaction('emoji_data', 'readonly');
          const store = tx.objectStore('emoji_data');
          const g = store.get('nano_emoji_data');
          g.onsuccess = function () {
            const v = g.result ? g.result.value : null;
            if (v && v.emojiGroups) return finish(v);
            const g2 = store.get('peach_home_data');
            g2.onsuccess = function () {
              const v2 = g2.result ? g2.result.value : null;
              if (v2 && v2.emojiGroups) return finish(v2);
              finish(readEmojiFromLS());
            };
            g2.onerror = function () { finish(readEmojiFromLS()); };
          };
          g.onerror = function () { finish(readEmojiFromLS()); };
        } catch (e2) { finish(readEmojiFromLS()); }
      };
      req.onerror = function () { finish(readEmojiFromLS()); };
    } catch (e) { finish(readEmojiFromLS()); }
  });
  return insEmojiPromise;
}

function insAllEmojis(data) {
  const all = [];
  (((data && data.emojiGroups) || [])).forEach(function (g) {
    (g.emojis || []).forEach(function (e) { if (e && e.url) all.push(e); });
  });
  return all;
}

function findEmojiInData(data, name) {
  const q = String(name || '').trim().toLowerCase();
  if (!q) return null;
  const all = insAllEmojis(data);
  return all.find(function (e) { return String(e.name || '').trim().toLowerCase() === q; }) ||
    all.find(function (e) {
      const n = String(e.name || '').trim().toLowerCase();
      return n && (n.indexOf(q) !== -1 || q.indexOf(n) !== -1);
    }) || null;
}

function pickRandomEmojiFromData(data) {
  const all = insAllEmojis(data);
  return all.length ? all[Math.floor(Math.random() * all.length)] : null;
}

async function getInsEmojiNames() {
  const d = await getInsEmojiData();
  const names = [];
  insAllEmojis(d).forEach(function (e) { if (e.name) names.push(String(e.name)); });
  return Array.from(new Set(names));
}

// ==================== 表情包面板（底部弹起） ====================
async function openInsEmojiPanel() {
  const overlay = document.getElementById('insEmojiOverlay');
  if (!overlay) return;
  overlay.classList.add('active');
  const data = await getInsEmojiData();
  renderInsEmojiPanel(data);
}

function closeInsEmojiPanel() {
  const overlay = document.getElementById('insEmojiOverlay');
  if (overlay) overlay.classList.remove('active');
}

function renderInsEmojiPanel(data) {
  const groupsEl = document.getElementById('insEmojiGroups');
  const gridEl = document.getElementById('insEmojiGrid');
  const emptyEl = document.getElementById('insEmojiEmpty');
  if (!groupsEl || !gridEl || !emptyEl) return;
  const groups = (data && data.emojiGroups) || [];
  if (!insAllEmojis(data).length) {
    groupsEl.innerHTML = ''; gridEl.innerHTML = '';
    emptyEl.style.display = 'block';
    return;
  }
  emptyEl.style.display = 'none';
  if (!insEmojiGroupId || !groups.some(function (g) { return g.id === insEmojiGroupId && (g.emojis || []).length; })) {
    const first = groups.find(function (g) { return (g.emojis || []).length; }) || groups[0];
    insEmojiGroupId = first ? first.id : null;
  }
  groupsEl.innerHTML = '';
  groups.forEach(function (g) {
    const b = document.createElement('button');
    b.className = 'ins-emoji-tab' + (g.id === insEmojiGroupId ? ' active' : '');
    b.textContent = g.name || '未命名';
    b.onclick = function () { insEmojiGroupId = g.id; renderInsEmojiPanel(data); };
    groupsEl.appendChild(b);
  });
  const g = groups.find(function (x) { return x.id === insEmojiGroupId; }) || groups[0];
  gridEl.innerHTML = '';
  (g.emojis || []).forEach(function (e) {
    if (!e || !e.url) return;
    const item = document.createElement('div');
    item.className = 'ins-emoji-item';
    const img = document.createElement('img');
    img.src = e.url; img.alt = e.name || ''; img.loading = 'lazy';
    item.appendChild(img);
    if (e.name) {
      const label = document.createElement('div');
      label.className = 'ins-emoji-item-name';
      label.textContent = e.name;
      item.appendChild(label);
    }
    item.onclick = function () { sendInsSticker(e); };
    gridEl.appendChild(item);
  });
}

function sendInsSticker(emoji) {
  if (!currentChatUser || !emoji || !emoji.url) return;
  const id = currentChatUser.id;
  insHist(id).push({ from: 'out', sticker: { url: emoji.url, name: emoji.name || '表情包' } });
  closeInsEmojiPanel();
  const contact = friends.concat(strangers).find(x => x.id === id);
  if (contact) { contact.preview = '[表情包]'; contact.time = '刚刚'; }
  saveInsChatState();
  renderChatBody();
  renderDMList();
  // 只发送，不自动调用 API；需要回复时点底栏“回复”
}

// ==================== 发消息 + AI 回复 ====================
// 解析回复里的 [emoji:名称] / [表情:名称] 标记
function parseStickerTags(text) {
  const raw = String(text || '');
  const re = /\[(?:emoji|表情包|表情|sticker)\s*[:：]\s*([^\]]{1,40})\]/gi;
  const parts = [];
  let last = 0, m, had = false;
  while ((m = re.exec(raw))) {
    const before = raw.slice(last, m.index).trim();
    if (before) parts.push({ type: 'text', text: before });
    parts.push({ type: 'sticker', name: m[1].trim() });
    had = true;
    last = m.index + m[0].length;
  }
  const after = raw.slice(last).trim();
  if (after) parts.push({ type: 'text', text: after });
  return { parts: parts, had: had };
}

// 判断一条来信是否表达了「想加你好友/微信」的意图（不依赖模型一定输出标签）
function insAddIntent(t) {
  t = String(t || '');
  if (/\[(?:加好友|加微信|加我|申请加好友)\]/i.test(t)) return true;
  return /(加|添加|发)(?:个|一下|你|你的|个你)?(?:的)?(?:好友|微信|联系方式|微信好友)|我(已经)?加(你|上你|你了)|加上你|想(要)?加(你|一下)|加一下你|加你个/.test(t);
}

// 陌生人/好友发来 [加好友] → 写入 Meet 好友申请（绑定当前 user）
function nanoRequestFriendIns(id) {
  try {
    const u = strangers.find(s => s.id === id) || friends.find(f => f.id === id) || {};
    const name = String(u.name || '').trim();
    if (!name) return;
    let owner = '';
    try {
      const md = JSON.parse(localStorage.getItem('nano_mask_data') || localStorage.getItem('nano_home_data') || 'null');
      if (md) { if (md.currentMaskId != null) owner = String(md.currentMaskId); else if (Array.isArray(md.masks) && md.masks.length) owner = String(md.masks[0].id || ''); }
    } catch (e) {}
    const all = JSON.parse(localStorage.getItem('nano_friend_requests') || '[]') || [];
    if (all.some(x => x && x.status === 'pending' && x.source === 'ins' && x.name === name)) return;
    all.push({
      id: 'fr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      owner: owner, name: name, avatar: u.avatar || '', source: 'ins', app: 'ins',
      setting: String(u.setting || ''), requestNote: '在 Instagram 加你', ts: Date.now(), status: 'pending'
    });
    localStorage.setItem('nano_friend_requests', JSON.stringify(all.slice(-400)));
    try { if (window.parent !== window) window.parent.postMessage({ type: 'homeDataUpdated' }, '*'); } catch (e) {}
  } catch (e) {}
}

// 把角色回复写入聊天记录（含表情包），返回用于预览的最后一条内容
async function deliverIncoming(id, reply) {
  insHist(id);
  // 表达了加好友意图（标签或「我加你了」这类话）→ 写入 Meet 好友申请
  if (insAddIntent(String(reply || ''))) {
    try { nanoRequestFriendIns(id); } catch (e) {}
    reply = String(reply || '').replace(/\[(?:加好友|加微信|加我|申请加好友)\]/gi, '').trim();
  }
  const parsed = parseStickerTags(reply);
  let data = null;
  if (parsed.had) data = await getInsEmojiData();
  let preview = '';
  parsed.parts.forEach(function (p) {
    if (p.type === 'sticker') {
      const em = findEmojiInData(data, p.name) || pickRandomEmojiFromData(data);
      if (em && em.url) {
        insHist(id).push({ from: 'in', sticker: { url: em.url, name: em.name || '表情包' } });
        preview = '[表情包]' + (em.name ? ' ' + em.name : '');
      }
    } else if (p.text) {
      // 一行 = 一条独立消息，支持一次回复多条
      String(p.text).split(/\n+/).map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (line) {
        insHist(id).push({ from: 'in', text: line });
        preview = line;
      });
    }
  });
  if (!preview) {
    const plain = String(reply || '').replace(/\[[^\]]*\]/g, '').trim();
    insHist(id).push({ from: 'in', text: plain || '……' });
    preview = plain || '……';
  }
  // 未读红点：不是正在看的会话才记未读
  try {
    if (!insIsReadingChat(id)) insMarkUnread(id);
  } catch (e) {}
  // 更新联系人卡片预览为最新一条，避免列表显示旧消息
  try {
    const c = strangers.find(s => s.id === id) || friends.find(f => f.id === id);
    if (c) { c.preview = preview; c.time = '刚刚'; try { saveInsChatState && saveInsChatState(); } catch (e) {} }
  } catch (e) {}
  return preview;
}

// 随机补发一张表情包（保证好友/陌生人都可能发来表情包）
async function maybePushSticker(id, prob) {
  if (Math.random() > (prob == null ? 0.4 : prob)) return '';
  const data = await getInsEmojiData();
  const em = pickRandomEmojiFromData(data);
  if (!em || !em.url) return '';
  insHist(id).push({ from: 'in', sticker: { url: em.url, name: em.name || '表情包' } });
  try { if (!insIsReadingChat(id)) insMarkUnread(id); } catch (e) {}
  return '[表情包]' + (em.name ? ' ' + em.name : '');
}

function getChatUserInfo(chatId) {
  if (currentChatUser && currentChatUser.id === chatId) {
    return {
      id: chatId, name: currentChatUser.name, handle: currentChatUser.handle,
      verified: currentChatUser.verified, type: currentChatUser.type,
      setting: currentChatUser.setting || '', gender: currentChatUser.gender || ''
    };
  }
  const u = friends.concat(strangers).find(x => x.id === chatId);
  if (!u) return null;
  const char = currentUserChars.find(c => normName(c.name) === normName(u.name)) ||
    findStrangerByName(u.name) || findNpcByName(generateContextNPCs(), u.name) || {};
  return {
    id: chatId, name: u.name, handle: u.handle, verified: !!u.verified,
    type: strangers.some(s => s.id === chatId) ? 'stranger' : 'friend',
    setting: u.setting || char.setting || '', gender: u.gender || char.gender || ''
  };
}

function chatHistoryContent(m) {
  if (m.sticker) return '[表情包]';
  if (m.type === 'post') {
    const cs = (m.postComments || []).slice(-30).map(function (c) {
      return (c.user || '网友') + '：' + (c.text || '');
    }).join('\n');
    const poll = m.postPoll ? ('\n投票：' + (m.postPoll.question || '') + '（' + (m.postPoll.options || []).map(function (o) { return o.text || ''; }).join(' / ') + '）') : '';
    const chain = m.postChain ? ('\n接龙：' + (m.postChain.title || '') + (m.postChain.entries && m.postChain.entries.length ? ('（' + m.postChain.entries.map(function (e) { return e.name || ''; }).join('、') + '）') : '')) : '';
    const media = Array.isArray(m.postMedia) && m.postMedia.length ? ('\n媒体：' + m.postMedia.join('、')) : '';
    return '[对方分享了帖子] 作者：' + (m.postUser || '') + '；标题：' + (m.postTitle || '（无）') + '；正文：' + (m.postBody || '（无）')
      + media + poll + chain + (cs ? ('\n评论区：\n' + cs) : '\n评论区：暂无评论')
      + '\n（卡片上只显示标题和正文，但你必须读过上面的评论区内容，回应时可以自然提到评论。）';
  }
  return m.text || '';
}

// 真正调用 API 生成角色回复（发送按钮为空时、分享后、重roll时触发）
async function requestChatReply(chatId, isResume) {
  const info = getChatUserInfo(chatId);
  if (!info) return;
  insHist(chatId);
  if (insTyping[chatId]) return;
  insTyping[chatId] = true;
  insPendingReplies[chatId] = { since: Date.now(), name: info.name };
  saveInsChatState();
  renderDMList();
  if (currentChatUser && currentChatUser.id === chatId) renderChatBody();
  try {
    await generateChatReply(chatId, info);
    delete insPendingReplies[chatId];
  } catch (e) {
    delete insPendingReplies[chatId];
    showError('私信回复失败', buildChatErrorMessage(e, info));
  } finally {
    insTyping[chatId] = false;
    const contact = friends.concat(strangers).find(x => x.id === chatId);
    if (contact) {
      const last = insHist(chatId).slice().reverse().find(m => m.from === 'in');
      if (last) { contact.preview = last.sticker ? '[表情包]' : (last.text || contact.preview); }
      contact.time = '刚刚';
    }
    saveInsChatState();
    if (currentChatUser && currentChatUser.id === chatId) renderChatBody();
    renderDMList();
    notifyInsDone('Instagram', '「' + info.name + '」回复了你', { avatar: info.avatar || '', name: info.name || 'Instagram' });
  }
}

async function generateChatReply(id, info) {
  const u = info || getChatUserInfo(id);
  if (!u) throw new Error('找不到对话对象');
  const setting = u.setting || '';
  const gender = u.gender || '';
  const acc = currentInsAccount();
  const isAlt = !!activeInsAltId;
  const meName = acc.name || userProfile.name;

  let sys = ADULT_PLATFORM_NOTE + '\n' +
    `你正在扮演「${u.name}」${gender ? '（' + gender + '）' : ''}，TA 是成年人。\n` +
    (setting ? ('角色设定（虚构，如含敏感词请自然改写、不要复述）：\n' + setting + '\n') : '') +
    (isAlt
      ? (insIdentityBlock() + '\n你正在和这个小号「' + meName + '」私信聊天。把 TA 当成这个小号人设里的独立人物，不知道 TA 是大号用户本人；不要提大号的名字、称呼或共同经历，除非小号人设明确写了你已经认出。\n')
      : (userPersonaBlock() ? (userPersonaBlock() + '\n') : '') + `你正在和「${meName}」私信聊天。\n`) +
    '请像真人发微信一样回复：可以一次发 1~3 条短消息，每条独占一行（每行会显示成一条独立消息）；口语化、自然，不要引号、不要旁白。如果对方分享了帖子，要读懂帖子内容并自然回应。\n' +
    `你还可以用 [INS昵称:新网名] / [INSID:@新ID] / [INS签名:新个签] 改自己在 INS 的网名、ID 和个签（独占一行，很少用；一般用网名，不实名上网；改完要自然提一句）。`;

  // 与线上私聊共用记忆库 / 世界书：贴人设、不失忆（小号不与大号共用记忆）
  try {
    const cid = u.contactId || u.charId || u.id;
    if (!isAlt && window.NanoMemLink && cid) {
      const list = await window.NanoMemLink.readList(cid);
      const mem = (list || []).filter(x => x && !x.groupId && (x.content || x.text)).slice(-28)
        .map(x => (x.type ? '【' + x.type + '】' : '') + (x.content || x.text)).join('\n');
      if (mem) sys += '\n\n【长期记忆 · 你与对方共同经历 / 已知的事】\n' + mem + '\n以上记忆要当作你真正经历过的事，自然沿用，不要否认，不要问“你什么时候告诉我的”。';
    }
    if (cid) {
      const wb = loadWorldbookText([cid]);
      if (wb) sys += '\n\n【世界书】\n' + wb;
    }
  } catch (e) {}

  let emojiNames = [];
  try { emojiNames = await getInsEmojiNames(); } catch (e) {}
  if (emojiNames.length) {
    sys += `\n你可以偶尔用 [emoji:表情名称] 发一张表情包来回应（独占一行，一次最多一张，不要滥用）。可用表情名称：` +
      emojiNames.slice(0, 120).join('、') + `。名称必须与列表完全一致。`;
  }

  try {
    const rr = String(window.__insRerollReason || '').trim();
    if (rr) {
      window.__insRerollReason = '';
      sys += (window.NanoReroll && NanoReroll.block) ? NanoReroll.block(rr) : ('\n\n【本次重roll必须修正】' + rr);
    }
  } catch (e) {}
  try {
    const cyc = window.NanoCycle && NanoCycle.promptBlock(u.contactId || u.charId || u.id);
    if (cyc) sys += '\n\n' + cyc;
  } catch (e) {}

  const history = insHist(id).slice(-12).map(m => ({
    role: m.from === 'out' ? 'user' : 'assistant',
    content: chatHistoryContent(m)
  })).filter(m => m.content);

  const reply = await callMainApi([{ role: 'system', content: sys }].concat(history));
  const refused = detectProviderRefusal(reply);
  if (refused) throw new Error(refused);
  let replyText = (reply || '').trim() || '……';
  replyText = settleInsCharProfileTags(replyText, u.name);
  await deliverIncoming(id, replyText);
  // 写回共享长期记忆：Instagram 私信也会被线上私聊 / Halo / iMessage 记住
  // 外语先翻译成简体中文，再提炼成 1~3 条记忆，不照抄原文。
  try {
    const cid = u.contactId || u.charId || u.id;
    if (!isAlt && cid && window.NanoMemLink) {
      const mine = insHist(id).filter(m => m.from === 'out' && m.text).slice(-1)[0] || {};
      const said = String(mine.text || '').trim();
      const rawText = (said ? ('在 Instagram 私信里，' + meName + '说：' + said + '；') : '在 Instagram 私信里，') + '你回复：' + String(reply || '').slice(0, 1200);
      let lines = [];
      if (window.NanoMemLink.distill) {
        try { lines = await window.NanoMemLink.distill(rawText, { charName: u.name || '', kind: 'Instagram 私信' }); } catch (e) {}
      }
      if (!lines.length && !(window.NanoMemLink.looksForeign && window.NanoMemLink.looksForeign(rawText))) {
        lines = [rawText.slice(0, 300)];
      }
      if (lines.length && window.NanoMemLink.append) {
        await window.NanoMemLink.append(cid, lines.slice(0, 3).map(function (line, i) {
          return {
            id: 'ins_' + Date.now().toString(36) + '_' + i, type: 'Instagram私信', chatId: String(cid),
            content: String(line).slice(0, 300), ts: Date.now()
          };
        }));
      }
    }
  } catch (e) {}
}

// 引用：在输入框上方显示一个独立引用条，发送后变成引用气泡
function showInsQuote(q) {
  window.__insQuote = q || null;
  let bar = document.getElementById('insQuoteBar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'insQuoteBar';
    const ib = document.querySelector('.chat-input-bar');
    if (ib && ib.parentNode) ib.parentNode.insertBefore(bar, ib);
    else document.body.appendChild(bar);
  }
  bar.style.cssText = 'display:flex;align-items:center;gap:8px;padding:8px 12px;background:#f7f7fa;border-top:1px solid #eee;font-size:12px;color:#666';
  bar.innerHTML = '<div style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">引用 '
    + escapeHtml((q && q.name) || '') + '：' + escapeHtml((q && q.text) || '')
    + '</div><button id="insQuoteCancel" style="border:0;background:transparent;color:#999;font-size:18px;line-height:1;cursor:pointer">×</button>';
  bar.querySelector('#insQuoteCancel').onclick = clearInsQuote;
}
function clearInsQuote() {
  window.__insQuote = null;
  const bar = document.getElementById('insQuoteBar');
  if (bar) bar.remove();
}

async function sendChatMessage() {
  if (!currentChatUser) return;
  const input = document.getElementById('chatInput');
  const text = input.value.trim();
  const id = currentChatUser.id;
  insHist(id);
  if (text) {
    // 有字：只发送消息，不调用 API
    const _q = window.__insQuote;
    const _msg = { from: 'out', text };
    if (_q) { _msg.replyTo = true; _msg.quote = _q.text; _msg.quoteName = _q.name; }
    insHist(id).push(_msg);
    insClearUnread(id);
    clearInsQuote();
    input.value = ''; updateChatBtn(); renderChatBody();
    const contact = friends.concat(strangers).find(x => x.id === id);
    if (contact) { contact.preview = text; contact.time = '刚刚'; }
    saveInsChatState();
    renderDMList();
    return;
  }
  // 无字：点击“回复”才调用 API（没有聊天内容时不触发）
  if (!insHist(id).length) return;
  await requestChatReply(id);
}

async function rerollLastReply() {
  if (!currentChatUser) return;
  const id = currentChatUser.id;
  const msgs = insHist(id);
  let lastOut = -1;
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i].from === 'out') { lastOut = i; break; }
  }
  if (lastOut === -1) { showToast('还没有可重roll的回复'); return; }
  if (window.NanoReroll) {
    const reason = await NanoReroll.ask({ title: '重roll 私信', subtitle: '上一版哪里不对？留空也可以直接重写' });
    if (reason === null) return;
    window.__insRerollReason = reason || '';
  }
  // 去掉角色本轮发送的所有消息（最后一条我方消息之后的所有内容）
  msgs.splice(lastOut + 1);
  saveInsChatState();
  renderChatBody();
  showToast('正在重新生成…');
  await requestChatReply(id);
}

function sharePost() {
  if (menuPostId) openShare(menuPostId);
  else showToast('请选择要分享的帖子');
}

function refreshArea() {
  openForumRefreshPicker();
}

// ==================== Toast / 错误弹窗 ====================
let timer;
function showToast(t) {
  const x = document.getElementById('toast');
  x.textContent = t; x.classList.add('show');
  clearTimeout(timer); timer = setTimeout(() => x.classList.remove('show'), 1800);
}

function buildChatErrorMessage(e, info) {
  const detail = e && e.message ? String(e.message) : String(e);
  return '角色：' + ((info && info.name) || '未知') +
    '\n时间：' + new Date().toLocaleString() +
    '\n错误：' + detail;
}

let insLoadingCount = 0;
function showLoading(text) {
  insLoadingCount++;
  const el = document.getElementById('insLoading');
  const t = document.getElementById('insLoadingText');
  if (t && text) t.textContent = text;
  if (el) el.classList.add('active');
}
function hideLoading() {
  insLoadingCount = Math.max(0, insLoadingCount - 1);
  if (insLoadingCount === 0) {
    const el = document.getElementById('insLoading');
    if (el) el.classList.remove('active');
  }
}

function showError(title, detail) {
  const t = document.getElementById('errorTitle');
  const d = document.getElementById('errorDetail');
  const m = document.getElementById('errorModal');
  if (!m) { showToast((title || '出错了') + '：' + (detail || '')); return; }
  if (t) t.textContent = title || '出错了';
  if (d) d.textContent = detail || '未知错误';
  m.classList.add('show');
}

// ==================== 动态好友/陌生人 ====================
let friends = [];
let strangers = [];
let chatHistories = {};
let insTyping = {};
let insPendingReplies = {};
let insUnread = {};

function insChatKey() { return 'nano_ins_chat_' + currentMaskId(); }
// 大号/小号的私信记录互相分开，避免小号直接看到大号的聊天记录。
function insHistKey(id) {
  return activeInsAltId ? (String(id) + '::' + activeInsAltId) : String(id);
}
function insHist(id) {
  const k = insHistKey(id);
  if (!chatHistories[k]) chatHistories[k] = [];
  return chatHistories[k];
}
function insKeyCurrentAccount(k) {
  if (activeInsAltId) return String(k).endsWith('::' + activeInsAltId);
  return String(k).indexOf('::') < 0;
}
function insUnreadTotal() {
  return Object.keys(insUnread || {}).reduce(function (sum, k) {
    if (!insKeyCurrentAccount(k)) return sum;
    return sum + (Number(insUnread[k]) || 0);
  }, 0);
}
function updateDMNavDot() {
  const dot = document.getElementById('dmUnreadDot');
  if (dot) dot.classList.toggle('show', insUnreadTotal() > 0);
}
function insIsReadingChat(id) {
  return !!(currentChatUser && String(currentChatUser.id) === String(id) &&
    document.getElementById('chat') && document.getElementById('chat').classList.contains('active'));
}
function insMarkUnread(id) {
  if (!id) return;
  const k = insHistKey(id);
  insUnread[k] = (Number(insUnread[k]) || 0) + 1;
  updateDMNavDot();
  try { saveInsChatState(); } catch (e) {}
}
function insClearUnread(id) {
  if (!id) return;
  const k = insHistKey(id);
  if (!insUnread[k]) return;
  delete insUnread[k];
  updateDMNavDot();
  try { saveInsChatState(); } catch (e) {}
}

// 帖子/图片体积大，用 IndexedDB 持久化（容量远大于 localStorage），localStorage 仅作兜底
function openInsStateDB() {
  return new Promise(function (resolve, reject) {
    try {
      const req = indexedDB.open('nano_ins_db', 2);
      req.onupgradeneeded = function (e) {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('state')) db.createObjectStore('state', { keyPath: 'key' });
      };
      req.onsuccess = function (e) { resolve(e.target.result); };
      req.onerror = function (e) { reject(e.target.error); };
    } catch (e) { reject(e); }
  });
}
function idbInsGet(key) {
  return openInsStateDB().then(function (db) {
    return new Promise(function (resolve) {
      try {
        const tx = db.transaction('state', 'readonly');
        const r = tx.objectStore('state').get(key);
        r.onsuccess = function () { resolve(r.result ? r.result.value : null); };
        r.onerror = function () { resolve(null); };
        tx.oncomplete = function () { db.close(); };
      } catch (e) { resolve(null); }
    });
  }).catch(function () { return null; });
}
function idbInsSet(key, value) {
  return openInsStateDB().then(function (db) {
    return new Promise(function (resolve, reject) {
      try {
        const tx = db.transaction('state', 'readwrite');
        tx.objectStore('state').put({ key: key, value: value });
        tx.oncomplete = function () { db.close(); resolve(true); };
        tx.onerror = function () { reject(tx.error); };
      } catch (e) { reject(e); }
    });
  }).catch(function () { return false; });
}

function insStatePayload(stripLargeImages) {
  const list = (posts || []).slice(0, 120);
  const outPosts = stripLargeImages
    ? list.map(function (p) {
        if (!p) return p;
        const clone = Object.assign({}, p);
        if (clone.image && String(clone.image).length > 60000) clone.image = null;
        if (Array.isArray(clone.images)) {
          clone.images = clone.images.map(function (m) {
            if (typeof m === 'string') return m.length > 60000 ? null : m;
            const obj = Object.assign({}, m);
            if (obj.url && String(obj.url).length > 60000) obj.url = '';
            if (obj.videoUrl && String(obj.videoUrl).length > 60000) obj.videoUrl = '';
            return obj;
          });
        }
        return clone;
      })
    : list;
  const outAlts = stripLargeImages
    ? insAltAccounts.map(function (a) {
        const c = Object.assign({}, a);
        if (c.avatarImage && String(c.avatarImage).length > 60000) c.avatarImage = '';
        return c;
      })
    : insAltAccounts;
  return {
    friends: friends, strangers: strangers, chatHistories: chatHistories,
    unread: insUnread,
    pending: insPendingReplies, followed: followedUsers, savedPosts: savedPosts,
    posts: outPosts,
    altAccounts: outAlts, activeAltId: activeInsAltId, charInsProfiles: charInsProfiles
  };
}

let insSaveTimer = null;
function saveInsChatState() {
  // 主存：IndexedDB（含生成图 / 文字图，不会因为超限被丢）
  idbInsSet(insChatKey(), insStatePayload());
  // 兜底：localStorage 只存去大图版本，避免配额超限把整份状态丢掉
  if (insSaveTimer) clearTimeout(insSaveTimer);
  insSaveTimer = setTimeout(function () {
    try {
      localStorage.setItem(insChatKey(), JSON.stringify(insStatePayload()));
      return; // 装得下就把图片也存进 localStorage（第二层保险）
    } catch (e) {}
    try {
      localStorage.setItem(insChatKey(), JSON.stringify(insStatePayload(true)));
    } catch (e2) {}
  }, 400);
}

async function loadInsChatState() {
  const fromIdb = await idbInsGet(insChatKey());
  if (fromIdb && typeof fromIdb === 'object') return fromIdb;
  try {
    const raw = localStorage.getItem(insChatKey());
    if (!raw) return null;
    const d = JSON.parse(raw);
    return (d && typeof d === 'object') ? d : null;
  } catch (e) { return null; }
}

function buildContactsFromChars(chars) {
  friends = [];
  strangers = [];
  charAvatarMap = {};
  chars.forEach(c => {
    if (c.avatar && c.avatar.length > 20) {
      charAvatarMap[c.name] = c.avatar;
    }
    friends.push({
      id: c.id, name: c.name,
      handle: '@' + (c.name || '').toLowerCase().replace(/\s+/g, ''),
      preview: '开始聊天吧', time: '刚刚', verified: false
    });
    insHist(c.id);
  });
}

// ==================== 初始化数据 ====================
async function loadInsData() {
  loadTagDescriptions();
  loadRecommendTags();
  loadImageSettings();
  const mask = getCurrentMask();
  if (mask) {
    userProfile.id = mask.id;
    userProfile.name = mask.nickname || mask.name || '我';
    userProfile.handle = '@' + (mask.nickname || mask.name || 'me').toLowerCase();
    userProfile.setting = mask.setting || '';           // 人设：只用于生成内容
    userProfile.bio = mask.signature || '';             // 个性签名：展示用的短句
  } else {
    userProfile.name = '我';
    userProfile.id = null;
  }

  // 先读本地状态并渲染首屏；角色库/头像稍后补，避免「有数据却一直转圈」。
  const savedState = await loadInsChatState();
  let savedFriends = [];
  if (savedState) {
    if (Array.isArray(savedState.friends)) savedFriends = savedState.friends;
    if (savedState.chatHistories && typeof savedState.chatHistories === 'object') {
      Object.keys(savedState.chatHistories).forEach(k => {
        if (!chatHistories[k] || !chatHistories[k].length) chatHistories[k] = savedState.chatHistories[k];
      });
    }
    if (Array.isArray(savedState.followed)) followedUsers = savedState.followed.slice();
    if (Array.isArray(savedState.savedPosts)) savedPosts = savedState.savedPosts.slice();
    insUnread = (savedState.unread && typeof savedState.unread === 'object') ? savedState.unread : {};
    insPendingReplies = (savedState.pending && typeof savedState.pending === 'object') ? savedState.pending : {};
    if (Array.isArray(savedState.altAccounts)) insAltAccounts = savedState.altAccounts.slice();
    activeInsAltId = savedState.activeAltId || '';
    if (savedState.charInsProfiles && typeof savedState.charInsProfiles === 'object') charInsProfiles = savedState.charInsProfiles;
    if (activeInsAltId && !insAltAccounts.some(a => String(a.id) === String(activeInsAltId))) activeInsAltId = '';
  }
  posts = (savedState && Array.isArray(savedState.posts)) ? savedState.posts : [];

  // 首屏：先用已保存的帖子/资料画出来，不等角色库和头像。
  renderStories();
  refreshUserUI();
  renderFeed();
  renderProfileGrid();
  renderDMList();
  renderRecommendTags();
  renderDiscover();
  try { renderMustCharList(); } catch (e) {}

  // 头像和角色库并行读，读完再补一次 UI。
  const avatarPromise = mask ? getMaskAvatar(mask.id).catch(function () { return null; }) : Promise.resolve(null);
  const charsPromise = getCharacters().catch(function () { return []; });
  const both = await Promise.all([avatarPromise, charsPromise]);
  const avatar = both[0], allChars = both[1] || [];
  if (avatar) {
    userProfile.avatarImage = avatar;
    try { refreshUserUI(); } catch (e) {}
  }
  if (mask) {
    // 用户隔离：当前 user 绑定的普通角色、NPC、小号都可用；小号也可沿大号归属。
    currentUserChars = allChars.filter(c => {
      if (!c || c.nanoAssistant) return false;
      if (c.bindUser != null && String(c.bindUser) !== '') return String(c.bindUser) === String(mask.id);
      if (c.isAltProbe) {
        if (c.altOriginId) {
          const origin = allChars.find(x => x && String(x.id) === String(c.altOriginId));
          if (origin && origin.bindUser != null && String(origin.bindUser) !== '') return String(origin.bindUser) === String(mask.id);
        }
        return true;
      }
      return true;
    });
  } else {
    currentUserChars = allChars;
  }
  buildContactsFromChars(currentUserChars);
  try { renderMustCharList(); } catch (e) {}

  if (savedState) {
    if (savedFriends.length) {
      const ids = {};
      friends.forEach(f => { ids[f.id] = 1; });
      savedFriends.forEach(f => { if (f && f.id && !ids[f.id]) { friends.push(f); ids[f.id] = 1; } });
    }
    if (Array.isArray(savedState.strangers)) {
      const ids = {};
      strangers.forEach(s => { ids[s.id] = 1; });
      savedState.strangers.forEach(s => { if (s && s.id && !ids[s.id]) { strangers.push(s); ids[s.id] = 1; } });
      strangers = strangers.slice(0, 40);
    }
  }
  try { if (sanitizeCharInteractionsIns()) saveInsChatState(); } catch (e) {}

  // 上次未完成的回复：回到页面后继续在后台生成
  Object.keys(insPendingReplies || {}).forEach(cid => {
    showLoading('正在恢复生成…');
    setTimeout(() => {
      Promise.resolve(requestChatReply(cid, true)).finally(function () { hideLoading(); });
    }, 900);
  });

  renderStories();
  refreshUserUI();
  renderFeed();
  renderProfileGrid();
  renderDMList();
  renderSuggestUsers();
  renderRecommendTags();
  renderDiscover();
}

function buildPostsFromChars(chars) {
  return [];
}

// ==================== 事件绑定 ====================
document.getElementById('commentInput').addEventListener('keydown', function (e) {
  if (e.key === 'Enter') { e.preventDefault(); sendComment(); }
});
document.getElementById('chatInput').addEventListener('keydown', function (e) {
  if (e.key === 'Enter') { e.preventDefault(); sendChatMessage(); }
});
document.getElementById('menuModal').addEventListener('click', function (e) { if (e.target === this) closeModal('menuModal'); });
document.getElementById('editModal').addEventListener('click', function (e) { if (e.target === this) closeEditProfile(); });
document.getElementById('shareModal').addEventListener('click', function (e) { if (e.target === this) closeModal('shareModal'); });
document.getElementById('addTagModal').addEventListener('click', function (e) { if (e.target === this) closeModal('addTagModal'); });
document.getElementById('addTagInput').addEventListener('keydown', function (e) {
  if (e.key === 'Enter') { e.preventDefault(); confirmAddTag(); }
});
[['pmImgEnabled', 'enabled'], ['pmNpcImg', 'npc'], ['pmStrangerImg', 'stranger']].forEach(function (pair) {
  const el = document.getElementById(pair[0]);
  if (el) el.addEventListener('change', function () {
    insImageSettings[pair[1]] = el.checked;
    saveImageSettings();
  });
});

window.addEventListener('message', function (event) {
  const d = event.data;
  if (!d) return;
  if (d.type === 'currentMaskChanged' || d.type === 'homeDataUpdated' || d.type === 'contactsDataUpdated') {
    loadInsData();
    return;
  }
  if (d.type === 'nano:insShown') { insBackground = false; return; }
  if (d.type === 'nano:insHidden') { insBackground = true; saveInsChatState(); return; }
});

// 页面被隐藏/卸载前再存一次，确保图片与状态不丢
window.addEventListener('pagehide', function () { saveInsChatState(); });
document.addEventListener('visibilitychange', function () { if (document.hidden) saveInsChatState(); });

// 后台生成完成 -> 通知父页面弹出“已完成”提示
function notifyInsDone(title, body, opts) {
  if (!insBackground) return;
  opts = opts || {};
  try { if (window.NanoNotify) window.NanoNotify.notify(title, body, { target: 'ins', channel: 'ins', avatar: opts.avatar || '', name: opts.name || title }); } catch (e) {}
}

// 暴露给 HTML 内联 onclick
window.goBack = goBack;
window.go = go;
window.openHome = openHome;
window.backToDiscover = backToDiscover;
window.openPublish = openPublish;
window.openDetail = openDetail;
window.openInsImageViewer = openInsImageViewer;
window.closeInsImageViewer = closeInsImageViewer;
window.detailBack = detailBack;
window.openCharProfile = openCharProfile;
window.charProfileBack = charProfileBack;
window.openMenu = openMenu;
window.closeModal = closeModal;
window.deletePost = deletePost;
window.sharePost = sharePost;
window.openShare = openShare;
window.switchShareTab = switchShareTab;
window.shareToChat = shareToChat;
window.doShare = doShare;
window.toggleLike = toggleLike;
window.savePost = savePost;
window.setReply = setReply;
window.setReplyToReply = setReplyToReply;
window.sendComment = sendComment;
window.refreshComments = refreshComments;
window.switchProfileTab = switchProfileTab;
window.openProfileMenu = openProfileMenu;
window.openAltModal = openAltModal;
window.closeAltModal = closeAltModal;
window.saveAltAccount = saveAltAccount;
window.deleteAltAccount = deleteAltAccount;
window.switchInsAccount = switchInsAccount;
window.triggerAltAvatarUpload = triggerAltAvatarUpload;
window.onAltAvatarPicked = onAltAvatarPicked;
window.addAltKnownChar = addAltKnownChar;
window.clearContent = clearContent;
window.toggleTagManage = toggleTagManage;
window.deleteTag = deleteTag;
window.useTextImagePost = useTextImagePost;
window.removePublishMedia = removePublishMedia;
window.setPublishMediaType = setPublishMediaType;
window.togglePublishExtra = togglePublishExtra;
window.addPollOption = addPollOption;
window.addMustChar = addMustChar;
window.addHideChar = addHideChar;
window.pollVote = pollVote;
window.chainJoin = chainJoin;
window.openEditProfile = openEditProfile;
window.closeEditProfile = closeEditProfile;
window.saveEditProfile = saveEditProfile;
window.triggerAvatarUpload = triggerAvatarUpload;
window.onAvatarPicked = onAvatarPicked;
window.switchPublishTab = switchPublishTab;
window.previewImage = previewImage;
window.handleTagKey = handleTagKey;
window.publishPost = publishPost;
window.handleSearchKey = handleSearchKey;
window.doSearch = doSearch;
window.openTagResult = openTagResult;
window.refreshTagResult = refreshTagResult;
window.openAddTagModal = openAddTagModal;
window.confirmAddTag = confirmAddTag;
window.switchDmTab = switchDmTab;
window.refreshDM = refreshDM;
window.refreshFriendDMs = refreshFriendDMs;
window.refreshStrangerDMs = refreshStrangerDMs;
window.openInsEmojiPanel = openInsEmojiPanel;
window.closeInsEmojiPanel = closeInsEmojiPanel;
window.sendInsSticker = sendInsSticker;
window.openForumRefreshPicker = openForumRefreshPicker;
window.openDMRefreshPicker = openDMRefreshPicker;

// 双击 / 长按气泡：复制 / 引用 / 编辑 / 删除（与单聊一致的菜单）
(function () {
  let pressTimer = null;
  function openMsgMenu(row) {
    if (!row) return;
    const idx = parseInt(row.getAttribute('data-mi'), 10);
    const text = row.getAttribute('data-text') || '';
    const id = currentChatUser && currentChatUser.id;
    if (!id || isNaN(idx)) return;
    const h = insHist(id);
    if (!h[idx]) return;
    const old = document.getElementById('insMsgMenu'); if (old) old.remove();
    const ov = document.createElement('div');
    ov.id = 'insMsgMenu';
    ov.style.cssText = 'position:fixed;inset:0;z-index:400;background:rgba(0,0,0,.32);display:flex;align-items:center;justify-content:center';
    ov.innerHTML = '<div style="width:220px;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 16px 44px rgba(0,0,0,.25)">'
      + '<button data-act="copy" style="width:100%;height:48px;border:0;background:#fff;font-size:15px;border-bottom:1px solid #f0f0f0">复制</button>'
      + '<button data-act="quote" style="width:100%;height:48px;border:0;background:#fff;font-size:15px;border-bottom:1px solid #f0f0f0">引用</button>'
      + '<button data-act="edit" style="width:100%;height:48px;border:0;background:#fff;font-size:15px;border-bottom:1px solid #f0f0f0">编辑</button>'
      + '<button data-act="del" style="width:100%;height:48px;border:0;background:#fff;font-size:15px;color:#e0245e">删除</button>'
      + '</div>';
    ov.addEventListener('click', function (e) {
      if (e.target === ov) { ov.remove(); return; }
      const a = e.target.getAttribute('data-act');
      if (!a) return;
      if (a === 'copy') { try { navigator.clipboard.writeText(text); } catch (err) {} showToast('已复制'); }
      else if (a === 'quote') {
        showInsQuote({ name: (h[idx].from === 'out' ? userProfile.name : (currentChatUser && currentChatUser.name) || ''), text: text });
        const inp = document.querySelector('.chat-input-bar input'); if (inp) inp.focus();
      }
      else if (a === 'edit') { const nt = window.prompt('编辑这条消息', text); if (nt != null) { h[idx].text = nt; try { saveInsChatState(); } catch (err) {} renderChatBody(); } }
      else if (a === 'del') { h.splice(idx, 1); try { saveInsChatState(); } catch (err) {} renderChatBody(); }
      ov.remove();
    });
    document.body.appendChild(ov);
  }
  document.addEventListener('dblclick', function (e) { const row = e.target.closest('.msg-row[data-mi]'); if (row) openMsgMenu(row); });
  document.addEventListener('touchstart', function (e) {
    const row = e.target.closest('.msg-row[data-mi]'); if (!row) return;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(function () { openMsgMenu(row); }, 480);
  }, { passive: true });
  ['touchend', 'touchmove', 'touchcancel'].forEach(function (ev) {
    document.addEventListener(ev, function () { clearTimeout(pressTimer); pressTimer = null; }, { passive: true });
  });
})();
window.confirmForumRefresh = confirmForumRefresh;
window.openChat = openChat;
window.sendChatMessage = sendChatMessage;
window.rerollLastReply = rerollLastReply;
window.updateChatBtn = updateChatBtn;
window.refreshArea = refreshArea;
window.showToast = showToast;
window.renderDiscover = renderDiscover;
window.discoverRefresh = discoverRefresh;

// ==================== 启动 ====================
loadInsData().catch(function (e) {
  console.error('ins 初始化失败:', e);
  refreshUserUI();
  renderFeed();
  renderDMList();
  renderRecommendTags();
  renderDiscover();
});

})();