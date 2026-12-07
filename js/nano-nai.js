/* nano-nai.js — NovelAI 生图参数常量与请求体构造。
 * 只提供纯数据与纯函数，不依赖 DOM；API 设置页和生图模块共用。
 * 注意：不内置模型列表，模型 ID 由用户手填或从中转站拉取。 */
(function () {
    'use strict';

    var SAMPLERS = [
        { id: 'k_euler_ancestral', name: 'Euler Ancestral（推荐）' },
        { id: 'k_euler', name: 'Euler' },
        { id: 'k_dpmpp_2s_ancestral', name: 'DPM++ 2S Ancestral' },
        { id: 'k_dpmpp_2m', name: 'DPM++ 2M' },
        { id: 'k_dpmpp_sde', name: 'DPM++ SDE' },
        { id: 'k_dpmpp_2m_sde', name: 'DPM++ 2M SDE' },
        { id: 'k_dpmpp_3m_sde', name: 'DPM++ 3M SDE' },
        { id: 'ddim', name: 'DDIM' },
        { id: 'k_dpm_2', name: 'DPM2' },
        { id: 'k_dpm_2_ancestral', name: 'DPM2 Ancestral' },
        { id: 'k_heun', name: 'Heun' }
    ];

    var NOISE_SCHEDULES = [
        { id: 'karras', name: 'Karras（推荐）' },
        { id: 'native', name: 'Native' },
        { id: 'exponential', name: 'Exponential' },
        { id: 'polyexponential', name: 'Polyexponential' }
    ];

    var UC_PRESETS = [
        { id: 0, name: 'Heavy（默认）' },
        { id: 1, name: 'Light' },
        { id: 2, name: 'Human Focus' },
        { id: 3, name: 'None / 无' }
    ];

    var SIZES = [
        { id: '832x1216', name: '竖图 832×1216（推荐）', w: 832, h: 1216 },
        { id: '1216x832', name: '横图 1216×832', w: 1216, h: 832 },
        { id: '1024x1024', name: '方图 1024×1024', w: 1024, h: 1024 },
        { id: '1024x1536', name: '竖图 1024×1536', w: 1024, h: 1536 },
        { id: '1536x1024', name: '横图 1536×1024', w: 1536, h: 1024 },
        { id: '768x1344', name: '竖图 768×1344', w: 768, h: 1344 },
        { id: '1344x768', name: '横图 1344×768', w: 1344, h: 768 },
        { id: '512x768', name: '竖图 512×768', w: 512, h: 768 },
        { id: '768x512', name: '横图 768×512', w: 768, h: 512 }
    ];

    var DEFAULTS = {
        model: '',
        width: 832,
        height: 1216,
        steps: 28,
        scale: 5,
        sampler: 'k_euler_ancestral',
        noise: 'karras',
        seed: 0,
        smea: false,
        smeaDyn: false,
        quality: true,
        ucPreset: 0,
        cfgRescale: 0,
        dynamicThresholding: false
    };

    function isV4(model) { return /nai-diffusion-4/i.test(String(model || '')); }
    function num(v, d) { var n = Number(v); return isFinite(n) ? n : d; }
    function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
    // NAI 的 Heavy UC（ucPreset=0）会强烈压制 NSFW；如果提示词里明确有成人 tag
    // 又用默认 Heavy，模型会一边想画一边被负面词拉扯，容易出现畸形/鬼图。
    function wantsNsfw(prompt) {
        var s = String(prompt || '');
        if (/(?:^|[^a-z])(?:nsfw|nude|naked|topless|nipples?|pussy|penis|cum|sex|explicit|lingerie|panties|areola|cleavage|fellatio|paizuri)(?:[^a-z]|$)/i.test(s)) return true;
        return /(裸体|全裸|赤裸|没穿衣服|不穿衣服|脱光|做爱|性交|口交|下体|私处|情趣内衣|勃起|插入身体|乳交)/.test(s);
    }

    function buildPayload(cfg, prompt, negative, width, height, opts) {
        cfg = cfg || {};
        opts = opts || {};
        var model = String(cfg.imgNaiModelCustom || cfg.imgNaiModel || cfg.imgModel || '').trim();
        var v4 = isV4(model);
        var nsfwWanted = !!opts.nsfw || wantsNsfw(prompt);
        var ucPreset = Math.round(clamp(num(cfg.imgNaiUcPreset, DEFAULTS.ucPreset), 0, 3));
        // 默认 Heavy(0) 会压制成人内容；明确要 NSFW 时自动切到 None(3)，
        // 避免 Heavy 和 NSFW 正面词互相拉扯导致畸形图。用户手动选了 Light/Human Focus 则尊重。
        if (nsfwWanted && (!cfg.imgNaiUcPreset || Number(cfg.imgNaiUcPreset) === 0)) ucPreset = 3;
        var w = Math.round(clamp(num(width, DEFAULTS.width), 64, 2048));
        var h = Math.round(clamp(num(height, DEFAULTS.height), 64, 2048));
        var seed = cfg.imgNaiSeed === '' || cfg.imgNaiSeed == null ? DEFAULTS.seed : Math.round(clamp(num(cfg.imgNaiSeed, DEFAULTS.seed), 0, 4294967295));
        var parameters = {
            width: w,
            height: h,
            scale: clamp(num(cfg.imgNaiScale, DEFAULTS.scale), 1, 20),
            sampler: String(cfg.imgNaiSampler || DEFAULTS.sampler),
            steps: Math.round(clamp(num(cfg.imgNaiSteps, DEFAULTS.steps), 1, 50)),
            n_samples: 1,
            ucPreset: ucPreset,
            qualityToggle: cfg.imgNaiQuality !== false,
            dynamic_thresholding: !!cfg.imgNaiDynamicThresholding,
            controlnet_strength: 1,
            legacy: false,
            add_original_image: true,
            cfg_rescale: clamp(num(cfg.imgNaiCfgRescale, DEFAULTS.cfgRescale), 0, 1),
            noise_schedule: String(cfg.imgNaiNoise || DEFAULTS.noise),
            negative_prompt: String(negative || ''),
            seed: seed
        };
        // SMEA 是 V3 的参数；V4 不发送，避免部分中转按严格 schema 拒绝。
        if (!v4) {
            parameters.sm = !!cfg.imgNaiSmea;
            parameters.sm_dyn = !!cfg.imgNaiSmeaDyn;
        }
        if (v4) {
            parameters.params_version = 3;
            parameters.use_coords = false;
            parameters.legacy_v3_extend = false;
            parameters.skip_cfg_above_sigma = null;
        }
        var chars = Array.isArray(opts.characters) ? opts.characters.filter(function (c) {
            return c && String(c.prompt || c.caption || '').trim();
        }) : [];
        var basePrompt = String(prompt || '');
        // V3 没有 char_captions：至少把各自外貌明确写进正文，避免完全丢失。
        if (!v4 && chars.length) {
            basePrompt = [basePrompt].concat(chars.map(function (c) {
                return (c.isUser ? 'user' : 'char') + ' ' + String(c.name || '') + ': ' + String(c.prompt || c.caption || '').trim();
            })).join('\n');
        }
        // NAI 原生接口没有「参考图锁脸」字段；用 img2img 把锁脸参考图作为底图，
        // 再配合低强度重绘，至少能让 NAI 读到这张脸，而不是完全忽略参考图。
        var initImage = String(opts.initImage || '').trim();
        var isImg2Img = false;
        if (initImage) {
            var initB64 = initImage.replace(/^data:[^,]*,/, '');
            if (initB64) {
                parameters.image = initB64;
                parameters.strength = clamp(num(opts.strength, 0.62), 0.1, 0.95);
                parameters.noise = clamp(num(opts.noise, 0.2), 0, 1);
                isImg2Img = true;
            }
        }
        var body = {
            input: basePrompt,
            model: model,
            action: isImg2Img ? 'img2img' : 'generate',
            parameters: parameters
        };
        if (v4) {
            var charCaptions = chars.map(function (c, i) {
                return {
                    char_caption: String(c.prompt || c.caption || '').trim(),
                    centers: [{ x: chars.length > 1 ? ((i + 1) / (chars.length + 1)) : 0.5, y: 0.55 }]
                };
            });
            body.v4_prompt = {
                caption: { base_caption: basePrompt, char_captions: charCaptions },
                use_coords: chars.length > 1,
                use_order: true
            };
            body.v4_negative_prompt = {
                caption: { base_caption: String(negative || ''), char_captions: [] },
                legacy_uc: false
            };
            if (chars.length > 1) {
                parameters.use_coords = true;
                parameters.use_order = true;
            }
            // 兼容只读 input、不认 v4_prompt.char_captions 的中转：input 里保留
            // 明确的 char / user 外貌标注；官方 NAI V4 仍以 char_captions 为准。
            if (chars.length) {
                body.input = [basePrompt].concat(chars.map(function (c) {
                    return (c.isUser ? 'user' : 'char') + ' ' + String(c.name || '') + ': ' + String(c.prompt || c.caption || '').trim();
                })).join('\n');
            }
        }
        return body;
    }

    window.NanoNai = {
        SAMPLERS: SAMPLERS,
        NOISE_SCHEDULES: NOISE_SCHEDULES,
        UC_PRESETS: UC_PRESETS,
        SIZES: SIZES,
        DEFAULTS: DEFAULTS,
        isV4: isV4,
        buildPayload: buildPayload
    };
})();
