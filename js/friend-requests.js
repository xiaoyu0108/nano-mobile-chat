/* friend-requests.js — 好友申请中心（Meet）
   存于 localStorage: nano_friend_requests（数组），每条按 owner(=当前 user/人设 id) 归属，绝不串 user。
   accept() 会在 nano_characters_db 里创建一个 bindUser=owner 的角色，从而进入该 user 的好友区/角色库。
   ins / halo 的陌生人在你告知微信号后会自动发来申请；小号试探 / 群 NPC 的申请也汇总到这里。 */
(function () {
    'use strict';
    var KEY = 'nano_friend_requests';

    function ownerNs() {
        try {
            var d = JSON.parse(localStorage.getItem('nano_mask_data') || localStorage.getItem('nano_home_data') || 'null');
            if (d && d.currentMaskId != null && d.currentMaskId !== '') return String(d.currentMaskId);
            if (d && Array.isArray(d.masks) && d.masks.length) return String(d.masks[0].id);
        } catch (e) {}
        return 'default';
    }
    function readAll() {
        try { return JSON.parse(localStorage.getItem(KEY) || '[]') || []; } catch (e) { return []; }
    }
    function writeAll(a) {
        try { localStorage.setItem(KEY, JSON.stringify((a || []).slice(-400))); } catch (e) {}
        try { window.dispatchEvent(new CustomEvent('nanoFriendRequestsChanged')); } catch (e) {}
    }
    function uid() { return 'fr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6); }

    function add(req) {
        req = req || {};
        var all = readAll();
        var owner = String(req.owner || ownerNs());
        // 去重：同 owner + 同名/同来源 且仍是 pending 时只保留一条
        var dup = all.find(function (r) {
            return r && r.status === 'pending' && String(r.owner) === owner && r.source === (req.source || 'other') &&
                ((req.originId && r.originId === req.originId) || (r.name && r.name === req.name));
        });
        if (dup) return dup;
        var rec = {
            id: uid(), owner: owner,
            name: String(req.name || '陌生人').slice(0, 24),
            avatar: req.avatar || '',
            gender: String(req.gender || '').slice(0, 20),
            source: req.source || 'other',      // alt | groupnpc | ins | halo | qa | stranger | moments | other
            app: req.app || '',
            setting: String(req.setting || '').slice(0, 4000),
            language: String(req.language || req.lang || '').slice(0, 40),
            nationality: String(req.nationality || '').slice(0, 40),
            originId: req.originId || '',
            altOriginId: req.altOriginId || '',
            requestNote: String(req.requestNote || '').slice(0, 200),
            chat: Array.isArray(req.chat) ? req.chat.slice(-80) : [],
            ts: Date.now(), status: 'pending'
        };
        all.push(rec); writeAll(all);
        try { if (window.parent && window.parent !== window) window.parent.postMessage({ type: 'homeDataUpdated' }, '*'); } catch (e) {}
        return rec;
    }

    // 社交平台发帖后，偶尔随机出现一个陌生人加好友（出现在 Meet 好友申请里）
    var SOCIAL_POOL = [
        { name: '林知夏', gender: '女', setting: '24岁，自由插画师，性格慢热但对喜欢的东西很执着，喜欢逛展和拍胶片。看到你的动态觉得很有生活气息，想认识一下。' },
        { name: '沈屿', gender: '男', setting: '26岁，做独立音乐和后期混音，话不多但很会接梗，常熬夜写歌。被你的分享吸引，想加个好友聊聊。' },
        { name: '周予安', gender: '男', setting: '25岁，程序员，表面冷静其实很细心，喜欢猫和夜跑。刷到你的内容觉得你挺有意思。' },
        { name: '许清禾', gender: '女', setting: '23岁，刚毕业的服装设计助理，活泼直率，喜欢探店和拍照。想加你交个朋友。' },
        { name: '陈星野', gender: '男', setting: '27岁，摄影工作室主理人，性格温和，喜欢记录城市和旅行。觉得你的照片风格很合眼缘。' },
        { name: '顾念', gender: '女', setting: '24岁，咖啡师，平时安静爱看书，熟了之后话很多。看到你的朋友圈想认识你。' },
        { name: '江晏', gender: '男', setting: '28岁，建筑设计师，理性又带点浪漫，喜欢手冲咖啡和骑行。被你的日常分享吸引。' },
        { name: '苏洛', gender: '女', setting: '22岁，大学生，开朗爱笑，喜欢追剧和玩游戏。刷到你的动态想加个好友。' },
        { name: '陆时川', gender: '男', setting: '25岁，媒体编辑，风趣健谈，喜欢城市漫步和听播客。看到你的帖子觉得可以聊聊。' },
        { name: '温晚', gender: '女', setting: '26岁，甜品店老板，温柔慢节奏，喜欢研究新品和撸猫。想通过好友申请认识你。' },
        { name: '宋亦', gender: '男', setting: '24岁，广告策划，幽默随和，擅长制造话题。觉得你的分享很有趣。' },
        { name: '唐梨', gender: '女', setting: '23岁，平面设计师，审美在线，外冷内热，喜欢复古和手作。刷到你的内容想加你。' }
    ];
    function addSocialStranger(source, postText) {
        try {
            var owner = ownerNs();
            var pend = list(owner);
            if (pend.length >= 18) return null;
            var all = readAll();
            var used = {};
            all.forEach(function (r) { if (r && r.name) used[r.name] = 1; });
            var pool = SOCIAL_POOL.filter(function (x) { return !used[x.name]; });
            if (!pool.length) return null;
            var p = pool[Math.floor(Math.random() * pool.length)];
            var snippet = String(postText || '').replace(/\s+/g, ' ').trim().slice(0, 60);
            var note = source === 'moments'
                ? ('刷到你的朋友圈' + (snippet ? ('「' + snippet + '」') : '') + '，想认识一下')
                : ('在 Instagram 看到你的动态' + (snippet ? ('「' + snippet + '」') : '') + '，加个好友吧');
            return add({
                owner: owner,
                name: p.name,
                gender: p.gender,
                setting: p.setting + (snippet ? (' 最近偶然看到你分享的「' + snippet + '」，有点想了解你。') : ''),
                requestNote: note.slice(0, 100),
                app: source === 'moments' ? '朋友圈' : 'Instagram',
                source: source || 'moments',
                language: '',
                nationality: '中国'
            });
        } catch (e) { return null; }
    }

    function list(owner) {
        owner = String(owner || ownerNs());
        return readAll().filter(function (r) {
            return r && r.status === 'pending' && String(r.owner) === owner;
        }).sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    }
    function pendingCount(owner) { return list(owner).length; }

    function setStatus(id, status) {
        var all = readAll(), r = all.find(function (x) { return x && x.id === id; });
        if (r) { r.status = status; r.at = Date.now(); writeAll(all); }
        return r;
    }
    function reject(id) { return setStatus(id, 'rejected'); }
    function get(id) {
        var all = readAll(), r = all.find(function (x) { return x && x.id === id; });
        return r || null;
    }
    function setChat(id, msgs) {
        var all = readAll(), r = all.find(function (x) { return x && x.id === id; });
        if (!r) return null;
        r.chat = Array.isArray(msgs) ? msgs.slice(-80) : [];
        writeAll(all);
        return r;
    }
    function appendChat(id, msg) {
        if (!msg) return null;
        var all = readAll(), r = all.find(function (x) { return x && x.id === id; });
        if (!r) return null;
        if (!Array.isArray(r.chat)) r.chat = [];
        r.chat.push({ who: msg.who === 'user' ? 'user' : (msg.who === 'sys' ? 'sys' : 'ta'), text: String(msg.text || '').slice(0, 1000), ts: Date.now() });
        if (r.chat.length > 80) r.chat = r.chat.slice(-80);
        writeAll(all);
        return r;
    }

    function putCharacter(rec) {
        return new Promise(function (resolve) {
            try {
                var req = indexedDB.open('nano_characters_db', 1);
                req.onupgradeneeded = function (e) {
                    try { var d = e.target.result; if (!d.objectStoreNames.contains('characters')) d.createObjectStore('characters', { keyPath: 'id' }); } catch (err) {}
                };
                req.onsuccess = function () {
                    try {
                        var db = req.result;
                        var charRec = {
                            id: 'fr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
                            name: rec.name, avatar: rec.avatar || '', gender: rec.gender || '未知', nationality: rec.nationality || '未知',
                            setting: rec.setting || '', isNpc: true, bindUser: String(rec.owner || ownerNs()),
                            language: rec.language || ''
                        };
                        // 小号试探 / Q&A 小号：标明是小号并记录大号 id，方便记忆库互通
                        if (rec.source === 'alt' || rec.altOriginId) {
                            charRec.isAltProbe = true;
                            charRec.altOriginId = rec.altOriginId || '';
                        }
                        var tx = db.transaction('characters', 'readwrite');
                        tx.objectStore('characters').put(charRec);
                        tx.oncomplete = function () { db.close(); resolve(charRec); };
                        tx.onerror = function () { db.close(); resolve(null); };
                    } catch (e) { resolve(null); }
                };
                req.onerror = function () { resolve(null); };
            } catch (e) { resolve(null); }
        });
    }

    function accept(id) {
        var all = readAll(), r = all.find(function (x) { return x && x.id === id; });
        if (!r) return Promise.resolve(null);
        return putCharacter(r).then(function (charRec) {
            r.status = 'accepted';
            r.charId = charRec && charRec.id;
            r.at = Date.now();
            writeAll(all);
            // 验证消息里聊过的内容带入新好友的私聊，避免加完好友记录消失
            try {
                var chatHist = Array.isArray(r.chat) ? r.chat.filter(function (m) { return m && m.who !== 'sys' && String(m.text || '').trim(); }) : [];
                if (charRec && charRec.id && chatHist.length && window.localStorage) {
                    var key = 'nano_chat_inject_' + charRec.id;
                    var arr = [];
                    try { arr = JSON.parse(localStorage.getItem(key) || '[]') || []; } catch (e0) {}
                    chatHist.forEach(function (m) { arr.push({ type: m.who === 'user' ? 'right' : 'left', text: String(m.text) }); });
                    try { localStorage.setItem(key, JSON.stringify(arr)); } catch (e0) {}
                }
            } catch (e) {}
            try { if (window.parent && window.parent !== window) window.parent.postMessage({ type: 'homeDataUpdated' }, '*'); } catch (e) {}
            try { if (window.parent && window.parent !== window) window.parent.postMessage({ type: 'NANO_FRIEND_ADDED', chatId: r.charId, name: r.name }, '*'); } catch (e) {}
            return charRec;
        });
    }

    // 微信号直接取自当前 user 的「面具(Mask)」——每个 user 在 mask 里单独设置
    function wechat(owner) {
        try {
            var d = JSON.parse(localStorage.getItem('nano_mask_data') || localStorage.getItem('nano_home_data') || 'null');
            var id = String(owner || ownerNs());
            if (d && Array.isArray(d.masks)) {
                var m = d.masks.find(function (x) { return x && String(x.id) === id; });
                if (m && m.wechat && m.wechat !== '未设置') return String(m.wechat);
            }
        } catch (e) {}
        return '';
    }
    function setWechat() { /* 微信号在 Mask 页设置，这里不再单独存 */ }

    window.NanoFriend = {
        ownerNs: ownerNs, add: add, list: list, pendingCount: pendingCount,
        accept: accept, reject: reject, setStatus: setStatus,
        get: get, setChat: setChat, appendChat: appendChat,
        addSocialStranger: addSocialStranger,
        wechat: wechat, setWechat: setWechat, readAll: readAll
    };
})();
