(function () {
  'use strict';

  var CP = window.NanoChatPresets;
  if (!CP) return;

  function $(id) { return document.getElementById(id); }
  var toastTimer = null;
  var editingId = '';
  var editingBlocks = [];
  var editingRegex = [];
  var persistTimer = null;
  var activeTab = 'online';
  var editingOnline = true;
  var editingOffline = true;
  try {
    var savedTab = localStorage.getItem('nano_presets_tab');
    if (savedTab === 'offline' || savedTab === 'online') activeTab = savedTab;
  } catch (e) {}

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

  function tabPresets(data) {
    var isOnline = activeTab === 'online';
    return (data.presets || []).filter(function (p) {
      if (!p) return false;
      return isOnline ? p.online !== false : p.offline !== false;
    });
  }

  function renderSelectors(preferEditId) {
    var data = CP.read();
    var isOnline = activeTab === 'online';
    document.querySelectorAll('[data-cp-tab]').forEach(function (btn) {
      var on = btn.getAttribute('data-cp-tab') === activeTab;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    var onlineField = $('cpActiveOnlineField');
    var offlineField = $('cpActiveOfflineField');
    if (onlineField) onlineField.style.display = isOnline ? '' : 'none';
    if (offlineField) offlineField.style.display = isOnline ? 'none' : '';
    var list = tabPresets(data);
    // 两个分类的下拉只显示各自可用的预设，防止把线下专属预设误选到线上。
    fillSelect($('cpActiveOnline'), list, data.activeOnlineId, '不启用');
    fillSelect($('cpActiveOffline'), list, data.activeOfflineId, '不启用');
    if (preferEditId && list.some(function (p) { return p.id === preferEditId; })) editingId = preferEditId;
    if (!editingId || !list.some(function (p) { return p.id === editingId; })) {
      editingId = list[0] ? list[0].id : '';
    }
    fillSelect($('cpEditList'), list, editingId, list.length ? null : '当前分类还没有预设');
    if (!list.length) $('cpEditList').innerHTML = '<option value="">还没有' + (isOnline ? '线上' : '线下') + '预设，点「新建」或「导入」创建</option>';
    var hint = $('cpTabHint');
    if (hint) hint.textContent = isOnline
      ? '线上预设只作用于日常线上聊天，切换/新增线下预设不会改动线上启用项。'
      : '线下预设只作用于线下模式（含酒馆正则/状态栏），切换/新增不会改动线上预设。';
  }

  var PLACEHOLDER_TYPES = [
    { id: 'worldInfoBefore', name: '世界书（前）', desc: '酒馆占位' },
    { id: 'charDescription', name: '角色描述', desc: '酒馆占位' },
    { id: 'charPersonality', name: '角色性格', desc: '酒馆占位' },
    { id: 'scenario', name: '场景 / 背景', desc: '酒馆占位' },
    { id: 'personaDescription', name: '用户人设', desc: '酒馆占位' },
    { id: 'worldInfoAfter', name: '世界书（后）', desc: '酒馆占位' },
    { id: 'dialogueExamples', name: '对话示例', desc: '酒馆占位' },
    { id: 'chatHistory', name: '聊天历史', desc: '酒馆占位' },
    { id: 'charSetting', name: '角色完整设定', desc: 'Nano 自动注入' },
    { id: 'userSetting', name: '用户完整设定', desc: 'Nano 自动注入' },
    { id: 'worldbook', name: '世界书', desc: 'Nano 自动注入' },
    { id: 'charState', name: '动态角色状态', desc: 'Nano 自动注入' },
    { id: 'time', name: '当前时间', desc: 'Nano 自动注入' },
    { id: '__custom', name: '自定义占位', desc: '自己填写内容' }
  ];
  var dragSuppressClickUntil = 0;

  function isCustomMarker(b) {
    return !!(b && b.marker && String(b.identifier || '').indexOf('custom_') === 0);
  }

  function renderMarkerMenu() {
    var menu = $('cpMarkerMenu');
    if (!menu) return;
    menu.innerHTML = '<div class="cp-marker-menu-title">添加占位块（新块会加到列表末尾，可长按拖动排序）</div>'
      + '<div class="cp-marker-menu-grid">'
      + PLACEHOLDER_TYPES.map(function (t) {
        return '<button type="button" class="cp-marker-item" data-marker-type="' + t.id + '"><strong>' + esc(t.name) + '</strong><small>' + esc(t.desc) + '</small></button>';
      }).join('')
      + '</div>';
    menu.querySelectorAll('[data-marker-type]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        addPlaceholderBlock(btn.getAttribute('data-marker-type'));
        menu.hidden = true;
      });
    });
  }

  function addPlaceholderBlock(typeId) {
    var type = PLACEHOLDER_TYPES.filter(function (t) { return t.id === typeId; })[0];
    if (!type) return;
    if (typeId === '__custom') {
      editingBlocks.push(CP.normalizeBlock({
        id: 'blk_' + CP.uid(),
        identifier: 'custom_' + CP.uid(),
        name: '自定义占位',
        role: 'system',
        content: '',
        enabled: true,
        marker: true,
        collapsed: false
      }, editingBlocks.length));
    } else {
      if (editingBlocks.some(function (b) { return b && b.identifier === typeId; })) {
        toast('「' + type.name + '」占位已经存在了');
        return;
      }
      editingBlocks.push(CP.normalizeBlock({
        id: 'blk_' + CP.uid(),
        identifier: typeId,
        name: type.name,
        role: 'system',
        content: '',
        enabled: true,
        marker: true,
        collapsed: false
      }, editingBlocks.length));
    }
    renderBlocks();
    schedulePersist();
    toast('已添加占位：' + type.name);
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
      var customMarker = isCustomMarker(b);
      var badge = b.marker ? '<span class="cp-block-badge">' + (customMarker ? '自定义占位' : '占位') + '</span>' : '';
      var contentHtml;
      if (b.marker && !customMarker) {
        var autoHint = (b.identifier === 'time') ? '自动注入当前时间' : ((CP.ST_POSITION_MARKERS || []).indexOf(String(b.identifier || '')) >= 0 ? '酒馆占位（Nano 自动注入）' : '自动注入');
        contentHtml = '<textarea class="cp-block-content marker" disabled placeholder="' + autoHint + '">' + esc(b.content || '') + '</textarea>';
      } else if (customMarker) {
        contentHtml = '<textarea class="cp-block-content" data-blk-content="' + i + '" placeholder="写这个自定义占位要注入的内容，可用 {{char}} {{user}} {{time}} 等">' + esc(b.content || '') + '</textarea>';
      } else {
        contentHtml = '<textarea class="cp-block-content" data-blk-content="' + i + '" placeholder="可用 {{char}} {{user}} {{charSetting}} {{userSetting}} {{worldbook}} {{charState}} {{time}} 等">' + esc(b.content || '') + '</textarea>';
      }
      return '<div class="cp-block' + (b.marker ? ' marker' : '') + (b.collapsed !== false ? ' collapsed' : '') + '" data-blk="' + i + '">'
        + '<div class="cp-block-head" data-blk-head="' + i + '" title="长按拖动调整顺序">'
        + '<button class="cp-collapse-btn" type="button" data-blk-collapse="' + i + '" title="收起/展开" aria-label="收起/展开">' + icoChev + '</button>'
        + '<input type="checkbox" data-blk-toggle="' + i + '"' + (b.enabled !== false ? ' checked' : '') + '>'
        + '<input class="cp-block-name" data-blk-name="' + i + '" value="' + esc(b.name || b.identifier || ('Prompt ' + (i + 1))) + '">'
        + badge
        + '<span class="cp-drag-grip" title="长按拖动排序" aria-hidden="true">⋮⋮</span>'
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
      editingBlocks[i].collapsed = !(editingBlocks[i].collapsed !== false);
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
        if (Date.now() < dragSuppressClickUntil) return;
        if (e.target && e.target.closest && e.target.closest('input,button,.cp-drag-grip')) return;
        if (e.target && /^(INPUT|BUTTON|SVG|PATH)$/i.test(e.target.tagName || '')) return;
        toggleBlockCollapse(parseInt(head.getAttribute('data-blk-head'), 10));
      });
      head.addEventListener('contextmenu', function (e) { e.preventDefault(); });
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
    bindBlockDrag(wrap);
  }

  function bindBlockDrag(wrap) {
    var press = null;
    var active = null;
    function clearPress() {
      if (!press) return;
      clearTimeout(press.timer);
      window.removeEventListener('pointermove', press.onMove);
      window.removeEventListener('pointerup', press.onUp);
      window.removeEventListener('pointercancel', press.onUp);
      press = null;
    }
    function beginDrag(card, idx, startEvent) {
      clearPress();
      if (active) return;
      if (navigator.vibrate) { try { navigator.vibrate(18); } catch (e) {} }
      var rect = card.getBoundingClientRect();
      var ghost = card.cloneNode(true);
      ghost.classList.add('cp-drag-ghost');
      ghost.classList.remove('dragging', 'drag-over', 'drag-over-after');
      ghost.style.width = rect.width + 'px';
      ghost.style.left = rect.left + 'px';
      ghost.style.top = rect.top + 'px';
      ghost.style.height = Math.min(rect.height, 220) + 'px';
      document.body.appendChild(ghost);
      card.classList.add('dragging');
      dragSuppressClickUntil = Date.now() + 700;
      var offsetY = Math.max(12, Math.min(rect.height - 12, startEvent.clientY - rect.top));
      var targetIdx = idx;
      var placeAfter = false;
      active = { card: card, ghost: ghost };

      function move(ev) {
        if (ev.cancelable) ev.preventDefault();
        ghost.style.top = (ev.clientY - offsetY) + 'px';
        var under = document.elementFromPoint(ev.clientX, ev.clientY);
        var tcard = under && under.closest ? under.closest('.cp-block') : null;
        wrap.querySelectorAll('.cp-block.drag-over').forEach(function (c) { c.classList.remove('drag-over', 'drag-over-after'); });
        if (tcard && tcard !== card && wrap.contains(tcard)) {
          var cards = Array.prototype.slice.call(wrap.querySelectorAll('.cp-block'));
          targetIdx = cards.indexOf(tcard);
          var tr = tcard.getBoundingClientRect();
          placeAfter = ev.clientY > tr.top + tr.height / 2;
          tcard.classList.add('drag-over');
          if (placeAfter) tcard.classList.add('drag-over-after');
        } else {
          targetIdx = idx;
          placeAfter = false;
        }
        var vh = window.innerHeight || document.documentElement.clientHeight || 0;
        if (ev.clientY < 72) window.scrollBy(0, -14);
        else if (vh && ev.clientY > vh - 72) window.scrollBy(0, 14);
      }
      function finish() {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        if (ghost.parentNode) ghost.parentNode.removeChild(ghost);
        card.classList.remove('dragging');
        wrap.querySelectorAll('.cp-block.drag-over').forEach(function (c) { c.classList.remove('drag-over', 'drag-over-after'); });
        active = null;
        if (targetIdx !== idx && targetIdx >= 0) {
          var item = editingBlocks.splice(idx, 1)[0];
          var pos = placeAfter ? targetIdx + 1 : targetIdx;
          if (idx < pos) pos--;
          pos = Math.max(0, Math.min(editingBlocks.length, pos));
          editingBlocks.splice(pos, 0, item);
          renderBlocks();
          schedulePersist();
        }
      }
      window.addEventListener('pointermove', move, { passive: false });
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
    }

    wrap.querySelectorAll('.cp-block').forEach(function (card, idx) {
      var head = card.querySelector('[data-blk-head]');
      if (!head) return;
      head.addEventListener('pointerdown', function (e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.target && e.target.closest && e.target.closest('input,button')) return;
        if (active) return;
        clearPress();
        var sx = e.clientX, sy = e.clientY;
        var timer = setTimeout(function () { beginDrag(card, idx, e); }, 360);
        var onMove = function (ev) {
          if (Math.abs(ev.clientX - sx) > 9 || Math.abs(ev.clientY - sy) > 9) clearPress();
        };
        var onUp = function () { clearPress(); };
        press = { timer: timer, onMove: onMove, onUp: onUp };
        window.addEventListener('pointermove', onMove, { passive: true });
        window.addEventListener('pointerup', onUp, { passive: true });
        window.addEventListener('pointercancel', onUp, { passive: true });
      });
    });
  }

  function rxPlacementLabel(pos) {
    var map = { AI_OUTPUT: 'AI输出', DISPLAY: '显示层', USER_INPUT: '用户输入', SLASH_COMMAND: '斜杠命令' };
    var arr = Array.isArray(pos) ? pos : [];
    return arr.map(function (p) { return map[p] || p; }).join('/') || 'AI输出';
  }

  function rxMetaText(r) {
    var flags = [];
    if (r.markdownOnly) flags.push('仅显示');
    if (r.promptOnly) flags.push('仅提示词');
    if (r.asBar === true) flags.push('强制状态栏');
    if (r.asBar === false) flags.push('不识别状态栏');
    return rxPlacementLabel(r.placement) + (flags.length ? ' · ' + flags.join('/') : '');
  }

  function renderRegex() {
    var wrap = $('cpRegexList');
    if (!wrap) return;
    if (!editingRegex.length) {
      wrap.innerHTML = '<div class="cp-empty">暂无酒馆正则（点上方「+」新增，或导入酒馆预设 / 酒馆正则 JSON，仅线下生效）</div>';
      return;
    }
    var icoChev = '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>';
    var icoX = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    wrap.innerHTML = editingRegex.map(function (r, i) {
      var collapsed = r.collapsed !== false;
      var placement = Array.isArray(r.placement) ? r.placement : [];
      function posBox(val, label) {
        return '<label class="cp-check cp-rx-opt"><input type="checkbox" data-rx-pos="' + i + '" value="' + val + '"'
          + (placement.indexOf(val) !== -1 ? ' checked' : '') + '> ' + label + '</label>';
      }
      return '<div class="cp-block' + (collapsed ? ' collapsed' : '') + '" data-rx="' + i + '">'
        + '<div class="cp-block-head" data-rx-head="' + i + '">'
        + '<button class="cp-collapse-btn" type="button" data-rx-collapse="' + i + '" title="收起/展开" aria-label="收起/展开">' + icoChev + '</button>'
        + '<input type="checkbox" data-rx-toggle="' + i + '"' + (r.enabled !== false ? ' checked' : '') + '>'
        + '<input class="cp-block-name" data-rx-name="' + i + '" value="' + esc(r.name || ('正则 ' + (i + 1))) + '">'
        + '<span class="cp-rx-meta" data-rx-meta="' + i + '">' + esc(rxMetaText(r)) + '</span>'
        + '<span class="cp-block-ops"><button class="cp-icon-btn sm" type="button" data-rx-del="' + i + '" title="删除正则" aria-label="删除正则">' + icoX + '</button></span>'
        + '</div>'
        + '<div class="cp-block-body">'
        + '<textarea class="cp-block-content mini" data-rx-find="' + i + '" placeholder="findRegex（支持 /pattern/flags 或直接写正则）">' + esc(r.findRegex || '') + '</textarea>'
        + '<textarea class="cp-block-content mini" data-rx-replace="' + i + '" placeholder="replaceString（HTML 状态栏会自动按酒馆样式渲染；支持 $1、{{char}}、{{user}}）">' + esc(r.replaceString || '') + '</textarea>'
        + '<div class="cp-rx-options">'
        + posBox('AI_OUTPUT', 'AI 输出')
        + posBox('DISPLAY', '显示层')
        + posBox('USER_INPUT', '用户输入')
        + '<label class="cp-check cp-rx-opt"><input type="checkbox" data-rx-md="' + i + '"' + (r.markdownOnly ? ' checked' : '') + '> 仅显示（不进提示词）</label>'
        + '<label class="cp-check cp-rx-opt"><input type="checkbox" data-rx-prompt="' + i + '"' + (r.promptOnly ? ' checked' : '') + '> 仅提示词</label>'
        + '<select class="cp-rx-bar" data-rx-bar="' + i + '" title="状态栏渲染方式">'
        + '<option value=""' + (r.asBar == null ? ' selected' : '') + '>状态栏：自动判断</option>'
        + '<option value="1"' + (r.asBar === true ? ' selected' : '') + '>状态栏：强制渲染</option>'
        + '<option value="0"' + (r.asBar === false ? ' selected' : '') + '>状态栏：不按状态栏</option>'
        + '</select>'
        + '</div>'
        + '</div></div>';
    }).join('');
    function updateRxMeta(i) {
      if (!editingRegex[i]) return;
      var meta = wrap.querySelector('[data-rx-meta="' + i + '"]');
      if (meta) meta.textContent = rxMetaText(editingRegex[i]);
    }
    wrap.querySelectorAll('[data-rx-find]').forEach(function (ta) {
      ta.addEventListener('input', function () {
        var i = parseInt(ta.getAttribute('data-rx-find'), 10);
        if (editingRegex[i]) { editingRegex[i].findRegex = ta.value; schedulePersist(); }
      });
    });
    wrap.querySelectorAll('[data-rx-replace]').forEach(function (ta) {
      ta.addEventListener('input', function () {
        var i = parseInt(ta.getAttribute('data-rx-replace'), 10);
        if (editingRegex[i]) { editingRegex[i].replaceString = ta.value; schedulePersist(); }
      });
    });
    wrap.querySelectorAll('[data-rx-name]').forEach(function (inp) {
      inp.addEventListener('input', function () {
        var i = parseInt(inp.getAttribute('data-rx-name'), 10);
        if (editingRegex[i]) { editingRegex[i].name = inp.value; schedulePersist(); }
      });
    });
    wrap.querySelectorAll('[data-rx-toggle]').forEach(function (box) {
      box.addEventListener('change', function () {
        var i = parseInt(box.getAttribute('data-rx-toggle'), 10);
        if (editingRegex[i]) { editingRegex[i].enabled = !!box.checked; schedulePersist(); }
      });
    });
    wrap.querySelectorAll('[data-rx-pos]').forEach(function (box) {
      box.addEventListener('change', function () {
        var i = parseInt(box.getAttribute('data-rx-pos'), 10);
        var r = editingRegex[i];
        if (!r) return;
        var val = box.value;
        var arr = Array.isArray(r.placement) ? r.placement.slice() : [];
        if (box.checked) {
          if (arr.indexOf(val) === -1) arr.push(val);
        } else {
          arr = arr.filter(function (x) { return x !== val; });
          if (!arr.length) {
            arr = ['AI_OUTPUT'];
            if (val === 'AI_OUTPUT') box.checked = true;
            var aiBox = wrap.querySelector('[data-rx-pos="' + i + '"][value="AI_OUTPUT"]');
            if (aiBox) aiBox.checked = true;
          }
        }
        r.placement = arr;
        updateRxMeta(i);
        schedulePersist();
      });
    });
    wrap.querySelectorAll('[data-rx-md]').forEach(function (box) {
      box.addEventListener('change', function () {
        var i = parseInt(box.getAttribute('data-rx-md'), 10);
        var r = editingRegex[i];
        if (!r) return;
        r.markdownOnly = !!box.checked;
        if (r.markdownOnly) {
          r.promptOnly = false;
          var pb = wrap.querySelector('[data-rx-prompt="' + i + '"]');
          if (pb) pb.checked = false;
        }
        updateRxMeta(i);
        schedulePersist();
      });
    });
    wrap.querySelectorAll('[data-rx-prompt]').forEach(function (box) {
      box.addEventListener('change', function () {
        var i = parseInt(box.getAttribute('data-rx-prompt'), 10);
        var r = editingRegex[i];
        if (!r) return;
        r.promptOnly = !!box.checked;
        if (r.promptOnly) {
          r.markdownOnly = false;
          var mb = wrap.querySelector('[data-rx-md="' + i + '"]');
          if (mb) mb.checked = false;
        }
        updateRxMeta(i);
        schedulePersist();
      });
    });
    wrap.querySelectorAll('[data-rx-bar]').forEach(function (sel) {
      sel.addEventListener('change', function () {
        var i = parseInt(sel.getAttribute('data-rx-bar'), 10);
        var r = editingRegex[i];
        if (!r) return;
        r.asBar = sel.value === '1' ? true : (sel.value === '0' ? false : null);
        updateRxMeta(i);
        schedulePersist();
      });
    });
    function toggleRxCollapse(i) {
      if (!editingRegex[i]) return;
      editingRegex[i].collapsed = !(editingRegex[i].collapsed !== false);
      renderRegex();
      schedulePersist();
    }
    wrap.querySelectorAll('[data-rx-collapse]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        toggleRxCollapse(parseInt(btn.getAttribute('data-rx-collapse'), 10));
      });
    });
    wrap.querySelectorAll('[data-rx-head]').forEach(function (head) {
      head.addEventListener('click', function (e) {
        if (e.target && /^(INPUT|BUTTON|SVG|PATH|SELECT|OPTION|LABEL)$/i.test(e.target.tagName || '')) return;
        toggleRxCollapse(parseInt(head.getAttribute('data-rx-head'), 10));
      });
    });
    wrap.querySelectorAll('[data-rx-del]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var i = parseInt(btn.getAttribute('data-rx-del'), 10);
        if (editingRegex[i]) { editingRegex.splice(i, 1); renderRegex(); schedulePersist(); }
      });
    });
  }

  function addRegex() {
    var idx = editingRegex.length;
    editingRegex.push({
      id: 'rx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      name: '新正则 ' + (idx + 1),
      findRegex: '',
      replaceString: '',
      placement: ['AI_OUTPUT'],
      enabled: true,
      trimStrings: [],
      markdownOnly: false,
      promptOnly: false,
      asBar: null,
      runOnEdit: true,
      collapsed: false,
      source: 'custom'
    });
    renderRegex();
    schedulePersist();
    setTimeout(function () {
      var ta = document.querySelector('[data-rx-find="' + idx + '"]');
      if (ta) {
        try { ta.focus(); if (ta.scrollIntoView) ta.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
      }
    }, 30);
  }

  function loadEditor(id) {
    var data = CP.read();
    var p = data.presets.filter(function (x) { return x.id === id; })[0] || null;
    editingId = p ? p.id : '';
    editingOnline = p ? p.online !== false : (activeTab === 'online');
    editingOffline = p ? p.offline !== false : (activeTab === 'offline');
    $('cpName').value = p ? p.name : '';
    $('cpMain').value = p ? p.main : '';
    $('cpRules').value = p ? p.rules : '';
    $('cpPost').value = p ? p.post : '';
    if ($('cpWordCount')) $('cpWordCount').value = p ? (p.wordCount || '') : '';
    if ($('cpPerson')) $('cpPerson').value = p ? (p.person || '') : '';
    if ($('cpCot')) $('cpCot').value = p ? (p.cot || '') : '';
    $('cpTemp').value = p ? p.temperature : '';
    $('cpMaxTokens').value = p ? p.maxTokens : '';
    $('cpTopP').value = p ? p.topP : '';
    $('cpFreqPenalty').value = p ? p.frequencyPenalty : '';
    $('cpPresPenalty').value = p ? p.presencePenalty : '';
    $('cpStop').value = p ? p.stop : '';
    editingBlocks = p && Array.isArray(p.blocks) ? p.blocks.map(function (b) { return CP.normalizeBlock(b, 0); }) : [];
    editingRegex = p && Array.isArray(p.regexScripts) ? p.regexScripts.map(function (r, i) { return CP.normalizeRegexScript(r, i); }).filter(Boolean) : [];
    var rex = $('cpRegexEnabled');
    if (rex) rex.checked = !p || p.regexEnabled !== false;
    renderBlocks();
    renderRegex();
  }

  function collect() {
    return CP.normalize({
      id: editingId || CP.uid(),
      name: $('cpName').value,
      online: editingOnline,
      offline: editingOffline,
      st: editingBlocks.length > 0,
      main: $('cpMain').value,
      rules: $('cpRules').value,
      post: $('cpPost').value,
      wordCount: $('cpWordCount') ? $('cpWordCount').value : '',
      person: $('cpPerson') ? $('cpPerson').value : '',
      cot: $('cpCot') ? $('cpCot').value : '',
      temperature: $('cpTemp').value,
      maxTokens: $('cpMaxTokens').value,
      topP: $('cpTopP').value,
      frequencyPenalty: $('cpFreqPenalty').value,
      presencePenalty: $('cpPresPenalty').value,
      stop: $('cpStop').value,
      blocks: editingBlocks,
      regexEnabled: $('cpRegexEnabled') ? $('cpRegexEnabled').checked : true,
      regexScripts: editingRegex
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
      // 只启用当前 tab 对应的模式，绝不连带改掉另一个模式的启用预设。
      if (activeTab === 'online') data.activeOnlineId = p.id;
      else data.activeOfflineId = p.id;
    }
    CP.write(data);
    editingId = p.id;
    if (!silent) {
      renderSelectors(p.id);
      loadEditor(p.id);
      toast(makeActive ? ('已保存并设为当前' + (activeTab === 'online' ? '线上' : '线下') + '预设') : '已保存');
    }
  }

  function schedulePersist() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(function () { savePreset(false, true); }, 350);
  }

  function tavernTemplateBlocks() {
    var raw = [
      { identifier: 'main', name: 'Main Prompt（主提示词）', role: 'system', content: "Write {{char}}'s next reply in a fictional chat between {{char}} and {{user}}." },
      { identifier: 'worldInfoBefore', name: 'World Info (before)', marker: true },
      { identifier: 'charDescription', name: 'Char Description', marker: true },
      { identifier: 'charPersonality', name: 'Char Personality', marker: true },
      { identifier: 'scenario', name: 'Scenario', marker: true },
      { identifier: 'personaDescription', name: 'Persona Description', marker: true },
      { identifier: 'worldInfoAfter', name: 'World Info (after)', marker: true },
      { identifier: 'dialogueExamples', name: 'Dialogue Examples', marker: true },
      { identifier: 'chatHistory', name: 'Chat History', marker: true },
      { identifier: 'jailbreak', name: 'Post-History Instructions（末尾指令）', role: 'system', content: '' }
    ];
    return raw.map(function (b, i) { return CP.normalizeBlock(b, i); });
  }

  function applyTavernTemplate() {
    if (editingBlocks.length && !confirm('用酒馆标准模板替换当前 Prompt 块？')) return;
    editingBlocks = tavernTemplateBlocks();
    renderBlocks();
    schedulePersist();
    toast('已套用酒馆预设模板（可按顺序编辑 / 拖动上下移动）');
  }

  function nanoTemplateBlocks() {
    var raw = [
      { identifier: 'nanoMain', name: 'Nano · 主指令', role: 'system', content: '你是 {{char}}，一个真实的人，不是 AI。请严格按下面的顺序逐项读取：对话预设 → 人设 → 长期记忆 → 世界书 → 最近对话，然后再回复 {{user}}。只输出角色本人的回复，禁止跳出角色或解释规则。' },
      { identifier: 'nanoPresetRules', name: 'Nano · 预设规则', role: 'system', content: '严格遵守对话框预设、字数、人称与思维链要求；如果预设与默认习惯冲突，以预设为准。' },
      { identifier: 'charSetting', name: '角色人设', marker: true },
      { identifier: 'userSetting', name: '用户人设', marker: true },
      { identifier: 'worldbook', name: '世界书', marker: true },
      { identifier: 'charState', name: '动态状态', marker: true },
      { identifier: 'nanoMemory', name: '长期记忆', role: 'system', content: '【长期记忆 · 必须读取】\n{{memory}}' },
      { identifier: 'chatHistory', name: '聊天记录', marker: true },
      { identifier: 'nanoPost', name: 'Nano · 末尾强指令', role: 'system', content: '回复前先在 <think> 里按 内置提示词 → 预设 → 人设 → 记忆 → 世界书 → 场景 的顺序逐项核对；再输出正文。正文必须完整，不得只输出思维链或标签。' }
    ];
    return raw.map(function (b, i) { return CP.normalizeBlock(b, i); });
  }

  function applyNanoTemplate() {
    if (editingBlocks.length && !confirm('用 Nano 专用模板替换当前 Prompt 块？')) return;
    editingBlocks = nanoTemplateBlocks();
    renderBlocks();
    schedulePersist();
    toast('已套用 Nano 专用模板（字数/人称/COT 留空时跟随线上线下设置）');
  }

  function newPreset() {
    var data = CP.read();
    var isOnline = activeTab === 'online';
    var p = CP.create({ name: isOnline ? '新线上预设' : '新线下预设', online: isOnline, offline: !isOnline, st: true, blocks: tavernTemplateBlocks() });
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
    var isOnline = activeTab === 'online';
    var p = CP.create(Object.assign({}, cur, {
      id: CP.uid(),
      name: (cur.name || '未命名预设') + ' 副本',
      // 复制出来的预设只留在当前分类，避免线下复制的副本又出现在线上。
      online: isOnline,
      offline: !isOnline
    }));
    data.presets.push(p);
    CP.write(data);
    editingId = p.id;
    renderSelectors(p.id);
    loadEditor(p.id);
    toast(isOnline ? '已复制到线上预设' : '已复制到线下预设');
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
    var rest = tabPresets(data);
    editingId = rest[0] ? rest[0].id : '';
    renderSelectors(editingId);
    loadEditor(editingId);
    toast('已删除');
  }

  function downloadJson(obj, filename) {
    var text = JSON.stringify(obj, null, 2);
    if (window.NanoExport && NanoExport.file) {
      window.NanoExport.file({ name: filename, text: text, preferShare: true });
      return;
    }
    var blob = new Blob([text], { type: 'application/json;charset=utf-8' });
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
    input.multiple = true;
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.opacity = '0';
    document.body.appendChild(input);
    input.addEventListener('change', function () {
      var files = Array.prototype.slice.call(input.files || []);
      if (files.length) {
        var chain = Promise.resolve();
        var totals = { files: 0, presets: 0, blocks: 0, scripts: 0, lastId: '' };
        files.forEach(function (f) {
          chain = chain.then(function () { return importFile(f, totals); });
        });
        chain.then(function () {
          if (totals.lastId) {
            editingId = totals.lastId;
            renderSelectors(editingId);
            loadEditor(editingId);
          }
          if (totals.files > 0) {
            toast('已导入 ' + totals.presets + ' 个预设'
              + (totals.blocks ? '（含酒馆 Prompt 块）' : '')
              + (totals.scripts ? '（含 ' + totals.scripts + ' 条酒馆正则，仅线下生效）' : ''));
          }
        });
        setTimeout(function () { try { input.remove(); } catch (e) {} }, 800);
      }
    });
    input.click();
  }

  async function ensureTavernImportGate() {
    try {
      var gate = null;
      try { gate = (window.parent && window.parent.NanoImportGate) || window.NanoImportGate; } catch (e) { gate = window.NanoImportGate; }
      if (!gate || !gate.ensure) return true;
      return await gate.ensure({ needActivation: true });
    } catch (e) { return false; }
  }

  async function importFile(file, totals) {
    if (!file) return;
    totals = totals || {};
    try {
      var parsed = JSON.parse(String(await file.text()));
      // 酒馆正则 JSON / 酒馆预设：需要已获得 PNG 导入授权（管理员/本机模式自动通过）。
      var isRegex = CP.isRegexFile(parsed);
      var hasTavernPreset = false;
      var rawListCheck = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.presets) ? parsed.presets : (parsed && typeof parsed === 'object' ? [parsed] : []));
      rawListCheck.forEach(function (item) { if (item && typeof item === 'object' && CP.isSillyTavernPreset(item)) hasTavernPreset = true; });
      if (isRegex || hasTavernPreset) {
        var allowed = await ensureTavernImportGate();
        if (!allowed) { toast('未获得酒馆 PNG 导入授权，不能导入酒馆预设 / 正则'); return; }
      }
      // 单独导入酒馆正则 JSON：并入当前正在编辑的预设；没有预设时新建一个仅线下使用的预设。
      if (isRegex) {
        var scripts = CP.extractRegexScripts(parsed);
        if (!scripts.length) { toast('没有识别到酒馆正则'); return; }
        scripts.forEach(function (s) { s.collapsed = true; });
        var rdata = CP.read();
        var curIdx = -1;
        rdata.presets.forEach(function (x, i) { if (x.id === editingId) curIdx = i; });
        var target;
        // 正则只在线下生效：只有当前在线下 tab 且正在编辑线下可用预设时才并入，否则新建线下专属预设，别污染线上预设。
        if (curIdx >= 0 && activeTab === 'offline' && rdata.presets[curIdx].offline !== false) {
          target = rdata.presets[curIdx];
          target.online = false;
          target.offline = true;
          target.regexScripts = (target.regexScripts || []).concat(scripts);
          target.regexEnabled = true;
        } else {
          var baseName = String(file.name || '酒馆正则').replace(/\.[^.]+$/, '');
          target = CP.create({ name: baseName || '酒馆正则', online: false, offline: true, st: false, regexEnabled: true, regexScripts: scripts });
          rdata.presets.push(target);
          activeTab = 'offline';
          try { localStorage.setItem('nano_presets_tab', 'offline'); } catch (e) {}
        }
        rdata.activeOfflineId = target.id;
        CP.write(rdata);
        if (CP.flush) await CP.flush();
        if (!CP.lastWriteOk) { toast('导入失败：预设未保存（' + (CP.lastWriteError || 'IndexedDB 写入失败') + '）'); return; }
        totals.files = (totals.files || 0) + 1;
        totals.presets = (totals.presets || 0) + 1;
        totals.scripts = (totals.scripts || 0) + scripts.length;
        totals.lastId = target.id;
        return;
      }
      var rawList = rawListCheck;
      var incoming = [];
      var importOnline = activeTab === 'online';
      rawList.forEach(function (item) {
        if (!item || typeof item !== 'object') return;
        var p = CP.isSillyTavernPreset(item)
          ? CP.fromSillyTavern(item, file.name)
          : CP.normalize(item);
        p.id = CP.uid();
        // 导入的预设归入当前 tab，避免线下导入后混进线上列表。
        p.online = importOnline;
        p.offline = !importOnline;
        incoming.push(p);
      });
      if (!incoming.length) { toast('没有可导入的预设'); return; }
      var data = CP.read();
      incoming.forEach(function (p) { data.presets.push(p); });
      CP.write(data);
      if (CP.flush) await CP.flush();
      if (!CP.lastWriteOk) {
        toast('导入失败：预设未保存（' + (CP.lastWriteError || 'IndexedDB 写入失败') + '）');
        return;
      }
      totals.files = (totals.files || 0) + 1;
      totals.presets = (totals.presets || 0) + incoming.length;
      totals.blocks = (totals.blocks || 0) + incoming.reduce(function (n, p) { return n + ((p.blocks && p.blocks.length) ? 1 : 0); }, 0);
      totals.scripts = (totals.scripts || 0) + incoming.reduce(function (n, p) { return n + ((p.regexScripts && p.regexScripts.length) ? p.regexScripts.length : 0); }, 0);
      totals.lastId = incoming[0].id;
      // 立刻确认写入确实可读到（下拉列表同步来源）
      var check = CP.read();
      if (!check.presets.some(function (p) { return p.id === incoming[0].id; })) {
        toast('导入失败：预设写入后未能读取（可能是本地存储被占用/损坏）');
        return;
      }
    } catch (e) {
      toast('导入失败：不是有效的预设 JSON');
    }
  }

  function showDebug() {
    var title = $('cpDebugTitle');
    var body = $('cpDebugBody');
    var render = function (d) {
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
    };
    try {
      var ret = CP.readDebug();
      if (ret && typeof ret.then === 'function') ret.then(render);
      else render(ret);
    } catch (e) { render(null); }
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
    document.querySelectorAll('[data-cp-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var tab = btn.getAttribute('data-cp-tab');
        if (!tab || tab === activeTab) return;
        if (editingId) {
          try { clearTimeout(persistTimer); savePreset(false, true); } catch (e) {}
        } else {
          clearTimeout(persistTimer);
        }
        activeTab = tab;
        try { localStorage.setItem('nano_presets_tab', tab); } catch (e) {}
        editingId = '';
        renderSelectors();
        loadEditor(editingId);
      });
    });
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
    if ($('cpAddRegex')) $('cpAddRegex').addEventListener('click', addRegex);
    renderMarkerMenu();
    if ($('cpAddPlaceholder') && $('cpMarkerMenu')) {
      $('cpAddPlaceholder').addEventListener('click', function () {
        $('cpMarkerMenu').hidden = !$('cpMarkerMenu').hidden;
      });
    }
    if ($('cpTavernTpl')) $('cpTavernTpl').addEventListener('click', applyTavernTemplate);
    if ($('cpNanoTpl')) $('cpNanoTpl').addEventListener('click', applyNanoTemplate);
    ['cpWordCount', 'cpPerson', 'cpCot'].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', schedulePersist);
      el.addEventListener('change', schedulePersist);
    });
    if ($('cpRegexEnabled')) $('cpRegexEnabled').addEventListener('change', schedulePersist);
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

  function boot() {
    renderSelectors();
    loadEditor(editingId);
    bind();
  }
  if (CP.ready && typeof CP.ready === 'function') {
    CP.ready().then(boot).catch(boot);
  } else {
    boot();
  }
  window.addEventListener('nano-chat-presets-updated', function () {
    try { renderSelectors(editingId); } catch (e) {}
  });
  window.addEventListener('message', function (e) {
    var d = e && e.data;
    if (!d) return;
    if (d.type === 'marketResourceImported' && d.category === 'preset') {
      var reload = function () { try { renderSelectors(editingId); } catch (er) {} };
      try { if (CP.ready) CP.ready().then(reload).catch(reload); else reload(); } catch (er) { reload(); }
    }
  });
})();
