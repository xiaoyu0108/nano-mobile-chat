/* ============================================================
   group-setting.js - 群设置逻辑
   ============================================================ */
(function(){
    'use strict';

    function getQueryParam(n){ return new URLSearchParams(location.search).get(n); }
    var chatId = getQueryParam('group') || getQueryParam('chat') || 'group_default';
    var GROUP_KEY = 'group_data_' + chatId;
    var MSG_KEY = 'group_msgs_' + chatId;
    var SETTINGS_KEY = 'group_settings_' + chatId;
    var BG_KEY = 'group_bg_' + chatId;
    var GROUPS_KEY = 'nano_groups_data';

    var LEVEL_COLORS = {
        1: '#a0a4b8', 2: '#7fb1e5', 3: '#5f9bea', 4: '#7a6fd9', 5: '#b66fd9', 6: '#e55fa0', 7: '#fa5151'
    };
    function levelColor(lv){ return LEVEL_COLORS[lv] || LEVEL_COLORS[1]; }

    var defaultGroup = {
        name: '',
        notice: '',
        avatar: '',
        ownerId: 'me',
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
            for (var i = 0; i < arr.length; i++) { if (arr[i] && String(arr[i].id) === String(chatId)) return arr[i]; }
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
            profileTs: Number(rg.profileTs) || 0,
            // 用户自己建的群才是群主；角色建的群，用户只是成员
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
            if (i > -1 && rg.memberSettings[i]) m.setting = rg.memberSettings[i];
        });
        return g;
    }

    // 和群聊页共用一份不带作用域的成员身份状态，避免两边 uid 不一致时读到旧值。
    function syncExternalMemberState(g){
        if (!g) return g;
        try {
            var raw = localStorage.getItem('nano_group_member_state_' + chatId);
            if (!raw) return g;
            var st = JSON.parse(raw);
            var stTs = st ? (Number(st.ts) || 0) : 0;
            var gTs = Number(g.memberStateTs) || 0;
            if (st && stTs > gTs) {
                g.userLeft = !!st.userLeft;
                g.observer = !!st.observer;
                g.memberStateTs = stTs;
            }
        } catch (e) {}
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
    function syncToRegistry(){
        try {
            var raw = localStorage.getItem(GROUPS_KEY);
            if (raw) {
                var data = JSON.parse(raw);
                if (data && Array.isArray(data.groups)) {
                    for (var i = 0; i < data.groups.length; i++) {
                        if (data.groups[i] && String(data.groups[i].id) === String(chatId)) {
                            data.groups[i].name = group.name || '';
                            data.groups[i].avatar = group.avatar || '';
                            data.groups[i].profileTs = Number(group.profileTs) || 0;
                            data.groups[i].members = group.members.map(function(m){ return m.id; });
                            data.groups[i].memberNames = group.members.map(function(m){ return m.name; });
                            data.groups[i].memberSettings = group.members.map(function(m){ return String(m.setting || ''); });
                            data.groups[i].createdBy = (group.ownerId && String(group.ownerId) !== 'me') ? group.ownerId : (data.groups[i].createdBy || '');
                            data.groups[i].ownerIsUser = isUserOwner();
                            break;
                        }
                    }
                    localStorage.setItem(GROUPS_KEY, JSON.stringify(data));
                }
            }
        } catch(e){}
        // 即使注册表暂时读不到，也必须广播：群列表会直接从 group_data_<id> / IndexedDB 读取。
        // 手机上大图头像落盘慢，多广播几次，避免群聊和群列表停在旧头像/旧群名。
        try {
            if (window.parent && window.parent !== window) {
                [0, 320, 1200, 2600].forEach(function(ms){
                    setTimeout(function(){
                        try { window.parent.postMessage({ type: 'groupsDataUpdated', groupId: chatId }, '*'); } catch(e) {}
                    }, ms);
                });
            }
        } catch(e){}
    }
    // 群资料以 IndexedDB 为准：页面刚打开时 localStorage 可能是旧值。
    // 在读完权威副本之前先不落盘，避免 resolveIdentities 用旧群名/旧头像覆盖新值。
    var __groupWriteReady = false;
    function writeGroupNow(g){ try { localStorage.setItem(GROUP_KEY, JSON.stringify(g)); } catch(e){} }
    function saveGroup(g){
        if (!__groupWriteReady || !g) return;
        // 别的页面可能刚改过群资料：profileTs 更大的一方为准。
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
    function markGroupWriteReady(){
        if (__groupWriteReady) return;
        __groupWriteReady = true;
        try { saveGroup(group); } catch (e) {}
    }
    function loadSettings(){
        try { var raw = localStorage.getItem(SETTINGS_KEY); if (raw){ var s=JSON.parse(raw); if(s) return Object.assign({}, defaultSettings, s); } } catch(e){}
        return Object.assign({}, defaultSettings);
    }
    function saveSettings(s){ try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch(e){} }
    // 把群设置里的变动写入待处理队列，回到群聊页时以“系统提示条”展示并让 AI 知晓
    function pushPendingChange(text){
        try {
            var key = 'group_pending_changes_' + chatId;
            var arr = [];
            try { arr = JSON.parse(localStorage.getItem(key) || '[]') || []; } catch(e){ arr = []; }
            if (arr.indexOf(text) === -1) arr.push(text);
            localStorage.setItem(key, JSON.stringify(arr));
        } catch(e){}
    }
    function loadMsgs(){
        try { var raw = localStorage.getItem(MSG_KEY); return raw ? JSON.parse(raw) : []; } catch(e){ return []; }
    }
    // 往群消息流里广播一条系统通知（居中灰条）。用稳定 id 去重：同一次事件只允许出现一次。
    function broadcastSystemMessage(text, id){
        try {
            var mid = String(id || ('sys_' + Date.now()));
            var arr = loadMsgs();
            if (!Array.isArray(arr)) arr = [];
            if (arr.some(function(m){ return m && String(m.id) === mid; })) return false;
            var now = new Date();
            arr.push({
                id: mid,
                type: 'left',
                isTip: true,
                isSystem: true,
                text: String(text || ''),
                time: String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0'),
                ts: Date.now(),
                recalled: false
            });
            try { localStorage.setItem(MSG_KEY, JSON.stringify(arr.slice(-400))); } catch (e) {}
            messages = arr;
            return true;
        } catch (e) { return false; }
    }

    var group = loadGroup();
    var settings = loadSettings();
    var messages = loadMsgs();

    function isUserOwner(){
        return !(group && group.ownerId && String(group.ownerId) !== 'me');
    }
    function currentSelfTitle(){
        var t = settings.myTitle ? String(settings.myTitle).trim() : '';
        if (isUserOwner()) return t || '群主';
        if (!t || t === '群主') return '成员';
        return t;
    }

    var currentUser = { id:'me', name:'你', nick:'你', initial:'你', avatar:'', bg:'#34c759' };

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
                try { if (mask.id != null && window.GroupStore && GroupStore.setCurrentUid) GroupStore.setCurrentUid(mask.id); } catch (e0) {}
                currentUser.name = mask.name || currentUser.name;
                currentUser.nick = mask.name || currentUser.nick;
                currentUser.initial = currentUser.name.charAt(0);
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

    // ========== 渲染 ==========
    function renderAll(){
        var gp = $('gpAvatar');
        if (group.avatar) gp.innerHTML = '<img src="' + group.avatar + '">';
        else gp.textContent = '群';
        $('gpName').textContent = group.name || '群聊';
        $('gpMeta').textContent = (group.members.length + (group.userLeft ? 0 : 1)) + ' 人';
        $('editNamePreview').textContent = group.name || '未设置';
        $('editNoticePreview').textContent = group.notice ? (group.notice.length > 12 ? group.notice.slice(0,12) + '…' : group.notice) : '未设置';
        $('editAvatarPreview').textContent = group.avatar ? '已设置' : '未设置';
        $('memberCount').textContent = group.members.length + (group.userLeft ? 0 : 1);
        $('bgStatus').textContent = localStorage.getItem(BG_KEY) ? '已设置' : '默认';
        $('timeSwitch').checked = !!settings.timeAware;
        $('imageSwitch').checked = !!settings.allowImage;
        try { refreshNudgeSettings(); } catch (e) {}

        // 只有群主能转让/解散：被角色邀请进群的用户永远不是群主
        var owner = isUserOwner();
        var trItem = $('transferItem');
        var dsItem = $('dissolveItem');
        if (trItem) trItem.style.display = owner ? '' : 'none';
        if (dsItem) dsItem.style.display = owner ? '' : 'none';

        renderMemberList();
    }

    function renderMemberList(){
        var el = $('memberList');
        el.innerHTML = '';

        // 我自己：退出后转为旁观，成员列表里不再出现「我」。
        if (!group.userLeft) {
            var isOwner = isUserOwner();
            var selfTitle = currentSelfTitle();
            var selfLevel = settings.myLevel || 1;
            var selfAvatar = currentUser.avatar ? '<img src="' + currentUser.avatar + '">' : (currentUser.initial || '你');
            var selfRow = document.createElement('div');
            selfRow.className = 'member-row';
            selfRow.innerHTML =
                '<div class="m-avatar" style="background:#34c759;">' + selfAvatar + '</div>' +
                '<div class="m-info">' +
                    '<div class="m-name">' +
                        '<span class="m-nick">' + (currentUser.nick || '你') + '</span>' +
                        '<span class="m-title" style="background:' + levelColor(selfLevel) + ';">' + selfTitle + '</span>' +
                    '</div>' +
                    '<div class="m-role">' + (isOwner ? '群主' : '成员') + '</div>' +
                '</div>' +
                '<div class="m-actions">' +
                    '<button class="m-icon-btn title-btn" data-me="1"><i class="fas fa-pen"></i></button>' +
                '</div>';
            el.appendChild(selfRow);
        }

        group.members.forEach(function(m, i){
            var lv = m.level || 1;
            var row = document.createElement('div');
            row.className = 'member-row';
            var titleHtml = m.title ? '<span class="m-title" style="background:' + levelColor(lv) + ';">' + m.title + '</span>' : '';
            var avatarHtml = m.avatar ? '<img src="' + m.avatar + '">' : (m.initial || m.name.charAt(0));
            row.innerHTML =
                '<div class="m-avatar" style="background:' + m.bg + ';">' + avatarHtml + '</div>' +
                '<div class="m-info">' +
                    '<div class="m-name">' +
                        '<span class="m-nick">' + (m.nick || m.name) + '</span>' +
                        titleHtml +
                    '</div>' +
                    '<div class="m-role">' + (m.role || '成员') + '</div>' +
                '</div>' +
                '<div class="m-actions">' +
                    '<button class="m-icon-btn title-btn" data-idx="' + i + '"><i class="fas fa-pen"></i></button>' +
                    '<button class="m-icon-btn kick-btn" data-idx="' + i + '"><i class="fas fa-user-minus"></i></button>' +
                '</div>';
            el.appendChild(row);
        });

        el.querySelectorAll('.m-icon-btn').forEach(function(btn){
            btn.addEventListener('click', function(e){
                e.stopPropagation();
                if (btn.classList.contains('title-btn')) {
                    if (btn.dataset.me) openTitleModal(-2, currentUser.nick || '你', currentSelfTitle());
                    else {
                        var i = parseInt(btn.dataset.idx);
                        openTitleModal(i, group.members[i].nick || group.members[i].name, group.members[i].title || '');
                    }
                } else if (btn.classList.contains('kick-btn')) {
                    var i = parseInt(btn.dataset.idx);
                    var m = group.members[i];
                    if (confirm('确定将「' + (m.nick || m.name) + '」移出群聊？')) {
                        group.members.splice(i, 1);
                        saveGroup(group);
                        syncToRegistry();
                        renderAll();
                    }
                }
            });
        });
    }

    // ========== 顶栏（返回目标为 groups） ==========
    $('navBack').addEventListener('click', function(){
        if (window.parent !== window) window.parent.postMessage({ type:'closeFullscreen' }, '*');
        else history.back();
    });
    $('navSave').addEventListener('click', function(){
        saveGroup(group);
        saveSettings(settings);
        syncToRegistry();
        showAlert('提示', '已保存');
    });

    // ========== 编辑弹窗 ==========
    var editCallback = null;
    function openEditModal(title, sub, val, cb){
        $('editTitle').textContent = title;
        $('editSub').textContent = sub;
        $('editInput').value = val || '';
        editCallback = cb;
        $('editModal').classList.add('active');
        setTimeout(function(){ $('editInput').focus(); }, 100);
    }
    $('editCancel').addEventListener('click', function(){ $('editModal').classList.remove('active'); editCallback = null; });
    $('editConfirm').addEventListener('click', function(){
        var val = $('editInput').value.trim();
        if (editCallback) editCallback(val);
        $('editModal').classList.remove('active');
        editCallback = null;
    });

    $('editNameItem').addEventListener('click', function(){
        openEditModal('群名称', '输入新的群名称', group.name, function(val){
            if (val) { var oldName = group.name; group.name = val; group.profileTs = Date.now(); saveGroup(group); syncToRegistry(); pushPendingChange('用户把群名从「' + (oldName || '群聊') + '」改成了「' + val + '」'); renderAll(); }
        });
    });
    $('editNoticeItem').addEventListener('click', function(){
        openEditModal('群公告', '输入新的群公告', group.notice, function(val){
            group.notice = val; group.profileTs = Date.now(); saveGroup(group); renderAll();
        });
    });

    // ========== 群头像 ==========
    var avatarTemp = null;
    $('editAvatarItem').addEventListener('click', function(){
        avatarTemp = group.avatar || null;
        renderAvatarPreview();
        $('avatarModal').classList.add('active');
    });
    $('gpAvatar').addEventListener('click', function(){
        avatarTemp = group.avatar || null;
        renderAvatarPreview();
        $('avatarModal').classList.add('active');
    });
    function renderAvatarPreview(){
        var el = $('avatarPreview');
        if (avatarTemp) el.innerHTML = '<img src="' + avatarTemp + '">';
        else el.textContent = '群';
    }
    // 群头像压缩：原图 dataURL 太大会让 group_data / nano_groups_data 超出 localStorage 配额。
    function readGroupAvatar(file, cb){
        var r = new FileReader();
        r.onload = function(ev){
            var src = String(ev.target.result || '');
            var img = new Image();
            img.onload = function(){
                try {
                    var max = 512;
                    var scale = Math.min(1, max / Math.max(img.width || 1, img.height || 1));
                    var w = Math.max(1, Math.round((img.width || max) * scale));
                    var h = Math.max(1, Math.round((img.height || max) * scale));
                    var cv = document.createElement('canvas');
                    cv.width = w; cv.height = h;
                    var ctx = cv.getContext('2d');
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, w, h);
                    ctx.drawImage(img, 0, 0, w, h);
                    var out = cv.toDataURL('image/jpeg', 0.9);
                    cb(out && out.length < src.length ? out : src);
                } catch(e){ cb(src); }
            };
            img.onerror = function(){ cb(src); };
            img.src = src;
        };
        r.onerror = function(){ cb(''); };
        r.readAsDataURL(file);
    }
    $('avatarFileInput').addEventListener('change', function(){
        var f = this.files[0];
        if (!f) return;
        readGroupAvatar(f, function(dataUrl){ avatarTemp = dataUrl || null; renderAvatarPreview(); });
    });
    $('avatarResetBtn').addEventListener('click', function(){ avatarTemp = null; renderAvatarPreview(); });
    $('avatarCancel').addEventListener('click', function(){ $('avatarModal').classList.remove('active'); });
    $('avatarConfirm').addEventListener('click', function(){
        var old = group.avatar;
        var oldTs = Number(group.profileTs) || 0;
        var nextAvatar = avatarTemp || '';
        group.avatar = nextAvatar;
        group.profileTs = Date.now();
        saveGroup(group);
        syncToRegistry();
        var finish = function () {
            pushPendingChange('用户更换了群头像');
            renderAll();
            $('avatarModal').classList.remove('active');
        };
        var fail = function () {
            group.avatar = old;
            group.profileTs = oldTs;
            saveGroup(group);
            syncToRegistry();
            alert('群头像保存失败：本地存储空间不足，请换一张更小的图片。');
        };
        var saved = false;
        try {
            var chk = JSON.parse(localStorage.getItem(GROUP_KEY) || 'null');
            saved = !!(chk && String(chk.avatar || '') === String(group.avatar || ''));
        } catch(e) { saved = false; }
        if (saved) { finish(); return; }
        // 群数据会镜像到 IndexedDB；localStorage 写满时并不代表头像没保存。
        if (window.GroupStore && GroupStore.set && GroupStore.get) {
            GroupStore.set(GROUP_KEY, JSON.stringify(group)).then(function(){
                return GroupStore.get(GROUP_KEY);
            }).then(function(raw){
                var chk = null;
                try { chk = JSON.parse(raw || 'null'); } catch (e) { chk = null; }
                if (chk && String(chk.avatar || '') === String(nextAvatar)) finish();
                else fail();
            }).catch(fail);
        } else {
            fail();
        }
    });

    // ========== 聊天背景 ==========
    var bgTemp = localStorage.getItem(BG_KEY) || null;
    $('bgItem').addEventListener('click', function(){
        bgTemp = localStorage.getItem(BG_KEY) || null;
        renderBgPreview();
        $('bgModal').classList.add('active');
    });
    function renderBgPreview(){
        var el = $('bgPreview');
        if (bgTemp) {
            el.style.backgroundImage = 'url(' + bgTemp + ')';
            el.textContent = '';
        } else {
            el.style.backgroundImage = 'none';
            el.textContent = '默认背景';
        }
    }
    $('bgFileInput').addEventListener('change', function(){
        var f = this.files[0];
        if (!f) return;
        var r = new FileReader();
        r.onload = function(ev){ bgTemp = ev.target.result; renderBgPreview(); };
        r.readAsDataURL(f);
    });
    $('bgResetBtn').addEventListener('click', function(){ bgTemp = null; renderBgPreview(); });
    $('bgCancel').addEventListener('click', function(){ $('bgModal').classList.remove('active'); });
    $('bgConfirm').addEventListener('click', function(){
        if (bgTemp) localStorage.setItem(BG_KEY, bgTemp);
        else localStorage.removeItem(BG_KEY);
        renderAll();
        $('bgModal').classList.remove('active');
    });

    // ========== 开关 ==========
    $('timeSwitch').addEventListener('change', function(){
        settings.timeAware = this.checked;
        saveSettings(settings);
    });
    $('imageSwitch').addEventListener('change', function(){
        settings.allowImage = this.checked;
        saveSettings(settings);
    });

    // ========== 拍一拍（与私聊共用 chat_setting_nudge*_<chatId>） ==========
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
    function refreshNudgeSettings(){
        var on = nudgeGet('nudgeEnabled', false) === true;
        var sw = $('nudgeSwitch');
        if (sw) sw.checked = on;
        if ($('nudgeStatus')) $('nudgeStatus').textContent = on ? '开启' : '关闭';
        if ($('nudgeUserSuffixItem')) $('nudgeUserSuffixItem').style.display = on ? '' : 'none';
        if ($('nudgeCharSuffixItem')) $('nudgeCharSuffixItem').style.display = on ? '' : 'none';
        if ($('nudgeUserSuffixPreview')) $('nudgeUserSuffixPreview').textContent = String(nudgeGet('nudgeUserSuffix', '') || '').trim() || '未设置';
        if ($('nudgeCharSuffixPreview')) $('nudgeCharSuffixPreview').textContent = String(nudgeGet('nudgeCharSuffix', '') || '').trim() || '未设置';
    }
    if ($('nudgeSwitch')) $('nudgeSwitch').addEventListener('change', function(){
        nudgeSet('nudgeEnabled', !!this.checked);
        refreshNudgeSettings();
    });
    if ($('nudgeUserSuffixItem')) $('nudgeUserSuffixItem').addEventListener('click', function(){
        var cur = String(nudgeGet('nudgeUserSuffix', '') || '');
        openEditModal('我的拍一拍后缀', '「TA 拍了拍 你的名字的xxx」里属于你的后缀（留空清除）', cur, function(val){
            nudgeSet('nudgeUserSuffix', String(val || '').trim().slice(0, 30));
            refreshNudgeSettings();
        });
    });
    if ($('nudgeCharSuffixItem')) $('nudgeCharSuffixItem').addEventListener('click', function(){
        var cur = String(nudgeGet('nudgeCharSuffix', '') || '');
        openEditModal('TA 的拍一拍后缀', '「你的名字 拍了拍 TA的xxx」里属于 TA 的后缀（留空清除）', cur, function(val){
            nudgeSet('nudgeCharSuffix', String(val || '').trim().slice(0, 30));
            refreshNudgeSettings();
        });
    });
    refreshNudgeSettings();

    // ========== 邀请成员 ==========
    var inviteSelected = new Set();
    var invitePool = [];
    $('addMemberBtn').addEventListener('click', function(){
        inviteSelected.clear();
        var el = $('inviteList');
        el.innerHTML = '<div class="invite-empty">加载中…</div>';
        getCharactersFromDB().then(function(allChars){
            var inIds = {};
            group.members.forEach(function(m){ inIds[m.id] = true; });
            invitePool = (allChars || []).filter(function(c){ return c && c.id && !inIds[c.id]; }).map(function(c, i){
                return { id:c.id, name:c.name || c.id, avatar:c.avatar || '', initial:(c.name || c.id).charAt(0), bg:memberBg(i) };
            });
            el.innerHTML = '';
            if (invitePool.length === 0) {
                el.innerHTML = '<div class="invite-empty">没有更多可邀请的角色</div>';
            } else {
                invitePool.forEach(function(c){
                    var row = document.createElement('div');
                    row.className = 'invite-item';
                    var avHtml = c.avatar ? '<img src="' + c.avatar + '">' : (c.initial || c.name.charAt(0));
                    row.innerHTML =
                        '<div class="iv-avatar" style="background:' + c.bg + ';">' + avHtml + '</div>' +
                        '<div class="iv-name">' + c.name + '</div>' +
                        '<div class="iv-check"></div>';
                    row.addEventListener('click', function(){
                        if (inviteSelected.has(c.id)) { inviteSelected.delete(c.id); row.classList.remove('on'); }
                        else { inviteSelected.add(c.id); row.classList.add('on'); }
                    });
                    el.appendChild(row);
                });
            }
        });
        $('inviteModal').classList.add('active');
    });
    $('inviteCancel').addEventListener('click', function(){ $('inviteModal').classList.remove('active'); });
    $('inviteConfirm').addEventListener('click', function(){
        if (inviteSelected.size === 0) { $('inviteModal').classList.remove('active'); return; }
        var sent = 0;
        var pending = {};
        try {
            (window.GroupInvites ? window.GroupInvites.list() : []).forEach(function(x){
                if (x && x.status === 'pending' && x.direction === 'user' && x.groupId === chatId) pending[x.toCharId] = true;
            });
        } catch(e){}
        invitePool.forEach(function(c){
            if (inviteSelected.has(c.id) && window.GroupInvites && !pending[c.id]) {
                window.GroupInvites.add({
                    groupId: chatId, groupName: group.name || '群聊',
                    fromName: '你', toCharId: c.id, toName: c.name,
                    direction: 'user', status: 'pending'
                });
                sent++;
            }
        });
        $('inviteModal').classList.remove('active');
        if (sent) {
            showAlert('邀请已发送', '请到被邀请角色的私聊里点击回复，TA 同意后才会加入本群');
        } else {
            showAlert('提示', '这些角色已经在等待回应了，请到他们的私聊里点回复');
        }
    });

    // ========== 生成群成员（调用一次主 API，基于成员人设+世界书） ==========
    function getMainApiConfig(){
        return new Promise(function(resolve){
            var done = function(cfg){ resolve(cfg || null); };
            try {
                if ('indexedDB' in window) {
                    var req = indexedDB.open('nano_api_db', 2);
                    req.onupgradeneeded = function(e){
                        try { var db = e.target.result;
                            if (!db.objectStoreNames.contains('api_data')) db.createObjectStore('api_data', { keyPath:'key' });
                            if (!db.objectStoreNames.contains('emoji_data')) db.createObjectStore('emoji_data', { keyPath:'key' });
                        } catch(e2){}
                    };
                    req.onsuccess = function(e){
                        try {
                            var db = e.target.result;
                            var g = db.transaction('api_data','readonly').objectStore('api_data').get('nano_api_config');
                            g.onsuccess = function(){
                                var v = g.result ? g.result.value : null;
                                if (v) { done(v); return; }
                                try { var raw = localStorage.getItem('nano_api_config'); done(raw ? JSON.parse(raw) : null); } catch(e3){ done(null); }
                            };
                            g.onerror = function(){ try { var raw = localStorage.getItem('nano_api_config'); done(raw ? JSON.parse(raw) : null); } catch(e3){ done(null); } };
                        } catch(e2){ done(null); }
                    };
                    req.onerror = function(){ try { var raw = localStorage.getItem('nano_api_config'); done(raw ? JSON.parse(raw) : null); } catch(e3){ done(null); } };
                    return;
                }
            } catch(e){}
            try { var raw2 = localStorage.getItem('nano_api_config'); done(raw2 ? JSON.parse(raw2) : null); } catch(e){ done(null); }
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
    function toV1Url(u){ u = resolveApiHost(u); u = String(u || '').trim().replace(/\/+$/, ''); if (!/\/v1$/i.test(u)) u += '/v1'; return u; }
    function collectWorldbookText(memberIds){
        var out = [];
        try {
            var raw = localStorage.getItem('nano_worldbook_data_v5');
            if (raw) {
                var d = JSON.parse(raw); var files = (d && d.files) || [];
                files.forEach(function(f){
                    if (!f) return;
                    var scope = f.scope || 'global';
                    if (scope === 'local') {
                        var bound = f.boundCharacters || [];
                        if (!bound.some(function(b){ return memberIds.indexOf(b) > -1; })) return;
                    }
                    var txt = '';
                    if (Array.isArray(f.entries)) txt = f.entries.map(function(en){ return en && en.content ? String(en.content) : ''; }).filter(Boolean).join('\n');
                    else if (typeof f.content === 'string') txt = f.content;
                    if (txt.trim()) out.push('【' + (f.name || '世界书') + '】\n' + txt.trim().slice(0, 1200));
                });
            }
        } catch(e){}
        return out.slice(0, 3).join('\n\n');
    }
    var genMemberBtn = $('genMemberBtn');
    if (genMemberBtn) {
        genMemberBtn.addEventListener('click', function(){
            var btn = this;
            if (btn.dataset.busy === '1') return;
            if (!group || !Array.isArray(group.members)) { showAlert('提示', '群数据还没加载好，请稍后重试'); return; }
            getCharactersFromDB().then(function(chars){
                var map = {};
                (chars || []).forEach(function(c){ map[c.id] = c; if (c.name) map[c.name] = c; });
                var ids = group.members.map(function(m){ return m.id; });
                var lines = group.members.map(function(m){
                    var c = map[m.id] || map[m.name] || null;
                    var nm = m.nick || m.name || '成员';
                    return '◇ ' + nm + (m.title ? ('（' + m.title + '）') : '') + '\n' + ((c && c.setting) || m.setting || '（暂无详细设定）');
                }).join('\n');
                var wb = collectWorldbookText(ids);
                var gname = group.name || '群聊';
                getMainApiConfig().then(function(cfg){
                    if (!cfg || !cfg.mainUrl || !cfg.mainKey || !cfg.mainModel) {
                        showAlert('配置错误', '请先在「API」页面配置主 API（地址 / Key / 模型）');
                        return;
                    }
                    btn.dataset.busy = '1';
                    var old = btn.innerHTML;
                    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i><span>生成中…</span>';
                    var sys = '你在为群聊「' + gname + '」设计可能出现在群里的新成员（NPC）。\n' +
                        '要求：\n1. 名字正常、像真人名，符合这些角色的国籍与世界观，不要乱码或怪名。\n' +
                        '2. 人设要具体：身份、性格、说话习惯、与群内角色及用户的关系，30~80字。\n' +
                        '3. 与已有成员有区分度，不要同一种性格。\n' +
                        '4. 每个人一行，格式严格为：名字|人设。只输出这些行，不要编号解释。';
                    var usr = '【群成员及人设】\n' + lines + (wb ? ('\n\n【世界书参考】\n' + wb) : '') + '\n\n请生成 3~5 个可能出现的群成员。';
                    fetch(toV1Url(cfg.mainUrl) + '/chat/completions', {
                        method: 'POST',
                        headers: { 'Authorization': 'Bearer ' + String(cfg.mainKey).trim(), 'Content-Type': 'application/json' },
                        body: JSON.stringify({ model: cfg.mainModel, messages: [{ role:'system', content:sys }, { role:'user', content:usr }], max_tokens: 900, temperature: 0.9 })
                    }).then(function(r){
                        if (r.ok) return r.json();
                        return r.text().then(function(t){ throw new Error('HTTP ' + r.status + '：' + String(t || '').slice(0, 200)); });
                    }).then(function(d){
                        var content = d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
                        if (!content) { showAlert('提示', '生成失败，请检查 API 配置'); return; }
                        var added = 0;
                        String(content).split(/\n+/).forEach(function(line, i){
                            line = line.replace(/^[\s\-\*\d.、）)]+/, '').replace(/\*\*/g, '').trim();
                            if (!line) return;
                            var mm = line.match(/^([^：:|｜=\(\（]{1,20})\s*(?:[：:|｜=]|\s[-—–]{1,2}\s)\s*([\s\S]+)$/);
                            if (!mm) {
                                var mm2 = line.match(/^(.{1,20}?)[（(]\s*([\s\S]{6,}?)[)）]\s*$/);
                                if (mm2) mm = mm2;
                            }
                            if (!mm) return;
                            var nm = String(mm[1]).replace(/[（(].*$/, '').trim(), st = mm[2].trim();
                            if (!nm || !st) return;
                            if (!/^[\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9·.\- ]{0,11}$/.test(nm)) return;
                            if (group.members.some(function(x){ return (x.nick || x.name) === nm; })) return;
                            group.members.push({ id:'npc_' + Date.now() + '_' + i, name:nm, nick:nm, initial:nm.charAt(0), avatar:'', bg:memberBg(group.members.length), role:'成员', title:'', level:1, msgCount:0, isNpc:true, setting:st });
                            // 群 NPC 主动加我：写进 Meet 好友申请（绑定当前人设，不串 user）
                            try {
                                if (window.NanoFriend && window.NanoFriend.add) {
                                    window.NanoFriend.add({ name: nm, avatar: '', source: 'groupnpc', app: 'group', setting: st, requestNote: '在群聊「' + (group.name || '群聊') + '」里加你' });
                                } else {
                                    var _own = 'default'; try { var _mdd = JSON.parse(localStorage.getItem('nano_mask_data') || 'null'); if (_mdd) { if (_mdd.currentMaskId != null && _mdd.currentMaskId !== '') _own = String(_mdd.currentMaskId); else if (Array.isArray(_mdd.masks) && _mdd.masks.length) _own = String(_mdd.masks[0].id || 'default'); } } catch (e0) {}
                                    var _all = []; try { _all = JSON.parse(localStorage.getItem('nano_friend_requests') || '[]') || []; } catch (e0) {}
                                    if (!_all.some(function (x) { return x && x.status === 'pending' && x.source === 'groupnpc' && x.name === nm; })) {
                                        _all.push({ id: 'fr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6), owner: _own, name: nm, avatar: '', source: 'groupnpc', app: 'group', setting: st, requestNote: '在群聊里加你', ts: Date.now(), status: 'pending' });
                                        try { localStorage.setItem('nano_friend_requests', JSON.stringify(_all.slice(-400))); } catch (e0) {}
                                    }
                                }
                            } catch (e0) {}
                            added++;
                        });
                        saveGroup(group); syncToRegistry(); renderAll();
                        if (added) showAlert('已生成 ' + added + ' 个群成员', '点击成员头像可查看人设并加为好友');
                        else showAlert('提示', '本次未解析到有效成员');
                    }).catch(function(err){
                        showAlert('生成失败', String((err && err.message) || err));
                    }).then(function(){
                        btn.dataset.busy = '0';
                        btn.innerHTML = old;
                    });
                });
            });
        });
    }

    // ========== 头衔 ==========
    var titleTargetIdx = -1;
    function openTitleModal(idx, name, current){
        titleTargetIdx = idx;
        $('titleSubName').textContent = name;
        $('titleInput').value = current || '';
        $('titleModal').classList.add('active');
        setTimeout(function(){ $('titleInput').focus(); }, 100);
    }
    $('titleCancel').addEventListener('click', function(){ $('titleModal').classList.remove('active'); });
    $('titleConfirm').addEventListener('click', function(){
        var val = $('titleInput').value.trim();
        if (titleTargetIdx === -2) {
            settings.myTitle = val;
            saveSettings(settings);
        } else if (titleTargetIdx >= 0 && group.members[titleTargetIdx]) {
            group.members[titleTargetIdx].title = val;
            saveGroup(group);
        }
        renderAll();
        $('titleModal').classList.remove('active');
    });

    // ========== 查找聊天记录 ==========
    $('searchItem').addEventListener('click', function(){
        $('searchOverlay').classList.add('active');
        setTimeout(function(){ $('searchInput').focus(); }, 100);
        renderSearchResults('');
    });
    $('searchClose').addEventListener('click', function(){ $('searchOverlay').classList.remove('active'); });
    $('searchOverlay').addEventListener('click', function(e){ if (e.target === this) this.classList.remove('active'); });
    $('searchInput').addEventListener('input', function(){
        renderSearchResults(this.value.trim().toLowerCase());
    });
    function renderSearchResults(q){
        var el = $('searchResults');
        el.innerHTML = '';
        if (!q) {
            el.innerHTML = '<div class="search-empty">输入关键词以搜索</div>';
            return;
        }
        var found = 0;
        messages.forEach(function(m){
            var t = m.text || '';
            if (t.toLowerCase().indexOf(q) > -1) {
                found++;
                var item = document.createElement('div');
                item.className = 'search-result-item';
                var who = m.type === 'right' ? (settings.myNick || '你') : (getMemberName(m.senderId));
                item.innerHTML = '<div class="sr-name">' + who + ' · ' + (m.time || '') + '</div><div class="sr-text">' + t + '</div>';
                item.addEventListener('click', function(){
                    $('searchOverlay').classList.remove('active');
                    // 跳回本群的群聊页并定位到该消息（不要跳到私人聊天）
                    var url = 'groups.html?group=' + encodeURIComponent(chatId) + '&jump=' + encodeURIComponent(m.id);
                    if (window.parent !== window) {
                        window.parent.postMessage({ type:'openFullscreen', url: url, title: '群聊' }, '*');
                    } else {
                        location.href = url;
                    }
                });
                el.appendChild(item);
            }
        });
        if (!found) el.innerHTML = '<div class="search-empty">没有找到相关记录</div>';
    }
    function getMemberName(id){
        if (!id) return '未知';
        if (id === 'me') return settings.myNick || '你';
        var m = group.members.find(function(x){ return x.id === id; });
        return m ? (m.nick || m.name) : '未知';
    }

    // ========== 清空 / 压缩 / 部分清除 ==========
    // 只在「解散群聊」时使用：群没了，本群产生的记忆一起清掉。
    // 「清空聊天记录」不会调用它，记忆始终保留。
    function clearGroupMemories(gid){
        try {
            if (!('indexedDB' in window)) return;
            var ids = group.members.map(function(m){ return m.id; });
            ids.push(gid);
            var req = indexedDB.open('nano_vector_memory_db', 5);
            req.onupgradeneeded = function(e){ try { var d = e.target.result; if (!d.objectStoreNames.contains('config')) d.createObjectStore('config', { keyPath:'key' }); } catch(err){} };
            req.onsuccess = function(e){
                var db = e.target.result;
                ids.forEach(function(cid){
                    try {
                        var tx = db.transaction('config','readwrite');
                        var store = tx.objectStore('config');
                        var g = store.get('memlist_' + cid);
                        g.onsuccess = function(){
                            try {
                                var list = (g.result && Array.isArray(g.result.value)) ? g.result.value : [];
                                var filtered = list.filter(function(it){ return !(it && it.groupId === gid); });
                                store.put({ key:'memlist_' + cid, value: filtered });
                            } catch(err){}
                        };
                    } catch(err){}
                });
            };
        } catch(e){}
    }

    function readGroupMsgs(){
        try { var raw = localStorage.getItem(MSG_KEY); var arr = raw ? JSON.parse(raw) : []; return Array.isArray(arr) ? arr : []; }
        catch(e){ return []; }
    }
    function writeGroupMsgs(arr){
        arr = Array.isArray(arr) ? arr : [];
        try { localStorage.setItem(MSG_KEY, JSON.stringify(arr)); } catch(e){}
        try { messages = arr; } catch(e){}
    }
    function collectGroupImageTasks(arr){
        var tasks = [];
        function add(container, key){
            if (!container) return;
            var v = container[key];
            if (typeof v !== 'string' || v.indexOf('data:image') !== 0) return;
            tasks.push({ get: function(){ return container[key]; }, set: function(d){ container[key] = d; } });
        }
        arr.forEach(function(m){
            if (!m) return;
            if (m.imageData) {
                add(m.imageData, 'url');
                add(m.imageData, 'poster');
                if (Array.isArray(m.imageData.urls)) {
                    m.imageData.urls.forEach(function(u, i){
                        if (typeof u === 'string' && u.indexOf('data:image') === 0) {
                            tasks.push({ get: function(){ return m.imageData.urls[i]; }, set: function(d){ m.imageData.urls[i] = d; } });
                        }
                    });
                }
            }
            if (m.cardData) add(m.cardData, 'img');
            if (m.linkPreview) add(m.linkPreview, 'image');
        });
        return tasks;
    }
    async function compressGroupMsgs(){
        if (!window.NanoImageCache || !NanoImageCache.shrinkDataUrl) throw new Error('图片压缩模块未加载');
        var arr = readGroupMsgs();
        var beforeSize = JSON.stringify(arr).length;
        var tasks = collectGroupImageTasks(arr);
        var images = 0;
        for (var i = 0; i < tasks.length; i++) {
            var t = tasks[i];
            var v = t.get();
            if (typeof v !== 'string' || v.indexOf('data:image') !== 0) continue;
            var d = v;
            try { d = await NanoImageCache.shrinkDataUrl(v, 1024, 0.6); } catch(e) { d = v; }
            if (d && d !== v) { t.set(d); images++; }
        }
        var messages = (window.NanoClearChat && NanoClearChat.compactMessages) ? NanoClearChat.compactMessages(arr, 20) : 0;
        var afterSize = JSON.stringify(arr).length;
        if (images || messages) writeGroupMsgs(arr);
        return { images: images, messages: messages, before: beforeSize, after: afterSize };
    }
    async function partialGroupMsgs(start, end){
        var arr = readGroupMsgs();
        var removed = arr.splice(start - 1, end - start + 1);
        writeGroupMsgs(arr);
        return { deleted: removed.length, remaining: arr.length };
    }
    async function deleteAllGroupMsgs(){
        localStorage.removeItem(MSG_KEY);
        try { messages = []; } catch(e){}
        if (window.parent !== window) {
            window.parent.postMessage({ type:'messagesCleared', chatId: chatId }, '*');
        }
        return { ok: true };
    }
    async function openClearOptions(){
        if (!window.NanoClearChat) { showAlert('提示', '清理模块未加载'); return; }
        var arr = readGroupMsgs();
        NanoClearChat.open({
            scope: '群聊',
            total: arr.length,
            compress: compressGroupMsgs,
            partial: partialGroupMsgs,
            deleteAll: deleteAllGroupMsgs
        });
    }
    $('clearItem').addEventListener('click', openClearOptions);

    // ========== 转让群主 ==========
    var transferTargetIdx = -1;
    $('transferItem').addEventListener('click', function(){
        transferTargetIdx = -1;
        var el = $('transferList');
        el.innerHTML = '';
        if (group.members.length === 0) {
            el.innerHTML = '<div class="transfer-empty">暂无可转让的群成员</div>';
        } else {
            group.members.forEach(function(m, i){
                var row = document.createElement('div');
                row.className = 'transfer-item';
                row.dataset.idx = i;
                var tvAvatar = m.avatar ? '<img src="' + m.avatar + '">' : (m.initial || m.name.charAt(0));
                row.innerHTML =
                    '<div class="tv-avatar" style="background:' + m.bg + ';">' + tvAvatar + '</div>' +
                    '<div class="tv-name">' + (m.nick || m.name) + '</div>' +
                    '<div class="tv-radio"></div>';
                row.addEventListener('click', function(){
                    el.querySelectorAll('.transfer-item').forEach(function(x){ x.classList.remove('on'); });
                    row.classList.add('on');
                    transferTargetIdx = i;
                    $('transferConfirm').disabled = false;
                });
                el.appendChild(row);
            });
        }
        $('transferConfirm').disabled = true;
        $('transferModal').classList.add('active');
    });

    $('transferCancel').addEventListener('click', function(){
        $('transferModal').classList.remove('active');
    });

    $('transferConfirm').addEventListener('click', function(){
        if (transferTargetIdx < 0 || !group.members[transferTargetIdx]) return;
        var newOwner = group.members[transferTargetIdx];
        var newOwnerName = newOwner.nick || newOwner.name;

        // 只转移群主身份：成员不进不出，用户也不会变成第二个成员
        group.ownerId = newOwner.id;
        group.members.forEach(function(m){
            m.role = (m.id === newOwner.id) ? '群主' : '成员';
        });
        // 用户不再是群主，头衔改为成员
        settings.myTitle = '成员';

        saveGroup(group);
        saveSettings(settings);
        syncToRegistry();
        pushPendingChange('用户把群主转让给了「' + newOwnerName + '」');

        $('transferModal').classList.remove('active');
        showAlert('提示', '已转让群主给「' + newOwnerName + '」');
        renderAll();

        if (window.parent !== window) {
            window.parent.postMessage({ type: 'groupOwnerChanged', chatId: chatId }, '*');
        }
    });

    // ========== 退出群聊 ==========
    $('quitItem').addEventListener('click', function(){ $('quitModal').classList.add('active'); });
    $('quitCancel').addEventListener('click', function(){ $('quitModal').classList.remove('active'); });
    $('quitConfirm').addEventListener('click', function(){
        $('quitModal').classList.remove('active');
        if (group.userLeft) {
            showAlert('提示', '你已经退出群聊，正在以第三方视角旁观');
            return;
        }
        // 退出 = 转为第三方旁观：群里不再有用户的成员身份，用户发的消息会变成旁白。
        var quitStamp = Date.now();
        group.userLeft = true;
        group.observer = true;
        group.memberStateTs = quitStamp;
        // 这里不能依赖 saveGroup 的「已读权威副本」闸门：设置页刚打开时它可能还没就绪，
        // 会导致点退出后什么都没写进去（表现出来就是还在群里、消息还是气泡）。
        try { writeGroupNow(group); } catch (e) {}
        try {
            if (window.GroupStore && GroupStore.set) {
                GroupStore.set(GROUP_KEY, JSON.stringify(group)).catch(function(){});
            }
        } catch (e) {}
        // 不带 user 作用域的成员身份状态：私聊/群聊页任何一边都能直接读到。
        try {
            localStorage.setItem('nano_group_member_state_' + chatId, JSON.stringify({
                userLeft: true, observer: true, ts: group.memberStateTs
            }));
        } catch (e) {}
        try { syncToRegistry(); } catch (e) {}
        // 群内广播一条系统通知，只广播一次；不再走 pending（pending 会被多次读取/重放）。
        var leaveName = (settings && settings.myNick) ||
            ((currentUser && currentUser.name && currentUser.name !== '你') ? (currentUser.nick || currentUser.name) : '') ||
            '用户';
        broadcastSystemMessage('「' + leaveName + '」退出了群聊，转为第三方旁观', 'sys_leave_' + quitStamp);
        showAlert('已转为旁观', '你已退出群聊。之后你发的消息都会以旁白出现，不再是群成员发言；也可以在私聊里让角色把你重新拉回群聊。');
        setTimeout(function(){
            if (window.parent !== window) window.parent.postMessage({ type:'closeFullscreen' }, '*');
            else history.back();
        }, 1400);
    });

    // ========== 解散群聊 ==========
    $('dissolveItem').addEventListener('click', function(){ $('dissolveModal').classList.add('active'); });
    $('dissolveCancel').addEventListener('click', function(){ $('dissolveModal').classList.remove('active'); });
    $('dissolveConfirm').addEventListener('click', function(){
        clearGroupMemories(chatId);
        // 群数据以 IndexedDB 为权威副本：localStorage.removeItem 在配额写满/补丁未生效时
        // 可能只删掉缓存，刷新后群又被 IndexedDB 回填回来。GroupStore.remove 会同时删 IDB。
        var removeGroupKey = function (k) {
            try {
                if (window.GroupStore && GroupStore.remove) GroupStore.remove(k);
                else localStorage.removeItem(k);
            } catch (e) { try { localStorage.removeItem(k); } catch (e2) {} }
        };
        [GROUP_KEY, MSG_KEY, SETTINGS_KEY, BG_KEY,
         'group_pending_changes_' + chatId, 'group_req_' + chatId,
         'group_reply_pending_' + chatId, 'group_api_result_' + chatId,
         'group_mem_tick_' + chatId, 'group_summary_state_' + chatId,
         'group_pending_seen_' + chatId].forEach(removeGroupKey);
        try { localStorage.removeItem('nano_group_member_state_' + chatId); } catch (e) {}
        // 清掉这个群的群邀请，避免解散后还留下可点的旧邀请卡
        try {
            if (window.GroupInvites) {
                (GroupInvites.list() || []).forEach(function (inv) {
                    if (inv && String(inv.groupId || '') === String(chatId)) GroupInvites.remove(inv.id);
                });
            }
        } catch (e) {}
        // 从群列表移除，chat 页面的群卡片随之消失。
        // 优先走 GroupStore.set：它会把新列表同时写进 IndexedDB；
        // 只写 localStorage 时如果配额已满会静默失败，群列表就永远删不掉。
        var registrySaved = null;
        try {
            var raw = localStorage.getItem(GROUPS_KEY);
            if (raw) {
                var d = JSON.parse(raw);
                if (!d || typeof d !== 'object') d = {};
                if (!Array.isArray(d.groups)) d.groups = [];
                d.groups = d.groups.filter(function(g){ return g && String(g.id) !== String(chatId); });
                registrySaved = JSON.stringify(d);
            }
        } catch(e){}
        if (registrySaved != null) {
            try {
                if (window.GroupStore && GroupStore.set) {
                    registrySaved = GroupStore.set(GROUPS_KEY, registrySaved);
                } else {
                    localStorage.setItem(GROUPS_KEY, registrySaved);
                    registrySaved = null;
                }
            } catch (e) { registrySaved = null; }
        }
        // 告诉外壳/聊天列表：群列表变了。即使 localStorage 写满，列表也能从 IndexedDB 重读。
        var broadcastGone = function () {
            try {
                if (window.parent !== window) {
                    window.parent.postMessage({ type:'groupsDataUpdated', groupId: chatId }, '*');
                    window.parent.postMessage({ type:'groupDeleted', groupId: chatId }, '*');
                }
            } catch (e) {}
        };
        if (registrySaved && typeof registrySaved.then === 'function') {
            registrySaved.then(broadcastGone).catch(broadcastGone);
        } else {
            setTimeout(broadcastGone, 60);
        }
        $('dissolveModal').classList.remove('active');
        showAlert('提示', '群聊已解散');
        setTimeout(function(){
            if (window.parent !== window) window.parent.postMessage({ type:'groupDissolved', chatId: chatId }, '*');
            else history.back();
        }, 900);
    });

    // ========== 提示 ==========
    function showAlert(title, msg){
        $('alertTitle').textContent = title;
        $('alertMessage').textContent = msg;
        $('iosAlert').classList.add('active');
    }
    $('alertButton').addEventListener('click', function(){ $('iosAlert').classList.remove('active'); });

    // ========== 初始化 ==========
    renderAll();
    (function(){
        // 先把当前面具告诉 group-store，并把 IndexedDB 里的权威群资料读出来，
        // 再让 resolveIdentities 同步成员资料 —— 否则 localStorage 写满时会用旧群名/旧头像覆盖新值。
        try {
            var m = getCurrentMask();
            if (m && m.id != null && window.GroupStore && GroupStore.setCurrentUid) GroupStore.setCurrentUid(m.id);
        } catch (e) {}
        var after = function(){ markGroupWriteReady(); resolveIdentities().then(function(){ renderAll(); }); };
        if (!(window.GroupStore && GroupStore.get)) { after(); return; }
        GroupStore.get(GROUP_KEY).then(function (raw) {
            if (raw) {
                try {
                    var g = JSON.parse(raw);
                    if (g && g.members) {
                        var cur = '';
                        try { cur = JSON.stringify(group); } catch (e) {}
                        if (raw !== cur) { group = g; renderAll(); }
                    }
                } catch (e) {}
            }
            after();
        }).catch(function(){ after(); });
    })();
})();