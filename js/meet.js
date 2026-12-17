/* meet.js — Meet 好友申请中心（微信号取自人设 Mask） */
(function () {
    'use strict';
    var $ = function (id) { return document.getElementById(id); };
    var NF = window.NanoFriend;

    function toast(msg) {
        var el = $('ktToast');
        if (!el) return;
        el.textContent = msg;
        el.classList.add('show');
        clearTimeout(el.__t);
        el.__t = setTimeout(function () { el.classList.remove('show'); }, 1700);
    }

    var SRC_LABEL = { alt: '小号试探', groupnpc: '群聊好友', ins: 'Instagram', halo: 'Halo', qa: 'Q&A', stranger: '附近的人', moments: '朋友圈', other: '好友申请' };

    function openChat(id, name, avatar, aliasId) {
        try {
            if (window.parent !== window) window.parent.postMessage({ type: 'openChat', chatId: id, chatName: name || '', chatAvatar: avatar || '', aliasId: aliasId || '' }, '*');
            else location.href = 'chat_inner.html?v=20261217d&chat=' + encodeURIComponent(id) + '&name=' + encodeURIComponent(name || '') + (aliasId ? ('&alias=' + encodeURIComponent(aliasId)) : '');
        } catch (e) {}
    }

    function acceptRequest(r) {
        if (!r) return;
        if (r.unblockCharId) {
            unblockChar(r.unblockCharId);
            NF.setStatus(r.id, 'accepted');
            var hist = Array.isArray(r.chat) ? r.chat.filter(function (m) { return m && m.who !== 'sys' && String(m.text || '').trim(); }) : [];
            var inject = [{ type: 'left', text: r.setting || '在吗？' }];
            hist.forEach(function (m) { inject.push({ type: m.who === 'user' ? 'right' : 'left', text: String(m.text) }); });
            queueChatInject(r.unblockCharId, inject);
            if (typeof toast === 'function') toast('已同意「' + (r.name || '') + '」');
            renderList();
            return Promise.resolve(null);
        }
        return NF.accept(r.id).then(function (c) {
            toast(c ? ('已添加「' + (r.name || '') + '」') : '添加失败');
            renderList();
            return c;
        });
    }

    function renderWechat() {
        var el = $('ktWechat');
        if (!el) return;
        var wx = NF ? NF.wechat() : '';
        if (wx) { el.textContent = wx; el.classList.remove('empty'); }
        else { el.textContent = '未设置'; el.classList.add('empty'); }
    }

    function renderList() {
        var box = $('ktList');
        if (!box || !NF) return;
        var list = NF.list();
        var count = $('ktCount');
        if (count) count.textContent = String(list.length);
        box.innerHTML = '';
        if (!list.length) {
            var empty = document.createElement('div');
            empty.className = 'kt-empty';
            empty.textContent = '暂时没有新的好友申请';
            box.appendChild(empty);
            return;
        }
        list.forEach(function (r) {
            var row = document.createElement('div');
            row.className = 'kt-req';

            var av = document.createElement('div');
            av.className = 'kt-req-avatar';
            if (r.avatar) {
                var img = document.createElement('img');
                img.src = r.avatar; img.alt = '';
                av.appendChild(img);
            } else {
                av.textContent = String(r.name || '?').charAt(0);
            }
            row.appendChild(av);

            var main = document.createElement('div');
            main.className = 'kt-req-main';
            var nm = document.createElement('div');
            nm.className = 'kt-req-name';
            nm.textContent = r.name || '陌生人';
            var src = document.createElement('div');
            src.className = 'kt-req-src';
            src.textContent = '来自 ' + (SRC_LABEL[r.source] || '好友申请') + (r.requestNote ? (' · ' + r.requestNote) : '');
            main.appendChild(nm);
            main.appendChild(src);
            if (r.setting) {
                var note = document.createElement('div');
                note.className = 'kt-req-note';
                note.textContent = String(r.setting).replace(/\n+/g, ' ');
                main.appendChild(note);
            }
            // 验证消息单独作为一行入口（不跟同意/拒绝挤成三个按钮），点整条申请也能进入
            var msgCount = Array.isArray(r.chat) ? r.chat.filter(function (m) { return m && m.who !== 'sys' && String(m.text || '').trim(); }).length : 0;
            var msgEntry = document.createElement('div');
            msgEntry.className = 'kt-req-msg-entry';
            msgEntry.textContent = msgCount ? ('验证消息 · ' + msgCount + ' 条 · 点击查看 / 继续聊') : '发验证消息 / 先聊聊';
            msgEntry.addEventListener('click', function (e) { e.stopPropagation(); openVerifyChat(r); });
            main.appendChild(msgEntry);
            row.appendChild(main);
            row.addEventListener('click', function (e) {
                if (e.target && e.target.closest && e.target.closest('.kt-req-actions')) return;
                openVerifyChat(r);
            });

            var acts = document.createElement('div');
            acts.className = 'kt-req-actions';
            var ok = document.createElement('button');
            ok.className = 'kt-accept'; ok.textContent = '同意';
            var no = document.createElement('button');
            no.className = 'kt-reject'; no.textContent = '拒绝';
            ok.addEventListener('click', function (e) {
                e.stopPropagation();
                ok.disabled = true; ok.textContent = '…';
                // 被拉黑的角色主动加回：同意 = 解除拉黑 + 把 TA 那句招呼放进私聊，而不是新建一个角色
                acceptRequest(r);
            });
            no.addEventListener('click', function (e) {
                e.stopPropagation();
                NF.reject(r.id);
                toast('已拒绝');
                renderList();
            });
            acts.appendChild(ok);
            acts.appendChild(no);
            row.appendChild(acts);

            box.appendChild(row);
        });
    }

    var back = $('ktBack');
    if (back) {
        back.addEventListener('click', function () {
            if (window.parent !== window) window.parent.postMessage({ type: 'nanoCloseOverlay' }, '*');
            else if (history.length > 1) history.back();
            else location.href = 'chat.html';
        });
    }

    var edit = $('ktEditWechat');
    if (edit) {
        edit.addEventListener('click', function () {
            if (window.parent !== window) {
                window.parent.postMessage({ type: 'openFullscreen', url: 'mask.html', title: 'Mask', showBack: true }, '*');
            } else {
                location.href = 'mask.html';
            }
        });
    }

    // ============================================================
    // 搜索微信号 → 重新加回好友 / 角色主动加回
    // ============================================================
    function defaultWechat(id) {
        var h = 0, s = String(id || '');
        for (var i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) >>> 0; }
        return 'wxid_' + h.toString(36);
    }
    function charWechat(c) { return (c && c.wechat) || defaultWechat(c && c.id); }
    function openCharDB() {
        return new Promise(function (resolve) {
            try {
                var req = indexedDB.open('nano_characters_db', 1);
                req.onupgradeneeded = function (e) { try { var d = e.target.result; if (!d.objectStoreNames.contains('characters')) d.createObjectStore('characters', { keyPath: 'id' }); } catch (err) {} };
                req.onsuccess = function (e) { resolve(e.target.result); };
                req.onerror = function () { resolve(null); };
            } catch (e) { resolve(null); }
        });
    }
    function allChars() {
        return openCharDB().then(function (db) {
            return new Promise(function (resolve) {
                if (!db) { resolve([]); return; }
                try {
                    var r = db.transaction('characters', 'readonly').objectStore('characters').getAll();
                    r.onsuccess = function () { resolve(r.result || []); try { db.close(); } catch (e) {} };
                    r.onerror = function () { resolve([]); try { db.close(); } catch (e) {} };
                } catch (e) { resolve([]); try { db.close(); } catch (e2) {} }
            });
        });
    }

    var charCache = [];
    allChars().then(function (list) {
        charCache = list || [];
        // 打开 Meet 时就让“被拉黑的角色”主动来加回（角色一定会出现，话由 API 生成）
        try { surfaceBlockedReadds(); } catch (e) {}
    });

    var searchEl = $('ktSearch');
    var resultsEl = $('ktSearchResults');

    function renderSearch() {
        if (!searchEl || !resultsEl) return;
        var kw = (searchEl.value || '').trim().toLowerCase();
        resultsEl.innerHTML = '';
        if (!kw) return;
        var hits = charCache.filter(function (c) {
            if (!c) return false;
            return String(c.name || '').toLowerCase().indexOf(kw) >= 0 || charWechat(c).toLowerCase().indexOf(kw) >= 0;
        }).slice(0, 8);
        if (!hits.length) {
            var empty = document.createElement('div');
            empty.className = 'kt-empty';
            empty.textContent = '没有找到这个微信号对应的好友';
            resultsEl.appendChild(empty);
            return;
        }
        hits.forEach(function (c) {
            var row = document.createElement('div');
            row.className = 'kt-search-item';
            var av = document.createElement('div');
            av.className = 'kt-req-avatar';
            if (c.avatar) { var im = document.createElement('img'); im.src = c.avatar; im.alt = ''; av.appendChild(im); }
            else { av.textContent = String(c.name || '?').charAt(0); }
            row.appendChild(av);
            var main = document.createElement('div');
            main.className = 'kt-si-main';
            var nm = document.createElement('div');
            nm.className = 'kt-si-name'; nm.textContent = c.name || '好友';
            var wx = document.createElement('div');
            wx.className = 'kt-si-wx'; wx.textContent = '微信号：' + charWechat(c);
            main.appendChild(nm); main.appendChild(wx);
            row.appendChild(main);
            var btn = document.createElement('button');
            btn.className = 'kt-accept';
            var activeAlt = getActiveAlt();
            btn.textContent = activeAlt ? '用小号加' : '添加';
            btn.addEventListener('click', function () { openGreet(c, getActiveAlt()); });
            row.appendChild(btn);
            resultsEl.appendChild(row);
        });
    }
    if (searchEl) searchEl.addEventListener('input', renderSearch);

    // ---------- 打招呼栏（可对话 / 可重复添加） ----------
    var modal = $('ktModal');
    var modalTitle = $('ktModalTitle');
    var modalSub = $('ktModalSub');
    var modalInput = $('ktModalInput');
    var modalOk = $('ktModalOk');
    var modalCancel = $('ktModalCancel');
    var modalExtra = $('ktModalExtra');
    var chatListEl = $('ktChatList');
    var modalMode = 'chat';
    var modalChat = { char: null, req: null, msgs: [], okToChat: false };

    function hideModalExtra() { if (modalExtra) modalExtra.style.display = 'none'; }
    function showModalExtra(text) {
        if (!modalExtra) return;
        modalExtra.textContent = text || '同意并添加';
        modalExtra.style.display = 'block';
        modalExtra.disabled = false;
    }

    function renderChatMsgs() {
        if (!chatListEl) return;
        chatListEl.innerHTML = '';
        modalChat.msgs.forEach(function (m) {
            var d = document.createElement('div');
            d.className = 'kt-chat-msg ' + (m.who === 'user' ? 'me' : (m.who === 'sys' ? 'sys' : 'ta'));
            d.textContent = m.text;
            chatListEl.appendChild(d);
        });
        chatListEl.scrollTop = chatListEl.scrollHeight;
    }
    function openGreet(c, alias) {
        if (!modal) return;
        modalMode = 'chat';
        modalChat = { char: c, req: null, msgs: [], okToChat: false, alias: alias || null };
        if (alias) {
            modalTitle.textContent = '用小号「' + (alias.name || '小号') + '」加「' + (c.name || '好友') + '」';
            modalSub.textContent = '小号是当前人设的马甲，角色不知道是你；通过后用小号身份聊天，记忆仍写入角色记忆库。';
        } else {
            modalTitle.textContent = '加「' + (c.name || '好友') + '」为好友';
            modalSub.textContent = '发一句打招呼的话，TA 会看到；点右上角刷新查看 TA 的回复。';
        }
        if (chatListEl) chatListEl.classList.add('show');
        hideModalExtra();
        renderChatMsgs();
        modalInput.style.display = 'block';
        modalInput.value = '';
        modalOk.textContent = '发送';
        modalOk.style.display = 'block';
        modalOk.disabled = false;
        modal.classList.add('open');
        setTimeout(function () { try { modalInput.focus(); } catch (e) {} }, 60);
    }
    function openVerifyChat(r) {
        if (!modal || !r) return;
        var req = NF.get ? (NF.get(r.id) || r) : r;
        modalMode = 'verify';
        var msgs = Array.isArray(req.chat) ? req.chat.slice() : [];
        if (!msgs.length && req.requestNote) {
            msgs.push({ who: 'ta', text: req.requestNote });
            try { NF.setChat(req.id, msgs); } catch (e) {}
        }
        modalChat = { char: null, req: req, msgs: msgs, okToChat: false };
        modalTitle.textContent = '验证消息 · ' + (req.name || '陌生人');
        modalSub.innerHTML = '还没通过好友也能先聊；可以先发多条再点「回复 TA」。<a href="#" id="ktVerifyAcceptLink" style="color:#1f1f1f;font-weight:700;margin-left:6px;text-decoration:underline">同意并添加</a>';
        var accLink = modalSub.querySelector('#ktVerifyAcceptLink');
        if (accLink) {
            accLink.onclick = function (e) {
                e.preventDefault();
                var target = modalChat.req;
                if (!target) return;
                accLink.textContent = '添加中…';
                acceptRequest(target).then(function () {
                    modal.classList.remove('open');
                    hideModalExtra();
                    renderList();
                }).catch(function () { accLink.textContent = '同意并添加'; });
            };
        }
        if (chatListEl) chatListEl.classList.add('show');
        renderChatMsgs();
        modalInput.style.display = 'block';
        modalInput.value = '';
        modalOk.textContent = '发送';
        modalOk.style.display = 'block';
        modalOk.disabled = false;
        showModalExtra('回复 TA');
        if (modalExtra) {
            modalExtra.onclick = function () {
                var target = modalChat.req;
                if (!target) return;
                var msgsNow = (modalChat.msgs || []).slice();
                var hasPending = false;
                for (var i = msgsNow.length - 1; i >= 0; i--) {
                    if (!msgsNow[i] || msgsNow[i].who === 'sys') continue;
                    if (msgsNow[i].who === 'ta') break;
                    if (msgsNow[i].who === 'user') { hasPending = true; break; }
                }
                if (!hasPending) { toast('先发一条消息再让 TA 回复'); return; }
                modalExtra.disabled = true; modalExtra.textContent = '回复中…';
                replyVerify(target).then(function (res) {
                    modalExtra.disabled = false; modalExtra.textContent = '回复 TA';
                    var list = (res && Array.isArray(res.msgs)) ? res.msgs : [];
                    if (!list.length) {
                        var errMsg = { who: (res && res.action === 'error') ? 'sys' : 'ta', text: (res && res.say) || '嗯？', ts: Date.now() };
                        modalChat.msgs.push(errMsg);
                        try { NF.appendChat(target.id, errMsg); } catch (e) {}
                        renderChatMsgs();
                        return;
                    }
                    list.forEach(function (txt, idx) {
                        var rmsg = { who: 'ta', text: txt, ts: Date.now() + idx };
                        modalChat.msgs.push(rmsg);
                        try { NF.appendChat(target.id, rmsg); } catch (e) {}
                    });
                    renderChatMsgs();
                }).catch(function () {
                    modalExtra.disabled = false; modalExtra.textContent = '回复 TA';
                    var emsg = { who: 'sys', text: '网络暂时不通，稍后再试。', ts: Date.now() };
                    modalChat.msgs.push(emsg);
                    renderChatMsgs();
                });
            };
        }
        modal.classList.add('open');
        setTimeout(function () { try { modalInput.focus(); } catch (e) {} }, 60);
    }
    function openResult(title, sub, okText) {
        if (!modal) return;
        modalMode = 'result';
        modalTitle.textContent = title || '';
        modalSub.textContent = sub || '';
        if (chatListEl) chatListEl.classList.remove('show');
        modalInput.style.display = 'none';
        hideModalExtra();
        modalOk.textContent = okText || '知道了';
        modalOk.style.display = 'block';
        modalOk.disabled = false;
        modal.classList.add('open');
    }
    if (modal) {
        modalCancel.addEventListener('click', function () { modal.classList.remove('open'); });
        modal.addEventListener('click', function (e) { if (e.target === modal) modal.classList.remove('open'); });
        modalOk.addEventListener('click', function () {
            if (modalMode === 'verify') {
                var target = modalChat.req;
                var vtext = (modalInput.value || '').trim();
                if (!target || !vtext) return;
                // 只发送并记录消息，不自动调用 API；多条发送后由用户点「回复 TA」
                var vmsg = { who: 'user', text: vtext, ts: Date.now() };
                modalChat.msgs.push(vmsg);
                try { NF.appendChat(target.id, vmsg); } catch (e) {}
                renderChatMsgs();
                modalInput.value = '';
                modalInput.focus();
                return;
            }
            if (modalMode !== 'chat') { modal.classList.remove('open'); return; }
            if (modalChat.okToChat) { openChat(modalChat.char.id, modalChat.char.name, modalChat.char.avatar, modalChat.alias && modalChat.alias.id); modal.classList.remove('open'); return; }
            var text = (modalInput.value || '').trim();
            if (!text || !modalChat.char) return;
            var c = modalChat.char;
            var usingAlias = modalChat.alias || null;
            var senderLabel = usingAlias ? (usingAlias.name || '陌生人') : '用户';
            var prior = modalChat.msgs.filter(function (m) { return m.who !== 'sys'; }).map(function (m) {
                return (m.who === 'user' ? senderLabel : (c.name || 'TA')) + '：' + m.text;
            }).join('\n');
            modalChat.msgs.push({ who: 'user', text: text });
            renderChatMsgs();
            modalInput.value = '';
            modalOk.disabled = true;
            var oldLabel = modalOk.textContent; modalOk.textContent = '…';
            decideAdd(c, text, prior, usingAlias).then(function (res) {
                modalOk.disabled = false; modalOk.textContent = '发送';
                var replyList = (res && Array.isArray(res.msgs) && res.msgs.length) ? res.msgs : [String((res && res.say) || '').trim() || '嗯？'];
                if (res.action === 'accept') {
                    if (usingAlias) {
                        var injAlt = [{ type: 'right', text: text }];
                        replyList.forEach(function (m) { injAlt.push({ type: 'left', text: m }); });
                        queueChatInject(c.id, injAlt, usingAlias.id);
                        try { if (ALTS.recordThread) ALTS.recordThread(usingAlias.id, c); } catch (e) {}
                        try { if (ALTS.recordAltMet) ALTS.recordAltMet(usingAlias.id, c); } catch (e) {}
                        try { renderAltBar(); } catch (e) {}
                        replyList.forEach(function (m) { modalChat.msgs.push({ who: 'ta', text: m }); });
                        modalChat.msgs.push({ who: 'sys', text: '对方通过了小号的好友申请，将进入小号聊天（角色记忆仍会保留遇到过你的小号）。' });
                        modalChat.okToChat = true;
                        modalOk.textContent = '用小号去聊天';
                    } else {
                        unblockChar(c.id);
                        var injMain = [{ type: 'right', text: text }];
                        replyList.forEach(function (m) { injMain.push({ type: 'left', text: m }); });
                        queueChatInject(c.id, injMain);
                        replyList.forEach(function (m) { modalChat.msgs.push({ who: 'ta', text: m }); });
                        modalChat.msgs.push({ who: 'sys', text: '对方通过了你的好友申请，已加入私聊。' });
                        modalChat.okToChat = true;
                        modalOk.textContent = '去聊天';
                    }
                } else if (res.action === 'error') {
                    replyList.forEach(function (m) { modalChat.msgs.push({ who: 'sys', text: m }); });
                } else {
                    replyList.forEach(function (m) { modalChat.msgs.push({ who: 'ta', text: m }); });
                    modalChat.msgs.push({ who: 'sys', text: '对方拒绝了，你可以再说一句继续加 TA。' });
                }
                renderChatMsgs();
            }).catch(function () { modalOk.disabled = false; modalOk.textContent = '发送'; });
        });
    }

    // ---------- 待发送申请队列 ----------
    var OUT_KEY = 'nano_meet_outgoing';
    function readOut() { try { return JSON.parse(localStorage.getItem(OUT_KEY) || '[]') || []; } catch (e) { return []; } }
    function writeOut(a) { try { localStorage.setItem(OUT_KEY, JSON.stringify((a || []).slice(-100))); } catch (e) {} }
    function readReqs() { try { return JSON.parse(localStorage.getItem('nano_friend_requests') || '[]') || []; } catch (e) { return []; } }
    function sendAddRequest(c, greeting) {
        if (!c) return;
        var out = readOut();
        out.push({ id: 'out_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5), charId: c.id, name: c.name || '', avatar: c.avatar || '', wechat: charWechat(c), greeting: greeting, ts: Date.now(), status: 'pending' });
        writeOut(out);
    }

    // ---------- 与角色 API ----------
    function readApiConfig() {
        return new Promise(function (resolve) {
            try {
                var ls = localStorage.getItem('nano_api_config');
                if (ls) { try { resolve(JSON.parse(ls)); return; } catch (e) {} }
            } catch (e) {}
            try {
                var req = indexedDB.open('nano_api_db', 2);
                req.onupgradeneeded = function (e) { var db = e.target.result; if (!db.objectStoreNames.contains('api_data')) db.createObjectStore('api_data', { keyPath: 'key' }); };
                req.onsuccess = function (e) {
                    try {
                        var db = e.target.result;
                        var g = db.transaction('api_data', 'readonly').objectStore('api_data').get('nano_api_config');
                        g.onsuccess = function () { resolve(g.result ? g.result.value : null); try { db.close(); } catch (e2) {} };
                        g.onerror = function () { resolve(null); };
                    } catch (e) { resolve(null); }
                };
                req.onerror = function () { resolve(null); };
            } catch (e) { resolve(null); }
        });
    }
    // 手机端：把 localhost/127.0.0.1 自动改写成本机所在局域网地址（与线上/线下同一套逻辑）
    function resolveMeetHost(url) {
        var s = String(url || '').trim();
        try {
            var u = new URL(s);
            var h = u.hostname.replace(/^\[|\]$/g, '');
            if (h === 'localhost' || h === '127.0.0.1' || h === '::1') {
                u.hostname = location.hostname;
                s = u.toString();
            }
        } catch (e) {}
        return s;
    }
    function callApi(cfg, messages, maxTokens) {
        var base = resolveMeetHost(cfg.mainUrl).replace(/\/+$/, '');
        if (!/\/v1$/i.test(base)) base += '/v1';
        return fetch(base + '/chat/completions', {
            method: 'POST',
            headers: { 'Authorization': 'Bearer ' + String(cfg.mainKey || '').trim(), 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: cfg.mainModel, messages: messages, max_tokens: maxTokens || 200, temperature: 0.9, stream: false })
        }).then(function (r) { return r.json(); }).then(function (d) {
            return (d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content) || '';
        });
    }
    // 让角色决定是否通过好友申请 / 继续对话，并说一句话（一次 API 调用）
    function decideAdd(charRec, greeting, priorText, alias) {
        return readApiConfig().then(function (cfg) {
            if (!cfg || !cfg.mainUrl || !cfg.mainKey || !cfg.mainModel) return { action: 'error', say: '（还没有配置 API，TA 暂时没法回复）' };
            var persona = String((charRec && charRec.setting) || '').slice(0, 1200);
            var senderLine = '';
            if (alias) {
                var an = String(alias.name || '陌生人').slice(0, 24);
                var ag = String(alias.gender || '').slice(0, 10);
                var ap = String(alias.setting || '').slice(0, 600);
                senderLine = '现在有一个陌生人「' + an + '」' + (ag ? ('（性别：' + ag + '）') : '') + '通过搜索你的微信号「' + charWechat(charRec) + '」添加你为好友'
                    + (ap ? ('，对方的人设/简介：' + ap) : '') + '。你完全不认识TA，也不知道TA在现实中是谁、和任何你认识的人有什么关系；不要主动把TA和任何熟人联系起来。'
                    + 'TA 说：「' + String(greeting || '') + '」。\n';
            } else {
                senderLine = '有人通过微信号「' + charWechat(charRec) + '」加你好友 / 继续跟你说话，TA 说：「' + String(greeting || '') + '」。\n';
            }
            var sys = '你是「' + ((charRec && charRec.name) || '角色') + '」。' + (persona ? ('你的设定：' + persona + '\n') : '')
                + (priorText ? ('以下是你们刚才在好友申请里的对话：\n' + priorText + '\n') : '')
                + senderLine
                + '请完全严格遵循你的人设、身份、性格、当前情绪和对陌生人的戒备/好感来决定是否通过好友申请；不要因为是用户在测试就无脑通过，也不要为了拒绝而拒绝。'
                + '无论通过还是拒绝都要说话，像微信里真人回复一样，可以是 1~3 条短消息（每条独立气泡，别写旁白/动作/心理描写/编号）。'
                + '只输出 JSON：{"action":"accept 或 reject","messages":["第一条","第二条"]}（messages 可为 1~3 条；也支持单个 say 字符串）。';
            return callApi(cfg, [{ role: 'system', content: sys }, { role: 'user', content: '（处理这条好友申请 / 消息）' }], 320).then(function (t) {
                var m = String(t || '').match(/\{[\s\S]*\}/);
                var o = null; try { o = m ? JSON.parse(m[0]) : null; } catch (e) {}
                if (!o) return { action: 'reject', msgs: ['（对方没有回应）'], say: '（对方没有回应）' };
                var arr = [];
                if (Array.isArray(o.messages)) arr = o.messages;
                else if (Array.isArray(o.msgs)) arr = o.msgs;
                else if (typeof o.say === 'string' && o.say.trim()) arr = splitVerifyReply(o.say);
                arr = arr.map(function (x) { return String(x || '').trim().slice(0, 300); }).filter(Boolean).slice(0, 4);
                if (!arr.length) arr = ['（对方没有回应）'];
                return {
                    action: (String(o.action || '').toLowerCase().indexOf('accept') >= 0 || String(o.action) === '同意') ? 'accept' : 'reject',
                    msgs: arr,
                    say: arr.join('\n')
                };
            }).catch(function () { return { action: 'error', msgs: ['（网络暂时不通，稍后点刷新再试）'], say: '（网络暂时不通，稍后点刷新再试）' }; });
        });
    }

    // 验证消息里的聊天：用户可以先发多条，再手动点「回复 TA」调用一次 API；TA 也可以回复多条
    function splitVerifyReply(raw) {
        var s = String(raw || '').trim();
        if (!s) return [];
        var arr = [];
        try {
            var m = s.match(/\[[\s\S]*\]/);
            if (m) {
                var parsed = JSON.parse(m[0]);
                if (Array.isArray(parsed)) arr = parsed.map(function (x) { return typeof x === 'string' ? x : (x && (x.text || x.content)) || ''; });
            }
        } catch (e) {}
        if (!arr.length) {
            var body = s.replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/i, '');
            arr = body.split(/\r?\n+/).map(function (line) {
                return String(line || '').replace(/^\s*(?:[-*•]|\d+[.、)])\s*/, '').replace(/^["“]|["”]\s*$/g, '').trim();
            }).filter(Boolean);
        }
        arr = arr.map(function (x) { return String(x || '').trim().slice(0, 300); }).filter(Boolean).slice(0, 4);
        if (!arr.length) arr = [s.slice(0, 300)];
        return arr;
    }
    function replyVerify(req) {
        return readApiConfig().then(function (cfg) {
            if (!cfg || !cfg.mainUrl || !cfg.mainKey || !cfg.mainModel) {
                return { action: 'error', say: '（还没有配置 API，暂时没法回复你）' };
            }
            var name = String((req && req.name) || '陌生人');
            var persona = String((req && req.setting) || '').slice(0, 1200);
            var hist = (modalChat.req && String(modalChat.req.id) === String(req.id)) ? modalChat.msgs.slice(-20) : (Array.isArray(req.chat) ? req.chat.slice(-20) : []);
            var prior = hist.map(function (m) {
                if (!m || m.who === 'sys') return '';
                return (m.who === 'user' ? '对方（用户）' : '我') + '：' + String(m.text || '');
            }).filter(Boolean).join('\n');
            var sys = '你是「' + name + '」。' + (persona ? ('你的设定/人设：' + persona + '\n') : '')
                + '你在微信上通过「' + (NF.wechat() || '对方微信号') + '」添加了对方，现在对方在好友验证消息里跟你说话（还没正式通过好友）。\n'
                + (prior ? ('你们目前的对话：\n' + prior + '\n') : '')
                + '请完全以' + name + '本人的口吻、性格和当下心情，对对方刚才连续发来的消息自然回复。像真人在微信验证框里聊天：可以好奇、试探、热情或警惕，但不要暴露你是 AI，不要替对方说话，不要输出旁白或动作描写。\n'
                + '回复可以是 1~3 条短消息（每条像微信气泡一样短），只输出 JSON 数组，例如：["第一条","第二条"]；不要输出其他内容。';
            return callApi(cfg, [{ role: 'system', content: sys }, { role: 'user', content: '（请回复对方刚才的消息）' }], 320).then(function (t) {
                var msgs = splitVerifyReply(t);
                if (!msgs.length) return { action: 'ok', msgs: ['嗯？'] };
                return { action: 'ok', msgs: msgs };
            }).catch(function () { return { action: 'error', say: '（网络暂时不通，稍后再试）' }; });
        });
    }

    function currentMaskProfile() {
        try {
            var md = JSON.parse(localStorage.getItem('nano_mask_data') || localStorage.getItem('nano_home_data') || 'null');
            if (md && Array.isArray(md.masks)) {
                var cur = md.masks.find(function (x) { return x && String(x.id) === String(md.currentMaskId); }) || md.masks[0];
                if (cur) return cur;
            }
        } catch (e) {}
        return {};
    }

    // 刷新按钮：调用 API 生成 3~5 个陌生人加好友申请
    function generateStrangerRequests() {
        return readApiConfig().then(function (cfg) {
            if (!cfg || !cfg.mainUrl || !cfg.mainKey || !cfg.mainModel) return { added: 0, reason: 'noapi' };
            var pending = NF.list();
            if (pending.length >= 22) return { added: 0, reason: 'full' };
            var me = currentMaskProfile();
            var myName = String(me.name || me.nick || '用户');
            var myWx = String(me.wechat || NF.wechat() || '');
            var myBio = String(me.setting || me.bio || '').slice(0, 300);
            var existingNames = [];
            try { (NF.readAll() || []).forEach(function (r) { if (r && r.name && existingNames.indexOf(r.name) < 0) existingNames.push(r.name); }); } catch (e) {}
            try { (charCache || []).forEach(function (c) { if (c && c.name && existingNames.indexOf(c.name) < 0) existingNames.push(c.name); }); } catch (e) {}
            var sys = '你是社交软件 Meet 的陌生人行为模拟器。根据用户资料，生成 3~5 个真实感很强的陌生人，他们可能通过微信号搜索、附近的人、共同群聊、朋友转发名片或刷到社交平台而添加用户为好友。\n'
                + '要求：\n'
                + '1. 每个名字都要像真实自然的中文姓名或常用网名（不同风格），禁止使用「张三/李四/路人甲/陌生人/神秘人」等占位名；\n'
                + '2. 每个人的人设 setting 写 80~160 字：性别、年龄/职业或身份、性格、说话风格、和用户可能有什么交集、为什么想加用户；\n'
                + '3. requestNote 是 TA 添加好友时发来的一句自然验证消息（10~30字），符合人设和来源；\n'
                + '4. app 写来源场景，例如「附近的人」「共同群聊」「朋友推荐」「社交平台」「搜索微信号」；\n'
                + '5. 不要使用下面已有联系人的名字：' + (existingNames.slice(-40).join('、') || '无') + '；\n'
                + '6. 不要生成用户自己（' + myName + '），也不要生成重复的人；\n'
                + '只输出 JSON 数组，不要任何解释或代码块标记，格式：[{"name":"","gender":"男/女","setting":"","requestNote":"","app":""}]。';
            var usr = '用户资料：\n昵称：' + myName + (myWx ? ('\n微信号：' + myWx) : '') + (myBio ? ('\n简介：' + myBio) : '')
                + '\n请生成 3~5 个此刻来加用户的陌生人。';
            return callApi(cfg, [{ role: 'system', content: sys }, { role: 'user', content: usr }], 1400).then(function (t) {
                var out = String(t || '').trim();
                var arr = [];
                var m = out.match(/\[[\s\S]*\]/);
                if (m) { try { arr = JSON.parse(m[0]); } catch (e) { arr = []; } }
                if (!Array.isArray(arr) || !arr.length) {
                    var re = /\{[^{}]*\}/g, mm;
                    while ((mm = re.exec(out))) { try { arr.push(JSON.parse(mm[0])); } catch (e) {} }
                }
                if (!Array.isArray(arr)) arr = [];
                var added = 0;
                arr.slice(0, 6).forEach(function (o) {
                    if (!o || typeof o !== 'object') return;
                    var nm = String(o.name || '').trim().slice(0, 20);
                    if (!nm || nm === myName) return;
                    if (/^(张三|李四|王五|路人|陌生人|神秘人|未知|NPC)$/i.test(nm)) return;
                    if (existingNames.indexOf(nm) >= 0) return;
                    if (added >= 5) return;
                    var rec = NF.add({
                        name: nm,
                        gender: String(o.gender || o.sex || '').slice(0, 10),
                        setting: String(o.setting || o.persona || '').slice(0, 1800),
                        requestNote: String(o.requestNote || o.note || ('来自' + (o.app || '附近的人') + '的好友申请')).slice(0, 120),
                        app: String(o.app || '附近的人').slice(0, 30),
                        source: 'stranger',
                        language: '',
                        nationality: ''
                    });
                    if (rec) { added++; existingNames.push(nm); }
                });
                return { added: added };
            }).catch(function () { return { added: 0, reason: 'error' }; });
        });
    }

    function unblockChar(id) {
        try {
            localStorage.removeItem('chat_setting_blocked_' + id);
            localStorage.removeItem('chat_setting_blockedContacted_' + id);
            localStorage.removeItem('chat_setting_charBlocked_' + id);
        } catch (e) {}
        try { if (window.parent !== window) window.parent.postMessage({ type: 'nanoBlockChanged', chatId: id, blocked: false, text: '已加回好友' }, '*'); } catch (e) {}
        try { if (window.parent !== window) window.parent.postMessage({ type: 'nanoCharUnblocked', chatId: id }, '*'); } catch (e) {}
    }
    function queueChatInject(charId, msgs, aliasId) {
        if (!charId || !msgs || !msgs.length) return;
        var key = 'nano_chat_inject_' + charId + (aliasId ? ('_alt_' + aliasId) : '');
        var arr = [];
        try { arr = JSON.parse(localStorage.getItem(key) || '[]') || []; } catch (e) {}
        msgs.forEach(function (m) { if (m && m.text) arr.push({ type: m.type === 'left' ? 'left' : 'right', text: String(m.text) }); });
        try { localStorage.setItem(key, JSON.stringify(arr)); } catch (e) {}
    }

    // ===== 聊天小号（当前人设 Mask 的马甲） =====
    var ALTS = window.NanoChatAlts;
    function getActiveAlt() {
        try { return ALTS ? ALTS.resolve(ALTS.activeId()) : null; } catch (e) { return null; }
    }
    function renderAltBar() {
        var sel = $('ktAltSelect');
        var info = $('ktAltInfo');
        var editBtn = $('ktAltEdit');
        if (!sel || !ALTS) return;
        var list = ALTS.list();
        var cur = ALTS.activeId();
        sel.innerHTML = '<option value="">大号（当前人设）</option>' + list.map(function (a) {
            return '<option value="' + String(a.id).replace(/"/g, '&quot;') + '">小号 · ' + String(a.name || '未命名').replace(/</g, '&lt;') + '</option>';
        }).join('');
        sel.value = cur || '';
        if (editBtn) editBtn.disabled = !cur;
        var active = getActiveAlt();
        if (info) {
            info.textContent = active
                ? ('当前用「' + active.name + '」搜索并添加角色：角色不知道是你，但角色记忆库会记得遇到过这个小号。')
                : '用大号身份添加角色。新建小号后可以用小号去搜索角色微信号加他、逗他；角色不知道是你。';
        }
        var threadsEl = $('ktAltThreads');
        if (threadsEl) {
            threadsEl.innerHTML = '';
            if (active && ALTS.listThreads) {
                var threads = ALTS.listThreads(active.id) || [];
                threads.forEach(function (t) {
                    if (!t || !t.charId) return;
                    var b = document.createElement('button');
                    b.type = 'button'; b.className = 'kt-alt-thread';
                    var av = document.createElement('span'); av.className = 'kt-alt-thread-av';
                    if (t.avatar) { var im = document.createElement('img'); im.src = t.avatar; im.alt = ''; av.appendChild(im); }
                    else av.textContent = String(t.name || '?').charAt(0);
                    var nm = document.createElement('span'); nm.className = 'kt-alt-thread-name';
                    nm.textContent = (t.name || '角色') + ' · 小号聊天';
                    var go = document.createElement('span'); go.className = 'kt-alt-thread-go'; go.textContent = '继续聊 →';
                    b.appendChild(av); b.appendChild(nm); b.appendChild(go);
                    b.addEventListener('click', function () { openChat(t.charId, t.name, t.avatar, active.id); });
                    threadsEl.appendChild(b);
                });
            }
        }
    }
    function openAltEditor(editId) {
        if (!ALTS) return;
        var old = document.getElementById('ktAltEditor');
        if (old) old.remove();
        var acc = editId ? ALTS.get(editId) : null;
        var ov = document.createElement('div');
        ov.id = 'ktAltEditor';
        ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(18,18,22,.45);display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;';
        function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
        ov.innerHTML = '<div style="width:min(430px,100%);max-height:86vh;overflow:auto;background:#fff;border-radius:18px;padding:18px;box-shadow:0 20px 60px rgba(0,0,0,.25);font-family:-apple-system,BlinkMacSystemFont,sans-serif">'
            + '<div style="font-size:17px;font-weight:750;color:#1f1f1f;margin-bottom:4px">' + (acc ? '编辑小号' : '新建小号') + '</div>'
            + '<div style="font-size:11.5px;color:#7a7a80;line-height:1.6;margin-bottom:12px">小号是当前人设的马甲：对角色隐身，角色不会知道是你；但通过小号聊天产生的记忆会写入同一个角色记忆库（TA 只会记得“有个叫这个名字的人加过我”）。</div>'
            + '<label style="display:block;font-size:12px;font-weight:650;color:#444;margin-bottom:9px">小号网名<input id="ktAltName" maxlength="20" value="' + esc(acc && acc.name || '') + '" placeholder="例如：晚风、阿沉" style="width:100%;box-sizing:border-box;margin-top:4px;height:40px;border:1px solid #e2e2e6;border-radius:11px;padding:0 11px;font-size:14px;outline:none"></label>'
            + '<label style="display:block;font-size:12px;font-weight:650;color:#444;margin-bottom:9px">性别<select id="ktAltGender" style="width:100%;box-sizing:border-box;margin-top:4px;height:40px;border:1px solid #e2e2e6;border-radius:11px;padding:0 9px;font-size:14px;background:#fff;outline:none"><option value="">不指定</option><option value="男"' + (acc && acc.gender === '男' ? ' selected' : '') + '>男</option><option value="女"' + (acc && acc.gender === '女' ? ' selected' : '') + '>女</option></select></label>'
            + '<label style="display:block;font-size:12px;font-weight:650;color:#444;margin-bottom:9px">小号人设 / 简介<textarea id="ktAltSetting" rows="4" placeholder="性格、身份、说话风格、接近角色时的目的…" style="width:100%;box-sizing:border-box;margin-top:4px;border:1px solid #e2e2e6;border-radius:11px;padding:9px 11px;font-size:13px;line-height:1.55;outline:none;resize:vertical">' + esc(acc && acc.setting || '') + '</textarea></label>'
            + '<label style="display:block;font-size:12px;font-weight:650;color:#444;margin-bottom:10px">头像（可选）<input id="ktAltAvatar" type="file" accept="image/*" style="display:block;margin-top:5px;font-size:12px"></label>'
            + '<div id="ktAltAvPrev" style="margin-bottom:10px"></div>'
            + '<div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap">'
            + '<button id="ktAltCancel" type="button" style="flex:1;min-width:70px;height:42px;border:0;border-radius:12px;background:#f1f1f4;color:#555;font-weight:650;cursor:pointer">取消</button>'
            + (acc ? '<button id="ktAltDelete" type="button" style="flex:1;min-width:70px;height:42px;border:0;border-radius:12px;background:#fff0ef;color:#c0392b;font-weight:650;cursor:pointer">删除</button>' : '')
            + '<button id="ktAltSave" type="button" style="flex:1.4;min-width:96px;height:42px;border:0;border-radius:12px;background:#1f1f1f;color:#fff;font-weight:700;cursor:pointer">保存</button>'
            + '</div></div>';
        document.body.appendChild(ov);
        var avatarData = acc && acc.avatar || '';
        var prev = ov.querySelector('#ktAltAvPrev');
        if (prev) prev.innerHTML = avatarData ? '<img src="' + esc(avatarData) + '" alt="" style="width:52px;height:52px;border-radius:50%;object-fit:cover;display:block">' : '';
        var fileInp = ov.querySelector('#ktAltAvatar');
        if (fileInp) {
            fileInp.onchange = function () {
                var f = this.files && this.files[0];
                if (!f) return;
                try {
                    var fr = new FileReader();
                    fr.onload = function (ev) {
                        try {
                            var img = new Image();
                            img.onload = function () {
                                var max = 256, w = img.width || max, h = img.height || max, s = Math.min(1, max / Math.max(w, h));
                                var cv = document.createElement('canvas');
                                cv.width = Math.round(w * s); cv.height = Math.round(h * s);
                                try { cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); avatarData = cv.toDataURL('image/jpeg', 0.85); } catch (e) { avatarData = String(ev.target.result || ''); }
                                if (prev) prev.innerHTML = avatarData ? '<img src="' + esc(avatarData) + '" alt="" style="width:52px;height:52px;border-radius:50%;object-fit:cover;display:block">' : '';
                            };
                            img.src = ev.target.result;
                        } catch (e) {}
                    };
                    fr.readAsDataURL(f);
                } catch (e) {}
            };
        }
        ov.addEventListener('click', function (e) { if (e.target === ov) ov.remove(); });
        ov.querySelector('#ktAltCancel').onclick = function () { ov.remove(); };
        var delBtn = ov.querySelector('#ktAltDelete');
        if (delBtn) delBtn.onclick = function () {
            if (!confirm('删除小号「' + (acc && acc.name || '') + '」？')) return;
            ALTS.remove(acc.id);
            ov.remove();
            renderAltBar(); renderSearch();
            toast('已删除小号');
        };
        ov.querySelector('#ktAltSave').onclick = function () {
            var nm = String(ov.querySelector('#ktAltName').value || '').trim();
            if (!nm) { toast('先给小号起个网名'); return; }
            var saved = ALTS.save({
                id: acc ? acc.id : '',
                name: nm,
                gender: String(ov.querySelector('#ktAltGender').value || ''),
                setting: String(ov.querySelector('#ktAltSetting').value || '').trim(),
                avatar: avatarData,
                wechat: acc && acc.wechat || ''
            });
            if (!saved) { toast('保存失败'); return; }
            ALTS.setActive(saved.id);
            ov.remove();
            renderAltBar(); renderSearch();
            toast('小号「' + saved.name + '」已设为当前使用');
        };
    }

    // 处理待发送的加好友申请（刷新时触发）
    var procBusy = false;
    function processOutgoing() {
        if (procBusy) return Promise.resolve();
        var pending = readOut().filter(function (x) { return x && x.status === 'pending'; });
        if (!pending.length) return Promise.resolve();
        procBusy = true;
        var chain = Promise.resolve();
        pending.forEach(function (req) {
            chain = chain.then(function () {
                var c = charCache.find(function (x) { return x && String(x.id) === String(req.charId); }) || { id: req.charId, name: req.name, setting: '', avatar: req.avatar };
                var isOpen = modal && modal.classList.contains('open') && modalChat.char && String(modalChat.char.id) === String(req.charId);
                var prior = isOpen
                    ? modalChat.msgs.filter(function (m) { return m.who !== 'sys'; }).map(function (m) { return (m.who === 'user' ? '用户' : (c.name || 'TA')) + '：' + m.text; }).join('\n')
                    : '';
                return decideAdd(c, req.greeting, prior).then(function (res) {
                    var msgs = (res && Array.isArray(res.msgs) && res.msgs.length) ? res.msgs : [String((res && res.say) || '').trim() || '（对方没有回应）'];
                    var all = readOut();
                    all.forEach(function (x) { if (x.id === req.id) { x.status = res.action; x.say = msgs.join('\n'); x.at = Date.now(); } });
                    writeOut(all);
                    if (res.action === 'accept') {
                        unblockChar(req.charId);
                        var inj = [{ type: 'right', text: req.greeting }];
                        msgs.forEach(function (m) { inj.push({ type: 'left', text: m }); });
                        queueChatInject(req.charId, inj);
                        if (isOpen) {
                            msgs.forEach(function (m) { modalChat.msgs.push({ who: 'ta', text: m }); });
                            modalChat.msgs.push({ who: 'sys', text: '对方通过了你的好友申请，已加入私聊。' });
                            modalChat.okToChat = true;
                            renderChatMsgs();
                            modalOk.textContent = '去聊天';
                        } else {
                            openResult('对方通过了你的好友申请', '「' + (req.name || '') + '」：' + msgs.join(' / '), '去聊天');
                        }
                    } else if (res.action === 'error') {
                        if (isOpen) { msgs.forEach(function (m) { modalChat.msgs.push({ who: 'sys', text: m }); }); renderChatMsgs(); }
                        else openResult('暂时没能送达', msgs.join('\n'), '知道了');
                    } else {
                        if (isOpen) {
                            msgs.forEach(function (m) { modalChat.msgs.push({ who: 'ta', text: m }); });
                            modalChat.msgs.push({ who: 'sys', text: '对方拒绝了，你可以再说一句继续加 TA。' });
                            renderChatMsgs();
                        } else {
                            openResult('对方拒绝了你的好友申请', '「' + (req.name || '') + '」：' + msgs.join(' / '), '知道了');
                        }
                    }
                });
            });
        });
        return chain.catch(function () {}).then(function () { procBusy = false; });
    }

    // 被拉黑的角色：刷新时可能主动加回你（一次 API 调用，生成一句招呼）
    function surfaceBlockedReadds() {
        if (!charCache.length) return Promise.resolve();
        var hits = charCache.filter(function (c) {
            try { return localStorage.getItem('chat_setting_blocked_' + c.id) === 'true'; } catch (e) { return false; }
        });
        if (!hits.length) return Promise.resolve();
        // 已被挂起加回申请的，不重复
        var existing = [];
        try { existing = JSON.parse(localStorage.getItem('nano_friend_requests') || '[]') || []; } catch (e) {}
        hits = hits.filter(function (c) {
            return !existing.some(function (r) { return r && r.status === 'pending' && String(r.unblockCharId) === String(c.id); });
        });
        if (!hits.length) return Promise.resolve();
        var c = hits[Math.floor(Math.random() * hits.length)];
        function pushReadd(say) {
            var KEY = 'nano_friend_requests';
            var all = readReqs();
            if (all.some(function (r) { return r && r.status === 'pending' && String(r.unblockCharId) === String(c.id); })) return;
            var owner = NF ? NF.ownerNs() : 'default';
            all.push({
                id: 'fr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
                owner: owner, name: c.name || '角色', avatar: c.avatar || '',
                source: 'other', setting: String(say || '在吗？我想把你加回来。'), originId: '', altOriginId: '',
                requestNote: '想把你加回来', unblockCharId: c.id, ts: Date.now(), status: 'pending'
            });
            try { localStorage.setItem(KEY, JSON.stringify(all.slice(-400))); } catch (e) {}
            try { window.dispatchEvent(new CustomEvent('nanoFriendRequestsChanged')); } catch (e) {}
        }
        // 角色一定会来加你（话由 API 生成，失败则用默认招呼），保证“拉黑后能在 Meet 里加回”
        return decideAdd(c, '（你之前被对方拉黑了，你现在想主动把 TA 加回来。）').then(function (res) {
            var txt = res && res.action !== 'error' ? (Array.isArray(res.msgs) && res.msgs.length ? res.msgs.join('\n') : res.say) : '';
            pushReadd(txt || '在吗？我想把你加回来。');
        }).catch(function () { pushReadd('在吗？我想把你加回来。'); });
    }

    // ---------- 刷新按钮 ----------
    var refreshBtn = $('ktRefresh');
    if (refreshBtn) {
        refreshBtn.addEventListener('click', function () {
            if (refreshBtn.classList.contains('spin')) return;
            refreshBtn.classList.add('spin');
            var strangerResult = null;
            allChars().then(function (list) { charCache = list || []; })
                .then(function () { return processOutgoing(); })
                .then(function () { return surfaceBlockedReadds(); })
                .then(function () { return generateStrangerRequests().then(function (r) { strangerResult = r; }); })
                .then(function () {
                    refreshBtn.classList.remove('spin');
                    renderList(); renderSearch();
                    var msg = '已刷新';
                    if (strangerResult && strangerResult.added) msg += ' · 新增 ' + strangerResult.added + ' 条陌生人申请';
                    else if (strangerResult && strangerResult.reason === 'noapi') msg += '（配置 API 后可生成陌生人）';
                    else if (strangerResult && strangerResult.reason === 'full') msg += '（待处理申请已满）';
                    toast(msg);
                })
                .catch(function () { refreshBtn.classList.remove('spin'); });
        });
    }

    // 小号栏事件
    (function initAltBar() {
        if (!ALTS) return;
        var sel = $('ktAltSelect');
        var newBtn = $('ktAltNew');
        var editBtn = $('ktAltEdit');
        if (sel) sel.addEventListener('change', function () {
            var id = ALTS.setActive(sel.value || '');
            renderAltBar();
            renderSearch();
            toast(id ? ('已切换到小号「' + ((ALTS.get(id) || {}).name || '') + '」') : '已切回大号');
        });
        if (newBtn) newBtn.addEventListener('click', function () { openAltEditor(''); });
        if (editBtn) editBtn.addEventListener('click', function () {
            var id = ALTS.activeId();
            if (id) openAltEditor(id);
        });
        window.addEventListener('nano-chat-alts-updated', renderAltBar);
        window.addEventListener('storage', function (e) { if (e && e.key === 'nano_chat_alt_accounts_v1') renderAltBar(); });
        renderAltBar();
    })();

    window.addEventListener('nanoFriendRequestsChanged', renderList);
    // 其他页面（例如群聊 NPC）新增好友申请时，Meet 开着也能实时出现
    window.addEventListener('storage', function (e) { if (!e || !e.key || e.key === 'nano_friend_requests') renderList(); });
    window.addEventListener('message', function (e) { if (e && e.data && e.data.type === 'homeDataUpdated') renderList(); });
    renderWechat();
    renderList();
    try { renderAltBar(); } catch (e) {}
})();
