(function () {
    'use strict';
    function abortError() {
        try { return new DOMException('已中止生图', 'AbortError'); }
        catch (e) { var err = new Error('已中止生图'); err.name = 'AbortError'; return err; }
    }
    function isAbortError(e) {
        return !!(e && (e.name === 'AbortError' || /abort|中止/i.test(String(e.message || ''))));
    }
    function throwIfAborted(signal) {
        if (signal && signal.aborted) throw abortError();
    }
    // 只保留面部区域作为参考：把设置里的锁脸参考图裁成脸部方块再发给生图接口，
    // 避免模型把参考图里的姿势、衣服、背景、构图一起照搬，做到“只锁五官”。
    var faceCropCache = {};
    function cropFaceRefToFace(src) {
        return new Promise(function (resolve) {
            try {
                src = String(src || '');
                if (!/^data:image\//i.test(src)) { resolve(src); return; }
                if (faceCropCache[src]) { resolve(faceCropCache[src]); return; }
                var img = new Image();
                img.onload = function () {
                    try {
                        var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
                        if (!w || !h) { resolve(src); return; }
                        var side = Math.max(64, Math.round(Math.min(w, h) * 0.64));
                        var sx = Math.max(0, Math.round((w - side) / 2));
                        var sy = Math.max(0, Math.min(h - side, Math.round(h * 0.38 - side / 2)));
                        var c = document.createElement('canvas');
                        c.width = side; c.height = side;
                        var ctx = c.getContext('2d');
                        ctx.drawImage(img, sx, sy, side, side, 0, 0, side, side);
                        var out = c.toDataURL('image/jpeg', 0.92);
                        faceCropCache[src] = out;
                        resolve(out);
                    } catch (e) { resolve(src); }
                };
                img.onerror = function () { resolve(src); };
                img.src = src;
            } catch (e) { resolve(src); }
        });
    }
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
    // 合并调用方（生图室）和 API 预设的正/反面词，避免同一段重复两遍。
    function mergePrompt(a, b) {
        a = String(a == null ? '' : a).trim();
        b = String(b == null ? '' : b).trim();
        if (!a) return b;
        if (!b) return a;
        if (a.indexOf(b) >= 0) return a;
        if (b.indexOf(a) >= 0) return b;
        return a + ', ' + b;
    }
    function toV1(url) {
        url = String(url || '').trim().replace(/\/+$/, '');
        if (/\/v1$/i.test(url)) return url;
        if (/\/images\/generations$/i.test(url) || /\/images\/edits$/i.test(url)) return url.replace(/\/images\/(generations|edits)$/i, '/v1');
        return url + '/v1';
    }
    // 生图模型只有一个真实来源：非直连模式（通用/中转）永远以 imgModel 为准，
    // 绝不能再让「NovelAI 参数」里残留的 imgNaiModelCustom 覆盖它。否则用户把
    // 生图换成 gpt-image 后，请求里仍然会带着旧的 nai-* 模型。
    function resolveModel(cfg) {
        cfg = cfg || {};
        var mode = String(cfg.imgApiMode || 'openai').toLowerCase();
        var custom = String(cfg.imgNaiModelCustom || '').trim();
        var generic = String(cfg.imgModel || '').trim();
        var legacy = String(cfg.imgNaiModel || '').trim();
        if (mode === 'nai-direct' || mode === 'nai-proxy') return custom || generic || legacy;
        if (mode === 'nai-relay') return generic || custom || legacy;
        // 通用模式：主模型字段优先；只有它为空时才容忍用户把「非 NAI 模型」
        // 填进了 NovelAI 弹窗。旧的 nai-* 残值（含 imgNaiModel）绝不回退，
        // 否则又会偷偷把通用请求发成 NAI。
        if (generic) return generic;
        if (custom && !/(?:^|[^a-z])(?:nai|novelai)/i.test(custom)) return custom;
        return '';
    }
    // 是否按 NovelAI 协议发送：直连/代理必然走 NAI；中转/通用看实际模型名和地址，
    // 这样 nai-relay 模式下改成 gpt-image 也不会再被当成 NAI。
    function isNaiConfig(cfg, model) {
        cfg = cfg || {};
        var mode = String(cfg.imgApiMode || 'openai').toLowerCase();
        if (mode === 'nai-direct' || mode === 'nai-proxy') return true;
        var m = model == null ? resolveModel(cfg) : String(model || '');
        if (/(?:^|[^a-z])(?:nai|novelai)/i.test(m)) return true;
        // 只有模型为空时才用地址兜底：域名里带 novelai 的中转也可能提供 gpt-image，
        // 用户已经选了明确模型时必须以模型为准，不能再偷偷按 NAI 发。
        return !m && /novelai/i.test(String(cfg.imgUrl || ''));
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
    function buildNaiBody(cfg, prompt, negative, width, height, opts) {
        var meta = naiMeta();
        if (meta.buildPayload) return meta.buildPayload(cfg, prompt, negative, width, height, opts);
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
            // 兼容不同中转的返回结构：OpenAI data[] / images[] / output[] / artifacts[]
            var item = (data && data.data && data.data[0]) ||
                (data && data.images && data.images[0]) ||
                (data && data.output && data.output[0]) ||
                (data && data.artifacts && data.artifacts[0]) ||
                data;
            if (typeof item === 'string') {
                if (/^data:image\//i.test(item)) return item;
                if (/^https?:\/\//i.test(item)) return await persist(item);
                return 'data:image/png;base64,' + item;
            }
            if (item && item.url) return await persist(item.url);
            if (item && item.image_url) return await persist(item.image_url);
            if (item && item.b64_json) return 'data:image/png;base64,' + item.b64_json;
            if (item && item.base64) return 'data:image/png;base64,' + item.base64;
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
    // 无网络 / 不想多调用一次文本 API 时，本地把常见中文场景转成英文 Danbooru tag。
    // 只做“看图写 tag”级别的词表映射，不追求逐字翻译；复杂句子仍会保留主要场景/动作。
    function localTags(input) {
        var s = String(input == null ? '' : input);
        if (!s.trim()) return '';
        var out = [], seen = {};
        function add(t) {
            t = String(t || '').trim();
            if (t && !seen[t]) { seen[t] = 1; out.push(t); }
        }
        function hit(re, list) { if (re.test(s)) list.forEach(add); }
        var female = /她|女生|女孩|少女|女性|女朋友|女友|老婆|姐姐|妹妹|妈妈|女士|姑娘/.test(s);
        var male = /他|男生|男孩|少年|男性|男朋友|男友|老公|哥哥|弟弟|爸爸|先生|男人/.test(s);
        var intimateHint = /做爱|性交|交合|插入|抽插|口交|前戏|缠绵|肌肤相贴|抱在怀里|高潮/.test(s);
        var couple = /我们|两人|两个人|双人|一起|合照|合影|同框|拥抱|牵手|接吻|靠在一起/.test(s) || intimateHint || (female && male);
        // 只有明确出现性别/人物时才补人数 tag。纯场景（窗边茶几、咖啡杯、海湾夜景）
        // 不再强行塞 1girl/solo，否则男角色或空景都会被本地兜底画成女生。
        if (couple) {
            if (female && male) add('1girl, 1boy');
            else if (female) add('2girls');
            else if (male) add('2boys');
        } else if (female) { add('1girl'); add('solo'); }
        else if (male) { add('1boy'); add('solo'); }

        // 头发 / 眼睛 / 皮肤
        hit(/黑茶色|深棕.*发|茶色.*发|棕.*发|褐色.*发/, ['brown hair']);
        hit(/黑发|黑色.*发|乌黑/, ['black hair']);
        hit(/银.*发|白发|银白.*发/, ['silver hair']);
        hit(/金发|金色.*发|黄发/, ['blonde hair']);
        hit(/红发|红色.*发|赤发/, ['red hair']);
        hit(/蓝发|蓝色.*发/, ['blue hair']);
        hit(/粉发|粉色.*发/, ['pink hair']);
        hit(/紫发|紫色.*发/, ['purple hair']);
        hit(/绿发|绿色.*发/, ['green hair']);
        hit(/长发|及腰|披肩/, ['long hair']);
        hit(/短发|齐耳|利落.*发/, ['short hair']);
        hit(/双马尾|双马尾/, ['twintails']);
        hit(/马尾/, ['ponytail']);
        hit(/丸子头|盘发|发髻/, ['hair bun']);
        hit(/齐刘海|刘海|碎发|凌乱|乱发/, ['messy hair', 'bangs']);
        hit(/卷发|波浪发|微卷/, ['wavy hair']);
        hit(/直发/, ['straight hair']);
        hit(/蓝眼|蓝色.*眼|蓝眸/, ['blue eyes']);
        hit(/绿眼|绿色.*眼|碧眼/, ['green eyes']);
        hit(/红眼|红色.*眼|赤瞳/, ['red eyes']);
        hit(/金眼|金色.*眼|琥珀.*眼/, ['amber eyes']);
        hit(/紫眼|紫色.*眼/, ['purple eyes']);
        hit(/灰眼|灰色.*眼/, ['grey eyes']);
        hit(/异色瞳|异瞳/, ['heterochromia']);
        hit(/冷白|白皙|苍白|白皮/, ['pale skin']);
        hit(/小麦色|古铜|晒黑/, ['tan skin']);
        hit(/雀斑/, ['freckles']);

        // 服装 / 配饰
        hit(/校服|制服/, ['school uniform']);
        hit(/西装|正装|西服/, ['suit']);
        hit(/连衣裙|裙子|长裙|短裙/, ['dress']);
        hit(/百褶裙/, ['pleated skirt']);
        hit(/衬衫|衬衣/, ['shirt']);
        hit(/T恤|t恤|短袖/, ['t-shirt']);
        hit(/卫衣|连帽衫/, ['hoodie']);
        hit(/毛衣|针织/, ['sweater']);
        hit(/外套|夹克|风衣|大衣/, ['jacket', 'coat']);
        hit(/睡衣|睡裙|家居服/, ['pajamas']);
        hit(/浴巾|浴袍/, ['towel', 'bathrobe']);
        hit(/泳衣|泳装|比基尼/, ['swimsuit']);
        hit(/和服|浴衣/, ['kimono']);
        hit(/汉服/, ['hanfu']);
        hit(/旗袍/, ['qipao']);
        hit(/牛仔裤|牛仔/, ['jeans']);
        hit(/短裤/, ['shorts']);
        hit(/丝袜|连裤袜|黑丝|白丝/, ['pantyhose', 'stockings']);
        hit(/高跟鞋|高跟/, ['high heels']);
        hit(/靴子|长靴|短靴/, ['boots']);
        hit(/眼镜/, ['glasses']);
        hit(/银色.*耳|耳饰|耳钉|耳环/, ['earrings']);
        hit(/项链/, ['necklace']);
        hit(/项圈|choker/i, ['choker']);
        hit(/帽子|鸭舌帽|贝雷帽/, ['hat']);
        hit(/围巾/, ['scarf']);
        hit(/手套/, ['gloves']);
        hit(/舌钉/, ['tongue piercing']);
        hit(/唇钉/, ['lip piercing']);
        hit(/纹身/, ['tattoo']);
        // NSFW 场景：只在提示词明确写到时才补对应 tag（不主动加）。
        hit(/裸体|全裸|赤裸|没穿衣服|不穿衣服|脱光/, ['nude', 'intimate', 'couple']);
        hit(/半裸|只穿内衣/, ['topless', 'intimate']);
        hit(/情趣内衣|内衣|内裤|蕾丝/, ['lingerie', 'intimate']);
        hit(/乳房|胸部|乳头/, ['nipples', 'intimate']);
        hit(/做爱|性交|交合|插入|抽插|进入身体|\bdoi\b/i, ['sex', 'intimate', 'couple']);
        hit(/口交/, ['fellatio', 'intimate', 'couple']);
        hit(/高潮|射精|体液/, ['cum', 'intimate', 'couple']);
        hit(/前戏|调情|暧昧|亲热/, ['foreplay', 'intimate', 'couple']);
        hit(/缠绵|交缠|肌肤相贴|贴在一起|相拥|抱在怀里/, ['embrace', 'intimate', 'couple']);
        hit(/亲吻|接吻|舌吻|吻住/, ['kiss', 'intimate', 'couple']);
        hit(/喘息|娇喘|呼吸急促/, ['heavy breathing', 'intimate']);
        hit(/汗水|汗湿|体温|肌肤/, ['sweat', 'skin', 'intimate']);
        hit(/床上|床单|被子|枕边/, ['on bed', 'bedroom', 'intimate']);
        hit(/事后|余韵/, ['afterglow', 'intimate', 'couple']);

        // 表情 / 动作：只取一个主表情和一个主姿势，避免「angry, expressionless, smug,
        // standing, sitting, walking…」这种互相打架的 tag 把画面拆成多格。
        var exprAdded = false;
        if (!exprAdded && /哭|泪|流泪/.test(s)) { add('crying'); add('tears'); exprAdded = true; }
        if (!exprAdded && /生气|愤怒|恼/.test(s)) { add('angry'); exprAdded = true; }
        if (!exprAdded && /惊讶|吃惊|愣/.test(s)) { add('surprised'); exprAdded = true; }
        if (!exprAdded && /困|睡眼|打哈欠/.test(s)) { add('sleepy'); exprAdded = true; }
        if (!exprAdded && /冷漠|面无表情|冷淡/.test(s)) { add('expressionless'); exprAdded = true; }
        if (!exprAdded && /得意|坏笑|勾唇/.test(s)) { add('smug'); exprAdded = true; }
        if (!exprAdded && /笑|微笑|轻笑|大笑/.test(s)) { add('smile'); exprAdded = true; }
        if (/脸红|害羞|羞/.test(s)) add('blush');
        if (/看镜头|看向镜头|盯着你|望着你|直视/.test(s)) add('looking at viewer');
        else if (/看向别处|移开视线|侧目/.test(s)) add('looking away');
        if (/侧脸|侧颜/.test(s)) add('profile');
        if (/仰头|抬头/.test(s)) add('head tilt');
        if (/低头|垂眸/.test(s)) add('head down');
        if (/闭眼/.test(s)) add('closed eyes');
        var poseAdded = false;
        if (!poseAdded && /站着|站立|站起身|站在/.test(s)) { add('standing'); poseAdded = true; }
        if (!poseAdded && /坐着|坐下|坐在/.test(s)) { add('sitting'); poseAdded = true; }
        if (!poseAdded && /躺|躺下|躺着|卧倒|卧在|卧床|趴|趴着/.test(s)) { add('lying'); poseAdded = true; }
        if (!poseAdded && /倚|斜靠|靠在|靠着|靠墙|靠窗|靠门/.test(s)) { add('leaning'); poseAdded = true; }
        if (!poseAdded && /跪/.test(s)) { add('kneeling'); poseAdded = true; }
        if (!poseAdded && /走|行走/.test(s)) { add('walking'); poseAdded = true; }
        if (!poseAdded && /跑|奔跑/.test(s)) { add('running'); poseAdded = true; }
        hit(/回头|转身/, ['looking back']);
        hit(/拥抱|抱住|抱着/, ['hug']);
        hit(/牵手|十指相扣/, ['holding hands']);
        hit(/接吻|亲吻|吻/, ['kiss']);
        hit(/看书|阅读|读书/, ['reading', 'book']);
        hit(/看手机|刷手机|玩手机|手机/, ['smartphone']);
        hit(/对镜|镜子/, ['mirror', 'mirror selfie']);
        hit(/自拍/, ['selfie']);
        hit(/撑伞|雨伞/, ['umbrella']);
        hit(/抽烟|吸烟|香烟/, ['smoking', 'cigarette']);
        hit(/喝酒|酒杯|红酒|啤酒/, ['drinking', 'wine glass']);
        hit(/吃东西|吃饭|吃|食物|美食/, ['eating', 'food']);
        hit(/喝咖啡|咖啡/, ['coffee', 'cafe']);
        hit(/抱猫|猫/, ['cat']);
        hit(/抱狗|狗/, ['dog']);
        hit(/花|玫瑰/, ['flowers']);

        // 场景 / 时间 / 光线 / 天气
        hit(/卧室|房间|床上|床/, ['bedroom', 'indoors']);
        hit(/客厅|沙发/, ['living room', 'sofa']);
        hit(/厨房/, ['kitchen']);
        hit(/浴室|洗手间|淋浴|浴缸/, ['bathroom']);
        hit(/教室|校园|学校/, ['classroom', 'school']);
        hit(/图书馆/, ['library']);
        hit(/办公室|公司|工位/, ['office']);
        hit(/咖啡馆|咖啡店|咖啡厅/, ['cafe']);
        hit(/餐厅|饭店|食堂/, ['restaurant']);
        hit(/酒吧|夜店/, ['bar', 'nightclub']);
        hit(/街|马路|巷|路口/, ['street']);
        hit(/公园/, ['park']);
        hit(/海边|沙滩|海|海浪/, ['beach', 'ocean']);
        hit(/森林|树林|林间/, ['forest']);
        hit(/山|山顶|山间/, ['mountain']);
        hit(/湖|河边|河/, ['lake', 'river']);
        hit(/花园|庭院/, ['garden']);
        hit(/天台|屋顶/, ['rooftop']);
        hit(/阳台/, ['balcony']);
        hit(/泳池|游泳池/, ['pool']);
        hit(/神社|寺庙|寺院/, ['shrine', 'temple']);
        hit(/城堡|宫殿/, ['castle']);
        hit(/车里|车内|汽车/, ['car', 'interior']);
        hit(/地铁|公交|列车|火车|车站/, ['train', 'station']);
        hit(/酒店|旅馆/, ['hotel']);
        hit(/医院|病房/, ['hospital']);
        hit(/雪|下雪|积雪/, ['snow']);
        hit(/雨|下雨|雨天/, ['rain']);
        hit(/雾|薄雾/, ['fog']);
        hit(/风|微风/, ['wind']);
        hit(/夕阳|日落|黄昏/, ['sunset', 'golden hour']);
        hit(/日出|清晨|早晨|黎明/, ['sunrise', 'morning']);
        hit(/中午|正午|午后|下午/, ['day', 'afternoon']);
        hit(/傍晚/, ['evening']);
        hit(/夜|深夜|凌晨|午夜/, ['night']);
        hit(/关灯|熄灯/, ['night', 'dark', 'dim lighting']);
        hit(/黑暗|漆黑|暗/, ['dark', 'dim lighting']);
        hit(/微光|月光|月光下/, ['moonlight', 'dim lighting']);
        hit(/霓虹|霓虹灯/, ['neon lights']);
        hit(/烛光|蜡烛/, ['candlelight']);
        hit(/逆光/, ['backlight']);
        hit(/阳光|日光|自然光/, ['sunlight', 'soft lighting']);
        hit(/手机屏幕|屏幕光/, ['screen light']);

        // 镜头 / 构图
        hit(/特写|近景|靠近镜头|面部特写/, ['close-up']);
        hit(/全身|全身照/, ['full body']);
        hit(/半身|上半身/, ['upper body']);
        hit(/俯拍|从上往下|俯视/, ['from above']);
        hit(/仰拍|从下往上|仰视/, ['from below']);
        hit(/背影|从背后|身后/, ['from behind']);
        hit(/过肩/, ['over-the-shoulder']);
        hit(/广角|全景/, ['wide shot']);
        hit(/景深|虚化|散景/, ['depth of field', 'bokeh']);
        // 不强行补 upper body / cinematic lighting：日常随手拍和空景被统一裁成半身像、棚拍光会很不自然，
        // 景别和光线交给场景描述或提示词预设决定。
        // 保留提示词里已经写好的英文 tag（画师串 / 质量 / 外貌 / 服装等），
        // 只把中文部分翻译成 tag，避免本地转换把用户原来的英文风格整体丢掉。
        s.split(/[\n,，。；;]+/).forEach(function (seg) {
            seg = String(seg || '').trim();
            if (!seg || seg.length > 140) return;
            if (!/[a-z]/i.test(seg)) return;
            if (!/^[\x20-\x7E]+$/.test(seg)) return;
            add(seg);
        });
        return out.join(', ');
    }

    // 中文画面 → 英文 Danbooru tag。NAI 只认英文 tag，本地词表会丢掉「木质茶几/
    // 星巴克杯/日语备注/海湾夜景」这类具体细节，所以优先让主文本模型改写一次；
    // 主 API 不可用时再退回 localTags。这样重 roll 改提示词才会真正生效。
    var NAI_ROSTER_KEY = 'nano_nai_roster_v1';
    var NAI_LOOK_CACHE_KEY = 'nano_nai_look_cache_v1';
    function hashLookText(s) {
        var t = String(s || '');
        var h = 0;
        for (var i = 0; i < t.length; i++) h = ((h << 5) - h + t.charCodeAt(i)) | 0;
        return String(h >>> 0);
    }
    // 把聊天设置里的中文外貌转成一次英文固定 tag，并按原文 hash 缓存。
    // 原文不变就一直复用同一套 tag；你改设定后 hash 变了才重新生成。
    function asksExposureInText(text) {
        var s = String(text || '');
        s = s.replace(/(?:不要|不能|不许|禁止|不得|没有|别|不|未)\s*(?:敞开|敞着|解开|露出|脱掉|脱下|裸露|拉开拉链|半裸|赤膊)/g, '');
        return /(?:敞开|敞着|衣襟.{0,2}开|没拉上?拉链|拉链没拉|拉开.{0,4}(?:拉链|衣|外套|衬衫)|没扣|解开.{0,4}(?:扣子?|衬衫|衣)|脱掉.{0,4}(?:上衣|衬衫|衣服|外套)|脱下.{0,4}(?:上衣|衬衫|衣服|外套)|裸露|赤膊|半裸|裸上身|露出.{0,6}(?:腹肌|胸肌|胸口|上身|锁骨|腰腹)|腹肌|八块腹肌|shirtless|topless|\bnude\b|\bnaked\b|unbuttoned|open[\s-]*(?:shirt|jacket|coat|clothes)|bare[\s-]*(?:chest|torso)|\babs\b|six[\s-]*pack|midriff|exposed[\s-]*(?:chest|abs|midriff))/i.test(s);
    }
    function stripExposureTags(text) {
        return String(text || '').split(',').map(function (t) { return t.trim(); }).filter(function (t) {
            if (!t) return false;
            var low = t.toLowerCase().replace(/^[\(（\s]+|[\)）\s]+$/g, '').replace(/\s*:\s*[\d.]+$/, '').trim();
            if (/^(?:shirtless|topless|nude|naked|bare ?chest|bare ?torso|exposed ?(?:chest|abs|midriff|skin)|abs(?: visible)?|defined abs|toned abs|six[- ]pack(?: abs)?|muscular(?: male)?|muscled|pectorals|open ?(?:shirt|jacket|coat|clothes|clothing|collar)|unbuttoned(?: (?:shirt|jacket|coat))?|half[- ]open (?:shirt|jacket|coat)|shirt open|jacket open|clothes open|shirt lift|clothes lift|midriff|partially undressed|undressing|undressed)$/i.test(low)) return false;
            if (/(?:^|[\s(（])(?:shirtless|topless|open shirt|open jacket|open clothes|unbuttoned|bare chest|bare torso|exposed chest|midriff|muscular)\b|\b(?:abs|six-pack|nude|naked)\b/i.test(t)) return false;
            return true;
        }).join(', ');
    }
    async function ensureLookTags(source, opts) {
        var text = String(source || '').trim();
        if (!text) return '';
        var sourceAllowsExposure = asksExposureInText(text);
        if (!/[\u3400-\u9fff]/.test(text)) return sourceAllowsExposure ? text : stripExposureTags(text);
        var cache = {};
        try { cache = JSON.parse(localStorage.getItem(NAI_LOOK_CACHE_KEY) || '{}') || {}; } catch (e) { cache = {}; }
        var key = hashLookText(text);
        if (cache[key]) {
            var cached = String(cache[key]);
            return sourceAllowsExposure ? cached : stripExposureTags(cached);
        }
        try {
            var out = await rewriteForNai(text, { characterOnly: true, useNaiTagApi: !!(opts && opts.useNaiTagApi) });
            var clean = sanitizeEnglishTagLine(out) || out;
            if (clean && !/[\u3400-\u9fff]/.test(clean)) {
                if (!sourceAllowsExposure) clean = stripExposureTags(clean);
                // 本地词表兜底不算正式翻译，不缓存，下次继续尝试模型。
                if (clean !== characterTags(text)) {
                    cache[key] = clean;
                    try { localStorage.setItem(NAI_LOOK_CACHE_KEY, JSON.stringify(cache)); } catch (e) {}
                }
                return clean;
            }
        } catch (e) {}
        var fallback = characterTags(text) || text;
        return sourceAllowsExposure ? fallback : stripExposureTags(fallback);
    }
    function readNaiRoster() {
        try {
            var raw = localStorage.getItem(NAI_ROSTER_KEY);
            var d = raw ? JSON.parse(raw) : null;
            if (!d || typeof d !== 'object') d = {};
            var a = (d.tagApi && typeof d.tagApi === 'object') ? d.tagApi : {};
            var chars = Array.isArray(d.characters) ? d.characters : [];
            return {
                tagApi: {
                    enabled: !!a.enabled,
                    url: String(a.url || ''),
                    key: String(a.key || ''),
                    model: String(a.model || '')
                },
                characters: chars.filter(function (c) { return c && typeof c === 'object'; }).map(function (c) {
                    return {
                        id: String(c.id || ''),
                        role: c.role === 'user' ? 'user' : (c.role === 'npc' ? 'npc' : 'char'),
                        name: String(c.name || ''),
                        aliases: Array.isArray(c.aliases) ? c.aliases.map(function (x) { return String(x || '').trim(); }).filter(Boolean) : [],
                        tags: String(c.tags || ''),
                        include: c.include !== false
                    };
                })
            };
        } catch (e) {
            return { tagApi: { enabled: false, url: '', key: '', model: '' }, characters: [] };
        }
    }
    function textHasName(text, name) {
        name = String(name || '').trim();
        if (!name) return false;
        if (/^[\x00-\x7F]+$/.test(name)) {
            var re = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            return new RegExp('(^|[^A-Za-z0-9_])' + re + '([^A-Za-z0-9_]|$)', 'i').test(text);
        }
        return text.indexOf(name) >= 0;
    }
    // 把 NAI 角色表合并进 NanoFaceLock 已经解析出的 char/user：
    //  · char/user 的外貌始终以聊天设置为准（生图设置页只是直接编辑最近聊天的聊天设置）。
    //  · NPC 只有名字/别名出现在画面描述里、且「出现时加入」打开时，才追加 char_caption。
    function applyNaiRoster(characters, prompt) {
        var roster = readNaiRoster();
        var list = Array.isArray(characters) ? characters.slice() : [];
        var text = String(prompt || '');
        // 只按「画面描述」匹配 NPC，不要被后面的【最近的对话上下文】误触发：
        // 上下文里提到的人不等于这张图里要出现的人。
        var sceneText = text;
        var ctxIdx = sceneText.indexOf('【最近的对话上下文');
        if (ctxIdx >= 0) sceneText = sceneText.slice(0, ctxIdx);
        // 明确「无人，只拍场景」时不要塞 NPC 进去。
        if (/无人[，,]?\s*只拍场景|不要画人/.test(sceneText)) return list;
        var seen = {};
        list.forEach(function (c) {
            var n = String((c && c.name) || '').trim().toLowerCase();
            if (n) seen[n] = 1;
        });
        (roster.characters || []).forEach(function (e) {
            if (!e || e.role !== 'npc' || e.include === false) return;
            var tags = String(e.tags || '').trim();
            if (!tags) return;
            var names = [e.name].concat(e.aliases || []).map(function (x) { return String(x || '').trim(); }).filter(Boolean);
            if (!names.length) return;
            var hit = names.some(function (n) { return textHasName(sceneText, n); });
            if (!hit) return;
            var nm = String(e.name || names[0]).trim();
            var key = nm.toLowerCase();
            if (seen[key]) return;
            list.push({ name: nm, isUser: false, prompt: tags });
            seen[key] = 1;
        });
        return list;
    }
    function sanitizeEnglishTagLine(text) {
        var s = String(text || '');
        s = s.replace(/```[a-zA-Z]*/g, '').replace(/^tags?\s*[:：]\s*/i, '');
        // 去掉中文角色名/中文括注，但保留英文 tag。
        s = s.replace(/[（(][^）)]*[\u3400-\u9fff][^）)]*[）)]/g, '');
        s = s.replace(/[\u3400-\u9fff]+/g, '');
        s = s.replace(/[，、；]/g, ',').replace(/\s*\n+\s*/g, ', ');
        return s.split(',').map(function (t) { return t.trim(); }).filter(function (t) {
            return t && /[a-z]/i.test(t);
        }).join(', ').replace(/,\s*,+/g, ',').replace(/^,\s*|,\s*$/g, '').trim();
    }
    async function rewriteForNai(input, opts) {
        var src = String(input == null ? '' : input).trim();
        if (!src) return '';
        // 已经是英文 tag / 自然语言时不再多调一次文本 API。
        if (!/[\u3400-\u9fff]/.test(src)) return src;
        opts = opts || {};
        try {
            var cfg = await getConfig();
            // 副 API 只给「线下 NAI 文生图」使用（opts.useNaiTagApi=true）。
            // 线上聊天 / 生图室 / GPT 都走主 API 或原逻辑，不偷偷调用线下的副 API。
            var useTagApi = !!(opts && opts.useNaiTagApi);
            var rosterApi = useTagApi ? readNaiRoster().tagApi : { enabled: false, url: '', key: '', model: '' };
            var rosterOn = !!(useTagApi && rosterApi.enabled && rosterApi.url && rosterApi.key);
            var legacyOn = !!(useTagApi && cfg && cfg.imgTagEnabled && cfg.imgTagUrl && cfg.imgTagKey);
            var base = String((rosterOn ? rosterApi.url : (legacyOn ? cfg.imgTagUrl : cfg.mainUrl)) || '').trim();
            var key = String((rosterOn ? rosterApi.key : (legacyOn ? cfg.imgTagKey : cfg.mainKey)) || '').trim();
            var model = String(((rosterOn && rosterApi.model) || (legacyOn && cfg.imgTagModel) || cfg.mainModel) || '').trim();
            if (base && key) {
                base = base.replace(/\/+$/, '').replace(/\/chat\/completions$/i, '');
                if (!/(?:\/v1|\/openai)$/i.test(base)) base += '/v1';
                var castLines = (Array.isArray(opts.characters) ? opts.characters : []).map(function (c) {
                    return (c && c.isUser ? 'user' : 'char') + (c && c.name ? ('「' + c.name + '」') : '') + '：' + String((c && c.prompt) || '');
                }).filter(function (line) { return line && !/:$/.test(line); }).join('\n');
                var sys = opts.characterOnly
                    ? ('你是 Danbooru / NovelAI 人物外貌 tag 工程师。把下面的中文人物外貌设定改写成一行英文 tag，用英文逗号分隔。\n'
                        + '必须逐项保留所有外貌细节：性别、发色、发型、发长、瞳色、肤色、脸型、耳钉/耳环/穿刺/项链/戒指/纹身/眼镜、体型、服装与配饰。\n'
                        + '不能漏掉耳钉、首饰、发色等任何一项；不能把「棕色头发」改成红色，颜色必须准确。\n'
                        + '服装与身体必须克制：默认衣着完整、扣好/拉好；除非原文明确写到敞开、脱下或裸露，禁止擅自添加 shirtless、topless、open shirt、open jacket、open clothes、unbuttoned、abs、muscular、bare chest、exposed chest、midriff 等暴露或肌肉 tag；也不要主动编造腹肌/肌肉描写。\n'
                        + '不要写场景、地点、动作、镜头、表情、光线；不要输出画师串、质量词、模型名或参数；不要输出中文、解释、引号、换行、字幕、水印、logo。')
                    : (opts.hasCastCaptions
                        ? ('你是 Danbooru / NovelAI 生图 tag 工程师。把下面的中文画面描述改写成一行英文 base tag，用英文逗号分隔。\n'
                            + '角色外貌已经由单独的 char_caption 提供：这里只写画面本身——人数、动作、表情、互动、场景、地点、关键道具、镜头、构图、光线、时间、氛围。\n'
                            + '不要在 base tag 里重复或改写发色、发型、瞳色、肤色、耳钉、首饰、服装等外貌细节；画面里没有的人不要写。\n'
                            + '必须是可拍摄的具体画面：保留原描述里的地点、物件、动作和互动；不要只写心情、氛围或抽象形容。\n'
                            + '方括号【】里是拍摄约束，只用来决定取舍，不要把它们本身复述成 tag。\n'
                            + '服装只按原文写：原文没有写敞开、脱下或裸露时，保持完整着装；禁止擅自添加 open shirt、open jacket、open clothes、unbuttoned、shirtless、topless、abs、muscular、bare chest、exposed chest、midriff 等 tag，也不要主动加腹肌/肌肉描写。\n'
                            + '不要输出画师串、质量词、模型名或参数（这些由代码单独拼接）。\n'
                            + '不要只输出 1girl/solo/upper body 这种空模板；不要输出中文、解释、引号、换行、字幕、水印、logo。')
                        : ('你是 Danbooru / NovelAI 生图 tag 工程师。把下面的中文画面描述改写成一行英文 tag，用英文逗号分隔。\n'
                            + '必须保留画面中实际出现的内容：人数与性别、发型/发色/瞳色、服装、动作/表情、地点、关键道具、镜头、构图、光线、时间、氛围。\n'
                            + '纯场景（例如窗边茶几、咖啡杯、海湾夜景）不要硬加人物；画面里没有的人不要写。人物性别、发色、服装禁止互换。\n'
                            + '必须是可拍摄的具体画面：原描述里写了地点、物件、动作时必须在 tag 里出现；不要只写心情、氛围或抽象形容。\n'
                            + '方括号【】里是拍摄约束，只用来决定取舍，不要把它们本身复述成 tag。\n'
                            + '服装只按原文写：原文没有写敞开、脱下或裸露时，保持完整着装；禁止擅自添加 open shirt、open jacket、open clothes、unbuttoned、shirtless、topless、abs、muscular、bare chest、exposed chest、midriff 等 tag，也不要主动加腹肌/肌肉描写。\n'
                            + '不要输出画师串、质量词、模型名或参数（这些由代码单独拼接）。\n'
                            + '不要只输出 1girl/solo/upper body 这种空模板；不要输出中文、解释、引号、换行、字幕、水印、logo。'));
                var usr = opts.characterOnly
                    ? ('人物外貌设定：\n' + src)
                    : ((castLines ? ('人物设定：\n' + castLines + '\n') : '') + '画面描述：\n' + src);
                var extSignal = opts && opts.signal;
                throwIfAborted(extSignal);
                var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
                var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 12000) : null;
                var resp;
                function onExtAbort() { try { if (ctrl) ctrl.abort(); } catch (e) {} }
                if (extSignal && extSignal.addEventListener) extSignal.addEventListener('abort', onExtAbort, { once: true });
                try {
                    resp = await fetch(base + '/chat/completions', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
                        body: JSON.stringify({
                            model: model || 'gpt-4o-mini',
                            messages: [{ role: 'system', content: sys }, { role: 'user', content: usr }],
                            max_tokens: 340,
                            temperature: 0.3,
                            stream: false
                        }),
                        signal: ctrl ? ctrl.signal : (extSignal || undefined)
                    });
                } finally {
                    if (timer) clearTimeout(timer);
                    try { if (extSignal && extSignal.removeEventListener) extSignal.removeEventListener('abort', onExtAbort); } catch (e) {}
                }
                if (resp && resp.ok) {
                    var data = await resp.json();
                    var text = (data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
                    text = sanitizeEnglishTagLine(text);
                    // 只要模型在道歉/拒绝，就当改写失败，避免把拒绝话术当成 tag 发给 NAI。
                    if (text && /(?:i'?m sorry|i cannot|i can'?t|unable to|as an ai|sorry,)/i.test(text)) {
                        return localTags(src);
                    }
                    if (text && !asksExposureInText(src)) text = sanitizeEnglishTagLine(stripExposureTags(text));
                    if (text && /[a-z]/i.test(text)) return text.slice(0, 1200);
                }
            }
        } catch (e) {
            if (isAbortError(e) || (opts && opts.signal && opts.signal.aborted)) throw abortError();
        }
        return localTags(src);
    }

    // 角色 char_caption 已经承载外貌时，base 里要把外貌/服装/配饰全部剔掉，避免双人串衣服、串发色。
    // 注意不能误删动作/景别：closed eyes、full body 这类是画面状态，不是外貌。
    var CAST_TRAIT_BASIC = /\b(?:hair(?:ed)?|eyes?|skin|freckles|heterochromia|beard|mustache|eyebrows?|eyelashes?)\b/i;
    var CAST_TRAIT_FULL = /\b(?:hair(?:ed)?|eyes?|skin|freckles|heterochromia|beard|mustache|eyebrows?|eyelashes?|earrings?|necklace|piercings?|choker|tattoo|glasses|hat|scarf|gloves?|sweaters?|dress|shirts?|skirts?|uniform|suit|hoodie|coat|jacket|jeans|shorts|stockings?|pantyhose|boots?|heels|swimsuit|bikini|kimono|qipao|hanfu|outfit|clothes|clothing|slim|curvy|muscular|tall|petite|body|build|height)\b/i;
    var CAST_STATE_KEEP = /^(?:closed eyes|half[- ]closed eyes|wide eyes|rolling eyes|eye contact|looking (?:at|away|down|up|back)|open mouth|parted lips|biting lip|full body|upper body|lower body|cowboy shot|medium shot|from above|from below|from behind)$/i;
    var CAST_DROP_TAG = /^(?:solo|upper body|full body|close-up|cinematic lighting|detailed|depth of field|looking at viewer|looking away|standing|sitting|lying|walking|running|kneeling|smile|crying|angry|blush|surprised|sleepy|expressionless|smug|head tilt|head down|closed eyes|profile)$/i;
    function cleanCharacterTags(raw, keepActions) {
        var parts = String(raw || '').split(',');
        var out = [], seen = {}, gender = '', hasGender = false;
        parts.forEach(function (part) {
            var t = String(part || '').trim();
            if (!t) return;
            if (/^(?:1girl|2girls|multiple girls)$/i.test(t)) { if (!gender) gender = 'female'; return; }
            if (/^(?:1boy|2boys|multiple boys)$/i.test(t)) { if (!gender) gender = 'male'; return; }
            if (/^(?:male|female)$/i.test(t)) hasGender = true;
            if (/^(?:solo|upper body|full body|close-up|depth of field)$/i.test(t)) return;
            if (!keepActions && CAST_DROP_TAG.test(t)) return;
            if (!seen[t]) { seen[t] = 1; out.push(t); }
        });
        if (gender && !hasGender) out.unshift(gender);
        return out.join(', ');
    }
    function characterTags(input) {
        return cleanCharacterTags(localTags(input));
    }
    function normalizeCharacters(list, nai) {
        var arr = Array.isArray(list) ? list : [];
        return arr.map(function (c) {
            var raw = String(c && (c.prompt || c.caption) || '').trim();
            if (!raw) return null;
            var prompt = raw;
            var keepActions = !!(c && c.keepActions);
            // NAI 的中文外貌不要在这里用本地词表硬翻：本地词表会丢掉耳钉、把棕色
            // 发色译错。保留中文，稍后用主文本模型逐角色改写成英文 tag。
            if (!/[\u3400-\u9fff]/.test(raw) && !asksExposureInText(raw)) prompt = stripExposureTags(raw);
            if (nai && !/[\u3400-\u9fff]/.test(prompt)) {
                prompt = cleanCharacterTags(prompt, keepActions);
                if (!asksExposureInText(raw)) prompt = stripExposureTags(prompt);
            }
            return { name: String(c && c.name || ''), isUser: !!(c && c.isUser), prompt: prompt, keepActions: keepActions };
        }).filter(function (c) { return c && c.prompt; });
    }

    // 逐个角色把中文外貌改写成英文 tag。必须保留发色 / 发型 / 瞳色 / 耳钉 /
    // 首饰 / 纹身 / 服装等细节，且不能把一个人的特征混到另一个人身上。
    async function rewriteCastForNai(cast, opts) {
        var arr = Array.isArray(cast) ? cast : [];
        if (!arr.length) return arr;
        var useTagApi = !!(opts && opts.useNaiTagApi);
        var out = await Promise.all(arr.map(async function (c) {
            var raw = String(c && c.prompt || '').trim();
            if (!raw) return c;
            var origGender = /男|男生|男孩|男性|男人|少年|\bmale\b|\bboy\b|\bman\b/i.test(raw) ? 'male'
                : (/女|女生|女孩|女性|女人|少女|\bfemale\b|\bgirl\b|\bwoman\b/i.test(raw) ? 'female' : '');
            var tags = '';
            try {
                tags = /[\u3400-\u9fff]/.test(raw) ? await rewriteForNai(raw, { characterOnly: true, useNaiTagApi: useTagApi, signal: opts && opts.signal }) : raw;
            } catch (e) {
                if (isAbortError(e) || (opts && opts.signal && opts.signal.aborted)) throw abortError();
                tags = '';
            }
            tags = cleanCharacterTags(String(tags || '').trim(), !!(c && c.keepActions));
            if (!tags || /[\u3400-\u9fff]/.test(tags)) tags = characterTags(raw) || raw;
            if (!asksExposureInText(raw)) tags = stripExposureTags(tags);
            if (origGender && !new RegExp('\\b' + origGender + '\\b', 'i').test(tags)) tags = origGender + ', ' + tags;
            return { name: c.name, isUser: !!c.isUser, prompt: tags };
        }));
        return out;
    }
    function castBlock(chars) {
        if (!chars || !chars.length) return '';
        var lines = chars.map(function (c) {
            var role = c.isUser ? 'user（用户本人）' : 'char（角色）';
            var name = c.name ? ('「' + c.name + '」') : '';
            return '- ' + role + name + '：' + c.prompt;
        });
        return '【人物设定 · 严格对应，禁止混用】\n' + lines.join('\n') +
            '\n每个角色的性别、发色、发型、瞳色和服装只属于该角色本人，禁止互换，也禁止把不同角色的特征合并到同一个人身上。必须以【主体锁定】为准：画面里只出现被点名的人，画面描述里的名字分别对应各自本人；禁止把 user 的脸画成 char，也禁止把 char 的脸画成 user。';
    }
    function castGenderCount(chars) {
        var male = 0, female = 0;
        (chars || []).forEach(function (c) {
            var p = String(c && c.prompt || '');
            if (/男|男生|男孩|男性|男人|少年|\bmale\b|\bboy\b|\bman\b/i.test(p)) male++;
            else if (/女|女生|女孩|女性|女人|少女|\bfemale\b|\bgirl\b|\bwoman\b/i.test(p)) female++;
        });
        return { male: male, female: female };
    }
    function syncCastComposition(text, chars) {
        var g = castGenderCount(chars);
        var total = g.male + g.female;
        if (total <= 1) return text;
        var comp = (g.male && g.female)
            ? (g.male === 1 && g.female === 1 ? '1girl, 1boy' : (g.female + (g.female === 1 ? 'girl' : 'girls') + ', ' + g.male + (g.male === 1 ? 'boy' : 'boys')))
            : (g.female ? (g.female + (g.female === 1 ? 'girl' : 'girls')) : (g.male + (g.male === 1 ? 'boy' : 'boys')));
        var parts = String(text || '').split(',').map(function (t) { return String(t || '').trim(); }).filter(function (t) {
            return t && !/^(?:1girl|1boy|2girls|2boys|multiple girls|multiple boys|solo)$/i.test(t);
        });
        return comp + (parts.length ? (', ' + parts.join(', ')) : '');
    }
    function detectComicIntent(text) {
        return /(?:comic|manga|4koma|multi[-\s]?panel|multiple views|split screen|panel layout|storyboard|collage|montage|filmstrip|连环画|多格|分镜|条漫|四格|漫画)/i.test(String(text || ''));
    }
    function stripMultiPanelTags(text) {
        return String(text || '').split(',').map(function (t) { return String(t || '').trim(); }).filter(function (t) {
            return t && !/^(?:comic|manga|4koma|multiple views|split screen|panel layout|storyboard|collage|montage|filmstrip|sequence|multiple scenes|分镜|多格|连环画|拼图)$/i.test(t);
        }).join(', ');
    }
    var SCENE_TIME_TAGS = ['sunrise', 'sunset', 'dawn', 'morning', 'noon', 'afternoon', 'evening', 'night', 'midnight', 'day', 'daylight', 'golden hour'];
    function collapseSceneTimeTags(text) {
        var kept = false;
        return String(text || '').split(',').map(function (t) { return String(t || '').trim(); }).filter(function (t) {
            if (!t) return false;
            var low = t.toLowerCase();
            if (SCENE_TIME_TAGS.indexOf(low) < 0) return true;
            if (kept) return false;
            kept = true;
            return true;
        }).join(', ');
    }
    function stripCastAppearance(text, castCount, full) {
        var s = String(text || '');
        if (!s) return s;
        var traitRe = full ? CAST_TRAIT_FULL : CAST_TRAIT_BASIC;
        return s.split(',').map(function (part) {
            return String(part || '').trim();
        }).filter(function (t) {
            if (!t) return false;
            if (CAST_STATE_KEEP.test(t)) return true;
            if (traitRe.test(t)) return false;
            if (castCount > 1 && /^solo$/i.test(t)) return false;
            return true;
        }).join(', ');
    }
    async function generate(prompt, opts) {
        opts = opts || {};
        throwIfAborted(opts.signal);
        var baseCfg = await getConfig();
        var cfg = opts && opts.overrideConfig ? Object.assign({}, baseCfg || {}, opts.overrideConfig) : baseCfg;
        if (!cfg) throw new Error('未配置 API');
        if (opts && opts.overrideConfig) {
            var __om = String(opts.overrideConfig.imgModel || opts.overrideConfig.imgNaiModelCustom || '').trim();
            if (__om) { cfg.imgModel = __om; cfg.imgNaiModelCustom = __om; cfg.imgNaiModel = __om; }
        }
        var mode = String(cfg.imgApiMode || 'openai').toLowerCase();
        var isNaiMode = mode.indexOf('nai-') === 0;
        var rawUrl = String(cfg.imgUrl || '').trim();
        var key = String(cfg.imgKey || '').trim();
        // 不内置模型：直连/代理只认手填的模型 ID；中转站/通用以实际选中的模型为准。
        var directOrProxy = (mode === 'nai-direct' || mode === 'nai-proxy');
        var model = resolveModel(cfg);
        if (!key && mode !== 'nai-proxy') throw new Error('请先在 API → 生图里填写 Key');
        if (!model) throw new Error(directOrProxy
            ? 'NovelAI 直连/代理请在「NovelAI 参数设置」里填写模型 ID'
            : '请先在 API → 生图里配置地址、Key 和模型');
        if (mode === 'nai-direct' && !rawUrl) rawUrl = 'https://image.novelai.net';
        if (!isNaiMode && !rawUrl) throw new Error('请先在 API → 生图里配置地址、Key 和模型');

        var isNai = isNaiConfig(cfg, model);
        // NAI 请求体里的模型直接用上面解析出来的实际模型，避免 buildPayload 又读到旧的自定义模型。
        var bodyCfg = cfg;
        if (isNai) {
            bodyCfg = {};
            for (var bk in cfg) { if (Object.prototype.hasOwnProperty.call(cfg, bk)) bodyCfg[bk] = cfg[bk]; }
            bodyCfg.imgNaiModelCustom = model;
            bodyCfg.imgNaiModel = model;
        }
        var prompts = {};
        try { prompts = await getPrompts(); } catch (e) { prompts = {}; }
        if (opts && opts.overridePrompts) {
            prompts = {
                positive: (opts.overridePrompts.positive && opts.overridePrompts.positive.length)
                    ? opts.overridePrompts.positive
                    : (prompts && prompts.positive) || [],
                negative: (opts.overridePrompts.negative && opts.overridePrompts.negative.length)
                    ? opts.overridePrompts.negative
                    : (prompts && prompts.negative) || []
            };
        }
        var positive = joinPrompt(prompts && prompts.positive);
        // 生图室自己的反面词要单独传给 NAI / 不支持 negative_prompt 的模型，
        // 绝不能像以前那样拼进正面提示词（否则 lowres / blurry / ugly 反而变成正向词）。
        var negative = mergePrompt(opts.negative, joinPrompt(prompts && prompts.negative));
        var finalPrompt = String(prompt || '').trim();
        // 画师串 / 质量词是「风格层」，不参与下面的 tag 改写：改写模型会动权重和顺序，
        // 还可能把 0.9::artist xxx:: 拆坏。调用方如果已经拼进来，先抽出来，等 tag 改完再放回最前面。
        if (positive && finalPrompt.indexOf(positive) >= 0) {
            finalPrompt = finalPrompt.replace(positive, '')
                .replace(/^\s*,\s*/, '').replace(/\s*,\s*(?=,)/g, '').replace(/,\s*$/, '').trim();
        }

        var cast = normalizeCharacters(opts.characters, isNai);
        var useNaiTagApi = opts.useNaiTagApi === true;
        // NAI 角色表：聊天 / 生图室 / 线下的 prompt 里出现 NPC 名字时补 char_caption。
        // 对重名做过去重，重复调用不会加两次；GPT 不读角色表。
        if (isNai) {
            var castBefore = cast.length;
            try { cast = applyNaiRoster(cast, finalPrompt); } catch (e) {}
            // 角色表补了人，就把「不要加入名单之外的人」这条约束放宽，避免 base 和 char_caption 互相打架。
            if (cast.length > castBefore) {
                finalPrompt = finalPrompt.replace(/[，,]?\s*不要加入名单之外的人[。.]?/g, '。');
            }
        }
        // V4 才有 char_captions 能承载外貌；V3/未知中转仍要把外貌留在 base 里。
        var v4Cast = !!(window.NanoNai && NanoNai.isV4 && NanoNai.isV4(model));
        if (cast.length) {
            if (isNai) {
                // 关键：中文外貌先在生成前用主文本模型逐角色改写，不能只用本地词表。
                // 否则 user 的「棕色头发」会被译成红发、char 的「满耳耳钉」会整条丢失。
                try { cast = await rewriteCastForNai(cast, { useNaiTagApi: useNaiTagApi, signal: opts.signal }); } catch (e) { if (isAbortError(e) || (opts.signal && opts.signal.aborted)) throw abortError(); }
                opts.characters = cast;
                finalPrompt = syncCastComposition(stripCastAppearance(finalPrompt, cast.length, v4Cast), cast);
            } else if (finalPrompt.indexOf('【人物设定 · 严格对应') < 0) {
                finalPrompt = castBlock(cast) + '\n' + finalPrompt;
            }
            opts.characters = cast;
        }
        var allowComic = detectComicIntent(positive) || !!opts.allowComic;
        if (opts.singleScene && !allowComic) {
            if (isNai) {
                finalPrompt = stripMultiPanelTags(finalPrompt);
                finalPrompt = collapseSceneTimeTags(finalPrompt);
            } else if (finalPrompt.indexOf('【单张画面】') < 0) {
                finalPrompt += '\n【单张画面】只画一个瞬间，不要分镜、多格、连环画、拼图或电影分镜。';
            }
        }
        // NAI 只认英文 tag：中文提示词先交给主模型改写成 tag，保留具体场景/道具/
        // 性别和动作；主 API 不可用时才退回本地词表。这样修改提示词后重 roll 才会变。
        if (isNai && /[\u3400-\u9fff]/.test(finalPrompt) && opts.rewritePrompt !== false) {
            try {
                finalPrompt = await rewriteForNai(finalPrompt, { characters: cast, hasCastCaptions: v4Cast && cast.length > 0, useNaiTagApi: useNaiTagApi, signal: opts.signal });
            } catch (e) {
                if (isAbortError(e) || (opts.signal && opts.signal.aborted)) throw abortError();
                finalPrompt = localTags(finalPrompt) || finalPrompt;
            }
        }
        throwIfAborted(opts.signal);
        var faceRefs = Array.isArray(opts.faceRefs) ? opts.faceRefs.filter(function (x) { return !!x; }) : [];
        var faceRef = String(opts.faceRef || faceRefs[0] || '');
        if (!faceRefs.length && faceRef) faceRefs = [faceRef];
        // 只裁出面部区域再发给生图接口：脸按设置里的锁脸参考图保持一致，姿势/视角/衣服/动作/场景全部交给提示词变化。
        if (faceRefs.length) {
            faceRefs = await Promise.all(faceRefs.map(function (r) { return cropFaceRefToFace(r); }));
            faceRef = faceRefs[0] || '';
        } else if (faceRef) {
            faceRef = await cropFaceRefToFace(faceRef);
        }
        if (faceRefs.length && !isNai) {
            if (!/face lock|same face|consistent facial|character reference/i.test(finalPrompt)) {
                finalPrompt += ', same face, consistent facial features, same hairstyle, character reference, (face lock:1.2)';
            }
            if (!/(锁脸|参考图是|保持.{0,8}脸)/.test(finalPrompt)) {
                finalPrompt += '\n【锁脸】参考图只用于锁定人物五官、脸型、发型和肤色；视角、镜头、服装、动作、姿势、表情、背景和场景必须按本次画面描述重新生成，可以完全不同，禁止照搬参考图的姿势/衣服/场景。';
            }
        }

        // tag 改写完成后再把画师串 / 质量词放到最后，保持和插件一致：
        // 先场景内容，再角色 char_caption，最后才是画师串/质量词。
        if (positive && finalPrompt.indexOf(positive) < 0) {
            finalPrompt = finalPrompt ? (finalPrompt + ', ' + positive) : positive;
        }

        var width = 1024, height = 1024;
        if (isNai) {
            width = Number(cfg.imgNaiWidth) || 832;
            height = Number(cfg.imgNaiHeight) || 1216;
        } else {
            var sizeWanted = opts.size || cfg.imgSize || '1024x1024';
            var wh = String(sizeWanted).match(/(\d+)\s*[x×]\s*(\d+)/i) || [];
            width = Number(wh[1]) || 1024;
            height = Number(wh[2]) || 1024;
        }
        var size = width + 'x' + height;
        var nearestOpenAiSize = function (w, h) {
            if (!w || !h || Math.abs(Math.log(w / h)) < 0.08) return '1024x1024';
            return w > h ? '1536x1024' : '1024x1536';
        };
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
            // 有锁脸参考图时，把它作为 NAI img2img 底图，让 NAI 真正读到这张脸。
            var naiOpts = opts;
            // 只有单张参考图才用 img2img；双人参考是程序拼的合影底图，直接当底图
            // 容易把两人画成拼贴，双人仍交给 char_captions 描述。
            if (faceRef && faceRefs.length <= 1 && /^data:image\//i.test(String(faceRef))) {
                naiOpts = {};
                for (var ok in opts) { if (Object.prototype.hasOwnProperty.call(opts, ok)) naiOpts[ok] = opts[ok]; }
                naiOpts.initImage = faceRef;
                // 参考图已裁成脸部；降低重绘强度，只保留五官，不让它锁死原图的姿势/衣服/场景/视角。
                if (naiOpts.strength == null) naiOpts.strength = 0.42;
            }
            var naiBody = buildNaiBody(bodyCfg, finalPrompt, negative, width, height, naiOpts);
            var naiResp;
            var naiHeaders = {
                'Content-Type': 'application/json',
                'Accept': 'application/zip, image/*, application/json'
            };
            if (key) naiHeaders['Authorization'] = 'Bearer ' + key;
            throwIfAborted(opts.signal);
            try {
                naiResp = await fetch(endpoint, {
                    method: 'POST',
                    headers: naiHeaders,
                    body: JSON.stringify(naiBody),
                    signal: opts.signal || undefined
                });
            } catch (e) {
                if (isAbortError(e) || (opts.signal && opts.signal.aborted)) throw abortError();
                throw new Error('NovelAI 请求失败：' + ((e && e.message) || e) + '（直连可能被浏览器 CORS 拦截，建议用自定义代理或中转站）');
            }
            // 部分 NAI 代理不认 img2img：失败后自动退回纯文生图，避免扣了请求却拿不到图。
            if (!naiResp.ok && naiOpts.initImage) {
                throwIfAborted(opts.signal);
                try {
                    var fallbackBody = buildNaiBody(bodyCfg, finalPrompt, negative, width, height, opts);
                    naiResp = await fetch(endpoint, {
                        method: 'POST',
                        headers: naiHeaders,
                        body: JSON.stringify(fallbackBody),
                        signal: opts.signal || undefined
                    });
                } catch (e) {
                    if (isAbortError(e) || (opts.signal && opts.signal.aborted)) throw abortError();
                }
            }
            return await readImageResponse(naiResp, persist);
        }

        // OpenAI 兼容 / NAI 中转：POST /v1/images/generations
        var base = toV1(rawUrl);
        var dataRefs = faceRefs.filter(function (x) { return x.indexOf('data:') === 0; });
        if (dataRefs.length && !isNai) {
            throwIfAborted(opts.signal);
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
                var er = await fetch(base + '/images/edits', { method: 'POST', headers: { 'Authorization': 'Bearer ' + key }, body: fd, signal: opts.signal || undefined });
                if (er.ok) return await readImageResponse(er, persist);
            } catch (e) { if (isAbortError(e) || (opts.signal && opts.signal.aborted)) throw abortError(); }
        }
        var params = buildNaiBody(bodyCfg, finalPrompt, negative, width, height, opts);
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
            // V4 的 base 可能已经去掉外貌（改由 char_captions 承载）；同时保留
            // 「base + 角色外貌」的 input，兼容只读 input / prompt 的 NAI 中转。
            var naiInputWithCast = params.input || finalPrompt;
            body.prompt = naiInputWithCast;
            body.input = naiInputWithCast;
            body.parameters = params.parameters || params;
            if (params.v4_prompt) body.v4_prompt = params.v4_prompt;
            if (params.v4_negative_prompt) body.v4_negative_prompt = params.v4_negative_prompt;
        }
        if (faceRefs.length) {
            // 只把「单张参考图」放进 image 字段。多人的 faceRef 是程序拼出来的
            // 左/右或网格拼图，很多中转会把 image 当图生图底图，于是输出也变成
            // 一张眼睛/人脸拼贴。多人时只发独立 reference_image 数组。
            if (faceRefs.length === 1) body.image = faceRefs[0];
            body.reference_image = faceRefs.slice();
            body.input_reference_image = faceRefs.slice();
            body.reference_images = faceRefs.slice();
            body.ref_image = faceRefs[0];
        }
        throwIfAborted(opts.signal);
        var resp = await fetch(base + '/images/generations', {
            method: 'POST',
            headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: opts.signal || undefined
        });
        // 有些 NAI 中转不认 parameters/width/height 这类扩展字段：失败后去掉它们再试一次。
        if (!resp.ok && isNai) {
            throwIfAborted(opts.signal);
            var simple = { model: model, prompt: finalPrompt, n: 1, size: size, negative_prompt: negative, nsfw: !!opts.nsfw };
            try {
                resp = await fetch(base + '/images/generations', {
                    method: 'POST',
                    headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
                    body: JSON.stringify(simple),
                    signal: opts.signal || undefined
                });
            } catch (e) { if (isAbortError(e) || (opts.signal && opts.signal.aborted)) throw abortError(); }
        }
        // GPT Image / DALL·E 官方接口只支持 1024x1024、1024x1536、1536x1024。
        // 用户选了 4:3、9:16 等自定义比例时，如果上游明确因为尺寸报错，就退到最接近的官方尺寸再试一次。
        if (!resp.ok && !isNai) {
            throwIfAborted(opts.signal);
            var sizeErrText = '';
            try { sizeErrText = await resp.clone().text(); } catch (e) {}
            if (/size|dimension|resolution|aspect|width|height/i.test(sizeErrText)) {
                var fallbackSize = nearestOpenAiSize(width, height);
                if (fallbackSize !== size) {
                    var fwh = fallbackSize.split('x');
                    var fbBody = {};
                    for (var bk in body) { if (Object.prototype.hasOwnProperty.call(body, bk)) fbBody[bk] = body[bk]; }
                    fbBody.size = fallbackSize;
                    fbBody.width = Number(fwh[0]) || 1024;
                    fbBody.height = Number(fwh[1]) || 1024;
                    try {
                        resp = await fetch(base + '/images/generations', {
                            method: 'POST',
                            headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
                            body: JSON.stringify(fbBody),
                            signal: opts.signal || undefined
                        });
                    } catch (e) { if (isAbortError(e) || (opts.signal && opts.signal.aborted)) throw abortError(); }
                }
            }
        }
        return await readImageResponse(resp, persist);
    }
    window.NanoImage = {
        generate: generate,
        getConfig: getConfig,
        getPrompts: getPrompts,
        buildNaiBody: buildNaiBody,
        resolveModel: resolveModel,
        isNaiConfig: isNaiConfig,
        rewriteForNai: rewriteForNai,
        localTags: localTags,
        characterTags: characterTags,
        readNaiRoster: readNaiRoster,
        ensureLookTags: ensureLookTags,
        applyNaiRoster: applyNaiRoster
    };
})();
