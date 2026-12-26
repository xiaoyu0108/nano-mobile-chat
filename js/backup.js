/* =========================================================
   全局备份与恢复
   -    导出：IndexedDB + localStorage + sessionStorage（不含 CacheStorage，可再生、会让备份巨大且很慢）
   - 两种格式：JSON（文本）/ ZIP（含二进制）
   - 导入：完全覆盖当前数据后还原
   ========================================================= */

function $(id) { return document.getElementById(id); }

// ================= JSZip 按需加载（本地优先，失败回退 CDN） =================
let _jszipPromise = null;
const JSZIP_SOURCES = [
    (window.NANO_ROOT || '') + 'js/jszip.min.js',
    'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js',
    'https://cdn.bootcdn.net/ajax/libs/jszip/3.10.1/jszip.min.js',
    'https://unpkg.com/jszip@3.10.1/dist/jszip.min.js'
];
function ensureJSZip() {
    if (window.JSZip) return Promise.resolve(window.JSZip);
    if (_jszipPromise) return _jszipPromise;
    _jszipPromise = new Promise(function (resolve, reject) {
        let i = 0;
        (function tryNext() {
            if (i >= JSZIP_SOURCES.length) { _jszipPromise = null; reject(new Error('JSZip 加载失败：请检查网络，或改用 JSON 导出/导入（JSON 不需要 JSZip）')); return; }
            const s = document.createElement('script');
            s.src = JSZIP_SOURCES[i++];
            let done = false;
            const timer = setTimeout(function () { if (done) return; done = true; if (s.parentNode) s.parentNode.removeChild(s); tryNext(); }, 15000);
            s.onload = function () {
                if (done) return; done = true; clearTimeout(timer);
                if (window.JSZip) resolve(window.JSZip);
                else { if (s.parentNode) s.parentNode.removeChild(s); tryNext(); }
            };
            s.onerror = function () { if (done) return; done = true; clearTimeout(timer); if (s.parentNode) s.parentNode.removeChild(s); tryNext(); };
            document.head.appendChild(s);
        })();
    });
    return _jszipPromise;
}

// ================= 进度弹层 =================
let _progressEls = null;
function progressEls() {
    if (!_progressEls) _progressEls = { ov: $('progressOverlay'), title: $('progressTitle'), fill: $('progressFill'), text: $('progressText') };
    return _progressEls;
}
function showProgress(title) {
    const e = progressEls();
    if (!e.ov) return;
    if (title && e.title) e.title.textContent = title;
    if (e.fill) e.fill.style.width = '0%';
    if (e.text) e.text.textContent = '准备中…';
    e.ov.classList.add('active');
}
function setProgress(pct, text) {
    const e = progressEls();
    if (!e.ov) return;
    if (typeof pct === 'number' && isFinite(pct) && e.fill) e.fill.style.width = Math.max(0, Math.min(100, pct)) + '%';
    if (text && e.text) e.text.textContent = text;
}
function hideProgress() {
    const e = progressEls();
    if (e.ov) e.ov.classList.remove('active');
}
// 带进度的读文件（大文件也能看到进展，不至于像卡死）
function readFileText(file, onPct) {
    return new Promise(function (resolve, reject) {
        try {
            const r = new FileReader();
            r.onprogress = function (ev) { if (ev.lengthComputable && typeof onPct === 'function') onPct((ev.loaded / ev.total) * 100); };
            r.onload = function () { resolve(String(r.result || '')); };
            r.onerror = function () { reject(new Error('读取文件失败，请重试或换个浏览器')); };
            r.readAsText(file);
        } catch (e) { reject(e); }
    });
}

function isIOSDevice() {
    try {
        return /iP(hone|ad|od)/.test(navigator.platform || '') ||
            ((navigator.userAgent || '').indexOf('Mac') >= 0 && 'ontouchend' in document);
    } catch (e) { return false; }
}

function fmtBytes(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
    return (n / 1073741824).toFixed(2) + ' GB';
}

function anchorDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return true;
}

// iOS 的 navigator.share() 必须在用户点击的同一个手势里调用。
// 导出要先把数据读完（可能几十秒），异步结束后再调用会被系统拒绝，
// 以前的代码把这个异常吞掉了，表现就是“点了导出但什么都没发生”。
// 所以 iOS 先把文件准备好，再弹一个保存按钮，让用户在点击手势里真正触发分享。
let __pendingSaveBlob = null;
function showSaveFileSheet(blob, filename) {
    __pendingSaveBlob = { blob: blob, filename: filename };
    let ov = document.getElementById('nanoSaveFileOverlay');
    if (!ov) {
        ov = document.createElement('div');
        ov.id = 'nanoSaveFileOverlay';
        ov.className = 'alert-overlay';
        ov.innerHTML =
            '<div class="alert-box">' +
            '<div class="alert-header">' +
            '<div class="alert-title">备份文件已生成</div>' +
            '<div class="alert-message" id="nanoSaveFileMsg"></div>' +
            '</div>' +
            '<div class="alert-buttons">' +
            '<button class="alert-btn alert-btn-cancel" id="nanoSaveFileClose">关闭</button>' +
            '<button class="alert-btn alert-btn-confirm" id="nanoSaveFileBtn">保存到文件</button>' +
            '</div></div>';
        document.body.appendChild(ov);
        ov.querySelector('#nanoSaveFileClose').onclick = function () {
            ov.classList.remove('active');
            __pendingSaveBlob = null;
        };
        ov.querySelector('#nanoSaveFileBtn').onclick = function () {
            const p = __pendingSaveBlob;
            if (!p) return;
            // 这里仍在用户点击手势内，iOS 才会允许弹出系统分享 / 存储到文件。
            let file = null;
            try { file = new File([p.blob], p.filename, { type: p.blob.type || 'application/octet-stream' }); } catch (e) {}
            if (file && navigator.canShare && navigator.share) {
                try {
                    if (navigator.canShare({ files: [file] })) {
                        navigator.share({ files: [file] }).then(function () {
                            ov.classList.remove('active');
                            __pendingSaveBlob = null;
                        }).catch(function (err) {
                            if (err && err.name === 'AbortError') return;
                            try { anchorDownload(p.blob, p.filename); } catch (e) {}
                        });
                        return;
                    }
                } catch (e) {}
            }
            try {
                anchorDownload(p.blob, p.filename);
                ov.classList.remove('active');
                __pendingSaveBlob = null;
            } catch (e) {
                alert('保存失败：' + (e && e.message ? e.message : e));
            }
        };
    }
    const msg = ov.querySelector('#nanoSaveFileMsg');
    if (msg) msg.textContent = filename + '\n' + fmtBytes(blob.size || 0) + '\n\n点击「保存到文件」后，在系统面板里选择存储位置。';
    ov.classList.add('active');
}

// 旧版 APK 只有 saveBase64（整份文件一次性解码），大文件会把 App 撑爆。
// 在新 APK 装上之前，先自动把大备份切成多个小分卷分别保存；导入时多选全部分卷即可拼回。
const LEGACY_ANDROID_PART_BYTES = 16 * 1024 * 1024;
function isLegacyAndroidBridge() {
    try {
        return !!(window.NanoApp &&
            typeof window.NanoApp.saveBase64 === 'function' &&
            !hasNativeChunkSave());
    } catch (e) { return false; }
}
async function downloadBlobInParts(blob, filename) {
    const total = Math.max(1, Math.ceil(blob.size / LEGACY_ANDROID_PART_BYTES));
    const width = String(total).length;
    const m = filename.match(/^(.*?)(\.[^.]+)$/);
    const base = m ? m[1] : filename;
    const ext = m ? m[2] : '';
    for (let i = 0; i < total; i++) {
        const start = i * LEGACY_ANDROID_PART_BYTES;
        const part = blob.slice(start, Math.min(start + LEGACY_ANDROID_PART_BYTES, blob.size));
        const idx = String(i + 1).padStart(width, '0');
        const all = String(total).padStart(width, '0');
        try { anchorDownload(part, base + '.part' + idx + 'of' + all + ext); } catch (e) {}
        await new Promise(function (r) { setTimeout(r, 900); });
    }
    setTimeout(function () {
        alert('备份文件较大，已自动分成 ' + total + ' 个分卷保存到下载目录。\n导入时请一次性多选所有分卷（文件名按 part001、part002… 排序）。');
    }, 300);
}

function downloadBlob(blob, filename) {
    // 旧版 APK：大文件走分卷，避免整份 base64 解码导致 App 重启。
    if (isLegacyAndroidBridge() && blob.size > LEGACY_ANDROID_PART_BYTES) {
        return downloadBlobInParts(blob, filename);
    }
    // iOS 独立窗口 / App 内用 <a download> 经常没反应，而且分享必须由点击手势触发。
    // iOS 统一弹保存按钮；安卓 / 桌面直接下载。
    if (isIOSDevice()) {
        try { showSaveFileSheet(blob, filename); return; } catch (e) {}
    }
    try { anchorDownload(blob, filename); } catch (e) {
        try {
            blob.text().then((t) => { try { navigator.clipboard.writeText(t); alert('已复制到剪贴板，可粘贴保存'); } catch (e2) {} });
        } catch (e2) {}
    }
}

// 导入完成后通知所有已打开页面重新读取 IDB / localStorage：
// 否则聊天页仍拿着导入前的角色列表，看起来就像“备份里没有 char”。
function notifyRestore() {
    try {
        if (window.parent && window.parent !== window) {
            ['currentMaskChanged', 'homeDataUpdated', 'contactsDataUpdated', 'groupsDataUpdated', 'nanoEmojiUpdated'].forEach(function (type) {
                try { window.parent.postMessage({ type: type }, '*'); } catch (e) {}
            });
        }
        window.dispatchEvent(new CustomEvent('nanoRestoreComplete'));
    } catch (e) {}
}

function timestampName(prefix, ext) {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    const s =
        d.getFullYear() +
        p(d.getMonth() + 1) +
        p(d.getDate()) +
        '-' +
        p(d.getHours()) +
        p(d.getMinutes()) +
        p(d.getSeconds());
    return `${prefix}-${s}.${ext}`;
}

function openDatabase(name, version) {
    return new Promise((resolve, reject) => {
        const req = version ? indexedDB.open(name, version) : indexedDB.open(name);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        // 需要时才创建；已存在的库不会触发
        req.onupgradeneeded = () => {};
    });
}

// Safari / 部分 WebView 没有 indexedDB.databases()：用已知库名兜底，
// 否则「全站备份」会漏掉角色库、聊天记录库，导入后自然看不到 char。
const NANO_KNOWN_DBS = [
    'nano_characters_db', 'nano_api_db', 'nano_worldbook_db', 'nano_vector_memory_db',
    'nano_mask_db', 'MaskAvatarDB', 'nano_music_db', 'nano_wallet_db',
    'NanoCoupleSpaceV10', 'NanoMomentsDB', 'NanoMomentsCoverDB', 'nano_imessage_db',
    'nano_ins_db', 'NanoVoiceDB', 'BeautifyAppDB', 'MeetSettingsDB', 'nano_app_storage',
    'localforage', 'NanoMarketDB', 'nano_user_db', 'nano_appstore_db', 'nano_groups_db',
    'nano_chat_menu_db', 'BookReaderDB', 'nano_halo_db', 'voice_call_records_db',
    'NanoAvatarBarDB', 'nano_discover_db', 'check_phone_db'
];

async function listDatabases() {
    if (!indexedDB) return [];
    if (indexedDB.databases) {
        try {
            const dbs = await indexedDB.databases();
            const out = (dbs || []).map((d) => ({ name: d.name, version: d.version })).filter((d) => d.name);
            if (out.length) return out;
        } catch {}
    }
    // 没有 databases() 时逐个探测：只导出真实存在的库，避免顺手创建空库
    const found = [];
    for (const name of NANO_KNOWN_DBS) {
        const info = await probeDatabase(name);
        if (info) found.push(info);
    }
    return found;
}

function probeDatabase(name) {
    return new Promise((resolve) => {
        let created = false;
        let req;
        try { req = indexedDB.open(name); } catch (e) { resolve(null); return; }
        req.onupgradeneeded = function () { created = true; };
        req.onsuccess = function () {
            const db = req.result;
            const version = db.version;
            try { db.close(); } catch (e) {}
            if (created) {
                try { indexedDB.deleteDatabase(name); } catch (e) {}
                resolve(null);
            } else {
                resolve({ name: name, version: version });
            }
        };
        req.onerror = function () { resolve(null); };
        req.onblocked = function () { resolve(null); };
    });
}

function getAllRecords(store) {
    return new Promise((resolve) => {
        const out = [];
        const req = store.openCursor();
        req.onsuccess = (e) => {
            const cursor = e.target.result;
            if (cursor) {
                out.push({ key: cursor.key, value: cursor.value });
                cursor.continue();
            } else resolve(out);
        };
        req.onerror = () => resolve([]);
    });
}

function txDone(tx) {
    return new Promise((resolve) => {
        tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
    });
}

/** 判断值是否是二进制（Blob / ArrayBuffer / TypedArray） */
function isBinary(v) {
    return (
        v instanceof Blob ||
        v instanceof ArrayBuffer ||
        ArrayBuffer.isView(v)
    );
}

/** 二进制 → base64（用于 JSON 格式） */
async function binaryToBase64(v) {
    // Blob 直接走 FileReader：浏览器内部完成 base64，避免再额外造一份 bin 字符串，
    // 大图片 / 语音多的时候能明显降低内存峰值。
    if (v instanceof Blob) {
        const viaReader = await new Promise((resolve) => {
            try {
                const fr = new FileReader();
                fr.onload = () => {
                    const s = String(fr.result || '');
                    const i = s.indexOf(',');
                    resolve(i >= 0 ? s.slice(i + 1) : s);
                };
                fr.onerror = () => resolve(null);
                fr.readAsDataURL(v);
            } catch (e) { resolve(null); }
        });
        if (viaReader != null) return viaReader;
    }
    let buf;
    if (v instanceof Blob) {
        buf = await v.arrayBuffer();
    } else if (v instanceof ArrayBuffer) {
        buf = v;
    } else if (ArrayBuffer.isView(v)) {
        buf = v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength);
    } else {
        return null;
    }
    const bytes = new Uint8Array(buf);
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
}

