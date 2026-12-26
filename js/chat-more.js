// ============================================================
// 更多菜单（底部 + 号菜单）- 使用 IndexedDB
// ============================================================
(function() {
    'use strict';

    const moreBtn = document.getElementById('moreBtn');
    const moreOverlay = document.getElementById('moreOverlay');
    const IS_NANO = (function () { try { var c = new URLSearchParams(location.search).get('chat') || ''; return c === 'nano_ai' || c.indexOf('nano_ai_') === 0; } catch (e) { return false; } })();

    // ===== 默认菜单配置（viewBox 0 0 24 24，stroke-width 2.5） =====
    const DEFAULT_MENU_ITEMS = [
        {
            id: 'reroll',
            label: '重roll',
            icon: '<path d="M21 12a9 9 0 1 1-9-9m0 0v6m0-6h-6"/>',
            color: '#007AFF'
        },
        {
            id: 'narrator',
            label: '旁白',
            icon: '<path d="M4 5h16v12H8l-4 3V5z"/><path d="M8 9h8"/><path d="M8 13h5"/>',
            color: '#6366F1'
        },
        {
            id: 'transfer',
            label: '转账',
            icon: '<path d="M17 3l4 4-4 4"/><path d="M21 7H7"/><path d="M7 21l-4-4 4-4"/><path d="M3 17h14"/>',
            color: '#34C759'
        },
        {
            id: 'image',
            label: '图片',
            icon: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5-5 5-3-3-5 5"/>',
            color: '#FF9500'
        },
        {
            id: 'gift',
            label: '礼物',
            icon: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/>',
            color: '#FF2D55'
        },
        {
            id: 'voicecall',
            label: '语音电话',
            icon: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
            color: '#5856D6'
        },
        {
            id: 'videocall',
            label: '视频通话',
            icon: '<path d="M23 7l-7 5 7 5V7z"/><rect x="1" y="5" width="15" height="14" rx="2"/>',
            color: '#0A84FF'
        },
        {
            id: 'travel',
            label: '一起去',
            icon: '<path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/><path d="M8.5 3.8C9.4 2.7 10.6 2 12 2s2.6.7 3.5 1.8"/>',
            color: '#FF9F0A'
        },
        {
            id: 'memory',
            label: '记忆',
            fa: 'fa-brain',
            icon: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
            color: '#00B8A9'
        },
        {
            id: 'charstate',
            label: '角色状态',
            icon: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.5-7 8-7s8 3 8 7"/><path d="M19 3v4M17 5h4"/>',
            color: '#6B5BFF'
        },
        {
            id: 'offline',
            label: '线下',
            fa: 'fa-map-marker-alt',
            icon: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
            color: '#5B6CFF'
        },
        {
            id: 'friendcard',
            label: '好友名片',
            icon: '<rect x="2" y="4" width="20" height="16" rx="2"/><circle cx="9" cy="10" r="2.2"/><path d="M5.5 16c.6-2 1.9-3 3.5-3s2.9 1 3.5 3"/><path d="M16 9h4"/><path d="M16 13h4"/>',
            color: '#FF9500'
        },
        {
            id: 'familycard',
            label: '亲属卡',
            icon: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/><path d="M6 15h4"/>',
            color: '#AF52DE'
        },
        {
            id: 'takeout',
            label: '外卖 / 跑腿',
            icon: '<path d="M3 11h18"/><path d="M12 3a8 8 0 0 0-8 8h16a8 8 0 0 0-8-8z"/><path d="M4 15h16l-1 5H5z"/>',
            color: '#FF8A00'
        },
        {
            id: 'location',
            label: '定位',
            icon: '<path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/>',
            color: '#32ADE6'
        },
        {
            id: 'takeover',
            label: '接管手机',
            icon: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
            color: '#FF3B30'
        },
    ];

    // 「接管手机」重新放回聊天加号菜单；
    // 「看屏幕 / 屏幕共享」只在电脑端可用，保留在「查手机 → 设置」里，不进加号菜单，这里过滤掉。
    // 「悬浮聊天」已移到 Share（原窥屏）页面里触发，加号菜单不再显示。
    const REMOVED_MENU_IDS = ['listen-accept', 'listen-end', 'screenshare', 'floatchat'];

    // ===== IndexedDB 操作 =====
    const DB_NAME = 'nano_chat_menu_db';
    const STORE_NAME = 'menu_items';
    const DB_VERSION = 1;

    function openDB() {
        return new Promise(function(resolve, reject) {
            try {
                const request = indexedDB.open(DB_NAME, DB_VERSION);
                request.onupgradeneeded = function(e) {
                    const db = e.target.result;
                    if (!db.objectStoreNames.contains(STORE_NAME)) {
                        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                    }
                };
                request.onsuccess = function(e) {
                    resolve(e.target.result);
                };
                request.onerror = function(e) {
                    reject(e.target.error);
                };
            } catch (e) {
                reject(e);
            }
        });
    }

    function saveMenuItems(items) {
        return openDB().then(function(db) {
            return new Promise(function(resolve, reject) {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                const store = tx.objectStore(STORE_NAME);
                const clearReq = store.clear();
                clearReq.onsuccess = function() {
                    items.forEach(function(item) {
                        store.put(item);
                    });
                    resolve();
                };
                clearReq.onerror = function(e) {
                    reject(e.target.error);
                };
                tx.oncomplete = function() {
                    db.close();
                };
                tx.onerror = function(e) {
                    reject(e.target.error);
                };
            });
        });
    }

    function loadMenuItems() {
        return openDB().then(function(db) {
            return new Promise(function(resolve, reject) {
                const tx = db.transaction(STORE_NAME, 'readonly');
                const store = tx.objectStore(STORE_NAME);
                const getAll = store.getAll();
                getAll.onsuccess = function() {
                    let items = getAll.result;
                    db.close();
                    if (items && items.length > 0) {
                        // 移除已废弃的菜单项
                        items = items.filter(function(it) {
                            return REMOVED_MENU_IDS.indexOf(it && it.id) === -1;
                        });
                        // 迁移：内置的“记忆/线下”统一使用群聊同款图标
                        items = items.map(function(it) {
                            const d = DEFAULT_MENU_ITEMS.find(function(x) { return x.id === it.id; });
                            if (d && d.fa) { it.fa = d.fa; it.icon = d.icon; it.color = d.color; }
                            return it;
                        });
                        // 补齐新增的内置菜单项（如一起听），保证老用户也能看到
                        const have = {};
                        items.forEach(function(it) { have[it.id] = true; });
                        DEFAULT_MENU_ITEMS.forEach(function(d) {
                            if (!have[d.id]) items.push(d);
                        });
                        saveMenuItems(items).catch(function() {});
                        resolve(items);
                    } else {
                        saveMenuItems(DEFAULT_MENU_ITEMS).then(function() {
                            resolve(DEFAULT_MENU_ITEMS);
                        }).catch(function() {
                            resolve(DEFAULT_MENU_ITEMS);
                        });
                    }
                };
                getAll.onerror = function(e) {
                    db.close();
                    resolve(DEFAULT_MENU_ITEMS);
                };
            });
        }).catch(function() {
            return DEFAULT_MENU_ITEMS;
        });
    }

    // ===== 渲染菜单 =====
    function renderMenu(items) {
        moreOverlay.innerHTML = '';
        // 重roll 始终排第一个
        items = (items || []).slice().sort(function(a, b) {
            if (a && a.id === 'reroll') return -1;
            if (b && b.id === 'reroll') return 1;
            return 0;
        });
        // 纳米助手：加号菜单精简为「重roll / 发实体照片 / 发文件 / 美化清空」
        if (IS_NANO) {
            items = [
                { id: 'reroll', label: '重roll', icon: '<path d="M21 12a9 9 0 1 1-9-9m0 0v6m0-6h-6"/>', color: '#007AFF' },
                { id: 'image', label: '图片', icon: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5-5 5-3-3-5 5"/>', color: '#FF9500' },
                { id: 'file', label: '文件', icon: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M9 13h6"/><path d="M9 17h6"/>', color: '#FF4D94' },
                { id: 'cardtemplate', label: '制卡模板', icon: '<path d="M3 9V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a3 3 0 0 0 0 6v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a3 3 0 0 0 0-6z"/><path d="M13 5v2M13 11v2M13 17v2"/>', color: '#58585D' },
                { id: 'clearlive', label: '清空线上', icon: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8"/><path d="M12 16v4"/>', color: '#007AFF' },
                { id: 'clearoffline', label: '清空线下', icon: '<path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/>', color: '#34C759' },
                { id: 'clearheart', label: '清空心声', icon: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21.2l7.8-7.8 1-1a5.5 5.5 0 0 0 0-7.8z"/>', color: '#FF2D55' }
            ];
        }
        items.forEach(function(item) {
            const btn = document.createElement('button');
            btn.className = 'more-item';
            btn.dataset.action = item.id;
            const iconHTML = item.fa
                ? `<i class="fas ${item.fa}"></i>`
                : `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                        ${item.icon}
                    </svg>`;
            btn.innerHTML = `
                <span class="mi-icon" style="background:${item.color};color:#fff;">
                    ${iconHTML}
                </span>
                <span class="mi-label">${item.label}</span>
            `;
            btn.addEventListener('click', function(e) {
                handleAction(item.id);
            });
            moreOverlay.appendChild(btn);
        });
    }

    // ===== 纳米助手：发送文件 =====
    function loadMammothForNano() {
        return new Promise(function (res) {
            if (window.mammoth) return res(true);
            var s = document.createElement('script');
            s.src = 'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.8.0/mammoth.browser.min.js';
            s.onload = function () { res(!!window.mammoth); };
            s.onerror = function () { res(false); };
            document.head.appendChild(s);
        });
    }
    function readNanoFile(file) {
        var lower = file.name.toLowerCase();
        if (lower.endsWith('.docx')) {
            return loadMammothForNano().then(function (ok) {
                if (!ok) throw new Error('docx 解析库加载失败');
                return file.arrayBuffer().then(function (buf) { return window.mammoth.extractRawText({ arrayBuffer: buf }); })
                    .then(function (r) { return (r && r.value) || ''; });
            });
        }
        return file.text();
    }
    function pickFileForNano() {
        var input = document.createElement('input');
        input.type = 'file';
        input.accept = '.txt,.json,.docx,.md,.csv';
        input.style.display = 'none';
        input.addEventListener('change', async function () {
            var f = input.files[0];
            if (!f) { input.remove(); return; }
            try {
                var text = await readNanoFile(f);
                if (window.__chat && window.__chat.sendFileContent) window.__chat.sendFileContent(f.name, text);
            } catch (e) {
                try { window.__chat.showAlert('读取失败', String((e && e.message) || e)); } catch (err) {}
            }
            input.remove();
        });
        document.body.appendChild(input);
        input.click();
    }

    // 安卓 APK：把当前角色交给顶层，用系统悬浮窗继续聊天。
    function fireFloatChat() {
        const info = chatCharInfo();
        if (!info || !info.id) {
            try { window.__chat.showAlert('悬浮聊天', '没有找到当前角色。'); } catch (e) {}
            return;
        }
        const msg = {
            type: 'nanoFloatChat',
            chatId: String(info.id),
            charName: info.name || '聊天',
            avatar: info.avatar || ''
        };
        if (window.parent === window) {
            if (window.NanoApp && window.NanoApp.startFloatingChat) {
                try { window.NanoApp.startFloatingChat(JSON.stringify(msg)); } catch (e) {}
            }
            return;
        }
        try { if (window.parent && window.parent !== window) window.parent.postMessage(msg, '*'); } catch (e) {}
        try {
            if (window.top && window.top !== window && window.top !== window.parent) {
                window.top.postMessage(msg, '*');
            }
        } catch (e) {}
    }

    // 触发外壳的「接管手机 / 看屏幕」：优先直接调用（比 postMessage 可靠），不行再发消息
    function fireHost(kind) {
        const info = chatCharInfo();
        const type = kind === 'screenshare' ? 'startScreenShare' : 'startTakeover';
        const targets = [];
        try { if (window.parent) targets.push(window.parent); } catch (e) {}
        try { if (window.top && window.top !== window.parent) targets.push(window.top); } catch (e) {}
        let sawStale = false;
        for (let i = 0; i < targets.length; i++) {
            const t = targets[i]; if (!t) continue;
            try {
                if (kind === 'screenshare' && t.ScreenShare && t.ScreenShare.start) {
                    if (!t.ScreenShare.version) { sawStale = true; continue; }
                    t.ScreenShare.start(info); return;
                }
                if (kind === 'takeover' && t.CharTakeover && t.CharTakeover.start) {
                    if (!t.CharTakeover.version) { sawStale = true; continue; }
                    t.CharTakeover.start(info); return;
                }
            } catch (e) {}
        }
        if (sawStale) {
            try { if (window.__chat && window.__chat.showAlert) window.__chat.showAlert('需要更新', '外壳里的接管模块还是旧版。请完全关闭 Nano 再重新打开（或清除一次站点数据）后重试。'); } catch (e) {}
            return;
        }
        let posted = false;
        for (let j = 0; j < targets.length; j++) {
            try { targets[j].postMessage({ type: type, charId: info.id, charName: info.name, avatar: info.avatar }, '*'); posted = true; } catch (e) {}
        }
        if (!posted) {
            try { if (window.__chat && window.__chat.showAlert) window.__chat.showAlert('用不了', '接管模块没连上，请刷新 Nano 后重试。'); } catch (e) {}
        }
    }

    function notifyCleared(msg) {
        try { if (window.parent !== window) window.parent.postMessage({ type: 'alert', message: msg }, '*'); } catch (e) {}
    }
    // 单聊/群聊线上美化
    function clearLiveBeautify() {
        try { localStorage.removeItem('beautify_chat'); localStorage.removeItem('beautify_chat_v2'); localStorage.removeItem('beautify_groups'); localStorage.removeItem('beautify_groups_v2'); } catch (e) {}
        // 同步清掉美化 App 里「已应用」的记录，避免兜底逻辑把已清空的样式又恢复回来
        try {
            var req = indexedDB.open('BeautifyAppDB');
            req.onupgradeneeded = function (e) { try { e.target.transaction.abort(); } catch (err) {} };
            req.onsuccess = function (ev) {
                var db = ev.target.result;
                try {
                    if (!db.objectStoreNames.contains('settings')) { try { db.close(); } catch (e2) {} return; }
                    var tx = db.transaction('settings', 'readwrite');
                    var st = tx.objectStore('settings');
                    st.put({ key: 'applied_chat', value: '' });
                    st.put({ key: 'applied_groups', value: '' });
                    tx.oncomplete = function () { try { db.close(); } catch (e2) {} };
                    tx.onerror = function () { try { db.close(); } catch (e2) {} };
                } catch (e2) { try { db.close(); } catch (e3) {} }
            };
            req.onerror = function () {};
        } catch (e) {}
        notifyCleared('已清空线上美化，恢复默认样式');
    }
    // 心声美化
    function clearHeartBeautify() {
        try { localStorage.removeItem('nano_voice_applied_css'); } catch (e) {}
        notifyCleared('已清空心声美化，恢复默认样式');
    }
    // 线下美化
    function clearOfflineBeautify() {
        try {
            var req = indexedDB.open('MeetSettingsDB');
            req.onupgradeneeded = function (e) { try { e.target.transaction.abort(); } catch (err) {} };
            req.onsuccess = function () {
                try {
                    var db = req.result;
                    if (!db.objectStoreNames.contains('settings')) { db.close(); return; }
                    var tx = db.transaction('settings', 'readwrite');
                    var st = tx.objectStore('settings');
                    var g = st.getAll();
                    g.onsuccess = function () {
                        (g.result || []).forEach(function (rec) {
                            if (rec && rec.customCSS !== undefined) { rec.customCSS = ''; st.put(rec); }
                        });
                    };
                    tx.oncomplete = function () { db.close(); };
                    tx.onerror = function () { db.close(); };
                } catch (e) {}
            };
        } catch (e) {}
        notifyCleared('已清空线下美化，恢复默认样式');
    }

    // 当前聊天角色信息（供接管手机 / 看屏幕用）
    function chatCharInfo() {
        const info = { id: '', name: '', avatar: '' };
        try { const sp = new URLSearchParams(window.location.search); info.id = sp.get('chat') || ''; info.name = decodeURIComponent(sp.get('name') || ''); } catch (e) {}
        try { if (window.__chat && window.__chat.displayName) info.name = window.__chat.displayName; } catch (e) {}
        try { const av = document.getElementById('avatarImage'); if (av && av.src && av.src.indexOf('data:') === 0) info.avatar = av.src; } catch (e) {}
        return info;
    }

    // ===== 处理动作 =====
    function openFriendCardPicker() {
        const sp = new URLSearchParams(window.location.search || '');
        const cid = sp.get('chat') || '';
        const cname = sp.get('name') || '';
        var mod = null;
        try { mod = (window.parent !== window ? window.parent.NanoSecretChat : window.NanoSecretChat); } catch (e) { mod = null; }
        const esc = function (s) {
            return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
                return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
            });
        };
        const loadCharsFallback = function () {
            return new Promise(function (resolve) {
                try {
                    var req = indexedDB.open('nano_characters_db', 1);
                    req.onupgradeneeded = function (e) {
                        try {
                            var db = e.target.result;
                            if (!db.objectStoreNames.contains('characters')) db.createObjectStore('characters', { keyPath: 'id' });
                        } catch (err) {}
                    };
                    req.onsuccess = function (e) {
                        try {
                            var db = e.target.result;
                            if (!db.objectStoreNames.contains('characters')) { resolve([]); return; }
                            var g = db.transaction('characters', 'readonly').objectStore('characters').getAll();
                            g.onsuccess = function () { resolve(g.result || []); };
                            g.onerror = function () { resolve([]); };
                        } catch (err) { resolve([]); }
                    };
                    req.onerror = function () { resolve([]); };
                } catch (e) { resolve([]); }
            }).then(function (all) {
                var mid = '';
                try {
                    var h = JSON.parse(localStorage.getItem('nano_mask_data') || localStorage.getItem('nano_home_data') || 'null');
                    if (h && Array.isArray(h.masks) && h.masks.length) {
                        var m = h.currentMaskId ? h.masks.filter(function (x) { return x && String(x.id) === String(h.currentMaskId); })[0] : null;
                        mid = String((m || h.masks[0] || {}).id || '');
                    }
                } catch (e) {}
                var list = (all || []).filter(function (c) {
                    return c && !c.nanoAssistant && (!mid || !c.bindUser || String(c.bindUser) === mid);
                });
                if (!list.length) list = (all || []).filter(function (c) { return c && !c.nanoAssistant; });
                return list;
            });
        };
        const show = function (chars) {
            chars = (Array.isArray(chars) ? chars : []).filter(function (c) {
                return c && String(c.id) !== String(cid) && (c.name || c.id);
            });
            if (!chars.length) { alert('你这边还没有其他角色可以推荐给TA。先在角色页添加其他角色，再回来用好友名片把你这边的好友推荐给TA。'); return; }
            const old = document.getElementById('friendCardPicker');
            if (old) old.remove();
            const ov = document.createElement('div');
            ov.id = 'friendCardPicker';
            ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.42);display:flex;align-items:flex-end;justify-content:center;padding:0;';
            const card = document.createElement('div');
            card.style.cssText = 'width:100%;max-width:460px;max-height:72vh;background:#fff;border-radius:18px 18px 0 0;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 -10px 40px rgba(0,0,0,.2);';
            const head = document.createElement('div');
            head.style.cssText = 'padding:15px 16px 10px;display:flex;align-items:center;gap:8px;border-bottom:1px solid #ececf0;';
            head.innerHTML = '<div style="flex:1;font-size:16px;font-weight:700;color:#1c1c1e">把谁的名片发给' + esc(cname || 'TA') + '？</div>'
                + '<button type="button" style="width:30px;height:30px;border:0;border-radius:50%;background:#f2f2f7;color:#6b6b70;font-size:18px;cursor:pointer">×</button>';
            head.querySelector('button').onclick = function () { ov.remove(); };
            const sub = document.createElement('div');
            sub.style.cssText = 'padding:8px 16px 4px;font-size:11px;color:#8e8e93;line-height:1.5;';
            sub.textContent = '把你这边的好友名片推荐给' + (cname || 'TA') + '；发送后立即打开小窗，两个角色会在你不在场时私下聊，关闭小窗时归档并写入双方记忆。';
            const list = document.createElement('div');
            list.style.cssText = 'flex:1;overflow:auto;padding:6px 8px 18px;-webkit-overflow-scrolling:touch;';
            list.innerHTML = chars.sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || ''), 'zh'); }).map(function (c) {
                const av = c.avatar
                    ? '<img src="' + esc(c.avatar) + '" alt="" style="width:40px;height:40px;border-radius:50%;object-fit:cover;background:#eee">'
                    : '<div style="width:40px;height:40px;border-radius:50%;background:#f2f2f7;display:flex;align-items:center;justify-content:center;color:#8e8e93;font-weight:700">' + esc(String(c.name || '?').slice(0, 1)) + '</div>';
                return '<button type="button" data-id="' + esc(c.id) + '" style="width:100%;display:flex;align-items:center;gap:11px;padding:10px 8px;border:0;background:transparent;text-align:left;cursor:pointer;border-radius:12px">'
                    + av + '<div style="min-width:0;flex:1"><div style="font-size:14px;font-weight:600;color:#1c1c1e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(c.name || '未命名') + '</div>'
                    + '<div style="font-size:11px;color:#8e8e93;margin-top:2px">发送名片并开小窗</div></div>'
                    + '<span style="color:#c7c7cc">›</span></button>';
            }).join('');
            list.addEventListener('click', function (e) {
                const btn = e.target && e.target.closest ? e.target.closest('button[data-id]') : null;
                if (!btn) return;
                const friend = chars.filter(function (x) { return String(x.id) === String(btn.getAttribute('data-id')); })[0];
                if (!friend) return;
                ov.remove();
                if (window.NanoSendFriendCard) window.NanoSendFriendCard(friend);
                else alert('发送名片功能还没加载，请重开聊天后再试。');
            });
            card.appendChild(head); card.appendChild(sub); card.appendChild(list);
            ov.appendChild(card);
            ov.addEventListener('click', function (e) { if (e.target === ov) ov.remove(); });
            document.body.appendChild(ov);
        };
        if (mod && mod.getBoundChars) {
            mod.getBoundChars().then(function (list) {
                if (Array.isArray(list) && list.length) show(list);
                else loadCharsFallback().then(show).catch(function () { show([]); });
            }).catch(function () { loadCharsFallback().then(show).catch(function () { show([]); }); });
        } else {
            loadCharsFallback().then(show).catch(function () { show([]); });
        }
    }

    function openNarratorComposer() {
        const old = document.getElementById('narratorComposer');
        if (old) old.remove();
        const ov = document.createElement('div');
        ov.id = 'narratorComposer';
        ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.42);display:flex;align-items:flex-end;justify-content:center;';
        const card = document.createElement('div');
        card.style.cssText = 'width:100%;max-width:460px;background:#fff;border-radius:18px 18px 0 0;padding:16px 16px calc(16px + env(safe-area-inset-bottom,0px));box-shadow:0 -10px 40px rgba(0,0,0,.2);';
        const title = document.createElement('div');
        title.textContent = '旁白 / 导演指令';
        title.style.cssText = 'font-size:17px;font-weight:700;color:#1c1c1e;margin-bottom:4px;';
        const sub = document.createElement('div');
        sub.textContent = '以系统通知发送，可引导剧情走向或纠正 OOC / 出戏问题；不会显示成你的聊天气泡。';
        sub.style.cssText = 'font-size:12px;color:#8e8e93;line-height:1.5;margin-bottom:10px;';
        const ta = document.createElement('textarea');
        ta.id = 'narratorInput';
        ta.placeholder = '例如：让两人在雨夜的旧车站重逢；注意保持高冷人设，不要突然 OOC…';
        ta.style.cssText = 'width:100%;min-height:96px;max-height:36vh;resize:vertical;border:1px solid #e5e5ea;border-radius:12px;padding:10px 12px;font-size:15px;line-height:1.5;color:#1c1c1e;background:#fafafa;outline:none;font-family:inherit;box-sizing:border-box;';
        const btns = document.createElement('div');
        btns.style.cssText = 'display:flex;gap:10px;margin-top:12px;';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.textContent = '取消';
        cancel.style.cssText = 'flex:1;height:42px;border:none;border-radius:12px;background:#f2f2f7;color:#1c1c1e;font-size:15px;font-weight:600;cursor:pointer;';
        const send = document.createElement('button');
        send.type = 'button';
        send.textContent = '发送旁白';
        send.style.cssText = 'flex:1;height:42px;border:none;border-radius:12px;background:#6366f1;color:#fff;font-size:15px;font-weight:600;cursor:pointer;';
        btns.appendChild(cancel); btns.appendChild(send);
        card.appendChild(title); card.appendChild(sub); card.appendChild(ta); card.appendChild(btns);
        ov.appendChild(card);
        function close() { try { ov.remove(); } catch (e) {} }
        function submit() {
            const text = String(ta.value || '').trim();
            if (!text) { try { ta.focus(); } catch (e) {} return; }
            close();
            try {
                if (window.__chat && typeof window.__chat.sendNarrator === 'function') window.__chat.sendNarrator(text);
                else if (window.parent !== window) window.parent.postMessage({ type: 'alert', message: '旁白模块未加载，请刷新页面后再试。' }, '*');
            } catch (e) {}
        }
        cancel.addEventListener('click', close);
        send.addEventListener('click', submit);
        ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
        ta.addEventListener('keydown', function (e) {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); submit(); }
        });
        document.body.appendChild(ov);
        setTimeout(function () { try { ta.focus(); } catch (e) {} }, 60);
    }

    function handleAction(action) {
        moreOverlay.classList.remove('active');

        switch (action) {
            case 'reroll':
                handleReroll();
                break;
            case 'narrator':
                openNarratorComposer();
                break;
            case 'file':
                pickFileForNano();
                break;
            case 'cardtemplate':
                if (window.parent !== window) {
                    window.parent.postMessage({
                        type: 'openFullscreen',
                        url: 'nano-card-template.html',
                        title: '制卡模板',
                        source: 'chat_inner'
                    }, '*');
                } else {
                    window.location.href = 'nano-card-template.html';
                }
                break;
            case 'clearlive':
                clearLiveBeautify();
                break;
            case 'clearoffline':
                clearOfflineBeautify();
                break;
            case 'clearheart':
                clearHeartBeautify();
                break;
            case 'takeover':
                fireHost('takeover');
                break;
            case 'floatchat':
                fireFloatChat();
                break;
            case 'screenshare':
                fireHost('screenshare');
                break;
            case 'transfer':
                document.getElementById('transferAmount').value = '';
                document.getElementById('transferNote').value = '';
                (function () { var ts = document.getElementById('transferSource'); if (ts) ts.value = 'bank'; })();
                document.getElementById('transferPopup').classList.add('active');
                setTimeout(function() {
                    document.getElementById('transferAmount').focus();
                }, 100);
                break;
            case 'gift':
                document.getElementById('giftNameInput').value = '';
                document.getElementById('giftNoteInput').value = '';
                (function () { var ga = document.getElementById('giftAmount'); if (ga) ga.value = ''; })();
                document.getElementById('giftPopup').classList.add('active');
                setTimeout(function() {
                    document.getElementById('giftNameInput').focus();
                }, 100);
                break;
            case 'image':
                document.getElementById('imagePreviewBox').style.display = 'none';
                document.getElementById('imagePreview').src = '';
                document.getElementById('imageTextInput').value = '';
                document.getElementById('imageFileInput').value = '';
                (function () { var th = document.getElementById('imageThumbs'); if (th) th.innerHTML = ''; })();
                (function () { var t = document.getElementById('imgTabText'); if (t) t.click(); })();
                document.getElementById('imagePopup').classList.add('active');
                break;
            case 'travel':
                if (window.NanoTravelBridge && window.NanoTravelBridge.openInviteComposer) {
                    window.NanoTravelBridge.openInviteComposer();
                } else if (window.__chat && window.__chat.showAlert) {
                    window.__chat.showAlert('旅途', '旅途模块还没加载好，请刷新后重试。');
                }
                break;
            case 'voicecall':
            case 'videocall': {
                const page = action === 'videocall' ? 'video-call.html' : 'voice-call.html';
                const title = action === 'videocall' ? '视频通话' : '语音电话';
                if (window.parent !== window) {
                    // 带上当前 chat 的信息，确保人设/头像/记忆同步
                    let qs = '';
                    try {
                        const sp = new URLSearchParams(window.location.search);
                        const cid = sp.get('chat');
                        const nm = sp.get('name');
                        if (cid) qs += 'chat=' + encodeURIComponent(cid);
                        if (nm) qs += (qs ? '&' : '') + 'name=' + encodeURIComponent(nm);
                    } catch (e) {}
                    window.parent.postMessage({
                        type: 'openFullscreen',
                        url: page + (qs ? '?' + qs : ''),
                        title: title,
                        source: 'chat_inner'
                    }, '*');
                }
                break;
            }
            case 'charstate': {
                try {
                    const sp = new URLSearchParams(window.location.search);
                    const cid = sp.get('chat') || 'default';
                    const alias = sp.get('alias') || '';
                    const sid = alias ? (cid + '__alt__' + alias) : cid;
                    if (window.NanoCharState) {
                        window.NanoCharState.openEditor(window.NanoCharState.scopeKey('online', sid), {
                            charName: sp.get('name') || '角色',
                            userName: '用户'
                        });
                    } else {
                        if (window.showToast) showToast('角色状态模块未加载，请刷新页面');
                    }
                } catch (e) {}
                break;
            }
            case 'memory':
                if (window.parent !== window) {
                    let qs = '';
                    try {
                        const sp = new URLSearchParams(window.location.search);
                        const cid = sp.get('chat');
                        const nm = sp.get('name');
                        const alias = sp.get('alias');
                        if (cid) qs += 'chat=' + encodeURIComponent(cid);
                        if (nm) qs += (qs ? '&' : '') + 'name=' + encodeURIComponent(nm);
                        if (alias) qs += (qs ? '&' : '') + 'alias=' + encodeURIComponent(alias);
                    } catch (e) {}
                    window.parent.postMessage({
                        type: 'openFullscreen',
                        url: 'memory.html' + (qs ? ('?v=20261222a&' + qs) : '?v=20261222a'),
                        title: '记忆',
                        source: 'chat_inner'
                    }, '*');
                }
                break;
            case 'friendcard':
                openFriendCardPicker();
                break;
            case 'offline':
                if (window.parent !== window) {
                    let qs2 = '';
                    try {
                        const sp = new URLSearchParams(window.location.search);
                        const cid = sp.get('chat');
                        const nm = sp.get('name');
                        try { if (cid && window.NanoOnlineHandoff) window.NanoOnlineHandoff(cid, 24); } catch (e) {}
                        if (cid) qs2 += 'chat=' + encodeURIComponent(cid);
                        if (nm) qs2 += (qs2 ? '&' : '') + 'name=' + encodeURIComponent(nm);
                    } catch (e) {}
                    qs2 += (qs2 ? '&' : '') + 'from=online&meet=' + Date.now() + '&v=20261210b';
                    window.parent.postMessage({
                        type: 'openFullscreen',
                        url: 'offline.html' + (qs2 ? '?' + qs2 : ''),
                        title: '线下',
                        source: 'chat_inner'
                    }, '*');
                } else {
                    let qsSolo = '';
                    try {
                        const sp = new URLSearchParams(window.location.search);
                        const cid = sp.get('chat');
                        const nm = sp.get('name');
                        if (window.NanoOnlineHandoff) window.NanoOnlineHandoff(cid, 24);
                        if (cid) qsSolo += 'chat=' + encodeURIComponent(cid);
                        if (nm) qsSolo += (qsSolo ? '&' : '') + 'name=' + encodeURIComponent(nm);
                    } catch (e) {}
                    window.location.href = 'offline.html?' + (qsSolo ? qsSolo + '&' : '') + 'v=202620a&from=online';
                }
                break;
            case 'familycard':
                if (window.parent !== window) {
                    let qsFc = '';
                    try {
                        const sp = new URLSearchParams(window.location.search);
                        const cid = sp.get('chat');
                        const nm = sp.get('name');
                        if (cid) qsFc += 'chat=' + encodeURIComponent(cid);
                        if (nm) qsFc += (qsFc ? '&' : '') + 'name=' + encodeURIComponent(nm);
                    } catch (e) {}
                    window.parent.postMessage({
                        type: 'openFullscreen',
                        url: 'family-card.html' + (qsFc ? '?' + qsFc : ''),
                        title: '亲属卡',
                        source: 'chat_inner'
                    }, '*');
                } else {
                    window.location.href = 'family-card.html';
                }
                break;
            case 'takeout':
                if (window.__takeoutReset) { try { window.__takeoutReset(); } catch (e) {} }
                document.getElementById('takeoutFood').value = '';
                document.getElementById('takeoutShop').value = '';
                document.getElementById('takeoutPrice').value = '';
                document.getElementById('takeoutNote').value = '';
                document.getElementById('takeoutPopup').classList.add('active');
                setTimeout(function() { document.getElementById('takeoutFood').focus(); }, 100);
                break;
            case 'location':
                (function () {
                    var p = document.getElementById('locationPlace'); if (p) p.value = '';
                    var d = document.getElementById('locationDistance'); if (d) d.value = '';
                    var d2 = document.getElementById('locationRealDistance'); if (d2) d2.value = '';
                    var s = document.getElementById('locationStatus'); if (s) s.textContent = '未定位';
                    var l = document.getElementById('locMapLabel'); if (l) l.textContent = '未选择地点';
                    var vt = document.querySelector('#locationPopup .vs-tab[data-loc="virtual"]'); if (vt) vt.click();
                })();
                document.getElementById('locationPopup').classList.add('active');
                setTimeout(function() {
                    var p = document.getElementById('locationPlace'); if (p) p.focus();
                }, 100);
                break;
            case 'heart':
                window.__chat.showAlert('提示', '心声功能开发中...');
                break;
            case 'emoji':
                if (window.parent !== window) {
                    window.parent.postMessage({
                        type: 'openBottomSheet',
                        url: 'emoji.html'
                    }, '*');
                }
                break;
            case 'recorder':
                window.__chat.showAlert('提示', '语音录制功能开发中...');
                break;
            default:
                console.warn('[More] 未知动作:', action);
        }
    }

    // ===== 重roll =====
    // 统一走 chat-core 的实现：它会先停掉正在生成的请求，再删除上一轮用户消息之后的
    // 全部角色内容（气泡/语音/图片/卡片），最后重新生成。这里不再保留一份容易分叉的逻辑。
    async function handleReroll() {
        const chat = window.__chat;
        try {
            if (chat && typeof chat.handleReroll === 'function') return await chat.handleReroll();
        } catch (e) {
            console.warn('[More] 重roll 失败', e);
        }
        chat.showAlert('提示', '重roll 未完成，请重试');
    }

    // ===== 事件绑定 =====
    moreBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        moreOverlay.classList.toggle('active');
    });

    document.addEventListener('click', function(e) {
        if (!e.target.closest('.more-overlay') && !e.target.closest('.more-btn')) {
            moreOverlay.classList.remove('active');
        }
    });

    moreOverlay.addEventListener('click', function(e) {
        e.stopPropagation();
    });

    // ===== 启动：从 IndexedDB 加载菜单 =====
    loadMenuItems().then(function(items) {
        renderMenu(items);
        console.log('[More] 菜单已加载，共 ' + items.length + ' 项');
    }).catch(function(err) {
        console.error('[More] 加载菜单失败:', err);
        renderMenu(DEFAULT_MENU_ITEMS);
    });

    // ===== 暴露 API =====
    window.__moreMenu = {
        loadMenuItems: loadMenuItems,
        saveMenuItems: saveMenuItems,
        renderMenu: renderMenu,
        DEFAULT_MENU_ITEMS: DEFAULT_MENU_ITEMS
    };

})();

