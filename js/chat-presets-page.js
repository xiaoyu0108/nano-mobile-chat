(function () {
  'use strict';

  var CP = window.NanoChatPresets;
  if (!CP) return;

  function $(id) { return document.getElementById(id); }
  var toastTimer = null;
  var editingId = '';
  var editingBlocks = [];
  var persistTimer = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function toast(msg) {
    var el = $('cpToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  function fillSelect(sel, presets, value, emptyLabel) {
    if (!sel) return;
    var html = emptyLabel != null ? ('<option value="">' + esc(emptyLabel) + '</option>') : '';
    html += presets.map(function (p) {
      return '<option value="' + esc(p.id) + '">' + esc(p.name || '未命名预设') + '</option>';
    }).join('');
    sel.innerHTML = html;
    if (value && presets.some(function (p) { return p.id === value; })) sel.value = value;
    else sel.value = emptyLabel != null ? '' : (presets[0] ? presets[0].id : '');
  }

  function renderSelectors(preferEditId) {
    var data = CP.read();
    fillSelect($('cpActiveOnline'), data.presets, data.activeOnlineId, '不启用');
    fillSelect($('cpActiveOffline'), data.presets, data.activeOfflineId, '不启用');
    if (preferEditId && data.presets.some(function (p) { return p.id === preferEditId; })) editingId = preferEditId;
    if (!editingId || !data.presets.some(function (p) { return p.id === editingId; })) {
      editingId = data.presets[0] ? data.presets[0].id : '';
    }
    fillSelect($('cpEditList'), data.presets, editingId, data.presets.length ? null : '还没有预设');
    if (!data.presets.length) $('cpEditList').innerHTML = '<option value="">还没有预设，点「新建」或「导入」创建</option>';
  }

  function renderBlocks() {
    var wrap = $('cpBlocks');
    if (!wrap) return;
    if (!editingBlocks.length) {
      wrap.innerHTML = '<div class="cp-empty">暂无 Prompt 块</div>';
      return;
    }
    var icoUp = '<svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6"/></svg>';
    var icoDown = '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>';
    var icoChev = '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>';
    var icoX = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    wrap.innerHTML = editingBlocks.map(function (b, i) {
      var badge = b.marker ? '<span class="cp-block-badge">占位</span>' : '';
      var contentHtml = b.marker
        ? '<textarea class="cp-block-content marker" disabled placeholder="自动注入">' + esc(b.content || '') + '</textarea>'
        : '<textarea class="cp-block-content" data-blk-content="' + i + '" placeholder="{{char}} {{user}}">' + esc(b.content || '') + '</textarea>';
      return '<div class="cp-block' + (b.marker ? ' marker' : '') + (b.collapsed === true ? ' collapsed' : '') + '" data-blk="' + i + '">'
        + '<div class="cp-block-head" data-blk-head="' + i + '">'
        + '<button class="cp-collapse-btn" type="button" data-blk-collapse="' + i + '" title="收起/展开" aria-label="收起/展开">' + icoChev + '</button>'
        + '<input type="checkbox" data-blk-toggle="' + i + '"' + (b.enabled !== false ? ' checked' : '') + '>'
        + '<input class="cp-block-name" data-blk-name="' + i + '" value="' + esc(b.name || b.identifier || ('Prompt ' + (i + 1))) + '">'
        + badge
        + '<span class="cp-block-ops">'
        + '<button class="cp-icon-btn sm" type="button" data-blk-up="' + i + '" title="上移" aria-label="上移">' + icoUp + '</button>'
        + '<button class="cp-icon-btn sm" type="button" data-blk-down="' + i + '" title="下移" aria-label="下移">' + icoDown + '</button>'
        + '<button class="cp-icon-btn sm" type="button" data-blk-del="' + i + '" title="删除" aria-label="删除">' + icoX + '</button>'
        + '</span></div>'
        + '<div class="cp-block-body">' + contentHtml + '</div>'
        + '</div>';
    }).join('');
    wrap.querySelectorAll('[data-blk-content]').forEach(function (ta) {
      ta.addEventListener('input', function () {
        var i = parseInt(ta.getAttribute('data-blk-content'), 10);
        if (editingBlocks[i]) { editingBlocks[i].content = ta.value; schedulePersist(); }
      });
    });
    wrap.querySelectorAll('[data-blk-name]').forEach(function (inp) {
      inp.addEventListener('input', function () {
        var i = parseInt(inp.getAttribute('data-blk-name'), 10);
        if (editingBlocks[i]) { editingBlocks[i].name = inp.value; schedulePersist(); }
      });
    });
    wrap.querySelectorAll('[data-blk-toggle]').forEach(function (box) {
      box.addEventListener('change', function () {
        var i = parseInt(box.getAttribute('data-blk-toggle'), 10);
        if (editingBlocks[i]) { editingBlocks[i].enabled = !!box.checked; schedulePersist(); }
      });
    });
    function toggleBlockCollapse(i) {
      if (!editingBlocks[i]) return;
      editingBlocks[i].collapsed = !editingBlocks[i].collapsed;
      renderBlocks();
      schedulePersist();
    }
    wrap.querySelectorAll('[data-blk-collapse]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        toggleBlockCollapse(parseInt(btn.getAttribute('data-blk-collapse'), 10));
      });
    });
    wrap.querySelectorAll('[data-blk-head]').forEach(function (head) {
      head.addEventListener('click', function (e) {
        if (e.target && /^(INPUT|BUTTON|SVG|PATH)$/i.test(e.target.tagName || '')) return;
        toggleBlockCollapse(parseInt(head.getAttribute('data-blk-head'), 10));
      });
    });
    wrap.querySelectorAll('[data-blk-up]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var i = parseInt(btn.getAttribute('data-blk-up'), 10);
        if (i > 0) { var t = editingBlocks[i - 1]; editingBlocks[i - 1] = editingBlocks[i]; editingBlocks[i] = t; renderBlocks(); schedulePersist(); }
      });
    });
    wrap.querySelectorAll('[data-blk-down]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var i = parseInt(btn.getAttribute('data-blk-down'), 10);
        if (i >= 0 && i < editingBlocks.length - 1) { var t = editingBlocks[i + 1]; editingBlocks[i + 1] = editingBlocks[i]; editingBlocks[i] = t; renderBlocks(); schedulePersist(); }
      });
    });
    wrap.querySelectorAll('[data-blk-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var i = parseInt(btn.getAttribute('data-blk-del'), 10);
        if (editingBlocks[i]) { editingBlocks.splice(i, 1); renderBlocks(); schedulePersist(); }
      });
    });
  }

  function loadEditor(id) {
    var data = CP.read();
    var p = data.presets.filter(function (x) { return x.id === id; })[0] || null;
    editingId = p ? p.id : '';
    $('cpName').value = p ? p.name : '';
    $('cpMain').value = p ? p.main : '';
    $('cpRules').value = p ? p.rules : '';
    $('cpPost').value = p ? p.post : '';
    $('cpTemp').value = p ? p.temperature : '';
    $('cpMaxTokens').value = p ? p.maxTokens : '';
    $('cpTopP').value = p ? p.topP : '';
    $('cpFreqPenalty').value = p ? p.frequencyPenalty : '';
    $('cpPresPenalty').value = p ? p.presencePenalty : '';
    $('cpStop').value = p ? p.stop : '';
    editingBlocks = p && Array.isArray(p.blocks) ? p.blocks.map(function (b) { return CP.normalizeBlock(b, 0); }) : [];
    renderBlocks();
  }

  function collect() {
    return CP.normalize({
      id: editingId || CP.uid(),
      name: $('cpName').value,
      online: true,
      offline: true,
      st: editingBlocks.length > 0,
      main: $('cpMain').value,
      rules: $('cpRules').value,
      post: $('cpPost').value,
      temperature: $('cpTemp').value,
      maxTokens: $('cpMaxTokens').value,
      topP: $('cpTopP').value,
      frequencyPenalty: $('cpFreqPenalty').value,
      presencePenalty: $('cpPresPenalty').value,
      stop: $('cpStop').value,
      blocks: editingBlocks
    });
  }

  function savePreset(makeActive, silent) {
    var data = CP.read();
    var p = collect();
    if (!String($('cpName').value).trim()) p.name = '未命名预设';
    var idx = -1;
    data.presets.forEach(function (x, i) { if (x.id === p.id) idx = i; });
    if (idx >= 0) data.presets[idx] = p;
    else data.presets.push(p);
    if (makeActive) {
      data.activeOnlineId = p.id;
      data.activeOfflineId = p.id;
    }
    CP.write(data);
    editingId = p.id;
    if (!silent) {
      renderSelectors(p.id);
      loadEditor(p.id);
      toast(makeActive ? '已保存并设为当前启用' : '已保存');
    }
  }

  function schedulePersist() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(function () { savePreset(false, true); }, 350);
  }

  function newPreset() {
    var data = CP.read();
    var p = CP.create({ name: '新预设', online: true, offline: true });
    data.presets.push(p);
    CP.write(data);
    editingId = p.id;
    renderSelectors(p.id);
    loadEditor(p.id);
    $('cpName').focus();
    $('cpName').select();
  }

  function copyPreset() {
    var data = CP.read();
    var cur = data.presets.filter(function (x) { return x.id === editingId; })[0];
    if (!cur) { newPreset(); return; }
    var p = CP.create(Object.assign({}, cur, { id: CP.uid(), name: (cur.name || '未命名预设') + ' 副本' }));
    data.presets.push(p);
    CP.write(data);
    editingId = p.id;
    renderSelectors(p.id);
    loadEditor(p.id);
    toast('已复制');
  }

  function deletePreset() {
    var data = CP.read();
    var cur = data.presets.filter(function (x) { return x.id === editingId; })[0];
    if (!cur) { toast('没有可删除的预设'); return; }
    if (!confirm('删除预设「' + cur.name + '」？')) return;
    data.presets = data.presets.filter(function (x) { return x.id !== editingId; });
    if (data.activeOnlineId === editingId) data.activeOnlineId = '';
    if (data.activeOfflineId === editingId) data.activeOfflineId = '';
    CP.write(data);
    editingId = data.presets[0] ? data.presets[0].id : '';
    renderSelectors(editingId);
    loadEditor(editingId);
    toast('已删除');
  }

  function downloadJson(obj, filename) {
    var blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) {} }, 500);
  }

  function exportPreset(stFormat) {
    var data = CP.read();
    var cur = data.presets.filter(function (x) { return x.id === editingId; })[0];
    if (!cur) { toast('先选择或新建一个预设'); return; }
    if (stFormat) {
      downloadJson(CP.toSillyTavern(cur), (cur.name || 'chat-preset') + '.tavern.json');
      toast('已导出酒馆预设 JSON');
    } else {
      downloadJson(cur, (cur.name || 'chat-preset') + '.json');
      toast('已导出 JSON');
    }
  }

  function openImportPicker() {
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.opacity = '0';
    document.body.appendChild(input);
    input.addEventListener('change', function () {
      var f = input.files && input.files[0];
      if (f) importFile(f);
      setTimeout(function () { try { input.remove(); } catch (e) {} }, 800);
    });
    input.click();
  }

  function importFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result || ''));
        var rawList = [];
        if (Array.isArray(parsed)) rawList = parsed;
        else if (parsed && Array.isArray(parsed.presets)) rawList = parsed.presets;
        else if (parsed && typeof parsed === 'object') rawList = [parsed];
        var incoming = [];
        rawList.forEach(function (item) {
          if (!item || typeof item !== 'object') return;
          var p = CP.isSillyTavernPreset(item)
            ? CP.fromSillyTavern(item, file.name)
            : CP.normalize(item);
          p.id = CP.uid();
          incoming.push(p);
        });
        if (!incoming.length) { toast('没有可导入的预设'); return; }
        var data = CP.read();
        incoming.forEach(function (p) { data.presets.push(p); });
        CP.write(data);
        editingId = incoming[0].id;
        renderSelectors(editingId);
        loadEditor(editingId);
        var stCount = incoming.reduce(function (n, p) { return n + ((p.blocks && p.blocks.length) ? 1 : 0); }, 0);
        toast('已导入 ' + incoming.length + ' 个预设' + (stCount ? '（含酒馆 Prompt 块）' : ''));
      } catch (e) {
        toast('导入失败：不是有效的预设 JSON');
      }
    };
    reader.readAsText(file);
  }

  function showDebug() {
    var d = CP.readDebug();
    var title = $('cpDebugTitle');
    var body = $('cpDebugBody');
    if (!d) {
      title.textContent = '最终提示词';
      body.textContent = '暂无记录';
    } else {
      title.textContent = (d.mode === 'offline' ? '线下' : '线上') + ' · ' + (d.charName || '未命名') + ' · ' + (d.preset || '内置默认');
      var params = d.params ? JSON.stringify(d.params) : '{}';
      var lines = [];
      lines.push('【记录时间】' + new Date(d.time).toLocaleString());
      lines.push('【模型】' + (d.model || '-'));
      lines.push('【启用预设】' + (d.preset || '未启用 / 内置默认'));
      lines.push('【生成参数】' + params);
      lines.push('');
      lines.push('========== System Prompt（最终系统提示词） ==========');
      lines.push(d.system || '（空）');
      lines.push('');
      lines.push('========== Messages（本轮发送的消息历史） ==========');
      (d.messages || []).forEach(function (m, i) {
        lines.push('');
        lines.push('---- [' + i + '] ' + (m.role || '') + ' ----');
        lines.push(m.content || '');
      });
      body.textContent = lines.join('\n');
    }
    $('cpDebugModal').classList.add('show');
  }

  function addBlock() {
    var id = 'custom_' + CP.uid();
    editingBlocks.push(CP.normalizeBlock({
      id: 'blk_' + CP.uid(),
      identifier: id,
      name: '自定义 Prompt 块',
      role: 'system',
      content: '',
      enabled: true,
      marker: false
    }, editingBlocks.length));
    renderBlocks();
    schedulePersist();
  }

  function bind() {
    $('cpActiveOnline').addEventListener('change', function () {
      var data = CP.read();
      data.activeOnlineId = $('cpActiveOnline').value || '';
      CP.write(data);
      toast('线上预设已更新');
    });
    $('cpActiveOffline').addEventListener('change', function () {
      var data = CP.read();
      data.activeOfflineId = $('cpActiveOffline').value || '';
      CP.write(data);
      toast('线下预设已更新');
    });
    $('cpEditList').addEventListener('change', function () {
      loadEditor($('cpEditList').value);
    });
    $('cpNew').addEventListener('click', newPreset);
    $('cpCopy').addEventListener('click', copyPreset);
    $('cpDelete').addEventListener('click', deletePreset);
    $('cpExport').addEventListener('click', function () { exportPreset(false); });
    $('cpExportST').addEventListener('click', function () { exportPreset(true); });
    $('cpImport').addEventListener('click', openImportPicker);
    $('cpSave').addEventListener('click', function () { savePreset(false, false); });
    $('cpSaveActive').addEventListener('click', function () { savePreset(true, false); });
    $('cpAddBlock').addEventListener('click', addBlock);
    $('cpViewDebug').addEventListener('click', showDebug);
    $('cpDebugClose').addEventListener('click', function () { $('cpDebugModal').classList.remove('show'); });
    $('cpDebugModal').addEventListener('click', function (e) {
      if (e.target === $('cpDebugModal')) $('cpDebugModal').classList.remove('show');
    });
    window.addEventListener('storage', function (e) {
      if (e.key === CP.STORAGE_KEY) {
        renderSelectors(editingId);
      }
    });
  }

  renderSelectors();
  loadEditor(editingId);
  bind();
})();
