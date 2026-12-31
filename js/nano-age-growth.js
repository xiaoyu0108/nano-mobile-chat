(function () {
  'use strict';
  var PREFIX = 'chat_setting_';

  function rawGet(chatId, key, def) {
    try {
      var raw = localStorage.getItem(PREFIX + key + '_' + chatId);
      if (raw === null || raw === undefined) return def;
      try { return JSON.parse(raw); } catch (e) { return raw; }
    } catch (e) { return def; }
  }
  function rawSet(chatId, key, val) {
    try { localStorage.setItem(PREFIX + key + '_' + chatId, JSON.stringify(val)); } catch (e) {}
  }
  function pad2(n) { n = Number(n); return (n < 10 ? '0' : '') + n; }
  function todayStr(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function parseDate(s) {
    var m = String(s || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(d.getTime()) ? null : d;
  }
  function parseAge(text) {
    text = String(text || '');
    var m = text.match(/(?:年龄|年纪|岁数)\s*[:：]?\s*(\d{1,3})\s*岁?/);
    if (m) { var a = parseInt(m[1], 10); if (a >= 1 && a <= 150) return a; }
    m = text.match(/(?:^|[^\d])(\d{1,3})\s*岁(?:（|\(|左右|上下|出头|多|了)?/);
    if (m) { var b = parseInt(m[1], 10); if (b >= 1 && b <= 150) return b; }
    return 0;
  }
  function parseBirthday(text) {
    text = String(text || '');
    var m = text.match(/(?:生日|出生日期|出生年月|破壳日)\s*[:：]?\s*(?:\d{4}\s*[年\-\/.]\s*)?(\d{1,2})\s*[月\-\/.]\s*(\d{1,2})\s*[日号]?/);
    if (m) return normalizeBirthday(m[1] + '-' + m[2]);
    m = text.match(/(?:\d{4}\s*[年\-\/.]\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/);
    if (m && /生日|出生/.test(text)) return normalizeBirthday(m[1] + '-' + m[2]);
    return '';
  }
  function normalizeBirthday(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return '';
    var m = s.match(/^(?:\d{4}\s*[年\-\/.]\s*)?(\d{1,2})\s*(?:[月\-\/.]|\s)\s*(\d{1,2})\s*[日号]?$/);
    if (!m) return '';
    var mo = parseInt(m[1], 10), da = parseInt(m[2], 10);
    if (!(mo >= 1 && mo <= 12 && da >= 1 && da <= 31)) return '';
    var dt = new Date(2000, mo - 1, da);
    if (dt.getMonth() !== mo - 1) return '';
    return pad2(mo) + '-' + pad2(da);
  }
  function formatBirthday(b) {
    var m = String(b || '').match(/^(\d{1,2})-(\d{1,2})$/);
    return m ? (parseInt(m[1], 10) + '月' + parseInt(m[2], 10) + '日') : '';
  }
  function getConfig(chatId) {
    chatId = String(chatId || '');
    var baseAge = parseInt(rawGet(chatId, 'growAgeBaseAge', 0), 10) || 0;
    return {
      enabled: rawGet(chatId, 'growAgeEnabled', false) === true,
      baseAge: baseAge,
      birthday: normalizeBirthday(rawGet(chatId, 'growAgeBirthday', '')),
      anchor: String(rawGet(chatId, 'growAgeAnchor', '') || '')
    };
  }
  function setConfig(chatId, patch) {
    if (!patch) return;
    if ('enabled' in patch) rawSet(chatId, 'growAgeEnabled', !!patch.enabled);
    if ('baseAge' in patch) rawSet(chatId, 'growAgeBaseAge', parseInt(patch.baseAge, 10) || 0);
    if ('birthday' in patch) rawSet(chatId, 'growAgeBirthday', normalizeBirthday(patch.birthday));
    if ('anchor' in patch) rawSet(chatId, 'growAgeAnchor', String(patch.anchor || ''));
  }
  function yearsPassed(anchor, now, birthday) {
    if (!anchor || !now) return 0;
    var ay = anchor.getFullYear(), ny = now.getFullYear();
    if (ny < ay) return 0;
    var bm, bd;
    var m = String(birthday || '').match(/^(\d{1,2})-(\d{1,2})$/);
    if (m) { bm = parseInt(m[1], 10); bd = parseInt(m[2], 10); }
    else { bm = anchor.getMonth() + 1; bd = anchor.getDate(); }
    var count = 0;
    for (var y = ay; y <= ny; y++) {
      var day = Math.min(bd, new Date(y, bm, 0).getDate());
      var anniv = new Date(y, bm - 1, day);
      if (anniv > anchor && anniv <= now) count++;
    }
    return count;
  }
  function compute(chatId, opts) {
    opts = opts || {};
    var cfg = getConfig(chatId);
    if (!cfg.enabled) return null;
    var settingText = String(opts.settingText || '');
    var baseAge = cfg.baseAge || parseAge(settingText) || 0;
    var birthday = cfg.birthday || parseBirthday(settingText) || '';
    var anchorStr = cfg.anchor || todayStr();
    // 首次启用时把解析到的年龄/生日/启用日期固化下来
    if (!cfg.anchor || !cfg.baseAge || (cfg.birthday !== birthday)) {
      setConfig(chatId, {
        baseAge: baseAge || cfg.baseAge,
        birthday: birthday,
        anchor: anchorStr
      });
    }
    if (!baseAge) return null;
    var anchor = parseDate(anchorStr) || new Date();
    var now = opts.now ? new Date(opts.now) : new Date();
    var age = baseAge + yearsPassed(anchor, now, birthday);
    return {
      enabled: true,
      age: age,
      baseAge: baseAge,
      birthday: birthday,
      birthdayText: formatBirthday(birthday),
      anchor: anchorStr
    };
  }
  function promptBlock(chatId, settingText, charName) {
    var info = null;
    try { info = compute(chatId, { settingText: settingText }); } catch (e) { info = null; }
    if (!info) return '';
    var name = String(charName || '角色').trim() || '角色';
    var lines = [];
    lines.push('【角色年龄成长 · 当前状态（最高优先级，覆盖角色卡里的初始年龄）】');
    lines.push(name + ' 当前年龄：' + info.age + ' 岁（初始年龄 ' + info.baseAge + ' 岁，' + (info.birthdayText ? ('生日 ' + info.birthdayText + '，每年生日自动 +1 岁') : '未设置生日，按启用周年每年自动 +1 岁') + '；启用日期 ' + info.anchor + '）。');
    lines.push('角色会随现实时间与剧情慢慢长大：提到年龄、生日、生日愿望、时间流逝时，必须以这个当前年龄为准；角色卡里写的初始年龄只是起始值，禁止把年龄退回初始值。');
    lines.push('如果剧情里明确推进了时间（例如过了一年、过了生日、多年后、时间跳跃），可以按剧情让角色年龄增长，并在回复中单独一行输出 [年龄:N]（N 为剧情推进后的新周岁年龄，系统会隐藏该标记并永久更新年龄）；没有明确时间推进时不要随意变老。');
    return lines.join('\n');
  }
  function applyPlotAge(chatId, age, settingText) {
    age = parseInt(age, 10);
    if (!(age >= 1 && age <= 150)) return false;
    var cfg = getConfig(chatId);
    var birthday = cfg.birthday || parseBirthday(settingText) || '';
    setConfig(chatId, { enabled: true, baseAge: age, birthday: birthday, anchor: todayStr() });
    return true;
  }
  function processReplyTags(text, chatId, settingText) {
    var s = String(text == null ? '' : text);
    if (!/年龄|岁数/.test(s)) return s;
    var changed = 0;
    s = s.replace(/[\[【]\s*(?:角色)?(?:年龄|岁数)\s*[:：]\s*(\d{1,3})\s*岁?\s*[\]】]/g, function (m, v) {
      var n = parseInt(v, 10);
      if (n >= 1 && n <= 150) {
        if (applyPlotAge(chatId, n, settingText || '')) changed = n;
      }
      return '';
    });
    if (changed) {
      try { if (window.showToast) window.showToast('角色年龄更新为 ' + changed + ' 岁'); } catch (e) {}
      try { if (window.parent !== window) window.parent.postMessage({ type: 'growAgeChanged', chatId: chatId }, '*'); } catch (e) {}
    }
    return s.replace(/^\s+|\s+$/g, '');
  }
  function loadCharSetting(charId) {
    return new Promise(function (resolve) {
      try {
        if (!charId) return resolve('');
        var req = indexedDB.open('nano_characters_db', 1);
        req.onupgradeneeded = function (e) {
          try {
            var d = e.target.result;
            if (!d.objectStoreNames.contains('characters')) d.createObjectStore('characters', { keyPath: 'id' });
          } catch (e2) {}
        };
        req.onsuccess = function (e) {
          try {
            var db = e.target.result;
            if (!db.objectStoreNames.contains('characters')) return resolve('');
            var store = db.transaction('characters', 'readonly').objectStore('characters');
            var keys = [charId];
            var num = Number(charId);
            if (String(charId).trim() !== '' && isFinite(num)) keys.push(num);
            var ki = 0;
            function next() {
              if (ki >= keys.length) return resolve('');
              var g = store.get(keys[ki++]);
              g.onsuccess = function () {
                if (g.result) resolve(String(g.result.setting || g.result.desc || g.result.persona || ''));
                else next();
              };
              g.onerror = next;
            }
            next();
          } catch (e2) { resolve(''); }
        };
        req.onerror = function () { resolve(''); };
      } catch (e) { resolve(''); }
    });
  }

  window.NanoAgeGrowth = {
    getConfig: getConfig,
    setConfig: setConfig,
    compute: compute,
    promptBlock: promptBlock,
    applyPlotAge: applyPlotAge,
    processReplyTags: processReplyTags,
    parseAge: parseAge,
    parseBirthday: parseBirthday,
    normalizeBirthday: normalizeBirthday,
    formatBirthday: formatBirthday,
    todayStr: todayStr,
    loadCharSetting: loadCharSetting
  };
})();