/** base64 → ArrayBuffer（分段解码，避免生成一整个巨大的二进制字符串） */
function base64ToArrayBuffer(b64) {
    const clean = String(b64 || '').replace(/[^A-Za-z0-9+/=]/g, '');
    const len = clean.length;
    if (!len) return new ArrayBuffer(0);
    const padding = clean.endsWith('==') ? 2 : (clean.endsWith('=') ? 1 : 0);
    const out = new Uint8Array(Math.max(0, Math.floor(len * 3 / 4) - padding));
    let offset = 0;
    const step = 4 * 1024 * 1024;   // 4MB 字符，且能被 4 整除
    for (let i = 0; i < len; i += step) {
        const part = clean.slice(i, Math.min(i + step, len));
        const bin = atob(part);
        for (let j = 0; j < bin.length; j++) out[offset++] = bin.charCodeAt(j);
    }
    return out.buffer;
}

/** Android WebView 原生分块保存：大文件不再一次性 base64 解码进内存。 */
function hasNativeChunkSave() {
    try {
        return !!(window.NanoApp &&
            typeof window.NanoApp.beginSave === 'function' &&
            typeof window.NanoApp.appendSave === 'function' &&
            typeof window.NanoApp.endSave === 'function');
    } catch (e) { return false; }
}
function bytesToBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
}
function textToBase64(text) {
    const s = String(text == null ? '' : text);
    if (!s) return '';
    try { return bytesToBase64(new TextEncoder().encode(s)); }
    catch (e) {
        // 极老 WebView 没有 TextEncoder / Emoji 边界异常时的兜底
        const escaped = unescape(encodeURIComponent(s));
        return btoa(escaped);
    }
}
function nativeSaveAppendBase64(b64) {
    try { return window.NanoApp.appendSave(b64) !== false; }
    catch (e) { return false; }
}

/**
 * 估算所有 IndexedDB 里二进制（图片 / 语音 / Blob）的总字节数。
 * 只读 cursor.value 的 size，不把内容转成 base64，也不会把整库读进数组，
 * 用于云端“包含图片”前的内存安全预检。
 */
async function estimateBinaryBytes() {
    const dbs = await listDatabases();
    let total = 0;
    for (const { name, version } of dbs) {
        let db;
        try { db = await openDatabase(name, version); } catch { continue; }
        const storeNames = Array.from(db.objectStoreNames);
        for (const storeName of storeNames) {
            try {
                const tx = db.transaction(storeName, 'readonly');
                const store = tx.objectStore(storeName);
                await new Promise((resolve) => {
                    const req = store.openCursor();
                    req.onsuccess = (e) => {
                        const cursor = e.target.result;
                        if (!cursor) { resolve(); return; }
                        const v = cursor.value;
                        if (isBinary(v)) {
                            total += (typeof v.size === 'number' ? v.size : (v.byteLength || 0));
                        }
                        cursor.continue();
                    };
                    req.onerror = () => resolve();
                });
            } catch (e) {}
        }
        try { db.close(); } catch (e) {}
    }
    return total;
}

// ================= 导出 =================

// 这些是本机云端凭据，不属于用户数据，导出时一律跳过。
const NANO_SECRET_LOCAL_KEYS = { nano_cloud_github: 1, nano_cloud_cloudflare: 1, nano_backup_running_at: 1 };

/**
 * 收集全站数据。
 * opts.binary 为 true 时把二进制转成 base64 内嵌（JSON 格式使用）；
 * 为 false 时二进制放到 media 字段（ZIP 单独存储）。
 */
async function collectAllData(opts = { binary: false }) {
    const data = {
        meta: {
            type: 'full-site-backup',
            version: 1,
            exportedAt: new Date().toISOString(),
            origin: location.origin,
            binary: opts.binary
        },
        indexedDB: {},
        localStorage: {},
        sessionStorage: {},
        cacheStorage: {}
    };

    // ---------- IndexedDB ----------
    const dbs = await listDatabases();
    for (const { name, version } of dbs) {
        let db;
        try {
            db = await openDatabase(name, version);
        } catch {
            continue;
        }
        const storeNames = Array.from(db.objectStoreNames);
        if (storeNames.length === 0) { db.close(); continue; }

        data.indexedDB[name] = {
            version,
            schema: {},
            stores: {}
        };

        // 每个 store 单独一个只读事务：避免 await 期间事务自动提交，
        // 再次 tx.objectStore() 时抛 “The transaction finished.”。
        for (const storeName of storeNames) {
            let records = [];
            let storeSchema = { keyPath: null, autoIncrement: false };
            try {
                const tx = db.transaction(storeName, 'readonly');
                const store = tx.objectStore(storeName);
                storeSchema = {
                    keyPath: store.keyPath === undefined ? null : store.keyPath,
                    autoIncrement: !!store.autoIncrement
                };
                records = await getAllRecords(store);
                await txDone(tx);
            } catch (e) {
                console.warn('读取 store 失败:', name, storeName, e);
                records = [];
            }
            data.indexedDB[name].schema[storeName] = storeSchema;

            const out = [];
            for (let ri = 0; ri < records.length; ri++) {
                const rec = records[ri];
                if (isBinary(rec.value)) {
                    if (opts.binary) {
                        const b64 = await binaryToBase64(rec.value);
                        out.push({
                            key: rec.key,
                            __binary: true,
                            mime: rec.value instanceof Blob ? rec.value.type : '',
                            data: b64
                        });
                    } else {
                        // 非 binary 模式：跳过二进制，仅记录元信息
                        out.push({
                            key: rec.key,
                            __binarySkipped: true,
                            mime: rec.value instanceof Blob ? rec.value.type : ''
                        });
                    }
                } else {
                    out.push({ key: rec.key, value: rec.value });
                }
                records[ri] = null;   // 及时释放已处理的 Blob / 记录，降低大备份内存峰值
            }
            records = null;
            data.indexedDB[name].stores[storeName] = out;
        }
        db.close();
    }

    // ---------- localStorage ----------
    // 云端令牌属于本机凭据，任何形式的导出都不写入备份，避免把 GitHub Token /
    // Cloudflare 密码跟着备份文件一起分享出去。
    for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (NANO_SECRET_LOCAL_KEYS[k]) continue;
        data.localStorage[k] = localStorage.getItem(k);
    }

    // ---------- sessionStorage ----------
    try {
        for (let i = 0; i < sessionStorage.length; i++) {
            const k = sessionStorage.key(i);
            data.sessionStorage[k] = sessionStorage.getItem(k);
        }
    } catch {}

    // ---------- CacheStorage ----------
    // 不打包 Service Worker 缓存：那是可再生的静态资源（JS/CSS/图片），
    // 打进备份会让文件巨大、导出/导入都很慢，恢复时也没有意义（会自动重新缓存）。
    // 旧备份若含 cacheStorage，导入时会自动忽略。

    return data;
}

function backupRecordCount(data) {
    let n = 0;
    const dbs = (data && data.indexedDB) || {};
    Object.keys(dbs).forEach(function (dbName) {
        const stores = (dbs[dbName] && dbs[dbName].stores) || {};
        Object.keys(stores).forEach(function (s) { n += (stores[s] || []).length; });
    });
    return n;
}

// ================= 超大备份流式读取（不把整库读进内存） =================
function binaryValueToBlob(v) {
    if (v instanceof Blob) return v;
    if (v instanceof ArrayBuffer) return new Blob([v]);
    if (ArrayBuffer.isView(v)) return new Blob([v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength)]);
    return new Blob([]);
}
// 每次读取 3MB（能被 3 整除，分段 base64 拼接后仍然正确）。
async function* blobBase64Chunks(blob, chunkSize) {
    const step = chunkSize || (3 * 1024 * 1024);
    const size = Number(blob.size) || 0;
    if (!size) return;
    for (let off = 0; off < size; off += step) {
        const part = blob.slice(off, Math.min(off + step, size));
        const buf = await part.arrayBuffer();
        yield bytesToBase64(new Uint8Array(buf));
    }
}

// 分批读取一个 store：每批最多 40 条 / 约 4MB，避免超长聊天记录一次性进内存。
function readStoreBatch(db, storeName, lastKey, maxCount, maxBytes) {
    maxCount = maxCount || 40;
    maxBytes = maxBytes || (4 * 1024 * 1024);
    return new Promise(function (resolve) {
        let tx, req;
        try {
            tx = db.transaction(storeName, 'readonly');
            const store = tx.objectStore(storeName);
            const range = lastKey === undefined ? null : IDBKeyRange.lowerBound(lastKey, true);
            req = store.openCursor(range);
        } catch (e) {
            resolve({ items: [], lastKey: lastKey, done: true });
            return;
        }
        const items = [];
        let bytes = 0;
        let finished = false;
        function finish(done) {
            if (finished) return;
            finished = true;
            resolve({
                items: items,
                lastKey: items.length ? items[items.length - 1].key : lastKey,
                done: done
            });
        }
        req.onsuccess = function (e) {
            if (finished) return;
            const cursor = e.target.result;
            if (!cursor) { finish(true); return; }
            const v = cursor.value;
            let json = null;
            let size = 0;
            if (isBinary(v)) {
                size = Number(v.size || v.byteLength || 0);
                items.push({ key: cursor.key, value: v, json: null, size: size });
            } else {
                try { json = JSON.stringify({ key: cursor.key, value: v }); }
                catch (err) { json = '{"key":null,"value":null}'; }
                size = json.length;
                items.push({ key: cursor.key, value: null, json: json, size: size });
            }
            bytes += size + 64;
            if (items.length >= maxCount || bytes >= maxBytes) { finish(false); return; }
            try { cursor.continue(); } catch (err) { finish(true); }
        };
        req.onerror = function () { finish(true); };
    });
}

// 直接从 IndexedDB 逐条生成备份 JSON，结构与传统 JSON 备份完全一致。
async function* streamBackupJsonChunks(opts, onRecord) {
    opts = opts || {};
    const binary = opts.binary !== false;
    const meta = {
        type: 'full-site-backup',
        version: 1,
        exportedAt: new Date().toISOString(),
        origin: location.origin,
        binary: binary
    };
    yield '{"meta":' + JSON.stringify(meta);
    yield ',"indexedDB":{';
    const dbs = await listDatabases();
    let di = 0;
    for (const info of dbs) {
        const name = info.name;
        const version = info.version;
        let db;
        try { db = await openDatabase(name, version); } catch (e) { continue; }
        const storeNames = Array.from(db.objectStoreNames);
        if (!storeNames.length) { try { db.close(); } catch (e) {} continue; }
        const schema = {};
        for (const storeName of storeNames) {
            try {
                const tx = db.transaction(storeName, 'readonly');
                const st = tx.objectStore(storeName);
                schema[storeName] = {
                    keyPath: st.keyPath === undefined ? null : st.keyPath,
                    autoIncrement: !!st.autoIncrement
                };
            } catch (e) {
                schema[storeName] = { keyPath: null, autoIncrement: false };
            }
        }
        if (di++) yield ',';
        yield JSON.stringify(name) + ':{"version":' + JSON.stringify(version) + ',"schema":' + JSON.stringify(schema) + ',"stores":{';
        let si = 0;
        for (const storeName of storeNames) {
            if (si++) yield ',';
            yield JSON.stringify(storeName) + ':[';
            let lastKey;
            let first = true;
            let done = false;
            while (!done) {
                const batch = await readStoreBatch(db, storeName, lastKey);
                done = !!batch.done;
                for (const it of batch.items) {
                    if (!first) yield ',';
                    first = false;
                    if (it.json != null) {
                        yield it.json;
                    } else if (isBinary(it.value)) {
                        const mime = it.value instanceof Blob ? (it.value.type || '') : '';
                        if (binary) {
                            yield '{"key":' + JSON.stringify(it.key) + ',"__binary":true,"mime":' + JSON.stringify(mime) + ',"data":"';
                            for await (const b64 of blobBase64Chunks(binaryValueToBlob(it.value))) yield b64;
                            yield '"}';
                        } else {
                            yield '{"key":' + JSON.stringify(it.key) + ',"__binarySkipped":true,"mime":' + JSON.stringify(mime) + '}';
                        }
                    }
                    if (typeof onRecord === 'function') onRecord();
                }
                if (batch.done) break;
                lastKey = batch.lastKey;
            }
            yield ']';
        }
        yield '}}';
        try { db.close(); } catch (e) {}
    }
    yield '}';
    yield ',"localStorage":' + JSON.stringify(collectStorage(localStorage));
    try { yield ',"sessionStorage":' + JSON.stringify(collectStorage(sessionStorage)); }
    catch (e) { yield ',"sessionStorage":{}'; }
    yield ',"cacheStorage":{}';
    yield '}';
}

// 原生分块写入的字节缓冲：攒到约 1.5MB 再交给 Java，避免频繁跨桥。
class NativeByteSink {
    constructor() {
        this.buf = [];
        this.len = 0;
        this.offset = 0;
        this.limit = 1536 * 1024;
    }
    write(bytes) {
        if (!bytes || !bytes.length) return;
        this.buf.push(bytes);
        this.len += bytes.length;
        this.offset += bytes.length;
        if (this.len >= this.limit) this.flush();
    }
    writeString(str) {
        if (!str) return;
        this.write(new TextEncoder().encode(String(str)));
    }
    flush() {
        if (!this.len) return;
        let out = new Uint8Array(this.len);
        let p = 0;
        for (const b of this.buf) { out.set(b, p); p += b.length; }
        this.buf = [];
        this.len = 0;
        if (!nativeSaveAppendBase64(bytesToBase64(out))) {
            throw new Error('写入文件失败，可能是存储空间不足');
        }
    }
}