// ============================================================
// 任意弹窗/浮层打开时，隐藏底部输入栏（避免被底部弹窗遮挡）
// 只监听这些浮层自身的 class 变化，开销很小。
// ============================================================
(function () {
    var IDS = [
        'moreOverlay', 'giftPopup', 'imagePopup', 'transferPopup', 'takeoutPopup',
        'locationPopup', 'editPopup', 'iosAlert', 'callSheetOverlay',
        'emojiPanelOverlay', 'emojiPanel', 'voiceSheetOverlay', 'nanoVoiceLayer'
    ];
    function isOpen(el) {
        if (!el) return false;
        var c = el.classList;
        return c.contains('active') || c.contains('show') || c.contains('open');
    }
    var wasOpen = false;
    function sync() {
        var open = false;
        for (var i = 0; i < IDS.length; i++) {
            if (isOpen(document.getElementById(IDS[i]))) { open = true; break; }
        }
        if (open && !wasOpen) {
            // 弹窗打开时收起键盘，避免键盘和底部弹窗打架
            try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {}
        }
        wasOpen = open;
        document.body.classList.toggle('popup-open', open);
    }
    function boot() {
        var mo = new MutationObserver(sync);
        IDS.forEach(function (id) {
            var el = document.getElementById(id);
            if (el) mo.observe(el, { attributes: true, attributeFilter: ['class'] });
        });
        sync();
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();