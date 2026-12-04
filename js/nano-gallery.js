(function () {
    'use strict';
    var KEY = 'nano_gallery_v1';
    // 升到 v3：重新从聊天记录补扫一次。之前远程 URL 过期/写入失败的照片如果还留在
    // 聊天里（已是 base64），这次能重新写回图库；用户手动删过的有墓碑，不会复活。
    var CHAT_SCAN_KEY = 'nano_gallery_chat_scan_v3';
    // v2：旧版 urlKey 只取前 120 字符 + 长度，同尺寸/同编码的 dataURL 会得到相同的 key，
    // 删一张图时会把别的图一起当成“已删除”过滤掉（用户看到的就是照片莫名其妙被销毁）。
    var TOMB_KEY = 'nano_gallery_deleted_v2';
    var EMOJI_PURGE_KEY = 'nano_gallery_emoji_purged_v3';
    var DB_NAME = 'nano_gallery_db';
    var DB_STORE = 'items';
    var _dbPromise = null;
    var _lastDedupeAt = 0;

    function urlKey(u) {
        u = String(u || '');
        // 对完整图片地址做双哈希，避免长 dataURL 前缀相同导致 key 碰撞。
        var h1 = 2166136261, h2 = 5381;
        for (var i = 0; i < u.length; i++) {
            var c = u.charCodeAt(i);
            h1 ^= c; h1 = (h1 + ((h1 << 1) + (h1 << 4) + (h1 << 7) + (h1 << 8) + (h1 << 24))) >>> 0;
            h2 = (((h2 << 5) + h2) ^ c) >>> 0;
        }
        return 'u' + u.length.toString(36) + '_' + h1.toString(36) + h2.toString(36);
    }

    // 图库记录放 IndexedDB：localStorage 只有约 5MB，几张 base64 大图就会写失败，
    // 表现就是“刚生成能看到，回到图库就没了”。IndexedDB 容量大得多。
    function openDb() {
        if (typeof indexedDB === 'undefined') return Promise.resolve(null);
        if (_dbPromise) return _dbPromise;
        _dbPromise = new Promise(function (resolve) {
            try {
                var req = indexedDB.open(DB_NAME, 1);
                req.onupgradeneeded = function (e) {
                    var db = e.target.result;
                    if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: 'key' });
                };
                req.onsuccess = function () { resolve(req.result); };
                req.onerror = function () { resolve(null); };
                req.onblocked = function () { resolve(null); };
            } catch (e) { resolve(null); }
        });
        return _dbPromise;
    }
    function dbPut(rec) {
        if (!rec || !rec.url) return Promise.resolve(false);
        return openDb().then(function (db) {
            if (!db) return false;
            return new Promise(function (resolve) {
                try {
                    var tx = db.transaction(DB_STORE, 'readwrite');
                    var item = Object.assign({}, rec, { key: urlKey(rec.url) });
                    tx.objectStore(DB_STORE).put(item);
                    tx.oncomplete = function () { resolve(true); };
                    tx.onerror = function () { resolve(false); };
                    tx.onabort = function () { resolve(false); };
                } catch (e) { resolve(false); }
            });
        }).catch(function () { return false; });
    }
    function dbAll() {
        return openDb().then(function (db) {
            if (!db) return [];
            return new Promise(function (resolve) {
                try {
                    var req = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).getAll();
                    req.onsuccess = function () { resolve(Array.isArray(req.result) ? req.result : []); };
                    req.onerror = function () { resolve([]); };
                } catch (e) { resolve([]); }
            });
        }).catch(function () { return []; });
    }
    function dbDelete(keys) {
        if (!keys || !keys.length) return;
        openDb().then(function (db) {
            if (!db) return;
            try {
                var tx = db.transaction(DB_STORE, 'readwrite');
                var st = tx.objectStore(DB_STORE);
                keys.forEach(function (k) { try { st.delete(k); } catch (e) {} });
            } catch (e) {}
        }).catch(function () {});
    }
    function dbClear() {
        openDb().then(function (db) {
            if (!db) return;
            try { db.transaction(DB_STORE, 'readwrite').objectStore(DB_STORE).clear(); } catch (e) {}
        }).catch(function () {});
    }
    function blobToDataUrl(blob) {
        return new Promise(function (resolve, reject) {
            try {
                var fr = new FileReader();
                fr.onload = function () { resolve(String(fr.result || '')); };
                fr.onerror = reject;
                fr.readAsDataURL(blob);
            } catch (e) { reject(e); }
        });
    }
    var _remotePending = {};
    var _recoverStarted = false;
    var _compactStarted = false;
    // 历史图库里可能存着几 MB 的原图（聊天里还有一份），把 IndexedDB 配额吃光后，
    // 新消息写入就会失败、图片"自动消失"。这里在后台把超大图逐张压小，腾出空间。
    function compactLargeGalleryItems(limit) {
        if (_compactStarted || !window.NanoImageCache || !NanoImageCache.shrinkDataUrl) return;
        _compactStarted = true;
        dbAll().then(function (items) {
            var tombs = {};
            readTombs().forEach(function (k) { tombs[k] = 1; });
            var big = (items || []).filter(function (x) {
                return x && /^data:image\//i.test(String(x.url || '')) && String(x.url).length > 700 * 1024 && !isEmojiRecord(x) && !isTombedRecord(x, tombs);
            }).slice(0, limit || 30);
            var i = 0;
            (function next() {
                if (i >= big.length) return;
                var rec = big[i++];
                var oldKey = urlKey(rec.url);
                if (isTomb(oldKey)) { dbDelete([oldKey]); return next(); }
                NanoImageCache.shrinkDataUrl(rec.url, 1280, 0.8).then(function (d) {
                    if (d && d !== rec.url && !isTomb(oldKey)) {
                        rec.url = d;
                        return dbPut(rec).then(function (ok) { if (ok) dbDelete([oldKey]); });
                    }
                    return null;
                }).catch(function () {}).then(next);
            })();
        }).catch(function () {});
    }
    // 压缩兜底：生图原图动辄几 MB，IndexedDB 写入失败时自动降一档再存，避免“生成完就丢”。
    function shrinkDataUrl(dataUrl, maxSide, quality) {
        return new Promise(function (resolve) {
            try {
                var img = new Image();
                img.onload = function () {
                    try {
                        var scale = Math.min(1, (maxSide || 1280) / Math.max(img.width || 1, img.height || 1));
                        var c = document.createElement('canvas');
                        c.width = Math.max(1, Math.round((img.width || 1) * scale));
                        c.height = Math.max(1, Math.round((img.height || 1) * scale));
                        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                        resolve(c.toDataURL('image/jpeg', quality || 0.82));
                    } catch (e) { resolve(''); }
                };
                img.onerror = function () { resolve(''); };
                img.src = dataUrl;
            } catch (e) { resolve(''); }
        });
    }
    function putWithFallback(item) {
        return dbPut(item).then(function (ok) {
            if (ok || !/^data:image\//i.test(String(item.url || ''))) return ok;
            return shrinkDataUrl(item.url, 1280, 0.82).then(function (small) {
                if (!small || small === item.url) return false;
                item.url = small;
                return dbPut(item).then(function (ok2) {
                    if (ok2) return true;
                    return shrinkDataUrl(small, 900, 0.72).then(function (tiny) {
                        if (!tiny) return false;
                        item.url = tiny;
                        return dbPut(item);
                    });
                });
            });
        });
    }
    // 打开图库时把仍停留在 http 临时地址的记录重新转成 base64。生图站的 URL 通常几小时
    // 就过期，过期后就再也取不回来；只要还在有效期内，就尽量抢救成永久本地图。
    function recoverRemoteImages(limit) {
        if (_recoverStarted || !window.NanoImageCache || !NanoImageCache.toDataUrl) return;
        _recoverStarted = true;
        dbAll().then(function (items) {
            var tombs = {};
            readTombs().forEach(function (k) { tombs[k] = 1; });
            var remotes = (items || []).filter(function (x) {
                return x && /^https?:\/\//i.test(String(x.url || '')) && !isEmojiRecord(x) && !isTombedRecord(x, tombs);
            }).slice(0, limit || 12);
            remotes.forEach(function (x) { cacheRemoteImage(x, x.url); });
        }).catch(function () {});
    }
    // 生图接口常返回会过期的临时 URL。能在后台下载就转成 data URL 永久存进 IndexedDB；
    // 下载失败（CORS/网络）就保留原 URL，不影响当前显示。
    function cacheRemoteImage(rec, u) {
        var k = urlKey(u);
        if (_remotePending[k] || isTomb(k)) return;
        _remotePending[k] = 1;
        var p = (window.NanoImageCache && NanoImageCache.toDataUrl)
            ? NanoImageCache.toDataUrl(u)
            : fetch(u, { cache: 'force-cache' }).then(function (r) {
                if (!r || !r.ok) throw new Error('http ' + (r && r.status));
                return r.blob();
            }).then(blobToDataUrl);
        p.then(function (data) {
            if (!data || data.length > 8 * 1024 * 1024) return;
            var oldKey = urlKey(u);
            if (isTomb(oldKey) || isTomb(urlKey(data))) return;
            var arr = read().filter(function (x) { return urlKey(x && x.url) !== oldKey; });
            write(arr);
            dbDelete([oldKey]);
            // 能进图库的记录本来就是生成图；老记录可能缺 generated 字段，
            // 这里补标后照样写回，绝不能因为字段缺失就把转存好的图丢掉（会像“自动销毁”）。
            var copy = Object.assign({}, rec, { url: data, remoteUrl: rec.remoteUrl || u, generated: true });
            add(copy);
        }).catch(function () {}).then(function () { delete _remotePending[k]; });
    }
    // 表情包图片本身的 URL 不一定带任何 emoji 元数据，只看记录字段会漏掉，
    // 结果就是它们被当成普通照片收进图库，而且“清理表情包”也清不掉。
    // 这里额外维护一份「曾经出现过的表情包 URL」历史：即使用户后来把表情删了，
    // 图库里残留的那些图依然能被认出来、清掉。
    var EMOJI_HISTORY_KEY = 'nano_emoji_url_history';
    var _emojiUrlCache = { raw: null, historyRaw: null, set: null };

    function readEmojiHistory() {
        try {
            var arr = JSON.parse(localStorage.getItem(EMOJI_HISTORY_KEY) || '[]');
            return Array.isArray(arr) ? arr.filter(Boolean).map(String) : [];
        } catch (e) { return []; }
    }
    function rememberEmojiUrls(urls) {
        var list = (Array.isArray(urls) ? urls : [urls]).filter(Boolean).map(String);
        if (!list.length) return;
        try {
            var arr = readEmojiHistory();
            var seen = {};
            arr.forEach(function (u) { seen[u] = 1; });
            var changed = false;
            list.forEach(function (u) { if (!seen[u]) { seen[u] = 1; arr.push(u); changed = true; } });
            if (changed) {
                if (arr.length > 4000) arr = arr.slice(-4000);
                localStorage.setItem(EMOJI_HISTORY_KEY, JSON.stringify(arr));
                _emojiUrlCache = { raw: null, historyRaw: null, set: null };
            }
        } catch (e) {}
    }
    function emojiUrlsFromData(d) {
        var list = [];
        ((d && d.emojiGroups) || []).forEach(function (g) {
            ((g && g.emojis) || []).forEach(function (e) {
                if (e && e.url) list.push(String(e.url));
            });
        });
        return list;
    }
    function emojiUrlSet() {
        try {
            var raw = localStorage.getItem('nano_emoji_data') || localStorage.getItem('peach_home_data') || '';
            var historyRaw = localStorage.getItem(EMOJI_HISTORY_KEY) || '';
            if (_emojiUrlCache.raw === raw && _emojiUrlCache.historyRaw === historyRaw && _emojiUrlCache.set) {
                return _emojiUrlCache.set;
            }
            var set = {};
            readEmojiHistory().forEach(function (u) { set[u] = 1; });
            var current = [];
            if (raw) {
                try {
                    var d = JSON.parse(raw);
                    current = emojiUrlsFromData(d);
                    current.forEach(function (u) { set[u] = 1; });
                } catch (e) {}
            }
            _emojiUrlCache = { raw: raw, historyRaw: historyRaw, set: set };
            if (current.length) rememberEmojiUrls(current);
            return set;
        } catch (e) { return _emojiUrlCache.set || null; }
    }
    function isEmojiUrl(u) {
        var set = emojiUrlSet();
        return !!(set && u && set[String(u)]);
    }
    function isEmojiRecord(x) {
        if (!x || typeof x !== 'object') return false;
        if (x.isEmoji || x.emojiName || x.emoji) return true;
        if (String(x.type || '').toLowerCase() === 'emoji') return true;
        if (String(x.kind || '').toLowerCase() === 'emoji') return true;
        if (/^\[(emoji|sticker|表情包|表情)\s*:/i.test(String(x.prompt || ''))) return true;
        // 很多表情包的生图提示词没有固定前缀，直接写「可爱猫猫表情包」之类；
        // 只看前缀会漏掉，导致它们一直留在图库里清不掉。
        if (/(表情包|表情图|emoji|sticker|贴纸|梗图)/i.test(String(x.prompt || x.desc || ''))) return true;
        var source = String(x.source || '');
        if (/表情/.test(source) || /^emoji/i.test(source)) return true;
        if (/^nano_emoji|^peach_emoji/i.test(String(x.from || x.storeKey || ''))) return true;
        if (isEmojiUrl(x.url)) return true;
        return false;
    }
    // 表情包数据主要在 IndexedDB（localStorage 只是精简镜像），清理时再异步补读一次。
    function emojiUrlSetFromDb() {
        return new Promise(function (resolve) {
            var local = emojiUrlSet() || {};
            var merged = {};
            Object.keys(local).forEach(function (k) { merged[k] = 1; });
            var done = false;
            function finish(set) {
                if (done) return;
                done = true;
                var out = {};
                Object.keys(merged).forEach(function (k) { out[k] = 1; });
                Object.keys(set || {}).forEach(function (k) { out[k] = 1; });
                resolve(out);
            }
            try {
                var req = indexedDB.open('nano_api_db', 2);
                req.onupgradeneeded = function (e) {
                    try {
                        var db = e.target.result;
                        if (!db.objectStoreNames.contains('emoji_data')) db.createObjectStore('emoji_data', { keyPath: 'key' });
                        if (!db.objectStoreNames.contains('api_data')) db.createObjectStore('api_data', { keyPath: 'key' });
                    } catch (err) {}
                };
                req.onerror = function () { finish(local); };
                req.onsuccess = function () {
                    try {
                        var db = req.result;
                        if (!db.objectStoreNames.contains('emoji_data')) { try { db.close(); } catch (e) {} finish(local); return; }
                        var r = db.transaction('emoji_data', 'readonly').objectStore('emoji_data').get('nano_emoji_data');
                        r.onsuccess = function () {
                            try {
                                var d = r.result ? r.result.value : null;
                                var set = {};
                                var urls = emojiUrlsFromData(d);
                                urls.forEach(function (u) { set[u] = 1; });
                                if (urls.length) rememberEmojiUrls(urls);
                                try { db.close(); } catch (e) {}
                                finish(set);
                            } catch (e) { try { db.close(); } catch (e2) {} finish(local); }
                        };
                        r.onerror = function () { try { db.close(); } catch (e) {} finish(local); };
                    } catch (e) { finish(local); }
                };
                req.onblocked = function () { finish(local); };
            } catch (e) { finish(local); }
        });
    }
    function readTombs() {
        try {
            var raw = localStorage.getItem(TOMB_KEY);
            var arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr : [];
        } catch (e) { return []; }
    }
    function writeTombs(arr) {
        try { localStorage.setItem(TOMB_KEY, JSON.stringify((arr || []).slice(-4000))); } catch (e) {}
    }
    function isTomb(k) { return readTombs().indexOf(k) > -1; }
    function isTombedRecord(x, tombs) {
        if (!x || !x.url) return true;
        if (tombs[urlKey(x.url)]) return true;
        if (x.remoteUrl && tombs[urlKey(x.remoteUrl)]) return true;
        return false;
    }
    function tomb(key) {
        key = String(key || '');
        if (!key) return;
        var arr = readTombs();
        if (arr.indexOf(key) === -1) { arr.push(key); writeTombs(arr); }
    }
    function tombMany(keys) {
        var list = (keys || []).map(function (k) { return String(k || ''); }).filter(Boolean);
        if (!list.length) return;
        var arr = readTombs();
        var seen = {};
        arr.forEach(function (k) { seen[k] = 1; });
        var changed = false;
        list.forEach(function (k) { if (!seen[k]) { seen[k] = 1; arr.push(k); changed = true; } });
        if (changed) writeTombs(arr);
    }
    function untomb(key) {
        key = String(key || '');
        if (!key) return;
        var arr = readTombs();
        var i = arr.indexOf(key);
        if (i > -1) { arr.splice(i, 1); writeTombs(arr); }
    }
    var _purgeStarted = false;
    function purgeEmojiOnce() {
        try {
            if (localStorage.getItem(EMOJI_PURGE_KEY) === '2' || _purgeStarted) return;
            _purgeStarted = true;
            var raw = localStorage.getItem(KEY);
            var arr = raw ? JSON.parse(raw) : [];
            if (Array.isArray(arr)) {
                var kept = [];
                arr.forEach(function (x) {
                    if (!x || !x.url) return;
                    // 表情包，或聊天里自己发的图片（没有生图提示词）都不属于图库。
                    if (isEmojiRecord(x) || (String(x.source || '') === '聊天' && !String(x.prompt || '').trim())) {
                        tomb(urlKey(x.url));
                        return;
                    }
                    kept.push(x);
                });
                var removed = arr.length - kept.length;
                if (removed > 0) {
                    try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch (e) {}
                    try { localStorage.setItem('nano_gallery_purged_count', String(removed)); } catch (e) {}
                }
            }
            // 图库记录主要存在 IndexedDB：用「本地镜像 + IndexedDB 里完整表情库」的合集，
            // 把混入的表情包和自己发的图片彻底删掉，并打上墓碑防止聊天补扫又加回来。
            emojiUrlSetFromDb().then(function (set) {
                return dbAll().then(function (items) {
                    var bad = (items || []).filter(function (x) {
                        if (!x || !x.url) return false;
                        if (set && set[String(x.url)]) return true;
                        if (isEmojiRecord(x)) return true;
                        // 只清“聊天里自己发的”记录；其他来源的生图可能暂时没有 prompt。
                        if (String(x.source || '') === '聊天' && !String(x.prompt || '').trim()) return true;
                        return false;
                    });
                    if (!bad.length) return;
                    bad.forEach(function (x) { tomb(urlKey(x.url)); });
                    return dbDelete(bad.map(function (x) { return urlKey(x.url); }));
                });
            }).then(function () {
                try { localStorage.setItem(EMOJI_PURGE_KEY, '2'); } catch (e) {}
            }).catch(function () {
                try { localStorage.setItem(EMOJI_PURGE_KEY, '2'); } catch (e) {}
            });
        } catch (e) {}
    }

    function readRaw() {
        try {
            var raw = localStorage.getItem(KEY);
            var arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr : [];
        } catch (e) { return []; }
    }
    function read() {
        purgeEmojiOnce();
        return readRaw().filter(function (x) { return x && x.url && !isEmojiRecord(x); });
    }
    function write(arr) {
        var list = (arr || []);
        try {
            localStorage.setItem(KEY, JSON.stringify(list));
            return true;
        } catch (e) {
            // localStorage 塞不下大图时，保留 http 图片的索引；base64 大图仍在 IndexedDB 里。
            try {
                var light = list.filter(function (x) { return !/^data:image\//i.test(String(x && x.url || '')); });
                localStorage.removeItem(KEY);
                localStorage.setItem(KEY, JSON.stringify(light));
                return true;
            } catch (e2) {
                try { localStorage.removeItem(KEY); } catch (e3) {}
                return false;
            }
        }
    }
    function add(rec) {
        if (!rec || !rec.url || isEmojiRecord(rec)) return;
        // 表情包可能只存在 IndexedDB 的表情库里（localStorage 镜像不全）：
        // 写入后再异步核对一次，命中就立刻从图库移除并打墓碑。
        try {
            var checkUrl = String(rec.url);
            emojiUrlSetFromDb().then(function (set) {
                if (set && set[checkUrl]) remove([checkUrl]);
            }).catch(function () {});
        } catch (e) {}
        // 图库只收「生图 API 生成」的图片。用户自己发的图、表情包、截图一律不进。
        // 生成流程必须显式传 generated:true，避免以后的调用点又把杂图混进来。
        if (rec.generated !== true) return;
        var u = String(rec.url);
        // 有些生图接口给的是 blob: 临时地址，页面一换就失效；先转成 data URL 再入库。
        if (/^blob:/i.test(u)) {
            try {
                fetch(u).then(function (r) { return r.blob(); }).then(blobToDataUrl).then(function (dataUrl) {
                    if (dataUrl) { rec.url = dataUrl; add(rec); }
                }).catch(function () {});
            } catch (e) {}
            return;
        }
        if (!/^(data:image\/|https?:\/\/)/i.test(u)) return;
        try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}
        var k = urlKey(u);
        var remoteUrl = String(rec.remoteUrl || (/^https?:\/\//i.test(u) ? u : ''));
        // 用户主动删掉的图要一直保持删除状态：后台补图、聊天修复、重复生成都不能把它复活。
        if (isTomb(k)) return;
        if (remoteUrl && isTomb(urlKey(remoteUrl))) return;
        var item = {
            url: u,
            remoteUrl: remoteUrl,
            source: String(rec.source || '聊天'),
            charName: String(rec.charName || ''),
            prompt: String(rec.prompt || '').slice(0, 500),
            generated: true,
            createdAt: Number(rec.createdAt) || Date.now()
        };
        // base64 大图只写 IndexedDB，不碰 5MB 的 localStorage，避免解析/写入卡顿和配额失败。
        if (/^data:image\//i.test(u)) {
            putWithFallback(item);
            untomb(k);
            try { window.dispatchEvent(new CustomEvent('nano-gallery-updated')); } catch (e) {}
            return;
        }
        var arr = read();
        for (var i = 0; i < arr.length; i++) {
            if (arr[i] && urlKey(arr[i].url) === k) { untomb(k); putWithFallback(arr[i]); return; }
        }
        dbPut(item);
        arr.unshift(item);
        untomb(k);
        write(arr);
        cacheRemoteImage(item, u);
        try { window.dispatchEvent(new CustomEvent('nano-gallery-updated')); } catch (e) {}
    }
    function collectFromObject(obj, source, out, depth) {
        if (!obj || depth > 5) return;
        if (Array.isArray(obj)) {
            obj.forEach(function (x) { collectFromObject(x, source, out, depth + 1); });
            return;
        }
        if (typeof obj !== 'object') return;
        if (isEmojiRecord(obj)) return;
        var charName = obj.author || obj.user || obj.charName || obj.name || '';
        // 只收生图：有 genPrompt / genImage / ai 标记的记录。朋友圈、Ins 里用户自己
        // 上传的照片没有这些字段，不能再混进图库。
        var isGen = !!(obj.genPrompt || obj.genImage || obj.generated === true || obj.isAiImage || obj.ai === true);
        ['image', 'images', 'genImage', 'postImage', 'imageUrl', 'url'].forEach(function (k) {
            if (!isGen && k !== 'genImage') return;
            var v = obj[k];
            if (typeof v === 'string' && /^(data:image\/|https?:\/\/)/i.test(v)) {
                if (isEmojiUrl(v)) return;
                out.push({ url: v, source: source, charName: charName, prompt: obj.genPrompt || '', generated: true, createdAt: obj.time ? (Date.parse(obj.time) || Date.now()) : Date.now() });
            } else if (Array.isArray(v)) {
                v.forEach(function (u) {
                    if (typeof u === 'string' && /^(data:image\/|https?:\/\/)/i.test(u) && !isEmojiUrl(u)) {
                        out.push({ url: u, source: source, charName: charName, prompt: obj.genPrompt || '', generated: true, createdAt: obj.time ? (Date.parse(obj.time) || Date.now()) : Date.now() });
                    }
                });
            }
        });
        Object.keys(obj).forEach(function (k) {
            if (['image', 'images', 'genImage', 'postImage', 'imageUrl', 'url', 'avatar', 'avatarImage'].indexOf(k) > -1) return;
            var v = obj[k];
            if (v && typeof v === 'object') collectFromObject(v, source, out, depth + 1);
        });
    }
    function scanLocal() {
        var out = [];
        try {
            for (var i = 0; i < localStorage.length; i++) {
                var key = localStorage.key(i) || '';
                if (key === KEY) continue;
                if (/emoji|表情/i.test(key)) continue;
                if (!/^ins_|^nano_ins|^nano_moments_data|^forum_/.test(key)) continue;
                var raw = localStorage.getItem(key);
                if (!raw || raw.length < 20 || raw.indexOf('data:image') < 0 && !/https?:\/\/[^"']+\.(png|jpe?g|webp|gif)/i.test(raw)) continue;
                var val;
                try { val = JSON.parse(raw); } catch (e) { continue; }
                var source = /moment/i.test(key) ? '朋友圈' : (/ins|forum/i.test(key) ? 'Ins' : '线下');
                collectFromObject(val, source, out, 0);
            }
        } catch (e) {}
        return out;
    }
    function loadCharNames() {
        return new Promise(function (resolve) {
            var out = {}, done = false;
            function finish() { if (!done) { done = true; resolve(out); } }
            function openIt() {
                try {
                    var req = indexedDB.open('nano_characters_db');
                    req.onupgradeneeded = function () {};
                    req.onsuccess = function () {
                        var db = req.result;
                        try {
                            if (!db.objectStoreNames.contains('characters')) {
                                db.close();
                                // 不要留下一个空库，否则角色库之后用同版本打开会看不到 characters store。
                                try { indexedDB.deleteDatabase('nano_characters_db'); } catch (e) {}
                                finish(); return;
                            }
                            var r = db.transaction('characters', 'readonly').objectStore('characters').getAll();
                            r.onsuccess = function () {
                                (r.result || []).forEach(function (c) {
                                    if (c && c.id) out[String(c.id)] = String(c.name || '');
                                });
                                try { db.close(); } catch (e) {}
                                finish();
                            };
                            r.onerror = function () { try { db.close(); } catch (e) {} finish(); };
                        } catch (e) { try { db.close(); } catch (e2) {} finish(); }
                    };
                    req.onerror = finish;
                    req.onblocked = finish;
                } catch (e) { finish(); }
            }
            // 先确认角色库存在，避免为了读名字反而新建一个空的 nano_characters_db。
            if (indexedDB.databases) {
                indexedDB.databases().then(function (list) {
                    var has = (list || []).some(function (d) { return d && d.name === 'nano_characters_db'; });
                    if (has) openIt(); else finish();
                }).catch(openIt);
            } else openIt();
        });
    }

    function all() {
        var out = read().slice();
        var tombs = {};
        readTombs().forEach(function (k) { tombs[k] = 1; });
        var seen = {};
        out = out.filter(function (x) {
            if (isTombedRecord(x, tombs)) return false;
            var k = urlKey(x.url);
            seen[k] = 1;
            return true;
        });
        scanLocal().forEach(function (x) {
            if (!x || !x.url || isEmojiRecord(x)) return;
            var k = urlKey(x.url);
            if (seen[k] || isTombedRecord(x, tombs)) return;
            seen[k] = 1; out.push(x);
        });
        out.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
        return out;
    }
    function mergeWithDb(base, extra) {
        var tombs = {};
        readTombs().forEach(function (k) { tombs[k] = 1; });
        var seen = {}, out = [];
        (base || []).concat(extra || []).forEach(function (x) {
            if (!x || !x.url || isEmojiRecord(x)) return;
            var k = urlKey(x.url);
            if (!k || seen[k] || isTombedRecord(x, tombs)) return;
            seen[k] = 1;
            out.push(x);
        });
        out.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
        return out;
    }
    function dedupeGalleryCopies() {
        var now = Date.now();
        if (document.visibilityState === 'hidden') return Promise.resolve(null);
        var last = _lastDedupeAt;
        try { last = Math.max(last, parseInt(localStorage.getItem('nano_gallery_dedupe_at') || '0', 10) || 0); } catch (e) {}
        if (last && now - last < 10 * 60 * 1000) return Promise.resolve(null);
        _lastDedupeAt = now;
        try { localStorage.setItem('nano_gallery_dedupe_at', String(now)); } catch (e) {}
        return Promise.all([dbAll(), Promise.resolve(read())]).then(function (res) {
            var tombs = {};
            readTombs().forEach(function (k) { tombs[k] = 1; });
            var all = (res[0] || []).concat(res[1] || []);
            var byUrl = {}, unique = [];
            all.forEach(function (x) {
                if (!x || !x.url || isEmojiRecord(x)) return;
                if (isTombedRecord(x, tombs)) return;
                var uk = urlKey(x.url);
                if (byUrl[uk]) return;
                byUrl[uk] = 1;
                unique.push(x);
            });
            var groups = {}, result = [], deleteKeys = [], tombKeys = [];
            unique.forEach(function (x) {
                if (!x.url || !x.prompt || !(Number(x.createdAt) > 0)) { result.push(x); return; }
                var sig = [x.source || '', x.charName || '', x.prompt || '', Number(x.createdAt) || 0].join('|');
                (groups[sig] || (groups[sig] = [])).push(x);
            });
            Object.keys(groups).forEach(function (sig) {
                var arr = groups[sig];
                if (arr.length < 2) { result.push(arr[0]); return; }
                arr.sort(function (a, b) {
                    var ad = /^data:image\//i.test(String(a.url)) ? 1 : 0;
                    var bd = /^data:image\//i.test(String(b.url)) ? 1 : 0;
                    if (ad !== bd) return bd - ad;
                    return String(a.url).length - String(b.url).length;
                });
                result.push(arr[0]);
                arr.slice(1).forEach(function (x) {
                    var k = urlKey(x.url);
                    if (k !== urlKey(arr[0].url)) {
                        deleteKeys.push(k);
                        if (/^https?:\/\//i.test(String(x.url || ''))) tombKeys.push(k);
                    }
                });
            });
            if (deleteKeys.length) {
                // 远程副本会被朋友圈/Ins 扫描重新加回来：给这些重复副本打墓碑。
                tombMany(tombKeys);
                dbDelete(deleteKeys);
                var delSet = {};
                deleteKeys.forEach(function (k) { delSet[k] = 1; });
                write(read().filter(function (x) { return !delSet[urlKey(x && x.url)]; }));
            }
            result.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
            return result;
        }).catch(function () { return null; });
    }
    function allAsyncCore() {
        var base = all();
        var dbP = dbAll().catch(function () { return []; });
        if (typeof localforage === 'undefined') {
            return dbP.then(function (dbItems) { return mergeWithDb(base, dbItems); });
        }
        // 旧版图库靠扫描聊天记录迁移图片。现在生图入库时已经 add 到图库，
        // 每次打开都扫描全部聊天会把几百张大图重新 JSON.parse 一遍，导致页面卡 30 秒。
        // 只迁移一次，之后直接读图库数据库；用户手动清理后新图仍由生成流程写入。
        var needScan = true;
        try { needScan = localStorage.getItem(CHAT_SCAN_KEY) !== '1'; } catch (e) {}
        if (!needScan) {
            return dbP.then(function (dbItems) { return mergeWithDb(base, dbItems); });
        }
        return Promise.all([dbP, localforage.keys(), loadCharNames()]).then(function (res) {
            var dbItems = res[0] || [];
            base = mergeWithDb(base, dbItems);
            var keys = res[1] || [], charNames = res[2] || {};
            var chatKeys = (keys || []).filter(function (k) { return /^chat_messages_/.test(k); });
            // 优先扫最近活跃的聊天：一次补扫不必把几百个旧会话全部 JSON.parse 一遍。
            try {
                var act = JSON.parse(localStorage.getItem('nano_chat_activity') || '{}') || {};
                chatKeys.sort(function (a, b) {
                    var ia = String(a).replace(/^chat_messages_/, ''), ib = String(b).replace(/^chat_messages_/, '');
                    return (Number(act[ib]) || 0) - (Number(act[ia]) || 0);
                });
            } catch (e) {}
            chatKeys = chatKeys.slice(0, 40);
            var chatEmojiUrls = [];
            return Promise.all(chatKeys.map(function (k) {
                var cid = String(k).replace(/^chat_messages_/, '');
                var cname = charNames[cid] || '';
                return localforage.getItem(k).then(function (msgs) {
                    var out = [];
                    (Array.isArray(msgs) ? msgs : []).forEach(function (m) {
                        if (!m) return;
                        var mid = m.imageData || {};
                        if (m.isEmoji || m.emojiName || mid.isEmoji || mid.emojiName) {
                            var eu = mid.url || (Array.isArray(mid.urls) ? mid.urls[0] : '');
                            if (eu && /^(data:image\/|https?:\/\/)/i.test(eu)) chatEmojiUrls.push(String(eu));
                            return;
                        }
                        if (!m.imageData) return;
                        // 只补扫「生图 API 生成」的消息：必须带 genPrompt，且不是自己发的图。
                        // 这样表情包、用户发的照片、链接卡片封面都不会再进图库。
                        if (m.type === 'right' || !m.imageData.genPrompt) return;
                        var mt = String(m.text || '') + ' ' + String(m.imageData.desc || m.imageData.prompt || '');
                        if (/\[(emoji|sticker|表情包|表情)\s*:/i.test(mt)) return;
                        if (isEmojiRecord(m) || isEmojiRecord(m.imageData)) return;
                        var u = m.imageData && (m.imageData.url || (m.imageData.urls && m.imageData.urls[0]));
                        if (u && /^(data:image\/|https?:\/\/)/i.test(u)) {
                            out.push({ url: u, source: '聊天', charName: cname, charId: cid, prompt: m.imageData.genPrompt || '', generated: true, createdAt: Date.parse(m.time || '') || 0 });
                        }
                    });
                    return out;
                }).catch(function () { return []; });
            })).then(function (groups) {
                var tombs = {};
                readTombs().forEach(function (k) { tombs[k] = 1; });
                var scannedName = {};
                groups.forEach(function (g) {
                    (g || []).forEach(function (x) {
                        if (x && x.url && x.charName) scannedName[urlKey(x.url)] = x.charName;
                    });
                });
                // 旧图库里可能没有存角色名：用聊天记录里扫到的名字补上，避免显示“未知角色”。
                base.forEach(function (x) {
                    if (x && x.url && !x.charName && scannedName[urlKey(x.url)]) x.charName = scannedName[urlKey(x.url)];
                });
                var seen = {};
                var persist = [];
                base.forEach(function (x) { if (x && x.url) seen[urlKey(x.url)] = 1; });
                groups.forEach(function (g) {
                    (g || []).forEach(function (x) {
                        if (!x || !x.url || isEmojiRecord(x)) return;
                        var k = urlKey(x.url);
                        if (!seen[k] && !isTombedRecord(x, tombs)) {
                            seen[k] = 1;
                            base.push(x);
                            // 关键：扫描出来的照片必须真正写进 IndexedDB。
                            // 以前只放进内存数组，大退后下次启动就“全没了”。
                            persist.push(dbPut(x));
                        }
                    });
                });
                base.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
                if (chatEmojiUrls.length) rememberEmojiUrls(chatEmojiUrls);
                return Promise.all(persist).then(function () {
                    try { localStorage.setItem(CHAT_SCAN_KEY, '1'); } catch (e) {}
                    return base;
                });
            });
        }).catch(function () { return base; });
    }
    function allAsync() {
        if (document.visibilityState !== 'hidden') {
            try { recoverRemoteImages(6); } catch (e) {}
            try { compactLargeGalleryItems(8); } catch (e) {}
        }
        return Promise.resolve(allAsyncCore()).then(function (list) {
            return dedupeGalleryCopies().then(function (deduped) { return deduped || list; });
        }).then(function (list) {
            return emojiUrlSetFromDb().then(function (set) {
                var tombs = {};
                readTombs().forEach(function (k) { tombs[k] = 1; });
                return (list || []).filter(function (x) {
                    if (!x || !x.url) return false;
                    if (isEmojiUrl(x.url)) return false;
                    if (set && set[String(x.url)]) return false;
                    if (isTombedRecord(x, tombs)) return false;
                    return true;
                });
            });
        }).catch(function () { return all(); });
    }
    function remove(urls) {
        var list = Array.isArray(urls) ? urls : [urls];
        var keys = {};
        list.forEach(function (u) { if (u) keys[urlKey(u)] = 1; });
        var keyList = Object.keys(keys);
        if (!keyList.length) return 0;
        // 关键：不管这张图来自 nano_gallery_v1、localStorage 扫描还是聊天 IndexedDB，
        // 都先登记墓碑。以前只登记“当前同步可见”的图，聊天里异步扫出来的图删完又回来了。
        tombMany(keyList);
        // 同一张图可能同时有「远程 URL」和「转存后的 dataURL」两个版本：
        // 只删当前显示的版本，扫描朋友圈/Ins 时又会把远程版本加回来，所以两个都登记。
        try {
            var extraTombs = [];
            read().forEach(function (x) {
                if (!x || !x.url || !keys[urlKey(x.url)]) return;
                if (x.remoteUrl) extraTombs.push(urlKey(x.remoteUrl));
            });
            tombMany(extraTombs);
        } catch (e) {}
        dbDelete(keyList);
        var arr = read();
        var keep = arr.filter(function (x) {
            return !(x && x.url && keys[urlKey(x.url)]);
        });
        write(keep);
        // IndexedDB 里的记录可能带 remoteUrl（大图不进 localStorage），再补一轮远程墓碑。
        dbAll().then(function (items) {
            var extra = [];
            (items || []).forEach(function (x) {
                if (!x || !x.url || !keys[urlKey(x.url)]) return;
                if (x.remoteUrl) extra.push(urlKey(x.remoteUrl));
            });
            if (!extra.length) return;
            tombMany(extra);
            try { window.dispatchEvent(new CustomEvent('nano-gallery-updated')); } catch (e) {}
        }).catch(function () {});
        try { window.dispatchEvent(new CustomEvent('nano-gallery-updated')); } catch (e) {}
        return keyList.length;
    }
    function clear() {
        // 先标记“已扫描过”，否则下面的 allAsync 会重新扫描聊天并把照片写回数据库，
        // 造成「点了清空，图片过一会儿又回来了」。
        try { localStorage.setItem(CHAT_SCAN_KEY, '1'); } catch (e) {}
        all().forEach(function (x) { if (x && x.url) tomb(urlKey(x.url)); });
        write([]);
        dbClear();
        try { window.dispatchEvent(new CustomEvent('nano-gallery-updated')); } catch (e) {}
        // 聊天记录是异步读的，补一轮墓碑，确保一键清空后不会再被扫描回来
        if (typeof localforage !== 'undefined') {
            allAsync().then(function (list) {
                (list || []).forEach(function (x) { if (x && x.url) tomb(urlKey(x.url)); });
                write([]);
                dbClear();
                try { window.dispatchEvent(new CustomEvent('nano-gallery-updated')); } catch (e) {}
            }).catch(function () {});
        }
    }
    function purgeEmoji() {
        try { localStorage.removeItem(EMOJI_PURGE_KEY); } catch (e) {}
        purgeEmojiOnce();
        try { window.dispatchEvent(new CustomEvent('nano-gallery-updated')); } catch (e) {}
    }
    // 从聊天记录里再捞一次「表情包消息」的图片地址。
    // 用户可能已经把表情从表情库删掉，只看表情库会认不出来；聊天记录里还留着图。
    function collectChatEmojiUrls() {
        if (typeof localforage === 'undefined') return Promise.resolve([]);
        return localforage.keys().then(function (keys) {
            var chatKeys = (keys || []).filter(function (k) { return /^chat_messages_/.test(k); }).slice(0, 80);
            return Promise.all(chatKeys.map(function (k) {
                return localforage.getItem(k).then(function (msgs) {
                    var out = [];
                    (Array.isArray(msgs) ? msgs : []).forEach(function (m) {
                        if (!m) return;
                        var id = m.imageData || {};
                        var isEmojiMsg = !!(m.isEmoji || m.emojiName || id.isEmoji || id.emojiName);
                        if (!isEmojiMsg) return;
                        var u = id.url || (Array.isArray(id.urls) ? id.urls[0] : '');
                        if (u && /^(data:image\/|https?:\/\/)/i.test(u)) out.push(String(u));
                    });
                    return out;
                }).catch(function () { return []; });
            }));
        }).then(function (groups) {
            var out = [];
            var seen = {};
            (groups || []).forEach(function (g) {
                (g || []).forEach(function (u) { if (u && !seen[u]) { seen[u] = 1; out.push(u); } });
            });
            return out;
        }).catch(function () { return []; });
    }
    function removeEmoji() {
        return Promise.all([dbAll(), Promise.resolve(readRaw()), emojiUrlSetFromDb(), collectChatEmojiUrls()]).then(function (res) {
            var list = (res[0] || []).concat(res[1] || []);
            var set = res[2] || {};
            var chatEmojiUrls = res[3] || [];
            if (chatEmojiUrls.length) {
                rememberEmojiUrls(chatEmojiUrls);
                chatEmojiUrls.forEach(function (u) { set[u] = 1; });
            }
            var urls = list.filter(function (x) {
                if (!x || !x.url) return false;
                if (isEmojiRecord(x)) return true;
                if (set[String(x.url)]) return true;
                return /\[(emoji|sticker|表情包|表情)\s*:/i.test(String(x.prompt || ''));
            }).map(function (x) { return x.url; });
            if (urls.length) remove(urls);
            return urls.length;
        });
    }

    window.NanoGallery = {
        add: add, all: all, allAsync: allAsync, remove: remove, clear: clear,
        purgeEmoji: purgeEmoji, removeEmoji: removeEmoji,
        rememberEmojiUrls: rememberEmojiUrls, isEmojiUrl: isEmojiUrl
    };
})();