// ================= 原生流式 ZIP（store 模式，不把压缩包放进内存） =================
let __nanoCrcTable = null;
function crc32Update(crc, bytes) {
    if (!__nanoCrcTable) {
        __nanoCrcTable = new Uint32Array(256);
        for (let i = 0; i < 256; i++) {
            let c = i;
            for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
            __nanoCrcTable[i] = c >>> 0;
        }
    }
    let c = (crc ^ 0xFFFFFFFF) >>> 0;
    for (let i = 0; i < bytes.length; i++) {
        c = (__nanoCrcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8)) >>> 0;
    }
    return (c ^ 0xFFFFFFFF) >>> 0;
}
function zipDosTime(d) {
    d = d || new Date();
    const time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() >> 1) & 31);
    const date = (((d.getFullYear() - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
    return { time: time, date: date };
}
function zipPush16(arr, n) { arr.push(n & 255, (n >>> 8) & 255); }
function zipPush32(arr, n) { arr.push(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255); }
class ZipWriter {
    constructor(sink) {
        this.sink = sink;
        this.entries = [];
        const t = zipDosTime();
        this.time = t.time;
        this.date = t.date;
    }
    beginEntry(name) {
        const nameBytes = new TextEncoder().encode(String(name));
        const offset = this.sink.offset;
        const h = [];
        zipPush32(h, 0x04034b50);
        zipPush16(h, 20);
        zipPush16(h, 0x0808); // bit 3 data descriptor + UTF-8 filename
        zipPush16(h, 0);      // STORE
        zipPush16(h, this.time);
        zipPush16(h, this.date);
        zipPush32(h, 0);
        zipPush32(h, 0);
        zipPush32(h, 0);
        zipPush16(h, nameBytes.length);
        zipPush16(h, 0);
        this.sink.write(new Uint8Array(h));
        this.sink.write(nameBytes);
        const self = this;
        const entry = {
            nameBytes: nameBytes,
            offset: offset,
            crc: 0,
            size: 0,
            ended: false,
            write: function (bytes) {
                if (!bytes || !bytes.length) return;
                entry.crc = crc32Update(entry.crc, bytes);
                entry.size += bytes.length;
                self.sink.write(bytes);
            },
            writeString: function (str) {
                if (!str) return;
                entry.write(new TextEncoder().encode(String(str)));
            },
            end: function () {
                if (entry.ended) return;
                entry.ended = true;
                const d = [];
                zipPush32(d, 0x08074b50);
                zipPush32(d, entry.crc >>> 0);
                zipPush32(d, entry.size);
                zipPush32(d, entry.size);
                self.sink.write(new Uint8Array(d));
                self.entries.push({
                    nameBytes: entry.nameBytes,
                    offset: entry.offset,
                    crc: entry.crc >>> 0,
                    size: entry.size,
                    time: self.time,
                    date: self.date
                });
            }
        };
        return entry;
    }
    addFile(name, data) {
        const e = this.beginEntry(name);
        if (data instanceof Uint8Array) e.write(data);
        else e.writeString(String(data == null ? '' : data));
        e.end();
    }
    finish() {
        const cdStart = this.sink.offset;
        for (const e of this.entries) {
            const h = [];
            zipPush32(h, 0x02014b50);
            zipPush16(h, 20);
            zipPush16(h, 20);
            zipPush16(h, 0x0808);
            zipPush16(h, 0);
            zipPush16(h, e.time);
            zipPush16(h, e.date);
            zipPush32(h, e.crc);
            zipPush32(h, e.size);
            zipPush32(h, e.size);
            zipPush16(h, e.nameBytes.length);
            zipPush16(h, 0);
            zipPush16(h, 0);
            zipPush16(h, 0);
            zipPush16(h, 0);
            zipPush32(h, 0);
            zipPush32(h, e.offset);
            this.sink.write(new Uint8Array(h));
            this.sink.write(e.nameBytes);
        }
        const cdSize = this.sink.offset - cdStart;
        const eocd = [];
        zipPush32(eocd, 0x06054b50);
        zipPush16(eocd, 0);
        zipPush16(eocd, 0);
        zipPush16(eocd, this.entries.length);
        zipPush16(eocd, this.entries.length);
        zipPush32(eocd, cdSize);
        zipPush32(eocd, cdStart);
        zipPush16(eocd, 0);
        this.sink.write(new Uint8Array(eocd));
        this.sink.flush();
    }
}
async function writeBlobToZipEntry(entry, blob) {
    const size = Number(blob.size) || 0;
    const step = 3 * 1024 * 1024;
    for (let off = 0; off < size; off += step) {
        const part = blob.slice(off, Math.min(off + step, size));
        const buf = await part.arrayBuffer();
        entry.write(new Uint8Array(buf));
    }
}
async function streamZipToNative(opts, filename, onProgress) {
    opts = opts || {};
    const binary = opts.binary !== false;
    if (!window.NanoApp.beginSave(filename, 'application/zip')) {
        throw new Error('无法创建下载文件，请检查存储权限或剩余空间');
    }
    const sink = new NativeByteSink();
    const zip = new ZipWriter(sink);
    const meta = {
        type: 'full-site-backup',
        version: 1,
        exportedAt: new Date().toISOString(),
        origin: location.origin,
        format: 'zip',
        binary: binary
    };
    try {
        zip.addFile('meta.json', JSON.stringify(meta));
        const dbs = await listDatabases();
        for (const info of dbs) {
            const name = info.name;
            const version = info.version;
            let db;
            try { db = await openDatabase(name, version); } catch (e) { continue; }
            const storeNames = Array.from(db.objectStoreNames);
            if (!storeNames.length) { try { db.close(); } catch (e) {} continue; }
            const schemaOut = {};
            for (const storeName of storeNames) {
                const recordsEntry = zip.beginEntry('indexedDB/' + safeName(name) + '/' + safeName(storeName) + '/records.json');
                recordsEntry.writeString('[');
                let first = true;
                let cursorError = null;
                const binaries = [];
                let binIndex = 0;
                await new Promise(function (resolve) {
                    let tx, req;
                    try {
                        tx = db.transaction(storeName, 'readonly');
                        const store = tx.objectStore(storeName);
                        schemaOut[storeName] = {
                            keyPath: store.keyPath === undefined ? null : store.keyPath,
                            autoIncrement: !!store.autoIncrement
                        };
                        req = store.openCursor();
                    } catch (e) {
                        resolve();
                        return;
                    }
                    function finish() { try { resolve(); } catch (e) {} }
                    req.onsuccess = function (e) {
                        const cursor = e.target.result;
                        if (!cursor) { finish(); return; }
                        try {
                            const keyInfo = encodeKey(cursor.key);
                            const value = cursor.value;
                            if (isBinary(value)) {
                                const mime = value instanceof Blob ? (value.type || '') : '';
                                if (!binary) {
                                    recordsEntry.writeString((first ? '' : ',') + JSON.stringify({ key: keyInfo, __binarySkipped: true, mime: mime }));
                                } else {
                                    const binName = 'bin_' + (binIndex++) + '.bin';
                                    recordsEntry.writeString((first ? '' : ',') + JSON.stringify({ key: keyInfo, __binaryFile: binName, mime: mime }));
                                    binaries.push({ name: binName, blob: binaryValueToBlob(value) });
                                }
                            } else {
                                recordsEntry.writeString((first ? '' : ',') + JSON.stringify({ key: keyInfo, value: value }));
                            }
                            first = false;
                        } catch (err) {
                            cursorError = err;
                            finish();
                            return;
                        }
                        try { cursor.continue(); } catch (err) { finish(); }
                    };
                    req.onerror = function () { finish(); };
                });
                recordsEntry.writeString(']');
                recordsEntry.end();
                if (cursorError) throw cursorError;
                for (const b of binaries) {
                    const be = zip.beginEntry('indexedDB/' + safeName(name) + '/' + safeName(storeName) + '/' + b.name);
                    await writeBlobToZipEntry(be, b.blob);
                    be.end();
                }
                if (typeof onProgress === 'function') onProgress(sink.offset);
            }
            zip.addFile('indexedDB/' + safeName(name) + '/__schema__.json', JSON.stringify(schemaOut));
            zip.addFile('indexedDB/' + safeName(name) + '/__meta__.json', JSON.stringify({ version: version }));
            try { db.close(); } catch (e) {}
        }
        zip.addFile('localStorage.json', JSON.stringify(collectStorage(localStorage)));
        try { zip.addFile('sessionStorage.json', JSON.stringify(collectStorage(sessionStorage))); }
        catch (e) { zip.addFile('sessionStorage.json', '{}'); }
        zip.finish();
    } catch (e) {
        try { zip.finish(); } catch (e2) {}
        try { window.NanoApp.endSave(); } catch (e2) {}
        throw e;
    }
    try { window.NanoApp.endSave(); } catch (e) {}
}

async function jsonStreamToNative(opts, filename, onProgress) {
    if (!window.NanoApp.beginSave(filename, 'application/json')) {
        throw new Error('无法创建下载文件，请检查存储权限或剩余空间');
    }
    const sink = new NativeByteSink();
    let records = 0;
    try {
        for await (const part of streamBackupJsonChunks(opts, function () { records++; })) {
            sink.writeString(part);
            if (typeof onProgress === 'function' && (records % 25 === 0)) onProgress(records, sink.offset);
        }
        sink.flush();
    } catch (e) {
        try { sink.flush(); } catch (e2) {}
        try { window.NanoApp.endSave(); } catch (e2) {}
        throw e;
    }
    try { window.NanoApp.endSave(); } catch (e) {}
}

// 逐段序列化：不再对整份备份对象做一次 JSON.stringify（会同时占用
// 「整份数据 + 整段 JSON 字符串」两份内存，手机很容易直接闪退）。
// 每条记录写入后立刻置空，峰值只多出当前这一条记录。
function* backupJsonChunks(data, onRecord) {
    const js = function (v) {
        const s = JSON.stringify(v);
        return s === undefined ? 'null' : s;
    };
    yield '{"meta":' + js(data.meta || {});
    yield ',"indexedDB":{';
    const dbs = data.indexedDB || {};
    let di = 0;
    const dbNames = Object.keys(dbs);
    for (const dbName of dbNames) {
        const db = dbs[dbName] || {};
        if (di++) yield ',';
        yield js(dbName) + ':{"version":' + js(db.version) + ',"schema":' + js(db.schema || {}) + ',"stores":{';
        const stores = db.stores || {};
        let si = 0;
        const storeNames = Object.keys(stores);
        for (const storeName of storeNames) {
            if (si++) yield ',';
            const arr = stores[storeName] || [];
            yield js(storeName) + ':[';
            for (let i = 0; i < arr.length; i++) {
                if (i) yield ',';
                yield js(arr[i]);
                arr[i] = null;   // 已写入 JSON，立刻释放这条记录（尤其是大图片 / 语音）
                if (typeof onRecord === 'function') onRecord();
            }
            yield ']';
            stores[storeName] = null;
        }
        yield '}}';
        dbs[dbName] = null;
    }
    yield '}';
    const tailKeys = ['localStorage', 'sessionStorage', 'cacheStorage'];
    for (const k of tailKeys) {
        if (data[k] == null) continue;
        const s = js(data[k]);
        data[k] = null;
        yield ',"' + k + '":' + s;
    }
    yield '}';
}

async function jsonDataToBlob(data, onPct) {
    const total = backupRecordCount(data);
    let done = 0;
    const parts = [];
    for (const part of backupJsonChunks(data, function () {
        done++;
        if (typeof onPct === 'function' && (done % 25 === 0 || done === total)) {
            onPct(total ? Math.min(1, done / total) : 0);
        }
    })) {
        parts.push(part);
    }
    return new Blob(parts, { type: 'application/json' });
}

// Android：边序列化边写盘，不生成完整 JSON 字符串 / Blob。
async function jsonDataToNative(data, filename, onPct) {
    if (!window.NanoApp.beginSave(filename, 'application/json')) {
        throw new Error('无法创建下载文件，请检查存储权限或剩余空间');
    }
    const total = backupRecordCount(data);
    let done = 0;
    try {
        for (const part of backupJsonChunks(data, function () {
            done++;
            if (typeof onPct === 'function' && (done % 25 === 0 || done === total)) {
                onPct(total ? Math.min(1, done / total) : 0);
            }
        })) {
            if (!nativeSaveAppendBase64(textToBase64(part))) {
                throw new Error('写入文件失败，可能是存储空间不足');
            }
        }
    } catch (e) {
        try { window.NanoApp.endSave(); } catch (e2) {}
        throw e;
    }
    try { window.NanoApp.endSave(); } catch (e) {}
}

// ================= 浏览器流式保存（File System Access） =================
// 支持 showSaveFilePicker 的浏览器（Chrome / Edge 桌面版）可以边读 IndexedDB
// 边写文件，不再把整份 JSON / ZIP 留在内存里；这样大备份也不会被系统重启。
function canStreamSaveToFile() {
    return typeof window.showSaveFilePicker === 'function' && typeof TextEncoder !== 'undefined';
}
function pickSaveFileHandle(filename, mime, desc) {
    const ext = '.' + (String(filename).split('.').pop() || 'bak');
    return window.showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: desc || 'Nano 备份', accept: { [mime || 'application/octet-stream']: [ext] } }]
    });
}
class FileSystemSink {
    constructor(writable) {
        this.writable = writable;
        this.offset = 0;
        this.chain = Promise.resolve();
        this.failed = null;
    }
    write(bytes) {
        if (!bytes) return this.chain;
        const b = (bytes instanceof Uint8Array) ? bytes : new TextEncoder().encode(String(bytes));
        if (!b.length) return this.chain;
        this.offset += b.length;
        this.chain = this.chain.then(() => {
            if (this.failed) throw this.failed;
            return this.writable.write(b);
        }).catch((e) => {
            this.failed = e;
            throw e;
        });
        return this.chain;
    }
    writeString(str) { return this.write(new TextEncoder().encode(String(str))); }
    flush() { return this.chain; }
    close() { return this.chain.then(() => this.writable.close()); }
    abort(err) {
        try { return this.writable.abort(err); } catch (e) { return Promise.resolve(); }
    }
}
async function writeJsonStreamToSink(sink, opts, onProgress) {
    let records = 0;
    for await (const part of streamBackupJsonChunks(opts, function () { records++; })) {
        await sink.write(part);
        if (typeof onProgress === 'function' && records % 25 === 0) onProgress(records, sink.offset);
    }
    await sink.close();
}
// JSZip 生成流 → 直接写文件；用 pause/resume 做背压，内存里只留当前压缩块。
function generateZipToSink(zip, sink, onPct) {
    return new Promise(function (resolve, reject) {
        let stream;
        try {
            stream = zip.generateInternalStream({
                type: 'uint8array',
                compression: 'DEFLATE',
                compressionOptions: { level: 6 },
                streamFiles: true
            });
        } catch (e) { reject(e); return; }
        let failed = null;
        stream.on('data', function (chunk, meta) {
            if (failed || !chunk || !chunk.length) return;
            stream.pause();
            sink.write(chunk).then(function () {
                if (typeof onPct === 'function' && meta && typeof meta.percent === 'number') onPct(meta.percent / 100);
                if (!failed) stream.resume();
            }).catch(function (err) {
                failed = err || new Error('写入文件失败');
                reject(failed);
            });
        });
        stream.on('error', function (err) {
            if (failed) return;
            failed = err || new Error('ZIP 生成失败');
            reject(failed);
        });
        stream.on('end', function () {
            if (failed) return;
            sink.close().then(resolve).catch(reject);
        });
        try { stream.resume(); } catch (e) { reject(e); }
    });
}

