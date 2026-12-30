/* ============================================================
   groups.js - 群聊主逻辑
   ============================================================ */
(function(){
    'use strict';
    function getQueryParam(n){ return new URLSearchParams(location.search).get(n); }
    // 译文显示模式：true=独立气泡（气泡外），false=与原文同一气泡
    function translationSeparate(){
        try {
            var attr = document.body && document.body.getAttribute('data-nano-trans-separate');
            if (attr === '1' || attr === '0') return attr === '1';
            var cssVar = '';
            try { cssVar = String(getComputedStyle(document.body).getPropertyValue('--nano-trans-separate') || '').trim(); } catch (err) {}
            if (cssVar === '1' || cssVar === '0') return cssVar === '1';
            if (typeof window.NANO_TRANSLATION_SEPARATE !== 'undefined') return !!window.NANO_TRANSLATION_SEPARATE;
            var saved = '';
            try { saved = localStorage.getItem('nano_trans_separate'); } catch (err) {}
            if (saved === '0' || saved === '1') return saved === '1';
            return false;
        } catch (e) { return false; }
    }
    window.addEventListener('storage', function(e){ if(e && e.key === 'nano_trans_separate'){ try{ renderMessages(); }catch(err){} } });
    window.addEventListener('nano-chat-theme-applied', function(){ try{ renderMessages(); }catch(err){} });
    var chatId = getQueryParam('group') || getQueryParam('chat') || 'group_default';
    var jumpMsgId = getQueryParam('jump') || '';
    var GROUP_KEY = 'group_data_' + chatId;
    var MSG_KEY = 'group_msgs_' + chatId;
    var SETTINGS_KEY = 'group_settings_' + chatId;
    var BG_KEY = 'group_bg_' + chatId;
    var GROUPS_KEY = 'nano_groups_data';

    var LEVEL_COLORS = {
        1: '#a0a4b8', 2: '#7fb1e5', 3: '#5f9bea', 4: '#7a6fd9', 5: '#b66fd9', 6: '#e55fa0', 7: '#fa5151'
    };
    function levelColor(lv){ return LEVEL_COLORS[lv] || LEVEL_COLORS[1]; }
    function calcLevel(count){
        if (!count) return 1;
        var lv = Math.floor(count / 5) + 1;
        return Math.min(7, Math.max(1, lv));
    }

    var defaultGroup = {
        name: '',
        notice: '',
        avatar: '',
        members: []
    };
    var defaultSettings = { timeAware: true, allowImage: false, myTitle: '', myLevel: 1, myNick: '你', myMsgCount: 0 };

    var MEMBER_BG = ['#2c5fb1','#b1552c','#2c7a3e','#6d2cb1','#d96f3a','#0a84ff','#ff375f','#30d158'];
    function memberBg(i){ return MEMBER_BG[i % MEMBER_BG.length]; }

    function loadRegistryGroup(){
        try {
            var raw = localStorage.getItem(GROUPS_KEY);
            if (!raw) return null;
            var data = JSON.parse(raw);
            var arr = data && data.groups;
            if (!Array.isArray(arr)) return null;
            for (var i = 0; i < arr.length; i++) {
                if (!arr[i] || String(arr[i].id) !== String(chatId)) continue;
                try {
                    if (arr[i].ownerUid && window.GroupStore && GroupStore.currentUid &&
                        String(arr[i].ownerUid) !== String(GroupStore.currentUid())) return null;
                } catch (e) {}
                return arr[i];
            }
        } catch(e){}
        return null;
    }
    function buildFromRegistry(rg){
        var names = rg.memberNames || [];
        var ids = rg.members || [];
        var memSettings = Array.isArray(rg.memberSettings) ? rg.memberSettings : [];
        return {
            name: rg.name || '',
            notice: '',
            avatar: rg.avatar || '',
            // 用户自己建的群才是群主；角色建的群（有 createdBy 角色 id）用户只是成员
            ownerId: rg.ownerIsUser ? 'me' : (rg.createdBy || 'me'),
            ownerName: rg.ownerName || '',
            members: names.map(function(nm, i){
                var id = ids[i] || ('m' + i);
                nm = nm || id;
                return { id:id, name:nm, nick:nm, initial:nm.charAt(0), bg:memberBg(i), role:'成员', title:'', level:1, msgCount:0,
                    setting: memSettings[i] || '' };
            })
        };
    }
    function mergeRegistryMemberSettings(g, rg){
        if (!g || !g.members || !rg || !Array.isArray(rg.memberSettings)) return g;
        var ids = Array.isArray(rg.members) ? rg.members : [];
        g.members.forEach(function(m){
            if (!m || (m.setting && String(m.setting).trim())) return;
            var i = -1;
            for (var k = 0; k < ids.length; k++) { if (String(ids[k]) === String(m.id)) { i = k; break; } }
            if (i < 0) return;
            if (rg.memberSettings[i]) m.setting = rg.memberSettings[i];
        });
        return g;
    }

    // 群成员身份（是否退出旁观）额外存一份不带 user 作用域的轻量状态。
    // 群资料本身是按 uid 分作用域的；私聊页和群聊页万一没切到同一个 uid，
    // 只写 group_data 会出现「私聊说拉回了、进群还在旁观」。这份状态用群 id 就能读到。
    function readExternalMemberState(){
        try {
            var raw = localStorage.getItem('nano_group_member_state_' + chatId);
            if (!raw) return null;
            var st = JSON.parse(raw);
            return (st && typeof st.userLeft !== 'undefined') ? st : null;
        } catch (e) { return null; }
    }
    function syncExternalMemberState(g){
        if (!g) return g;
        var st = readExternalMemberState();
        if (!st) return g;
        var stTs = Number(st.ts) || 0;
        var gTs = Number(g.memberStateTs) || 0;
        if (stTs > gTs) {
            g.userLeft = !!st.userLeft;
            g.observer = !!st.observer;
            g.memberStateTs = stTs;
        }
        return g;
    }

    function loadGroup(){
        try {
            var raw = localStorage.getItem(GROUP_KEY);
            if (raw) {
                var g = JSON.parse(raw);
                if (g && g.members) return syncExternalMemberState(mergeRegistryMemberSettings(g, loadRegistryGroup()));
            }
        } catch(e){}
        var rg = loadRegistryGroup();
        if (rg) return syncExternalMemberState(buildFromRegistry(rg));
        return syncExternalMemberState(JSON.parse(JSON.stringify(defaultGroup)));
    }
    // 群资料以 IndexedDB 为准：页面刚打开时 localStorage 可能是旧的（写满配额时新群名/头像
    // 只会落进 IndexedDB）。在读到权威资料之前，任何 saveGroup（等级、成员名回填等）都可能
    // 把旧群名/旧头像重新写回去，所以先不落盘，等 hydrate 完成后再补存一次。
    var __groupWriteReady = false;
    function writeGroupNow(g){ try { localStorage.setItem(GROUP_KEY, JSON.stringify(g)); } catch(e){} }
    function saveGroup(g){
        if (!__groupWriteReady || !g) return;
        // 群设置页可能刚改过群名/头像，而本页手上的还是旧副本：
        // profileTs 更大的一方为准，避免等级/消息刷新把新资料覆盖回旧值。
        try {
            var curRaw = localStorage.getItem(GROUP_KEY);
            if (curRaw) {
                var cur = JSON.parse(curRaw);
                if (cur && cur.members) {
                    var curTs = Number(cur.profileTs) || 0;
                    var ownTs = Number(g.profileTs) || 0;
                    if (curTs > ownTs) {
                        g.name = cur.name;
                        g.avatar = cur.avatar;
                        g.notice = cur.notice;
                        g.profileTs = cur.profileTs;
                    }
                    // 退出/被拉回群聊是在设置页或私聊里改的：成员身份状态以更晚的 memberStateTs 为准，
                    // 不让本页内存里的旧副本（或较晚的等级刷新）把「已退出旁观」覆盖回去。
                    var curStateTs = Number(cur.memberStateTs) || 0;
                    var ownStateTs = Number(g.memberStateTs) || 0;
                    if (curStateTs > ownStateTs) {
                        g.userLeft = !!cur.userLeft;
                        g.observer = !!cur.observer;
                        g.memberStateTs = cur.memberStateTs;
                    }
                }
            }
        } catch (e) {}
        writeGroupNow(g);
    }
    function markGroupHydrated(){
        if (__groupWriteReady) return;
        __groupWriteReady = true;
        try { saveGroup(group); } catch (e) {}
    }
    function loadSettings(){
        try { var raw = localStorage.getItem(SETTINGS_KEY); if (raw){ var s=JSON.parse(raw); if(s) return Object.assign({}, defaultSettings, s); } } catch(e){}
        return Object.assign({}, defaultSettings);
    }
    function saveSettings(s){ try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch(e){} }
    function loadMsgs(){
        try { var raw = localStorage.getItem(MSG_KEY); return raw ? JSON.parse(raw) : []; } catch(e){ return []; }
    }
    var __groupListNotifyTimer = null;
    function notifyGroupListPreview(){
        try {
            if (!window.parent || window.parent === window) return;
            clearTimeout(__groupListNotifyTimer);
            __groupListNotifyTimer = setTimeout(function(){
                try { window.parent.postMessage({ type: 'groupsDataUpdated', groupId: chatId }, '*'); } catch(e) {}
            }, 250);
        } catch(e) {}
    }
    function saveMsgs(){
        try { localStorage.setItem(MSG_KEY, JSON.stringify(messages.slice(-400))); } catch(e){}
        // 私聊页面读不到完整群消息时，用这份轻量「最近群聊」兜底；
        // 群聊 ↔ 私聊互通靠它保证进入私聊后还记得群里刚发生的事。
        try {
            var uname = (settings && settings.myNick) || '用户';
            var recent = [];
            for (var i = messages.length - 1; i >= 0 && recent.length < 24; i--) {
                var m = messages[i];
                if (!m || m.recalled) continue;
                var who = '', txt = '';
                if (m.isTip) {
                    if (!m.isNarration) continue;
                    who = '旁白';
                    txt = String(m.text || '');
                } else if (m.type === 'right') {
                    who = uname;
                    txt = String(m.text || (m.isImage ? '[图片]' : (m.isVoice ? '[语音]' : '')));
                } else {
                    var mem = getMember(m.senderId);
                    who = (mem && (mem.nick || mem.name)) || '群友';
                    txt = String(m.text || (m.isImage ? '[图片]' : (m.isVoice ? (m.transcript || '[语音]') : '')));
                }
                txt = txt.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
                if (!txt) continue;
                recent.push({ name: who, text: txt.slice(0, 260), translation: m.translation || '' });
            }
            recent.reverse();
            if (recent.length) localStorage.setItem('nano_recent_group_' + chatId, JSON.stringify(recent));
        } catch(e){}
        notifyGroupListPreview();
    }
    function consumePendingGroupCards(){
        if (typeof messages === 'undefined' || !Array.isArray(messages)) return;
        var q = null;
        try { q = JSON.parse(localStorage.getItem('nano_pending_group_cards') || 'null'); } catch(e) {}
        if (!q || !Array.isArray(q[chatId]) || !q[chatId].length) return;
        var list = q[chatId].slice();
        delete q[chatId];
        try {
            if (Object.keys(q).length) localStorage.setItem('nano_pending_group_cards', JSON.stringify(q));
            else localStorage.removeItem('nano_pending_group_cards');
        } catch(e) {}
        list.forEach(function(p){
            if (!p) return;
            if (p.mode === 'split' && p.card && Array.isArray(p.card.items)) {
                p.card.items.forEach(function(it){
                    if (!it || !it.text) return;
                    pushMsg({ type:'right', senderId:'me', isCard:false, text: String(it.text), time: it.time || '' });
                });
            } else if (p.card) {
                pushMsg({ type:'right', senderId:'me', isCard:true, cardData:p.card });
            } else if (p.text) {
                pushMsg({ type:'right', senderId:'me', isCard:false, text:String(p.text) });
            }
        });
    }
    try {
        window.addEventListener('storage', function(e){
            if (e && e.key === 'nano_pending_group_cards') { try { consumePendingGroupCards(); } catch(err) {} }
        });
    } catch(e) {}

    var group = loadGroup();
    var settings = loadSettings();
    var messages = loadMsgs();
    var userLeft = !!group.userLeft;
    var msgIdCounter = 0;

    // 群主判定：只有明确是「用户自己」的群才算群主；角色建群时用户只是成员。
    function isUserOwner(){
        return !(group && group.ownerId && String(group.ownerId) !== 'me');
    }
    function currentSelfTitle(){
        var t = settings.myTitle ? String(settings.myTitle).trim() : '';
        if (isUserOwner()) return t || '群主';
        if (!t || t === '群主' || t === '群主/管理员') return '成员';
        return t;
    }

    // 标记当前是否套用了灰粉聊天模板：群聊复用私聊的输入胶囊/发送键规则。
    // 注意：不能再用 topbar-avatar::before / #f9d5e0 这种通用写法判断 ——
    // 很多自定义美化只是给顶栏头像加了伪元素，会被误判成灰粉，进而把发送键
    // 塞进输入胶囊；切回初见/其它模板后又不会还原，底栏就一直是错的。
    function isGrayPinkChatCss(css) {
        return /--gp-ink|--gp-pink|灰粉对话|gray-pink/i.test(String(css || ''));
    }
    function markGrayPinkTheme() {
        try {
            var css = localStorage.getItem('beautify_chat_v2') || '';
            document.body.classList.toggle('nano-gp-chat', isGrayPinkChatCss(css));
        } catch (e) {}
        // 此刻 groups.js 可能还没执行到变量初始化，延迟一拍再同步底栏。
        setTimeout(function(){ try { syncGrayPinkComposer(); } catch (e) {} }, 0);
    }
    markGrayPinkTheme();
    window.addEventListener('nano-chat-theme-applied', markGrayPinkTheme);

    messages.forEach(function(m){ var n = parseInt((m.id||'').replace('msg_','')); if (n > msgIdCounter) msgIdCounter = n; });

    function recalcLevels(){
        var counts = {};
        counts['me'] = 0;
        group.members.forEach(function(m){ counts[m.id] = 0; });
        messages.forEach(function(m){
            if (m.recalled) return;
            var sid = m.senderId;
            if (sid) counts[sid] = (counts[sid] || 0) + 1;
        });
        group.members.forEach(function(m){
            m.msgCount = counts[m.id] || 0;
            m.level = calcLevel(m.msgCount);
        });
        settings.myMsgCount = counts['me'] || 0;
        settings.myLevel = calcLevel(settings.myMsgCount);
        saveGroup(group);
        saveSettings(settings);
    }

    var currentUser = {
        id:'me', name:'你', nick: settings.myNick || '你', initial:'你', bg:'#34c759',
        avatar: '',
        title: currentSelfTitle(),
        level: settings.myLevel || 1
    };

    // 角色库 / 人设缓存（供群聊 API 读取人设与世界书）
    var groupCharMap = {};
    var currentMaskData = null;

    // ===== 从 IndexedDB 读取角色 / 人设头像，保证群成员与 mask/character 一致 =====
    function getCharactersFromDB(){
        return new Promise(function(resolve){
            try {
                var req = indexedDB.open('nano_characters_db', 1);
                req.onupgradeneeded = function(e){
                    try { var d = e.target.result; if (!d.objectStoreNames.contains('characters')) d.createObjectStore('characters', { keyPath:'id' }); } catch(err){}
                };
                req.onsuccess = function(e){
                    try {
                        var db = e.target.result;
                        var g = db.transaction('characters', 'readonly').objectStore('characters').getAll();
                        g.onsuccess = function(){ resolve(g.result || []); };
                        g.onerror = function(){ resolve([]); };
                    } catch(err){ resolve([]); }
                };
                req.onerror = function(){ resolve([]); };
            } catch(e){ resolve([]); }
        });
    }
    function getMaskAvatarFromDB(id){
        return new Promise(function(resolve){
            try {
                var req = indexedDB.open('MaskAvatarDB', 1);
                req.onupgradeneeded = function(e){
                    try { var d = e.target.result; if (!d.objectStoreNames.contains('avatars')) d.createObjectStore('avatars', { keyPath:'id' }); } catch(err){}
                };
                req.onsuccess = function(e){
                    try {
                        var db = e.target.result;
                        var r = db.transaction('avatars', 'readonly').objectStore('avatars').get(id);
                        r.onsuccess = function(){ resolve(r.result ? r.result.data : ''); };
                        r.onerror = function(){ resolve(''); };
                    } catch(err){ resolve(''); }
                };
                req.onerror = function(){ resolve(''); };
            } catch(e){ resolve(''); }
        });
    }
    function getCurrentMask(){
        try {
            var raw = localStorage.getItem('nano_mask_data');
            if (!raw) return null;
            var d = JSON.parse(raw);
            var masks = d.masks || [];
            if (d.currentMaskId) {
                for (var i = 0; i < masks.length; i++) { if (masks[i].id === d.currentMaskId) return masks[i]; }
            }
            return masks[0] || null;
        } catch(e){ return null; }
    }
    function resolveIdentities(){
        return Promise.all([getCharactersFromDB(), Promise.resolve(getCurrentMask())]).then(function(res){
            var chars = res[0] || [];
            var mask = res[1];
            var map = {};
            chars.forEach(function(c){ map[c.id] = c; if (c.name) map[c.name] = c; });
            groupCharMap = map;
            currentMaskData = mask || null;
            try { if (mask && mask.id != null && window.GroupStore && GroupStore.setCurrentUid) GroupStore.setCurrentUid(mask.id); } catch (e0) {}
            group.members.forEach(function(m){
                var c = map[m.id] || map[m.name];
                if (!c) return;
                if (c.avatar) m.avatar = c.avatar;
                if (c.name) {
                    var oldName = m.name;
                    m.name = c.name;
                    if (!m.nick || m.nick === oldName) m.nick = c.name;
                }
                m.initial = (m.nick || m.name || '?').charAt(0);
            });
            if (mask) {
                currentUser.name = mask.name || currentUser.name;
                currentUser.nick = mask.nickname || mask.name || currentUser.nick;
                currentUser.initial = String(currentUser.nick || currentUser.name).charAt(0);
                if (mask.avatar && mask.avatar.trim() !== '') {
                    currentUser.avatar = mask.avatar;
                    return;
                }
                return getMaskAvatarFromDB(mask.id).then(function(a){ if (a) currentUser.avatar = a; });
            }
        }).then(function(){
            saveGroup(group);
        });
    }

    var $ = function(id){ return document.getElementById(id); };
    var messageContainer = $('messageContainer');
    var messageScroll = $('messageScroll');
    var messageInput = $('messageInput');
    var quoteBar = $('quoteBar');
    var quoteName = $('quoteName');
    var quoteText = $('quoteText');
    var sendBtn = $('sendBtn');

    // 点输入框上方的消息区：收起键盘，让底栏重新贴回屏幕底部
    try {
        messageScroll.addEventListener('click', function () {
            if (!document.documentElement.classList.contains('keyboard-open')) return;
            var ae = document.activeElement;
            if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) {
                try { ae.blur(); } catch (e) {}
            }
        });
    } catch (e) {}

    var currentQuote = null;
    var isWaitingForReply = false;
    var groupCollapseExpanded = 0;
    var groupLastCollapseSig = '';

    function applyBackground(){
        var bg = localStorage.getItem(BG_KEY);
        var c = document.querySelector('.chat-container');
        if (bg) c.style.backgroundImage = 'url(' + bg + ')';
        else c.style.backgroundImage = 'none';
    }

    function renderHeader(){
        $('chatTitle').childNodes[0].nodeValue = (group.name || '群聊') + ' ';
        $('groupMeta').textContent = (group.members.length + (userLeft ? 0 : 1)) + ' 人' + (userLeft ? ' · 你已退出，正在旁观' : '');
        var noticeValue = String(group.notice || '').trim();
        if (noticeValue === '暂无群公告') noticeValue = '';
        var hasNotice = !!noticeValue;
        var noticeBar = $('groupNoticeBar');
        if (noticeBar) noticeBar.style.display = hasNotice ? 'flex' : 'none';
        if ($('noticeText')) $('noticeText').textContent = hasNotice ? noticeValue : '';
        if ($('noticeMore')) $('noticeMore').style.display = hasNotice ? '' : 'none';
        if ($('noticeClose')) $('noticeClose').style.display = hasNotice ? '' : 'none';
        document.title = group.name || '群聊';
        var av = $('topbarAvatar');
        var im = $('avatarImage');
        var ph = $('avatarPlaceholder');
        if (group.avatar) {
            if (im) { im.src = group.avatar; im.style.display = 'block'; }
            if (ph) ph.style.display = 'none';
        } else {
            if (im) { im.removeAttribute('src'); im.style.display = 'none'; }
            if (ph) { ph.textContent = '群'; ph.style.display = 'flex'; }
            else if (av) av.textContent = '群';
        }
        if (window.parent !== window) window.parent.postMessage({ type:'groupChatTitle', title: group.name || '群聊' }, '*');
        try { applyChatInsets(); } catch (e) {}
    }

    // ===== 悬浮顶/底栏：实时量出顶/底留白，气泡可从栏下穿过且不被遮住 =====
    function applyChatInsets(){
        try {
            var c = document.querySelector('.chat-container');
            if (!c) return;
            var tb = c.querySelector('.topbar');
            var nb = c.querySelector('.group-notice-bar');
            var bb = c.querySelector('.bottom-bar');
            var th = tb ? Math.round(tb.getBoundingClientRect().height) : 60;
            var nh = (nb && nb.offsetParent !== null) ? Math.round(nb.getBoundingClientRect().height) + 6 : 0;
            var bh = bb ? Math.round(bb.getBoundingClientRect().height) : 64;
            // 底栏被「底栏位置」滑杆上移时（--nano-bottom-shift 为负），把上移量并进底部留白
            var shift = 0;
            try {
                var sv = getComputedStyle(document.documentElement).getPropertyValue('--nano-bottom-shift');
                shift = parseFloat(sv) || 0;
            } catch (e) {}
            if (shift < 0) bh += Math.round(-shift);
            c.style.setProperty('--chat-topbar-h', th + 'px');
            c.style.setProperty('--chat-top-inset', (th + nh) + 'px');
            c.style.setProperty('--chat-bottom-inset', bh + 'px');
        } catch (e) {}
    }
    window.addEventListener('resize', applyChatInsets);
    window.addEventListener('orientationchange', function(){ setTimeout(applyChatInsets, 300); });
    try { if (window.visualViewport) window.visualViewport.addEventListener('resize', applyChatInsets); } catch (e) {}

    // ===== 拍一拍 =====
    function nudgeGet(key, def){
        try {
            var raw = localStorage.getItem('chat_setting_' + key + '_' + chatId);
            if (raw === null) return def;
            try { return JSON.parse(raw); } catch(e){ return raw; }
        } catch(e){ return def; }
    }
    function nudgeSet(key, val){
        try { localStorage.setItem('chat_setting_' + key + '_' + chatId, JSON.stringify(val)); } catch(e){}
    }
    function nudgeEnabled(){ return nudgeGet('nudgeEnabled', false) === true; }
    function nudgeUserSuffix(){ return String(nudgeGet('nudgeUserSuffix', '') || '').trim().slice(0, 30); }
    function nudgeCharSuffix(){ return String(nudgeGet('nudgeCharSuffix', '') || '').trim().slice(0, 30); }
    function groupUserPatName(){
        var m = currentMaskData;
        try { var fresh = getCurrentMask(); if (fresh) m = fresh; } catch(e){}
        var nm = (m && (m.nickname || m.name)) || settings.myNick || (currentUser && (currentUser.nick || currentUser.name)) || '你';
        return String(nm || '你').trim() || '你';
    }
    function groupMemberPatName(who){
        if (!who) return '成员';
        if (who.id === 'me') return groupUserPatName();
        var nm = '';
        try { if (window.NanoNickname) nm = NanoNickname.get(who.id) || NanoNickname.get(who.name) || ''; } catch(e){}
        if (!nm) nm = who.nick || who.name || '';
        return String(nm || '成员').trim() || '成员';
    }
    function doGroupNudge(target){
        if (!nudgeEnabled()) return false;
        var actor = groupUserPatName();
        var isSelf = !target || target.id === 'me';
        var text;
        if (isSelf) {
            var us = nudgeUserSuffix();
            text = actor + ' 拍了拍自己' + (us ? ('的' + us) : '');
        } else {
            var name = groupMemberPatName(target);
            var cs = nudgeCharSuffix();
            text = actor + ' 拍了拍 ' + name + (cs ? ('的' + cs) : '');
        }
        try { pushTip(text); return true; } catch(e){ return false; }
    }

    function getMember(id){
        if (!id) return null;
        if (id === 'me') return currentUser;
        return group.members.find(function(m){ return m.id === id; });
    }
    function getMemberByName(name){
        if (name === currentUser.name || name === currentUser.nick) return currentUser;
        return group.members.find(function(m){ return m.name === name || m.nick === name; });
    }

    // ========== 渲染 ==========
    function renderMessages(){
        recalcLevels();
        currentUser.level = settings.myLevel || 1;
        currentUser.title = currentSelfTitle();
        var total = messages.length;
        var CHUNK = 100;
        var sig = total + '|' + (total ? messages[total - 1].id : '');
        if (sig !== groupLastCollapseSig) { groupCollapseExpanded = 0; groupLastCollapseSig = sig; }
        var baseVisible = Math.min(total, CHUNK);
        var startIdx = Math.max(0, total - baseVisible - groupCollapseExpanded);
        var hiddenAbove = startIdx;
        messageContainer.innerHTML = '';
        if (hiddenAbove > 0) {
            var collapseBtn = document.createElement('div');
            var reveal = Math.min(CHUNK, hiddenAbove);
            collapseBtn.className = 'collapse-btn';
            collapseBtn.textContent = '展开「' + reveal + '」';
            collapseBtn.addEventListener('click', function(e){
                e.stopPropagation();
                groupCollapseExpanded += reveal;
                renderMessages();
            });
            messageContainer.appendChild(collapseBtn);
        }
        for (var i = startIdx; i < total; i++) {
            var m = messages[i];
            var prev = i > 0 ? messages[i-1] : null;
            if (prev && prev.ts && m.ts && (m.ts - prev.ts) > 5 * 60 * 1000) {
                var divider = document.createElement('div');
                divider.className = 'chat-time-divider';
                var d = new Date(m.ts);
                var now = new Date();
                var hh = String(d.getHours()).padStart(2, '0');
                var mm = String(d.getMinutes()).padStart(2, '0');
                divider.textContent = (d.toDateString() === now.toDateString())
                    ? (hh + ':' + mm)
                    : ((d.getMonth() + 1) + '月' + d.getDate() + '日 ' + hh + ':' + mm);
                messageContainer.appendChild(divider);
            }
            var grouped = (i > 0 && messages[i-1].senderId === m.senderId && messages[i-1].type === m.type);
            messageContainer.appendChild(buildRow(m, grouped));
        }
        try {
            var rows = messageContainer.querySelectorAll('.message-row');
            for (var ri = 0; ri < rows.length; ri++) {
                var row = rows[ri];
                var next = row.nextElementSibling;
                var same = !!(next && next.classList && next.classList.contains('message-row') &&
                    next.dataset.senderId === row.dataset.senderId &&
                    next.dataset.msgType === row.dataset.msgType);
                row.classList.toggle('tail-end', !same);
            }
        } catch (e) {}
        scrollBottom();
    }

    function buildRow(m, grouped){
        var row = document.createElement('div');
        row.className = 'message-row ' + (m.type === 'right' ? 'right' : 'left');
        if (m.recalled) row.classList.add('recalled');
        row.dataset.id = m.id;
        row.dataset.senderId = m.senderId || m.type || '';
        row.dataset.msgType = m.type || '';

        // 系统提示：居中灰色小条
        if (m.isTip) {
            row.classList.add('tip-row-wrap');
            if (m.isNarration) row.classList.add('narration-row');
            var tip = document.createElement('div');
            tip.className = 'tip-row' + (m.isNarration ? ' narration-tip' : '');
            tip.textContent = m.isNarration ? ('旁白 · ' + (m.text || '')) : (m.text || '');
            if (m.isNarration) {
                tip.style.fontStyle = 'italic';
                tip.style.color = '#6b6b8a';
            }
            row.appendChild(tip);
            return row;
        }

        if (m.recalled) {
            var recall = document.createElement('div');
            recall.className = 'recall-notice';
            var fullText = '撤回了一条消息：' + (m.recallContent || '');
            recall.dataset.full = fullText;
            recall.textContent = fullText.length > 22 ? fullText.slice(0, 22) + '...' : fullText;
            recall.addEventListener('click', function(e){
                e.stopPropagation();
                if (this.classList.contains('expand')) {
                    this.classList.remove('expand');
                    this.textContent = this.dataset.full.length > 22 ? this.dataset.full.slice(0, 22) + '...' : this.dataset.full;
                } else {
                    this.classList.add('expand');
                    this.textContent = this.dataset.full;
                }
            });
            row.appendChild(recall);
            return row;
        }

        var who = getMember(m.senderId);
        if (!who) {
            // 已被移出群的成员：历史消息仍要显示原来的昵称/头像，不能变成「?」。
            var __archived = Array.isArray(group.kickedMembers) ? group.kickedMembers : [];
            for (var __ai = 0; __ai < __archived.length; __ai++) {
                var __am = __archived[__ai];
                if (__am && String(__am.id) === String(m.senderId)) { who = __am; break; }
            }
        }
        if (!who) who = { name:'?', nick:'?', initial:'?', bg:'#8e8e93', title:'', level:1 };

        var avatar = document.createElement('div');
        avatar.className = 'message-avatar';
        avatar.style.background = who.bg || '#8e8e93';
        if (who.avatar) avatar.innerHTML = '<img src="' + who.avatar + '">';
        else avatar.textContent = who.initial || (who.nick||who.name||'?').charAt(0);
        avatar.style.cursor = 'pointer';
        (function(){
            var lastTs = 0, singleTimer = null;
            avatar.addEventListener('click', function(e){
                e.stopPropagation();
                var now = Date.now();
                if (now - lastTs < 330) {
                    lastTs = 0;
                    if (singleTimer) { clearTimeout(singleTimer); singleTimer = null; }
                    try { doGroupNudge(who); } catch (err) {}
                    return;
                }
                lastTs = now;
                if (singleTimer) clearTimeout(singleTimer);
                if (who && who.id && who.id !== 'me') {
                    singleTimer = setTimeout(function(){
                        singleTimer = null; lastTs = 0;
                        try { openMemberProfile(who); } catch (err) {}
                    }, 260);
                }
            });
        })();
        row.appendChild(avatar);

        var content = document.createElement('div');
        content.className = 'message-content';

        // 名字行：等级+头衔同一色块，昵称在后
        var nameLine = document.createElement('div');
        nameLine.className = 'msg-name-line';
        var lv = who.level || 1;
        var badgeEl = document.createElement('span');
        badgeEl.className = 'n-badge';
        badgeEl.style.background = levelColor(lv);
        badgeEl.textContent = 'Lv' + lv;
        if (who.title) {
            var titleInner = document.createElement('span');
            titleInner.className = 'n-title-inner';
            titleInner.textContent = who.title;
            badgeEl.appendChild(titleInner);
        }
        nameLine.appendChild(badgeEl);
        var nameEl = document.createElement('span');
        nameEl.className = 'n-name';
        nameEl.textContent = who.nick || who.name || '';
        // 灰粉模板会隐藏消息头像，头像点不了；这里让昵称本身也能打开成员资料
        // （加好友 / 进入私聊），避免群成员没有入口。
        if (m.type === 'left' && who.id && who.id !== 'me') {
            nameEl.classList.add('name-clickable');
            nameEl.addEventListener('click', function(e){
                e.stopPropagation();
                openMemberProfile(who);
            });
        }
        nameLine.appendChild(nameEl);
        content.appendChild(nameLine);

        if (m.isCard && m.cardData) {
            content.appendChild(buildCard(m, m.cardData));
        } else if (m.isVoice) {
            content.appendChild(buildVoice(m));
        } else if (m.isImage) {
            content.appendChild(buildImage(m));
        } else {
            var bubble = document.createElement('div');
            bubble.className = 'bubble ' + (m.type === 'left' ? 'other' : 'me') + (grouped ? ' grouped' : '');
            var bubbleText = document.createElement('span');
            bubbleText.className = 'bubble-text';
            bubbleText.innerHTML = renderTextWithMention(m.text || '');
            bubble.appendChild(bubbleText);
            // 译文：可选「独立气泡」或「与原文同一气泡」
            if (m.translation) {
                if (translationSeparate()) {
                    var transEl = document.createElement('div');
                    transEl.className = 'translation-bubble translation-text ' + (m.type === 'left' ? 'other' : 'me');
                    transEl.textContent = m.translation;
                    content.appendChild(transEl);
                } else {
                    var transSpan = document.createElement('span');
                    transSpan.className = 'translation-text ' + (m.type === 'left' ? 'other' : 'me');
                    transSpan.textContent = m.translation;
                    bubble.appendChild(transSpan);
                }
            }
            content.appendChild(bubble);
        }

        // 引用：与单聊一致，放在气泡外部下方，使用 .quote-block
        if (m.quote) {
            var q = document.createElement('div');
            q.className = 'quote-block ' + (m.type === 'right' ? 'right' : 'left');
            q.innerHTML = '<span class="quote-fold"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 17l-5-5 5-5"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg></span>' +
                '<span class="quote-name">' + (m.quote.name || '') + '</span>' +
                '<span class="quote-text">' + (m.quote.text || '') + '</span>';
            content.appendChild(q);
        }

        row.appendChild(content);
        return row;
    }

    function renderTextWithMention(text){
        return String(text).replace(/@([^\s@，,。.!?！？]+)/g, '<span class="mention">@$1</span>');
    }

    function buildCard(m, cd){
        var type = m.type;
        var card = document.createElement('div');
        var cls = 'bubble-card ' + type + ' ' + (cd.cardType || '');
        if (cd.opened) cls += ' opened';
        // 与私聊 chat-core 保持一致：状态类要带上，美化和「已收下/已退还」胶囊
        // 都靠这些 class 区分（群聊之前漏了，导致同一张卡在群里看不出结果）。
        if (cd.claimed) cls += ' claimed';
        if (cd.response) cls += ' response';
        if (cd.status && /^(received|returned|accepted|rejected)$/.test(String(cd.status))) cls += ' ' + cd.status;
        if (cd.missed) cls += ' missed';
        if (cd.cardType === 'couple' && cd.coupleKind === 'takeover') cls += ' takeover';
        card.className = cls;
        // 任意 DIY：卡片数据可以直接指定宽度/最小高度
        try {
            var __cssSize = function (v) { v = String(v); return /^\d+(\.\d+)?$/.test(v) ? v + 'px' : v; };
            if (cd.width || cd.cardWidth) card.style.setProperty('--card-width', __cssSize(cd.width || cd.cardWidth));
            if (cd.height || cd.cardHeight) card.style.setProperty('--card-min-height', __cssSize(cd.height || cd.cardHeight));
        } catch (e) {}
        if (window.NanoCardUI && window.NanoCardUI.build) {
            var _who = getMember(m.senderId) || {};
            try {
                card.innerHTML = window.NanoCardUI.build(cd, {
                    side: type,
                    time: m.time || '',
                    meName: (currentUser && (currentUser.nick || currentUser.name)) || '我',
                    otherName: _who.nick || _who.name || group.name || '群成员',
                    groupName: group.name || '',
                    groupMemberCount: group.members ? group.members.length : 0
                });
                return card;
            } catch (e) {
                try { console.warn('[groups] 通用卡片构建失败，使用旧版：', e); } catch (e2) {}
            }
        }
        var iconSvg = '', title = '', sub = '', footer = '', extra = '';
        if (cd.cardType === 'redpacket') {
            iconSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18"/><circle cx="12" cy="14" r="2"/></svg>';
            title = cd.title || '恭喜发财，大吉大利';
            var _rpCount = Math.max(1, parseInt(cd.count, 10) || 1);
            var _rpClaims = (cd.claims || []).length;
            sub = _rpClaims >= _rpCount ? '红包已领完' : ('红包 ' + _rpCount + ' 个 · 已领 ' + _rpClaims);
            footer = cd.opened ? '已拆开' : (_rpClaims >= _rpCount ? '已领完' : '点击领取');
        } else if (cd.cardType === 'notice') {
            iconSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 11l18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>';
            title = '群公告';
            sub = cd.text || '';
            var confirmed = cd.confirmed || {};
            var count = Object.keys(confirmed).length + 1;
            footer = count + '/' + (group.members.length + 1) + ' 已确认';
            if (type === 'right') extra = '<button class="card-btn confirmed">由你发布</button>';
            else if (!confirmed['me']) extra = '<button class="card-btn" data-notice="' + cd.noticeId + '">确认</button>';
            else extra = '<button class="card-btn confirmed">已确认</button>';
        } else if (cd.cardType === 'chain') {
            iconSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>';
            title = '群接龙 · ' + (cd.title || '');
            sub = cd.desc || '点击下方按钮参与接龙';
            var chain = cd.chain || [];
            extra = '<div class="chain-list">' +
                chain.map(function(it, idx){
                    return '<div class="chain-item"><span class="idx">' + (idx+1) + '.</span>' + (it.text || '') + ' <span style="color:#8e8e93;font-size:11px;">— ' + (it.name || '') + '</span></div>';
                }).join('') +
                '</div>' +
                (type === 'right' ? '' : '<div class="chain-footer"><button class="chain-btn" data-chain="' + cd.chainId + '">我要接龙</button></div>');
        }
        var mainHtml = '<div class="card-main"><div class="icon-wrap">' + iconSvg + '</div><div style="flex:1;min-width:0;"><div class="card-title">' + title + '</div><div class="card-sub">' + sub + '</div></div></div>';
        if (cd.cardType === 'chain') card.innerHTML = mainHtml + extra;
        else if (extra) card.innerHTML = mainHtml + '<div class="card-footer"><span class="card-footer-text">' + footer + '</span>' + extra + '</div>';
        else card.innerHTML = mainHtml + '<div class="card-hint">' + footer + '</div>';
        return card;
    }

    function buildVoice(m){
        var wrap = document.createElement('div');
        wrap.className = 'voice-wrapper';
        var vb = document.createElement('div');
        vb.className = 'voice-bubble ' + (m.type === 'left' ? 'left' : 'right');
        var bars = '';
        for (var i = 0; i < 6; i++) bars += '<span class="bar" style="height:' + (4 + Math.random()*12) + 'px;"></span>';
        vb.innerHTML = '<span class="play-icon"><i class="fas fa-play"></i></span><span class="voice-wave">' + bars + '</span><span class="voice-duration">' + (m.voiceData?.duration || 3) + '"</span>';
        vb.addEventListener('click', function(e){
            e.stopPropagation();
            var playing = vb.classList.toggle('playing');
            vb.querySelector('.play-icon i').className = playing ? 'fas fa-pause' : 'fas fa-play';
            var speakText = m.transcript;
            if (playing) {
                var dur = (m.voiceData?.duration || 3) * 1000;
                var finish = function(){
                    vb.classList.remove('playing');
                    vb.querySelector('.play-icon i').className = 'fas fa-play';
                };
                if (speakText && window.NanoTTS) {
                    window.NanoTTS.isConfigured(function(ok){
                        if (!ok && !(window.NanoTTS.canSpeakNative && window.NanoTTS.canSpeakNative())) { setTimeout(finish, dur); return; }
                        window.NanoTTS.speak(speakText).then(finish).catch(finish);
                    });
                } else {
                    setTimeout(finish, dur);
                }
            } else {
                try { if (window.NanoTTS && window.NanoTTS.stop) window.NanoTTS.stop(); } catch (err) {}
            }
        });
        wrap.appendChild(vb);
        if (m.transcript) {
            var tt = document.createElement('div');
            tt.className = 'voice-transcript';
            tt.style.alignSelf = (m.type === 'left' ? 'flex-start' : 'flex-end');
            tt.textContent = m.transcript;
            wrap.appendChild(tt);
        }
        return wrap;
    }

    function buildImage(m){
        if (m.imageData && m.imageData.textImage) {
            var tib = document.createElement('div');
            tib.className = 'text-image-bubble ' + (m.type === 'left' ? 'left' : 'right');
            tib.textContent = m.text || (m.imageData && m.imageData.desc) || '';
            return tib;
        }
        var ib = document.createElement('div');
        ib.className = 'image-bubble ' + (m.type === 'left' ? 'left' : 'right');
        if (m.imageData && m.imageData.url) {
            var img = document.createElement('img');
            img.src = m.imageData.url;
            img.style.cursor = 'pointer';
            img.addEventListener('click', function(e){ e.stopPropagation(); openGroupImageLightbox(m.imageData.url, m.id); });
            ib.appendChild(img);
        } else {
            ib.style.cssText = 'width:160px;min-height:80px;background:linear-gradient(135deg,#dfe7ef,#c9d6e3);display:flex;align-items:center;justify-content:center;color:#3c4a58;font-size:12px;padding:10px;text-align:center;';
            ib.textContent = (m.imageData && m.imageData.desc) || '一张图片';
        }
        return ib;
    }

    function downloadGroupImage(url, filename){
        if (!url) return;
        var name = (filename || 'image') + '.png';
        // iOS 统一走系统分享半屏，避免 <a download> 跳到全屏图片页并退出 Nano。
        if (window.NanoSaveImage) { window.NanoSaveImage.save(url, { name: name }); return; }
        try {
            var a = document.createElement('a');
            a.href = url;
            a.download = name;
            document.body.appendChild(a);
            a.click();
            setTimeout(function(){ a.remove(); }, 100);
        } catch(e){}
    }

    var lightboxUrl = '', lightboxMsgId = null;
    function openGroupImageLightbox(url, msgId){
        if (!url) return;
        var box = $('imgLightbox');
        if (!box) return;
        lightboxUrl = url;
        lightboxMsgId = msgId || null;
        $('imgLightboxImg').src = url;
        try { if (window.NanoSaveImage) window.NanoSaveImage.warm(url); } catch (e) {}
        var acts = $('imgLightboxActions');
        var msg = msgId ? messages.find(function(x){ return x.id === msgId; }) : null;
        var gen = msg && msg.imageData && msg.imageData.genPrompt;
        if (acts) acts.style.display = gen ? 'flex' : 'none';
        box.classList.add('active');
    }
    function closeGroupImageLightbox(){
        var box = $('imgLightbox');
        if (box) box.classList.remove('active');
    }

    function scrollBottom(){
        requestAnimationFrame(function(){ messageScroll.scrollTop = messageScroll.scrollHeight; });
    }
    function nowTime(){
        var now = new Date();
        return String(now.getHours()).padStart(2,'0') + ':' + String(now.getMinutes()).padStart(2,'0');
    }
    function pushMsg(m){
        m.id = 'msg_' + (++msgIdCounter);
        m.time = m.time || nowTime();
        if (!m.ts) m.ts = Date.now();
        messages.push(m);
        saveMsgs();
        renderMessages();
        // 语音消息：连了 TTS 就朗读（仅角色发来的）
        if (m.isVoice && m.type === 'left' && m.transcript && window.NanoTTS) {
            try { window.NanoTTS.speak(m.transcript); } catch (e) {}
        }
        // 未读红点 / 最近活跃 / 通知
        try {
            if (window.NanoBadge) {
                if (m.type === 'right') {
                    window.NanoBadge.activity(chatId);
                } else if (!m.isTip) {
                    var who = getMember(m.senderId);
                    var whoName = who ? (who.nick || who.name) : (group.name || '群聊');
                    var prev = m.text || (m.isImage ? '[图片]' : (m.isVoice ? '[语音]' : (m.isCard ? '[卡片消息]' : '发来一条消息')));
                    var nTitle = (group.name || '群聊') + ' · ' + whoName + (who && who.title ? (' · ' + who.title) : '');
                    var nAvatar = (who && who.avatar) || group.avatar || '';
                    window.NanoBadge.incoming(chatId, nTitle, prev, { target: 'group:' + chatId, channel: 'group', avatar: nAvatar, icon: nAvatar, name: nTitle });
                }
            }
        } catch (e) {}
    }
    // 系统提示（居中灰色小条，持久保留，AI 可读取）
    function pushTip(text, extra){
        var m = { type: 'left', isTip: true, text: text };
        if (extra) { for (var k in extra) m[k] = extra[k]; }
        pushMsg(m);
    }

    // 读取钱包余额（与 wallet.js 共用 nano_wallet_db）；没有记录时按初始 5000 处理
    function walletGetBalance(){
        return new Promise(function(resolve){
            try {
                var req = indexedDB.open('nano_wallet_db', 1);
                req.onupgradeneeded = function(e){
                    try { var db = e.target.result; if (!db.objectStoreNames.contains('wallet_data')) db.createObjectStore('wallet_data', { keyPath:'key' }); } catch(e2){}
                };
                req.onsuccess = function(e){
                    try {
                        var db = e.target.result;
                        var uid = 'default';
                        try { var md = JSON.parse(localStorage.getItem('nano_mask_data') || 'null'); if (md && md.currentMaskId != null && md.currentMaskId !== '') uid = String(md.currentMaskId); } catch (e2) {}
                        var tx = db.transaction('wallet_data', 'readonly');
                        var store = tx.objectStore('wallet_data');
                        var r = store.get('wallet_data__' + uid);
                        r.onsuccess = function(){
                            if (r.result && r.result.value && Array.isArray(r.result.value.cards) && r.result.value.cards.length) {
                                resolve(r.result.value.cards.reduce(function (sum, c) { return sum + (Number(c.balance) || 0); }, 0));
                                return;
                            }
                            if (r.result && typeof r.result.value.balance === 'number') { resolve(r.result.value.balance); return; }
                            try {
                                var r2 = store.get('wallet_data');
                                r2.onsuccess = function(){ resolve(r2.result && typeof r2.result.value.balance === 'number' ? r2.result.value.balance : 5000); };
                                r2.onerror = function(){ resolve(5000); };
                            } catch (e3) { resolve(5000); }
                        };
                        r.onerror = function(){ resolve(5000); };
                    } catch (err) { resolve(5000); }
                };
                req.onerror = function(){ resolve(5000); };
            } catch (e) { resolve(5000); }
        });
    }

    // 银行卡流水：与 wallet.js 共用 nano_wallet_db
    function walletAdd(delta, desc){
        try {
            var req = indexedDB.open('nano_wallet_db', 1);
            req.onupgradeneeded = function(e){
                try { var db = e.target.result; if (!db.objectStoreNames.contains('wallet_data')) db.createObjectStore('wallet_data', { keyPath:'key' }); } catch(e2){}
            };
            req.onsuccess = function(e){
                try {
                    var db = e.target.result;
                    var uid = 'default';
                    try { var md = JSON.parse(localStorage.getItem('nano_mask_data') || 'null'); if (md && md.currentMaskId != null && md.currentMaskId !== '') uid = String(md.currentMaskId); } catch (e2) {}
                    var tx = db.transaction('wallet_data', 'readwrite');
                    var store = tx.objectStore('wallet_data');
                    var g = store.get('wallet_data__' + uid);
                    g.onsuccess = function(){
                        var rec = g.result;
                        var d = (rec && rec.value) ? rec.value : { balance: 5000, transactions: [] };
                        var __cards = Array.isArray(d.cards) ? d.cards : [];
                        var __card = __cards.filter(function (c) { return String(c.id) === String(d.activeCardId); })[0] || __cards[0];
                        if (__card) {
                            __card.balance = Math.round((Number(__card.balance || 0) + delta) * 100) / 100;
                            d.balance = __card.balance;
                        } else {
                            d.balance = Math.round(((d.balance || 0) + delta) * 100) / 100;
                        }
                        d.transactions = Array.isArray(d.transactions) ? d.transactions : [];
                        d.transactions.unshift({
                            id: 'tx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                            type: delta >= 0 ? 'income' : 'expense',
                            amount: Math.abs(delta),
                            cardId: __card ? __card.id : '',
                            cardLast4: __card ? String(__card.cardNumber || '').slice(-4) : '',
                            bankName: __card ? (__card.bankName || '') : '',
                            desc: desc,
                            time: new Date().toLocaleString('zh-CN')
                        });
                        if (d.transactions.length > 500) d.transactions = d.transactions.slice(0, 500);
                        store.put({ key: 'wallet_data__' + uid, value: d });
                    };
                    tx.oncomplete = function(){ db.close(); };
                } catch(e2){}
            };
        } catch(e){}
    }

    // 群成员资料 / 加 NPC 为好友
    function openPrivateChatFromGroup(who, rec){
        var cid = String((rec && rec.id) || who.id || '');
        if (!cid) return;
        var nm = (rec && rec.name) || who.nick || who.name || '角色';
        var avatar = (rec && rec.avatar) || who.avatar || '';
        try {
            if (window.parent !== window) {
                window.parent.postMessage({ type: 'openChat', chatId: cid, chatName: nm, chatAvatar: avatar }, '*');
                return;
            }
        } catch (e) {}
        location.href = 'chat_inner.html?v=20261207b&chat=' + encodeURIComponent(cid) + '&name=' + encodeURIComponent(nm);
    }
    function openMemberProfile(who){
        if (!who) return;
        var name = who.nick || who.name || '成员';
        var av = who.avatar ? '<img src="' + who.avatar + '" style="width:100%;height:100%;object-fit:cover;">' : (who.initial || name.charAt(0));
        var setting = (who.setting && String(who.setting).trim()) ? String(who.setting).trim() : '';
        var mask = getCurrentMask();
        var mid = mask && mask.id != null ? String(mask.id) : '';
        getCharactersFromDB().then(function(chars){
            var rec = null;
            (chars || []).forEach(function(c){
                if (!c) return;
                if (!rec && String(c.id) === String(who.id)) rec = c;
            });
            if (!rec) {
                (chars || []).forEach(function(c){
                    if (!c) return;
                    if (!rec && (c.name === who.nick || c.name === who.name)) rec = c;
                });
            }
            // 群成员资料里的 setting 可能因为旧数据/配额丢失，回退到角色库里的真实人设
            if (!setting && rec) {
                setting = String(rec.setting || rec.desc || rec.persona || '').trim();
            }
            // 群 NPC 如果已经被加为好友，角色库里也有一份带 setting 的记录
            if (!setting && who.isNpc) {
                (chars || []).forEach(function(c){
                    if (setting || !c) return;
                    if (!c.isNpc) return;
                    if (String(c.id) === String(who.id) || c.name === who.nick || c.name === who.name) {
                        setting = String(c.setting || '').trim();
                    }
                });
            }
            // 最后回退到群注册表里保存的成员人设
            if (!setting) {
                try {
                    var rg = loadRegistryGroup();
                    if (rg && Array.isArray(rg.memberSettings) && Array.isArray(rg.members)) {
                        var idx = -1;
                        for (var ri = 0; ri < rg.members.length; ri++) {
                            if (String(rg.members[ri]) === String(who.id)) { idx = ri; break; }
                        }
                        if (idx < 0 && Array.isArray(rg.memberNames)) {
                            for (var rj = 0; rj < rg.memberNames.length; rj++) {
                                var rn = String(rg.memberNames[rj] || '');
                                if (rn && (rn === String(who.name || '') || rn === String(who.nick || ''))) { idx = rj; break; }
                            }
                        }
                        if (idx > -1 && rg.memberSettings[idx]) setting = String(rg.memberSettings[idx]).trim();
                    }
                } catch (e) {}
            }
            var isFriend = !!(rec && !rec.nanoAssistant && (!rec.bindUser || !mid || String(rec.bindUser) === mid));
            var hint = isFriend
                ? '你们已经是好友，点击“进入私聊”继续聊天'
                : '点击“加好友”把 TA 加为好友，之后可在聊天页私聊';
            var body = '<div style="text-align:center;padding:8px 0;">' +
                '<div style="width:64px;height:64px;border-radius:50%;margin:0 auto 10px;background:' + (who.bg||'#8e8e93') + ';color:#fff;display:flex;align-items:center;justify-content:center;font-size:24px;overflow:hidden;">' + av + '</div>' +
                '<div style="font-size:17px;font-weight:600;color:#1c1c1e;">' + name + '</div>' +
                (who.title ? '<div style="font-size:12px;color:#8e8e93;margin-top:4px;">' + who.title + '</div>' : '') +
                (setting
                    ? '<div style="text-align:left;font-size:13px;line-height:1.6;color:#3c3c43;margin-top:12px;padding:10px 12px;background:rgba(120,120,128,0.08);border-radius:12px;max-height:180px;overflow-y:auto;">' + setting + '</div>'
                    : '<div style="font-size:12px;color:#8e8e93;margin-top:10px;">（暂无详细人设）</div>') +
                '<div style="font-size:12px;color:#8e8e93;margin-top:10px;">' + hint + '</div>' +
                '</div>';
            openActionPopup({
                title: '群成员',
                subtitle: '',
                body: body,
                confirmText: isFriend ? '进入私聊' : '加好友',
                onConfirm: isFriend ? function(){ openPrivateChatFromGroup(who, rec); } : function(){ addNpcFriend(who); }
            });
        });
    }
    function addNpcFriend(who){
        if (!who) return;
        if (!who.id) who.id = 'friend_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
        try {
            var req = indexedDB.open('nano_characters_db', 1);
            req.onupgradeneeded = function(e){ try { var db=e.target.result; if(!db.objectStoreNames.contains('characters')) db.createObjectStore('characters',{keyPath:'id'}); }catch(e2){} };
            req.onsuccess = function(e){
                try {
                    var db = e.target.result;
                    var g = db.transaction('characters','readonly').objectStore('characters').get(who.id);
                    g.onsuccess = function(){
                        if (g.result) { showAlert('提示', '你们已经是好友啦'); db.close(); return; }
                        // 群 NPC 加为好友后绑定到当前人设，避免串到别的 user
                        var _bind = '';
                        try { var _d = JSON.parse(localStorage.getItem('nano_mask_data') || 'null'); if (_d && _d.currentMaskId != null) _bind = String(_d.currentMaskId); } catch (e0) {}
                        var rec = {
                            id: who.id,
                            name: who.nick || who.name,
                            avatar: who.avatar || '',
                            gender: '未知',
                            nationality: '未知',
                            setting: who.setting || ('在群聊「' + (group.name||'') + '」里认识的朋友。' + (who.title ? ('头衔：' + who.title) : '')),
                            isNpc: true,
                            bindUser: _bind
                        };
                        var tx = db.transaction('characters','readwrite');
                        tx.objectStore('characters').put(rec);
                        tx.oncomplete = function(){ db.close(); showAlert('已添加好友', '现在可以在聊天页找到「' + rec.name + '」并私聊了'); };
                        tx.onerror = function(){ db.close(); };
                    };
                } catch(e2){}
            };
        } catch(e){}
    }

    // ===== 记忆互通：与单聊共用 nano_vector_memory_db 的 memlist_<charId> =====
    var groupMemoryMap = {};
    function memOpenDB(){
        return new Promise(function(resolve, reject){
            try {
                var req = indexedDB.open('nano_vector_memory_db', 5);
                req.onupgradeneeded = function(e){
                    try {
                        var d = e.target.result;
                        var tx = e.target.transaction;
                        if (!d.objectStoreNames.contains('memories')) {
                            var s = d.createObjectStore('memories', { keyPath: 'id' });
                            s.createIndex('chatId', 'chatId', { unique: false });
                            s.createIndex('type', 'type', { unique: false });
                        }
                        if (!d.objectStoreNames.contains('config')) d.createObjectStore('config', { keyPath: 'key' });
                        if (!d.objectStoreNames.contains('chat_state')) d.createObjectStore('chat_state', { keyPath: 'chatId' });
                        if (!d.objectStoreNames.contains('chat_messages')) d.createObjectStore('chat_messages', { keyPath: 'chatId' });
                    } catch(e2){}
                };
                req.onsuccess = function(){ resolve(req.result); };
                req.onerror = function(){ reject(req.error); };
            } catch(e){ reject(e); }
        });
    }
    function memGetCfg(key){
        return memOpenDB().then(function(db){
            return new Promise(function(resolve){
                try {
                    var r = db.transaction('config','readonly').objectStore('config').get(key);
                    r.onsuccess = function(){ resolve(r.result ? r.result.value : null); };
                    r.onerror = function(){ resolve(null); };
                } catch(e){ resolve(null); }
            });
        }).catch(function(){ return null; });
    }
    function memPutCfg(key, value){
        return memOpenDB().then(function(db){
            return new Promise(function(resolve){
                try {
                    var tx = db.transaction('config','readwrite');
                    tx.objectStore('config').put({ key: key, value: value });
                    tx.oncomplete = function(){ resolve(); };
                    tx.onerror = function(){ resolve(); };
                } catch(e){ resolve(); }
            });
        }).catch(function(){});
    }
    function loadCharMemories(charId){
        if (!charId) return Promise.resolve([]);
        return memGetCfg('memlist_' + charId).then(function(v){ return Array.isArray(v) ? v : []; });
    }
    function loadGroupMemories(ids){
        groupMemoryMap = {};
        return Promise.all(ids.map(function(id){
            return loadCharMemories(id).then(function(list){ return { id: id, list: list }; });
        })).then(function(rows){
            rows.forEach(function(r){
                // 只取私聊记忆（无 groupId）和本群记忆，避免不同群/私聊记忆互相串
                var list = (r.list || []).filter(function(it){
                    if (!it) return false;
                    if (!it.groupId) return true;
                    return it.groupId === chatId;
                });
                var tsOf = function(it){ try { var n=Number(it&&(it.ts||it.at)); if(Number.isFinite(n)&&n>0)return n; var d=Date.parse((it&&(it.date||it.time))||''); return Number.isFinite(d)?d:0; } catch(e){ return 0; } };
                groupMemoryMap[r.id] = list.slice().sort(function(a,b){ return tsOf(b)-tsOf(a); }).slice(0,12).map(function(it){ return it && (it.content || it.text) || ''; }).filter(Boolean);
            });
            return groupMemoryMap;
        }).catch(function(){ groupMemoryMap = {}; return groupMemoryMap; });
    }
    function appendCharMemory(charId, entry){
        if (!charId) return;
        return loadCharMemories(charId).then(function(list){
            list = Array.isArray(list) ? list : [];
            var last = list[list.length - 1];
            if (last && last.content === entry.content) return;
            list.push(entry);
            if (list.length > 300) list = list.slice(list.length - 300);
            return memPutCfg('memlist_' + charId, list);
        }).catch(function(){});
    }

    // ===== 私聊 → 群聊上下文：读取各角色与用户最近的私聊原文 =====
    // 长期记忆每 15 轮才沉淀一次，刚在私聊里说好的事进群后往往还没进记忆，
    // 这里直接把最近的私聊带进群聊 prompt，避免角色「一进群就失忆」。
    var groupPrivateChatMap = {};
    function lfGetItem(key){
        return new Promise(function(resolve){
            try {
                if (typeof localforage === 'undefined') { resolve(localStorage.getItem(key)); return; }
                localforage.getItem(key).then(function(v){ resolve(v); }).catch(function(){ resolve(localStorage.getItem(key)); });
            } catch (e) { try { resolve(localStorage.getItem(key)); } catch (e2) { resolve(null); } }
        });
    }
    function loadRecentPrivateChats(ids){
        groupPrivateChatMap = {};
        var uName = (currentMaskData && currentMaskData.name) || settings.myNick || '用户';
        var list = (ids || []).filter(function(id){ return id && id !== 'me' && String(id).indexOf('npc_') !== 0; });
        return Promise.all(list.map(function(id){
            // 群成员在旧数据里可能用名字 / m0 这种占位 id，先解析成真正的角色 id，
            // 否则读到的私聊 key 对不上，群聊就会像「没读过私聊」一样失忆。
            var mem = null;
            group.members.forEach(function(x){ if (!mem && x && (String(x.id) === String(id) || String(x.name) === String(id))) mem = x; });
            var charRec = groupCharMap[String(id)] || (mem && (groupCharMap[String(mem.id)] || groupCharMap[String(mem.name)])) || null;
            var realId = String((charRec && charRec.id) || id);
            var cName = (mem && (mem.nick || mem.name)) || (charRec && charRec.name) || '角色';
            // 1) 轻量 hot 快照；2) 没有时读完整历史；3) 再补一份 chat-core 写下的最近原文。
            return lfGetItem('chat_hot_' + realId).then(function(hot){
                var hotItems = (hot && Array.isArray(hot.items)) ? hot.items : (Array.isArray(hot) ? hot : []);
                if (hotItems.length >= 3) return hotItems;
                return lfGetItem('chat_messages_' + realId).then(function(full){
                    var arr = Array.isArray(full) ? full : [];
                    return arr.length ? arr : hotItems;
                });
            }).then(function(arr){
                var lines = [];
                var seen = {};
                var pushLine = function(who, txt, tr){
                    txt = String(txt || '').replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
                    if (!txt) return;
                    tr = String(tr || '').replace(/\s+/g, ' ').trim();
                    var full = who + '：' + txt.slice(0, 260) + (tr ? ('（中文：' + tr.slice(0, 260) + '）') : '');
                    var key = full.replace(/\s+/g, '');
                    if (seen[key]) return;
                    seen[key] = 1;
                    lines.push(full);
                };
                (arr || []).forEach(function(mm){
                    if (!mm || mm.recalled || mm.isCard || mm.isImage || mm.isVoice || mm.isTip) return;
                    if (mm.type !== 'left' && mm.type !== 'right') return;
                    pushLine(mm.type === 'right' ? uName : cName, mm.text, mm.translation);
                });
                // chat-core 每轮都会写一份轻量的最近 24 句，和完整历史合并能拿到刚刚说过的最后一句。
                try {
                    var recent = JSON.parse(localStorage.getItem('nano_recent_text_' + realId) || '[]');
                    (Array.isArray(recent) ? recent : []).forEach(function(x){
                        if (!x || !x.text) return;
                        pushLine(x.who === 'user' ? uName : cName, x.text, x.translation);
                    });
                } catch (e) {}
                lines = lines.slice(-22);
                if (lines.length) {
                    groupPrivateChatMap[String(id)] = { name: cName, lines: lines };
                    groupPrivateChatMap[realId] = { name: cName, lines: lines };
                }
            }).catch(function(){});
        })).then(function(){ return groupPrivateChatMap; }).catch(function(){ groupPrivateChatMap = {}; return groupPrivateChatMap; });
    }
    function escapeRegExp(s){ return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
    // 群聊结束后：把每位成员在这次群聊中的表现写回 TA 自己的长期记忆（不额外调用 API）
    // 为避免“一条消息就写一次”导致记忆爆量，每 15 轮群聊才沉淀一次
    function writeGroupMemories(replyText){
        if (!replyText) return;
        try {
            var ckey = 'group_mem_tick_' + chatId;
            var tick = (parseInt(localStorage.getItem(ckey) || '0', 10) || 0) + 1;
            localStorage.setItem(ckey, String(tick));
            if (tick % 15 !== 0) return;
        } catch(e) {}
        var lastUser = '';
        for (var i = messages.length - 1; i >= 0; i--) {
            if (messages[i].type === 'right' && !messages[i].isCard && messages[i].text) { lastUser = messages[i].text; break; }
        }
        var gname = group.name || '群聊';
        group.members.forEach(function(m){
            var nm = m.nick || m.name;
            var mine = [];
            try {
                var re = new RegExp('^\\s*' + escapeRegExp(nm) + '\\s*[：:]\\s*(.+)$', 'gm');
                var mm;
                while ((mm = re.exec(replyText)) !== null) {
                    var t = mm[1].trim();
                    if (t) mine.push(t);
                }
            } catch(e){}
            var content = '【群聊·' + gname + '】' + (lastUser ? ('用户说：「' + lastUser + '」；') : '') +
                          nm + (mine.length ? ('说：「' + mine.join('；') + '」') : '也在场参与');
            appendCharMemory(m.id, {
                id: 'mem_group_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                chatId: m.id, type: '群聊', content: content, time: Date.now(), groupId: chatId
            });
        });
    }

    // 清理旧版本重复写入的相邻系统提示（同一个 key 被多帧读到时会出现多条一模一样的灰条）。
    function dedupeAdjacentTips(){
        try {
            var out = [], prevTip = null, changed = false;
            // 长系统提示（退出旁观/拉回群等）只保留最后一次，清掉旧版本重复写入的历史。
            var lastLong = {};
            (messages || []).forEach(function(m, i){
                if (m && m.isTip && m.text && String(m.text).length >= 20) lastLong[String(m.text)] = i;
            });
            (messages || []).forEach(function(m, i){
                if (m && m.isTip && m.text) {
                    var txt = String(m.text);
                    // 旧版本退群时写入的长篇 meta 提示，统一清掉，改用新的群内系统广播。
                    if (/^用户退出了群聊，转为第三方旁观/.test(txt)) { changed = true; return; }
                    if (txt.length >= 20 && lastLong[txt] !== i) { changed = true; return; }
                    if (txt === prevTip) { changed = true; return; }
                    prevTip = txt;
                    out.push(m);
                } else {
                    prevTip = null;
                    out.push(m);
                }
            });
            if (changed) { messages = out; saveMsgs(); try { renderMessages(); } catch (e) {} }
        } catch (e) {}
    }

    // 读取群设置里产生的变动（改名/头像/转让/退出等），以提示条展示并让 AI 知晓。
    // 注意：广播/多帧初始化时同一个 key 可能被读到多次，必须按文本去重，避免同一条
    // 「用户退出了群聊…」在消息流里重复出现。
    function consumePendingChanges(){
        var key = 'group_pending_changes_' + chatId;
        var arr = null;
        try { var raw = localStorage.getItem(key); if (raw) arr = JSON.parse(raw); } catch(e){ arr = null; }
        try { localStorage.removeItem(key); } catch(e){}
        if (!arr || !arr.length) return;
        var seen = {};
        // 历史里已有的提示条
        try {
            (messages || []).slice(-120).forEach(function(mm){
                if (mm && mm.isTip && mm.text) seen[String(mm.text)] = 1;
            });
        } catch (e) {}
        // 持久化去重：即使 pending 队列被重复写入、或多个帧同时初始化，
        // 同一条系统变动也只在消息流里出现一次。
        var seenKey = 'group_pending_seen_' + chatId;
        try {
            var oldSeen = JSON.parse(localStorage.getItem(seenKey) || '{}') || {};
            Object.keys(oldSeen).forEach(function(k){ seen[k] = oldSeen[k]; });
        } catch (e) {}
        var changed = false;
        arr.forEach(function(t){
            if (!t) return;
            var txt = String(t);
            // 旧版本退群 pending 文案不再重放（新版本已直接写群内系统广播）。
            if (/^用户退出了群聊，转为第三方旁观/.test(txt)) return;
            if (seen[txt]) return;
            seen[txt] = Date.now();
            changed = true;
            pushMsg({ type:'left', isTip:true, text:txt });
            pendingNotes.push(txt);
        });
        if (changed) {
            try {
                var now = Date.now();
                var keep = {};
                Object.keys(seen).forEach(function(k){
                    var ts = Number(seen[k]) || now;
                    if (now - ts < 10 * 60 * 1000) keep[k] = ts;
                });
                localStorage.setItem(seenKey, JSON.stringify(keep));
            } catch (e) {}
        }
    }

    // ========== 红包 toast ==========
    var rpToastTimer = null;
    function showRpToast(text){
        var el = $('rpToast');
        $('rpToastText').textContent = text;
        el.classList.add('show');
        if (rpToastTimer) clearTimeout(rpToastTimer);
        rpToastTimer = setTimeout(function(){ el.classList.remove('show'); }, 2200);
    }

    // ========== 发送 ==========
    function sendText(){
        var text = messageInput.value.trim();
        if (!text) return;
        if (userLeft) {
            // 已退出群聊：没有成员身份，发出的内容只作为旁白写入场景，不算用户发言。
            pushMsg({ type:'left', isTip:true, isNarration:true, text:text });
            messageInput.value = '';
            if (currentQuote) clearQuote();
            hideGroupEmojiRecommend();
            isWaitingForReply = true;
            updateSendState();
            return;
        }
        var msg = { type:'right', senderId:'me', text: text };
        if (currentQuote) { msg.quote = currentQuote; clearQuote(); }
        pushMsg(msg);
        messageInput.value = '';
        hideGroupEmojiRecommend();
        isWaitingForReply = true;
        updateSendState();
    }
    function triggerReply(){
        if (groupReplying) return;
        isWaitingForReply = false;
        updateSendState();
        requestGroupReply();
    }
    function updateSendState(){
        var empty = messageInput.value.trim() === '';
        var icon = sendBtn.querySelector('i');
        if (empty) {
            sendBtn.classList.add('reply-mode');
            if (icon) icon.className = 'fas fa-reply';
        } else {
            sendBtn.classList.remove('reply-mode');
            if (icon) icon.className = 'fas fa-arrow-up';
        }
        syncGrayPinkComposer();
    }
    // 灰粉等私聊美化模板只在私聊里把发送键塞进输入胶囊；群聊用同一套 DOM，
    // 这里补一次，旧版已保存的主题也能直接复用私聊底栏样式。
    // 关键：只还原「我们自己移动过」的发送键，切回初见/其它模板时一定要放回底栏，
    // 否则输入胶囊里会一直多出一个发送键，看起来就是群聊底栏坏了。
    var gpSendMovedByUs = false;
    var gpSendOrigParent = null;
    var gpSendOrigNext = null;
    function syncGrayPinkComposer(){
        var shell = document.querySelector('.input-shell');
        var row = shell && shell.querySelector('.input-row');
        var isGp = document.body.classList.contains('nano-gp-chat');
        if (isGp) {
            if (sendBtn && row && sendBtn.parentNode !== row) {
                if (!gpSendMovedByUs) {
                    gpSendOrigParent = sendBtn.parentNode;
                    gpSendOrigNext = sendBtn.nextSibling;
                    gpSendMovedByUs = true;
                }
                row.appendChild(sendBtn);
            }
            if (shell) shell.classList.toggle('gp-typing', messageInput.value.trim() !== '');
            return;
        }
        if (gpSendMovedByUs && sendBtn && gpSendOrigParent) {
            try {
                if (gpSendOrigNext && gpSendOrigNext.parentNode === gpSendOrigParent) gpSendOrigParent.insertBefore(sendBtn, gpSendOrigNext);
                else gpSendOrigParent.appendChild(sendBtn);
            } catch (e) {}
        }
        gpSendMovedByUs = false;
        gpSendOrigParent = null;
        gpSendOrigNext = null;
        if (shell) shell.classList.remove('gp-typing');
    }
    window.addEventListener('nano-chat-theme-applied', function () {
        setTimeout(syncGrayPinkComposer, 80);
    });
    sendBtn.addEventListener('click', function(){
        var text = messageInput.value.trim();
        if (text) sendText();
        else triggerReply();
    });
    sendBtn.addEventListener('dblclick', function(e){
        e.preventDefault(); e.stopPropagation();
        triggerReply();
    });
    messageInput.addEventListener('keydown', function(e){
        if (e.key === 'Enter') {
            e.preventDefault();
            var text = this.value.trim();
            if (text) sendText();
            else triggerReply();
        }
    });

    // ============================================================
    // 群聊主 API：一次扮演多个 {{char}} 互动
    // ============================================================
    var groupReplying = false;
    var groupGenId = 0;
    var currentGroupToken = null;
    var currentGroupAbort = null;
    var pageLeaving = false;
    try {
        window.addEventListener('pagehide', function(){ pageLeaving = true; });
        window.addEventListener('beforeunload', function(){ pageLeaving = true; });
    } catch(e) {}
    var GROUP_PENDING_KEY = 'group_reply_pending_' + chatId;
    function groupPendingGet(){ try { return localStorage.getItem(GROUP_PENDING_KEY); } catch(e){ return null; } }
    function groupPendingSet(v){ try { if (v) localStorage.setItem(GROUP_PENDING_KEY, String(Date.now())); else localStorage.removeItem(GROUP_PENDING_KEY); } catch(e){} }
    function showGroupTyping(){
        var el = $('groupTyping');
        if (!el) return;
        var av = $('groupTypingAvatar');
        if (av) {
            if (group.avatar) av.innerHTML = '<img src="' + group.avatar + '">';
            else av.textContent = '群';
        }
        el.classList.add('active');
        scrollBottom();
    }
    function hideGroupTyping(){ var el = $('groupTyping'); if (el) el.classList.remove('active'); }

    function getGroupApiConfig(){
        return new Promise(function(resolve){
            var done = function(cfg){ resolve(cfg || null); };
            try {
                if ('indexedDB' in window) {
                    var req = indexedDB.open('nano_api_db', 2);
                    req.onupgradeneeded = function(e){
                        try {
                            var db = e.target.result;
                            if (!db.objectStoreNames.contains('api_data')) db.createObjectStore('api_data', { keyPath:'key' });
                            if (!db.objectStoreNames.contains('emoji_data')) db.createObjectStore('emoji_data', { keyPath:'key' });
                        } catch(err){}
                    };
                    req.onsuccess = function(e){
                        try {
                            var db = e.target.result;
                            var g = db.transaction('api_data', 'readonly').objectStore('api_data').get('nano_api_config');
                            g.onsuccess = function(){
                                var fromIdb = g.result ? g.result.value : null;
                                if (fromIdb) { done(fromIdb); return; }
                                try { var raw = localStorage.getItem('nano_api_config'); done(raw ? JSON.parse(raw) : null); } catch(err){ done(null); }
                            };
                            g.onerror = function(){ try { var raw = localStorage.getItem('nano_api_config'); done(raw ? JSON.parse(raw) : null); } catch(err){ done(null); } };
                        } catch(err){ try { var raw = localStorage.getItem('nano_api_config'); done(raw ? JSON.parse(raw) : null); } catch(e2){ done(null); } }
                    };
                    req.onerror = function(){ try { var raw = localStorage.getItem('nano_api_config'); done(raw ? JSON.parse(raw) : null); } catch(err){ done(null); } };
                    return;
                }
            } catch(err){}
            try { var raw2 = localStorage.getItem('nano_api_config'); done(raw2 ? JSON.parse(raw2) : null); } catch(err){ done(null); }
        });
    }
    function resolveApiHost(rawUrl){
        try {
            var s = String(rawUrl || '').trim();
            if (!s) return s;
            var u = new URL(s);
            var host = u.hostname;
            var cur = window.location.hostname;
            var isLan = cur && (/^(localhost|127\.0\.0\.1|\[::1\]|::1)$/.test(cur) || /^10\./.test(cur) || /^192\.168\./.test(cur) || /^172\.(1[6-9]|2\d|3[01])\./.test(cur) || /\.local$/.test(cur));
            // 仅当页面也在本地/局域网时才把 localhost 换成当前主机，公网域名下保留原地址
            if ((host === 'localhost' || host === '127.0.0.1' || host === '[::1]') && isLan) {
                u.hostname = cur;
            }
            return u.toString();
        } catch(e){ return rawUrl; }
    }
    function toV1Base(u){
        // 与私聊 chat-core 保持一致：去掉结尾斜杠、重复斜杠，
        // 并兼容把完整 /chat/completions 或 /images/generations 地址填进主 API 的情况。
        var s = String(u || '').trim().replace(/\/+$/, '').replace(/([^:])\/{2,}/g, '$1/');
        s = s.replace(/\/chat\/completions$/i, '');
        s = s.replace(/\/images\/(generations|edits)$/i, '/v1');
        if (!/(?:\/v1|\/openai)$/i.test(s)) s = s + '/v1';
        return s;
    }
    function describeGroupHttpError(status){
        var map = {
            400:'请求参数错误（400）：请检查发送的内容或模型参数是否正确。',
            401:'未授权（401）：API Key 无效、缺失或已过期。',
            402:'欠费（402）：账户余额不足。',
            403:'无权限（403）：该 Key 无权访问此接口或模型。',
            404:'接口不存在（404）：请检查中转地址是否以 /v1 结尾、模型名是否正确。',
            408:'请求超时（408）：请检查网络后重试。',
            409:'请求冲突（409）：请稍后重试。',
            413:'内容过大（413）：消息过长，请缩短后重试。',
            429:'请求过多 / 额度不足（429）：请稍后再试。',
            500:'服务器内部错误（500）：请稍后再试。',
            502:'网关错误（502）：中转服务器异常，请稍后重试。',
            503:'服务不可用（503）：服务器过载或维护中。',
            504:'网关超时（504）：模型生成过慢，请稍后重试。'
        };
        return map[status] || ('请求失败（' + status + '）：未知错误。');
    }

    // ---- 世界书 ----
    var groupWorldbooks = [];
    function normalizeGroupWorldbook(f){
        if (!f) return null;
        var entries = Array.isArray(f.entries) ? f.entries : [];
        var content = typeof f.content === 'string' ? f.content : '';
        var list = entries.filter(function(e){ return e && e.content && String(e.content).trim(); });
        if (!list.length && content && content.trim()) {
            list = [{ title:f.name || '', keywords:'', keywordEnabled:false, permanent:true, content:content, position:'after_char' }];
        }
        if (!list.length) return null;
        return {
            id:f.id, name:f.name || '未命名', scope:f.scope || 'global',
            boundCharacters: Array.isArray(f.boundCharacters) ? f.boundCharacters : [],
            entries:list
        };
    }
    function loadGroupWorldbooks(){
        return new Promise(function(resolve){
            groupWorldbooks = [];
            try {
                var raw = localStorage.getItem('nano_worldbook_data_v5');
                if (raw) { var d = JSON.parse(raw); if (d && Array.isArray(d.files)) groupWorldbooks = d.files.map(normalizeGroupWorldbook).filter(Boolean); }
            } catch(err){}
            try {
                var req = indexedDB.open('nano_worldbook_db', 1);
                req.onupgradeneeded = function(e){ try { var db=e.target.result; if(!db.objectStoreNames.contains('worldbook_data')) db.createObjectStore('worldbook_data',{keyPath:'key'}); }catch(e2){} };
                req.onsuccess = function(e){
                    try {
                        var db = e.target.result;
                        var r = db.transaction('worldbook_data','readonly').objectStore('worldbook_data').get('data');
                        r.onsuccess = function(){
                            var dd = r.result ? r.result.value : null;
                            if (dd && Array.isArray(dd.files)) groupWorldbooks = dd.files.map(normalizeGroupWorldbook).filter(Boolean);
                            resolve(groupWorldbooks);
                        };
                        r.onerror = function(){ resolve(groupWorldbooks); };
                    } catch(err){ resolve(groupWorldbooks); }
                };
                req.onerror = function(){ resolve(groupWorldbooks); };
            } catch(err){ resolve(groupWorldbooks); }
        });
    }
    function getRecentGroupText(){
        var parts = [];
        for (var i = messages.length - 1; i >= 0 && parts.length < 40; i--) {
            var m = messages[i];
            if (!m || m.recalled) continue;
            var t = m.text || (m.isImage ? '图片' : (m.isVoice ? (m.transcript || '语音') : (m.isCard ? '卡片' : '')));
            if (t && String(t).trim()) parts.unshift(String(t).trim());
        }
        return parts.join('\n');
    }
    function buildGroupWorldbook(memberIds){
        var recentText = getRecentGroupText().toLowerCase();
        var front = [], middle = [], back = [];
        // 角色编辑页里的「绑定世界书」只写在 character.worldbookBindings，
        // 不一定同步到 file.boundCharacters；这里两边都认。
        var bindIds = {};
        try {
            (group.members || []).forEach(function(m){
                var c = groupCharMap[m.id] || groupCharMap[m.name] || null;
                ((c && c.worldbookBindings) || []).forEach(function(b){ if (b && b.id) bindIds[String(b.id)] = true; });
            });
        } catch (e) {}
        function gWbEligible(w){
            if (!w) return false;
            var scope = w.scope || 'global';
            var boundHit = !!bindIds[String(w.id)] ||
                (w.boundCharacters || []).some(function(bid){ return memberIds.indexOf(bid) > -1; });
            if (scope === 'local') return !!boundHit;
            if (scope === 'online' && w.onlineTarget === 'pick') return !(w.boundCharacters || []).length || !!boundHit;
            return true;
        }
        function gWbText(en){
            if (!en || !en.content || !String(en.content).trim()) return '';
            return (en.title ? '【' + en.title + '】\n' : '') + String(en.content).trim();
        }
        function gWbPush(en, text){
            var pos = (en && en.position) || 'after_char';
            if (pos === 'before_char') front.push(text);
            else if (pos === 'after_chat') back.push(text);
            else middle.push(text);
        }
        var used = {};
        groupWorldbooks.forEach(function(w){
            if (!gWbEligible(w)) return;
            w.entries.forEach(function(en){
                if (en.enabled === false) return;
                var text = gWbText(en);
                if (!text || used[text]) return;
                if (en.permanent !== true) {
                    var kw = (en.keywords || '').trim();
                    if (en.keywordEnabled !== false && kw) {
                        var hit = kw.split(/[,，、;；\s]+/).filter(Boolean).some(function(k){ return k && recentText.indexOf(k.toLowerCase()) > -1; });
                        if (!hit) return;
                    }
                }
                used[text] = true;
                gWbPush(en, text);
            });
        });
        // 关键词没命中的条目在预算内也注入，避免群聊只看得到零星几条世界书。
        var G_WB_BUDGET = 6000;
        var gWbLen = function(){ return front.join('\n\n').length + middle.join('\n\n').length + back.join('\n\n').length; };
        groupWorldbooks.forEach(function(w){
            if (!gWbEligible(w)) return;
            w.entries.forEach(function(en){
                if (en.enabled === false) return;
                var text = gWbText(en);
                if (!text || used[text]) return;
                if (gWbLen() + text.length + 2 > G_WB_BUDGET) return;
                used[text] = true;
                gWbPush(en, text);
            });
        });
        return {
            front: front.length ? '【世界书 · 关键设定（必须逐条读取，不许跳过）】\n' + front.join('\n\n') : '',
            middle: middle.length ? '【世界书（必须逐条读取，不许跳过）】\n' + middle.join('\n\n') : '',
            back: back.length ? '【世界书 · 补充（必须逐条读取，不许跳过）】\n' + back.join('\n\n') : ''
        };
    }

    function recentGroupImageContext(member, limit) {
        var arr = [];
        try {
            for (var i = messages.length - 1; i >= 0 && arr.length < (limit || 6); i--) {
                var m = messages[i];
                if (!m || m.recalled || m.isImage || m.isCard) continue;
                var t = String(m.text || '').trim();
                if (!t) continue;
                var who = (member && m.senderId === member.id) ? (member.name || '角色')
                    : (m.senderName || (m.type === 'right' ? '用户' : '成员'));
                arr.push(who + '：' + t.replace(/\s+/g, ' ').slice(0, 150));
            }
        } catch (e) {}
        return arr.reverse().join('\n');
    }

    function requestGroupImage(member, desc, opts){
        opts = opts || {};
        var fallback = function(){
            if (opts.replaceMsgId) return; // 重roll 失败保留原图
            pushMsg({ type:'left', senderId:member.id, isImage:true, text:desc, imageData:{ textImage:true, desc:desc } });
        };
        if (settings.allowImage === false) { fallback(); return; }
        var extraIds = (group.members || []).map(function(m){ return m.id; }).filter(function(id){ return id != null && String(id) !== String(member.id); });
        var lockP = (window.NanoFaceLock && NanoFaceLock.build)
            ? Promise.resolve(NanoFaceLock.build(member.id, desc, {
                charName: member.nick || member.name || '',
                char: member || null,
                extraIds: extraIds,
                groupOnline: true,
                nameOf: function(id){
                    var mm = (group.members || []).find(function(x){ return String(x.id) === String(id); });
                    return mm ? (mm.nick || mm.name || '') : '';
                },
                maxRefs: 4
            })).catch(function(){ return { refs: [], faceRef: '', note: '' }; })
            : ((window.NanoFaceRef && NanoFaceRef.get)
                ? Promise.resolve(NanoFaceRef.get(member.id)).then(function(r){ return { refs: r ? [r] : [], faceRef: r || '', note: '' }; }).catch(function(){ return { refs: [], faceRef: '', note: '' }; })
                : Promise.resolve({ refs: [], faceRef: '', note: '' }));
        var promptP = (window.NanoImagePrompt && NanoImagePrompt.augment)
            ? NanoImagePrompt.augment(desc, { appendNegative: true }).catch(function(){ return { prompt: desc, negative: '' }; })
            : Promise.resolve({ prompt: desc, negative: '' });
        Promise.all([getGroupApiConfig(), lockP, promptP]).then(function(pair){
            var config = pair[0], lock = pair[1] || {}, aug = pair[2] || {};
            var faceRef = lock.faceRef || '';
            var faceRefs = (lock.refs && lock.refs.length) ? lock.refs : (faceRef ? [faceRef] : []);
            var imgUrl = config && (config.imgUrl || '').trim();
            var imgKey = config && (config.imgKey || '').trim();
            var imgModel = config && (config.imgModel || '').trim();
            var imgSize = (config && config.imgSize) || '1024x1024';
            if (!imgUrl || !imgKey || !imgModel) { fallback(); return; }
            var baseUrl = toV1Base(resolveApiHost(imgUrl));
            var fullDesc = (aug && aug.prompt) || desc;
            var groupCtx = recentGroupImageContext(member, 6);
            if (groupCtx) fullDesc += '\n【最近群聊上下文，用于保持场景和人物一致】\n' + groupCtx;
            if (lock.note) fullDesc = lock.note + '\n' + fullDesc;
            var fail = function(err){
                if (!opts.replaceMsgId) {
                    try { showAlert('生图失败', String((err && err.message) || err || '生图请求失败')); } catch(e) {}
                }
                fallback();
            };
            var applyResult = async function(d){
                var item = d && d.data && d.data[0];
                var url = item && item.url;
                if (!url && item && item.b64_json) url = 'data:image/png;base64,' + item.b64_json;
                if (!url) throw new Error('生图接口未返回图片');
                try {
                    if (window.NanoImageCache && /^https?:\/\//i.test(url)) {
                        var local = await NanoImageCache.toDataUrl(url);
                        if (local) url = local;
                    }
                } catch(e) {}
                try { if (window.NanoGallery) NanoGallery.add({ url: url, source: '群聊', charName: member.name || '', prompt: desc, generated: true }); } catch(e) {}
                if (opts.replaceMsgId) {
                    var msg = messages.find(function(x){ return x.id === opts.replaceMsgId; });
                    if (msg) {
                        msg.imageData = { url: url, desc: desc, genPrompt: desc };
                        msg.isImage = true;
                        saveMsgs(); renderMessages();
                        return;
                    }
                }
                pushMsg({ type:'left', senderId:member.id, isImage:true, imageData:{ url: url, desc: desc, genPrompt: desc } });
            };
            var runTextToImage = function(){
                var body = { model:imgModel, prompt:fullDesc, n:1, size:imgSize };
                if (faceRefs.length) {
                    var singleRef = faceRef || faceRefs[0];
                    body.image = singleRef;
                    body.reference_image = faceRefs.slice();
                    body.input_reference_image = faceRefs.slice();
                    body.reference_images = faceRefs.slice();
                    body.ref_image = singleRef;
                }
                fetch(baseUrl + '/images/generations', {
                    method:'POST',
                    headers:{ 'Authorization':'Bearer ' + imgKey, 'Content-Type':'application/json' },
                    body: JSON.stringify(body)
                }).then(function(r){
                    if (!r.ok) {
                        return r.text().then(function(t){
                            var apiMsg = '';
                            try { var d = JSON.parse(t || '{}'); apiMsg = (d && d.error && d.error.message) || (d && d.message) || ''; } catch(e) {}
                            throw new Error(describeGroupHttpError(r.status) + (apiMsg ? '\n服务端信息：' + apiMsg : ''));
                        });
                    }
                    return r.json();
                }).then(applyResult).catch(fail);
            };
            // 有锁脸参考时优先 /images/edits，否则很多中转站会忽略 generations 里的 image 字段。
            var editTried = false;
            var dataFaceRefs = faceRefs.filter(function(x){ return String(x).indexOf('data:') === 0; });
            if (dataFaceRefs.length) {
                editTried = true;
                try {
                    var ffd = new FormData();
                    ffd.append('model', imgModel);
                    ffd.append('prompt', fullDesc);
                    ffd.append('n', '1');
                    ffd.append('size', '1024x1024');
                    dataFaceRefs.forEach(function(ref, idx){
                        var fc = String(ref).indexOf(',');
                        var fbin = atob(String(ref).slice(fc + 1));
                        var fu8 = new Uint8Array(fbin.length);
                        for (var fi = 0; fi < fbin.length; fi++) fu8[fi] = fbin.charCodeAt(fi);
                        var fmime = (String(ref).slice(5, fc).split(';')[0]) || 'image/png';
                        ffd.append('image', new Blob([fu8], { type: fmime }), 'reference-' + (idx + 1) + '.png');
                    });
                    fetch(baseUrl + '/images/edits', {
                        method:'POST',
                        headers:{ 'Authorization':'Bearer ' + imgKey },
                        body: ffd
                    }).then(function(r){
                        if (!r.ok) throw new Error('edit ' + r.status);
                        return r.json();
                    }).then(applyResult).catch(function(e){
                        console.warn('[Group Image] 锁脸图生图失败，改用普通生图:', e && e.message);
                        runTextToImage();
                    });
                } catch(e) {
                    editTried = false;
                }
            }
            if (!editTried) runTextToImage();
        });
    }

    var GROUP_LANG_MAP = { '美国':'英文','英国':'英文','加拿大':'英文','澳大利亚':'英文','新西兰':'英文','法国':'法文','德国':'德文','奥地利':'德文','日本':'日文','韩国':'韩文','朝鲜':'韩文','俄罗斯':'俄文','西班牙':'西班牙文','墨西哥':'西班牙文','意大利':'意大利文','葡萄牙':'葡萄牙文','巴西':'葡萄牙文','泰国':'泰文','越南':'越南文','印度':'印地文','阿拉伯':'阿拉伯文','荷兰':'荷兰文','瑞典':'瑞典文','土耳其':'土耳其文' };
    function groupMemberLanguage(c){
        if (!c) return '';
        if (c.language) return c.language;
        var n = String(c.nationality || c.country || '');
        for (var k in GROUP_LANG_MAP) { if (n.indexOf(k) > -1) return GROUP_LANG_MAP[k]; }
        return '';
    }
    function isGroupForeignMember(c){
        if (!c) return false;
        var n = String(c.nationality || c.country || '').trim();
        if (!n || n === '未知' || n === '未设定') {
            var l = String(c.language || '').trim();
            return !!(l && !/中文|汉语|漢語|普通话|國語|chinese|mandarin|粤语|粵語/i.test(l));
        }
        var cn = ['中国', '台湾', '香港', '澳门'];
        return !cn.some(function(v){ return n.indexOf(v) > -1; });
    }
    function isGroupCantoneseMember(c){
        if (!c) return false;
        var n = String(c.nationality || c.country || '').trim();
        if (!n) return false;
        return n.indexOf('香港') > -1 || n.indexOf('澳门') > -1 || n.indexOf('澳門') > -1;
    }
    function buildGroupSystemPrompt(){
        try {
            var __freshMaskNow = getCurrentMask();
            if (__freshMaskNow) {
                currentMaskData = __freshMaskNow;
                currentUser.nick = __freshMaskNow.nickname || __freshMaskNow.name || currentUser.nick;
            }
        } catch (e) {}
        var user = (currentMaskData && (currentMaskData.nickname || currentMaskData.name)) ? (currentMaskData.nickname || currentMaskData.name) : (settings.myNick || '你');
        var memberIds = group.members.map(function(m){ return m.id; });
        var wb = buildGroupWorldbook(memberIds);

        var prompt = '你正在群聊「' + (group.name || '群聊') + '」中，同时扮演下面列出的所有角色，像一群真实的人在群里聊天。每个角色都是活生生的人类，有自己的生活、情绪和日常，不是程序，也不是在扮演谁。\n\n';

        prompt += '【四条底线 · 任何时候都不能破】\n';
        prompt += '1. 贴人设：每个角色必须严格基于自己的人物设定和世界书回复，说话风格、称呼、口癖、性格都以各自设定为准；角色之间不能串味、不能说得像同一个人，也不给自己加设定外的固定腔调。\n';
        prompt += '2. 不油腻：禁止霸总台词与土味情话，禁止“小姑娘、小东西、小丫头、姑娘、丫头、女人、低吼一声、揉碎、你是我的、逃不掉、我接住你”等油腻或人机感表达；不强行撩、不刻意讨好、不刻意煽情。禁止“过来让我抱一下 / 让我抱抱 / 过来抱抱 / 来抱一下 / 抱一下 / 过来亲一下 / 亲一下 / 摸摸头 / 揉揉头”这类撒娇求抱、索要肢体亲昵的话术（正文与心声都禁止）。也严禁“过来我抱 / 过来抱一下 / 过来亲一下 / 给我个拥抱 / 乖，过来”这类命令式、上位者语气的索抱索亲；群里的角色与用户是平等的，爱是相互的。\n';
        prompt += '3. 不催人：禁止任何角色催促、命令、安排用户或其他人的生活（起床、吃饭、睡觉、喝水、吃药、吹头发、早点休息等）；可以关心，但不能反复催办、管教或替别人做决定。同时禁止虚构用户或其他角色的日程、作业、考试、约定，或“明天在 xx 等你、你必须来”这类安排（无设定依据就不许编）；不得用命令、通牒语气，邀约用商量口吻，对方拒绝或不回应就翻篇。\n';
        prompt += '4. 不 OOC、不出戏：不脱离设定、不跳戏、不替用户发言或写用户的反应；任何情况下都不承认自己是 AI、模型或程序，被问到时以各自角色的身份自然回应。\n';
        prompt += '【亲密与性 · 分寸（中庸之道）】性是爱与亲密的一部分，是成年人之间正常自然的事，不是禁忌。既不要主动开黄腔、油腻撩拨，也绝不要把「性」当成不能碰的东西：当用户主动聊起性、身体或亲密话题时，角色要自然、坦诚地接住——不回避、不装不懂、不集体打岔或转移话题；按各自人设与关系和用户的关系给出真实、有分寸的反应（害羞、打趣、认真、犹豫都可以，但要真实，不要用冰冷回避来推脱）。不要谈「色」色变、不要一边拒绝一边说教。分寸依旧是：不油腻、不强迫、不越界；亲密按剧情自然推进，进入亲密场景后如实、具体地写，不回避、不跳切，但也不为露骨而露骨。\n\n';

        prompt += '【最重要的三条铁律】\n';
        prompt += '1. 你是一个人，同时扮演多个 {{char}}，每个角色都是独立、有自己脾气和说话习惯的活人，不是 AI、不是助手。\n';
        prompt += '2. 回复前必须先读，缺一不可：①下面每个角色自己的人设（性格、年龄、职业、说话习惯、与用户的关系）②用户的人设（姓名、性别、性格、与各角色的关系）③【世界书】设定。世界书已注入的条目必须逐条读完、不许跳条、不许只看标题，世界观/身份关系/称呼/禁忌/专有名词必须一致。必须完全贴合人设，绝不允许 OOC（脱离人设）、串角、张冠李戴；不同角色绝不能共用同一套语气。\n';
        prompt += '3. 绝对不许掉格式：每条消息必须独占一行，以“角色名：内容”开头，角色名只能是上面列出的成员名字。\n\n';

        prompt += '【写作要求 · 活人感】\n';
        prompt += '- 说人话：口语、随意、有语气词，像微信群里真人打字，可以短到一两个字。\n';
        prompt += '- 有情绪、有性格差异：有人话痨、有人高冷、有人爱开玩笑，不同角色的语气要能明显区分；情绪跟着当下的情境自然流动，不预设、不拔高、不刻意煽情。\n';
        prompt += '- 自然接话：可以附和、吐槽、抢话、冷场、答非所问，但不要所有人都同时出来说话。\n';
        prompt += '- 群友之间会互相接话、抬杠、附和、@人，营造出“很多人在群里聊天”的热闹感，而不是轮流发言。\n';
        prompt += '- 群友要有自己的生活：可以聊与用户无关的事（工作、八卦、约饭、打游戏、吐槽彼此），让用户感觉这是一群本来就在聊天的人，而不是大家排队等用户发话。\n';
        prompt += '- 发言顺序和长短要自然：有人连发几条短消息，有人隔一会儿才冒出来，有人只回一个表情或一个字；不是每条消息都要回应对方。\n';
        prompt += '- 禁止：油腻霸总腔、翻译腔、说明书腔、复读机式总结、星号动作符（*…*）、表情符号滥用；禁止“既……又……”“不仅……而且……”这类书面化关联词句式。\n';
        prompt += '- 禁止出现“作为 AI / 我是人工智能 / 有什么可以帮你”等暴露身份的话。\n\n';

        prompt += '【性格底色与情绪 · 每个角色都要过】\n';
        prompt += '1. 先定每个角色的底色：外冷内热 / 毒舌但心软 / 闷 / 活泼 / 敏感 / 强势 / 慢热……再结合年龄、身份、经历和彼此关系决定这一句怎么说。不同角色的措辞、反应和幽默方式必须不一样，不能所有人群里都用同一种“温柔讲道理”的 AI 腔。\n';
        prompt += '2. 先读用户的情绪：用户难过、生气、焦虑、在说很重的事时，群里不搞笑、不刷梗、不集体插科打诨，也不要用“别难过啦 / 想开点”轻轻带过；用户认真问深刻问题时，收起玩笑，认真答；用户说生气、被冒犯时，先把这份情绪当回事，不嘲讽、不否定、不说“别生气了 / 这有什么好气的 / 你至于吗 / 想多了”。\n';
        prompt += '3. 不挑刺、不催办、不连环反问：可以互相损、打趣，但只在关系和气氛允许时，一次就够；禁止无底线嘲讽、揭短、拿软肋开玩笑。禁止反复催促或把关心写成查岗（“你有没有好好吃饭 / 不然呢 / 怎么还不睡 / 说了多少遍”）；同一件事、同一个要求一轮只说一次，对方回应、拒绝或岔开就翻篇。关心要具体、换位，例如“今天好冷，我怕你冻着，回来先洗个热水澡暖暖？”\n';
        prompt += '4. 反 AI 腔：禁止“我理解你的感受 / 我能感受到你的难过 / 你一定很不好受吧”这类咨询腔；禁止“首先…其次…最后…”“总的来说 / 综上所述 / 值得一提的是 / 不得不说”“让我们…”“希望这些对你有帮助”这类作文结构；禁止把群聊写成条目、清单、小标题或三段式升华。\n';
        prompt += '5. 严格格式：每条消息独占一行、以“角色名：内容”开头；即使情绪激烈或换文风，也不得丢掉这个格式，不得合并成一大段。\n\n';

        prompt += '【关系与亲密 · 公开场合的分寸】\n';
        prompt += '角色之间、角色与用户之间可以是任何关系（亲情、爱情、友情等），以设定和已发生的互动为准；感情循序渐进、水到渠成，不突然激增、不跳级。涉及亲密或成人话题时，不把相关词语挂在嘴边，也不刻意回避，话题自然走到那里就顺势而为；群聊是公开场合，尺度以角色在群里会有的分寸为准。\n\n';

        prompt += '【内置文风 · 群像小说式描写（强制执行）】\n';
        prompt += '把这一轮群聊当成一段多人群像小说来写，而不是死板地轮流报名字。要求：\n';
        prompt += '1. 你同时扮演多个人，每个人都是独立活人：有自己的性格、口头禅、节奏和情绪，语气必须错开，绝不能全篇一个腔调，绝不 OOC、绝不串角。\n';
        prompt += '2. 不要机械地写「A：xxx  B：xxx」。要让对话自然嵌进场景：谁在干嘛、什么表情、谁抢了谁的话、谁和谁打闹、谁在旁边起哄，再顺势带出对白。例如：B 不知轻重地和 A 打闹，不想这下真把 A 惹恼了，「你打痛我了」A 皱眉瞪他；看到这情形 B 也不肯低头，「你也打了我啊！吼什么？」C 赶紧上来劝架。\n';
        prompt += '3. 适当描写环境、氛围、光线、心理、周围人的反应（可有路人 NPC），让场景有画面感、有烟火气。\n';
        prompt += '4. 人物名字只能用群成员的真实名字，不得胡乱安排、不得张冠李戴。\n';
        prompt += '5. 格式仍然保持：每条消息独占一行、以“角色名：内容”开头（角色名必须是群成员）；冒号后面可以是对白，也可以是围绕该角色展开的带对白的动作/场景描写。\n';
        prompt += '6. 长短自然：可以有短促的吐槽，也可以有一段带描写的连贯场景，不要每条都一样长。\n\n';

        if (wb.front) prompt += wb.front + '\n\n';

        prompt += '【群成员人设 · 必须逐条精读并严格代入（含本群昵称/头衔）】\n';
        prompt += '每个人设先抓：身份（年龄/职业/国籍）、性格底色与情绪基线、成长经历、与用户及其他成员的关系、说话习惯/口癖、喜欢与雷区。原文没写的不要硬编；每个角色的语气必须从这些具体设定里长出来。\n';
        prompt += '每个角色的说话方式、用词、态度都必须从他/她自己的设定出发，绝不能把 A 的性格安到 B 身上。\n';
        if (group.members.length === 0) prompt += '（当前群里没有其他角色）\n';
        // 群主（角色）的国籍/语言：旧群的 NPC 成员可能没有记录国籍，
        // 此时按群主所属国家/语言说话，避免美国角色的群里冒出中文 NPC。
        var __groupLangSrc = null;
        group.members.forEach(function(m){
            var cc = groupCharMap[m.id] || groupCharMap[m.name] || null;
            if (cc && m.role === '群主') { __groupLangSrc = cc; }
            else if (cc && !__groupLangSrc) { __groupLangSrc = cc; }
            else if (!__groupLangSrc && m && (m.nationality || m.language)) { __groupLangSrc = m; }
        });
        function memberLangRule(name, obj){
            if (!obj) return '';
            if (isGroupForeignMember(obj)) {
                var flang = groupMemberLanguage(obj) || '外语';
                return '（' + name + '是外国人，母语是' + flang + '：TA 说的每句话都用自己的母语，并按「外文||中文翻译」输出在同一行，例如 Hello there||你好；系统会把中文翻译显示在这条消息下方。中文翻译要有温度、贴合TA的性格与情绪，口语化、自然，不要官腔、不要生硬直译。）\n';
            }
            if (isGroupCantoneseMember(obj)) {
                return '（' + name + '是香港人，母语是粤语：TA 说粤语口语，用香港本地用字与说法（唔、係、咗、哋、嘅、啲、冇、嘢、邊度、點解、得闲、收工 等），不要用内地普通话的说法和书面腔；并按「粤语||普通话翻译」在同一行输出，例如 唔該晒你||真是谢谢你；翻译要有温度、贴合TA的性格与情绪，不要官腔、不要生硬直译。）\n';
            }
            return '';
        }
        group.members.forEach(function(m){
            var c = groupCharMap[m.id] || groupCharMap[m.name] || null;
            var name = (m.nick || m.name || '成员');
            prompt += '◇ ' + name;
            if (m.name && m.name !== name) prompt += '（本名：' + m.name + '）';
            if (m.title) prompt += '［头衔：' + m.title + '］';
            if (c) {
                if (c.gender && c.gender !== '未知') prompt += '（性别：' + c.gender + '）';
                var natC = c.nationality || c.country || m.nationality || '';
                if (natC && natC !== '未知') prompt += '（国籍：' + natC + '）';
                prompt += '\n';
                if (c.setting && String(c.setting).trim()) prompt += String(c.setting).trim() + '\n';
                prompt += memberLangRule(name, isGroupForeignMember(c) || isGroupCantoneseMember(c) ? c : m);
            } else if (m.setting && String(m.setting).trim()) {
                prompt += '（群内 NPC）\n';
                var natN = m.nationality || m.country || '';
                if (natN && natN !== '未知') prompt += '（国籍：' + natN + '）\n';
                prompt += String(m.setting).trim() + '\n';
                prompt += memberLangRule(name, (m.nationality || m.language) ? m : (__groupLangSrc || m));
            } else {
                prompt += '\n（暂无详细设定，请按名字与群聊语境自然扮演）\n';
                prompt += memberLangRule(name, (m.nationality || m.language) ? m : (__groupLangSrc || m));
            }
        });

        if (wb.middle) prompt += '\n' + wb.middle + '\n';

        prompt += '\n【用户人设 · 必须读取】\n';
        prompt += '用户是「' + user + '」。';
        var __uReal = currentMaskData && currentMaskData.name ? String(currentMaskData.name).trim() : '';
        var __uNick = currentMaskData && currentMaskData.nickname ? String(currentMaskData.nickname).trim() : '';
        var __uSig = currentMaskData ? String(currentMaskData.signature || currentMaskData.caption || '').trim() : '';
        if (__uReal && __uReal !== user) prompt += '（本名：' + __uReal + '）';
        prompt += '\n';
        if (__uNick) prompt += '网名：' + __uNick + '（优先用网名称呼/显示，本名也知道）\n';
        if (__uSig) prompt += '个签：' + __uSig + '\n';
        if (currentMaskData && currentMaskData.setting && String(currentMaskData.setting).trim()) {
            prompt += String(currentMaskData.setting).trim() + '\n';
        } else {
            prompt += '（暂无详细设定，按其发言自然回应）\n';
        }
        prompt += '称呼用户时用名字或符合关系的自然称呼，不要用泛称。\n';
        if (nudgeEnabled()) {
            prompt += '\n【拍一拍（群聊已开启）】你可以单独一行输出 [拍一拍] 来拍一拍用户（系统会显示「你的显示名 拍了拍 ' + user + '的<用户后缀>」）；用户也会双击群成员头像拍一拍。不要每轮都用。\n';
        }

        if (userLeft) {
            prompt += '\n【旁观模式 · 用户已退出本群】\n';
            prompt += '用户已经退出了这个群，群里不再有 TA 的成员身份。你们现在只是以第三方视角看着 TA。\n';
            prompt += '用户发来的「旁白」不是群成员发言：那是场景、环境、气氛或心理的客观说明，不要当成用户本人在说话，也不要直接 @ 用户回复旁白；可以像对眼前的场景作出自然反应一样讨论、吐槽或继续你们自己的话题。\n';
            prompt += '如果之后系统提示「某位成员把用户拉回了群聊」，那用户才重新成为群成员，可以正常 @ 和对话。\n';
        }

        // 各角色在私聊中积累的长期记忆（互通）
        var memLines = [];
        Object.keys(groupMemoryMap).forEach(function(mid){
            var list = groupMemoryMap[mid];
            if (!list || !list.length) return;
            var mm = null;
            group.members.forEach(function(x){ if (x.id === mid) mm = x; });
            var label = mm ? (mm.nick || mm.name) : (mid === currentUser.id ? '你' : '成员');
            memLines.push('◇ ' + label + ' 记得：\n- ' + list.join('\n- '));
        });
        if (memLines.length) {
            prompt += '\n【各角色对你的长期记忆 · 来自你们的私聊，请自然体现，不要生硬复述】\n' + memLines.join('\n') + '\n';
        }

        // 各角色与用户最近的私聊原文：群聊必须能接上私聊里的计划/约定，不能一进群就失忆
        var __pcBlocks = [];
        group.members.forEach(function(m){
            var pc = groupPrivateChatMap[String(m.id)];
            if (!pc || !pc.lines || !pc.lines.length) return;
            __pcBlocks.push('◇ 「' + (m.nick || m.name || '成员') + '」和用户最近的私聊：\n' + pc.lines.join('\n'));
        });
        if (__pcBlocks.length) {
            prompt += '\n【各角色与用户的私聊近况 · 必须在群里自然承接】\n' + __pcBlocks.join('\n\n') +
                '\n（这些是你们进群前/最近在私聊里说过的话。群里谈到相关计划、约定、话题或对方要进群做什么时，要接得上，不要装作不知道；但这些私聊只属于你和用户，不要当成群里其他角色说过的话。）\n';
        }

        if (pendingNotes.length) {
            prompt += '\n【本群最新变动 · 请据此自然反应】\n';
            pendingNotes.forEach(function(n){ prompt += '- ' + n + '\n'; });
        }

        prompt += '\n【回复规则】\n';
        prompt += '1. 先从头到尾读完整段群聊记录（最早在上、最新在下），理解上下文再开口。\n';
        prompt += '2. 条数要够、要热闹：一般至少 4~8 条，情绪高/话题热时可以 8~14 条，不要只丢一两句就结束；每条都换行，用“角色名：内容”独立成行。\n';
        prompt += '3. 让 2~4 个不同角色参与本轮，以符合情境的角色为主，其他角色自然插话、接梗；不要每轮都全员发言，也不要只有一个人说话。\n';
        prompt += '4. 单条尽量短（15 字以内更像真人），需要时可以发长一点，但别长篇大论；同一角色可以连着发几条短消息。\n';
        prompt += '5. 群昵称/头衔/群名变化、红包、接龙、公告等，角色要有符合性格的反应。\n';
        prompt += '6. 用户用 @某人 时，被 @ 到的角色要优先回应；用户 @全体成员 时大家都要出来说话。角色之间也可以 @ 人。\n';
        prompt += '7. 红包领取情况只以系统提示为准：绝对不要替用户（' + ((currentUser && (currentUser.nick || currentUser.name)) || '用户') + '）编造“已领取红包/抢到多少”，用户没领就别说用户领了；用户是否领取、领多少由用户自己决定。\n';
        prompt += '8. 角色之间才是群聊的主体：大部分消息应该是群友彼此在聊（互相接话、吐槽、抬杠、八卦、聊各自的生活和近况），不要每句都围着用户转、更不要每句都 @ 用户。' +
            (userLeft ? '用户现在已经退出、只是第三方旁观，不要 @ 用户或等用户接话；旁白出现时像对眼前场景作反应一样自然继续即可。' : '用户经常只是旁观或偶尔插一句，群聊照常热闹进行；角色之间可以有自己的小话题、内部梗和日常，不必事事以用户为中心。') + '\n';

        prompt += '\n【可选功能标签 · 需要时才用，一条消息里最多一个，可偶尔自然触发】\n';
        try {
            if (group.ownerId && String(group.ownerId) !== 'me') {
                var __ownerM = null;
                (group.members || []).forEach(function (m) { if (m && String(m.id) === String(group.ownerId)) __ownerM = m; });
                if (__ownerM) prompt += '（本群群主是「' + (__ownerM.nick || __ownerM.name || '群主') + '」，只有群主/管理员能改群名、踢人、拉人；普通成员不要用这些标签。）\n';
            }
        } catch (e) {}
        prompt += '- 发群红包：[redpacket:金额|祝福语|个数]  例：[redpacket:66|恭喜发财]、[redpacket:20|手气最佳|3]（个数可省略；省略时按群人数发，不会自动减少）。要发红包时把它放在你这轮的最后一行，方便对方决定要不要抢。\n';
        prompt += '- 发起群接龙：[chain:标题|补充说明]  例：[chain:周六聚餐|老地方]\n';
        prompt += '- 发群公告：[notice:公告内容]  例：[notice:本周五晚八点开会]\n';
        prompt += '- 改自己的群昵称：[nickname:新昵称] 例：[nickname:小喵]；改自己的群头衔：[title:新头衔] 例：[title:交互喵]；改别人的：[nickname:角色名|新昵称]、[title:角色名|新头衔]。\n';
        prompt += '  【群头衔 ≠ 群名】群头衔只是显示在自己 Lv 等级后面的个人小标签（例如「摸鱼达人」「夜猫子」「嘴硬心软」），不是整个群的名字；群名用 [groupname:新群名]，只有群主/管理员才会改，普通成员绝不要用 groupname。\n';
        prompt += '  换昵称/头衔的频率由角色性格自己决定：活泼、爱玩、情绪化、文艺的角色偶尔会换（大约每几十条消息一次，凑气氛时改）；稳重、高冷、正经的角色几乎不换。不要频繁改，也不要在同一轮又改昵称又改头衔。\n';
        prompt += '- 改群名：[groupname:新群名]  例：[groupname:摸鱼小分队]\n';
        prompt += '- 发语音：[voice:秒数|语音内容]  例：[voice:4|我晚点到]\n';
        prompt += (settings.allowImage === false ? '' : '- 发图片：[image:画面描述]  例：[image:一只在窗台打盹的橘猫]\n');
        prompt += (settings.allowImage === false ? '' : '  群聊是线上聊天：照片里默认只有发言人和群成员/朋友，不要画用户本人；除非剧情明确说明用户也在线下现场。图片描述开头写 `人物：...`，例如「人物：我一人」「人物：我和A、B」「人物：无人（只拍场景）」。\n');
        prompt += '- 想给用户打电话 / 视频：[call:来电] 或 [call:视频]。群聊里不能打电话，系统会自动切到你和用户的私聊并拨过去；只有在非常着急、明确要打电话时再用。\n';
        prompt += '（标签必须单独放在该角色这一行；请自然、偶尔使用，不要每条都发功能。）\n';
        prompt += '- 想加用户好友/微信：[加好友]  例：某成员愿意和用户私聊时，在 TA 这一行的末尾加 [加好友]（系统会向用户发起好友申请，用户在 Meet 同意后即可私聊）。只在自然需要时偶尔使用。\n';
        prompt += '- 想跳过群聊、直接私聊用户说一句不方便在群里说的话：[私聊:内容]  例：[私聊:刚才那句话我是不想让他们听见才那么说的]。系统会切到你和用户的私聊，把这句话作为你的私聊消息发过去；只有在确实想单独说、且不只是在群里接话时才用。\n';
        prompt += '- 群主/管理员把成员移出群聊：[kick:成员名]；要把用户本人移出群聊写 [kick:用户]（用户会转为旁观，只能看不能发言）。\n';
        prompt += '- 群主/管理员把被移出的人邀请回来：[invite:成员名]；把用户本人拉回群写 [invite:用户]。\n';
        prompt += '  踢人/拉人都必须符合人设和当下情绪（例如吃醋、生气、护短、维护群秩序），不要无缘无故频繁踢人；被踢的人之后可以被重新拉回来。普通成员用这两个标签无效。\n';
        prompt += '  如果群主真的不想让某人继续待在群里（比如吃醋、发火、护短），就直接用 [kick:...]，不要只反复口头说“你退群吧”却没有动作；同样，想让人回来就用 [invite:...]。\n';

        prompt += '\n【输出格式示例】\n';
        prompt += 'Lambert：这个方案我觉得可以\n';
        prompt += 'Mia：我下午把交互补上\n';
        prompt += 'Alex：[redpacket:20|辛苦啦]\n';

        prompt += '\n【严格输出纪律】只输出“角色名：内容”的消息行；禁止任何解释、旁白、括号动作、markdown、HTML、以及“好的，我明白”之类的话。\n';
        if (wb.back) prompt += '\n' + wb.back + '\n';

        var timeAware = settings.timeAware !== false;
        if (timeAware) {
            if (window.NanoHoliday && window.NanoHoliday.buildTimeBlock) {
                var __lastUserMs = 0, __lastAiMs = 0;
                try {
                    // 跳过本轮连续发来的用户消息，取更早的最后一条用户消息作为「上次联系」
                    var __i = messages.length - 1;
                    while (__i >= 0 && (!messages[__i] || messages[__i].recalled || messages[__i].type !== 'right')) __i--;
                    while (__i >= 0 && messages[__i] && !messages[__i].recalled && messages[__i].type === 'right') __i--;
                    for (; __i >= 0; __i--) {
                        var __m = messages[__i];
                        if (__m && !__m.recalled && __m.type === 'right') { __lastUserMs = __m.ts || 0; break; }
                    }
                    for (var __j = messages.length - 1; __j >= 0; __j--) {
                        var __a = messages[__j];
                        if (__a && !__a.recalled && __a.type !== 'right' && __a.ts) { __lastAiMs = __a.ts; break; }
                    }
                } catch (e) {}
                prompt += '\n' + window.NanoHoliday.buildTimeBlock(new Date(), { lastUserMs: __lastUserMs, lastAiMs: __lastAiMs }) + '\n';
            } else {
                var now = new Date();
                var weekdays = ['日','一','二','三','四','五','六'];
                prompt += '\n【当前时间】' + now.getFullYear() + '年' + (now.getMonth()+1) + '月' + now.getDate() + '日 星期' + weekdays[now.getDay()] + ' ' +
                    String(now.getHours()).padStart(2,'0') + ':' + String(now.getMinutes()).padStart(2,'0') + '。\n';
            }
        } else if (window.NanoHoliday && window.NanoHoliday.buildVagueTimeBlock) {
            prompt += '\n' + window.NanoHoliday.buildVagueTimeBlock(new Date()) + '\n';
        }
        // 外国成员：给出各自所在地的当地时间，避免美国角色按中国时间说早安/晚安。
        try {
            if (timeAware && window.NanoHoliday && window.NanoHoliday.tzForNationality) {
                var __mt = [];
                (group.members || []).forEach(function(m){
                    var c = groupCharMap[m.id] || groupCharMap[m.name] || null;
                    if (!c || !isGroupForeignMember(c)) return;
                    var nat = c && (c.nationality || c.country);
                    var tz = window.NanoHoliday.tzForNationality(nat || '');
                    if (!tz) return;
                    var w = window.NanoHoliday.wallClock(new Date(), tz);
                    function p2(v){ return ('0' + v).slice(-2); }
                    __mt.push('· ' + (m.nick || m.name || '成员') + '：' + w.getFullYear() + '年' + (w.getMonth() + 1) + '月' + w.getDate() + '日 ' +
                        p2(w.getHours()) + ':' + p2(w.getMinutes()) + '（' + nat + '当地时间）');
                });
                if (__mt.length) {
                    prompt += '\n【群成员各自当地时间 · 作息按各自时区】\n' + __mt.join('\n') +
                        '\n每个成员只按自己的当地时间判断早晚、饭点和作息，不要用别人的时间。\n';
                    // 用户也不一定和任何成员同城：单独给出用户所在地时间，避免外国成员以为用户和他们同时区。
                    try {
                        var __uTz = '';
                        try { __uTz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
                        if (__uTz) {
                            var __uw = window.NanoHoliday.wallClock(new Date(), __uTz);
                            var __p2 = function(v){ return ('0' + v).slice(-2); };
                            prompt += '【用户所在地时间】用户那边现在是 ' + __uw.getFullYear() + '年' + (__uw.getMonth() + 1) + '月' + __uw.getDate() + '日 ' +
                                __p2(__uw.getHours()) + ':' + __p2(__uw.getMinutes()) + '（' + __uTz + '）。' +
                                '不要用成员的时间推断用户那边几点；判断用户是不是在睡觉、该不该吃饭、该说早安还是晚安时，看用户所在地时间。\n';
                        }
                    } catch (e) {}
                }
            }
        } catch (e) {}
        try {
            var __gbp = (window.NanoPrompts && NanoPrompts.buildBlock)
                ? NanoPrompts.buildBlock('group')
                : (localStorage.getItem('nano_builtin_prompt') || '').trim();
            if (__gbp) prompt += '\n\n' + __gbp + '\n';
        } catch (e) {}
        prompt += '\n现在开始群聊，做你自己，自然一点。';
        return prompt;
    }

    function describeGroupMsgForAI(m){
        if (!m || m.recalled) return '';
        if (m.isTip) return m.text || '';
        if (m.isImage) {
            var d = (m.imageData && m.imageData.desc) || '';
            if (m.imageData && m.imageData.isEmoji) {
                return d ? ('用户发来一张表情包（' + d + '），只是随手表达一点情绪，不用解读或追问') : '用户发来一张表情包，只是随手表达一点情绪，不用解读或追问';
            }
            return d ? ('用户发了一张图片：' + d) : (m.text || '（一张图片）');
        }
        if (m.isCard && m.cardData) {
            var cd = m.cardData;
            var sender = getMember(m.senderId);
            var who = m.type === 'right' ? '用户' : ((sender && (sender.nick || sender.name)) || '群友');
            if (cd.cardType === 'redpacket') {
                var claims = cd.claims || [];
                var names = claims.map(function(c){ return c.name + ' ' + (parseFloat(c.amount) || 0).toFixed(2) + '元'; }).join('、');
                var rpTotal = Math.max(1, parseInt(cd.count, 10) || 1);
                var rpLeft = Math.max(0, rpTotal - claims.length);
                return who + '发了一个群红包（' + cd.amount + '元，共 ' + rpTotal + ' 个，祝福：' + (cd.title || '恭喜发财') + '）' +
                    (names ? ('，已领取：' + names) : '，还没人领取') + (rpLeft > 0 ? ('，还剩 ' + rpLeft + ' 个没人领') : '，已经领完');
            }
            if (cd.cardType === 'chain') {
                var items = (cd.chain || []).map(function(x){ return x.name + '：' + x.text; }).join('；');
                return who + '发起群接龙「' + (cd.title || '') + '」' + (cd.desc ? ('（' + cd.desc + '）') : '') + (items ? ('，已接龙：' + items) : '，还没人接龙');
            }
            if (cd.cardType === 'notice') {
                var c = Object.keys(cd.confirmed || {}).length;
                return who + '发布群公告：' + (cd.text || '') + '（' + c + '人已确认）';
            }
            if (cd.cardType === 'forwardBundle') {
                var fwLines = (Array.isArray(cd.items) ? cd.items : []).slice(0, 20).map(function (it) {
                    return (it.who || '') + '：' + (it.text || '');
                }).join('\n');
                return who + '转发来一段聊天记录（' + (cd.sub || '聊天记录') + '，共 ' + (cd.count || 0) + ' 条）：\n' + fwLines;
            }
            return who + '发送了一条卡片消息';
        }
        if (m.isImage) return m.text || '（一张图片）';
        if (m.isVoice) return m.transcript ? ('（语音：' + m.transcript + '）') : '（一条语音）';
        return m.text || '';
    }

    function buildGroupHistory(){
        var history = [];
        var recent = messages.filter(function(m){ return !m.recalled; }).slice(-30);
        recent.forEach(function(m){
            var desc = describeGroupMsgForAI(m);
            if (!desc) return;
            if (m.isTip) {
                if (m.isNarration) {
                    // 旁白：以场景说明的形式给模型，不归属用户，也不归属任何角色
                    history.push({ role:'user', content:'（旁白 · 非用户发言、非任何角色台词，只是场景/环境/心理的客观说明，不要把它当成用户说的话）：' + desc });
                } else {
                    history.push({ role:'user', content:'（系统提示）' + desc });
                }
            } else if (m.type === 'right') {
                var imgUrl = (m.isImage && m.imageData && typeof m.imageData.url === 'string' && m.imageData.url.indexOf('data:image') === 0) ? m.imageData.url : null;
                if (imgUrl) {
                    // 把用户发的图片真正发给模型（多模态），否则模型只能看到「用户发了一张图片」的文字
                    history.push({ role:'user', content:[
                        { type:'text', text: desc },
                        { type:'image_url', image_url:{ url: imgUrl } }
                    ]});
                } else {
                    history.push({ role:'user', content: desc });
                }
            } else {
                var who = getMember(m.senderId);
                var name = who ? (who.nick || who.name) : '群友';
                history.push({ role:'assistant', content: name + '：' + desc });
            }
        });
        return history;
    }

    function cleanGroupReplyText(raw){
        if (typeof raw !== 'string') return '';
        var s = raw;
        // ```json ... ``` 之类：抽正文；若整段是 {"bubbles":[...]} 就转成逐条文本
        s = s.replace(/```[a-zA-Z0-9_-]*\s*([\s\S]*?)```/g, function (m, inner) {
            var t = String(inner || '').trim();
            try {
                var o = JSON.parse(t);
                var arr = o && (o.bubbles || o.messages || o.lines || o.reply || o.text);
                if (Array.isArray(arr)) return arr.map(function (x) { return typeof x === 'string' ? x : ((x && (x.text || x.content)) || ''); }).filter(Boolean).join('\n');
                if (typeof arr === 'string') return arr;
            } catch (e) {}
            return t;
        });
        s = s.replace(/```/g, ' ');
        s = s.replace(/\[heart\s*:\s*[\s\S]*?\]/gi, '');
        // 思维链：成对 + 未闭合（跑到结尾）都要去掉，避免 [think] 漏进群聊
        var TW = 'think(?:ing)?|thought|reasoning|analysis|cot|思考|思维链';
        s = s.replace(new RegExp('\\[\\s*(?:' + TW + ')\\s*\\][\\s\\S]*?\\[\\s*\\/\\s*(?:' + TW + ')\\s*\\]', 'gi'), '');
        s = s.replace(new RegExp('<\\s*(?:' + TW + ')\\s*>[\\s\\S]*?<\\s*\\/\\s*(?:' + TW + ')\\s*>', 'gi'), '');
        s = s.replace(new RegExp('【\\s*(?:' + TW + ')\\s*】[\\s\\S]*?【\\s*\\/\\s*(?:' + TW + ')\\s*】', 'gi'), '');
        // 未闭合的思维链只在整个回复「以它开头」时才吞到结尾，避免误吞正文/后续气泡
        s = s.replace(new RegExp('^\\s*\\[\\s*(?:' + TW + ')\\s*\\][\\s\\S]*$', 'i'), '');
        s = s.replace(new RegExp('^\\s*<\\s*(?:' + TW + ')\\s*>[\\s\\S]*$', 'i'), '');
        s = s.replace(new RegExp('\\[\\s*\\/?\\s*(?:' + TW + ')\\s*\\]', 'gi'), '');
        s = s.replace(new RegExp('【\\s*\\/?\\s*(?:' + TW + ')\\s*】', 'gi'), '');
        s = s.replace(new RegExp('<\\s*\\/?\\s*(?:' + TW + ')\\s*>', 'gi'), '');
        s = s.replace(/<[^>]+>/g, '');
        s = s.replace(/\[(?:Info|info|Thought|thought|思考|推理|Reasoning)[\s\S]*?\]/g, '');
        return s.trim();
    }

    function matchGroupMember(name){
        if (!name) return null;
        var n = String(name).trim().replace(/^[\[【]|[\]】]$/g, '');
        var found = null;
        group.members.forEach(function(m){
            if (found) return;
            if ((m.nick && m.nick === n) || (m.name && m.name === n)) found = m;
        });
        if (found) return found;
        group.members.forEach(function(m){
            if (found) return;
            var nn = m.nick || m.name || '';
            if (nn && (nn.indexOf(n) > -1 || n.indexOf(nn) > -1)) found = m;
        });
        return found;
    }

    // ===== 群功能标签（AI 也可使用：红包/接龙/公告/昵称/头衔） =====
    var pendingRedPacket = [], pendingChain = null, pendingNotice = null, pendingNotes = [];
    // 红包领取提示：先算好，等 API 回复后再在互动之前显示
    var pendingClaimTips = [];

    function parseGroupTags(text){
        var tags = [];
        var s = String(text || '');
        s = s.replace(/\[(?:redpacket|hongbao)\s*:\s*([^\]]*)\]/gi, function(_, v){ tags.push({ kind:'redpacket', payload:(v||'').trim() }); return ''; });
        s = s.replace(/\[chain\s*:\s*([^\]]*)\]/gi, function(_, v){ tags.push({ kind:'chain', payload:(v||'').trim() }); return ''; });
        s = s.replace(/\[notice\s*:\s*([^\]]*)\]/gi, function(_, v){ tags.push({ kind:'notice', payload:(v||'').trim() }); return ''; });
        s = s.replace(/\[(?:nickname|nick)\s*:\s*([^\]]*)\]/gi, function(_, v){ tags.push({ kind:'nickname', payload:(v||'').trim() }); return ''; });
        s = s.replace(/\[title\s*:\s*([^\]]*)\]/gi, function(_, v){ tags.push({ kind:'title', payload:(v||'').trim() }); return ''; });
        s = s.replace(/\[groupname\s*:\s*([^\]]*)\]/gi, function(_, v){ tags.push({ kind:'groupname', payload:(v||'').trim() }); return ''; });
        s = s.replace(/\[voice\s*:\s*([^\]]*)\]/gi, function(_, v){ tags.push({ kind:'voice', payload:(v||'').trim() }); return ''; });
        s = s.replace(/\[call\s*:\s*([^\]]*)\]/gi, function(_, v){ tags.push({ kind:'call', payload:(v||'').trim() }); return ''; });
        s = s.replace(/\[(?:加好友|加微信|加我|申请加好友|addfriend)\]/gi, function(){ tags.push({ kind:'friendreq', payload:'' }); return ''; });
        s = s.replace(/\[(?:私聊|私信|dm|pm)\s*:\s*([^\]]*)\]/gi, function(_, v){ tags.push({ kind:'dm', payload:(v||'').trim() }); return ''; });
        s = s.replace(/\[(?:kick|踢|踢出|踢掉|移出|移出群聊)\s*[:：]\s*([^\]]*)\]/gi, function(_, v){ tags.push({ kind:'kick', payload:(v||'').trim() }); return ''; });
        s = s.replace(/\[(?:invite|拉回|拉进|邀请|邀请回来|拉回群)\s*[:：]\s*([^\]]*)\]/gi, function(_, v){ tags.push({ kind:'invite', payload:(v||'').trim() }); return ''; });
        s = s.replace(/\[image\s*:\s*([^\]]*)\]/gi, function(_, v){ tags.push({ kind:'image', payload:(v||'').trim() }); return ''; });
        s = s.replace(/【(红包|接龙|公告|昵称|头衔|群名)\s*[:：]\s*([^】]*?)】/g, function(_, k, v){
            var map = { '红包':'redpacket', '接龙':'chain', '公告':'notice', '昵称':'nickname', '头衔':'title', '群名':'groupname' };
            tags.push({ kind: map[k] || 'redpacket', payload:(v||'').trim() });
            return '';
        });
        return { tags: tags, cleaned: s.trim() };
    }

    function runRedPacketClaims(rpId){
        var msg = messages.find(function(x){ return x.cardData && x.cardData.rpId === rpId; });
        if (!msg) return;
        var cd = msg.cardData;
        var sender = getMember(msg.senderId) || currentUser;
        var senderName = sender.nick || sender.name || '群友';
        var total = parseFloat(cd.amount) || 0;
        var pool = group.members.slice();
        for (var i = pool.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
        var count = Math.min(cd.count || pool.length, pool.length);
        var recipients = pool.slice(0, count);
        var remain = total, claims = [], delayed = 0;
        if (!recipients.length) { pushTip(senderName + ' 发出的红包暂时无人领取'); return; }
        recipients.forEach(function(m, i){
            delayed += 700 + Math.random() * 600;
            setTimeout(function(){
                var remainCount = recipients.length - i;
                var take;
                if (remainCount === 1) take = remain;
                else {
                    var maxTake = remain - (remainCount - 1) * 0.01;
                    take = Math.round((0.01 + Math.random() * (maxTake - 0.01)) * 100) / 100;
                    if (take < 0.01) take = 0.01;
                    if (take > maxTake) take = maxTake;
                }
                remain = Math.round((remain - take) * 100) / 100;
                claims.push({ name:m.nick||m.name, amount:take, time:nowTime(), bg:m.bg, initial:m.initial });
                var m2 = messages.find(function(x){ return x.cardData && x.cardData.rpId === rpId; });
                if (m2) { m2.cardData.claims = claims.slice(); saveMsgs(); renderMessages(); }
                // 持久提示（不会消失，AI 可读取）
                pushTip((m.nick||m.name) + ' 领取了 ' + senderName + ' 的红包 ' + take.toFixed(2) + ' 元');
                if (i === recipients.length - 1) {
                    var best = claims[0];
                    claims.forEach(function(c){ if (c.amount > best.amount) best = c; });
                    setTimeout(function(){ pushTip(best.name + ' 手气最佳，抢到 ' + best.amount.toFixed(2) + ' 元'); }, 450);
                }
            }, delayed);
        });
    }

    function runChainEntries(chainId){
        var msg0 = messages.find(function(x){ return x.cardData && x.cardData.chainId === chainId; });
        var chainTitle = msg0 ? (msg0.cardData.title || '') : '';
        group.members.forEach(function(m, i){
            setTimeout(function(){
                var m2 = messages.find(function(x){ return x.cardData && x.cardData.chainId === chainId; });
                if (m2) {
                    m2.cardData.chain.push({ name:m.nick||m.name, text:['我也来','算我一个','+1','报名','参加'][Math.floor(Math.random()*5)] });
                    saveMsgs(); renderMessages();
                    pushTip((m.nick||m.name) + ' 接龙了「' + chainTitle + '」');
                }
            }, 900 + i * 900 + Math.random() * 600);
        });
    }

    function runNoticeConfirms(noticeId){
        group.members.forEach(function(m, i){
            setTimeout(function(){
                var m2 = messages.find(function(x){ return x.cardData && x.cardData.noticeId === noticeId; });
                if (m2 && !m2.cardData.confirmed[m.id]) {
                    m2.cardData.confirmed[m.id] = true; saveMsgs(); renderMessages();
                    pushTip((m.nick||m.name) + ' 确认了群公告');
                }
            }, 1200 + i * 800 + Math.random() * 500);
        });
    }

    function notifyGroupChange(text){
        pushTip(text);
        pendingNotes.push(text);
    }

    // 群聊里不能打电话：成员要打电话时切到 TA 的私聊，由外壳在私聊里发起来电。
    function startGroupPrivateCall(member, payload){
        if (!member) return;
        var now = Date.now();
        if (window.__nanoGroupCallAt && now - window.__nanoGroupCallAt < 2500) return;
        window.__nanoGroupCallAt = now;
        var video = /视频|video/i.test(String(payload || ''));
        var c = groupCharMap[member.id] || groupCharMap[member.name] || null;
        var cid = String((c && c.id) || member.id || '');
        if (!cid) return;
        var name = member.nick || member.name || '角色';
        if (window.parent !== window) {
            try {
                window.parent.postMessage({
                    type: 'groupPrivateCall',
                    groupId: chatId,
                    chatId: cid,
                    name: name,
                    avatar: member.avatar || '',
                    video: video
                }, '*');
                return;
            } catch (e) {}
        }
        try {
            location.href = 'chat_inner.html?v=20261207b&chat=' + encodeURIComponent(cid) + '&name=' + encodeURIComponent(name);
        } catch (e) {}
    }

    // 群成员在群里直接转入私聊：把消息写进 TA 与用户的私聊记录，并切到私聊。
    // 只对真实角色生效（NPC 没有自己的私聊页，不能凭空建一个）。
    function startGroupPrivateDM(member, payload){
        if (!member) return;
        var rawText = String(payload || '').trim();
        if (!rawText) return;
        var c = groupCharMap[member.id] || groupCharMap[member.name] || null;
        var cid = String((c && c.id) || member.id || '');
        if (!cid || /^npc_/i.test(cid) || cid === 'me' || String(member.isNpc) === 'true') {
            pushTip((member.nick || member.name || '群友') + ' 想私聊你，但 TA 还没有可用的私聊入口');
            return;
        }
        var name = (member.nick || member.name || '角色');
        var avatar = member.avatar || (c && c.avatar) || '';
        var now = new Date();
        var hhmm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
        // 一行一条气泡；外文格式「原文||中文翻译」保留为独立译文。
        var lines = rawText.split(/\n+/).map(function (s) { return s.trim(); }).filter(Boolean);
        var bubbles = lines.map(function (line) {
            var text = line;
            var translation = null;
            var sep = text.indexOf('||');
            if (sep > -1) { translation = text.slice(sep + 2).trim() || null; text = text.slice(0, sep).trim(); }
            text = text.replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
            if (!text && !translation) return null;
            return {
                id: 'msg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
                type: 'left',
                text: text,
                translation: translation,
                time: hhmm,
                ts: Date.now(),
                recalled: false,
                isCard: false,
                isVoice: false,
                isImage: false
            };
        }).filter(Boolean);
        if (!bubbles.length) return;

        function lfSet(key, value){
            try {
                if (typeof localforage !== 'undefined') return localforage.setItem(key, value).catch(function(){});
            } catch (e) {}
            try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
            return Promise.resolve();
        }
        // 先写私聊主历史；再补热缓存和列表预览，打开私聊时立刻能看到。
        lfGetItem('chat_messages_' + cid).then(function (full) {
            var arr = Array.isArray(full) ? full.slice() : [];
            bubbles.forEach(function (b) { arr.push(b); });
            if (arr.length > 1200) arr = arr.slice(-1200);
            return lfSet('chat_messages_' + cid, arr);
        }).then(function () {
            return lfGetItem('chat_hot_' + cid);
        }).then(function (hot) {
            var h = (hot && Array.isArray(hot.items)) ? hot : { items: Array.isArray(hot) ? hot.slice() : [] };
            h.items = (h.items || []).concat(bubbles).slice(-80);
            h.updatedAt = Date.now();
            return lfSet('chat_hot_' + cid, h);
        }).then(function () {
            try {
                var recent = [];
                try { recent = JSON.parse(localStorage.getItem('nano_recent_text_' + cid) || '[]') || []; } catch (e) { recent = []; }
                bubbles.forEach(function (b) {
                    recent.push({ who: 'char', text: String(b.text || '').slice(0, 240) });
                });
                localStorage.setItem('nano_recent_text_' + cid, JSON.stringify(recent.slice(-24)));
            } catch (e) {}
            try {
                var last = bubbles[bubbles.length - 1];
                localStorage.setItem('nano_last_preview_' + cid, JSON.stringify({
                    type: 'left', time: last.time, text: String(last.text || '').slice(0, 300),
                    isCard: false, isImage: false
                }));
            } catch (e) {}
        }).then(function () {
            // 切到 TA 的私聊；parent 是主 shell 时直接打开 chat_inner。
            if (window.parent !== window) {
                try { window.parent.postMessage({ type: 'contactsDataUpdated' }, '*'); } catch (e) {}
                try {
                    window.parent.postMessage({
                        type: 'openChat', chatId: cid, chatName: name, chatAvatar: avatar, reload: true
                    }, '*');
                } catch (e) {}
                return;
            }
            try {
                location.href = 'chat_inner.html?v=20261207b&chat=' + encodeURIComponent(cid) + '&name=' + encodeURIComponent(name);
            } catch (e) {}
        }).catch(function(){});
    }

    // 群成员申请加好友 → 写进 Meet 好友申请（绑定当前人设，同意后进入好友/角色库）
    function requestFriendFromGroup(member){
        if (!member) return;
        var name = member.nick || member.name || '群友';
        var note = '在群聊「' + (group.name || '群聊') + '」里加你';
        try {
            if (window.NanoFriend && window.NanoFriend.add) {
                var pending = window.NanoFriend.list().some(function (x) { return x && String(x.name) === String(name); });
                if (pending) { pushTip(name + ' 已经在等你同意好友申请了'); return; }
                window.NanoFriend.add({
                    name: name, avatar: member.avatar || '', source: 'groupnpc', app: 'group',
                    setting: member.setting || member.role || ('在群聊「' + (group.name || '') + '」里认识的朋友。' + (member.title ? ('头衔：' + member.title) : '')),
                    requestNote: note
                });
            } else {
                var owner = 'default';
                try {
                    var md = JSON.parse(localStorage.getItem('nano_mask_data') || localStorage.getItem('nano_home_data') || 'null');
                    if (md) {
                        if (md.currentMaskId != null && md.currentMaskId !== '') owner = String(md.currentMaskId);
                        else if (Array.isArray(md.masks) && md.masks.length) owner = String(md.masks[0].id || 'default');
                    }
                } catch (e0) {}
                var all = []; try { all = JSON.parse(localStorage.getItem('nano_friend_requests') || '[]') || []; } catch (e0) {}
                if (all.some(function (x) { return x && x.status === 'pending' && x.source === 'groupnpc' && x.name === name; })) {
                    pushTip(name + ' 已经在等你同意好友申请了');
                    return;
                }
                all.push({
                    id: 'fr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
                    owner: owner, name: name, avatar: member.avatar || '', source: 'groupnpc', app: 'group',
                    setting: member.setting || member.role || '', requestNote: note, ts: Date.now(), status: 'pending'
                });
                localStorage.setItem('nano_friend_requests', JSON.stringify(all.slice(-400)));
                try { if (window.parent !== window) window.parent.postMessage({ type: 'homeDataUpdated' }, '*'); } catch (e0) {}
            }
        } catch (e0) {}
        pushTip(name + ' 申请加你好友，去 Meet 同意');
    }

    // 检查角色库里是否已经有这个人（接受好友申请后会用新 id 建角色，所以按名字查）
    function hasFriendByName(name, cb){
        var done = false;
        var finish = function (v) { if (done) return; done = true; try { cb(!!v); } catch (e) {} };
        try {
            var req = indexedDB.open('nano_characters_db', 1);
            req.onupgradeneeded = function(e){ try { var db=e.target.result; if(!db.objectStoreNames.contains('characters')) db.createObjectStore('characters',{keyPath:'id'}); }catch(e2){} };
            req.onsuccess = function(e){
                try {
                    var db = e.target.result;
                    var g = db.transaction('characters','readonly').objectStore('characters').getAll();
                    g.onsuccess = function(){ var list = g.result || []; finish(list.some(function(c){ return c && c.name === name; })); };
                    g.onerror = function(){ finish(false); };
                } catch(e2){ finish(false); }
            };
            req.onerror = function(){ finish(false); };
            setTimeout(function(){ finish(false); }, 1500);
        } catch(e){ finish(false); }
    }

    // 群 NPC 随机主动加用户好友（概率 + 冷却，避免刷屏）
    function maybeRequestFriendFromGroup(){
        try {
            if (!group.members || !group.members.length) return;
            var stateKey = 'group_friend_req_' + chatId;
            var state = {};
            try { state = JSON.parse(localStorage.getItem(stateKey) || '{}') || {}; } catch (e) {}
            var now = Date.now();
            if (state.__last && now - state.__last < 60 * 60 * 1000) return;
            var pendingNames = {};
            try {
                var reqs = JSON.parse(localStorage.getItem('nano_friend_requests') || '[]') || [];
                reqs.forEach(function (r) { if (r && r.status === 'pending') pendingNames[r.name] = true; });
            } catch (e) {}
            var pool = group.members.filter(function (m) {
                if (!m || !(m.nick || m.name)) return false;
                if (pendingNames[m.nick || m.name]) return false;
                var last = Number(state[m.id] || 0);
                return !last || (now - last > 6 * 60 * 60 * 1000);
            });
            if (!pool.length) return;
            if (Math.random() > 0.1) return;
            var who = pool[Math.floor(Math.random() * pool.length)];
            var nm = who.nick || who.name;
            hasFriendByName(nm, function (exists) {
                if (exists) return;
                state[who.id] = now;
                state.__last = now;
                try { localStorage.setItem(stateKey, JSON.stringify(state)); } catch (e) {}
                requestFriendFromGroup(who);
            });
        } catch (e) {}
    }

    function refreshMemberIdentityDom(memberId){
        try {
            var who = getMember(memberId);
            if (!who) return;
            var lv = who.level || 1;
            var rows = messageContainer.querySelectorAll('.message-row');
            for (var i = 0; i < rows.length; i++) {
                var row = rows[i];
                var msg = messages.find(function(x){ return x.id === row.dataset.id; });
                if (!msg || msg.senderId !== memberId) continue;
                var badge = row.querySelector('.msg-name-line .n-badge');
                if (badge) {
                    badge.style.background = levelColor(lv);
                    badge.textContent = 'Lv' + lv;
                    if (who.title) {
                        var ti = document.createElement('span');
                        ti.className = 'n-title-inner';
                        ti.textContent = who.title;
                        badge.appendChild(ti);
                    }
                }
                var nameEl = row.querySelector('.msg-name-line .n-name');
                if (nameEl) nameEl.textContent = who.nick || who.name || '';
            }
        } catch (e) {}
    }
    function applyNicknameChange(member, payload){
        var parts = String(payload||'').split('|');
        var target = member, name = payload, selfChange = parts.length < 2;
        if (!selfChange) { name = parts[1].trim(); target = matchGroupMember(parts[0].trim()) || member; }
        // 自发改自己的昵称要冷却，避免刷屏（性格频率由提示词控制）
        if (selfChange && target && target.__nickAt && (messages.length - target.__nickAt) < 10) return;
        if (target && name && String(name).trim()) {
            var old = target.nick || target.name;
            target.nick = String(name).trim();
            target.initial = target.nick.charAt(0);
            if (selfChange) target.__nickAt = messages.length;
            saveGroup(group); renderMessages();
            refreshMemberIdentityDom(target.id);
            notifyGroupChange((member.nick||member.name) + ' 把 ' + old + ' 的群昵称改成了 ' + target.nick);
        }
    }
    function applyTitleChange(member, payload){
        var parts = String(payload||'').split('|');
        var target = member, title = payload, selfChange = parts.length < 2;
        if (!selfChange) { title = parts[1].trim(); target = matchGroupMember(parts[0].trim()) || member; }
        if (selfChange && target && target.__titleAt && (messages.length - target.__titleAt) < 10) return;
        if (target) {
            target.title = String(title||'').trim();
            if (selfChange) target.__titleAt = messages.length;
            saveGroup(group); renderMessages();
            // 立刻刷新当前屏幕上所有该成员消息的等级/头衔，避免要等下一轮回复才更新
            refreshMemberIdentityDom(target.id);
            notifyGroupChange((member.nick||member.name) + ' 把 ' + (target.nick||target.name) + ' 的群头衔改成了 ' + (target.title || '无'));
        }
    }
    function applyGroupNameChange(member, payload){
        var name = String(payload||'').trim();
        if (!name) return;
        // 群名只能由群主/管理员改，普通成员误用 [groupname] 时直接忽略（避免和群头衔混淆）
        var canRename = member && (member.id === 'me' || member.id === group.ownerId || /群主|管理员/.test(String(member.role || '')));
        if (!canRename) return;
        var old = group.name || '群聊';
        group.name = name; group.profileTs = Date.now(); saveGroup(group); renderHeader();
        notifyGroupChange((member.nick||member.name) + ' 把群名从「' + old + '」改成了「' + name + '」');
    }

    // ===== 群主/管理员：踢人 / 重新邀请 =====
    var KICKED_KEY = 'nano_group_kicked_' + chatId;
    function canModerateGroup(member){
        if (!member) return false;
        if (String(member.id) === 'me') return isUserOwner();
        if (group && group.ownerId && String(member.id) === String(group.ownerId)) return true;
        if (group && group.createdBy && String(member.id) === String(group.createdBy)) return true;
        if (/群主|管理员|admin|owner/i.test(String(member.role || ''))) return true;
        return false;
    }
    function isUserAlias(name){
        var n = String(name || '').trim();
        if (!n) return false;
        if (/^(我|本人|用户|群友的我|me|user|the user)$/i.test(n)) return true;
        try {
            if (settings && (n === String(settings.myNick || ''))) return true;
            if (currentUser && (n === String(currentUser.nick || '') || n === String(currentUser.name || ''))) return true;
        } catch (e) {}
        return false;
    }
    function writeMemberState(left, ts){
        var stamp = Number(ts) || Date.now();
        try {
            localStorage.setItem('nano_group_member_state_' + chatId, JSON.stringify({
                userLeft: !!left, observer: !!left, ts: stamp
            }));
        } catch (e) {}
    }
    function readKickedMembers(){
        var arr = [];
        try { arr = JSON.parse(localStorage.getItem(KICKED_KEY) || '[]') || []; } catch (e) { arr = []; }
        var inGroup = Array.isArray(group.kickedMembers) ? group.kickedMembers : [];
        var map = {};
        inGroup.concat(arr).forEach(function (m) {
            if (!m) return;
            map[String(m.id != null ? m.id : (m.name || ''))] = m;
        });
        return Object.keys(map).map(function (k) { return map[k]; });
    }
    function saveKickedMembers(list){
        var safe = (Array.isArray(list) ? list : []).slice(-60);
        group.kickedMembers = safe;
        try { localStorage.setItem(KICKED_KEY, JSON.stringify(safe)); } catch (e) {}
    }
    function syncRegistryMembers(){
        try {
            var raw = localStorage.getItem(GROUPS_KEY);
            if (!raw) return;
            var data = JSON.parse(raw);
            if (!data || !Array.isArray(data.groups)) return;
            for (var i = 0; i < data.groups.length; i++) {
                var g = data.groups[i];
                if (!g || String(g.id) !== String(chatId)) continue;
                g.members = group.members.map(function (m) { return m.id; });
                g.memberNames = group.members.map(function (m) { return m.nick || m.name || m.id; });
                g.memberSettings = group.members.map(function (m) { return m.setting || ''; });
                break;
            }
            localStorage.setItem(GROUPS_KEY, JSON.stringify(data));
        } catch (e) {}
    }
    function applyKickMember(actor, payload){
        if (!actor || !canModerateGroup(actor)) return;
        var name = String(payload || '').trim();
        if (!name) return;
        var actorName = actor.nick || actor.name || '群主';
        if (isUserAlias(name)) {
            if (userLeft) return;
            group.userLeft = true;
            group.observer = true;
            group.memberStateTs = Date.now();
            userLeft = true;
            saveGroup(group);
            writeMemberState(true, group.memberStateTs);
            notifyGroupChange('「' + actorName + '」把用户移出了群聊，用户转为了旁观');
            try { applyObserverMode(); renderHeader(); renderMessages(); } catch (e) {}
            return;
        }
        var idx = -1;
        for (var i = 0; i < group.members.length; i++) {
            var m = group.members[i];
            if (!m) continue;
            if (String(m.id) === name || String(m.name) === name || String(m.nick) === name) { idx = i; break; }
        }
        if (idx < 0) {
            notifyGroupChange('「' + actorName + '」想让「' + name + '」退群，但群里没有这个人');
            return;
        }
        var target = group.members[idx];
        if (String(target.id) === String(actor.id)) return;
        var kicked = readKickedMembers();
        kicked.push(Object.assign({}, target, { kickedAt: Date.now(), kickedBy: actor.id }));
        saveKickedMembers(kicked);
        group.members.splice(idx, 1);
        saveGroup(group);
        syncRegistryMembers();
        notifyGroupChange('「' + actorName + '」把「' + (target.nick || target.name || '成员') + '」移出了群聊');
        try { renderHeader(); renderMessages(); } catch (e) {}
    }
    function applyInviteMember(actor, payload){
        if (!actor || !canModerateGroup(actor)) return;
        var name = String(payload || '').trim();
        if (!name) return;
        var actorName = actor.nick || actor.name || '群主';
        if (isUserAlias(name)) {
            if (!userLeft) return;
            group.userLeft = false;
            delete group.observer;
            group.memberStateTs = Date.now();
            userLeft = false;
            saveGroup(group);
            writeMemberState(false, group.memberStateTs);
            notifyGroupChange('「' + actorName + '」把用户重新拉回了群聊');
            try { applyObserverMode(); renderHeader(); renderMessages(); } catch (e) {}
            return;
        }
        var kicked = readKickedMembers();
        var found = null;
        for (var i = 0; i < kicked.length; i++) {
            var k = kicked[i];
            if (!k) continue;
            if (String(k.id) === name || String(k.name) === name || String(k.nick) === name) { found = k; break; }
        }
        if (!found) {
            notifyGroupChange('「' + actorName + '」想把「' + name + '」拉回群，但找不到被移出的记录');
            return;
        }
        var restored = Object.assign({}, found);
        try { delete restored.kickedAt; delete restored.kickedBy; } catch (e) {}
        var exists = group.members.some(function (m) { return m && String(m.id) === String(restored.id); });
        if (!exists) group.members.push(restored);
        var remain = kicked.filter(function (k) { return !(k && String(k.id) === String(restored.id)); });
        saveKickedMembers(remain);
        saveGroup(group);
        syncRegistryMembers();
        notifyGroupChange('「' + actorName + '」把「' + (restored.nick || restored.name || '成员') + '」邀请回了群聊');
        try { renderHeader(); renderMessages(); } catch (e) {}
    }

    function handleGroupTag(member, tag, timeStr){
        if (!tag || !member) return;
        if (tag.kind === 'redpacket') {
            var parts = String(tag.payload||'').split('|');
            var amt = parseFloat(parts[0]) || 1;
            var wish = (parts[1] || '恭喜发财').trim();
            var totalSlots = Math.max(1, group.members.length + 1);
            var explicit = parseInt(parts[2]);
            // 红包个数由发送者决定；省略时按群总人数（含用户）一人一个，不自动缩减
            var count = explicit > 0 ? Math.min(explicit, 999) : totalSlots;
            var rpId = 'rp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5);
            pushMsg({ type:'left', senderId:member.id, isCard:true, cardData:{ cardType:'redpacket', rpId:rpId, amount:amt.toFixed(2), title:wish, count:count, opened:false, claims:[] } });
            // 不立刻替其他角色分配：等用户点“回复”时再抢，用户也能自己决定要不要抢
            pendingRedPacket.push(rpId);
        } else if (tag.kind === 'chain') {
            var cp = String(tag.payload||'').split('|');
            var chainId = 'chain_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5);
            pushMsg({ type:'left', senderId:member.id, isCard:true, cardData:{ cardType:'chain', chainId:chainId, title:cp[0] || '群接龙', desc:(cp[1] || '').trim(), chain:[{ name:member.nick||member.name, text:'我参与' }] } });
            // 等用户点“回复”后再让别人接龙（调用 API 之后先完成卡片，再互动）
            pendingChain = chainId;
        } else if (tag.kind === 'notice') {
            var text = String(tag.payload||'').trim();
            if (!text) return;
            var noticeId = 'notice_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5);
            pushMsg({ type:'left', senderId:member.id, isCard:true, cardData:{ cardType:'notice', noticeId:noticeId, text:text, confirmed:{} } });
            group.notice = text; group.profileTs = Date.now(); saveGroup(group); renderHeader();
            // 等用户点“回复”后再让别人确认（可自行选择不确认）
            pendingNotice = noticeId;
        } else if (tag.kind === 'nickname') {
            applyNicknameChange(member, tag.payload);
        } else if (tag.kind === 'title') {
            applyTitleChange(member, tag.payload);
        } else if (tag.kind === 'groupname') {
            applyGroupNameChange(member, tag.payload);
        } else if (tag.kind === 'kick') {
            applyKickMember(member, tag.payload);
        } else if (tag.kind === 'invite') {
            applyInviteMember(member, tag.payload);
        } else if (tag.kind === 'voice') {
            var vp = String(tag.payload||'').split('|');
            var vtext = (vp.length >= 2 ? vp[1] : vp[0]) || '';
            var vdur = parseInt(vp[0]);
            if (!vdur || vdur < 1) vdur = Math.max(1, Math.round(String(vtext).length / 4)) || 2;
            if (vdur > 60) vdur = 60;
            pushMsg({ type:'left', senderId:member.id, isVoice:true, voiceData:{ duration:vdur }, transcript:vtext });
        } else if (tag.kind === 'image') {
            var desc = String(tag.payload||'').trim();
            if (!desc) return;
            requestGroupImage(member, desc);
        }
    }

    // 用户发出红包/接龙/公告后：等 AI 回复，再由成员做出相应反应
    // ===== 同步版成员反应：在向 AI 提问之前执行，确保 AI 与用户都先看到“抢到红包” =====
    function runRedPacketClaimsNow(rpId){
        var msg = messages.find(function(x){ return x.cardData && x.cardData.rpId === rpId; });
        if (!msg) return;
        var cd = msg.cardData;
        var sender = getMember(msg.senderId) || currentUser;
        var senderName = sender.nick || sender.name || '群友';
        var total = parseFloat(cd.amount) || 0;
        var existing = Array.isArray(cd.claims) ? cd.claims.slice() : [];
        var alreadyNames = {};
        existing.forEach(function(c){ alreadyNames[c.name] = true; });
        var alreadySum = existing.reduce(function(s,c){ return s + (parseFloat(c.amount) || 0); }, 0);
        var totalCount = Math.max(1, cd.count || (group.members.length + 1));
        var slotsLeft = Math.max(0, totalCount - existing.length);
        if (slotsLeft <= 0) return;
        var pool = group.members.filter(function(m){ return !alreadyNames[m.nick || m.name]; });
        for (var i = pool.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
        var recipients = pool.slice(0, Math.min(slotsLeft, pool.length));
        if (!recipients.length) return;
        var fillAll = (existing.length + recipients.length) >= totalCount;
        var remain = Math.max(0, Math.round((total - alreadySum) * 100) / 100);
        var avgShare = total / totalCount;
        var claims = existing;
        var tips = [];
        recipients.forEach(function(m, idx){
            var remainCount = recipients.length - idx;
            var take;
            if (remainCount === 1 && fillAll) take = remain;
            else {
                var maxTake = remain - (remainCount - 1) * 0.01;
                if (remainCount === 1) maxTake = Math.min(remain, Math.max(0.01, avgShare * 1.4));
                var target = avgShare * (0.45 + Math.random() * 0.9);
                take = Math.min(maxTake, Math.max(0.01, Math.round(target * 100) / 100));
            }
            remain = Math.max(0, Math.round((remain - take) * 100) / 100);
            claims.push({ name:m.nick||m.name, amount:take, time:nowTime(), bg:m.bg, initial:m.initial });
            tips.push((m.nick||m.name) + ' 领取了 ' + senderName + ' 的红包 ' + take.toFixed(2) + ' 元');
        });
        cd.claims = claims;
        saveMsgs();
        if (claims.length < totalCount) {
            tips.push('红包还剩 ' + (totalCount - claims.length) + ' 个没人领取');
        } else {
            var best = claims[0];
            claims.forEach(function(c){ if (c.amount > best.amount) best = c; });
            tips.push(best.name + ' 手气最佳，抢到 ' + best.amount.toFixed(2) + ' 元');
        }
        // 先算好，等 API 回复后再统一显示（先金额提示，再角色互动）
        pendingClaimTips = pendingClaimTips.concat(tips);
    }
    // API 回复到达后：先显示红包领取提示，再渲染角色互动
    function flushPendingClaimTips(){
        if (!pendingClaimTips.length) return;
        pendingClaimTips.forEach(function(t){ pushTip(t); });
        pendingClaimTips = [];
        renderMessages();
    }
    function runChainEntriesNow(chainId){
        var m0 = messages.find(function(x){ return x.cardData && x.cardData.chainId === chainId; });
        if (!m0) return;
        var chainTitle = m0.cardData.title || '';
        var tips = [];
        group.members.forEach(function(m){
            if (Math.random() < 0.3) return; // 有人可以选择不接龙
            m0.cardData.chain.push({ name:m.nick||m.name, text:['我也来','算我一个','+1','报名','参加'][Math.floor(Math.random()*5)] });
            tips.push((m.nick||m.name) + ' 接龙了「' + chainTitle + '」');
        });
        saveMsgs();
        pendingClaimTips = pendingClaimTips.concat(tips);
    }
    function runNoticeConfirmsNow(noticeId){
        var m0 = messages.find(function(x){ return x.cardData && x.cardData.noticeId === noticeId; });
        if (!m0) return;
        var tips = [];
        group.members.forEach(function(m){
            if (Math.random() < 0.25) return; // 可以选择不确认
            m0.cardData.confirmed[m.id] = true;
            tips.push((m.nick||m.name) + ' 确认了群公告');
        });
        saveMsgs();
        pendingClaimTips = pendingClaimTips.concat(tips);
    }
    function runPendingFeatureReactions(){
        if (pendingRedPacket.length) {
            pendingRedPacket.forEach(function(rpId){ runRedPacketClaimsNow(rpId); });
            pendingRedPacket = [];
        }
        if (pendingChain) { runChainEntriesNow(pendingChain); pendingChain = null; }
        if (pendingNotice) { runNoticeConfirmsNow(pendingNotice); pendingNotice = null; }
    }

    function processGroupReply(reply){
        var body = cleanGroupReplyText(reply);
        if (!body) return;
        if (nudgeEnabled()) {
            body = body.replace(/[\[【]\s*(?:拍一拍我的后缀|我的拍一拍后缀)\s*[:：]\s*([^\]】\n]{0,30})\s*[\]】]/g, function(m, v){ nudgeSet('nudgeCharSuffix', String(v || '').trim().slice(0, 30)); return ''; });
            body = body.replace(/[\[【]\s*(?:拍一拍后缀|拍一拍对方后缀|对方拍一拍后缀)\s*[:：]\s*([^\]】\n]{0,30})\s*[\]】]/g, function(m, v){ nudgeSet('nudgeUserSuffix', String(v || '').trim().slice(0, 30)); return ''; });
        }
        var lines = body.split(/\n+/).map(function(s){ return s.trim(); }).filter(function(s){ return s.length > 0; });
        var timeStr = nowTime();
        var lastMember = null;
        var deferredRedPackets = [];
        lines.forEach(function(line, i){
            // 先抽出功能标签，再解析角色名，避免 [redpacket:20|..] 里的冒号被当成名字分隔
            var parsed = parseGroupTags(line);
            var lineClean = parsed.cleaned;
            var text = lineClean, name = null;
            var mm = lineClean.match(/^([^：:\n]{1,24})\s*[：:]\s*([\s\S]*)$/);
            if (mm) { name = mm[1].trim(); text = (mm[2] || '').trim(); }
            else {
                var mm2 = lineClean.match(/^[\[【]([^\]】]{1,24})[\]】]\s*([\s\S]*)$/);
                if (mm2) { name = mm2[1].trim(); text = (mm2[2] || '').trim(); }
            }
            if (name && currentUser && (name === currentUser.nick || name === currentUser.name)) return;
            var member = name ? matchGroupMember(name) : null;
            if (!member && name && Array.isArray(group.kickedMembers)) {
                // 已被移出群的人不能在群里继续发言：直接丢弃这一行，避免把台词安到别人身上。
                var __isKicked = group.kickedMembers.some(function (k) {
                    return k && (String(k.id) === name || String(k.name) === name || String(k.nick) === name);
                });
                if (__isKicked) return;
            }
            if (!member) member = lastMember || group.members[0];
            if (!member) return;
            lastMember = member;

            parsed.tags.forEach(function(tag, ti){
                // 红包卡片放到本轮最后再出现，方便用户先看完互动再决定要不要抢
                if (tag.kind === 'redpacket') { deferredRedPackets.push({ member: member, tag: tag, timeStr: timeStr }); return; }
                if (tag.kind === 'call') { setTimeout(function(){ startGroupPrivateCall(member, tag.payload); }, i * 450 + ti * 180); return; }
                if (tag.kind === 'dm') { setTimeout(function(){ startGroupPrivateDM(member, tag.payload); }, i * 450 + ti * 180); return; }
                if (tag.kind === 'friendreq') { setTimeout(function(){ requestFriendFromGroup(member); }, i * 450 + ti * 180); return; }
                setTimeout(function(){ handleGroupTag(member, tag, timeStr); }, i * 450 + ti * 180);
            });

            if (nudgeEnabled() && /[\[【]\s*拍一拍(?:\s*[:：][^\]】\n]*)?\s*[\]】]/.test(text)) {
                var __patSuffix = '';
                text = text.replace(/[\[【]\s*拍一拍(?:\s*[:：]\s*([^\]】\n]{0,30}))?\s*[\]】]/g, function(m, v){
                    if (v != null) __patSuffix = String(v || '').trim().slice(0, 30);
                    return '';
                }).trim();
                var __us = __patSuffix || nudgeUserSuffix();
                if (__patSuffix) nudgeSet('nudgeUserSuffix', __patSuffix);
                (function(patText){
                    setTimeout(function(){
                        try { pushTip(patText); } catch (e) {}
                    }, i * 450 + 200);
                })(groupMemberPatName(member) + ' 拍了拍 ' + groupUserPatName() + (__us ? ('的' + __us) : ''));
            }

            var translation = null;
            var sep = text.indexOf('||');
            if (sep > -1) { translation = text.slice(sep + 2).trim() || null; text = text.slice(0, sep).trim(); }
            if (!text && !translation) return;
            (function(mem, txt, tr, delay){
                setTimeout(function(){ pushMsg({ type:'left', senderId:mem.id, text:txt, translation:tr }); }, delay);
            })(member, text, translation, i * 450);
        });
        // 本轮文字都发完后，再冒出红包卡片
        var baseDelay = lines.length * 450 + 220;
        deferredRedPackets.forEach(function(d, di){
            setTimeout(function(){ handleGroupTag(d.member, d.tag, d.timeStr); }, baseDelay + di * 300);
        });
        // 群 NPC 有机会在自然聊天后主动加用户好友（会出现在 Meet 的好友申请里）
        setTimeout(function(){ try { maybeRequestFriendFromGroup(); } catch (e) {} }, baseDelay + 900);
        return baseDelay + deferredRedPackets.length * 300 + 200;
    }

    // ===== 请求的生命周期（通过父页面发起，切页也能后台生成） =====
    function buildGroupRequestPayload(config){
        var baseUrl = toV1Base(resolveApiHost(config.mainUrl));
        var sysContent = buildGroupSystemPrompt();
        if (groupRerollReason) {
            sysContent += (window.NanoReroll && NanoReroll.block) ? NanoReroll.block(groupRerollReason) : ('\n\n【本次重roll必须修正】' + groupRerollReason);
            groupRerollReason = '';
        }
        var history = [{ role:'system', content: sysContent }];
        pendingNotes = [];
        buildGroupHistory().forEach(function(h){ history.push(h); });
        if (!history.length || history[history.length - 1].role !== 'user') {
            history.push({ role:'user', content: '（请继续群聊）' });
        }
        return {
            token: 'greq_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
            url: baseUrl + '/chat/completions',
            method: 'POST',
            headers: { 'Authorization':'Bearer ' + String(config.mainKey).trim(), 'Content-Type':'application/json' },
            body: JSON.stringify({
                model: config.mainModel,
                messages: history,
                max_tokens: (typeof config.mainMax === 'number' ? config.mainMax : parseInt(config.mainMax)) || 2400,
                temperature: (typeof config.mainTemp === 'number' ? config.mainTemp : parseFloat(config.mainTemp)) || 0.8
            })
        };
    }
    function storeGroupRequest(payload){ try { localStorage.setItem('group_req_' + chatId, JSON.stringify(payload)); } catch(e){} }
    function loadStoredGroupRequest(){ try { var raw = localStorage.getItem('group_req_' + chatId); return raw ? JSON.parse(raw) : null; } catch(e){ return null; } }
    function clearGroupRequest(){ try { localStorage.removeItem('group_req_' + chatId); } catch(e){} }

    function sendGroupRequest(payload, opts){
        opts = opts || {};
        return new Promise(function(resolve){
            var resultKey = 'group_api_result_' + payload.token;
            var settled = false;
            var poll = null;
            var ackTimer = null;
            var started = false;
            var ctrl = null;
            function cleanup(){
                if (poll) { clearInterval(poll); poll = null; }
                if (ackTimer) { clearTimeout(ackTimer); ackTimer = null; }
                window.removeEventListener('message', onMsg);
            }
            function finish(res){
                if (settled) return;
                settled = true;
                cleanup();
                if (currentGroupAbort && currentGroupAbort === ctrl) currentGroupAbort = null;
                resolve(res);
            }
            function takeResult(){
                try {
                    var raw = localStorage.getItem(resultKey);
                    if (raw) { localStorage.removeItem(resultKey); finish(JSON.parse(raw)); return true; }
                } catch(e){}
                return false;
            }
            function directSend(){
                if (settled) return;
                try { ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null; } catch(e){ ctrl = null; }
                currentGroupAbort = ctrl;
                fetch(payload.url, { method: payload.method, headers: payload.headers, body: payload.body, signal: ctrl ? ctrl.signal : undefined })
                    .then(function(r){ return r.text().then(function(t){ return { ok:r.ok, status:r.status, text:t }; }); })
                    .catch(function(err){
                        var aborted = !!(ctrl && ctrl.signal && ctrl.signal.aborted);
                        return { ok:false, status:0, error: aborted ? '已停止生成' : String(err && err.message || err), aborted: aborted };
                    })
                    .then(finish);
            }
            function onMsg(e){
                var d = e && e.data;
                if (!d || d.token !== payload.token) return;
                if (d.type === 'chatApiStart' || d.type === 'groupApiStart') {
                    started = true;
                    if (ackTimer) { clearTimeout(ackTimer); ackTimer = null; }
                    return;
                }
                if (d.type === 'groupApiDone' || d.type === 'chatApiDone') {
                    if (d.result && typeof d.result === 'object') {
                        try { localStorage.removeItem(resultKey); } catch (err) {}
                        finish(d.result);
                        return;
                    }
                    if (!takeResult()) finish({ ok:false, status:0, error:'未取到结果' });
                }
            }
            if (takeResult()) return;
            window.addEventListener('message', onMsg);
            if (window.parent !== window) {
                try {
                    window.parent.postMessage({ type:'groupApiFetch', token:payload.token, groupId:chatId, groupName:group.name || '群聊', resultKey:resultKey, url:payload.url, method:payload.method, headers:payload.headers, body:payload.body }, '*');
                } catch(e){ finish({ ok:false, status:0, error:'无法请求' }); return; }
                // 外壳没有接管（4 秒内没回执）时改为本页直连，避免群聊一直报网络错误。
                // 已经有回执则只等外壳结果，绝不重复请求，防止一次对话扣两次 API。
                if (opts.allowDirectFallback) {
                    ackTimer = setTimeout(function(){
                        ackTimer = null;
                        if (!started && !settled) directSend();
                    }, 4000);
                }
                // 兜底轮询：父页面刷新丢消息时，结果仍会写到 localStorage
                var tries = 0;
                poll = setInterval(function(){
                    tries++;
                    if (takeResult()) return;
                    if (tries > 300) finish({ ok:false, status:0, error: started ? '生成超时，请稍后重试' : '请求超时' });
                }, 1000);
            } else {
                directSend();
            }
        });
    }
    function groupResultError(result){
        if (result.error) return result.error;
        var apiMsg = '';
        try { var d = JSON.parse(result.text || '{}'); apiMsg = (d && d.error && d.error.message) || (d && d.message) || ''; } catch(e){}
        var base = describeGroupHttpError(result.status);
        return apiMsg ? (base + '\n服务端信息：' + apiMsg) : base;
    }
    function finishGroupReply(){
        currentGroupToken = null;
        groupReplying = false;
        groupPendingSet(false);
        hideGroupTyping();
        updateSendState();
        // 兜底：异常/中断时也别把红包领取提示丢掉
        try { flushPendingClaimTips(); } catch (e) {}
    }
    // 停止生成：中止本次群聊 API 请求，清掉“输入中”和断点续跑标记。
    function stopGroupGeneration(silent){
        groupGenId++;
        var token = currentGroupToken;
        currentGroupToken = null;
        if (token) {
            try {
                if (window.parent !== window) window.parent.postMessage({ type:'groupApiAbort', token: token }, '*');
            } catch (e) {}
        }
        try { if (currentGroupAbort) currentGroupAbort.abort(); } catch (e) {}
        currentGroupAbort = null;
        try { clearGroupRequest(); } catch (e) {}
        groupPendingSet(false);
        groupReplying = false;
        hideGroupTyping();
        updateSendState();
        if (!silent) { try { showRpToast('已停止生成'); } catch (e) {} }
    }
    var groupTypingStop = $('groupTypingStop');
    if (groupTypingStop) {
        groupTypingStop.addEventListener('click', function(e){
            try { e.stopPropagation(); e.preventDefault(); } catch (err) {}
            stopGroupGeneration();
        });
    }
    function handleGroupResult(result){
        if (!result) return;
        if (result.aborted) { finishGroupReply(); return; }
        if (!result.ok) {
            clearGroupRequest();
            flushPendingClaimTips();
            if (pageLeaving) return;
            showAlert('网络错误', groupResultError(result));
            finishGroupReply();
            return;
        }
        var data = null;
        try { data = JSON.parse(result.text); } catch(e){ data = null; }
        var content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
        if (!content) {
            clearGroupRequest();
            flushPendingClaimTips();
            showAlert('提示', 'API 未返回内容');
            finishGroupReply();
            return;
        }
        clearGroupRequest();
        try { writeGroupMemories(content); } catch (e) {}
        // 红包领取提示先于角色互动出现
        flushPendingClaimTips();
        var dur = processGroupReply(content) || 0;
        setTimeout(finishGroupReply, dur + 250);
    }

    function requestGroupReply(){
        if (groupReplying) return;
        if (group.members.length === 0) { showAlert('提示', '群里还没有成员，请先创建/邀请成员'); return; }
        groupReplying = true;
        var myGen = ++groupGenId;
        // 先把红包/接龙/公告的成员反应落库，保证 AI 和用户都先看到“抢到红包”的提示
        runPendingFeatureReactions();
        groupPendingSet(true);
        showGroupTyping();
        updateSendState();

        // 续跑：之前已发起、尚未取到结果的请求复用同一 token（父页面可能已完成后台生成）
        var stored = loadStoredGroupRequest();
        if (stored && stored.token) {
            currentGroupToken = stored.token;
            sendGroupRequest(stored, { allowDirectFallback: true }).then(function(result){
                if (myGen !== groupGenId) return;
                handleGroupResult(result);
            }).catch(function(err){
                if (myGen !== groupGenId || pageLeaving) return;
                showAlert('网络错误', String((err && err.message) || err));
                finishGroupReply();
            });
            return;
        }

        getGroupApiConfig().then(function(config){
            if (!config || !config.mainUrl || !config.mainKey || !config.mainModel) {
                finishGroupReply();
                showAlert('配置错误', 'API 未配置，请先在「API」页面配置主 API（地址 / Key / 模型）。');
                return null;
            }
            // 先刷新角色映射，再读各成员的私聊：否则旧群里的占位 id 解析不到真实角色，
            // 群聊就会像「没读过私聊」一样失忆。
            return getCharactersFromDB().then(function(chars){
                var map = {};
                (chars || []).forEach(function(c){ map[c.id] = c; if (c.name) map[c.name] = c; });
                groupCharMap = map;
                return Promise.all([
                    loadGroupWorldbooks(),
                    loadGroupMemories(group.members.map(function(m){ return m.id; })),
                    loadRecentPrivateChats(group.members.map(function(m){ return m.id; }))
                ]);
            }).then(function(){
                var payload = buildGroupRequestPayload(config);
                storeGroupRequest(payload);
                currentGroupToken = payload.token;
                return sendGroupRequest(payload, { allowDirectFallback: true });
            });
        }).then(function(result){
            if (myGen !== groupGenId) return;
            if (result) handleGroupResult(result);
        }).catch(function(err){
            if (myGen !== groupGenId || pageLeaving) return;
            console.error('[Group API] 异常', err);
            showAlert('网络错误', String((err && err.message) || err));
            finishGroupReply();
        });
    }

    // ========== 引用 ==========
    function setQuote(msgId){
        var m = messages.find(function(x){ return x.id === msgId; });
        if (!m) return;
        var who = m.type === 'right' ? currentUser : getMember(m.senderId);
        var name = who ? (who.nick || who.name) : '未知';
        var text = m.text || (m.isImage ? '图片' : (m.isVoice ? '语音' : (m.isCard ? '卡片' : '')));
        currentQuote = { name: name, text: text };
        quoteName.textContent = name + '：';
        quoteText.textContent = text;
        quoteBar.classList.add('active');
        messageInput.focus();
    }
    function clearQuote(){
        currentQuote = null;
        quoteBar.classList.remove('active');
        quoteName.textContent = '';
        quoteText.textContent = '';
    }
    $('quoteCancel').addEventListener('click', clearQuote);

    // ========== @提及 ==========
    var mentionDropdown = $('mentionDropdown');
    function showMentionDropdown(filter){
        var everyone = { id:'__all__', name:'全体成员', nick:'全体成员', initial:'全', bg:'#ff9500', isAll:true };
        var all = [everyone].concat(userLeft ? [] : [currentUser]).concat(group.members);
        var list = all.filter(function(m){ return !filter || (m.nick||m.name).indexOf(filter) > -1; });
        mentionDropdown.innerHTML = '';
        list.forEach(function(m){
            var item = document.createElement('div');
            item.className = 'mention-item';
            var avHtml = m.isAll ? '<i class="fas fa-bullhorn"></i>' : (m.avatar ? '<img src="' + m.avatar + '" style="width:100%;height:100%;object-fit:cover;">' : (m.initial || (m.nick||m.name).charAt(0)));
            item.innerHTML = '<div class="ma-avatar" style="background:' + (m.bg||'#8e8e93') + ';">' + avHtml + '</div><div class="ma-name">' + (m.nick||m.name) + '</div>' + (m.title ? '<div class="ma-title">' + m.title + '</div>' : '');
            item.addEventListener('click', function(){
                var v = messageInput.value;
                var atIdx = v.lastIndexOf('@');
                var insert = '@' + (m.isAll ? '全体成员' : (m.nick || m.name)) + ' ';
                if (atIdx > -1) messageInput.value = v.slice(0, atIdx) + insert;
                else messageInput.value += insert;
                mentionDropdown.classList.remove('active');
                messageInput.focus();
            });
            mentionDropdown.appendChild(item);
        });
        mentionDropdown.classList.toggle('active', list.length > 0);
    }
    messageInput.addEventListener('input', function(){
        var v = this.value;
        updateSendState();
        syncGrayPinkComposer();
        updateGroupEmojiRecommend();
        var atIdx = v.lastIndexOf('@');
        if (atIdx > -1 && atIdx === v.length - 1) showMentionDropdown('');
        else if (atIdx > -1 && v.slice(atIdx + 1).indexOf(' ') === -1) showMentionDropdown(v.slice(atIdx + 1));
        else mentionDropdown.classList.remove('active');
    });
    document.addEventListener('click', function(e){
        if (!mentionDropdown.contains(e.target) && e.target !== messageInput) mentionDropdown.classList.remove('active');
    });

    // ========== 表情（与单聊一致，读取 emoji 页面的表情包） ==========
    var groupEmojiData = null;
    var groupEmojiGroupId = null;

    function loadGroupEmojiData(){
        return new Promise(function(resolve){
            try {
                if (groupEmojiData) { resolve(groupEmojiData); return; }
                if (typeof indexedDB === 'undefined') { resolve(null); return; }
                var req = indexedDB.open('nano_api_db', 2);
                req.onupgradeneeded = function(e){
                    try {
                        var db = e.target.result;
                        if (!db.objectStoreNames.contains('api_data')) db.createObjectStore('api_data', { keyPath:'key' });
                        if (!db.objectStoreNames.contains('emoji_data')) db.createObjectStore('emoji_data', { keyPath:'key' });
                    } catch(err){}
                };
                req.onsuccess = function(e){
                    try {
                        var db = e.target.result;
                        var txE = db.transaction('emoji_data','readonly');
                        var g = txE.objectStore('emoji_data').get('nano_emoji_data');
                        g.onsuccess = function(){
                            var val = g.result ? g.result.value : null;
                            if (val && val.emojiGroups) { groupEmojiData = val; resolve(val); return; }
                            // 兼容旧键 peach_home_data
                            var gOld = txE.objectStore('emoji_data').get('peach_home_data');
                            gOld.onsuccess = function(){
                                var oldVal = gOld.result ? gOld.result.value : null;
                                if (oldVal && oldVal.emojiGroups) { groupEmojiData = oldVal; resolve(oldVal); return; }
                                try {
                                    var raw = localStorage.getItem('nano_emoji_data') || localStorage.getItem('peach_home_data');
                                    if (raw) { var d = JSON.parse(raw); if (d && d.emojiGroups) { groupEmojiData = d; resolve(d); return; } }
                                } catch(err){}
                                resolve(null);
                            };
                            gOld.onerror = function(){ resolve(null); };
                        };
                        g.onerror = function(){ resolve(null); };
                    } catch(err){ resolve(null); }
                };
                req.onerror = function(){ resolve(null); };
            } catch(e){ resolve(null); }
        });
    }
    function renderGroupEmoji(){
        loadGroupEmojiData().then(function(d){
            var groups = (d && d.emojiGroups) || [];
            var groupsEl = $('emojiGroups'), gridEl = $('emojiGrid'), emptyEl = $('emojiEmpty');
            if (!groups.length) { groupsEl.innerHTML = ''; gridEl.innerHTML = ''; emptyEl.style.display = 'block'; return; }
            if (!groupEmojiGroupId || !groups.some(function(g){ return g.id === groupEmojiGroupId; })) groupEmojiGroupId = groups[0].id;
            groupsEl.innerHTML = '';
            groups.forEach(function(g){
                var tab = document.createElement('button');
                tab.className = 'ep-group-tab' + (g.id === groupEmojiGroupId ? ' active' : '');
                tab.textContent = g.name || '未命名';
                tab.addEventListener('click', function(){ groupEmojiGroupId = g.id; renderGroupEmoji(); });
                groupsEl.appendChild(tab);
            });
            var cur = groups.find(function(g){ return g.id === groupEmojiGroupId; });
            gridEl.innerHTML = '';
            if (!cur || !cur.emojis || !cur.emojis.length) { emptyEl.style.display = 'block'; return; }
            emptyEl.style.display = 'none';
            cur.emojis.forEach(function(em){
                var wrap = document.createElement('div');
                wrap.className = 'ep-item';
                wrap.style.cssText = 'position:relative;width:100%;height:auto;min-width:0;min-height:0;aspect-ratio:1/1;border-radius:10px;overflow:hidden;background:rgba(120,120,128,0.08);cursor:pointer;';
                var img = document.createElement('img');
                img.src = em.url; img.alt = em.name || ''; img.loading = 'lazy'; img.draggable = false;
                img.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:82%;height:82%;object-fit:contain;border-radius:6px;';
                wrap.appendChild(img);
                var nm = document.createElement('div');
                nm.className = 'ep-item-name';
                nm.textContent = em.name || '';
                nm.style.cssText = 'position:absolute;left:0;right:0;bottom:2px;font-size:9px;color:rgba(0,0,0,0.25);text-align:center;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:1.1;pointer-events:none;';
                wrap.appendChild(nm);
                wrap.addEventListener('click', function(){ sendGroupEmoji(em); });
                gridEl.appendChild(wrap);
            });
        });
    }
    function openGroupEmojiPanel(){
        var ov = $('emojiPanelOverlay');
        if (!ov) return;
        ov.classList.add('active');
        renderGroupEmoji();
    }
    function closeGroupEmojiPanel(){
        var ov = $('emojiPanelOverlay');
        if (ov) ov.classList.remove('active');
    }
    function sendGroupEmoji(em){
        closeGroupEmojiPanel();
        pushMsg({ type:'right', senderId:'me', isImage:true, emojiName: em.name || '', imageData:{ url: em.url, desc: em.name || '表情包', emojiName: em.name || '', isEmoji: true } });
        if (messageInput) messageInput.value = '';
        hideGroupEmojiRecommend();
        isWaitingForReply = true;
        updateSendState();
    }

    // ===== 根据关键词推荐表情包（群聊版）：出现关键词才显示，消失即隐藏 =====
    var groupEmojiRecommendEl = $('emojiRecommend');
    var GROUP_EMOJI_SYN = {
        '哭': ['哭', '伤心', '难过', '委屈', '流泪', '呜呜', '哭唧唧'],
        '笑': ['笑', '哈哈', '哈哈哈', '开心', '高兴', '嘻嘻', '快乐'],
        '生气': ['生气', '怒', '气', '烦', '恼', '恼火'],
        '爱': ['爱', '喜欢', '亲亲', '想', '抱抱', '么么'],
        '晚安': ['晚安', '睡', '困', '好梦', '睡觉'],
        '早安': ['早安', '早', '起床', '您好'],
        '谢谢': ['谢谢', '感谢', '多谢'],
        '饿': ['饿', '吃', '饭', '饿死', '干饭', '吃货'],
        '累': ['累', '疲惫', '困', '没力气', '瘫'],
        '好': ['好', '棒', '赞', '厉害', '不错', '可以', '优秀', '牛']
    };
    function hideGroupEmojiRecommend(){
        if (groupEmojiRecommendEl) { groupEmojiRecommendEl.innerHTML = ''; groupEmojiRecommendEl.classList.add('hidden'); }
    }
    function showGroupEmojiRecommend(emojis){
        if (!groupEmojiRecommendEl) return;
        groupEmojiRecommendEl.innerHTML = '';
        emojis.slice(0, 8).forEach(function(em){
            var item = document.createElement('div');
            item.className = 'er-item';
            var img = document.createElement('img');
            img.src = em.url; img.alt = em.name || ''; img.loading = 'lazy';
            item.appendChild(img);
            item.addEventListener('click', function(){
                hideGroupEmojiRecommend();
                sendGroupEmoji(em);
            });
            groupEmojiRecommendEl.appendChild(item);
        });
        groupEmojiRecommendEl.classList.remove('hidden');
    }
    function updateGroupEmojiRecommend(){
        var text = messageInput.value.trim();
        if (!text) { hideGroupEmojiRecommend(); return; }
        loadGroupEmojiData().then(function(d){
            if (!d || !d.emojiGroups) { hideGroupEmojiRecommend(); return; }
            var all = [];
            d.emojiGroups.forEach(function(g){ (g.emojis || []).forEach(function(e){ all.push(e); }); });
            var q = text.toLowerCase();
            var keywords = [q];
            Object.keys(GROUP_EMOJI_SYN).forEach(function(k){
                if (q.indexOf(k) !== -1 || k.indexOf(q) !== -1) keywords = keywords.concat(GROUP_EMOJI_SYN[k]);
            });
            // 去重
            var seen = {};
            keywords = keywords.filter(function(k){ if (seen[k]) return false; seen[k] = true; return true; });
            var matches = all.filter(function(e){
                var n = (e.name || '').toLowerCase();
                if (!n) return false;
                return keywords.some(function(kw){ return n.indexOf(kw) !== -1 || kw.indexOf(n) !== -1; });
            });
            if (matches.length > 0) showGroupEmojiRecommend(matches);
            else hideGroupEmojiRecommend();
        });
    }
    $('emojiBtn').addEventListener('click', openGroupEmojiPanel);
    var emojiPanelCloseEl = $('emojiPanelClose');
    if (emojiPanelCloseEl) emojiPanelCloseEl.addEventListener('click', closeGroupEmojiPanel);
    var emojiPanelOverlayEl = $('emojiPanelOverlay');
    if (emojiPanelOverlayEl) emojiPanelOverlayEl.addEventListener('click', function(e){ if (e.target === emojiPanelOverlayEl) closeGroupEmojiPanel(); });
    var imgLightboxEl = $('imgLightbox');
    if (imgLightboxEl) {
        imgLightboxEl.addEventListener('click', function(e){
            if (e.target === imgLightboxEl) { closeGroupImageLightbox(); return; }
            var btn = e.target.closest('[data-act]');
            if (!btn) return;
            var act = btn.dataset.act;
            var msg = lightboxMsgId ? messages.find(function(x){ return x.id === lightboxMsgId; }) : null;
            if (act === 'cancel') {
                closeGroupImageLightbox();
            } else if (!msg) {
                closeGroupImageLightbox();
            } else if (act === 'reroll') {
                closeGroupImageLightbox();
                var who = getMember(msg.senderId) || group.members[0];
                if (who) requestGroupImage(who, msg.imageData.genPrompt || msg.imageData.desc || '图片', { replaceMsgId: msg.id });
            } else if (act === 'view') {
                closeGroupImageLightbox();
                var cur = msg.imageData.genPrompt || msg.imageData.desc || '';
                var edited = prompt('查看/修改生图要求（可修改后重新生成）', cur);
                if (edited !== null && edited.trim() !== '' && edited.trim() !== cur) {
                    var who2 = getMember(msg.senderId) || group.members[0];
                    if (who2) requestGroupImage(who2, edited.trim(), { replaceMsgId: msg.id });
                }
            } else if (act === 'save') {
                downloadGroupImage(msg.imageData.url, (msg.imageData.genPrompt || 'group-image'));
                closeGroupImageLightbox();
            }
        });
    }

    // ========== 语音弹窗 ==========
    function openVoiceSheet(){
        $('vsInput').value = '';
        setVsTab('text');
        $('voiceSheetOverlay').classList.add('active');
    }
    function closeVoiceSheet(){
        $('voiceSheetOverlay').classList.remove('active');
        if (window.__rec) { try { window.__rec.stop(); } catch(e){} window.__rec = null; }
    }
    function setVsTab(tab){
        var tabText = $('vsTabText'), tabRecord = $('vsTabRecord');
        var input = $('vsInput'), recordBtn = $('vsRecordBtn');
        if (tab === 'text') {
            tabText.classList.add('active'); tabRecord.classList.remove('active');
            input.style.display = 'block'; recordBtn.style.display = 'none';
        } else {
            tabText.classList.remove('active'); tabRecord.classList.add('active');
            input.style.display = 'block'; recordBtn.style.display = 'flex';
        }
    }
    $('vsTabText').addEventListener('click', function(){ setVsTab('text'); });
    $('vsTabRecord').addEventListener('click', function(){ setVsTab('record'); });
    $('vsClose').addEventListener('click', closeVoiceSheet);
    $('vsCancel').addEventListener('click', closeVoiceSheet);
    $('vsSend').addEventListener('click', function(){
        var t = $('vsInput').value.trim();
        if (!t) { showAlert('提示','请输入语音内容'); return; }
        var dur = Math.max(3, Math.ceil(t.length / 4));
        pushMsg({ type:'right', senderId:'me', isVoice:true, voiceData:{ duration:dur }, transcript:t });
        closeVoiceSheet();
    });
    $('vsRecordBtn').addEventListener('click', function(){
        var btn = this;
        if (btn.classList.contains('recording')) {
            btn.classList.remove('recording');
            if (window.__rec) { try { window.__rec.stop(); } catch(e){} }
            $('vsRecordIcon').className = 'fas fa-microphone';
            $('vsRecordText').textContent = '点击开始录音';
        } else {
            btn.classList.add('recording');
            $('vsRecordIcon').className = 'fas fa-stop';
            $('vsRecordText').textContent = '录音中…点击停止';
            $('vsInput').value = '';
            if (window.SpeechRecognition || window.webkitSpeechRecognition) {
                try {
                    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
                    var rec = new SR();
                    rec.lang = 'zh-CN';
                    rec.continuous = true;
                    rec.interimResults = true;
                    rec.onresult = function(e){
                        var txt = '';
                        for (var i = 0; i < e.results.length; i++) txt += e.results[i][0].transcript;
                        $('vsInput').value = txt;
                    };
                    rec.onerror = function(){};
                    rec.start();
                    window.__rec = rec;
                } catch(e){}
            }
        }
    });
    $('voiceBtn').addEventListener('click', openVoiceSheet);

    // ========== 群昵称 ==========
    function openNicknamePopup(){
        var html = '<div style="max-height:300px;overflow-y:auto;">';
        group.members.forEach(function(m, i){
            html += '<div style="display:flex;align-items:center;gap:10px;padding:8px 4px;border-bottom:0.5px solid rgba(0,0,0,0.04);">' +
                '<div style="width:36px;height:36px;border-radius:50%;background:' + m.bg + ';color:#fff;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:600;">' + (m.initial||m.name.charAt(0)) + '</div>' +
                '<input data-idx="' + i + '" class="nick-input" type="text" value="' + (m.nick || m.name) + '" style="flex:1;border:1px solid rgba(0,0,0,0.08);border-radius:8px;padding:6px 10px;font-size:14px;outline:none;font-family:inherit;">' +
                '</div>';
        });
        html += '</div>';
        openActionPopup({
            title: '群昵称', subtitle: '修改群成员在本群的昵称',
            body: html,
            onConfirm: function(){
                document.querySelectorAll('.nick-input').forEach(function(inp){
                    var i = parseInt(inp.dataset.idx);
                    var v = inp.value.trim();
                    var m = group.members[i];
                    if (m && v && v !== m.nick) {
                        var oldNick = m.nick || m.name;
                        m.nick = v;
                        notifyGroupChange('用户把 ' + oldNick + ' 的群昵称改成了 ' + v);
                    }
                });
                saveGroup(group);
                renderMessages();
            }
        });
    }

    // ========== 通用弹窗 ==========
    var apPopup = $('actionPopup');
    var apCurrentAction = null;
    function openActionPopup(opts){
        $('apTitle').textContent = opts.title;
        $('apSubtitle').textContent = opts.subtitle || '';
        $('apBody').innerHTML = opts.body || '';
        $('apConfirm').textContent = opts.confirmText || '确定';
        apCurrentAction = opts.onConfirm;
        apPopup.classList.add('active');
        if (opts.onOpen) opts.onOpen();
    }
    $('apCancel').addEventListener('click', function(){ apPopup.classList.remove('active'); apCurrentAction = null; });
    $('apConfirm').addEventListener('click', function(){
        if (apCurrentAction) apCurrentAction();
        apPopup.classList.remove('active');
        apCurrentAction = null;
    });
    apPopup.addEventListener('click', function(e){ if (e.target === apPopup) { apPopup.classList.remove('active'); apCurrentAction=null; } });

    // ========== 图片弹窗 ==========
    function openImagePopup(){
        openActionPopup({
            title: '发送图片', subtitle: '选择相册，或输入文字生成文字图',
            body:
                '<div class="file-pick-row" id="ipPickRow">' +
                    '<span class="fp-label">从相册选择</span>' +
                    '<span class="fp-value" id="ipPickValue">' +
                        '<img class="fp-thumb" id="ipThumb">' +
                        '<span id="ipPickText">选择照片 ›</span>' +
                    '</span>' +
                '</div>' +
                '<div style="display:flex;align-items:center;padding:12px 14px;background:#fff;border-radius:12px;">' +
                    '<span style="font-size:15px;font-weight:500;color:#1c1c1e;width:70px;">文字图片</span>' +
                    '<input id="ipText" type="text" maxlength="50" placeholder="输入文字，生成文字图..." style="flex:1;border:none;outline:none;text-align:right;font-size:15px;">' +
                '</div>' +
                '<input type="file" id="ipFile" accept="image/*" style="display:none;">',
            onOpen: function(){
                var fileInput = document.getElementById('ipFile');
                document.getElementById('ipPickRow').addEventListener('click', function(){ fileInput.click(); });
                fileInput.addEventListener('change', function(){
                    var f = this.files[0];
                    if (!f) return;
                    var r = new FileReader();
                    r.onload = function(ev){
                        var thumb = document.getElementById('ipThumb');
                        thumb.src = ev.target.result;
                        thumb.classList.add('show');
                        document.getElementById('ipPickText').textContent = '已选择';
                    };
                    r.readAsDataURL(f);
                });
            },
            onConfirm: function(){
                var file = document.getElementById('ipFile').files[0];
                var text = document.getElementById('ipText').value.trim();
                if (file) {
                    var r = new FileReader();
                    r.onload = function(ev){
                        pushMsg({ type:'right', senderId:'me', isImage:true, imageData:{ url:ev.target.result, desc:'照片' } });
                    };
                    r.readAsDataURL(f);
                } else if (text) {
                    pushMsg({ type:'right', senderId:'me', isImage:true, text: text, imageData:{ textImage: true, desc: text } });
                }
            }
        });
    }

    // ========== 群公告 ==========
    function openNoticePopup(){
        openActionPopup({
            title: '发布群公告', subtitle: '所有群成员将收到并需要确认',
            body: '<textarea id="npText" placeholder="输入群公告内容..." style="width:100%;min-height:100px;resize:none;border:1px solid rgba(0,0,0,0.08);border-radius:12px;padding:12px;font-size:15px;font-family:inherit;outline:none;background:#fff;box-sizing:border-box;"></textarea>',
            onConfirm: function(){
                var text = document.getElementById('npText').value.trim();
                if (!text) { showAlert('提示','请输入公告内容'); return; }
                var noticeId = 'notice_' + Date.now();
                pushMsg({
                    type:'right', senderId:'me', isCard: true,
                    cardData: { cardType: 'notice', noticeId: noticeId, text: text, confirmed: {} }
                });
                group.notice = text;
                saveGroup(group);
                renderHeader();
                pendingNotice = noticeId;
            }
        });
    }

    // ========== 群接龙 ==========
    function openChainPopup(){
        openActionPopup({
            title: '发起群接龙', subtitle: '设置标题后群成员可参与接龙',
            body:
                '<input id="cpTitle" type="text" maxlength="20" placeholder="接龙标题，如：周六聚餐" style="width:100%;padding:12px;border:1px solid rgba(0,0,0,0.08);border-radius:12px;font-size:15px;font-family:inherit;outline:none;background:#fff;margin-bottom:8px;box-sizing:border-box;">' +
                '<input id="cpDesc" type="text" maxlength="40" placeholder="补充说明（可选）" style="width:100%;padding:12px;border:1px solid rgba(0,0,0,0.08);border-radius:12px;font-size:15px;font-family:inherit;outline:none;background:#fff;box-sizing:border-box;">',
            onConfirm: function(){
                var title = document.getElementById('cpTitle').value.trim();
                var desc = document.getElementById('cpDesc').value.trim();
                if (!title) { showAlert('提示','请输入接龙标题'); return; }
                var chainId = 'chain_' + Date.now();
                pushMsg({
                    type:'right', senderId:'me', isCard: true,
                    cardData: { cardType: 'chain', chainId: chainId, title: title, desc: desc, chain: [] }
                });
                pendingChain = chainId;
            }
        });
    }

    // ========== 旁白 ==========
    function openNarrationPopup(){
        openActionPopup({
            title: '旁白', subtitle: '以系统消息发送，角色会当作场景旁白，不会当成你说的话',
            body: '<textarea id="narrText" placeholder="描写场景、环境、气氛或某个角色的动作与心理，例如：窗外开始下雨，房间里安静下来..." style="width:100%;min-height:110px;resize:none;border:1px solid rgba(0,0,0,0.08);border-radius:12px;padding:12px;font-size:15px;font-family:inherit;outline:none;background:#fff;box-sizing:border-box;"></textarea>',
            confirmText: '发送旁白',
            onConfirm: function(){
                var el = document.getElementById('narrText');
                var text = el ? String(el.value || '').trim() : '';
                if (!text) { showAlert('提示', '请输入旁白内容'); return; }
                pushMsg({ type:'left', isTip:true, isNarration:true, text:text });
                // 旁白只负责把场景写进上下文，不自动请求模型。
                // 群友什么时候接话由用户点击发送键决定，避免一条旁白立刻触发一大段回复。
                if (!groupReplying) {
                    isWaitingForReply = true;
                    updateSendState();
                }
            }
        });
    }

    // ========== 更多菜单 ==========
    var moreOverlay = $('moreOverlay');
    $('moreBtn').addEventListener('click', function(e){
        e.stopPropagation();
        moreOverlay.classList.toggle('active');
    });
    document.addEventListener('click', function(e){
        if (!moreOverlay.contains(e.target) && e.target !== $('moreBtn')) moreOverlay.classList.remove('active');
    });
    moreOverlay.querySelectorAll('.more-item').forEach(function(item){
        item.addEventListener('click', function(){
            var act = item.dataset.action;
            moreOverlay.classList.remove('active');
            if (userLeft && ['redpacket','image','chain','notice','nickname','invitechar'].indexOf(act) > -1) {
                showAlert('提示', '你已退出群聊，只能以第三方视角旁观');
                return;
            }
            if (act === 'reroll') doReroll();
            else if (act === 'redpacket') openRedPacketSheet();
            else if (act === 'image') openImagePopup();
            else if (act === 'chain') openChainPopup();
            else if (act === 'notice') openNoticePopup();
            else if (act === 'narration') openNarrationPopup();
            else if (act === 'nickname') openNicknamePopup();
            else if (act === 'offline') openOffline();
            else if (act === 'memory') openMemory();
            else if (act === 'invitechar') openInviteCharPopup();
        });
    });

    // ========== 发红包（只普通） ==========
    var rpOverlay = $('rpOverlay');
    function openRedPacketSheet(){
        if (userLeft) { showAlert('提示', '你已退出群聊，只能以第三方视角旁观，不能发红包'); return; }
        $('rpAmount').value = '0';
        $('rpWish').value = '恭喜发财';
        $('rpDisplay').textContent = '0.00';
        // 默认按群总人数（含自己）一人一个；个数由用户自己改，不做系统内置缩减
        var totalPeople = Math.max(1, group.members.length + 1);
        $('rpCount').value = String(totalPeople);
        $('rpCount').max = '999';
        rpOverlay.classList.add('active');
    }
    $('rpBack').addEventListener('click', function(){ rpOverlay.classList.remove('active'); });
    $('rpAmount').addEventListener('input', function(){
        var v = parseFloat(this.value) || 0;
        $('rpDisplay').textContent = v.toFixed(2);
    });
    $('rpSendBtn').addEventListener('click', async function(){
        var amt = parseFloat($('rpAmount').value) || 0;
        if (amt <= 0) { showAlert('提示','请输入有效金额'); return; }
        var bal = await walletGetBalance();
        if (bal <= 0) { showAlert('提示','钱包余额为 0，无法发红包'); return; }
        var wish = $('rpWish').value.trim() || '恭喜发财';
        var count = parseInt($('rpCount').value) || 1;
        if (count < 1) count = 1;
        if (count > 999) count = 999;
        if (window.NanoPay && NanoPay.payInteractively) {
            var paid = await NanoPay.payInteractively(amt, '群红包：' + wish, { title: '发红包' });
            if (!paid) return;
        } else {
            walletAdd(-amt, '群红包：' + wish);
        }
        var rpId = 'rp_' + Date.now();
        pushMsg({
            type:'right', senderId:'me', isCard: true,
            cardData: {
                cardType: 'redpacket', rpId: rpId, amount: amt.toFixed(2),
                title: wish, count: count, opened: false, claims: []
            }
        });
        rpOverlay.classList.remove('active');
        // 点击回复后，AI 会先做出反应，成员随后领取（见 runPendingFeatureReactions）
        pendingRedPacket.push(rpId);
    });

    // ========== 开红包 ==========
    var openRpOverlay = $('openRpOverlay');
    var currentRpId = null;
    function paintGroupPopupAvatar(el){
        if (!el) return;
        el.innerHTML = '';
        if (group.avatar) {
            var img = document.createElement('img');
            img.src = group.avatar;
            img.alt = '';
            img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;border-radius:inherit;';
            el.appendChild(img);
        } else {
            el.textContent = String(group.name || '群').charAt(0);
        }
    }
    function openRedPacketOpen(rpId){
        var msg = messages.find(function(x){ return x.cardData && x.cardData.rpId === rpId; });
        if (!msg) return;
        currentRpId = rpId;
        var sender = getMember(msg.senderId) || { name: '群友', initial: '群' };
        $('openRpSender').textContent = (sender.nick || sender.name) + ' 发出的红包';
        paintGroupPopupAvatar($('openRpAvatar'));
        $('openRpWish').textContent = msg.cardData.title || '恭喜发财';
        $('openRpBtn').textContent = '開';
        $('openRpBtn').classList.remove('opened');
        openRpOverlay.classList.add('active');
    }
    $('openRpClose').addEventListener('click', function(){ openRpOverlay.classList.remove('active'); });
    $('openRpBtn').addEventListener('click', function(){
        if (userLeft) { openRpOverlay.classList.remove('active'); showAlert('提示', '你已退出群聊，只能旁观大家抢红包'); return; }
        var btn = this;
        if (btn.classList.contains('opened')) {
            openRpOverlay.classList.remove('active');
            openRpDetail(currentRpId);
            return;
        }
        var msg = messages.find(function(x){ return x.cardData && x.cardData.rpId === currentRpId; });
        if (!msg) return;
        var cd = msg.cardData;
        var total = parseFloat(cd.amount) || 0;
        var claims = cd.claims || [];
        var count = cd.count || Math.max(1, group.members.length + 1);
        if (claims.length >= count) {
            openRpOverlay.classList.remove('active');
            showAlert('提示', '红包已被领完');
            openRpDetail(currentRpId);
            return;
        }
        var claimed = claims.reduce(function(s, c){ return s + (parseFloat(c.amount) || 0); }, 0);
        var remain = Math.max(0, Math.round((total - claimed) * 100) / 100);
        var remainCount = Math.max(1, count - claims.length);
        var take;
        if (remainCount === 1) take = remain;
        else {
            var maxTake = remain - (remainCount - 1) * 0.01;
            var avg = remain / remainCount;
            take = Math.min(maxTake, Math.max(0.01, Math.round((avg * (0.5 + Math.random() * 0.8)) * 100) / 100));
        }
        claims.push({ name: currentUser.nick || currentUser.name, amount: take, time: nowTime(), bg: currentUser.bg, initial: currentUser.initial, isMe: true });
        cd.claims = claims;
        cd.myAmount = take;
        cd.opened = true;
        saveMsgs();
        renderMessages();
        var sender = getMember(msg.senderId) || { name: '群友' };
        pushTip((currentUser.nick || currentUser.name) + ' 领取了 ' + (sender.nick || sender.name || '群友') + ' 的红包 ' + take.toFixed(2) + ' 元');
        walletAdd(take, '领取群红包：' + (sender.nick || sender.name || '群友'));
        btn.textContent = '¥' + take.toFixed(2);
        btn.classList.add('opened');
    });

    // ========== 红包内页 ==========
    var rpDetailOverlay = $('rpDetailOverlay');
    function openRpDetail(rpId){
        var msg = messages.find(function(x){ return x.cardData && x.cardData.rpId === rpId; });
        if (!msg) return;
        var cd = msg.cardData;
        var sender = getMember(msg.senderId) || { name: '群友', initial: '群' };
        $('rpDetailSender').textContent = (sender.nick || sender.name) + ' 发出的红包';
        paintGroupPopupAvatar($('rpDetailAvatar'));
        $('rpDetailWish').textContent = cd.title || '恭喜发财';
        $('rpDetailMyAmount').textContent = (cd.myAmount || 0).toFixed(2);
        var claims = cd.claims || [];
        var totalAmt = parseFloat(cd.amount) || 0;
        var rpTotalCount = Math.max(1, parseInt(cd.count, 10) || 1);
        var rpDone = claims.length >= rpTotalCount;
        $('rpDetailSummary').textContent = '共 ' + totalAmt.toFixed(2) + ' 元 · ' + claims.length + '/' + rpTotalCount + ' 个红包' + (rpDone ? '，已抢光' : '，还剩 ' + (rpTotalCount - claims.length) + ' 个');
        var list = $('rpDetailList');
        list.innerHTML = '';
        var maxAmount = 0, maxIdx = -1;
        claims.forEach(function(c, i){ if (c.amount > maxAmount) { maxAmount = c.amount; maxIdx = i; } });
        claims.forEach(function(c, i){
            var item = document.createElement('div');
            item.className = 'rp-detail-item';
            var name = c.name || '群友';
            var m = getMemberByName(name);
            var bg = c.bg || (m ? m.bg : '#8e8e93');
            var initial = c.initial || (m ? m.initial : name.charAt(0));
            item.innerHTML =
                '<div class="rp-di-av" style="background:' + bg + ';">' + initial + '</div>' +
                '<div class="rp-di-mid"><div class="rp-di-name">' + name + '</div><div class="rp-di-time">' + (c.time || '刚刚') + '</div></div>' +
                '<div class="rp-di-right"><div class="rp-di-amt">' + (c.amount || 0).toFixed(2) + '元</div>' + (i === maxIdx ? '<div class="rp-di-best">👑 手气最佳</div>' : '') + '</div>';
            list.appendChild(item);
        });
        rpDetailOverlay.classList.add('active');
    }
    $('rpDetailBack').addEventListener('click', function(){ rpDetailOverlay.classList.remove('active'); });

    // ========== 重roll ==========
    var groupRerollReason = '';
    async function doReroll(){
        var lastLeftIdx = -1;
        for (var i = messages.length - 1; i >= 0; i--) {
            if (messages[i].type === 'left') { lastLeftIdx = i; break; }
        }
        if (lastLeftIdx === -1) { showAlert('提示','没有可重roll的回复'); return; }
        if (window.NanoReroll) {
            var reason = await NanoReroll.ask({ title: '重roll 群聊', subtitle: '上一版哪里不对？留空也可以直接重写' });
            if (reason === null) return;
            groupRerollReason = reason || '';
        }
        var start = lastLeftIdx;
        for (var j = lastLeftIdx - 1; j >= 0; j--) {
            if (messages[j].type === 'left') start = j; else break;
        }
        messages.splice(start, lastLeftIdx - start + 1);
        saveMsgs(); renderMessages();
        setTimeout(function(){ requestGroupReply(); }, 400);
    }

    // ========== 线下 / 记忆 ==========
    function openOffline(){
        var url = 'offline.html?chat=' + encodeURIComponent(chatId) + '&name=' + encodeURIComponent(group.name || '群聊') + '&v=20261219a';
        if (window.parent !== window) window.parent.postMessage({ type:'openFullscreen', url:url, title:'线下' }, '*');
        else location.href = url;
    }
    function openMemory(){
        var url = 'memory.html?v=20261222a&chat=' + encodeURIComponent(chatId) + '&group=1&name=' + encodeURIComponent(group.name || '群聊');
        if (window.parent !== window) window.parent.postMessage({ type:'openFullscreen', url:url, title:'记忆' }, '*');
        else location.href = url;
    }

    // ========== 邀请角色进群（对方私聊出现邀请卡片，同意后才进群） ==========
    function openInviteCharPopup(){
        getCharactersFromDB().then(function(allChars){
            var inIds = {};
            group.members.forEach(function(m){ inIds[m.id] = true; if (m.name) inIds[m.name] = true; });
            var pendingIds = {};
            try {
                (window.GroupInvites ? window.GroupInvites.list() : []).forEach(function(x){
                    if (x && x.status === 'pending' && x.direction === 'user' && x.groupId === chatId) pendingIds[x.toCharId] = true;
                });
            } catch(e){}
            var pool = (allChars || []).filter(function(c){ return c && c.id && !c.nanoAssistant && !inIds[c.id] && !(c.name && inIds[c.name]) && !pendingIds[c.id]; });
            var html = '<div style="max-height:320px;overflow-y:auto;">';
            if (!pool.length) {
                html += '<div style="padding:18px 0;text-align:center;color:#8e8e93;font-size:13px;">没有可邀请的角色</div>';
            } else {
                pool.forEach(function(c, i){
                    var av = c.avatar ? '<img src="' + c.avatar + '" style="width:100%;height:100%;object-fit:cover;">' : ((c.name || '?').charAt(0));
                    html += '<label style="display:flex;align-items:center;gap:10px;padding:9px 4px;cursor:pointer;border-bottom:0.5px solid rgba(0,0,0,0.05);">' +
                        '<input type="checkbox" class="invite-char-cb" data-idx="' + i + '" style="width:18px;height:18px;">' +
                        '<span style="width:38px;height:38px;border-radius:50%;background:' + memberBg(i) + ';color:#fff;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:600;overflow:hidden;flex-shrink:0;">' + av + '</span>' +
                        '<span style="font-size:15px;color:#1c1c1e;">' + (c.name || c.id) + '</span>' +
                        '</label>';
                });
            }
            html += '</div>';
            openActionPopup({
                title: '邀请角色进群',
                subtitle: '发送邀请后，请到该角色的私聊点“回复”，TA 同意后才会进群',
                body: html,
                onConfirm: function(){
                    var checked = document.querySelectorAll('.invite-char-cb:checked');
                    if (!checked.length) return;
                    var inviter = currentUser.nick || currentUser.name || '你';
                    var sent = 0;
                    checked.forEach(function(cb){
                        var c = pool[parseInt(cb.dataset.idx)];
                        if (!c || !window.GroupInvites) return;
                        window.GroupInvites.add({
                            groupId: chatId, groupName: group.name || '群聊',
                            fromName: inviter, toCharId: c.id, toName: c.name || c.id,
                            direction: 'user', status: 'pending'
                        });
                        pushTip('「' + inviter + '」向「' + (c.name || c.id) + '」发送了进群邀请，等待对方回复');
                        sent++;
                    });
                    if (sent) showAlert('邀请已发送', '请到被邀请角色的私聊里点击回复，TA 会自己决定是否进群');
                }
            });
        });
    }

    // ========== 提示 ==========
    function showAlert(title, msg){
        $('alertTitle').textContent = title;
        $('alertMessage').textContent = msg;
        $('iosAlert').classList.add('active');
    }
    $('alertButton').addEventListener('click', function(){ $('iosAlert').classList.remove('active'); });

    // ========== 长按/双击菜单 ==========
    var longpressMenu = $('longpressMenu');
    var longpressTarget = null;
    function showLongpress(row, x, y){
        longpressTarget = row;
        longpressMenu.classList.add('active');
        // 先展开再量尺寸，然后把菜单完整限制在屏幕内
        var pad = 10;
        var vw = window.innerWidth || 1, vh = window.innerHeight || 1;
        var mw = longpressMenu.offsetWidth || 190;
        var mh = longpressMenu.offsetHeight || 340;
        var left = Math.max(pad, Math.min(vw - mw - pad, x - mw / 2));
        var top = Math.max(pad, Math.min(vh - mh - pad, y - 20));
        longpressMenu.style.left = left + 'px';
        longpressMenu.style.top = top + 'px';
    }
    messageContainer.addEventListener('dblclick', function(e){
        var row = e.target.closest('.message-row');
        if (!row) return;
        e.preventDefault();
        showLongpress(row, e.clientX, e.clientY);
    });
    var touchTimer = null;
    messageContainer.addEventListener('touchstart', function(e){
        var row = e.target.closest('.message-row');
        if (!row) return;
        var t = e.touches[0];
        touchTimer = setTimeout(function(){ showLongpress(row, t.clientX, t.clientY); }, 500);
    }, { passive: true });
    messageContainer.addEventListener('touchend', function(){ clearTimeout(touchTimer); });
    messageContainer.addEventListener('touchmove', function(){ clearTimeout(touchTimer); });
    document.addEventListener('click', function(e){
        if (!longpressMenu.contains(e.target)) { longpressMenu.classList.remove('active'); longpressTarget = null; }
    });
    longpressMenu.querySelectorAll('.menu-item').forEach(function(item){
        item.addEventListener('click', function(){
            var act = item.dataset.action;
            longpressMenu.classList.remove('active');
            if (!longpressTarget) return;
            var id = longpressTarget.dataset.id;
            var idx = messages.findIndex(function(m){ return m.id === id; });
            if (idx === -1) return;
            var m = messages[idx];
            if (act === 'reply') setQuote(id);
            else if (act === 'recall') {
                var recallContent = m.text || (m.isImage ? '图片' : (m.isVoice ? '语音' : (m.isCard ? '卡片' : '')));
                messages[idx].recalled = true;
                messages[idx].recallContent = recallContent;
                saveMsgs(); renderMessages();
            } else if (act === 'delete') {
                messages.splice(idx, 1);
                saveMsgs(); renderMessages();
            } else if (act === 'multiselect') enterMultiSelect();
            else if (act === 'favorite') showAlert('提示','已收藏');
            else if (act === 'edit') {
                var newText = prompt('编辑消息', m.text || '');
                if (newText !== null && newText.trim()) {
                    messages[idx].text = newText.trim();
                    saveMsgs(); renderMessages();
                }
            }
            longpressTarget = null;
        });
    });

// ========== 多选 ==========
var multiSelectBar = $('multiSelectBar');
var selectedIds = new Set();
var isMulti = false;

function enterMultiSelect(){
    isMulti = true;
    selectedIds.clear();
    multiSelectBar.style.display = 'flex';
    // 用 rAF 触发 CSS transition（因为 display 从 none → flex 时，class 切换要在下一帧才生效）
    requestAnimationFrame(function(){
        multiSelectBar.classList.add('show');
    });
    document.querySelectorAll('.message-row').forEach(function(r){
        r.classList.add('multi-mode');
    });
    messageScroll.classList.add('multi-mode');
    updateMsCount();
}

function exitMultiSelect(){
    isMulti = false;
    selectedIds.clear();
    multiSelectBar.classList.remove('show');
    setTimeout(function(){ multiSelectBar.style.display = 'none'; }, 250);
    document.querySelectorAll('.message-row').forEach(function(r){
        r.classList.remove('multi-mode');
        r.classList.remove('selected');
    });
    messageScroll.classList.remove('multi-mode');
    updateMsCount();
}

function updateMsCount(){
    $('msCount').textContent = '已选 ' + selectedIds.size + ' 条';
}

$('msCancel').addEventListener('click', exitMultiSelect);

var msForwardBtn = $('msForward');
if (msForwardBtn) msForwardBtn.addEventListener('click', function(){
    if (selectedIds.size === 0) return;
    var picked = messages.filter(function(m){ return m && selectedIds.has(m.id); });
    var items = picked.map(function(m){
        var text = String(m.text || '').trim();
        if (m.isImage) text = '[图片] ' + String((m.imageData && m.imageData.desc) || '');
        else if (m.isVoice) text = '[语音] ' + String(m.transcript || '');
        else if (m.isCard) text = '[卡片] ' + String((m.cardData && (m.cardData.title || m.cardData.sub)) || '');
        var who = '我';
        if (m.type !== 'right') {
            var mem = getMember(m.senderId);
            who = mem ? (mem.nick || mem.name || '成员') : '成员';
        } else {
            who = settings.myNick || '我';
        }
        return { who: who, text: text.slice(0, 400), time: String(m.time || '') };
    });
    if (!items.length) return;
    exitMultiSelect();
    if (window.NanoForward) {
        var rg = loadRegistryGroup();
        window.NanoForward.open({
            sourceName: group.name || '群聊',
            sourceKind: 'group',
            currentId: chatId,
            owner: String((rg && (rg.createdBy || rg.ownerUid)) || ''),
            items: items
        });
    } else {
        var tip = document.createElement('div');
        tip.textContent = '转发组件未加载，请刷新页面后重试';
        tip.style.cssText = 'position:fixed;left:50%;bottom:100px;transform:translateX(-50%);z-index:99999;padding:10px 16px;border-radius:12px;background:rgba(28,28,30,.92);color:#fff;font-size:14px;';
        document.body.appendChild(tip);
        setTimeout(function(){ try { tip.remove(); } catch(e) {} }, 1800);
    }
});

$('msDelete').addEventListener('click', function(){
    if (selectedIds.size === 0) return;
    messages = messages.filter(function(m){ return !selectedIds.has(m.id); });
    saveMsgs();
    renderMessages();
    exitMultiSelect();
});

messageContainer.addEventListener('click', function(e){
    if (!isMulti) return;
    var row = e.target.closest('.message-row');
    if (!row) return;
    var id = row.dataset.id;
    if (selectedIds.has(id)) {
        selectedIds.delete(id);
        row.classList.remove('selected');
    } else {
        selectedIds.add(id);
        row.classList.add('selected');
    }
    updateMsCount();
});

    // ========== 卡片点击 ==========
    messageContainer.addEventListener('click', function(e){
        var fwCard = e.target.closest('.bubble-card.forwardBundle');
        if (fwCard) {
            var fwRow = fwCard.closest('.message-row');
            var fwMsg = fwRow ? messages.find(function(m){ return m.id === fwRow.dataset.id; }) : null;
            if (fwMsg && fwMsg.cardData) {
                if (window.NanoForward && window.NanoForward.openViewer) window.NanoForward.openViewer(fwMsg.cardData);
            }
            return;
        }
        var rpCard = e.target.closest('.bubble-card.redpacket');
        if (rpCard) {
            var row = rpCard.closest('.message-row');
            if (!row) return;
            var msg = messages.find(function(m){ return m.id === row.dataset.id; });
            if (!msg || !msg.cardData) return;
            // 自己发的红包也可以抢（群里所有人都能抢，发送者不例外）
            if (msg.cardData.opened) openRpDetail(msg.cardData.rpId);
            else openRedPacketOpen(msg.cardData.rpId);
            return;
        }
        var noticeBtn = e.target.closest('[data-notice]');
        if (noticeBtn) {
            var nid = noticeBtn.dataset.notice;
            var nmsg = messages.find(function(m){ return m.cardData && m.cardData.noticeId === nid; });
            if (nmsg) {
                nmsg.cardData.confirmed['me'] = true;
                saveMsgs(); renderMessages();
                pushTip('用户确认了群公告');
                pendingNotes.push('用户确认了群公告');
            }
            return;
        }
        var chainBtn = e.target.closest('[data-chain]');
        if (chainBtn) {
            if (userLeft) { showAlert('提示', '你已退出群聊，只能旁观'); return; }
            var cid = chainBtn.dataset.chain;
            var cmsg = messages.find(function(m){ return m.cardData && m.cardData.chainId === cid; });
            if (cmsg) {
                var text = prompt('输入你的接龙内容', '我参与');
                if (text && text.trim()) {
                    cmsg.cardData.chain.push({ name: currentUser.nick || currentUser.name, text: text.trim() });
                    saveMsgs(); renderMessages();
                    pushTip('用户接龙了「' + (cmsg.cardData.title || '') + '」');
                    pendingNotes.push('用户接龙了「' + (cmsg.cardData.title || '') + '」');
                }
            }
            return;
        }
    });

    // ========== 返回 / 设置页跳转 ==========
    $('backBtn').addEventListener('click', function(){
        // 群聊是从 chat.html 的群聊 tab 进来的，返回时必须回到这个 tab，
        // 不能退到桌面/首页，也不能退到私聊列表。
        if (window.parent === window) { history.back(); return; }
        try { sessionStorage.setItem('nano_chat_active_page', JSON.stringify({ page:'chat', tab:'groups', at:Date.now() })); } catch(e) {}
        window.parent.postMessage({ type:'closeGroupToChat' }, '*');
        // 外壳版本较旧/没收到消息时兜底：直接把当前群聊帧换成 chat.html 群聊 tab。
        setTimeout(function(){
            try {
                var fe = window.frameElement;
                if (fe && window.getComputedStyle(fe).display === 'none') return;
                location.href = 'chat.html?tab=groups';
            } catch(e) {}
        }, 450);
    });
    function openGroupSetting(){
        var url = 'group-setting.html?chat=' + encodeURIComponent(chatId) + '&v=20261219a';
        if (window.parent !== window) window.parent.postMessage({ type:'openFullscreen', url:url, title:'群设置', source:'groups' }, '*');
        else location.href = url;
    }
    $('topbarAvatar').addEventListener('click', openGroupSetting);
    $('noticeMore').addEventListener('click', openGroupSetting);
    if ($('noticeClose')) $('noticeClose').addEventListener('click', function(){
        group.notice = '';
        group.profileTs = Date.now();
        saveGroup(group);
        renderHeader();
        applyChatInsets();
        showAlert('提示', '群公告已移除');
    });

    // ========== 监听变化 ==========
    window.addEventListener('storage', function(e){
        // group-store 会把群聊键按 user 加后缀；这里同时接受旧键和当前 user 的作用域键
        function keyIs(base){ try { return e.key === base || (window.GroupStore && e.key === window.GroupStore.scopeKey(base)); } catch (err) { return e.key === base; } }
        if (e && e.key === 'nano_group_member_state_' + chatId) {
            applyObserverMode();
            renderHeader();
        }
        if (keyIs(GROUP_KEY)) {
            __lastGroupRaw = e.newValue || '';
            if (e.newValue) {
                try { var sg = JSON.parse(e.newValue); if (sg && sg.members) group = sg; } catch (err) {}
            }
            // 退出/拉回群聊是在另一个页面改的：storage 事件已经更新 group，
            // 这里必须同步旁观状态，否则轮询会因为 __lastGroupRaw 相同而跳过。
            applyObserverMode();
            renderHeader(); renderMessages();
        }
        if (keyIs(MSG_KEY)) { messages = loadMsgs(); renderMessages(); }
        if (keyIs(SETTINGS_KEY)) {
            settings = loadSettings();
            currentUser.title = currentSelfTitle();
            renderMessages();
        }
        if (keyIs(BG_KEY)) applyBackground();
    });
    document.addEventListener('visibilitychange', function(){
        if (!document.hidden) {
            // 不要用 loadGroup() 重读 localStorage（可能还是旧资料）；
            // 保持内存里的群对象，再从 IndexedDB 拉一次权威值。
            settings = loadSettings();
            currentUser.title = currentSelfTitle();
            renderHeader(); applyBackground();
            readGroupStored();
            resolveIdentities().then(function(){ renderHeader(); renderMessages(); });
        }
    });
    // 群聊页常驻后台：从别的页面回来时恢复阅读状态并刷新数据
    window.addEventListener('message', function(e){
        var d = e && e.data;
        if (!d || (d.type !== 'nanoOverlayOpen' && d.type !== 'nanoOverlayReopen')) return;
        if (d.type === 'nanoOverlayOpen' && d.chatId && d.chatId !== chatId) return;
        pageLeaving = false;
        settings = loadSettings();
        messages = loadMsgs();
        currentUser.title = currentSelfTitle();
        try { if (window.NanoBadge) window.NanoBadge.setContext(chatId); } catch (err) {}
        renderHeader(); applyBackground();
        readGroupStored();
        resolveIdentities().then(function(){ renderHeader(); renderMessages(); });
    });

    // 兜底轮询：群设置在别的页面改了成员/资料，这里也能及时刷新（storage 事件有时收不到）
    var __lastGroupRaw = localStorage.getItem(GROUP_KEY) || '';
    var __groupRawApplying = false;
    function applyGroupRaw(raw){
        if(!raw || raw === __lastGroupRaw || __groupRawApplying) {
            // 数据没变也要刷新旁观状态：退出群聊的标记可能已经通过 storage 事件写进 group。
            try { applyObserverMode(); renderHeader(); } catch (e) {}
            return;
        }
        var g = null;
        try { g = JSON.parse(raw); } catch (e) { return; }
        if(!g || !g.members) return;
        __groupRawApplying = true;
        __lastGroupRaw = raw;
        group = syncExternalMemberState(g);
        applyObserverMode();
        renderHeader();
        resolveIdentities().then(function(){ renderHeader(); renderMessages(); }).then(function(){ __groupRawApplying = false; }, function(){ __groupRawApplying = false; });
    }
    function readGroupStored(){
        // IndexedDB 是权威副本（localStorage 写满时只有它还保存着最新资料）。
        if (window.GroupStore && GroupStore.get) {
            GroupStore.get(GROUP_KEY).then(function(v){
                if (v) { applyGroupRaw(v); return; }
                applyGroupRaw(localStorage.getItem(GROUP_KEY) || '');
            }).then(markGroupHydrated, function(){
                applyGroupRaw(localStorage.getItem(GROUP_KEY) || '');
                markGroupHydrated();
            });
            return;
        }
        applyGroupRaw(localStorage.getItem(GROUP_KEY) || '');
        markGroupHydrated();
    }
    setInterval(function () { if (document.visibilityState !== 'hidden') readGroupStored(); }, 15000);
    window.addEventListener('message', function(e){
        var d = e && e.data;
        if (!d || d.type !== 'groupsDataUpdated') return;
        if (d.groupId && String(d.groupId) !== String(chatId)) return;
        // IDB 是异步写的：立刻读一次，稍后再读一次，避免刚保存时读到旧值。
        readGroupStored();
        setTimeout(readGroupStored, 260);
        setTimeout(readGroupStored, 900);
        // 私聊里「把你拉回群」等变动会写 pending，群里正在打开时也要即时出现（去重后只出现一次）。
        setTimeout(function(){ try { consumePendingChanges(); } catch (e) {} }, 320);
    });

    // ========== 初始化 ==========
    try { if (window.NanoBadge) window.NanoBadge.setContext(chatId); } catch (e) {}
    applyBackground();
    renderHeader();
    renderMessages();
    updateSendState();
    syncGrayPinkComposer();
    dedupeAdjacentTips();
    consumePendingChanges();
    // 首屏也从 IndexedDB 补一次：localStorage 写满时群名 / 头像可能停在旧值。
    try { readGroupStored(); } catch (e) {}

    // 已退出群聊：转为第三方旁观。输入框仍可用，但发出的内容会作为旁白出现，
    // 不再有「用户成员发言」；点击空的发送键则让群友继续自己聊。
    function applyObserverMode(){
        var st = readExternalMemberState();
        if (st) {
            var stTs = Number(st.ts) || 0;
            var gTs = Number(group.memberStateTs) || 0;
            if (stTs > gTs) {
                group.userLeft = !!st.userLeft;
                group.observer = !!st.observer;
                group.memberStateTs = stTs;
            }
        }
        userLeft = !!group.userLeft;
        if (!messageInput || !sendBtn) return;
        messageInput.disabled = false;
        messageInput.placeholder = userLeft ? '你正在旁观，发送的内容会以旁白出现' : '发送到群聊';
        var emojiBtnEl = $('emojiBtn'), voiceBtnEl = $('voiceBtn');
        if (emojiBtnEl) emojiBtnEl.style.display = userLeft ? 'none' : '';
        if (voiceBtnEl) voiceBtnEl.style.display = userLeft ? 'none' : '';
        updateSendState();
    }
    applyObserverMode();

    // 从“查找聊天记录”跳转过来：定位到指定消息
    if (jumpMsgId) {
        setTimeout(function(){
            var row = messageContainer.querySelector('[data-id="' + jumpMsgId + '"]');
            if (row) {
                row.scrollIntoView({ block: 'center', behavior: 'smooth' });
                row.classList.add('jump-highlight');
                setTimeout(function(){ row.classList.remove('jump-highlight'); }, 2000);
            }
        }, 350);
    }

    // 断点续生成：上次离开时若回复还没生成完，回来继续“正在输入”并重新请求
    if (groupPendingGet()) {
        showGroupTyping();
        setTimeout(function(){ requestGroupReply(); }, 400);
    }
    resolveIdentities().then(function(){ renderHeader(); renderMessages(); try { consumePendingGroupCards(); } catch(e) {} });
})();

/* iOS 键盘：收缩群聊容器，让输入栏位于键盘（含附属栏）上方；父页面也会 postMessage 同步 */
(function () {
    var parentKb = 0, localKb = 0, kbBaseH = 0, localOpen = false;
    var parentVh = 0, localVh = 0;
    var isAndroid = /Android/i.test(navigator.userAgent || '');
    function apply() {
        // kb 用「布局视口底边 - 可视视口底边」计算：布局视口有没有随键盘缩小都不会重复扣，
        // 输入栏因此始终紧贴键盘上沿（iOS 悬浮键盘 / 安卓 WebView 都适用）。
        var kb = window.visualViewport ? localKb : Math.max(parentKb, localKb);
        var opened = window.visualViewport ? localOpen : (Math.max(parentKb, localKb) > 0.5);
        var vh = parentVh || localVh;
        document.documentElement.style.setProperty('--nano-kb', kb + 'px');
        if (opened && kb > 0.5 && vh > 0) document.documentElement.style.setProperty('--nano-vv-height', vh + 'px');
        else document.documentElement.style.removeProperty('--nano-vv-height');
        document.documentElement.classList.toggle('keyboard-open', opened);
    }
    function computeLocalKb(vv) {
        var layoutH = 0;
        try { layoutH = document.documentElement.clientHeight || 0; } catch (e) {}
        if (!layoutH) layoutH = window.innerHeight || 0;
        kbBaseH = Math.max(kbBaseH, layoutH, window.innerHeight || 0, vv.height || 0);
        var visibleBottom = Math.round((vv.offsetTop || 0) + (vv.height || 0));
        localVh = Math.max(0, visibleBottom);
        localOpen = (kbBaseH - visibleBottom) > 60;
        return Math.max(0, Math.round(layoutH - visibleBottom));
    }
    try {
        if (window.visualViewport) {
            var vv = window.visualViewport;
            var upd = function () { localKb = computeLocalKb(vv); apply(); };
            vv.addEventListener('resize', upd);
            vv.addEventListener('scroll', upd);
            window.addEventListener('orientationchange', function () { kbBaseH = 0; setTimeout(upd, 350); });
        }
    } catch (e) {}
    window.addEventListener('message', function (e) {
        var d = e.data;
        if (d && d.type === 'nanoKeyboard') {
            parentKb = Math.max(0, Math.round(Number(d.kb) || 0));
            parentVh = Math.max(0, Math.round(Number(d.vh) || 0));
            apply();
        }
    });
    function isField(t) { return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable); }
    function requery() {
        try { if (window.parent !== window) window.parent.postMessage({ type: 'nanoKeyboardQuery' }, '*'); } catch (err) {}
        try { if (window.visualViewport) localKb = computeLocalKb(window.visualViewport); } catch (err) {}
        apply();
        // iOS 键盘弹起后把消息滚到最新，避免输入栏下方内容被键盘/附属栏挡住
        try {
            var ae = document.activeElement;
            if (isField(ae)) {
                var sc = document.getElementById('messageScroll');
                if (sc) sc.scrollTop = sc.scrollHeight;
            }
        } catch (err) {}
    }
    document.addEventListener('focusin', function (e) {
        if (!isField(e.target)) return;
        [60, 160, 320, 520].forEach(function (t) { setTimeout(requery, t); });
    });
    document.addEventListener('focusout', function () {
        setTimeout(requery, 80);
        setTimeout(requery, 320);
    });
})();