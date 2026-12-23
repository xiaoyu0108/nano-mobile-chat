/* ===== favorite.js - 收藏页面逻辑（IndexedDB 存储） ===== */
(function() {
    'use strict';

    const DB_NAME = 'nano_favorite_db';
    const DB_VERSION = 1;
    const FAVORITE_STORE = 'favorite_data';
    function withTimeout(p, ms) {
        return new Promise(function(resolve, reject) {
            var done = false;
            var timer = setTimeout(function() { if (!done) { done = true; reject(new Error('favorite timeout')); } }, ms || 900);
            p.then(function(v) { if (!done) { done = true; clearTimeout(timer); resolve(v); } },
                   function(e) { if (!done) { done = true; clearTimeout(timer); reject(e); } });
        });
    }
    // 收藏按当前用户（人设/马甲）隔离：一个 user 一套收藏
    function nanoUid() {
        try {
            var d = JSON.parse(localStorage.getItem('nano_mask_data') || 'null');
            if (d && d.currentMaskId != null && d.currentMaskId !== '') return String(d.currentMaskId);
        } catch (e) {}
        return 'default';
    }
    const FAVORITE_LEGACY_KEY = 'nano_favorite';
    const FAVORITE_KEY = 'nano_favorite__' + nanoUid();

    // ============================================================
    // 1. IndexedDB 操作
    // ============================================================
    function openDB() {
        return new Promise(function(resolve, reject) {
            try {
                var request = indexedDB.open(DB_NAME, DB_VERSION);
                request.onupgradeneeded = function(e) {
                    var db = e.target.result;
                    if (!db.objectStoreNames.contains(FAVORITE_STORE)) {
                        db.createObjectStore(FAVORITE_STORE, { keyPath: 'key' });
                        console.log('✅ 创建 favorite_data store');
                    }
                };
                request.onsuccess = function(e) {
                    var db = e.target.result;
                    try { db.onversionchange = function() { try { db.close(); } catch (err) {} }; } catch (err) {}
                    resolve(db);
                };
                request.onerror = function(e) {
                    reject(e.target.error);
                };
                request.onblocked = function() {
                    reject(new Error('favorite db blocked'));
                };
            } catch (e) {
                reject(e);
            }
        });
    }

    function idbSet(store, key, value) {
        return openDB().then(function(db) {
            return new Promise(function(resolve, reject) {
                try {
                    var tx = db.transaction(store, 'readwrite');
                    var objectStore = tx.objectStore(store);
                    var request = objectStore.put({ key: key, value: value });
                    request.onsuccess = function() { resolve(); };
                    request.onerror = function(e) { reject(e.target.error); };
                    tx.oncomplete = function() { db.close(); };
                } catch (e) {
                    reject(e);
                }
            });
        });
    }

    function idbGet(store, key) {
        return openDB().then(function(db) {
            return new Promise(function(resolve, reject) {
                try {
                    var tx = db.transaction(store, 'readonly');
                    var objectStore = tx.objectStore(store);
                    var request = objectStore.get(key);
                    request.onsuccess = function() {
                        resolve(request.result ? request.result.value : null);
                    };
                    request.onerror = function(e) { reject(e.target.error); };
                    tx.oncomplete = function() { db.close(); };
                } catch (e) {
                    reject(e);
                }
            });
        });
    }

    // ============================================================
    // 2. 数据操作（IndexedDB + localStorage 双写降级）
    // ============================================================
    function loadLocalNs() {
        try {
            var raw = localStorage.getItem(FAVORITE_KEY);
            if (raw) { var d = JSON.parse(raw); if (d && Array.isArray(d.favorites)) return d; }
        } catch (e) {}
        return null;
    }
    function scanAllLocalFavoriteKeys() {
        var out = [];
        try {
            for (var i = 0; i < localStorage.length; i++) {
                var k = localStorage.key(i);
                if (!k || k.indexOf('nano_favorite') !== 0) continue;
                try {
                    var d = JSON.parse(localStorage.getItem(k) || 'null');
                    if (d && Array.isArray(d.favorites)) out = favMerge(out, d.favorites);
                } catch (e) {}
            }
        } catch (e) {}
        return out;
    }
    function idbGetAllFav() {
        return withTimeout(openDB().then(function(db) {
            return new Promise(function(resolve) {
                try {
                    var g = db.transaction(FAVORITE_STORE, 'readonly').objectStore(FAVORITE_STORE).getAll();
                    g.onsuccess = function() {
                        try { db.close(); } catch (e) {}
                        var out = [];
                        (g.result || []).forEach(function(rec) {
                            var v = rec && rec.value;
                            if (v && v.favorite) out = favMerge(out, [v.favorite]);
                            if (v && Array.isArray(v.favorites)) out = favMerge(out, v.favorites);
                        });
                        resolve(out);
                    };
                    g.onerror = function() { try { db.close(); } catch (e) {} resolve([]); };
                } catch (e) { try { db.close(); } catch (err) {} resolve([]); }
            });
        }), 900).catch(function() { return []; });
    }
    // 合并两份收藏（按 id / 内容去重），保证不会丢
    function favMerge(a, b) {
        var out = [], seen = {};
        (a || []).concat(b || []).forEach(function (f) {
            if (!f) return;
            // 消息 id 在不同角色聊天里可能重复（msg_1、msg_2…），必须连同 chatId 一起作为唯一键
            var k = (f.chatId ? String(f.chatId) + '|' : '') + (f.id || ((f.content || '') + '|' + (f.chatId || '')));
            if (seen[k]) return;
            seen[k] = 1; out.push(f);
        });
        return out;
    }

    // 读取旧版 nano_api_db.favorite_data（带超时，绝不因为旧库被占用而卡住）
    function readOldIdb(key) {
        return withTimeout(new Promise(function(resolve) {
            try {
                var req = indexedDB.open('nano_api_db');
                req.onupgradeneeded = function(e) { try { e.target.transaction.abort(); } catch (err) {} resolve(null); };
                req.onsuccess = function(e) {
                    var db = e.target.result;
                    try { db.onversionchange = function() { try { db.close(); } catch (err) {} }; } catch (err) {}
                    try {
                        if (!db.objectStoreNames.contains(FAVORITE_STORE)) { try { db.close(); } catch (err) {} resolve(null); return; }
                        var r = db.transaction(FAVORITE_STORE, 'readonly').objectStore(FAVORITE_STORE).get(key);
                        r.onsuccess = function() { try { db.close(); } catch (err) {} resolve(r.result ? r.result.value : null); };
                        r.onerror = function() { try { db.close(); } catch (err) {} resolve(null); };
                    } catch (err) { try { db.close(); } catch (e2) {} resolve(null); }
                };
                req.onerror = function() { resolve(null); };
                req.onblocked = function() { resolve(null); };
            } catch (e) { resolve(null); }
        }), 700).catch(function() { return null; });
    }

    var favDataEpoch = 0;
    function loadData() {
        var startEpoch = favDataEpoch;
        return withTimeout(idbGet(FAVORITE_STORE, FAVORITE_KEY).catch(function () { return null; }), 900).catch(function () { return null; }).then(function (idbVal) {
            var list = (idbVal && Array.isArray(idbVal.favorites)) ? idbVal.favorites.slice() : [];
            var local = loadLocalNs();
            if (local) list = favMerge(list, local.favorites);
            list = favMerge(list, scanAllLocalFavoriteKeys());
            return idbGetAllFav().then(function (allDb) {
                if (allDb && Array.isArray(allDb) && allDb.length) list = favMerge(list, allDb);
                return readOldIdb(FAVORITE_KEY).then(function(oldVal) {
                    if (oldVal && Array.isArray(oldVal.favorites)) list = favMerge(list, oldVal.favorites);
                    // 写回前再合并一次最新本地数据：避免异步读库期间新收藏的条目被旧快照覆盖。
                    if (list.length) {
                        list = favMerge(list, scanAllLocalFavoriteKeys());
                        if (favDataEpoch !== startEpoch) {
                            return { favorites: (data && Array.isArray(data.favorites)) ? data.favorites.slice() : list };
                        }
                        var merged = { favorites: list };
                        idbSet(FAVORITE_STORE, FAVORITE_KEY, merged).catch(function () {});
                        try { localStorage.setItem(FAVORITE_KEY, JSON.stringify(merged)); } catch (e) {}
                        return merged;
                    }
                    // 旧版全局收藏只迁移给当前用户
                    var uid = nanoUid();
                    var owner = '';
                    try { owner = localStorage.getItem('nano_favorite_legacy_owner') || ''; } catch (e) {}
                    if (owner && owner !== uid) return { favorites: [] };
                    return readOldIdb(FAVORITE_LEGACY_KEY).then(function (legacy) {
                        try { localStorage.setItem('nano_favorite_legacy_owner', uid); } catch (e) {}
                        if (legacy && Array.isArray(legacy.favorites) && legacy.favorites.length) {
                            idbSet(FAVORITE_STORE, FAVORITE_KEY, legacy).catch(function () {});
                            try { localStorage.setItem(FAVORITE_KEY, JSON.stringify(legacy)); } catch (e) {}
                            return legacy;
                        }
                        return loadFromLocalStorage();
                    });
                });
            });
        }).catch(function (err) {
            console.warn('⚠️ 读取收藏失败，尝试 localStorage:', err);
            return loadFromLocalStorage();
        });
    }

    function cleanupOtherFavoriteKeys() {
        try {
            var drop = [];
            for (var i = 0; i < localStorage.length; i++) {
                var k = localStorage.key(i);
                if (!k) continue;
                if (k === FAVORITE_KEY) continue;
                if (k === FAVORITE_LEGACY_KEY || k.indexOf('nano_favorite__') === 0) drop.push(k);
            }
            drop.forEach(function(k) { try { localStorage.removeItem(k); } catch (e) {} });
        } catch (e) {}
    }
    function loadFromLocalStorage() {
        var list = [];
        try {
            var raw = localStorage.getItem(FAVORITE_KEY) || localStorage.getItem(FAVORITE_LEGACY_KEY);
            if (raw) {
                var data = JSON.parse(raw);
                if (data && Array.isArray(data.favorites)) list = data.favorites.slice();
            }
        } catch(e) {}
        // 始终合并所有 nano_favorite* 键，避免旧 key / 面具 key 不同时只看到最新一条
        list = favMerge(list, scanAllLocalFavoriteKeys());
        if (list.length) {
            var d = { favorites: list };
            try { localStorage.setItem(FAVORITE_KEY, JSON.stringify(d)); } catch (e) {}
            idbSet(FAVORITE_STORE, FAVORITE_KEY, d).catch(function() {});
            console.log('📦 从 localStorage 恢复收藏数据，共', list.length, '条');
            return d;
        }
        return { favorites: [] };
    }

    function saveData(data) {
        favDataEpoch++;
        // 先保存到 localStorage（备份）
        try {
            localStorage.setItem(FAVORITE_KEY, JSON.stringify(data));
        } catch(e) {}
        
        // 再保存到 IndexedDB（带超时；失败不影响 localStorage 里的收藏）
        return withTimeout(idbSet(FAVORITE_STORE, FAVORITE_KEY, data), 900).then(function() {
            console.log('✅ 收藏数据已保存到 IndexedDB，共', data.favorites.length, '条');
            try {
                window.parent.postMessage({ type: 'favoritesUpdated', data: data }, '*');
            } catch(e) {}
            return data;
        }).catch(function(err) {
            console.warn('⚠️ IndexedDB 保存失败，已保存在 localStorage:', err);
            return data;
        });
    }

    // ============================================================
    // 3. 页面关闭自动保存
    // ============================================================
    function autoSave() {
        if (data) {
            try {
                localStorage.setItem(FAVORITE_KEY, JSON.stringify(data));
            } catch(e) {}
            idbSet(FAVORITE_STORE, FAVORITE_KEY, data).catch(function() {});
        }
    }

    window.addEventListener('beforeunload', autoSave);
    document.addEventListener('visibilitychange', function() {
        if (document.hidden) {
            autoSave();
        }
    });

    // ============================================================
    // 4. 全局变量
    // ============================================================
    var data = null;
    var favExpanded = false;
    var FAV_PAGE = 20;

    // ============================================================
    // 5. DOM 引用
    // ============================================================
    var backBtn = document.getElementById('backBtn');
    var favoritesList = document.getElementById('favoritesList');

    var confirmModal = document.getElementById('confirmModal');
    var confirmTitle = document.getElementById('confirmTitle');
    var confirmBody = document.getElementById('confirmBody');
    var confirmCancel = document.getElementById('confirmCancel');
    var confirmOk = document.getElementById('confirmOk');
    var pendingDeleteId = null;

    var infoModal = document.getElementById('infoModal');
    var infoTitle = document.getElementById('infoTitle');
    var infoBody = document.getElementById('infoBody');
    var infoOk = document.getElementById('infoOk');

    var detailModal = document.getElementById('detailModal');
    var detailSender = document.getElementById('detailSender');
    var detailTime = document.getElementById('detailTime');
    var detailContent = document.getElementById('detailContent');
    var detailClose = document.getElementById('detailClose');

    // ============================================================
    // 6. 工具函数
    // ============================================================
    function getInitial(name) {
        if (!name) return '?';
        return name.charAt(0).toUpperCase();
    }

    function getAvatarType(senderType) {
        if (senderType === 'user') return 'type-user';
        if (senderType === 'char') return 'type-char';
        if (senderType === 'npc') return 'type-npc';
        return 'type-default';
    }

    function getSenderClass(senderType) {
        if (senderType === 'user') return 'user';
        if (senderType === 'char') return 'char';
        if (senderType === 'npc') return 'npc';
        return '';
    }

    // ============================================================
    // 7. 渲染
    // ============================================================
    function renderFavorites() {
        favoritesList.innerHTML = '';

        if (!data.favorites || data.favorites.length === 0) {
            favoritesList.innerHTML = `
                <div class="empty-state">
                    <span class="empty-icon">♡</span>
                    <div class="empty-text">暂无收藏</div>
                    <div class="empty-hint">在聊天中双击消息，或在线下消息的「⋮」菜单里收藏</div>
                </div>
            `;
            return;
        }

        var sorted = [...data.favorites].reverse();
        var total = sorted.length;
        var shown = favExpanded ? sorted : sorted.slice(0, FAV_PAGE);

        shown.forEach(function(item) {
            var wrapper = document.createElement('div');
            wrapper.className = 'favorite-wrapper';
            wrapper.dataset.id = item.id;

            // 左滑删除按钮
            var actions = document.createElement('div');
            actions.className = 'favorite-actions';
            var delLabel = document.createElement('span');
            delLabel.textContent = '删除';
            actions.appendChild(delLabel);
            wrapper.appendChild(actions);

            // 主内容
            var div = document.createElement('div');
            div.className = 'favorite-item';

            // 头像（带发光特效）
            var avatar = document.createElement('div');
            avatar.className = 'fav-avatar ' + getAvatarType(item.senderType);
            var inner = document.createElement('div');
            inner.className = 'avatar-inner';
            if (item.avatar && item.avatar.trim() !== '') {
                var img = document.createElement('img');
                img.src = item.avatar;
                inner.appendChild(img);
            } else {
                inner.textContent = getInitial(item.sender);
            }
            avatar.appendChild(inner);
            div.appendChild(avatar);

            // 内容区
            var info = document.createElement('div');
            info.className = 'fav-info';

            var content = document.createElement('div');
            content.className = 'fav-content';
            content.textContent = item.content || '（空消息）';
            info.appendChild(content);

            var footer = document.createElement('div');
            footer.className = 'fav-footer';

            var sender = document.createElement('span');
            sender.className = 'fav-sender ' + getSenderClass(item.senderType);
            sender.textContent = item.sender || '未知';
            footer.appendChild(sender);

            var time = document.createElement('span');
            time.className = 'fav-time';
            time.textContent = item.time || '';
            footer.appendChild(time);

            info.appendChild(footer);
            div.appendChild(info);

            wrapper.appendChild(div);
            favoritesList.appendChild(wrapper);

            // ===== 左滑手势 =====
            var startX = 0;
            var currentX = 0;
            var isDragging = false;
            var moved = false;
            var SWIPE_THRESHOLD = 40;

            function onStart(e) {
                var touch = e.touches ? e.touches[0] : e;
                startX = touch.clientX;
                currentX = startX;
                isDragging = true;
                moved = false;
                wrapper.classList.remove('swiped');
            }

            function onMove(e) {
                if (!isDragging) return;
                var touch = e.touches ? e.touches[0] : e;
                currentX = touch.clientX;
                var diff = startX - currentX;
                if (diff > 8) moved = true;
                if (diff > 10) {
                    e.preventDefault();
                    var translate = Math.min(diff, 80);
                    div.style.transform = 'translateX(-' + translate + 'px)';
                }
            }

            function onEnd() {
                if (!isDragging) return;
                isDragging = false;
                var diff = startX - currentX;
                if (diff > SWIPE_THRESHOLD) {
                    wrapper.classList.add('swiped');
                    div.style.transform = '';
                } else {
                    wrapper.classList.remove('swiped');
                    div.style.transform = '';
                }
                startX = 0;
                currentX = 0;
            }

            div.addEventListener('mousedown', onStart);
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onEnd);

            div.addEventListener('touchstart', onStart, { passive: true });
            div.addEventListener('touchmove', onMove, { passive: false });
            div.addEventListener('touchend', onEnd, { passive: true });

            // 点击卡片：查看全文（左滑或拖动后不触发）
            div.addEventListener('click', function(e) {
                if (moved) { moved = false; return; }
                if (wrapper.classList.contains('swiped')) {
                    wrapper.classList.remove('swiped');
                    return;
                }
                openDetail(item);
            });

            // 点击删除按钮（左滑后的删除）
            actions.addEventListener('click', function(e) {
                e.stopPropagation();
                pendingDeleteId = item.id;
                confirmTitle.textContent = '删除收藏';
                confirmBody.textContent = '确定要删除这条收藏吗？\n\n"' + (item.content || '') + '"';
                confirmModal.classList.add('show');
            });

            // 清理事件
            wrapper._cleanup = function() {
                document.removeEventListener('mousemove', onMove);
                document.removeEventListener('mouseup', onEnd);
            };
        });

        // 超过 20 条折叠，点一下展开/收起
        if (total > FAV_PAGE) {
            var toggle = document.createElement('button');
            toggle.className = 'fav-toggle';
            toggle.textContent = favExpanded ? '收起' : ('展开全部（共 ' + total + ' 条）');
            toggle.addEventListener('click', function () {
                favExpanded = !favExpanded;
                renderFavorites();
            });
            favoritesList.appendChild(toggle);
        }
    }

    // ============================================================
    // 7.5 查看收藏全文
    // ============================================================
    function openDetail(item) {
        if (!item) return;
        detailSender.textContent = item.sender || '未知';
        detailTime.textContent = item.time || '';
        detailContent.textContent = item.content || '（空消息）';
        detailModal.classList.add('show');
        try { detailContent.scrollTop = 0; } catch (e) {}
    }
    function closeDetail() {
        detailModal.classList.remove('show');
    }
    if (detailClose) detailClose.addEventListener('click', closeDetail);
    if (detailModal) {
        detailModal.addEventListener('click', function(e) {
            if (e.target === detailModal) closeDetail();
        });
    }

    // ============================================================
    // 8. 删除确认
    // ============================================================
    confirmCancel.addEventListener('click', function() {
        confirmModal.classList.remove('show');
        pendingDeleteId = null;
    });

    function sameFavoriteItem(a, b) {
        if (!a || !b) return false;
        if (String(a.id || '') === String(b.id || '')) return true;
        var aBase = String(a.id || '').replace(/^.*::/, '');
        var bBase = String(b.id || '').replace(/^.*::/, '');
        return aBase === bBase && String(a.chatId || '') === String(b.chatId || '');
    }
    function removeFavoriteEverywhere(target) {
        // 删除所有 nano_favorite* 本地键里的目标收藏
        try {
            for (var i = 0; i < localStorage.length; i++) {
                var k = localStorage.key(i);
                if (!k || k.indexOf('nano_favorite') !== 0) continue;
                try {
                    var d = JSON.parse(localStorage.getItem(k) || 'null');
                    if (d && Array.isArray(d.favorites)) {
                        var next = d.favorites.filter(function(f) { return !sameFavoriteItem(f, target); });
                        if (next.length !== d.favorites.length) localStorage.setItem(k, JSON.stringify({ favorites: next }));
                    }
                } catch (e) {}
            }
        } catch (e) {}
        // 删除 IDB 中的单条记录 / 聚合数组里的目标收藏
        return withTimeout(openDB().then(function(db) {
            return new Promise(function(resolve) {
                try {
                    var tx = db.transaction(FAVORITE_STORE, 'readwrite');
                    var store = tx.objectStore(FAVORITE_STORE);
                    var g = store.getAll();
                    g.onsuccess = function() {
                        (g.result || []).forEach(function(rec) {
                            var v = rec && rec.value;
                            if (!v) return;
                            if (v.favorite && sameFavoriteItem(v.favorite, target)) {
                                try { store.delete(rec.key); } catch (e) {}
                                return;
                            }
                            if (Array.isArray(v.favorites)) {
                                var next = v.favorites.filter(function(f) { return !sameFavoriteItem(f, target); });
                                if (next.length !== v.favorites.length) {
                                    try { store.put({ key: rec.key, value: Object.assign({}, v, { favorites: next }) }); } catch (e) {}
                                }
                            }
                        });
                    };
                    tx.oncomplete = function() { try { db.close(); } catch (e) {} resolve(); };
                    tx.onerror = function() { try { db.close(); } catch (e) {} resolve(); };
                } catch (e) { try { db.close(); } catch (err) {} resolve(); }
            });
        }), 900).catch(function() {});
    }

    confirmOk.addEventListener('click', function() {
        if (pendingDeleteId !== null) {
            var index = data.favorites.findIndex(function(f) { return f.id === pendingDeleteId; });
            if (index > -1) {
                var target = data.favorites[index];
                data.favorites.splice(index, 1);
                favDataEpoch++;
                try { localStorage.setItem(FAVORITE_KEY, JSON.stringify(data)); } catch (e) {}
                renderFavorites();
                removeFavoriteEverywhere(target).then(function() {
                    loadData().then(function(loadedData) { data = loadedData; renderFavorites(); });
                });
            }
            pendingDeleteId = null;
        }
        confirmModal.classList.remove('show');
    });

    confirmModal.addEventListener('click', function(e) {
        if (e.target === confirmModal) {
            confirmModal.classList.remove('show');
            pendingDeleteId = null;
        }
    });

    // ============================================================
    // 9. 返回（返回 more 页面）
    // ============================================================
    backBtn.addEventListener('click', function() {
        autoSave();
        if (window.parent !== window) {
            window.parent.postMessage({ type: 'closeFullscreen', keepPage: true }, '*');
        } else {
            window.history.back();
        }
    });

    // ============================================================
    // 10. 信息弹窗
    // ============================================================
    function showInfo(title, body) {
        infoTitle.textContent = title || '提示';
        infoBody.textContent = body || '';
        infoModal.classList.add('show');
    }

    infoOk.addEventListener('click', function() {
        infoModal.classList.remove('show');
    });
    infoModal.addEventListener('click', function(e) {
        if (e.target === infoModal) infoModal.classList.remove('show');
    });

    // ============================================================
    // 11. 监听外部消息（收藏互通 - 从 chat-core 接收）
    // ============================================================
    window.addEventListener('message', function(event) {
        var msg = event.data;
        if (!msg) return;

        if (msg.type === 'addFavorite') {
            var newFav = {
                id: 'f' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
                content: msg.content || '',
                sender: msg.sender || '未知',
                senderType: msg.senderType || 'user',
                time: msg.time || new Date().toLocaleString('zh-CN'),
                chatId: msg.chatId || '',
                avatar: msg.avatar || ''
            };
            // 避免重复收藏（同一 chatId 下相同内容）
            var exists = data.favorites.some(function(f) {
                return f.content === newFav.content && f.chatId === newFav.chatId;
            });
            if (!exists) {
                data.favorites.push(newFav);
                saveData(data).then(function() {
                    renderFavorites();
                    showInfo('收藏成功', '已收藏该消息');
                });
            } else {
                showInfo('提示', '该消息已收藏');
            }
        }

        if (msg.type === 'refreshFavorites') {
            var localNow = loadFromLocalStorage();
            if (localNow && localNow.favorites && localNow.favorites.length) {
                data = localNow;
                renderFavorites();
            }
            loadData().then(function(loadedData) {
                data = loadedData;
                renderFavorites();
            });
        }
    });

    // 回到收藏页 / 其它页面写入收藏时自动刷新
    function refreshFavoriteView() {
        var localNow = loadFromLocalStorage();
        if (localNow && localNow.favorites && localNow.favorites.length) {
            data = localNow;
            renderFavorites();
        }
        loadData().then(function(loadedData) {
            data = loadedData;
            renderFavorites();
        }).catch(function() {});
    }
    window.addEventListener('focus', refreshFavoriteView);
    window.addEventListener('pageshow', refreshFavoriteView);
    document.addEventListener('visibilitychange', function() {
        if (!document.hidden) refreshFavoriteView();
    });
    window.addEventListener('storage', function(e) {
        if (!e || !e.key || e.key.indexOf('nano_favorite') !== 0) return;
        refreshFavoriteView();
    });

    // ============================================================
    // 12. 初始化（先用 localStorage 立即渲染，避免 IDB 被占用时整页空白）
    // ============================================================
    var localInit = loadFromLocalStorage();
    if (localInit && localInit.favorites && localInit.favorites.length) {
        data = localInit;
        renderFavorites();
    }
    loadData().then(function(loadedData) {
        data = loadedData;
        renderFavorites();
        console.log('[Favorite] 页面已加载，收藏数:', data.favorites.length);
    }).catch(function(err) {
        console.error('[Favorite] 加载失败:', err);
        data = { favorites: [] };
        renderFavorites();
    });

    // 页面卸载时清理事件
    window.addEventListener('beforeunload', function() {
        document.querySelectorAll('.favorite-wrapper').forEach(function(w) {
            if (w._cleanup) w._cleanup();
        });
    });

    // 隐藏底部导航
    try {
        window.parent.postMessage({ type: 'hideBottomNav' }, '*');
    } catch(e) {}

    // 暴露 API
    window.__favorite = {
        data: function() { return data; },
        render: renderFavorites,
        save: saveData,
        reload: function() {
            loadData().then(function(loadedData) {
                data = loadedData;
                renderFavorites();
            });
        }
    };
})();