/** 导出为 JSON（binary=false 时跳过图片/语音，做轻量备份） */
async function exportJson(opts) {
    opts = opts || {};
    const binary = opts.binary !== false;
    showProgress(binary ? '正在导出 JSON（含图片/语音）' : '正在导出 JSON（轻量）');
    try {
        setProgress(2, '读取数据库…');
        const name = timestampName('Nano', 'json');
        // 桌面浏览器：直接流式写用户选的文件，不走 collectAllData，也不限制总大小。
        if (!hasNativeChunkSave() && canStreamSaveToFile()) {
            let writable = null;
            try {
                const handle = await pickSaveFileHandle(name, 'application/json', 'Nano JSON 备份');
                writable = await handle.createWritable();
            } catch (e) {
                if (e && e.name === 'AbortError') return;
            }
            if (writable) {
                const sink = new FileSystemSink(writable);
                try {
                    setProgress(10, '流式写入…');
                    await writeJsonStreamToSink(sink, { binary: binary }, function (records, bytes) {
                        setProgress(50, '已写入 ' + records + ' 条 · ' + fmtBytes(bytes));
                    });
                } catch (e) {
                    try { await sink.abort(e); } catch (e2) {}
                    throw e;
                }
                setProgress(100, '完成');
                return;
            }
        }
        if (hasNativeChunkSave()) {
            // APK：从 IndexedDB 逐条读取、逐条写盘，200MB+ 也不会把整库 / 整段 JSON 堆进内存。
            setProgress(30, '流式写入…');
            await jsonStreamToNative({ binary: binary }, name, function (records, bytes) {
                setProgress(50, '已写入 ' + records + ' 条 · ' + fmtBytes(bytes));
            });
        } else {
            if (binary) {
                setProgress(1, '检查数据体积…');
                const bytes = await estimateBinaryBytes().catch(function () { return 0; });
                const limitMb = isIOSDevice() ? 150 : 800;
                if (bytes / 1048576 >= limitMb) {
                    throw new Error('图片 / 语音约 ' + fmtBytes(bytes) +
                        '，浏览器内 JSON 导出需要额外数倍内存，无法在本机安全完成。\n请改用「导出为 ZIP」，或取消勾选「包含图片 / 语音」做轻量备份。');
                }
            }
            const data = await collectAllData({ binary: binary });
            setProgress(40, '整理 JSON…');
            const blob = await jsonDataToBlob(data, function (p) {
                setProgress(40 + p * 55, '序列化 ' + Math.round(p * 100) + '%');
            });
            setProgress(97, '准备保存…');
            await downloadBlob(blob, name);
        }
        setProgress(100, '完成');
    } finally {
        setTimeout(hideProgress, 900);
    }
}

// 用 JSZip 的流式生成器逐块输出，避免最后再生成一整段巨大的二进制。
function generateZipBlob(zip, onPct) {
    return new Promise(function (resolve, reject) {
        let stream;
        try {
            stream = zip.generateInternalStream({
                type: 'uint8array',
                compression: 'DEFLATE',
                compressionOptions: { level: 6 },
                streamFiles: true
            });
        } catch (e) { reject(e); return; }
        const chunks = [];
        stream.on('data', function (chunk, meta) {
            if (chunk && chunk.length) chunks.push(chunk);
            if (typeof onPct === 'function' && meta && typeof meta.percent === 'number') onPct(meta.percent / 100);
        });
        stream.on('error', function (err) { reject(err); });
        stream.on('end', function () { resolve(new Blob(chunks, { type: 'application/zip' })); });
        try { stream.resume(); } catch (e) { reject(e); }
    });
}

// Android：ZIP 流每生成一块就交给原生写盘，不在 JS 里累计完整压缩包。
function generateZipToNative(zip, filename, onPct) {
    return new Promise(function (resolve, reject) {
        if (!window.NanoApp.beginSave(filename, 'application/zip')) {
            reject(new Error('无法创建下载文件，请检查存储权限或剩余空间'));
            return;
        }
        let stream;
        let failed = null;
        try {
            stream = zip.generateInternalStream({
                type: 'uint8array',
                compression: 'DEFLATE',
                compressionOptions: { level: 6 },
                streamFiles: true
            });
        } catch (e) {
            try { window.NanoApp.endSave(); } catch (e2) {}
            reject(e);
            return;
        }
        stream.on('data', function (chunk, meta) {
            if (failed || !chunk || !chunk.length) return;
            if (!nativeSaveAppendBase64(bytesToBase64(chunk))) failed = new Error('写入文件失败，可能是存储空间不足');
            if (typeof onPct === 'function' && meta && typeof meta.percent === 'number') onPct(meta.percent / 100);
        });
        stream.on('error', function (err) {
            failed = err || new Error('ZIP 生成失败');
        });
        stream.on('end', function () {
            try { window.NanoApp.endSave(); } catch (e) {}
            if (failed) reject(failed);
            else resolve();
        });
        try { stream.resume(); } catch (e) {
            try { window.NanoApp.endSave(); } catch (e2) {}
            reject(e);
        }
    });
}

/** 导出为 ZIP（binary=false 时跳过图片/语音） */
async function exportZip(opts) {
    opts = opts || {};
    const binary = opts.binary !== false;
    showProgress(binary ? '正在导出 ZIP（含图片/语音）' : '正在导出 ZIP（轻量）');
    let fsSink = null;
    try {
        const zipName = timestampName('Nano', 'zip');
        // 桌面浏览器：先选好文件，边压缩边写盘；不在内存里保留完整 ZIP。
        if (!hasNativeChunkSave() && canStreamSaveToFile()) {
            try {
                const handle = await pickSaveFileHandle(zipName, 'application/zip', 'Nano ZIP 备份');
                fsSink = new FileSystemSink(await handle.createWritable());
            } catch (e) {
                if (e && e.name === 'AbortError') return;
            }
        }
        if (hasNativeChunkSave()) {
            // APK：自己写 ZIP 流，逐条读 IndexedDB、逐条写盘；
            // 不再把 JSZip 对象和整个压缩包留在内存里。
            setProgress(30, '流式打包…');
            await streamZipToNative({ binary: binary }, zipName, function (bytes) {
                setProgress(50, '已写入 ' + fmtBytes(bytes));
            });
            setProgress(100, '完成');
            return;
        }
        setProgress(1, '加载压缩组件…');
        await ensureJSZip();

        const zip = new JSZip();
        const meta = {
            type: 'full-site-backup',
            version: 1,
            exportedAt: new Date().toISOString(),
            origin: location.origin,
            format: 'zip',
            binary: binary
        };

        // ---------- IndexedDB ----------
        const idbRoot = zip.folder('indexedDB');
        const dbs = await listDatabases();

        for (const { name, version } of dbs) {
            let db;
            try {
                db = await openDatabase(name, version);
            } catch {
                continue;
            }
            const storeNames = Array.from(db.objectStoreNames);
            if (storeNames.length === 0) { db.close(); continue; }

            const dbFolder = idbRoot.folder(safeName(name));
            dbFolder.file('__meta__.json', JSON.stringify({ version }));

            // schema（keyPath / autoIncrement），导入时按原样重建 store
            const schemaOut = {};

            // 每个 store 单独一个只读事务；用 cursor 逐条写入 ZIP，
            // 不再先把整个 store 读进内存（大聊天记录 / 图片库会直接爆内存）。
            for (const storeName of storeNames) {
                const storeFolder = dbFolder.folder(safeName(storeName));
                const metaRecords = [];
                let binIndex = 0;
                try {
                    const tx = db.transaction(storeName, 'readonly');
                    const store = tx.objectStore(storeName);
                    schemaOut[storeName] = {
                        keyPath: store.keyPath === undefined ? null : store.keyPath,
                        autoIncrement: !!store.autoIncrement
                    };
                    await new Promise(function (resolve) {
                        let req;
                        try { req = store.openCursor(); } catch (e) { resolve(); return; }
                        req.onsuccess = function (e) {
                            const cursor = e.target.result;
                            if (!cursor) { resolve(); return; }
                            try {
                                const keyInfo = encodeKey(cursor.key);
                                const value = cursor.value;
                                if (isBinary(value)) {
                                    const mime = value instanceof Blob ? value.type : '';
                                    if (!binary) {
                                        metaRecords.push({ key: keyInfo, __binarySkipped: true, mime: mime });
                                    } else {
                                        const binName = `bin_${binIndex++}.bin`;
                                        let blob;
                                        if (value instanceof Blob) blob = value;
                                        else if (value instanceof ArrayBuffer) blob = new Blob([value]);
                                        else if (ArrayBuffer.isView(value)) {
                                            blob = new Blob([value.buffer.slice(
                                                value.byteOffset,
                                                value.byteOffset + value.byteLength
                                            )]);
                                        }
                                        // 图片 / 音频 / 视频本身已经压缩过，再 DEFLATE 又慢又占内存，直接存储。
                                        storeFolder.file(binName, blob, { compression: 'STORE' });
                                        metaRecords.push({ key: keyInfo, __binaryFile: binName, mime: mime });
                                    }
                                } else {
                                    metaRecords.push({ key: keyInfo, value: value });
                                }
                            } catch (err) { console.warn('读取记录失败:', name, storeName, err); }
                            try { cursor.continue(); } catch (err) { resolve(); }
                        };
                        req.onerror = function () { resolve(); };
                    });
                } catch (e) {
                    console.warn('读取 store 失败:', name, storeName, e);
                }
                storeFolder.file('records.json', JSON.stringify(metaRecords));
                metaRecords.length = 0;
            }
            dbFolder.file('__schema__.json', JSON.stringify(schemaOut));
            db.close();
        }

        // ---------- localStorage / sessionStorage ----------
        zip.file('localStorage.json', JSON.stringify(collectStorage(localStorage)));
        zip.file('sessionStorage.json', JSON.stringify(collectStorage(sessionStorage)));

        // ---------- CacheStorage ----------
        // 跳过 Service Worker 缓存（可再生资源），让备份更小、导出/导入更快

        zip.file('meta.json', JSON.stringify(meta));

        setProgress(30, '打包 ZIP…');
        if (fsSink) {
            await generateZipToSink(zip, fsSink, function (p) {
                setProgress(30 + p * 65, '压缩 ' + Math.round(p * 100) + '%');
            });
        } else {
            const blob = await generateZipBlob(zip, function (p) {
                setProgress(30 + p * 65, '压缩 ' + Math.round(p * 100) + '%');
            });
            setProgress(97, '准备保存…');
            await downloadBlob(blob, zipName);
        }
        setProgress(100, '完成');
    } catch (e) {
        if (fsSink) {
            try { await fsSink.abort(e); } catch (e2) {}
        }
        throw e;
    } finally {
        setTimeout(hideProgress, 900);
    }
}

function collectStorage(storage) {
    const out = {};
    try {
        for (let i = 0; i < storage.length; i++) {
            const k = storage.key(i);
            if (storage === localStorage && NANO_SECRET_LOCAL_KEYS[k]) continue;
            out[k] = storage.getItem(k);
        }
    } catch {}
    return out;
}

