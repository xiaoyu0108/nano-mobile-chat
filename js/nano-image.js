(function () {
    'use strict';
    function readLocal() {
        try {
            var raw = localStorage.getItem('nano_api_config');
            return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
    }
    function getConfig() {
        return new Promise(function (resolve) {
            var local = readLocal();
            var done = false;
            function finish(v) { if (done) return; done = true; resolve(v && (v.value || v) || local); }
            try {
                var req = indexedDB.open('nano_api_db', 2);
                req.onupgradeneeded = function (e) {
                    var db = e.target.result;
                    if (!db.objectStoreNames.contains('api_data')) db.createObjectStore('api_data', { keyPath: 'key' });
                    // 和 API / 表情包模块共用 nano_api_db：顺手补齐 emoji_data，避免这里先建库后表情包 store 丢失。
                    if (!db.objectStoreNames.contains('emoji_data')) db.createObjectStore('emoji_data', { keyPath: 'key' });
                };
                req.onerror = function () { finish(local); };
                req.onsuccess = function (e) {
                    var db = e.target.result;
                    try {
                        var g = db.transaction('api_data', 'readonly').objectStore('api_data').get('nano_api_config');
                        g.onsuccess = function () { finish(g.result ? (g.result.value || g.result) : local); };
                        g.onerror = function () { finish(local); };
                    } catch (err) { finish(local); }
                };
            } catch (e) { finish(local); }
        });
    }
    function readLocalPrompts() {
        try {
            var raw = localStorage.getItem('nano_api_prompts');
            return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
    }
    // API → 生图 → 提示词预设；之前只有朋友圈/生图室读取，线下生图完全没用上，
    // 导致 NAI 画师串、负面词、NSFW 提示都丢了。
    function getPrompts() {
        return new Promise(function (resolve) {
            var local = readLocalPrompts();
            var done = false;
            function finish(v) { if (done) return; done = true; resolve(v || local || {}); }
            try {
                var req = indexedDB.open('nano_api_db', 2);
                req.onupgradeneeded = function (e) {
                    var db = e.target.result;
                    if (!db.objectStoreNames.contains('api_data')) db.createObjectStore('api_data', { keyPath: 'key' });
                    if (!db.objectStoreNames.contains('emoji_data')) db.createObjectStore('emoji_data', { keyPath: 'key' });
                };
                req.onerror = function () { finish(local); };
                req.onsuccess = function (e) {
                    var db = e.target.result;
                    try {
                        var g = db.transaction('api_data', 'readonly').objectStore('api_data').get('nano_api_prompts');
                        g.onsuccess = function () { finish(g.result ? (g.result.value || g.result) : local); };
                        g.onerror = function () { finish(local); };
                    } catch (err) { finish(local); }
                };
            } catch (e) { finish(local); }
        });
    }
    function joinPrompt(v) {
        if (Array.isArray(v)) return v.filter(Boolean).join(', ');
        return String(v == null ? '' : v).trim();
    }
    function toV1(url) {
        url = String(url || '').trim().replace(/\/+$/, '');
        if (/\/v1$/i.test(url)) return url;
        if (/\/images\/generations$/i.test(url) || /\/images\/edits$/i.test(url)) return url.replace(/\/images\/(generations|edits)$/i, '/v1');
        return url + '/v1';
    }
    function dataUrlToBlob(u) {
        var comma = u.indexOf(',');
        var mime = (u.slice(5, comma).split(';')[0]) || 'image/png';
        var bstr = atob(u.slice(comma + 1));
        var arr = new Uint8Array(bstr.length);
        for (var i = 0; i < bstr.length; i++) arr[i] = bstr.charCodeAt(i);
        return new Blob([arr], { type: mime });
    }
    function blobToDataUrl(blob) {
        return new Promise(function (resolve, reject) {
            var r = new FileReader();
            r.onload = function () { resolve(r.result); };
            r.onerror = reject;
            r.readAsDataURL(blob);
        });
    }
    function naiMeta() {
        return window.NanoNai || {
            DEFAULTS: { model: '', width: 832, height: 1216 },
            buildPayload: null
        };
    }
    function buildNaiBody(cfg, prompt, negative, width, height) {
        var meta = naiMeta();
        if (meta.buildPayload) return meta.buildPayload(cfg, prompt, negative, width, height);
        // 兜底：即使 nano-nai.js 没加载，也能发出一个可用的 V3 请求
        return {
            input: String(prompt || ''),
            model: String(cfg.imgNaiModelCustom || cfg.imgModel || ''),
            action: 'generate',
            parameters: {
                width: width, height: height,
                scale: Number(cfg.imgNaiScale) || 5,
                sampler: String(cfg.imgNaiSampler || 'k_euler_ancestral'),
                steps: Number(cfg.imgNaiSteps) || 28,
                n_samples: 1,
                ucPreset: Number(cfg.imgNaiUcPreset) || 0,
                qualityToggle: cfg.imgNaiQuality !== false,
                dynamic_thresholding: false,
                controlnet_strength: 1,
                legacy: false,
                add_original_image: true,
                cfg_rescale: Number(cfg.imgNaiCfgRescale) || 0,
                noise_schedule: String(cfg.imgNaiNoise || 'karras'),
                negative_prompt: String(negative || ''),
                seed: Number(cfg.imgNaiSeed) || 0,
                sm: !!cfg.imgNaiSmea,
                sm_dyn: !!cfg.imgNaiSmeaDyn
            }
        };
    }
    function naiEndpoint(rawUrl, mode) {
        var u = String(rawUrl || '').trim().replace(/\/+$/, '');
        if (!u) u = 'https://image.novelai.net';
        if (/\/ai\/generate-image$/i.test(u)) return u;
        if (/\/v1\/images\/generations$/i.test(u)) return u;
        if (mode === 'nai-direct') return u + '/ai/generate-image';
        // 自定义代理：只有域名/根路径时自动补 NAI 路径，填了完整路径就按原样用
        try {
            var parsed = new URL(u);
            if (parsed.pathname === '/' || parsed.pathname === '') return u + '/ai/generate-image';
        } catch (e) {}
        return u;
    }
    async function responseError(resp) {
        var msg = 'HTTP ' + resp.status;
        try {
            var text = await resp.text();
            if (text) {
                try {
                    var j = JSON.parse(text);
                    msg = (j.error && (j.error.message || j.error)) || j.message || msg;
                } catch (e) { msg = text.slice(0, 240) || msg; }
            }
        } catch (e) {}
        return new Error(msg);
    }
    async function unzipImage(buf) {
        if (!window.JSZip) throw new Error('NovelAI 返回 ZIP，但页面缺少解压组件，请刷新后重试');
        var zip = await window.JSZip.loadAsync(buf);
        var names = Object.keys(zip.files).filter(function (n) {
            return n && !zip.files[n].dir && /\.(png|webp|jpe?g)$/i.test(n);
        });
        if (!names.length) throw new Error('NovelAI ZIP 里没有图片');
        var name = names[0];
        var b64 = await zip.files[name].async('base64');
        var ext = (name.split('.').pop() || 'png').toLowerCase();
        var mime = ext === 'jpg' ? 'jpeg' : ext;
        return 'data:image/' + mime + ';base64,' + b64;
    }
    async function readImageResponse(resp, persist) {
        if (!resp.ok) throw await responseError(resp);
        var ct = String(resp.headers.get('content-type') || '').toLowerCase();
        if (ct.indexOf('json') !== -1 || ct.indexOf('text/') !== -1) {
            var data = null;
            try { data = await resp.json(); } catch (e) { throw new Error('生图接口返回的不是有效 JSON'); }
            var item = (data && data.data && data.data[0]) || data;
            if (item && item.url) return await persist(item.url);
            if (item && item.b64_json) return 'data:image/png;base64,' + item.b64_json;
            if (item && item.image) {
                var raw = String(item.image);
                return raw.indexOf('data:') === 0 ? raw : ('data:image/png;base64,' + raw);
            }
            throw new Error('生图接口未返回图片');
        }
        var buf = await resp.arrayBuffer();
        var head = new Uint8Array(buf.slice(0, 4));
        var isZip = head[0] === 0x50 && head[1] === 0x4B; // PK
        if (isZip) return await unzipImage(buf);
        var blob = new Blob([buf], { type: ct.indexOf('image/') === 0 ? ct.split(';')[0] : 'image/png' });
        return await blobToDataUrl(blob);
    }
    async function generate(prompt, opts) {
        opts = opts || {};
        var cfg = await getConfig();
        if (!cfg) throw new Error('未配置 API');
        var mode = String(cfg.imgApiMode || 'openai').toLowerCase();
        var isNaiMode = mode.indexOf('nai-') === 0;
        var rawUrl = String(cfg.imgUrl || '').trim();
        var key = String(cfg.imgKey || '').trim();
        // 不内置模型：直连/代理只认手填的模型 ID；中转站允许手填或使用拉取的下拉模型。
        var directOrProxy = (mode === 'nai-direct' || mode === 'nai-proxy');
        var model = directOrProxy
            ? String(cfg.imgNaiModelCustom || '').trim()
            : String(cfg.imgNaiModelCustom || cfg.imgModel || cfg.imgNaiModel || '').trim();
        if (!key && mode !== 'nai-proxy') throw new Error('请先在 API → 生图里填写 Key');
        if (!model) throw new Error(directOrProxy
            ? 'NovelAI 直连/代理请在「NovelAI 参数设置」里填写模型 ID'
            : '请先在 API → 生图里配置地址、Key 和模型');
        if (mode === 'nai-direct' && !rawUrl) rawUrl = 'https://image.novelai.net';
        if (!isNaiMode && !rawUrl) throw new Error('请先在 API → 生图里配置地址、Key 和模型');

        var isNai = isNaiMode || /(?:^|[^a-z])(?:nai|novelai)/i.test(model) || /novelai/i.test(rawUrl);
        var prompts = {};
        try { prompts = await getPrompts(); } catch (e) { prompts = {}; }
        var positive = joinPrompt(prompts && prompts.positive);
        var negative = joinPrompt(prompts && prompts.negative);
        var finalPrompt = String(prompt || '').trim();
        // 已由生图室等调用方自己拼过的不要重复加；否则把 API 里的画师串/风格词放在最前面。
        if (positive && finalPrompt.indexOf(positive) < 0) finalPrompt = positive + ', ' + finalPrompt;

        var faceRefs = Array.isArray(opts.faceRefs) ? opts.faceRefs.filter(function (x) { return !!x; }) : [];
        var faceRef = String(opts.faceRef || faceRefs[0] || '');
        if (!faceRefs.length && faceRef) faceRefs = [faceRef];
        if (faceRefs.length && !isNaiMode) {
            if (!/face lock|same face|consistent facial|character reference/i.test(finalPrompt)) {
                finalPrompt += ', same face, consistent facial features, same hairstyle, character reference, (face lock:1.2)';
            }
            if (!/(锁脸|参考图是|保持.{0,8}脸)/.test(finalPrompt)) {
                finalPrompt += '\n【锁脸】必须严格按照参考图保持人物五官、脸型、发型和肤色一致，不要换脸或生成另一个人。';
            }
        }

        var width = 1024, height = 1024;
        if (isNaiMode) {
            width = Number(cfg.imgNaiWidth) || 832;
            height = Number(cfg.imgNaiHeight) || 1216;
        } else if (opts.size) {
            var wh = String(opts.size).match(/(\d+)\s*[x×]\s*(\d+)/i) || [];
            width = Number(wh[1]) || 1024;
            height = Number(wh[2]) || 1024;
        }
        var size = width + 'x' + height;
        // NAI 的负面词是独立参数，不能像普通模型那样并进正面提示词。
        if (negative && !isNai && finalPrompt.indexOf(negative) < 0) finalPrompt += '\n避免：' + negative;
        try {
            if (window.NanoImage) {
                window.NanoImage.lastPrompt = finalPrompt;
                window.NanoImage.lastNegativePrompt = negative;
            }
        } catch (e) {}

        var persist = async function (u) {
            try {
                if (u && window.NanoImageCache && /^(https?:\/\/|blob:)/i.test(u)) {
                    var d = await window.NanoImageCache.toDataUrl(u);
                    if (d) return d;
                }
            } catch (e) {}
            return u;
        };

        // NovelAI 原生 / 自定义 Worker：POST /ai/generate-image，返回 ZIP 或图片。
        if (isNaiMode && mode !== 'nai-relay') {
            var endpoint = naiEndpoint(rawUrl, mode);
            var naiBody = buildNaiBody(cfg, finalPrompt, negative, width, height);
            var naiResp;
            try {
                var naiHeaders = {
                    'Content-Type': 'application/json',
                    'Accept': 'application/zip, image/*, application/json'
                };
                if (key) naiHeaders['Authorization'] = 'Bearer ' + key;
                naiResp = await fetch(endpoint, {
                    method: 'POST',
                    headers: naiHeaders,
                    body: JSON.stringify(naiBody)
                });
            } catch (e) {
                throw new Error('NovelAI 请求失败：' + ((e && e.message) || e) + '（直连可能被浏览器 CORS 拦截，建议用自定义代理或中转站）');
            }
            return await readImageResponse(naiResp, persist);
        }

        // OpenAI 兼容 / NAI 中转：POST /v1/images/generations
        var base = toV1(rawUrl);
        var dataRefs = faceRefs.filter(function (x) { return x.indexOf('data:') === 0; });
        if (dataRefs.length && !isNai) {
            try {
                var fd = new FormData();
                fd.append('model', model);
                fd.append('prompt', finalPrompt);
                fd.append('n', '1');
                fd.append('size', size);
                if (negative) fd.append('negative_prompt', negative);
                if (opts.nsfw) fd.append('nsfw', 'true');
                var field = dataRefs.length > 1 ? 'image[]' : 'image';
                dataRefs.forEach(function (ref, i) {
                    fd.append(field, dataUrlToBlob(ref), 'ref' + i + '.png');
                });
                var er = await fetch(base + '/images/edits', { method: 'POST', headers: { 'Authorization': 'Bearer ' + key }, body: fd });
                if (er.ok) return await readImageResponse(er, persist);
            } catch (e) {}
        }
        var params = buildNaiBody(cfg, finalPrompt, negative, width, height);
        var body = {
            model: model,
            prompt: finalPrompt,
            n: 1,
            size: size,
            width: width,
            height: height
        };
        if (negative) body.negative_prompt = negative;
        if (opts.nsfw) body.nsfw = true;
        if (isNai) {
            body.input = finalPrompt;
            body.parameters = params.parameters || params;
            if (params.v4_prompt) body.v4_prompt = params.v4_prompt;
            if (params.v4_negative_prompt) body.v4_negative_prompt = params.v4_negative_prompt;
        }
        if (faceRefs.length) {
            body.image = faceRef;
            body.reference_image = faceRefs.slice();
            body.input_reference_image = faceRefs.slice();
            body.reference_images = faceRefs.slice();
            body.ref_image = faceRefs[0];
        }
        var resp = await fetch(base + '/images/generations', {
            method: 'POST',
            headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        // 有些 NAI 中转不认 parameters/width/height 这类扩展字段：失败后去掉它们再试一次。
        if (!resp.ok && isNai) {
            var simple = { model: model, prompt: finalPrompt, n: 1, size: size, negative_prompt: negative, nsfw: !!opts.nsfw };
            try {
                resp = await fetch(base + '/images/generations', {
                    method: 'POST',
                    headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
                    body: JSON.stringify(simple)
                });
            } catch (e) {}
        }
        return await readImageResponse(resp, persist);
    }
    window.NanoImage = {
        generate: generate,
        getConfig: getConfig,
        getPrompts: getPrompts,
        buildNaiBody: buildNaiBody
    };
})();
