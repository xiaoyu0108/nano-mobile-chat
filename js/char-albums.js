// ============================================================
// char-albums.js — 角色相册管理
// 公用 / 角色专属；图片 / 实况 / 视频；分组、导出、导入。
// ============================================================
(function () {
  'use strict';

  const $ = function (id) { return document.getElementById(id); };
  let STORE = window.NanoAlbumStore;
  const CHAR_DB = 'nano_characters_db';
  const CHAR_STORE = 'characters';
  const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
  const MAX_GIF_BYTES = 15 * 1024 * 1024;

  let chars = [];
  let items = [];
  let filterScope = 'all';
  let filterCharId = '';
  let filterGroup = '';
  let viewMode = 'folders';
  let currentGroup = '';
  let editMode = false;
  let editingGroup = '';
  let editingId = '';
  let draft = { url: '', videoUrl: '', type: 'image', duration: 0 };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(msg) {
    const el = $('albumToast');
    if (!el) return;
    el.textContent = String(msg || '');
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('show'); }, 1800);
  }
  function dataUrlSize(url) { return String(url || '').length; }

  function openCharDB() {
    return new Promise(function (resolve) {
      try {
        // 不锁死版本号：角色库可能被其它页面升级过，固定 version=1 会打不开。
        const req = indexedDB.open(CHAR_DB);
        req.onupgradeneeded = function (e) {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(CHAR_STORE)) db.createObjectStore(CHAR_STORE, { keyPath: 'id' });
        };
        req.onsuccess = function (e) { resolve(e.target.result); };
        req.onerror = function () { resolve(null); };
        req.onblocked = function () { resolve(null); };
      } catch (e) { resolve(null); }
    });
  }
  function loadChars() {
    return openCharDB().then(function (db) {
      if (!db) return [];
      return new Promise(function (resolve) {
        try {
          const r = db.transaction(CHAR_STORE, 'readonly').objectStore(CHAR_STORE).getAll();
          r.onsuccess = function () { resolve(r.result || []); };
          r.onerror = function () { resolve([]); };
        } catch (e) { resolve([]); }
      });
    });
  }

  function readAsDataURL(file) {
    return new Promise(function (resolve, reject) {
      const rd = new FileReader();
      rd.onload = function (e) { resolve(String(e.target.result || '')); };
      rd.onerror = function () { reject(new Error('读取文件失败')); };
      rd.readAsDataURL(file);
    });
  }

  function shrinkImageData(url, max, quality) {
    return new Promise(function (resolve) {
      const img = new Image();
      img.onload = function () {
        try {
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          const scale = Math.min(1, (max || 1600) / Math.max(w, h));
          if (scale >= 1) return resolve(url);
          const cv = document.createElement('canvas');
          cv.width = Math.max(1, Math.round(w * scale));
          cv.height = Math.max(1, Math.round(h * scale));
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          resolve(cv.toDataURL('image/jpeg', quality || 0.86));
        } catch (e) { resolve(url); }
      };
      img.onerror = function () { resolve(url); };
      img.src = url;
    });
  }

  function readVideoMeta(file) {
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

  function isVideoFile(file) {
    return /^video\//i.test(file.type || '') || /\.(mp4|mov|m4v|webm|ogv|avi|mkv|3gp)$/i.test(file.name || '');
  }
  function isImageFile(file) {
    return /^image\//i.test(file.type || '') || /\.(jpg|jpeg|png|gif|webp|heic|heif|bmp|avif)$/i.test(file.name || '');
  }
  function isGifFile(file) {
    return /^image\/gif$/i.test(file.type || '') || /\.gif$/i.test(file.name || '');
  }

  function charNameOf(id) {
    const c = chars.find(function (x) { return String(x.id) === String(id); });
    return c ? (c.name || '角色') : '角色';
  }

  function populateCharSelects() {
    const selects = [$('albumCharSelect'), $('albumChar'), $('albumGroupChar')].filter(Boolean);
    const opts = '<option value="">选择角色…</option>' + chars.map(function (c) {
      return '<option value="' + esc(c.id) + '">' + esc(c.name || '未命名') + '</option>';
    }).join('');
    selects.forEach(function (el) {
      el.innerHTML = opts;
      if (el.id === 'albumCharSelect') el.value = filterCharId;
      else if (chars.length) el.value = filterCharId || chars[0].id;
    });
  }

  function scopeLabelOfList(list) {
    if (!list.length) return '';
    const chars = [];
    let pub = 0;
    list.forEach(function (it) {
      if (it.scope === 'char') {
        const n = it.charName || charNameOf(it.charId);
        if (n && chars.indexOf(n) < 0) chars.push(n);
      } else pub++;
    });
    if (pub === list.length) return '公用';
    if (!pub) return chars.join('、') || '角色专属';
    return '混合 · ' + chars.join('、');
  }

  function filteredBase() {
    return items.filter(function (it) {
      if (filterScope === 'public') return it.scope === 'public';
      if (filterScope === 'char') return it.scope === 'char' && String(it.charId) === String(filterCharId);
      return true;
    });
  }

  function groupNamesOf(list) {
    const out = [];
    list.forEach(function (it) {
      const g = String(it.group || '');
      if (out.indexOf(g) < 0) out.push(g);
    });
    return out;
  }

  function groupItemsOf(list, group) {
    const g = String(group || '');
    return list.filter(function (it) { return String(it.group || '') === g; });
  }

  // 分组选择：手机 WebView 里 datalist 经常弹不出来，改成原生 select + 「新建分组」输入框。
  function syncGroupPicker(selected) {
    const sel = $('albumGroupSelect');
    const inp = $('albumGroup');
    if (!sel || !inp) return;
    const groups = groupNamesOf(items).filter(Boolean);
    const value = String(selected || '');
    if (value && groups.indexOf(value) < 0) groups.push(value);
    sel.innerHTML = '<option value="">未分组</option>'
      + groups.map(function (g) { return '<option value="' + esc(g) + '">' + esc(g) + '</option>'; }).join('')
      + '<option value="__new__">＋ 新建分组…</option>';
    if (value && value !== '__new__') {
      sel.value = value;
      inp.hidden = true;
      inp.value = value;
    } else if (value === '__new__') {
      sel.value = '__new__';
      inp.hidden = false;
      inp.value = '';
    } else {
      sel.value = '';
      inp.hidden = true;
      inp.value = '';
    }
  }

  function renderGroups(list) {
    const box = $('albumGroups');
    if (!box) return;
    if (viewMode === 'items') {
      box.innerHTML = '<button class="album-group-chip active" id="albumFolderBack">‹ ' + esc(currentGroup || '未分组') + '</button>';
      const b = $('albumFolderBack');
      if (b) b.onclick = function () { viewMode = 'folders'; currentGroup = ''; render(); };
    } else {
      box.innerHTML = '';
    }
    const dl = $('albumGroupList');
    if (dl) dl.innerHTML = groupNamesOf(items).filter(Boolean).map(function (g) { return '<option value="' + esc(g) + '"></option>'; }).join('');
  }

  function mediaThumb(it) {
    if (!it.url && !it.videoUrl) {
      return '<div class="album-thumb album-thumb-empty">' + (it.type === 'video' ? '视频' : (it.type === 'live' ? '实况' : '图片')) + '</div>';
    }
    if ((it.type === 'live' || it.type === 'video') && it.videoUrl) {
      return '<video class="album-thumb" muted loop autoplay playsinline preload="auto"'
        + ' src="' + esc(it.videoUrl) + '"'
        + (it.url ? (' poster="' + esc(it.url) + '"') : '') + '></video>';
    }
    if (!it.url) return '<div class="album-thumb album-thumb-empty">视频</div>';
    return '<img class="album-thumb" src="' + esc(it.url || '') + '" alt="">';
  }

  function kickAlbumVideos(root) {
    if (!root) return;
    root.querySelectorAll('video').forEach(function (v) {
      try {
        v.muted = true; v.defaultMuted = true; v.loop = true;
        v.playsInline = true;
        v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
      } catch (e) {}
      var tryPlay = function () {
        try { var pr = v.play(); if (pr && pr.catch) pr.catch(function () {}); } catch (e) {}
      };
      v.addEventListener('canplay', tryPlay);
      v.addEventListener('loadeddata', tryPlay);
      tryPlay();
      setTimeout(tryPlay, 120);
      setTimeout(tryPlay, 420);
    });
  }

  function folderCardHTML(group, list) {
    const cover = list.find(function (it) { return it.url; });
    const second = list.filter(function (it) { return it.url && it !== cover; })[0];
    const name = group || '未分组';
    const scope = scopeLabelOfList(list);
    const icon = '<svg class="album-folder-icon" viewBox="0 0 24 24" fill="currentColor"><path d="M3 6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6z"/></svg>';
    const coverVideo = cover && (cover.type === 'live' || cover.type === 'video') && cover.videoUrl
      ? '<video muted loop autoplay playsinline preload="auto" src="' + esc(cover.videoUrl) + '"' + (cover.url ? (' poster="' + esc(cover.url) + '"') : '') + '></video>'
      : '';
    return '<div class="album-card album-folder" data-folder="' + esc(String(group || '')) + '">'
      + '<div class="album-folder-cover">'
      + (cover ? (coverVideo || ('<img src="' + esc(cover.url) + '" alt="">')) : '<div class="album-thumb album-thumb-empty">空分组</div>')
      + (second ? '<div class="album-folder-stack"><img src="' + esc(second.url) + '" alt=""></div>' : '')
      + icon + '</div>'
      + '<div class="album-card-meta"><div class="album-card-name">' + esc(name) + '</div>'
      + '<div class="album-card-desc">' + list.length + ' 张 · ' + esc(scope) + '</div></div></div>';
  }

  function renderGrid() {
    const box = $('albumGrid');
    if (!box) return;
    if (editMode) { box.hidden = true; return; }
    box.hidden = false;
    const base = filteredBase();
    if (!items.length) {
      box.innerHTML = '<div class="album-empty">还没有照片。点右上角「＋」添加第一张。</div>';
      return;
    }
    if (viewMode === 'folders') {
      const groups = groupNamesOf(base);
      if (!groups.length) {
        box.innerHTML = '<div class="album-empty">这个筛选下还没有照片。</div>';
        return;
      }
      box.innerHTML = groups.map(function (g) { return folderCardHTML(g, groupItemsOf(base, g)); }).join('');
      kickAlbumVideos(box);
      box.querySelectorAll('[data-folder]').forEach(function (card) {
        card.onclick = function () {
          viewMode = 'items';
          currentGroup = card.getAttribute('data-folder') || '';
          render();
        };
      });
      return;
    }
    const list = groupItemsOf(base, currentGroup);
    if (!list.length) {
      box.innerHTML = '<div class="album-empty">这个分组还没有照片。</div>';
      return;
    }
    box.innerHTML = list.map(function (it) {
      const u = String(it.url || '');
      const isGif = /^data:/i.test(u) ? /^data:image\/gif/i.test(u) : /\.gif(?:[?#]|$)/i.test(u);
      const badge = isGif ? '<span class="album-badge live">GIF</span>'
        : (it.type === 'live' ? '<span class="album-badge live">LIVE</span>'
        : (it.type === 'video' ? '<span class="album-badge">视频</span>' : ''));
      const publicBadge = it.scope === 'public' ? '<span class="album-badge public">公用</span>' : '';
      const sub = (it.scope === 'char' ? charNameOf(it.charId) : '公用') + ' · ' + (it.share === 'private' ? '私密' : '公开');
      return '<div class="album-card" data-id="' + esc(it.id) + '">'
        + '<div class="album-thumb-wrap">' + mediaThumb(it) + badge + publicBadge + '</div>'
        + '<div class="album-card-meta">'
        + '<div class="album-card-name">' + esc(it.name || '未命名照片') + '</div>'
        + '<div class="album-card-desc">' + esc(sub) + (it.desc ? ' · ' + esc(it.desc) : '') + '</div>'
        + '</div>'
        + '<div class="album-card-actions">'
        + '<button class="album-mini-btn" data-edit="' + esc(it.id) + '" title="编辑">✎</button>'
        + '<button class="album-mini-btn danger" data-del="' + esc(it.id) + '" title="删除">×</button>'
        + '</div></div>';
    }).join('');
    kickAlbumVideos(box);
    box.querySelectorAll('.album-card').forEach(function (card) {
      card.onclick = function (e) {
        if (e.target.closest('[data-edit]') || e.target.closest('[data-del]')) return;
        openLightbox(card.getAttribute('data-id'));
      };
    });
    box.querySelectorAll('[data-edit]').forEach(function (b) {
      b.onclick = function (e) { e.stopPropagation(); openEditor(b.getAttribute('data-edit')); };
    });
    box.querySelectorAll('[data-del]').forEach(function (b) {
      b.onclick = function (e) { e.stopPropagation(); deleteItem(b.getAttribute('data-del')); };
    });
  }

  function renderEditGroups(base) {
    const box = $('albumEditGroups');
    if (!box) return;
    const groups = groupNamesOf(base);
    if (!groups.length) {
      box.innerHTML = '<div class="album-empty" style="padding:24px 10px">还没有分组，先添加照片。</div>';
      return;
    }
    const editSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
    const downSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>';
    const delSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/><path d="M10 10v7M14 10v7"/></svg>';
    box.innerHTML = groups.map(function (g) {
      const list = groupItemsOf(base, g);
      return '<div class="album-edit-group" data-group="' + esc(g) + '">'
        + '<div><div class="album-edit-group-name">' + esc(g || '未分组') + '</div>'
        + '<div class="album-edit-group-sub">' + list.length + ' 张 · ' + esc(scopeLabelOfList(list)) + '</div></div>'
        + '<button data-act="edit" data-group="' + esc(g) + '" title="重命名 / 绑定">' + editSvg + '</button>'
        + '<button data-act="export" data-group="' + esc(g) + '" title="导出分组">' + downSvg + '</button>'
        + '<button class="danger" data-act="delete" data-group="' + esc(g) + '" title="删除分组">' + delSvg + '</button>'
        + '</div>';
    }).join('');
    box.querySelectorAll('[data-act]').forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        const g = b.getAttribute('data-group') || '';
        const act = b.getAttribute('data-act');
        if (act === 'edit') openGroupSettings(g);
        else if (act === 'export') exportGroup(g);
        else if (act === 'delete') deleteGroup(g);
      };
    });
  }

  function render() {
    const base = filteredBase();
    const panel = $('albumEditPanel');
    if (panel) panel.hidden = !editMode;
    const grid = $('albumGrid');
    if (grid) grid.hidden = !!editMode;
    renderGroups(base);
    if (editMode) renderEditGroups(base);
    else renderGrid();
    const sel = $('albumCharSelect');
    if (sel) sel.hidden = filterScope !== 'char';
    const eb = $('albumEdit');
    if (eb) eb.classList.toggle('active', editMode);
  }

  function reload() {
    return STORE.getAll().then(function (list) {
      items = list.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
      render();
    });
  }

  let lightboxId = '';
  function openLightbox(id) {
    const it = items.find(function (x) { return String(x.id) === String(id); });
    if (!it) return;
    lightboxId = it.id;
    const box = $('albumLightbox');
    const img = $('albumLightboxImg');
    const vid = $('albumLightboxVideo');
    if (!box || !img || !vid) return;
    img.hidden = false; vid.hidden = true;
    try { vid.pause(); vid.removeAttribute('src'); vid.removeAttribute('poster'); } catch (e) {}
    if ((it.type === 'video' || it.type === 'live') && it.videoUrl) {
      const live = it.type === 'live';
      vid.hidden = false;
      vid.playsInline = true;
      vid.setAttribute('playsinline', ''); vid.setAttribute('webkit-playsinline', '');
      if (it.url) vid.poster = it.url;
      img.hidden = true;
      if (live) {
        vid.muted = true; vid.defaultMuted = true; vid.loop = true; vid.autoplay = true; vid.controls = false; vid.preload = 'auto';
        vid.setAttribute('muted', ''); vid.setAttribute('autoplay', ''); vid.setAttribute('loop', '');
      } else {
        vid.muted = false; vid.loop = false; vid.autoplay = false; vid.controls = true;
        vid.removeAttribute('muted'); vid.removeAttribute('autoplay'); vid.removeAttribute('loop');
      }
      vid.src = it.videoUrl;
      const replay = function () { if (live) { try { vid.play().catch(function () {}); } catch (e) {} } };
      if (live) { vid.onloadeddata = replay; vid.oncanplay = replay; }
      try { vid.load(); } catch (e) {}
      replay();
      if (live) { setTimeout(replay, 120); setTimeout(replay, 420); setTimeout(replay, 1000); }
    } else {
      img.src = it.url;
    }
    $('albumLightboxCap').textContent = it.name + (it.desc ? '\n' + it.desc : '');
    box.classList.add('show');
  }
  function closeLightbox() {
    const box = $('albumLightbox');
    const vid = $('albumLightboxVideo');
    if (vid) { try { vid.pause(); vid.removeAttribute('src'); } catch (e) {} }
    if (box) box.classList.remove('show');
    lightboxId = '';
  }

  function resetDraft() {
    draft = { url: '', videoUrl: '', type: 'image', duration: 0 };
    $('albumFile').value = '';
    $('albumLiveVideo').value = '';
    $('albumPreview').hidden = true;
    $('albumPreviewImg').src = '';
    $('albumPreviewImg').hidden = false;
    $('albumPreviewVideo').hidden = true;
    try { $('albumPreviewVideo').pause(); $('albumPreviewVideo').removeAttribute('src'); } catch (e) {}
    $('albumName').value = '';
    const defaultGroup = (viewMode === 'items' ? (currentGroup || '') : '');
    $('albumGroup').value = defaultGroup;
    $('albumDesc').value = '';
    $('albumType').value = 'image';
    const __shareReset = $('albumShare');
    if (__shareReset) __shareReset.value = 'public';
    $('albumScope').value = 'public';
    $('albumCharField').hidden = true;
    if (viewMode === 'items' && currentGroup) {
      const f = groupItemsOf(items, currentGroup)[0];
      if (f) {
        $('albumScope').value = f.scope === 'char' ? 'char' : 'public';
        $('albumCharField').hidden = f.scope !== 'char';
        if (f.scope === 'char' && f.charId) $('albumChar').value = f.charId;
      }
    }
    $('albumLiveVideoField').hidden = true;
    $('albumDelete').hidden = true;
    $('albumModalTitle').textContent = '添加照片';
    editingId = '';
    syncGroupPicker(defaultGroup);
  }

  function openEditor(id) {
    resetDraft();
    if (id) {
      const it = items.find(function (x) { return String(x.id) === String(id); });
      if (!it) return;
      editingId = it.id;
      draft = { url: it.url, videoUrl: it.videoUrl || '', type: it.type || 'image', duration: it.duration || 0 };
      $('albumModalTitle').textContent = '编辑照片';
      $('albumScope').value = it.scope;
      $('albumCharField').hidden = it.scope !== 'char';
      if (it.charId) $('albumChar').value = it.charId;
      $('albumType').value = it.type || 'image';
      const __shareEdit = $('albumShare');
      if (__shareEdit) __shareEdit.value = it.share === 'private' ? 'private' : 'public';
      $('albumLiveVideoField').hidden = (it.type !== 'live');
      $('albumName').value = it.name || '';
      $('albumGroup').value = it.group || '';
      syncGroupPicker(it.group || '');
      $('albumDesc').value = it.desc || '';
      $('albumDelete').hidden = false;
      showPreview();
    }
    $('albumModal').classList.add('show');
  }

  function showPreview() {
    const box = $('albumPreview');
    const img = $('albumPreviewImg');
    const vid = $('albumPreviewVideo');
    if (!draft.url && !draft.videoUrl) { box.hidden = true; return; }
    box.hidden = false;
    if ((draft.type === 'video' || draft.type === 'live') && draft.videoUrl) {
      const live = draft.type === 'live';
      img.hidden = true; vid.hidden = false;
      vid.playsInline = true;
      vid.setAttribute('playsinline', ''); vid.setAttribute('webkit-playsinline', '');
      if (draft.url) vid.poster = draft.url;
      if (live) {
        vid.muted = true; vid.defaultMuted = true; vid.loop = true; vid.autoplay = true; vid.controls = false; vid.preload = 'auto';
        vid.setAttribute('muted', ''); vid.setAttribute('autoplay', ''); vid.setAttribute('loop', '');
      } else {
        vid.muted = false; vid.loop = false; vid.autoplay = false; vid.controls = true;
        vid.removeAttribute('muted'); vid.removeAttribute('autoplay'); vid.removeAttribute('loop');
      }
      vid.src = draft.videoUrl;
      const replay = function () { if (live) { try { vid.play().catch(function () {}); } catch (e) {} } };
      if (live) { vid.onloadeddata = replay; vid.oncanplay = replay; try { vid.load(); } catch (e) {} replay(); }
    } else {
      vid.hidden = true; img.hidden = false;
      img.src = draft.url;
    }
  }

  async function handleMainFile(file) {
    if (!file) return;
    if (window.NanoLivePhoto && NanoLivePhoto.isLivp(file)) {
      if (file.size > Math.max(MAX_VIDEO_BYTES * 2, 60 * 1024 * 1024)) { toast('实况文件太大，请控制在 25MB 左右'); return; }
      toast('正在读取实况照片…');
      try {
        const ex = await NanoLivePhoto.extract(file);
        if (ex.videoFile && ex.videoFile.size > MAX_VIDEO_BYTES) { toast('实况动态视频超过 25MB，请压缩后再试'); return; }
        const data = await readAsDataURL(ex.videoFile);
        const meta = await readVideoMeta(ex.videoFile);
        draft.videoUrl = data;
        draft.url = meta.poster || '';
        if (ex.imageFile) {
          const raw = await readAsDataURL(ex.imageFile);
          if (/^data:image\/gif/i.test(raw)) draft.url = raw;
          else draft.url = await shrinkImageData(raw, 1600, 0.88);
        }
        draft.duration = meta.duration || 0;
        draft.type = 'live';
        $('albumType').value = 'live';
        $('albumLiveVideoField').hidden = true;
        showPreview();
      } catch (e) { toast(e.message || '读取实况照片失败'); }
      return;
    }
    if (isVideoFile(file)) {
      if (file.size > MAX_VIDEO_BYTES) { toast('视频超过 25MB，请换小一点'); return; }
      toast('正在读取视频…');
      const data = await readAsDataURL(file);
      const meta = await readVideoMeta(file);
      draft.url = meta.poster || '';
      draft.videoUrl = data;
      draft.duration = meta.duration || 0;
      let selType = $('albumType').value;
      if (selType === 'image') { selType = 'video'; $('albumType').value = 'video'; }
      draft.type = selType === 'live' ? 'live' : 'video';
      if (draft.type === 'live') $('albumLiveVideoField').hidden = true;
    } else if (isImageFile(file)) {
      if (isGifFile(file) && file.size > MAX_GIF_BYTES) { toast('GIF 超过 15MB，请压缩后再试'); return; }
      const raw = await readAsDataURL(file);
      if (isGifFile(file)) {
        // GIF 动图不能过 canvas，否则会被压成只有第一帧的静态 JPG。
        draft.url = raw;
        draft.videoUrl = '';
        toast('已保留 GIF 动画，角色可以直接发这张动图');
      } else {
        draft.url = await shrinkImageData(raw, 1600, 0.88);
        draft.videoUrl = '';
      }
      if ($('albumType').value === 'video') $('albumType').value = 'image';
      draft.type = $('albumType').value === 'live' ? 'live' : 'image';
      if (draft.type === 'live' && !draft.videoUrl && !isGifFile(file)) {
        toast('已选封面图；实况还需要在下方选「实况动态」视频，或直接选 .livp 文件');
      }
    } else {
      toast('只能选择图片或视频'); return;
    }
    showPreview();
  }

  async function handleLiveVideo(file) {
    if (!file) return;
    if (window.NanoLivePhoto && NanoLivePhoto.isLivp(file)) {
      try {
        const ex = await NanoLivePhoto.extract(file);
        if (ex.videoFile && ex.videoFile.size > MAX_VIDEO_BYTES) { toast('实况动态视频超过 25MB，请压缩后再试'); return; }
        toast('正在读取实况视频…');
        const data = await readAsDataURL(ex.videoFile);
        const meta = await readVideoMeta(ex.videoFile);
        draft.videoUrl = data;
        if (!draft.url) draft.url = meta.poster || '';
        draft.duration = meta.duration || 0;
        draft.type = 'live';
        $('albumType').value = 'live';
        showPreview();
      } catch (e) { toast(e.message || '读取实况照片失败'); }
      return;
    }
    if (!isVideoFile(file)) { toast('请选择视频文件'); return; }
    if (file.size > MAX_VIDEO_BYTES) { toast('视频超过 25MB，请换小一点'); return; }
    toast('正在读取实况视频…');
    const data = await readAsDataURL(file);
    const meta = await readVideoMeta(file);
    draft.videoUrl = data;
    if (!draft.url && meta.poster) draft.url = meta.poster;
    draft.duration = meta.duration || 0;
    draft.type = 'live';
    showPreview();
  }

  async function saveItem() {
    const scope = $('albumScope').value === 'char' ? 'char' : 'public';
    const type = $('albumType').value === 'live' ? 'live' : ($('albumType').value === 'video' ? 'video' : 'image');
    const charId = $('albumChar').value;
    if (!draft.url && !draft.videoUrl) { toast('请先选择图片 / 视频'); return; }
    const isGifLive = /^data:image\/gif/i.test(draft.url || '');
    if (type === 'live' && !draft.videoUrl && !isGifLive) { toast('实况照片需要再选「实况动态」视频；只有静态图请选「图片」，或直接上传 GIF 动图'); return; }
    if (type === 'video' && !draft.videoUrl) { toast('请先选择视频'); return; }
    if (scope === 'char' && !charId) { toast('请选择角色'); return; }
    const name = $('albumName').value.trim();
    const obj = {
      id: editingId || STORE.uid(),
      scope: scope,
      charId: scope === 'char' ? charId : '',
      charName: scope === 'char' ? charNameOf(charId) : '',
      group: $('albumGroup').value.trim(),
      name: name,
      desc: $('albumDesc').value.trim(),
      share: ($('albumShare') && $('albumShare').value === 'private') ? 'private' : 'public',
      type: type,
      url: draft.url,
      videoUrl: (type === 'live' || type === 'video') ? (draft.videoUrl || '') : '',
      duration: draft.duration || 0,
      createdAt: Date.now()
    };
    if (editingId) {
      const old = items.find(function (x) { return String(x.id) === String(editingId); });
      if (old) obj.createdAt = old.createdAt || Date.now();
    }
    try {
      await STORE.put(obj);
      $('albumModal').classList.remove('show');
      toast(editingId ? '已保存' : '已加入相册');
      await reload();
    } catch (e) { toast('保存失败：' + (e && e.message || e)); }
  }

  let confirmCb = null;
  function askConfirm(title, text, cb) {
    const m = $('albumConfirmModal');
    if (!m) { try { if (window.confirm(text)) cb(); } catch (e) {} return; }
    confirmCb = cb;
    $('albumConfirmTitle').textContent = title || '确认删除';
    $('albumConfirmText').textContent = text || '';
    m.classList.add('show');
  }
  function closeConfirm() {
    const m = $('albumConfirmModal');
    if (m) m.classList.remove('show');
    confirmCb = null;
  }
  function deleteItem(id) {
    const it = items.find(function (x) { return String(x.id) === String(id); });
    if (!it) return;
    askConfirm('删除照片', '删除「' + (it.name || '这张照片') + '」？删除后无法恢复。', async function () {
      let ok = false;
      try { ok = await STORE.remove(id); } catch (e) { ok = false; }
      if (!ok) {
        try { ok = !(await STORE.getById(id)); } catch (e) { ok = false; }
      }
      const still = await STORE.getById(id).catch(function () { return null; });
      if (still) { toast('删除失败，请重试'); return; }
      if (String(editingId) === String(id)) { $('albumModal').classList.remove('show'); editingId = ''; }
      if (String(lightboxId) === String(id)) closeLightbox();
      items = items.filter(function (x) { return String(x.id) !== String(id); });
      render();
      toast('已删除');
      await reload();
    });
  }

  function downloadJson(data, filename) {
    const text = JSON.stringify(data);
    if (window.NanoExport && NanoExport.file) {
      window.NanoExport.file({ name: filename, text: text, preferShare: true });
      return;
    }
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function toggleEditMode() {
    editMode = !editMode;
    if (editMode) { viewMode = 'folders'; currentGroup = ''; }
    render();
  }

  function openGroupSettings(group) {
    editingGroup = String(group || '');
    const list = groupItemsOf(items, editingGroup);
    const t = $('albumGroupModalTitle');
    if (t) t.textContent = editingGroup ? '编辑分组' : '编辑未分组';
    const name = $('albumGroupName');
    if (name) name.value = editingGroup;
    const first = list[0];
    const scope = (first && first.scope === 'char') ? 'char' : 'public';
    const sc = $('albumGroupScope');
    if (sc) sc.value = scope;
    const cf = $('albumGroupCharField');
    if (cf) cf.hidden = scope !== 'char';
    if (scope === 'char' && first) {
      const cc = $('albumGroupChar');
      if (cc) cc.value = first.charId || '';
    }
    const modal = $('albumGroupModal');
    if (modal) modal.classList.add('show');
  }

  async function saveGroupSettings() {
    const name = ($('albumGroupName') ? $('albumGroupName').value : '').trim();
    const scope = ($('albumGroupScope') && $('albumGroupScope').value === 'char') ? 'char' : 'public';
    const charId = $('albumGroupChar') ? $('albumGroupChar').value : '';
    if (scope === 'char' && !charId) { toast('请选择要绑定的角色'); return; }
    const list = groupItemsOf(items, editingGroup);
    if (!list.length) { $('albumGroupModal').classList.remove('show'); return; }
    try {
      for (const it of list) {
        it.group = name;
        it.scope = scope;
        it.charId = scope === 'char' ? charId : '';
        it.charName = scope === 'char' ? charNameOf(charId) : '';
        await STORE.put(it);
      }
      $('albumGroupModal').classList.remove('show');
      editingGroup = '';
      viewMode = 'folders';
      currentGroup = '';
      toast('分组已保存');
      await reload();
    } catch (e) { toast('保存分组失败：' + (e && e.message || e)); }
  }

  function deleteGroup(group) {
    const list = groupItemsOf(items, group);
    if (!list.length) return;
    askConfirm('删除分组', '删除分组「' + (group || '未分组') + '」里的 ' + list.length + ' 张照片？删除后无法恢复。', async function () {
      try {
        for (const it of list) {
          let ok = false;
          try { ok = await STORE.remove(it.id); } catch (e) { ok = false; }
          if (!ok) {
            const still = await STORE.getById(it.id).catch(function () { return null; });
            if (still) throw new Error('部分照片删除失败');
          }
        }
        toast('分组已删除');
        viewMode = 'folders';
        currentGroup = '';
        await reload();
      } catch (e) { toast('删除失败：' + (e && e.message || e)); }
    });
  }

  function exportGroup(group) {
    const list = groupItemsOf(items, group);
    if (!list.length) { toast('这个分组是空的'); return; }
    const d = new Date();
    const stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    downloadJson({ app: 'nano-album', version: 1, group: group || '未分组', exportedAt: new Date().toISOString(), items: list }, 'nano-album-' + (group || '未分组') + '-' + stamp + '.json');
    toast('已导出分组');
  }

  async function exportAll() {
    try {
      const data = await STORE.exportAll();
      if (!data.items.length) { toast('相册还是空的'); return; }
      const d = new Date();
      const stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
      downloadJson(data, 'nano-album-' + stamp + '.json');
      toast('已导出 ' + data.items.length + ' 项');
    } catch (e) { toast('导出失败：' + (e && e.message || e)); }
  }

  async function importFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const n = await STORE.importData(data);
      toast('已导入 ' + n + ' 项');
      viewMode = 'folders';
      currentGroup = '';
      editMode = false;
      await reload();
    } catch (e) { toast('导入失败：' + (e && e.message || e)); }
  }

  function bind() {
    const backBtn = $('albumBack');
    if (backBtn) {
      backBtn.onclick = function () {
        if (editMode) { editMode = false; render(); return; }
        if (viewMode === 'items') { viewMode = 'folders'; currentGroup = ''; render(); return; }
        if (window.parent && window.parent !== window) window.parent.postMessage({ type: 'closeFullscreen' }, '*');
        else history.back();
      };
    }
    function on(id, fn) { const el = $(id); if (el) el.onclick = fn; }
    function ch(id, fn) { const el = $(id); if (el) el.onchange = fn; }
    on('albumAdd', function () { openEditor(''); });
    on('albumEdit', toggleEditMode);
    on('albumExport', exportAll);
    on('albumImportBtn', function () { $('albumImportFile').click(); });
    ch('albumImportFile', function () { importFile(this.files[0]); this.value = ''; });
    on('albumGroupClose', function () { $('albumGroupModal').classList.remove('show'); });
    on('albumGroupCancel', function () { $('albumGroupModal').classList.remove('show'); });
    on('albumGroupSave', saveGroupSettings);
    on('albumGroupDelete', function () { if (editingGroup || groupItemsOf(items, editingGroup).length) deleteGroup(editingGroup); });
    on('albumGroupExport', function () { exportGroup(editingGroup); });
    on('albumGroupModal', function (e) { if (e.target === this) this.classList.remove('show'); });
    ch('albumGroupScope', function () { $('albumGroupCharField').hidden = this.value !== 'char'; });
    on('albumModalClose', function () { $('albumModal').classList.remove('show'); });
    on('albumCancel', function () { $('albumModal').classList.remove('show'); });
    on('albumSave', saveItem);
    on('albumDelete', function () { if (editingId) deleteItem(editingId); });
    on('albumModal', function (e) { if (e.target === this) this.classList.remove('show'); });
    on('albumLightboxClose', closeLightbox);
    on('albumLightbox', function (e) { if (e.target === this) closeLightbox(); });
    on('albumLightboxDelete', function () { if (lightboxId) deleteItem(lightboxId); });
    on('albumConfirmClose', closeConfirm);
    on('albumConfirmCancel', closeConfirm);
    on('albumConfirmOk', function () {
      const cb = confirmCb;
      const m = $('albumConfirmModal');
      if (m) m.classList.remove('show');
      confirmCb = null;
      if (typeof cb === 'function') { try { cb(); } catch (e) {} }
    });
    on('albumConfirmModal', function (e) { if (e.target === this) closeConfirm(); });

    document.querySelectorAll('.album-tab').forEach(function (b) {
      b.onclick = function () {
        document.querySelectorAll('.album-tab').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        filterScope = b.getAttribute('data-scope') || 'all';
        filterGroup = '';
        viewMode = 'folders';
        currentGroup = '';
        editMode = false;
        render();
      };
    });
    ch('albumCharSelect', function () { filterCharId = this.value; filterGroup = ''; viewMode = 'folders'; currentGroup = ''; render(); });
    ch('albumGroupSelect', function () {
      const inp = $('albumGroup');
      if (!inp) return;
      if (this.value === '__new__') {
        inp.hidden = false;
        inp.value = '';
        try { inp.focus(); } catch (e) {}
      } else {
        inp.hidden = true;
        inp.value = this.value;
      }
    });
    ch('albumScope', function () { $('albumCharField').hidden = this.value !== 'char'; });
    ch('albumType', function () {
      $('albumLiveVideoField').hidden = this.value !== 'live';
      draft.type = this.value;
      showPreview();
    });
    ch('albumFile', function () { handleMainFile(this.files[0]).catch(function (e) { toast(e.message || '读取失败'); }); this.value = ''; });
    ch('albumLiveVideo', function () { handleLiveVideo(this.files[0]).catch(function (e) { toast(e.message || '读取失败'); }); this.value = ''; });
  }

  async function init() {
    STORE = STORE || window.NanoAlbumStore;
    if (!STORE) {
      init._tries = (init._tries || 0) + 1;
      if (init._tries > 20) { toast('相册存储未加载，请刷新页面'); return; }
      setTimeout(init, 120);
      return;
    }
    // 先绑定按钮，保证即使角色库/存储读取失败，页面也不会整页点不动。
    try { bind(); } catch (e) { console.warn('[Album] bind', e); }
    try {
      let params = null;
      try { params = new URLSearchParams(location.search); } catch (e) {}
      filterCharId = (params && (params.get('char') || params.get('charId'))) || '';
      try {
        chars = (await loadChars()).filter(function (c) { return c && c.name; });
      } catch (e) { chars = []; }
      try { populateCharSelects(); } catch (e) { console.warn('[Album] chars', e); }
      await reload();
    } catch (e) {
      console.error('[Album] init', e);
      toast('相册加载失败：' + (e && e.message ? e.message : '未知错误'));
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