function safeName(s) {
    return String(s).replace(/[\\/:*?"<>|]/g, '_');
}

/** 把 IDB 的 key 编码成可 JSON 化的对象 */
function encodeKey(key) {
    if (key instanceof Date) return { __type: 'Date', value: key.toISOString() };
    if (key instanceof ArrayBuffer) return { __type: 'ArrayBuffer', value: Array.from(new Uint8Array(key)) };
    if (ArrayBuffer.isView(key)) return { __type: 'TypedArray', value: Array.from(key) };
    if (Array.isArray(key)) return { __type: 'Array', value: key.map(encodeKey) };
    if (key && typeof key === 'object') return { __type: 'Object', value: JSON.parse(JSON.stringify(key)) };
    return { __type: 'Primitive', value: key };
}

function decodeKey(info) {
    if (!info || typeof info !== 'object') return info;
    switch (info.__type) {
        case 'Date': return new Date(info.value);
        case 'ArrayBuffer': return new Uint8Array(info.value).buffer;
        case 'TypedArray': return new Uint8Array(info.value);
        case 'Array': return info.value.map(decodeKey);
        case 'Object': return info.value;
        case 'Primitive': return info.value;
        default: return info;
    }
}

// ================= 导入 =================

/** 清空全站数据（只清 localStorage / sessionStorage）。
 *  不再删除 IndexedDB：删除会因其它页面/iframe 的旧连接触发 blocked → 导入卡死。
 *  IndexedDB 改为“逐 store 清空后写入”，效果等价且不会被 blocked。 */
async function clearAllData(dbNames) {
    // localStorage
    try { localStorage.clear(); } catch {}
    // sessionStorage
    try { sessionStorage.clear(); } catch {}
    // CacheStorage / IndexedDB：不动（见上）
}

/** 从 JSON 对象还原 */
async function importFromJson(data, onProgress) {
    if (!data || typeof data !== 'object') throw new Error('不是有效的备份文件');
    // 兼容旧版备份：只要有 indexedDB / localStorage / sessionStorage 就认，不强制 meta.type
    const isBackup = !!data.indexedDB || !!data.localStorage || !!data.sessionStorage || (data.meta && data.meta.type === 'full-site-backup');
    if (!isBackup) throw new Error('不是有效的全站备份文件');
    const _prog = (t, p) => { if (typeof onProgress === 'function') onProgress(t, p); };
    // 统计总记录数，用于进度条
    let totalRec = 0;
    if (data.indexedDB) {
        for (const dbName of Object.keys(data.indexedDB)) {
            const stores = (data.indexedDB[dbName] && data.indexedDB[dbName].stores) || {};
            for (const s of Object.keys(stores)) totalRec += (stores[s] || []).length;
        }
    }
    let doneRec = 0;
    const reportRec = (extra) => _prog(extra || ('写入数据 ' + doneRec + '/' + totalRec), 5 + (totalRec ? (doneRec / totalRec) * 88 : 40));

    _prog('准备导入…', 2);

    // ---------- IndexedDB ----------
    if (data.indexedDB) {
        for (const dbName of Object.keys(data.indexedDB)) {
            const dbInfo = data.indexedDB[dbName];
            const stores = dbInfo.stores || {};
            const storeNames = Object.keys(stores);
            const schemaIn = dbInfo.schema || {};

            // 依据备份里的 schema 重建；旧备份没有 schema 时按记录推断 keyPath
            const schema = {};
            for (const storeName of storeNames) {
                const sc = schemaIn[storeName];
                if (sc && (sc.keyPath !== undefined || sc.autoIncrement)) {
                    schema[storeName] = {
                        keyPath: sc.keyPath === undefined ? null : sc.keyPath,
                        autoIncrement: !!sc.autoIncrement
                    };
                } else {
                    schema[storeName] = {
                        keyPath: inferKeyPathFromRecords(stores[storeName]),
                        autoIncrement: false
                    };
                }
            }

            const db = await openDatabaseWithSchema(dbName, dbInfo.version, schema);
            if (!db) continue;

            const existingStores = Array.from(db.objectStoreNames);
            const usableStores = storeNames.filter((s) => existingStores.includes(s));
            if (usableStores.length === 0) { db.close(); continue; }

            // 每个 store 一个事务，事务内绝不 await（避免 “The transaction finished.”）
            for (const storeName of usableStores) {
                const records = stores[storeName] || [];
                const outOfLine = !schema[storeName].keyPath;
                try {
                    const tx = db.transaction(storeName, 'readwrite');
                    const store = tx.objectStore(storeName);
                    store.clear();   // 先清空再写入（覆盖），避免删库导致 blocked
                    for (const rec of records) {
                        let value;
                        if (rec.__binary) {
                            value = new Blob([base64ToArrayBuffer(rec.data)], { type: rec.mime || '' });
                        } else if (rec.__binarySkipped) {
                            continue;
                        } else {
                            value = rec.value;
                        }
                        try {
                            if (outOfLine) {
                                const key = decodeKey(rec.key);
                                if (key === undefined || key === null) store.put(value);
                                else store.put(value, key);
                            } else {
                                store.put(value);
                            }
                        } catch (e) {
                            console.warn('写入记录失败', dbName, storeName, e);
                        }
                        doneRec++;
                        if (doneRec % 40 === 0) reportRec();
                    }
                    await txDone(tx);
                } catch (e) {
                    console.warn('写入 store 失败', dbName, storeName, e);
                }
            }
            db.close();
        }
    }

    // ---------- localStorage ----------
    _prog('写入本地存储…', 94);
    try { localStorage.clear(); } catch (e) {}
    if (data.localStorage) {
        for (const k of Object.keys(data.localStorage)) {
            try { localStorage.setItem(k, data.localStorage[k]); } catch {}
        }
    }

    // ---------- sessionStorage ----------
    try { sessionStorage.clear(); } catch (e) {}
    if (data.sessionStorage) {
        for (const k of Object.keys(data.sessionStorage)) {
            try { sessionStorage.setItem(k, data.sessionStorage[k]); } catch {}
        }
    }

    // ---------- CacheStorage ----------
    // 忽略备份里的 Service Worker 缓存（可再生），导入更快、也不清掉当前缓存

    _prog('整理数据…', 98);
    notifyRestore();
}

/** 旧备份没有 schema 时：从记录里推断 keyPath（值里与 key 相等的字段） */
function inferKeyPathFromRecords(records) {
    for (const rec of records || []) {
        if (!rec || rec.__binary || rec.__binarySkipped) continue;
        const v = rec.value;
        const k = decodeKey(rec.key);
        if (v && typeof v === 'object' && k !== undefined && k !== null) {
            for (const prop in v) {
                if (v[prop] === k) return prop;
            }
        }
    }
    return null;
}

/** 打开数据库并确保 schema 存在（schema: { storeName: { keyPath, autoIncrement } }）
 *  不降级已存在的库：始终按“当前/新建”版本打开，缺少的 store 通过升版本补建，
 *  这样导入旧备份（版本更低）或旧库缺表都不会失败。 */
function openDatabaseWithSchema(name, version, schema) {
    return new Promise((resolve) => {
        const doOpen = (ver) => {
            let req;
            try { req = indexedDB.open(name, ver); } catch (e) { resolve(null); return; }
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                for (const storeName of Object.keys(schema || {})) {
                    if (!db.objectStoreNames.contains(storeName)) {
                        const sc = schema[storeName] || {};
                        const opts = {};
                        if (sc.keyPath !== undefined && sc.keyPath !== null) opts.keyPath = sc.keyPath;
                        if (sc.autoIncrement) opts.autoIncrement = true;
                        db.createObjectStore(storeName, opts);
                    }
                }
            };
            req.onsuccess = () => {
                const db = req.result;
                const missing = Object.keys(schema || {}).some((s) => !db.objectStoreNames.contains(s));
                if (missing) {
                    const nv = db.version + 1;
                    try { db.close(); } catch (e) {}
                    doOpen(nv);   // 升版本补建缺失的 store
                } else {
                    resolve(db);
                }
            };
            req.onerror = () => resolve(null);
            // 旧连接未释放触发 blocked 时不要卡死：关闭自身并直接放行（跳过该库，其它库继续导）
            req.onblocked = () => { try { if (req.result) req.result.close(); } catch (e) {} resolve(null); };
        };
        // 用不指定版本打开（当前版本，或新建），彻底避免 VersionError
        doOpen();
    });
}

/** 从 ZIP 还原 */
async function importFromZip(file, onProgress) {
    await ensureJSZip();
    const _prog = (t, p) => { if (typeof onProgress === 'function') onProgress(t, p); };
    _prog('解压中…', 3);
    // 解压加超时，避免大文件/内存不足时“一直转”
    const zip = await Promise.race([
        JSZip.loadAsync(file),
        new Promise((_, rej) => setTimeout(() => rej(new Error('解压超时：文件可能过大或内存不足，建议改用 JSON 备份，或换个浏览器再试')), 90000))
    ]);

    // ---------- 解析 meta（兼容旧版备份：没有 meta.json 也照导）----------
    let meta = null;
    const metaFile = zip.file('meta.json') || zip.file('meta.js');
    if (metaFile) {
        try { meta = JSON.parse(await metaFile.async('string')); } catch (e) {}
    }
    const hasIdb = !!zip.folder('indexedDB');
    const hasLs = !!zip.file('localStorage.json');
    if (!meta && !hasIdb && !hasLs) throw new Error('ZIP 不是有效的备份文件（缺少 meta.json / indexedDB / localStorage）');
    if (meta && meta.type && meta.type !== 'full-site-backup') throw new Error('不是有效的全站备份文件');

    // ---------- IndexedDB ----------
    const idbFolder = zip.folder('indexedDB');
    if (idbFolder) {
        const dbNames = new Set();
        idbFolder.forEach((path, entry) => {
            if (entry.dir) {
                const seg = path.split('/').filter(Boolean);
                if (seg.length >= 1) dbNames.add(seg[0]);
            }
        });
        const dbNameArr = Array.from(dbNames);
        // 不再删库：逐 store 清空写入（避免其它 iframe 旧连接导致 blocked 卡死）
        let _dbi = 0;

        for (const dbName of dbNameArr) {
            if (typeof onProgress === 'function') onProgress('导入数据库 ' + (++_dbi) + '/' + dbNameArr.length + '…', 5 + (_dbi / dbNameArr.length) * 88);
            const dbFolder = idbFolder.folder(dbName);
            const dbMetaFile = dbFolder.file('__meta__.json');
            let version;
            if (dbMetaFile) {
                try {
                    const m = JSON.parse(await dbMetaFile.async('string'));
                    version = m.version;
                } catch {}
            }
            let schemaIn = {};
            const schemaFile = dbFolder.file('__schema__.json');
            if (schemaFile) {
                try { schemaIn = JSON.parse(await schemaFile.async('string')) || {}; } catch {}
            }

            // 收集 stores
            const storeNames = new Set();
            dbFolder.forEach((path, entry) => {
                if (entry.dir) {
                    const seg = path.split('/').filter(Boolean);
                    if (seg.length >= 1) storeNames.add(seg[0]);
                }
            });
            const storeList = Array.from(storeNames);
            if (storeList.length === 0) continue;

            // 第一步：先把所有记录（含二进制）读进内存，期间不持有事务
            const payload = {}; // storeName -> [{ key, value }]
            for (const storeName of storeList) {
                const storeFolder = dbFolder.folder(storeName);
                const recordsFile = storeFolder.file('records.json');
                if (!recordsFile) continue;

                const records = JSON.parse(await recordsFile.async('string'));
                const arr = [];
                for (const rec of records) {
                    const key = decodeKey(rec.key);
                    let value;
                    if (rec.__binaryFile) {
                        const binFile = storeFolder.file(rec.__binaryFile);
                        if (!binFile) continue;
                        const ab = await binFile.async('arraybuffer');
                        value = new Blob([ab], { type: rec.mime || '' });
                    } else if (rec.__binarySkipped) {
                        continue;
                    } else {
                        value = rec.value;
                    }
                    arr.push({ key, value });
                }
                payload[storeName] = arr;
            }

            // 依据 schema（旧备份按记录推断）创建库
            const schema = {};
            for (const s of storeList) {
                const sc = schemaIn[s];
                if (sc && (sc.keyPath !== undefined || sc.autoIncrement)) {
                    schema[s] = {
                        keyPath: sc.keyPath === undefined ? null : sc.keyPath,
                        autoIncrement: !!sc.autoIncrement
                    };
                } else {
                    schema[s] = { keyPath: inferKeyPathFromRecords(payload[s]), autoIncrement: false };
                }
            }

            const db = await openDatabaseWithSchema(dbName, version, schema);
            if (!db) continue;

            const existing = Array.from(db.objectStoreNames);
            const usable = storeList.filter((s) => existing.includes(s) && payload[s]);
            if (usable.length === 0) { db.close(); continue; }

            // 第二步：每个 store 一个事务，事务内绝不 await
            for (const storeName of usable) {
                const outOfLine = !schema[storeName].keyPath;
                try {
                    const tx = db.transaction(storeName, 'readwrite');
                    const store = tx.objectStore(storeName);
                    store.clear();   // 先清空再写入：等价于覆盖，且不需要删库（避免 blocked 卡死）
                    for (const item of payload[storeName]) {
                        try {
                            if (outOfLine) {
                                if (item.key === undefined || item.key === null) store.put(item.value);
                                else store.put(item.value, item.key);
                            } else {
                                store.put(item.value);
                            }
                        } catch (e) {
                            console.warn('写入失败', dbName, storeName, e);
                        }
                    }
                    await txDone(tx);
                } catch (e) {
                    console.warn('写入 store 失败', dbName, storeName, e);
                }
            }
            db.close();
        }
    }

    // ---------- localStorage ----------
    _prog('写入本地存储…', 94);
    try { localStorage.clear(); } catch (e) {}
    const lsFile = zip.file('localStorage.json');
    if (lsFile) {
        const obj = JSON.parse(await lsFile.async('string'));
        for (const k of Object.keys(obj)) {
            try { localStorage.setItem(k, obj[k]); } catch {}
        }
    }

    // ---------- sessionStorage ----------
    try { sessionStorage.clear(); } catch (e) {}
    const ssFile = zip.file('sessionStorage.json');
    if (ssFile) {
        const obj = JSON.parse(await ssFile.async('string'));
        for (const k of Object.keys(obj)) {
            try { sessionStorage.setItem(k, obj[k]); } catch {}
        }
    }

    // ---------- CacheStorage ----------
    // 忽略备份里的 Service Worker 缓存（可再生的静态资源），导入更快、也不会清掉当前缓存

    if (typeof onProgress === 'function') onProgress('整理数据…');
    notifyRestore();
}

// ================= 页面交互 =================

function goBack() {
    // 在 iframe 中：关闭全屏遮罩（回到 more 页面）
    try {
        if (window.parent && window.parent !== window) {
            window.parent.postMessage({ type: 'closeFullscreen' }, '*');
            return;
        }
    } catch (e) {}
    window.location.href = 'home.html';
}

function refreshPage(btn) {
    const icon = document.getElementById('refresh-icon');
    if (!icon || icon.classList.contains('spin')) return;
    icon.classList.add('spin');
    setTimeout(() => icon.classList.remove('spin'), 800);
}

// 弹窗
const alertOverlay = $('iosAlert');
const alertTitle = $('alertTitle');
const alertMessage = $('alertMessage');
const alertConfirmBtn = $('alertConfirmBtn');
const alertBinaryOption = $('alertBinaryOption');
const alertIncludeBinary = $('alertIncludeBinary');
let currentAction = null;
let pendingFile = null;
let __alertSeq = 0;

function isExportAction(a) { return a === 'exportJson' || a === 'exportZip'; }

// 对话框里的体积提示用浏览器自带的快速估算（不会逐条读数据库），
// 真正导出前的精确检查放在 exportJson 里。避免一打开对话框就把大库读一遍。
function estimateQuickBytes() {
    try {
        if (navigator.storage && navigator.storage.estimate) {
            return navigator.storage.estimate()
                .then(function (e) { return Number(e && e.usage) || 0; })
                .catch(function () { return 0; });
        }
    } catch (e) {}
    return Promise.resolve(0);
}

function openAlert(actionType, extra = null) {
    currentAction = actionType;
    const seq = ++__alertSeq;
    alertConfirmBtn.classList.remove('danger');
    if (alertBinaryOption) alertBinaryOption.classList.toggle('show', isExportAction(actionType));

    const askBinary = function (title, baseText) {
        alertTitle.textContent = title;
        alertMessage.textContent = baseText;
        let pref = true;
        try { pref = localStorage.getItem('nano_backup_include_binary') !== '0'; } catch (e) {}
        if (alertIncludeBinary) alertIncludeBinary.checked = pref;
        // 快速预检本机数据体积：太大时默认切到轻量，避免手机内存不足导致失败。
        estimateQuickBytes().then(function (bytes) {
            if (seq !== __alertSeq || currentAction !== actionType) return;
            if (!bytes) return;
            const limitMb = isIOSDevice() ? 200 : 1000;
            const big = bytes / 1048576 >= limitMb;
            if (big) {
                if (alertIncludeBinary) alertIncludeBinary.checked = false;
                alertMessage.textContent = '本机数据约 ' + fmtBytes(bytes) +
                    '（含缓存）。\n数据量偏大，完整导出很容易因内存不足失败；已默认改为「轻量备份」（不含图片 / 语音）。\n仍要完整导出可勾选下面的选项，或改用云端备份（流式上传，更适合大数据）。';
            } else {
                alertMessage.textContent = '本机数据约 ' + fmtBytes(bytes) +
                    '（含缓存）。\n取消勾选可只导出文字数据（更快、更稳）。';
            }
        }).catch(function () {});
    };

    if (actionType === 'exportJson') {
        askBinary('导出为 JSON', '将打包全站数据。是否继续？');
    } else if (actionType === 'exportZip') {
        askBinary('导出为 ZIP', '将打包全站数据，二进制单独存放。是否继续？');
    } else if (actionType === 'importConfirm') {
        alertTitle.textContent = '导入并覆盖';
        alertMessage.textContent = `即将导入「${extra}」。\n警告：当前所有数据将被清空并覆盖，且不可恢复！`;
        alertConfirmBtn.classList.add('danger');
    }

    alertOverlay.classList.add('active');
}

function closeAlert() {
    alertOverlay.classList.remove('active');
    currentAction = null;
}

async function executeAction() {
    const action = currentAction;
    const includeBinary = alertIncludeBinary ? !!alertIncludeBinary.checked : true;
    if (isExportAction(action)) {
        try { localStorage.setItem('nano_backup_include_binary', includeBinary ? '1' : '0'); } catch (e) {}
    }
    closeAlert();

    try {
        if (action === 'exportJson') {
            await withLoading('btnExportJson', '导出中', function () { return exportJson({ binary: includeBinary }); });
        } else if (action === 'exportZip') {
            await withLoading('btnExportZip', '导出中', function () { return exportZip({ binary: includeBinary }); });
        } else if (action === 'importConfirm' && pendingFile) {
            showProgress('正在导入备份');
            try {
                await withLoading('btnImport', '导入中', async () => {
                    const name = pendingFile.name.toLowerCase();
                    const onP = (t, pct) => { setProgress(pct, t); setLoadingText('btnImport', t); };
                    if (name.endsWith('.zip')) {
                        setProgress(2, '读取 ZIP…');
                        try {
                            await importFromZip(pendingFile, onP);
                        } catch (ze) {
                            // 有些“备份”其实是 JSON 但被命名成 .zip；或旧版 zip 结构不同 → 回退按文本导入
                            setProgress(18, '按备份文件重试…');
                            const text = await readFileText(pendingFile, (p) => setProgress(18 + p * 0.2, '读取文件 ' + Math.round(p) + '%'));
                            let data;
                            try { data = JSON.parse(text); } catch (e) { throw ze; }
                            await importFromJson(data, onP);
                        }
                    } else {
                        setProgress(1, '读取文件…');
                        const text = await readFileText(pendingFile, (p) => setProgress(p * 0.35, '读取文件 ' + Math.round(p) + '%'));
                        setProgress(38, '解析 JSON…');
                        let data;
                        try { data = JSON.parse(text); }
                        catch (pe) { throw new Error('JSON 解析失败：文件可能损坏或过大（可改用 ZIP 备份）'); }
                        await importFromJson(data, onP);
                    }
                    setProgress(100, '完成');
                });
            } finally {
                setTimeout(hideProgress, 700);
            }
        }
        pendingFile = null;
        try { fileInput.value = ''; } catch (e) {}
    } catch (e) {
        pendingFile = null;
        try { fileInput.value = ''; } catch (e2) {}
        const msg = String((e && e.message) || e || '');
        const memoryLike = /memory|内存|allocation|Invalid string|length|quota|out of/i.test(msg);
        if (isExportAction(action) && includeBinary && memoryLike) {
            const goLite = confirm('完整导出失败：' + msg + '\n\n原因多半是图片 / 语音太多、内存不够。\n是否改为「轻量备份」（不含图片 / 语音）再试一次？');
            if (goLite) {
                try {
                    if (action === 'exportJson') {
                        await withLoading('btnExportJson', '导出中', function () { return exportJson({ binary: false }); });
                    } else {
                        await withLoading('btnExportZip', '导出中', function () { return exportZip({ binary: false }); });
                    }
                } catch (e3) {
                    setTimeout(() => alert('轻量导出也失败：' + ((e3 && e3.message) || e3)), 100);
                }
                return;
            }
            return;
        }
        setTimeout(() => alert('操作失败：' + msg), 100);
    }
}

function setLoadingText(btnId, text) {
    const btn = $(btnId);
    if (!btn) return;
    const status = btn.querySelector('.item-text-status');
    if (status) status.textContent = text;
}

async function withLoading(btnId, loadingText, task) {
    const btn = $(btnId);
    if (!btn) return task();
    const status = btn.querySelector('.item-text-status');
    const original = status ? status.textContent : '';
    btn.classList.add('loading');
    if (status) status.textContent = loadingText;
    try {
        await task();
        if (status) status.textContent = '完成';
        setTimeout(() => {
            if (status) status.textContent = original;
            btn.classList.remove('loading');
        }, 1200);
    } catch (e) {
        btn.classList.remove('loading');
        if (status) status.textContent = original;
        throw e;
    }
}

// 文件选择
const fileInput = $('fileInput');

function triggerFileInput() {
    fileInput.accept = '.json,.zip';
    fileInput.click();
}

function handleFileSelect(event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    let file = files[0];
    if (files.length > 1) {
        // 分卷导入：把 part001、part002… 按文件名顺序拼接回一个完整备份。
        if (!files.every(function (f) { return /\.part\d+of\d+/i.test(f.name || ''); })) {
            alert('请选择同一个备份的全部分卷（文件名应包含 part001of…）；不要只选单个分卷。');
            return;
        }
        const sorted = files.slice().sort(function (a, b) {
            return String(a.name).localeCompare(String(b.name), undefined, { numeric: true });
        });
        const firstName = String(sorted[0].name || 'backup');
        const mergedName = firstName.replace(/\.part\d+of\d+(\.[^.]+)$/i, '$1');
        const type = sorted[0].type || (/\.zip$/i.test(firstName) ? 'application/zip' : 'application/json');
        try {
            file = new File(sorted, mergedName, { type: type });
        } catch (e) {
            file = new Blob(sorted, { type: type });
            try { file.name = mergedName; } catch (e2) {}
        }
    }
    pendingFile = file;
    openAlert('importConfirm', files.length > 1 ? (files.length + ' 个分卷') : file.name);
    // 注意：这里不要清空 event.target.value。
    // iOS 上清空后 File 句柄会失效，后续 JSZip.loadAsync / file.text() 会一直挂起（一直转）。
    // 统一在导入结束后（executeAction）再清空。
}

// ================= 单个角色 导出 / 导入 =================
const CHAR_BACKUP_TYPE = 'nano-single-char-backup';

// 线下聊天（offline.html）按 chatId 存在 MeetSettingsDB，另有一批 offline_* 的 localStorage 状态。
// 这些 key 不包含角色名，所以以前单角色备份只导出了线上记录，导入后线下楼层全空。
function offlineStorageKeysForChat(chatId) {
    const cid = String(chatId || '');
    if (!cid) return [];
    const out = [];
    const exact = [
        'offline_scene_' + cid,
        'offline_theaters_' + cid,
        'offline_stories_' + cid,
        'nano_offline_last_position_' + cid,
        'nano_offline_restore_latest_' + cid,
        'nano_offline_invited_' + cid,
        'nano_chat_mode_' + cid,
        'nano_recent_offline_' + cid,
        'nano_last_ai_' + cid,
        'nano_recent_text_' + cid,
        'nano_last_preview_' + cid
    ];
    const prefixes = [
        'nano_offline_exited_' + cid + '_',
        'offline_reply_pending_v1_' + cid + '_',
        'offline_mem_count_' + cid
    ];
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k) continue;
            if (exact.indexOf(k) !== -1) { out.push(k); continue; }
            for (let j = 0; j < prefixes.length; j++) {
                const p = prefixes[j];
                if (k === p || k.indexOf(p + '_') === 0) { out.push(k); break; }
            }
        }
    } catch (e) {}
    return out;
}

