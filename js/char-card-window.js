/* 好友名片小窗：char × 好友的私下聊天，可多次生成、旁白引导、关闭时归档并总结记忆 */
(function () {
  'use strict';

  var sp = new URLSearchParams(location.search);
  var aId = sp.get('a') || '';
  var bId = sp.get('b') || '';
  var aName = sp.get('an') || '角色';
  var bName = sp.get('bn') || '好友';
  var sessionKey = 'nano_card_session_' + aId + '_' + bId;
  var session = { lines: [], calls: 0 };
  var autoOpen = sp.get('auto') === '1';
  var recordId = sp.get('record') || '';
  var readOnly = false;
  var busy = false;
  var closing = false;

  var logEl = document.getElementById('log');
  var statusEl = document.getElementById('status');
  var narrInput = document.getElementById('narrInput');
  var narrBtn = document.getElementById('narrBtn');
  var genBtn = document.getElementById('genBtn');
  var closeBtn = document.getElementById('closeBtn');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function setStatus(t) { if (statusEl) statusEl.textContent = String(t || ''); }
  function save() {
    try { localStorage.setItem(sessionKey, JSON.stringify(session)); } catch (e) {}
  }
  function load() {
    try {
      var raw = localStorage.getItem(sessionKey);
      var d = raw ? JSON.parse(raw) : null;
      if (d && Array.isArray(d.lines)) {
        session = { lines: d.lines, calls: Number(d.calls) || 0, baseCount: Number(d.baseCount) || 0 };
      }
    } catch (e) {}
  }
  async function loadRecordView() {
    if (!recordId) return false;
    try {
      var Ns = api();
      var recs = (Ns && Ns.loadRecords) ? Ns.loadRecords() : [];
      var rec = (recs || []).find(function (r) { return r && String(r.id) === String(recordId); });
      if (!rec) {
        var store = (parent && parent.NanoWhisperStore) || null;
        if (store && store.getAll) {
          var all = await store.getAll();
          rec = (all || []).find(function (r) { return r && String(r.id) === String(recordId); });
        }
      }
      if (!rec || !Array.isArray(rec.lines) || !rec.lines.length) return false;
      readOnly = !autoOpen;
      session = {
        lines: rec.lines.map(function (l) {
          return { who: l && l.who === 'b' ? 'b' : 'a', name: (l && l.name) || '', text: String((l && l.text) || ''), translation: String((l && l.translation) || '') };
        }),
        calls: 0,
        baseCount: rec.lines.length
      };
      if (rec.a && rec.a.name) aName = rec.a.name;
      if (rec.b && rec.b.name) bName = rec.b.name;
      if (readOnly) {
        if (genBtn) genBtn.disabled = true;
        if (narrBtn) narrBtn.disabled = true;
        if (narrInput) { narrInput.disabled = true; narrInput.placeholder = '历史记录，仅供查看'; }
        if (closeBtn) { var __sp = closeBtn.querySelector('span'); if (__sp) __sp.textContent = '关闭'; }
        setStatus('历史悄悄话记录');
      } else {
        if (genBtn) genBtn.disabled = false;
        if (narrBtn) narrBtn.disabled = false;
        if (narrInput) { narrInput.disabled = false; narrInput.placeholder = '旁白'; }
        setStatus('历史记录 · 正在继续…');
      }
      render();
      title();
      return true;
    } catch (e) { return false; }
  }
  function title() {
    try { parent.postMessage({ type: 'nanoCardWindowTitle', title: aName + ' × ' + bName + ' 的悄悄话' }, '*'); } catch (e) {}
  }
  function render() {
    if (!logEl) return;
    if (!session.lines.length) {
      logEl.innerHTML = '<div class="empty">点「生成 10 条」开始。</div>';
      return;
    }
    logEl.innerHTML = session.lines.map(function (l) {
      if (l.who === 'narration') {
        return '<div class="narr">' + esc(l.text) + '</div>';
      }
      var cls = l.who === 'b' ? 'b' : 'a';
      return '<div class="msg ' + cls + '">'
        + '<div class="bubble-name">' + esc(l.name || (cls === 'b' ? bName : aName)) + '</div>'
        + '<div class="bubble ' + cls + '">'
        + esc(l.text || '')
        + (l.translation ? '<div class="tr">中文：' + esc(l.translation) + '</div>' : '')
        + '</div></div>';
    }).join('');
    logEl.scrollTop = logEl.scrollHeight;
  }
  function api() {
    try { return parent.NanoSecretChat || null; } catch (e) { return null; }
  }
  async function generate() {
    if (busy || closing) return;
    var Ns = api();
    if (!Ns || !Ns.generateManual) { setStatus('小窗模块未加载，请重新打开聊天'); return; }
    busy = true;
    genBtn.disabled = true;
    closeBtn.disabled = true;
    setStatus('正在生成 10 条…');
    try {
      var lastNarr = '';
      for (var i = session.lines.length - 1; i >= 0; i--) {
        if (session.lines[i] && session.lines[i].who === 'narration') { lastNarr = session.lines[i].text || ''; break; }
      }
      var res = await Ns.generateManual(aId, bId, { lines: session.lines.slice(), narration: lastNarr });
      (res.lines || []).forEach(function (l) {
        session.lines.push({ who: l.who === 'b' ? 'b' : 'a', name: l.name || (l.who === 'b' ? bName : aName), text: l.text || '', translation: l.translation || '' });
      });
      session.calls = (Number(session.calls) || 0) + 1;
      save();
      render();
      setStatus('已追加 ' + (res.lines || []).length + ' 句 · 已归档前可继续生成');
    } catch (e) {
      setStatus('生成失败：' + ((e && e.message) || e));
    } finally {
      busy = false;
      genBtn.disabled = false;
      closeBtn.disabled = false;
    }
  }
  function addNarration() {
    if (busy || closing) return;
    var text = String(narrInput.value || '').trim();
    if (!text) return;
    session.lines.push({ who: 'narration', name: '旁白', text: text });
    narrInput.value = '';
    save();
    render();
    setStatus('旁白已加入');
  }
  async function finish() {
    if (closing) return;
    closing = true;
    if (readOnly) {
      try { parent.postMessage({ type: 'nanoCardWindowClosing' }, '*'); } catch (e) {}
      try { parent.postMessage({ type: 'nanoCardWindowClosed' }, '*'); } catch (e) {}
      return;
    }
    genBtn.disabled = true;
    closeBtn.disabled = true;
    narrBtn.disabled = true;
    try { parent.postMessage({ type: 'nanoCardWindowClosing' }, '*'); } catch (e) {}
    var base = Number(session.baseCount) || 0;
    var newLines = base > 0 ? session.lines.slice(base) : session.lines.slice();
    if (base > 0 && !newLines.some(function (l) { return l && (l.who === 'a' || l.who === 'b'); })) {
      try { localStorage.removeItem(sessionKey); } catch (e) {}
      try { parent.postMessage({ type: 'nanoCardWindowClosed' }, '*'); } catch (e) {}
      return;
    }
    setStatus('正在归档并总结双方记忆…');
    var Ns = api();
    try {
      if (Ns && Ns.finalizeManualSession && newLines.some(function (l) { return l && (l.who === 'a' || l.who === 'b'); })) {
        await Ns.finalizeManualSession(aId, bId, newLines, { calls: session.calls });
      }
      try { localStorage.removeItem(sessionKey); } catch (e) {}
      try { parent.postMessage({ type: 'nanoCardWindowClosed' }, '*'); } catch (e) {}
    } catch (e) {
      setStatus('归档失败：' + ((e && e.message) || e));
      closing = false;
      genBtn.disabled = false;
      closeBtn.disabled = false;
      narrBtn.disabled = false;
    }
  }

  window.addEventListener('message', function (e) {
    var d = e && e.data;
    if (d && d.type === 'nanoCardWindowRequestClose') finish();
  });
  if (genBtn) genBtn.onclick = generate;
  if (narrBtn) narrBtn.onclick = addNarration;
  if (closeBtn) closeBtn.onclick = finish;
  if (narrInput) {
    narrInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addNarration(); }
    });
  }
  // 按住小窗内容任意非控件区域 260ms 后拖动：把坐标发给外壳移动整个窗口。
  var pressTimer = 0, dragActive = false, psx = 0, psy = 0;
  function isControl(el) {
    try { return !!(el && el.closest && el.closest('button,textarea,input,a,select')); } catch (e) { return false; }
  }
  document.addEventListener('pointerdown', function (e) {
    if (closing || isControl(e.target)) return;
    psx = Number(e.screenX) || 0;
    psy = Number(e.screenY) || 0;
    if (pressTimer) clearTimeout(pressTimer);
    pressTimer = setTimeout(function () {
      pressTimer = 0;
      dragActive = true;
      try { parent.postMessage({ type: 'nanoCardWindowDragStart', x: psx, y: psy }, '*'); } catch (err) {}
    }, 260);
  }, { passive: true });
  document.addEventListener('pointermove', function (e) {
    if (dragActive) {
      try { e.preventDefault(); } catch (err) {}
      try { parent.postMessage({ type: 'nanoCardWindowDragMove', x: Number(e.screenX) || 0, y: Number(e.screenY) || 0 }, '*'); } catch (err) {}
      return;
    }
    if (pressTimer && (Math.abs((Number(e.screenX) || 0) - psx) > 8 || Math.abs((Number(e.screenY) || 0) - psy) > 8)) {
      clearTimeout(pressTimer);
      pressTimer = 0;
    }
  }, { passive: false });
  function endPressDrag() {
    if (pressTimer) { clearTimeout(pressTimer); pressTimer = 0; }
    if (dragActive) {
      dragActive = false;
      try { parent.postMessage({ type: 'nanoCardWindowDragEnd' }, '*'); } catch (err) {}
    }
  }
  document.addEventListener('pointerup', endPressDrag);
  document.addEventListener('pointercancel', endPressDrag);
  document.addEventListener('contextmenu', function (e) { if (pressTimer || dragActive) { try { e.preventDefault(); } catch (err) {} } });
  (async function init() {
    load();
    if (recordId) {
      var ok = await loadRecordView();
      if (ok) {
        if (autoOpen && !readOnly) generate();
        return;
      }
    }
    render();
    title();
    if (autoOpen && !readOnly) {
      var hasTalk = session.lines.some(function (l) {
        return l && (l.who === 'a' || l.who === 'b') && String(l.text || '').trim();
      });
      if (!hasTalk) generate();
    }
  })();
})();
