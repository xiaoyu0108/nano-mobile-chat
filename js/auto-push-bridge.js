/* ============================================================
   auto-push-bridge.js — 无后台主动消息 / 朋友圈的客户端合并
   Worker 到点生成内容并推送；这里在 App 回到前台时拉取 pending：
   · 消息 → 暂存到 localStorage，进入对应聊天时补发；当前聊天直接插入
   · 朋友圈 → 写入 NanoMomentsDB + localStorage，并刷新朋友圈页
   ============================================================ */
(function () {
    'use strict';

    var PENDING_MSGS = 'nano_auto_pending_msgs';
    var SEEN_MSG_IDS = 'nano_auto_seen_msg_ids';
    var UNREAD_KEY = 'nano_unread_counts';
    var ACT_KEY = 'nano_chat_activity';
    var lastPull = 0;
    var busy = false;
    var dueTimer = null;
    var dueAt = 0;
    var dueOverdueTries = 0;

    function readJSON(key, fallback) {
        try {
            var raw = localStorage.getItem(key);
            var v = raw ? JSON.parse(raw) : fallback;
            return v == null ? fallback : v;
        } catch (e) { return fallback; }
    }
    function writeJSON(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
    }
    function enc(s) { return encodeURIComponent(String(s == null ? '' : s)); }
    // 与 nano-push.js / sw.js 完全一致的站点身份，用于隔离不同部署的 pending。
    function appId() {
        var s = '';
        try {
            var root = window.NANO_ROOT || new URL('./', location.href).href;
            var u = new URL(root, location.href);
            s = u.origin + u.pathname.replace(/\/+$/, '');
        } catch (e) { s = String(location.origin || '') + String(location.pathname || ''); }
        var h = 2166136261;
        for (var i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
        }
        return 'app_' + h.toString(36);
    }
    // 与 chat-core 使用同一个稳定 userId：没有面具时也绝不退化成空字符串，
    // 否则服务端按 default 存 pending，客户端却永远拉不到（点开通知没有内容）。
    function autoUserId() {
        try {
            var home = readJSON('nano_mask_data', null);
            if (home && home.currentMaskId) return String(home.currentMaskId);
            if (home && Array.isArray(home.masks) && home.masks[0] && home.masks[0].id) return String(home.masks[0].id);
        } catch (e) {}
        var stable = '';
        try { stable = localStorage.getItem('nano_auto_user_id') || ''; } catch (e) {}
        if (!stable) {
            stable = 'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
            try { localStorage.setItem('nano_auto_user_id', stable); } catch (e) {}
        }
        return stable || 'default';
    }

    function baseUrl() {
        var b = '';
        try { b = (localStorage.getItem('nano_push_endpoint') || localStorage.getItem('nano_peek_url') || '').trim(); } catch (e) {}
        if (!b) b = 'https://nanopush.nano315.online';
        return b.replace(/\/+$/, '');
    }
    function peekToken() {
        try { return localStorage.getItem('nano_peek_token') || ''; } catch (e) { return ''; }
    }
    // 主动消息是「按角色」开关的：即使服务端还残留旧配置，关掉的角色也不能再补发进来。
    function autoMsgOn(chatId) {
        try { return JSON.parse(localStorage.getItem('chat_setting_autoMsg_' + chatId)) === true; } catch (e) { return false; }
    }
    // 角色已进入线下：未退出线下前，线上 pending 的主动消息一律丢弃，不再补发/弹通知。
    function isChatOffline(chatId) {
        try { return String(localStorage.getItem('nano_chat_mode_' + chatId) || '') === 'offline'; } catch (e) { return false; }
    }
    function pushToken() {
        try { return localStorage.getItem('nano_push_token') || ''; } catch (e) { return ''; }
    }
    function token() { return peekToken() || pushToken(); }
    function currentUserId() { return autoUserId(); }
    function autoDeviceId() {
        var id = '';
        try { id = localStorage.getItem('nano_device_id') || ''; } catch (e) {}
        if (!id) {
            id = 'dev_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
            try { localStorage.setItem('nano_device_id', id); } catch (e) {}
        }
        return id || 'default';
    }
    // 朋友圈按「当前面具」隔离；没有面具时 moments.js 统一用 default
    function currentMaskId() {
        try {
            var home = readJSON('nano_mask_data', null);
            if (home && home.currentMaskId) return String(home.currentMaskId);
            if (home && Array.isArray(home.masks) && home.masks[0] && home.masks[0].id) return String(home.masks[0].id);
        } catch (e) {}
        return 'default';
    }
    function currentOpenChat() {
        try {
            var f = document.getElementById('chatInnerFrame');
            var src = f ? (f.getAttribute('data-loaded-url') || f.getAttribute('src') || '') : '';
            if (!src || src.indexOf('chat_inner.html') < 0) return '';
            return new URL(src, location.href).searchParams.get('chat') || '';
        } catch (e) { return ''; }
    }
    function chatReadyFor(chatId) {
        try {
            if (document.hidden) return false;
            // APK 切后台时 WebView 可能不更新 document.hidden，需用原生生命周期标记判断。
            if (window.__nanoAppBackground === true) return false;
            var f = document.getElementById('chatInnerFrame');
            if (!f || !f.contentWindow) return false;
            // 聊天帧可能只是被隐藏（用户已经回到聊天列表），这时不能再当成“正在看”，
            // 否则消息会静默插进隐藏的聊天里，聊天列表也没有未读红点。
            if (f.style && f.style.display === 'none') return false;
            try {
                var cs = window.getComputedStyle(f);
                if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
            } catch (e) {}
            if (f.getClientRects && f.getClientRects().length === 0) return false;
            var loaded = String(f.getAttribute('data-loaded-url') || f.getAttribute('src') || '');
            if (chatId && loaded && loaded.indexOf('chat=' + encodeURIComponent(chatId)) < 0 && loaded.indexOf('chat=' + chatId) < 0) return false;
            if (!f.contentWindow.__nanoChatReady) return false;
            return String(f.contentWindow.__nanoChatReadyChat || '') === String(chatId || '');
        } catch (e) { return false; }
    }
    function onlyPunctText(s) {
        return /^[\s.。…·．\-—_~～!！?？,，、;；:：'"“”‘’|｜]+$/.test(String(s || ''));
    }
    function splitBubbles(list) {
        var arr = (list || []).map(function (s) { return String(s || '').trim(); }).filter(function (s) { return s && !onlyPunctText(s); });
        var out = [];
        arr.forEach(function (s) {
            var sep = s.indexOf('||');
            if (sep > -1) {
                // 外文：原文和译文分别按句拆开，再一一配对，保证每条气泡都带自己的翻译
                var orig = s.slice(0, sep).trim();
                var trans = s.slice(sep + 2).trim();
                var os = orig.split(/(?<=[。！？!?…\.])\s*/).map(function (x) { return x.trim(); }).filter(function (x) { return x && !onlyPunctText(x); });
                var ts = trans.split(/(?<=[。！？!?…\.])\s*/).map(function (x) { return x.trim(); }).filter(Boolean);
                if (os.length > 1) {
                    os.forEach(function (x, i) { out.push(x + '||' + (ts[i] || trans)); });
                    return;
                }
            }
            if (s.indexOf('||') < 0 && s.length > 16) {
                var parts = s.split(/(?<=[。！？!?…])/).map(function (x) { return x.trim(); }).filter(function (x) { return x && !onlyPunctText(x); });
                if (parts.length > 1) { out = out.concat(parts); return; }
            }
            out.push(s);
        });
        return out.slice(0, 3);
    }
    function deliverLive(chatId, m, bubbles) {
        try {
            var f = document.getElementById('chatInnerFrame');
            var w = f && f.contentWindow;
            if (!w) return false;
            bubbles.forEach(function (t, i) {
                var id = i === 0 ? String(m.id) : (String(m.id) + '_' + i);
                w.postMessage({
                    type: 'NANO_CHAR_SAY',
                    chatId: String(chatId),
                    text: String(t),
                    id: id,
                    heart: i === 0 ? (m.heart || null) : null,
                    think: i === 0 ? String(m.think || '') : '',
                    // 带上服务端生成时间：插入聊天时显示真实发送时间，而不是点开 App 的时间。
                    ts: (Number(m.ts) > 0 ? (Number(m.ts) + i * 1000) : 0)
                }, '*');
            });
            return true;
        } catch (e) { return false; }
    }
    function bumpUnread(chatId) {
        if (!chatId) return;
        var a = readJSON(ACT_KEY, {});
        a[chatId] = Date.now();
        writeJSON(ACT_KEY, a);
        var u = readJSON(UNREAD_KEY, {});
        u[chatId] = (parseInt(u[chatId] || 0, 10) || 0) + 1;
        writeJSON(UNREAD_KEY, u);
        // 让聊天列表/通知栏立刻刷新，不用等重新打开页面。
        try { window.postMessage({ type: 'nanoUnreadUpdated', chatId: String(chatId) }, '*'); } catch (e) {}
    }
    // 通知已经加载好的聊天内页：本角色刚有 pending 落地，立刻补进聊天。
    // 不依赖聊天页是否可见；只有 chatId 匹配的那一页会处理，避免串会话。
    function notifyChatPending(chatId) {
        try {
            var attempts = 0;
            var send = function () {
                attempts++;
                try {
                    ['chatInnerFrame', 'chatInnerFrame2', 'chatInnerFrame3'].forEach(function (id) {
                        var f = document.getElementById(id);
                        if (!f || !f.contentWindow) return;
                        try { f.contentWindow.postMessage({ type: 'nanoAutoPending', chatId: String(chatId) }, '*'); } catch (e) {}
                    });
                } catch (e) {}
                // 刚点通知时聊天内页可能还没加载完，前几次 postMessage 会丢；
                // 多补几次，等它初始化好后自己从 localStorage 取走。
                if (attempts < 6) setTimeout(send, 600 * attempts);
            };
            send();
        } catch (e) {}
    }
    function markRead(chatId) {
        if (!chatId) return;
        var u = readJSON(UNREAD_KEY, {});
        if (u[chatId]) { delete u[chatId]; writeJSON(UNREAD_KEY, u); }
    }
    // 只接收本设备实际存在的角色；已被删除/不属于当前设备的长按消息直接丢弃并 ack
    function existingCharIds() {
        return new Promise(function (resolve) {
            try {
                var req = indexedDB.open('nano_characters_db', 1);
                req.onupgradeneeded = function (e) {
                    var db = e.target.result;
                    if (!db.objectStoreNames.contains('characters')) db.createObjectStore('characters', { keyPath: 'id' });
                };
                req.onsuccess = function () {
                    try {
                        var db = req.result;
                        if (!db.objectStoreNames.contains('characters')) { try { db.close(); } catch (e) {} resolve(null); return; }
                        var rq = db.transaction('characters', 'readonly').objectStore('characters').getAll();
                        rq.onsuccess = function () {
                            var ids = {}, mask = currentMaskId();
                            (rq.result || []).forEach(function (c) {
                                if (!c || !c.id) return;
                                if (mask !== 'default' && c.bindUser && String(c.bindUser) !== String(mask)) return;
                                ids[String(c.id)] = 1;
                            });
                            try { db.close(); } catch (e) {}
                            resolve(ids);
                        };
                        rq.onerror = function () { try { db.close(); } catch (e) {} resolve(null); };
                    } catch (e) { resolve(null); }
                };
                req.onerror = function () { resolve(null); };
            } catch (e) { resolve(null); }
        });
    }

    function putMoment(post) {
        return new Promise(function (resolve) {
            if (!post || !post.id) { resolve(false); return; }
            // 服务端可能用 default / 旧面具 id 生成，这里强制改成当前面具，
            // 否则 moments.js 的 normalizeMaskScoped 会把它过滤掉（通知有、朋友圈没有）。
            post.maskId = currentMaskId();
            var localOk = false;
            // 先写 localStorage 兜底
            try {
                var arr = readJSON('nano_moments_data', []);
                if (!Array.isArray(arr)) arr = [];
                if (!arr.some(function (x) { return x && x.id === post.id; })) arr.unshift(post);
                localOk = writeJSON('nano_moments_data', arr.slice(0, 500));
            } catch (e) {}
            try {
                var req = indexedDB.open('NanoMomentsDB', 1);
                req.onupgradeneeded = function (e) {
                    var d = e.target.result;
                    if (!d.objectStoreNames.contains('moments')) d.createObjectStore('moments', { keyPath: 'id' });
                };
                req.onsuccess = function () {
                    try {
                        var d = req.result;
                        var tx = d.transaction('moments', 'readwrite');
                        tx.objectStore('moments').put(post);
                        tx.oncomplete = function () { try { d.close(); } catch (e) {} resolve(true); };
                        tx.onerror = function () { try { d.close(); } catch (e) {} resolve(localOk); };
                    } catch (e) { resolve(localOk); }
                };
                req.onerror = function () { resolve(localOk); };
            } catch (e) { resolve(localOk); }
        });
    }

    // 前台到点补拉：服务端返回 nextMsgAt / nextMomentAt 后，在到点 + 8 秒（给 cron 留时间）
    // 主动 pull 一次。这样即使 Web Push 系统通知被拦掉，只要 App 开着也能看到消息。
    function fireDue() {
        try { if (dueTimer) { clearTimeout(dueTimer); dueTimer = null; } } catch (e) {}
        if (!dueAt) return;
        var left = dueAt - Date.now();
        if (left > 500) {
            dueTimer = setTimeout(fireDue, left);
            return;
        }
        dueAt = 0;
        // 挂了保活时声音还在后台走，页面仍然活着：后台也要主动补拉，
        // 否则 Web Push 被系统/浏览器拦掉时就什么通知都收不到。
        // 如果页面真的被系统挂起，这个定时器不会跑，仍由服务端 Web Push 兜底。
        pull(true);
    }

    function armDue(delay) {
        try { if (dueTimer) { clearTimeout(dueTimer); dueTimer = null; } } catch (e) {}
        dueAt = Date.now() + Math.max(100, delay);
        dueTimer = setTimeout(fireDue, Math.max(100, delay));
    }

    function scheduleDuePull(info) {
        try { if (dueTimer) { clearTimeout(dueTimer); dueTimer = null; } } catch (e) {}
        var at = 0;
        try {
            var msgAt = Number(info && info.nextMsgAt) || 0;
            var mAt = Number(info && info.nextMomentAt) || 0;
            if (msgAt && mAt) at = Math.min(msgAt, mAt);
            else at = msgAt || mAt || 0;
        } catch (e) { at = 0; }
        if (!at) { dueAt = 0; return; }
        var now = Date.now();
        var delay = at - now + 8000;
        if (at <= now) {
            // 已过点（cron 还没跑到 / 上次生成失败正在重试）：最多每分钟补拉一次，
            // 连续 12 分钟仍没变化就停下，等下次回前台 / 服务端更新排期再继续。
            dueOverdueTries += 1;
            if (dueOverdueTries > 12) { dueAt = 0; return; }
            // 刚过点用更短间隔（20 秒）多补拉几次：服务端自愈生成通常十几秒就完成，
            // 用户不用干等一分钟。之后退回 60 秒。
            delay = dueOverdueTries <= 3 ? 20000 : 60000;
        } else {
            dueOverdueTries = 0;
            if (delay < 8000) delay = 8000;
        }
        // 超过 12 小时的排期没必要用 setTimeout 占着（页面早就切走/重建了）。
        if (delay > 12 * 3600 * 1000) { dueAt = 0; return; }
        armDue(delay);
    }

    function pushUserDisabled() {
        try { return localStorage.getItem('nano_push_user_disabled') === '1'; } catch (e) { return false; }
    }

    async function pull(force) {
        if (busy) return;
        // 用户手动关闭 Web Push 后：不再从服务端拉待推送消息/弹本地通知，
        // 避免「关了 Web Push 还能收到推送」（服务端旧 pending 被前台补拉出来）。
        if (pushUserDisabled()) return;
        var uid = currentUserId();
        if (!uid) return;
        if (!force && Date.now() - lastPull < 60000) return;
        busy = true;
        lastPull = Date.now();
        var messages = [], moments = [];
        try {
            var url = baseUrl() + '/auto/pending?userId=' + enc(uid) + '&deviceId=' + enc(autoDeviceId()) + '&appId=' + enc(appId()) + '&token=' + enc(token());
            var resp = await fetch(url, {
                cache: 'no-store',
                headers: { 'X-Push-Token': pushToken(), 'X-Peek-Token': peekToken() }
            });
            if (!resp.ok) return;
            var data = await resp.json().catch(function () { return {}; });
            messages = Array.isArray(data.messages) ? data.messages : [];
            moments = Array.isArray(data.moments) ? data.moments : [];
            // 服务端排期：在前台时到点主动补拉一次。系统推送被厂商/浏览器拦截、
            // 或 cron 比界面显示的「下次」晚几秒时，也不会出现「到点了却没有消息」。
            scheduleDuePull(data);
        } catch (e) {
            // 拉取失败（弱网/服务端抖动）：已挂保活时稍后再补拉一次，别让后台排期就此断掉。
            if (force && !dueAt) {
                dueOverdueTries += 1;
                if (dueOverdueTries <= 12) armDue(60000);
            }
            return;
        }
        finally { busy = false; }

        var charIds = await existingCharIds();
        // 只有「真正写进本地 / 真正插进当前聊天」的条目才 ack。
        // 之前无条件 ack 全部，任何一步失败都会出现「通知有、点进去没有」的假消息。
        var handledMsgIds = [], handledMomentIds = [], liveIds = [];

        // ===== 主动消息 =====
        if (messages.length) {
            var store = readJSON(PENDING_MSGS, {});
            if (!store || typeof store !== 'object') store = {};
            var openChat = currentOpenChat();
            var canLive = !!(openChat && window.__nanoShell && window.__nanoShell.postToChat && chatReadyFor(openChat));
            var newPending = [];
            var seenIds = readJSON(SEEN_MSG_IDS, []);
            if (!Array.isArray(seenIds)) seenIds = [];
            var addSeen = [];
            messages.forEach(function (m) {
                if (!m || !m.id || !m.chatId) { if (m && m.id) handledMsgIds.push(m.id); return; }
                if (charIds && !charIds[String(m.chatId)]) { handledMsgIds.push(m.id); return; }
                // 进入线下的角色：线上不再收主动消息（丢弃并 ack，避免退出线下后集体补发）。
                if (isChatOffline(String(m.chatId))) { handledMsgIds.push(m.id); return; }
                // 这个角色已经关闭主动消息：丢弃并 ack，避免关掉后还继续收到旧 pending。
                if (!autoMsgOn(m.chatId)) { handledMsgIds.push(m.id); return; }
                var wasSeen = seenIds.indexOf(m.id) >= 0;
                var bubbles = Array.isArray(m.bubbles) ? m.bubbles.slice() : [];
                if (!bubbles.length && m.text) bubbles = [m.text];
                bubbles = splitBubbles(bubbles);
                if (!bubbles.length) { handledMsgIds.push(m.id); return; }   // 空内容直接丢弃，避免反复推
                try {
                    if (window.NanoPrompts && NanoPrompts.scrubReply) {
                        bubbles = bubbles.map(function (b) { return NanoPrompts.scrubReply(b, ''); });
                    }
                } catch (e) {}
                try {
                    if (m.avatar && window.__nanoUpdateNotifyAvatar) {
                        window.__nanoUpdateNotifyAvatar('chat:' + String(m.chatId), m.avatar);
                    }
                } catch (e) {}
                if (canLive && String(openChat) === String(m.chatId)) {
                    if (deliverLive(String(m.chatId), m, bubbles)) {
                        markRead(String(m.chatId));
                        handledMsgIds.push(m.id);
                        liveIds.push(m.id);
                        if (!wasSeen) addSeen.push(m.id);
                        return;
                    }
                }
                var list = Array.isArray(store[m.chatId]) ? store[m.chatId] : [];
                if (!list.some(function (x) { return x && x.id === m.id; })) {
                    list.push({
                        id: m.id, name: m.name || '', bubbles: bubbles,
                        heart: m.heart || null, think: String(m.think || ''),
                        ts: m.ts || Date.now()
                    });
                    store[m.chatId] = list;
                    bumpUnread(String(m.chatId));
                    // 同一个 id 只弹一次：即使 ack 失败、服务端反复返回旧 pending，
                    // 也不会每次打开 App 都弹同一条通知。
                    if (!wasSeen) {
                        newPending.push({ chatId: String(m.chatId), m: m, bubbles: bubbles });
                        addSeen.push(m.id);
                    }
                }
                handledMsgIds.push(m.id);
            });
            if (!writeJSON(PENDING_MSGS, store)) {
                // localStorage 写失败：只保留已经真正插进聊天的条目，服务端 pending 留到下次重试。
                // 也不弹「假通知」：没有真正落到本地/聊天的消息，绝不让用户看到通知却找不到内容。
                handledMsgIds = handledMsgIds.filter(function (id) { return liveIds.indexOf(id) >= 0; });
                newPending = [];
                addSeen = addSeen.filter(function (id) { return liveIds.indexOf(id) >= 0; });
            }
            if (addSeen.length) {
                try {
                    var merged = seenIds.concat(addSeen);
                    writeJSON(SEEN_MSG_IDS, merged.slice(-800));
                } catch (e) {}
            }
            // 只有成功落地到本地后，才弹通知并通知已打开的聊天内页立即补进来。
            newPending.forEach(function (item) {
                try {
                    if (window.NanoNotify && NanoNotify.notify) {
                        NanoNotify.notify(item.m.name || 'TA', item.bubbles[0] || '你有一条新消息', {
                            channel: 'chat', target: 'chat:' + item.chatId,
                            avatar: item.m.avatar || '', name: item.m.name || 'TA', force: true
                        });
                    }
                } catch (e) {}
                notifyChatPending(item.chatId);
            });
        }

        // ===== 朋友圈 =====
        if (moments.length) {
            for (var i = 0; i < moments.length; i++) {
                var ok = await putMoment(moments[i]);
                if (ok) handledMomentIds.push(moments[i].id);
            }
            try {
                if (moments[0] && moments[0].avatar && window.__nanoUpdateNotifyAvatar) {
                    window.__nanoUpdateNotifyAvatar('moments', moments[0].avatar);
                }
            } catch (e) {}
            if (handledMomentIds.length) {
                try {
                    var mf = document.getElementById('momentsFrame');
                    if (mf && mf.contentWindow) mf.contentWindow.postMessage({ type: 'momentsDataUpdated' }, '*');
                } catch (e) {}
                try { window.postMessage({ type: 'nanoUnreadUpdated' }, '*'); } catch (e) {}
                try {
                    if (window.NanoNotify && NanoNotify.notify) {
                        NanoNotify.notify('朋友圈', (moments[0] && moments[0].author ? (moments[0].author + ' 发了新动态') : '朋友圈有新动态'), {
                            channel: 'moment', target: 'moments', force: true
                        });
                    }
                } catch (e) {}
            }
        }

        // 只从服务端删除已经落地的条目；失败的留到下次重试
        if (handledMsgIds.length || handledMomentIds.length) {
            try {
                await fetch(baseUrl() + '/auto/ack', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Push-Token': pushToken(),
                        'X-Peek-Token': peekToken()
                    },
                    body: JSON.stringify({ token: token(), userId: uid, deviceId: autoDeviceId(), appId: appId(), messageIds: handledMsgIds, momentIds: handledMomentIds })
                });
            } catch (e) {}
        }
    }

    // 通话中：本地标记 + 同步给 Worker，避免角色在电话里还发“睡了吗”
    function setCallState(chatId, active) {
        if (!chatId) return;
        try {
            if (active) localStorage.setItem('nano_call_active_' + chatId, String(Date.now()));
            else localStorage.removeItem('nano_call_active_' + chatId);
        } catch (e) {}
        var uid = currentUserId();
        if (!uid) return;
        fetch(baseUrl() + '/auto/call', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Push-Token': pushToken(),
                'X-Peek-Token': peekToken()
            },
            body: JSON.stringify({ token: token(), userId: uid, deviceId: autoDeviceId(), appId: appId(), chatId: String(chatId), active: !!active })
        }).catch(function () {});
    }

    // 读取当前主 API（IndexedDB 优先，localStorage 兜底）。
    // 窥屏/主动消息必须用它实时同步，绝不能内置或固定某个模型名。
    function readApiConfig() {
        return new Promise(function (resolve) {
            var fallback = readJSON('nano_api_config', null);
            try {
                if (!('indexedDB' in window)) { resolve(fallback); return; }
                var req = indexedDB.open('nano_api_db', 2);
                req.onupgradeneeded = function (e) {
                    try {
                        var db = e.target.result;
                        if (!db.objectStoreNames.contains('api_data')) db.createObjectStore('api_data', { keyPath: 'key' });
                        if (!db.objectStoreNames.contains('emoji_data')) db.createObjectStore('emoji_data', { keyPath: 'key' });
                    } catch (err) {}
                };
                req.onerror = function () { resolve(fallback); };
                req.onsuccess = function () {
                    try {
                        var db = req.result;
                        if (!db.objectStoreNames.contains('api_data')) { try { db.close(); } catch (e) {} resolve(fallback); return; }
                        var g = db.transaction('api_data', 'readonly').objectStore('api_data').get('nano_api_config');
                        g.onsuccess = function () {
                            try { db.close(); } catch (e) {}
                            resolve((g.result && (g.result.value || g.result)) || fallback);
                        };
                        g.onerror = function () { try { db.close(); } catch (e) {} resolve(fallback); };
                    } catch (e) { resolve(fallback); }
                };
            } catch (e) { resolve(fallback); }
        });
    }

    var lastPeekApiSync = 0;
    function syncPeekApi(force) {
        var now = Date.now();
        if (!force && now - lastPeekApiSync < 15000) return Promise.resolve(false);
        if (force && now - lastPeekApiSync < 3000) return Promise.resolve(false);
        lastPeekApiSync = now;
        return readApiConfig().then(function (cfg) {
            if (!cfg || !cfg.mainUrl || !cfg.mainKey || !cfg.mainModel) return false;
            var tk = peekToken();
            var chatId = '';
            try { chatId = localStorage.getItem('nano_peek_chat') || ''; } catch (e) {}
            return fetch(baseUrl() + '/peek/api', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Peek-Token': tk },
                body: JSON.stringify({
                    token: tk,
                    appId: appId(),
                    deviceId: autoDeviceId(),
                    userId: autoUserId(),
                    chatId: chatId || 'latest',
                    api: { url: cfg.mainUrl, key: cfg.mainKey, model: cfg.mainModel }
                })
            }).then(function (r) { return !!(r && r.ok); }).catch(function () { return false; });
        }).catch(function () { return false; });
    }

    window.addEventListener('message', function (e) {
        var d = e && e.data;
        if (!d) return;
        if (d.type === 'nanoCallState') { setCallState(d.chatId || '', !!d.active); return; }
        // API 页保存后立刻把当前主 API 同步给 Worker，窥屏下一次请求就用新模型。
        if (d.type === 'nanoApiConfigChanged') { syncPeekApi(true); return; }
    });

    window.AutoPushBridge = { pull: pull, setCallState: setCallState, appId: appId, syncPeekApi: syncPeekApi };

    // App 启动 / 回前台 / 点通知打开时都补拉一次
    setTimeout(function () { pull(true); }, 3000);
    setTimeout(function () { syncPeekApi(true); }, 1800);
    document.addEventListener('visibilitychange', function () {
        if (!document.hidden) {
            dueOverdueTries = 0;
            setTimeout(function () { pull(true); }, 1200);
            syncPeekApi(false);
        }
    });
    window.addEventListener('focus', function () { pull(); });
    // 音频保活心跳：后台 setInterval 被降权/冻结时，音频 timeupdate 仍每 2 秒触发一次。
    // 到点就靠心跳补拉 pending 并落地，这样后台也能弹系统通知，不只依赖 Web Push。
    window.addEventListener('systemHeartbeat', function () {
        if (!dueAt) return;
        if (Date.now() + 800 < dueAt) return;
        if (busy) return;
        fireDue();
    });
})();