// 线下消息的时间戳：新消息 id 以毫秒时间戳开头（offline.js 的 `Date.now()-随机串`），
// 旧记录可能只有 ts 字段。统一取一个可比较的数字，用来找「最后聊到哪一份存档」。
function offlineMsgTsValue(m) {
    const head = parseInt(String((m && m.id) || '').split('-')[0], 10);
    if (head > 1000000000000) return head;
    const ts = Number(m && (m.ts || m.time)) || 0;
    return ts > 0 ? ts : 0;
}

// 按 chatId 找出每种会话「最后一条消息」所在的场景（story / theater / story:<sid>）。
// 单角色备份会用它恢复 offline_scene，导入后打开线下直接落到最新的聊天位置。
function latestOfflineSceneByChat(rows) {
    const map = {};
    (rows || []).forEach((r) => {
        const v = (r && r.value) || {};
        const cid = String(v.chatId || '');
        if (!cid) return;
        const ts = offlineMsgTsValue(v);
        const scene = String(v.scene || 'story');
        if (!map[cid] || ts >= map[cid].ts) map[cid] = { scene: scene, ts: ts };
    });
    return map;
}

function charLocalStorageKeys(charId) {
    const out = [];
    const cid = String(charId || '');
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k) continue;
            if (
                k === 'chat_messages_' + cid ||
                k === 'chat_reply_pending_' + cid ||
                k === 'chat_req_' + cid ||
                k === 'chat_cleared_' + cid ||
                k === 'nano_moment_img_round_' + cid ||
                k === 'voice_call_seconds_' + cid
            ) { out.push(k); continue; }
            if (k.indexOf('chat_setting_') === 0 && k.slice(-(cid.length + 1)) === '_' + cid) out.push(k);
        }
    } catch (e) {}
    // 兜底：所有 key 里带角色 id 的本地状态（查手机摘要、钱包、最近签名等）也一起带走
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.indexOf(cid) !== -1 && out.indexOf(k) === -1) out.push(k);
        }
    } catch (e) {}
    offlineStorageKeysForChat(cid).forEach((k) => { if (out.indexOf(k) === -1) out.push(k); });
    return out;
}

// 群聊数据：群资料/消息/设置都存在 group_* / nano_groups_* 的 key 里。
// 单角色备份时只带走「包含这个角色」的群，避免把其它角色的群一起覆盖。
const GROUP_KEY_PREFIXES = [
    'group_data_', 'group_msgs_', 'group_settings_', 'group_bg_', 'group_req_',
    'nano_group_member_state_', 'nano_recent_text_', 'nano_recent_group_'
];

function groupIdFromStorageKey(key) {
    const k = String(key || '');
    for (let i = 0; i < GROUP_KEY_PREFIXES.length; i++) {
        const p = GROUP_KEY_PREFIXES[i];
        if (k.indexOf(p) !== 0) continue;
        let rest = k.slice(p.length);
        const cut = rest.indexOf('__u__');
        if (cut >= 0) rest = rest.slice(0, cut);
        return rest;
    }
    return '';
}

function isBaseGroupStorageKey(key) {
    const k = String(key || '');
    if (!k || k.indexOf('__u__') !== -1) return false;
    return GROUP_KEY_PREFIXES.some((p) => k.indexOf(p) === 0);
}

function takeGroupRecord(raw) {
    let g = raw;
    if (g && typeof g === 'object' && g.value != null) g = g.value;
    if (typeof g === 'string') { try { g = JSON.parse(g); } catch (e) { g = null; } }
    return (g && typeof g === 'object') ? g : null;
}

async function groupIdsWithChar(charId) {
    const cid = String(charId || '');
    const ids = {};
    if (!cid) return ids;
    const addFromGroup = (gid, g) => {
        if (!gid || !g || !Array.isArray(g.members)) return;
        if (g.members.some((m) => String(m && m.id != null ? m.id : m) === cid)) ids[gid] = true;
    };
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k || k.indexOf('group_data_') !== 0) continue;
            const gid = groupIdFromStorageKey(k);
            addFromGroup(gid, takeGroupRecord(localStorage.getItem(k)));
        }
    } catch (e) {}
    // localStorage 可能因配额被清过；群数据还有一份镜像在 nano_groups_db。
    try {
        const rows = await idbReadAll('nano_groups_db', 'kv');
        rows.forEach((r) => {
            const key = String((r && r.key) || '');
            if (key.indexOf('group_data_') !== 0) return;
            addFromGroup(groupIdFromStorageKey(key), takeGroupRecord(r.value));
        });
    } catch (e) {}
    return ids;
}

function groupLocalStorageKeys(ids) {
    const out = [];
    if (!ids) return out;
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k) continue;
            const gid = groupIdFromStorageKey(k);
            if (gid && ids[gid]) out.push(k);
        }
    } catch (e) {}
    return out;
}

function groupRegistryEntries(ids) {
    const out = [];
    if (!ids) return out;
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k || k.indexOf('nano_groups_data') !== 0) continue;
            let data = null;
            try { data = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) {}
            if (!data || !Array.isArray(data.groups)) continue;
            const picked = data.groups.filter((g) => g && ids[String(g.id)]);
            if (picked.length) out.push({ key: k, groups: picked });
        }
    } catch (e) {}
    return out;
}

function idbReadAll(dbName, storeName) {
    // 先探测库是否存在：直接 open(name) 会在库不存在时顺手建一个空库，
    // 之后 GroupStore 等模块按相同 version 打开时不会再触发 upgrade，反而把功能弄坏。
    return probeDatabase(dbName).then((info) => {
        if (!info) return [];
        return openDatabase(dbName).then((db) => new Promise((resolve) => {
            try {
                if (!db.objectStoreNames.contains(storeName)) { db.close(); resolve([]); return; }
                const tx = db.transaction(storeName, 'readonly');
                getAllRecords(tx.objectStore(storeName)).then((rows) => { db.close(); resolve(rows || []); });
            } catch (e) { try { db.close(); } catch (e2) {} resolve([]); }
        }));
    }).catch(() => []);
}

// 单角色导入目标库的 store 结构。新设备/新浏览器上这些库可能还不存在，
// 按这里补建，避免「导入成功但数据写不进去」。
const CHAR_BACKUP_STORE_SCHEMAS = {
    'nano_characters_db': { characters: { keyPath: 'id' } },
    'nano_vector_memory_db': {
        config: { keyPath: 'key' },
        chat_state: { keyPath: 'chatId' },
        chat_messages: { keyPath: 'chatId' },
        memories: { keyPath: 'id' }
    },
    'check_phone_db': { app_data: { keyPath: 'key' } },
    'nano_mask_db': { mask_data: { keyPath: 'key' } },
    'MaskAvatarDB': { avatars: { keyPath: 'id' } },
    'nano_worldbook_db': { worldbook_data: { keyPath: 'key' } },
    'nano_groups_db': { kv: { keyPath: 'key' } },
    'NanoMomentsDB': { moments: { keyPath: 'id' } },
    'nano_imessage_db': { chats: { keyPath: 'id' }, meta: { keyPath: 'key' } },
    'NanoCoupleSpaceV10': { state: {} },
    'nano_app_storage': { kv: { keyPath: 'key' } },
    'BeautifyAppDB': {
        presets: { keyPath: 'id', autoIncrement: true },
        settings: { keyPath: 'key' }
    },
    'MeetSettingsDB': {
        messages: { keyPath: 'id' },
        settings: { keyPath: 'id' },
        rules: { keyPath: 'id' },
        stylePresets: { keyPath: 'id' },
        cssPresets: { keyPath: 'id' },
        cotPresets: { keyPath: 'id' }
    }
};

function storeSchemaFor(dbName, storeName) {
    if (CHAR_BACKUP_STORE_SCHEMAS[dbName] && CHAR_BACKUP_STORE_SCHEMAS[dbName][storeName]) {
        return CHAR_BACKUP_STORE_SCHEMAS[dbName][storeName];
    }
    if (/^voice_call_.*_db$/.test(dbName) || /^voice_call_/.test(dbName)) {
        if (storeName === 'messages') return { keyPath: 'id', autoIncrement: true };
        if (storeName === 'settings') return { keyPath: 'key' };
    }
    return null;
}

function idbPutRecordsEnsured(dbName, storeName, rows, schema) {
    if (!rows || !rows.length) return Promise.resolve();
    return new Promise((resolve) => {
        let attempts = 0;
        const open = (version) => {
            let req;
            try { req = version ? indexedDB.open(dbName, version) : indexedDB.open(dbName); }
            catch (e) { resolve(); return; }
            req.onupgradeneeded = (e) => {
                try {
                    const db = e.target.result;
                    const known = CHAR_BACKUP_STORE_SCHEMAS[dbName] || {};
                    Object.keys(known).forEach((name) => {
                        try {
                            if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, known[name] || {});
                        } catch (err) {}
                    });
                    if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName, schema || {});
                } catch (e) {}
            };
            req.onsuccess = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(storeName) && attempts < 3) {
                    attempts++;
                    const v = (db.version || 1) + 1;
                    try { db.close(); } catch (e) {}
                    open(v);
                    return;
                }
                if (!db.objectStoreNames.contains(storeName)) { try { db.close(); } catch (e) {} resolve(); return; }
                try {
                    const tx = db.transaction(storeName, 'readwrite');
                    const store = tx.objectStore(storeName);
                    rows.forEach((r) => {
                        try {
                            if (!r || r.value == null) return;
                            if (store.keyPath) store.put(r.value); else store.put(r.value, r.key);
                        } catch (e) {}
                    });
                    tx.oncomplete = () => { try { db.close(); } catch (e) {} resolve(); };
                    tx.onerror = tx.onabort = () => { try { db.close(); } catch (e) {} resolve(); };
                } catch (e) { try { db.close(); } catch (e2) {} resolve(); }
            };
            req.onerror = () => resolve();
            req.onblocked = () => resolve();
        };
        open(0);
        setTimeout(resolve, 4000);
    });
}

// localforage 默认库：库名 localforage、存储 keyvaluepairs（无 keyPath）。
// 新设备上该库可能还不存在，需要按 localforage 的结构补建，否则聊天记录写不进去。
function idbPutLocalforage(rows) {
    if (!rows || !rows.length) return Promise.resolve();
    return new Promise((resolve) => {
        const write = (db) => {
            try {
                const tx = db.transaction('keyvaluepairs', 'readwrite');
                const store = tx.objectStore('keyvaluepairs');
                rows.forEach((r) => { try { store.put(r.value, r.key); } catch (e) {} });
                tx.oncomplete = () => { try { db.close(); } catch (e) {} resolve(); };
                tx.onerror = () => { try { db.close(); } catch (e) {} resolve(); };
                tx.onabort = () => { try { db.close(); } catch (e) {} resolve(); };
            } catch (e) { try { db.close(); } catch (e2) {} resolve(); }
        };
        const req = indexedDB.open('localforage');
        req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains('keyvaluepairs')) db.createObjectStore('keyvaluepairs');
        };
        req.onsuccess = () => {
            let db = req.result;
            if (db.objectStoreNames.contains('keyvaluepairs')) { write(db); return; }
            const v = (db.version || 1) + 1;
            db.close();
            const req2 = indexedDB.open('localforage', v);
            req2.onupgradeneeded = (e) => {
                const d = e.target.result;
                if (!d.objectStoreNames.contains('keyvaluepairs')) d.createObjectStore('keyvaluepairs');
            };
            req2.onsuccess = () => write(req2.result);
            req2.onerror = () => resolve();
        };
        req.onerror = () => resolve();
    });
}

async function listCharactersForBackup() {
    const rows = await idbReadAll('nano_characters_db', 'characters');
    return rows.map((r) => r.value).filter((v) => v && v.id);
}

async function collectCharBackup(charId) {
    charId = String(charId);
    const character = (await listCharactersForBackup()).find((c) => String(c.id) === charId) || null;
    const charName = String((character && character.name) || '');

    const groupIds = await groupIdsWithChar(charId);
    const groupIdList = Object.keys(groupIds);
    const targetIds = [charId].concat(groupIdList);

    const localStorageData = {};
    charLocalStorageKeys(charId).forEach((k) => { try { localStorageData[k] = localStorage.getItem(k); } catch (e) {} });
    groupLocalStorageKeys(groupIds).forEach((k) => { try { localStorageData[k] = localStorage.getItem(k); } catch (e) {} });
    groupIdList.forEach((gid) => {
        offlineStorageKeysForChat(gid).forEach((k) => { try { localStorageData[k] = localStorage.getItem(k); } catch (e) {} });
    });

    const indexedDBData = {};

    const chars = await idbReadAll('nano_characters_db', 'characters');
    const charRow = chars.find((r) => (r.value && String(r.value.id) === charId) || String(r.key) === charId);
    if (charRow) indexedDBData['nano_characters_db'] = { characters: [charRow] };

    function idMatches(value) {
        if (value == null) return false;
        const s = String(value);
        if (targetIds.indexOf(s) !== -1) return true;
        // 有些旧记录把 chatId 存在 value 里，有些直接存在 key 里
        return false;
    }

    const vmem = {};
    const configRows = (await idbReadAll('nano_vector_memory_db', 'config')).filter((r) => {
        const key = String(r.key || '');
        return targetIds.some((id) => key === id || key === 'memlist_' + id || key === 'auxchat_' + id ||
            key === 'auxmeta_' + id || key === 'auxstate_' + id);
    });
    if (configRows.length) vmem.config = configRows;
    const stateRows = (await idbReadAll('nano_vector_memory_db', 'chat_state')).filter((r) =>
        idMatches(r.key) || (r.value && idMatches(r.value.chatId)));
    if (stateRows.length) vmem.chat_state = stateRows;
    const cmRows = (await idbReadAll('nano_vector_memory_db', 'chat_messages')).filter((r) =>
        idMatches(r.key) || (r.value && idMatches(r.value.chatId)));
    if (cmRows.length) vmem.chat_messages = cmRows;
    const memRows = (await idbReadAll('nano_vector_memory_db', 'memories')).filter((r) =>
        r.value && idMatches(r.value.chatId));
    if (memRows.length) vmem.memories = memRows;
    if (Object.keys(vmem).length) indexedDBData['nano_vector_memory_db'] = vmem;

    const phoneRows = (await idbReadAll('check_phone_db', 'app_data')).filter((r) =>
        typeof r.key === 'string' && r.key.indexOf(charId) !== -1);
    if (phoneRows.length) indexedDBData['check_phone_db'] = { app_data: phoneRows };

    // 通话记录的真实库名是 voice_call_<chatId>_db（旧版这里少写了 _db，导致一直没备份到）
    for (const vcDb of ['voice_call_' + charId + '_db', 'voice_call_' + charId]) {
        const vcRows = await idbReadAll(vcDb, 'messages');
        const vcSettings = await idbReadAll(vcDb, 'settings');
        if (!vcRows.length && !vcSettings.length) continue;
        indexedDBData[vcDb] = {};
        if (vcRows.length) indexedDBData[vcDb].messages = vcRows;
        if (vcSettings.length) indexedDBData[vcDb].settings = vcSettings;
    }

    // localforage 默认库：这里存着完整聊天记录（chat_messages_<id>）等，之前漏了这一块导致导入后没有历史
    const lfRows = (await idbReadAll('localforage', 'keyvaluepairs')).filter((r) =>
        r && r.key && targetIds.some((id) => String(r.key).indexOf(id) !== -1));
    if (lfRows.length) indexedDBData['localforage'] = { keyvaluepairs: lfRows };

    // 朋友圈：NanoMomentsDB 的 post 只按作者名记录，没有 charId 字段；
    // 用角色名匹配作者，同时兼容某些版本写进去的 charId/authorId。
    const momentRows = (await idbReadAll('NanoMomentsDB', 'moments')).filter((r) => {
        const v = (r && r.value) || {};
        if (String(v.charId || '') === charId || String(v.authorId || '') === charId) return true;
        if (charName && String(v.author || '') === charName) return true;
        if (charName && Array.isArray(v.comments) &&
            v.comments.some((c) => c && String(c.user || '') === charName)) return true;
        if (charName && Array.isArray(v.likes) && v.likes.some((n) => String(n) === charName)) return true;
        return false;
    });
    if (momentRows.length) indexedDBData['NanoMomentsDB'] = { moments: momentRows };

    // iMessage 私聊按角色 id 存；情侣空间按角色 id 存；钱包/家庭卡等零散状态在 nano_app_storage.kv。
    const imRows = (await idbReadAll('nano_imessage_db', 'chats')).filter((r) => {
        if (!r) return false;
        return String(r.key || '').indexOf(charId) !== -1 ||
            String((r.value && r.value.id) || '').indexOf(charId) !== -1;
    });
    if (imRows.length) indexedDBData['nano_imessage_db'] = { chats: imRows };

    // 情侣空间的记录 key 是 state::<maskId>::<charId>，旧版本只比较了整个 key，
    // 一旦 value.char.id 缺失就会漏备份。这里同时匹配 key 后缀，确保绑定该角色的
    // 情侣空间一定进单角色备份。
    const coupleRows = (await idbReadAll('NanoCoupleSpaceV10', 'state')).filter((r) => {
        const key = String((r && r.key) || '');
        const value = (r && r.value) || {};
        return key === charId ||
            key.endsWith('::' + charId) ||
            String((value.char && value.char.id) || '') === charId ||
            String(value.annivCharId || '') === charId;
    });
    if (coupleRows.length) indexedDBData['NanoCoupleSpaceV10'] = { state: coupleRows };

    const appStorageRows = (await idbReadAll('nano_app_storage', 'kv')).filter((r) =>
        r && String(r.key || '').indexOf(charId) !== -1);
    if (appStorageRows.length) indexedDBData['nano_app_storage'] = { kv: appStorageRows };

    // 线下聊天楼层：offline.html 把消息存在 MeetSettingsDB.messages，按 chatId 区分。
    // 以前单角色备份没带这一块，所以「只在线下聊过」的角色导入后楼层是空的。
    const offRows = (await idbReadAll('MeetSettingsDB', 'messages')).filter((r) =>
        r && r.value && idMatches(r.value.chatId));
    if (offRows.length) {
        indexedDBData['MeetSettingsDB'] = { messages: offRows };
        // 记录每个会话最后一条消息所在的场景，导入后据此恢复 offline_scene，
        // 打开线下才会直接回到备份时的最新聊天位置，而不是停在别的空存档。
        const latestByChat = latestOfflineSceneByChat(offRows);
        Object.keys(latestByChat).forEach((cid) => {
            const info = latestByChat[cid];
            try {
                localStorageData['offline_scene_' + cid] = info.scene;
                localStorageData['nano_offline_last_position_' + cid] = JSON.stringify({
                    scene: info.scene,
                    ts: info.ts,
                    savedAt: new Date().toISOString()
                });
            } catch (e) {}
        });
    }

    // 群聊的本地缓存镜像（GroupStore 会把 group_* 写进 nano_groups_db.kv）
    let groupRegistry = groupRegistryEntries(groupIds);
    if (groupIdList.length) {
        const allGroupRows = await idbReadAll('nano_groups_db', 'kv');
        const gRows = allGroupRows.filter((r) => {
            const gid = groupIdFromStorageKey(r && r.key);
            return gid && groupIds[gid];
        });
        if (gRows.length) indexedDBData['nano_groups_db'] = { kv: gRows };

        // 注册表也可能只在 IndexedDB 里：补一份，导入时按群 id 合并，不覆盖其它群。
        allGroupRows.forEach((r) => {
            const key = String((r && r.key) || '');
            if (key.indexOf('nano_groups_data') !== 0) return;
            const data = takeGroupRecord(r.value);
            if (!data || !Array.isArray(data.groups)) return;
            const picked = data.groups.filter((g) => g && groupIds[String(g.id)]);
            if (!picked.length) return;
            const found = groupRegistry.find((x) => String(x.key) === key);
            if (found) found.groups = found.groups.concat(picked);
            else groupRegistry.push({ key: key, groups: picked });
        });
    }

    let mask = null, maskAvatar = null;
    const bindUser = character && character.bindUser;
    if (bindUser) {
        const maskRows = await idbReadAll('nano_mask_db', 'mask_data');
        // mask_data 存的是 {key:'data', value:{masks,...}}，需要多取一层 value
        const maskRec = maskRows.find((r) => r.value && r.value.value && Array.isArray(r.value.value.masks));
        if (maskRec) mask = maskRec.value.value.masks.find((m) => String(m.id) === String(bindUser)) || null;
        if (!mask) {
            try {
                const raw = localStorage.getItem('nano_mask_data');
                const d = raw ? JSON.parse(raw) : null;
                if (d && Array.isArray(d.masks)) mask = d.masks.find((m) => String(m.id) === String(bindUser)) || null;
            } catch (e) {}
        }
        const avRows = await idbReadAll('MaskAvatarDB', 'avatars');
        const avRow = avRows.find((r) => String(r.key) === String(bindUser) || (r.value && String(r.value.id) === String(bindUser)));
        if (avRow) maskAvatar = avRow.value;
    }

    let worldbookFiles = [];
    const wbRows = await idbReadAll('nano_worldbook_db', 'worldbook_data');
    // worldbook_data 同样包了一层 {key:'data', value:{files,...}}
    const wbRec = wbRows.find((r) => r.value && r.value.value && Array.isArray(r.value.value.files));
    if (wbRec) {
        worldbookFiles = wbRec.value.value.files.filter((f) =>
            f && Array.isArray(f.boundCharacters) &&
            f.boundCharacters.some((id) => String(id) === charId));
    }

    return {
        meta: { type: CHAR_BACKUP_TYPE, version: 2, charId: charId, name: (character && character.name) || '', exportedAt: new Date().toISOString() },
        character: character,
        localStorage: localStorageData,
        indexedDB: indexedDBData,
        mask: mask,
        maskAvatar: maskAvatar,
        worldbookFiles: worldbookFiles,
        groupRegistry: groupRegistry
    };
}

async function exportSelectedChar() {
    const sel = $('charSelect');
    const charId = sel && sel.value;
    if (!charId) { alert('请先选择一个角色'); return; }
    const data = await collectCharBackup(charId);
    const name = (data.meta && data.meta.name) || charId;
    downloadBlob(new Blob([JSON.stringify(data)], { type: 'application/json' }), timestampName('Nano-Char-' + name, 'json'));
}

async function mergeWorldbookFiles(files) {
    if (!files || !files.length) return;
    const rows = await idbReadAll('nano_worldbook_db', 'worldbook_data');
    const rec = rows.find((r) => r.value && r.value.value && Array.isArray(r.value.value.files));
    const data = rec ? rec.value.value : { groups: [], files: [] };
    data.rev = Math.max(Date.now(), (Number(data.rev) || 0) + 1);
    data.groups = Array.isArray(data.groups) ? data.groups : [];
    data.files = Array.isArray(data.files) ? data.files : [];
    files.forEach((f) => {
        if (!f) return;
        const idx = data.files.findIndex((x) => x && x.id === f.id);
        if (idx >= 0) data.files[idx] = f; else data.files.push(f);
    });
    await idbPutRecordsEnsured('nano_worldbook_db', 'worldbook_data',
        [{ key: 'data', value: { key: 'data', value: data } }], { keyPath: 'key' });
    try { localStorage.setItem('nano_worldbook_data_v5', JSON.stringify(data)); } catch (e) {}
}

// 线下消息库可能还没在新设备上创建。这里按 offline.js 的结构补建 messages 表，
// 否则单角色导入时找不到 store，线下楼层就会静默丢失。
function idbPutMeetSettingsMessages(rows) {
    if (!rows || !rows.length) return Promise.resolve();
    return new Promise((resolve) => {
        let attempts = 0;
        const open = (version) => {
            let req;
            try { req = version ? indexedDB.open('MeetSettingsDB', version) : indexedDB.open('MeetSettingsDB'); }
            catch (e) { resolve(); return; }
            req.onupgradeneeded = (e) => {
                try {
                    const db = e.target.result;
                    // 与 offline.js / offline-setting.js 的 v2 结构保持一致，
                    // 否则只建 messages 会导致它们按同版本打开时不再触发 upgrade，其它 store 永远缺失。
                    ['messages', 'settings', 'rules', 'stylePresets', 'cssPresets', 'cotPresets'].forEach((name) => {
                        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
                    });
                } catch (e) {}
            };
            req.onsuccess = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains('messages') && attempts < 3) {
                    attempts++;
                    const v = (db.version || 1) + 1;
                    try { db.close(); } catch (e) {}
                    open(v);
                    return;
                }
                if (!db.objectStoreNames.contains('messages')) { try { db.close(); } catch (e) {} resolve(); return; }
                try {
                    const tx = db.transaction('messages', 'readwrite');
                    const store = tx.objectStore('messages');
                    rows.forEach((r) => { try { if (r && r.value) store.put(r.value); } catch (e) {} });
                    tx.oncomplete = () => { try { db.close(); } catch (e) {} resolve(); };
                    tx.onerror = tx.onabort = () => { try { db.close(); } catch (e) {} resolve(); };
                } catch (e) { try { db.close(); } catch (e2) {} resolve(); }
            };
            req.onerror = () => resolve();
            req.onblocked = () => resolve();
        };
        open(0);
        setTimeout(resolve, 4000);
    });
}

// 只把备份里这些群的注册表条目合并进去，不覆盖其它群。
async function mergeGroupRegistry(entries, bindUser) {
    if (!Array.isArray(entries) || !entries.length) return;
    function pickRegistryKey(key) {
        // 备份里是分作用域的 key：目标有同 key 就直接合并
        if (key.indexOf('__u__') !== -1) return key;
        // 备份里是旧版共享 key：优先合并到当前 user 的分作用域注册表，
        // 否则 GroupStore 会优先读已有的 scoped key，把这里写的内容忽略掉。
        const uid = bindUser != null ? String(bindUser) : '';
        if (uid) {
            const scoped = 'nano_groups_data__u__' + encodeURIComponent(uid);
            try { if (localStorage.getItem(scoped) !== null) return scoped; } catch (e) {}
        }
        return key;
    }
    const touched = {};
    entries.forEach((ent) => {
        if (!ent || !ent.key || !Array.isArray(ent.groups)) return;
        const key = pickRegistryKey(String(ent.key));
        let data = null;
        try { data = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) {}
        if (!data || !Array.isArray(data.groups)) data = { groups: [] };
        ent.groups.forEach((g) => {
            if (!g || g.id == null) return;
            const idx = data.groups.findIndex((x) => x && String(x.id) === String(g.id));
            if (idx >= 0) data.groups[idx] = g; else data.groups.push(g);
        });
        try { localStorage.setItem(key, JSON.stringify(data)); touched[key] = JSON.stringify(data); } catch (e) {}
    });
    for (const key in touched) {
        try {
            await idbPutRecordsEnsured('nano_groups_db', 'kv',
                [{ key: key, value: { key: key, value: touched[key] } }], { keyPath: 'key' });
        } catch (e) {}
    }
}

async function mergeMask(mask, avatar) {
    let existed = false;
    if (mask) {
        const rows = await idbReadAll('nano_mask_db', 'mask_data');
        const rec = rows.find((r) => r.value && r.value.value && Array.isArray(r.value.value.masks));
        let data = rec ? rec.value.value : null;
        if (!data) {
            // 没有 IDB 记录时以 localStorage 为底，避免覆盖掉其他人设
            try {
                const raw = localStorage.getItem('nano_mask_data');
                const d = raw ? JSON.parse(raw) : null;
                if (d && Array.isArray(d.masks)) data = d;
            } catch (e) {}
        }
        if (!data || !Array.isArray(data.masks)) data = { masks: [], currentMaskId: mask.id };
        data.masks = Array.isArray(data.masks) ? data.masks : [];
        const idx = data.masks.findIndex((m) => m && String(m.id) === String(mask.id));
        existed = idx >= 0;
        // user 面具已存在时保留本机现有版本，只恢复角色绑定，不再重复建/覆盖同一个 user。
        if (!existed) data.masks.push(mask);
        // 切到导入角色绑定的 user，导入后角色才能立刻显示。
        data.currentMaskId = existed ? data.masks[idx].id : mask.id;
        await idbPutRecordsEnsured('nano_mask_db', 'mask_data',
            [{ key: 'data', value: { key: 'data', value: data } }], { keyPath: 'key' });
        try { localStorage.setItem('nano_mask_data', JSON.stringify(data)); } catch (e) {}
    }
    // 只有新建 user 时才导入头像；已存在的 user 不覆盖用户现在的头像。
    if (!existed && avatar && avatar.id) {
        await idbPutRecordsEnsured('MaskAvatarDB', 'avatars',
            [{ key: String(avatar.id), value: avatar }], { keyPath: 'id' });
    }
    return { existed: existed, mask: mask || null };
}

async function refreshCharSelect() {
    const sel = $('charSelect');
    if (!sel) return;
    const prev = sel.value;
    const chars = await listCharactersForBackup();
    sel.innerHTML = '';
    chars.forEach((c) => {
        const opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = c.name || c.id;
        sel.appendChild(opt);
    });
    if (prev) { try { sel.value = prev; } catch (e) {} }
}

// 导入后恢复「最后聊到哪」：
// 1) 备份里带了 nano_offline_last_position_* 就用它；
// 2) 否则直接用备份消息里每个会话最新一条消息的 scene。
// 同时写入一个一次性标记，让已经打开的线下页/首次打开时也能切到最新存档。
function applyOfflineLatestPositions(ls, idbData) {
    const latestByChat = latestOfflineSceneByChat(
        (idbData && idbData.MeetSettingsDB && idbData.MeetSettingsDB.messages) || []
    );
    Object.keys(ls || {}).forEach((k) => {
        const m = k.match(/^nano_offline_last_position_(.+)$/);
        if (!m) return;
        try {
            const rec = JSON.parse(ls[k] || 'null');
            if (rec && rec.scene) {
                const prevTs = (latestByChat[m[1]] && latestByChat[m[1]].ts) || 0;
                latestByChat[m[1]] = {
                    scene: String(rec.scene),
                    ts: Number(rec.ts) || prevTs
                };
            }
        } catch (e) {}
    });
    Object.keys(latestByChat).forEach((cid) => {
        const info = latestByChat[cid];
        if (!info || !info.scene) return;
        try { localStorage.setItem('offline_scene_' + cid, info.scene); } catch (e) {}
        try {
            localStorage.setItem('nano_offline_last_position_' + cid, JSON.stringify({
                scene: info.scene,
                ts: info.ts || 0,
                savedAt: new Date().toISOString()
            }));
            // 线下页启动时消费：即使 offline_scene 被其它页面覆盖，也会回到最新存档。
            localStorage.setItem('nano_offline_restore_latest_' + cid, String(Date.now()));
        } catch (e) {}
    });
}

async function importCharBackup(data) {
    if (!data || !data.meta || data.meta.type !== CHAR_BACKUP_TYPE) throw new Error('不是「单个角色」备份文件');
    const ls = data.localStorage || {};
    const bindUser = data.character && data.character.bindUser;
    Object.keys(ls).forEach((k) => {
        try { localStorage.setItem(k, ls[k]); } catch (e) {}
        // 旧备份里的群数据是共享 key；目标站已按 user 分作用域时，
        // GroupStore 会优先读 `key__u__<uid>`，这里同步补一份，群名/群消息才不会被旧 scoped 值挡住。
        if (bindUser && isBaseGroupStorageKey(k)) {
            try { localStorage.setItem(k + '__u__' + encodeURIComponent(String(bindUser)), ls[k]); } catch (e) {}
        }
    });
    const idb = data.indexedDB || {};
    for (const dbName in idb) {
        if (dbName === 'localforage') {
            // 特殊处理：补建 localforage 结构后写入完整聊天记录
            try { await idbPutLocalforage((idb[dbName] && idb[dbName].keyvaluepairs) || []); } catch (e) {}
            continue;
        }
        if (dbName === 'MeetSettingsDB') {
            // 特殊处理：新设备上可能还没有线下消息库，需要先补建 messages store
            try { await idbPutMeetSettingsMessages((idb[dbName] && idb[dbName].messages) || []); } catch (e) {}
            continue;
        }
        for (const storeName in idb[dbName]) {
            let rows = idb[dbName][storeName] || [];
            // 群数据的 IDB 镜像也补一份当前 user 的 scoped key，和上面的 localStorage 行为一致
            if (dbName === 'nano_groups_db' && storeName === 'kv' && bindUser) {
                const extra = [];
                rows.forEach((row) => {
                    const key = String((row && row.key) || '');
                    if (!isBaseGroupStorageKey(key) || !row.value || typeof row.value !== 'object') return;
                    const scopedKey = key + '__u__' + encodeURIComponent(String(bindUser));
                    extra.push({ key: scopedKey, value: Object.assign({}, row.value, { key: scopedKey }) });
                });
                rows = rows.concat(extra);
            }
            try { await idbPutRecordsEnsured(dbName, storeName, rows, storeSchemaFor(dbName, storeName)); } catch (e) {}
        }
    }
    // 恢复每个会话最后聊到的线下存档位置（剧情 / 番外 / 多存档）。
    applyOfflineLatestPositions(ls, idb);
    await mergeGroupRegistry(data.groupRegistry, data.character && data.character.bindUser);
    await mergeWorldbookFiles(data.worldbookFiles);
    const maskInfo = await mergeMask(data.mask, data.maskAvatar);
    // 让已经打开的线下页面/设置页重新从 MeetSettingsDB 读一次楼层
    try { localStorage.setItem('nano_offline_msgs_rev', String(Date.now())); } catch (e) {}
    await refreshCharSelect();
    return Object.assign({}, data.meta, {
        maskExisted: !!(maskInfo && maskInfo.existed),
        maskName: (maskInfo && maskInfo.mask && maskInfo.mask.name) || ''
    });
}

function triggerCharImport() {
    const inp = $('charFileInput');
    if (inp) inp.click();
}

async function handleCharImportFile(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
        const text = await file.text();
        const data = JSON.parse(text);
        const meta = await importCharBackup(data);
        // 通知已打开的页面刷新（人设/角色/联系人）
        try { if (window.parent !== window) window.parent.postMessage({ type: 'homeDataUpdated' }, '*'); } catch (e) {}
        try { if (window.parent !== window) window.parent.postMessage({ type: 'currentMaskChanged' }, '*'); } catch (e) {}
        alert('已导入角色「' + ((meta && meta.name) || (meta && meta.charId) || '') + '」的数据' +
            (meta && meta.maskExisted
                ? '\n检测到绑定的 user「' + (meta.maskName || '') + '」已存在：保留现有 user 面具，仅恢复角色绑定和角色数据。'
                : (meta && meta.maskName ? '\n已同时导入 user 面具「' + meta.maskName + '」。' : '')));
    } catch (e) {
        alert('导入失败：' + (e && e.message ? e.message : e));
    }
}

// ================= 初始化 =================
document.addEventListener('DOMContentLoaded', () => {
    refreshCharSelect();
});