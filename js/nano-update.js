// 更新日志弹窗：进入 Nano 时若版本有变，展示一次本次更新内容。
// 白底黑字 + 粉色点缀，英文用手写艺术字；只展示对普通用户有用的更新。
// 每次大更新只要把 CURRENT_VERSION 改掉，并在 CHANGELOG 顶部加一条即可自动再弹一次。
(function () {
    'use strict';

    var CURRENT_VERSION = '2.7.17';
    var SEEN_KEY = 'nano_update_seen_version';

    // 最新版本放最上面；future 更新往上加即可。只写用户能感知到的变化。
    var CHANGELOG = [
        {
            version: '2.7.17',
            date: '2026-12-31',
            items: [
                '「角色成长」支持按剧情推进更新：剧情里明确过生日、过了一年、多年后或时间跳跃时，角色可自动更新当前年龄（隐藏标记 [年龄:N] 会永久记录新年龄），线上线下同步生效；没有明确时间推进时仍按真实生日慢慢长大。'
            ]
        },
        {
            version: '2.7.16',
            date: '2026-12-31',
            items: [
                '新增「角色成长」开关：聊天设置里开启后，角色会随真实时间与生日慢慢长大（例如 18 → 19 → 20…），线上线下都会读取当前年龄；可自定义初始年龄和生日（月/日），关闭则固定为角色卡里的年龄。'
            ]
        },
        {
            version: '2.7.15',
            date: '2026-12-31',
            items: [
                '线下思维链新增读取字数要求：thinking 必须读出并写明【篇幅硬性要求】的目标字数「目标字数：N 字」，落笔计划按该字数规划篇幅，确保正文一次写满。'
            ]
        },
        {
            version: '2.7.14',
            date: '2026-12-31',
            items: [
                '修复灰粉等旧美化把顶栏用户头像误显示出来的问题：用户头像节点默认保持隐藏，旧美化样式不会再套到它身上；只有在新美化里显式写 .nano-topbar-avatar--user{display:flex!important} 才会显示。'
            ]
        },
        {
            version: '2.7.13',
            date: '2026-12-30',
            items: [
                '新增「拍一拍」：聊天设置里开启并自定义双方后缀，私聊和群聊双击头像即可拍一拍（仿微信，名字优先显示网名）。',
                '用户新增「网名」和「个签」：可在聊天主页与面具详情页编辑（可选填），角色会实时读取并在你更换后知道。',
                '美化新增「样式类名参考」：美化页右上角图标进入，纯白黑灰风格，覆盖线上 / 群聊 / 线下 / 心声 / 聊天列表 / 角色页 / 朋友圈 / 主页等类名，支持分类展开、搜索与一键复制；线上补全顶栏双头像（char + user）等完整类名，旧类名全部保留。',
                '线下字数要求改为硬性满足：提示词强制读取并写满目标字数，不再只输出几百字；正文不自动补写，只有模型真的截断时才询问是否继续。',
                '引用改为右滑触发，滑动时气泡跟随手指移动并有回弹动效；同时优化页面和聊天加载速度。'
            ]
        },
        {
            version: '2.7.12',
            date: '2026-12-26',
            items: [
                '线上心声美化与线下心声状态栏拆分为独立通道：线上弹窗的心声美化不再转换套用到线下状态栏，线下「心声」栏样式只由线下美化 / 状态栏模板控制。'
            ]
        },
        {
            version: '2.7.11',
            date: '2026-12-26',
            items: [
                '修复聊天设置里给单个角色绑定线上/线下/心声美化后毫无反应的问题：单角色覆盖改用 IndexedDB 持久化存储，即使本地存储已满也能保存并立即生效。',
                '修复角色局部美化在不同聊天窗口、线下页面和心声弹窗之间不同步的问题，切换角色绑定美化或恢复跟随通用都会实时更新，并增加保存结果提示。'
            ]
        },
        {
            version: '2.7.10',
            date: '2026-12-26',
            items: [
                '修复美化切换问题：聊天设置里的角色专属线上/线下美化、美化 App 切换预设、线下切换美化恢复生效；旧版损坏的美化预设数据库会自动修复。',
                '修复局部线上美化覆盖线下美化设置的问题：主动切换或还原线下美化后立即生效，之后线上再换局部美化仍会同步到线下。',
                'Token 控制台固定宽度，禁止左右滑动；长文本、世界书内容和参数会自动换行，不再撑宽弹窗。'
            ]
        },
        {
            version: '2.7.9',
            date: '2026-12-23',
            items: [
                '彻底修复收藏不同角色消息互相覆盖：每条收藏改为单独的 IndexedDB 记录（不再整份数组互相覆盖），收藏页始终合并所有单条记录和本地收藏，多角色同时收藏也会全部保留。'
            ]
        },
        {
            version: '2.7.8',
            date: '2026-12-23',
            items: [
                '修复收藏不同角色消息时互相覆盖的问题：消息 id 在不同角色聊天里会重复（msg_1、msg_2…），现在收藏唯一键会带上角色 chatId，按角色区分收藏，不同角色的多条收藏会同时保留。',
                '更新弹窗改为同时展示昨天和今天的更新内容。'
            ]
        },
        {
            version: '2.7.7',
            date: '2026-12-23',
            items: [
                '继续修复连续收藏时旧收藏消失：收藏页异步合并写回前会重新读取最新本地收藏，并避免旧的异步加载覆盖刚写入的新收藏；线上/线下收藏在写入时均重新读取最新列表，多条收藏会同时保留。'
            ]
        },
        {
            version: '2.7.6',
            date: '2026-12-23',
            items: [
                '修复连续收藏多条时上一条消失的问题：收藏写入改为串行队列，每次写入前重新读取最新列表，异步取头像也不会再覆盖之前收藏。',
                '收藏页会合并所有 nano_favorite* 本地记录并迁移到当前角色，收藏消息快照独立保存，原聊天消息删除/撤回/清空后仍会保留。'
            ]
        },
        {
            version: '2.7.5',
            date: '2026-12-23',
            items: [
                '修复线上/线下「收藏」后收藏页仍然空白的问题：收藏改为独立数据库 + 本地同步写入，收藏页立即渲染并自动合并旧收藏数据。',
                '收藏页不再复用旧缓存页面，切换面具/角色后每次打开都会读取当前收藏；被删除或撤回的聊天消息，只要收藏过就仍会保留在收藏页面。'
            ]
        },
        {
            version: '2.7.4',
            date: '2026-12-22',
            items: [
                'Token 占用修复：删除线下聊天/清空聊天/关闭世界书后会实时更新，记忆库不再重复统计聊天快照；展开面板、回到页面或数据变化时自动刷新。',
                '聊天设置里的世界书改为只显示当前角色已绑定和全局生效的世界书，未绑定的从下方下拉框选择绑定，已绑定项可直接解绑。',
                '导出体验统一：手机端（尤其 iPhone）统一走系统半屏分享面板，只分享源文件本身，不再多出一个空文本；应用商店、角色相册、桌面装饰、日志、集市备份、对话预设、Nano 文件等导出同步适配。',
                '记忆总结新增大总结：可设置大总结阈值（默认 200 条）和手动「大总结」按钮；达到小总结阈值生成 3~5 张日常记忆卡，达到大总结阈值自动合并为 1 张阶段大总结卡，并显示本阶段进度。',
                '记忆宫殿新增整理模式：可批量勾选、全选当前、选中已遗忘/重复记忆，批量删除、改重要度或移入房间；单条记忆也新增直接删除按钮。',
                '生图主体与锁脸更严格：重roll 和直接生图会按提示词区分只画用户、只画角色或双人合照，分别只参考对应的锁脸图；提到用户名字也会锁用户的脸；文字图重roll 默认使用文字图文案，不再变成「图片」或先画角色。',
                '生图参考优化：锁脸参考始终读取设置里的参考图，不再沿用上一张生成图；参考图会先裁成面部区域，只锁五官，视角、镜头、衣服、动作、场景按当前提示词自由变化；移除了性别默认假设和内置的正面/反面内容提示词。',
                '生图新增「中止」按钮：生成图片的占位气泡可随时中止请求；重roll 中止会恢复原来的图片/文字图，新图片占位中止会直接移除，直接画图也可用停止生成中止。',
                '相册与生图分离：相册只用于角色主动报备或泛泛要照片；用户明确要合照、指定穿搭、指定动作/场景/人物照片时直接走生图，不再从相册拿不相干的照片凑数。',
                '旅途 / 日程报备更自然：只在对话自然停顿 8 分钟~2 小时后触发，严肃、哲思、情绪、吵架、刚断聊几天或刚回线上时不会突然插报备；生成时会结合最近聊天语境自然接话，手动报备仍即时送达。',
                '情侣空间新增直接入口，不需要角色同意也能直接进入和他的情侣空间。',
                '聊天设置新增「历史聊天层数」和「当前聊天层数」：历史累计包含已删除的楼层，当前只算剩余线上/线下楼层。'
            ]
        },
        {
            version: '2.7.3',
            date: '2026-12-20',
            items: [
                '线下长文输出优化：默认流式并提高输出上限，减少长回复在 2000 多字被截断或网关断流；空回复不再自动重试，直接提示原因。',
                '线下兼容酒馆正则与状态栏：角色卡和预设里的正则可在本地渲染状态栏；预设页支持自己新增、编辑正则，酒馆兼容线与 Nano 角色卡都能同时使用酒馆正则状态栏和 Nano 状态栏。',
                '记忆系统升级：阶段总结与重大成长/事件才用 4~5 星，日常聊天按 2~3 星记录；核心记忆限制常驻数量，其余按关键词按需召回，旧数据自动纠正。',
                '对话预设拆分为「线上预设」「线下预设」两个独立标签页，新增、复制、导入和启用互不影响。',
                '线上聊天增强：新增旁白功能，支持设置角色单次回复的气泡数量上下限（语音气泡也计入）。',
                '后台保活与系统通知修复：APK 后台由原生前台服务持续驱动心跳；修复 iOS 主屏幕 PWA 后台有提示音但系统通知栏不显示的问题。',
                '页面加载优化：更新后核心页面资源后台预缓存，聊天、线下、朋友圈等页面优先缓存秒开，修复偶发卡在「正在加载」。',
                '线下写作配置改版：移除旧 God 与旧内置文风，改为「基调 / 禁止条目 / 文风」三组内置选项，对话预设与角色卡优先级更高。',
                '修复线下正常回复被误判为截断而频繁弹窗的问题，并放宽篇幅提示，不再强迫模型写满字数。',
                '修复 Netlify 等部署环境下设置子页顶栏上下跳动的问题。',
                '聊天照片新增「闪照」：发送时勾选后显示灰色眼睛卡片，点开查看，退出即销毁并变成「图片已销毁」，角色也只知道这是一张只能看一次的闪照。',
                '设置里的 Token 占用扩展为完整明细：角色卡、线上/线下预设、线下规则与基调/文风、记忆库、世界书、聊天记录、社交软件都会分别统计，并附预设块占用与精简提示。',
                '设置新增「更新日志」页，可查看每次版本更新内容。'
            ]
        },
        {
            version: '2.7.0',
            date: '2026-12-19',
            items: [
                '线下长文不再自设字数限制和自动续写；只有中转站/模型截断时才弹窗询问，确认后从截断处接着写，不重头写。',
                '线下生图可选「AI 选择」或「选择目标段落」：支持勾选一段或多段生图；NAI 由副 API 按所选段落提取标签，GPT 仍不调用副 API。',
                '线下菜单改成底部四列分组网格；美化更自由：剧情/小剧场 Tab 可任意 DIY，自定义元素加 data-scene-switch 或调用 NanoOfflineScene 即可绑定切换逻辑。',
                '线下设置页改为白底黑灰配色，并移除字数限制设置；线下提示词顺序调整为「对话预设最高优先级 → 人设与长期记忆 → 世界书最后」，线上同步调整并支持 {{memory}} 占位。',
                '语音消息重 roll 支持先修改文本再按新文本重新合成朗读，气泡文字、存档和下载同步更新；同时改善部分设备的语音播放拦截。',
                '修复聊天设置里 Token 占用打不开、圆环看不到的问题；修复 APK 后台保活生成消息不弹系统通知；修复部分 APK 机型桌面 App 名称被字体缩放截断。',
                '修复线下文生图专属主 API / 副 API 开关点不动、关不掉的问题。',
                'AppStore 新增每应用权限管理（15 项 Nano 能力可逐项开关），应用 UI/CSS/JS 可任意整页重写；应用模板 UI 全新改版。',
                'MCP 移除没用的内置文档类服务器，支持自行接入瑞幸/麦当劳等点单类 MCP，支付由用户自己完成；角色会原样转达支付链接。',
                '番茄钟到点提醒增强：APK 使用系统闹钟铃声 + 长震动 + 通知栏提醒，前台会循环响铃约 12 秒。',
                '线下退出时未勾选「退出前额外整理记忆」不会再额外调用 API 总结（聊天中达到自动总结阈值仍会按设置触发）。',
                '大幅优化页面加载：带缓存页面最多等 0.25 秒即先显示，不再因弱网或挂起请求卡到两分钟。'
            ]
        },
        {
            version: '2.6.9',
            date: '2026-12-18',
            items: [
                '对话预设升级：线上/线下可分别绑定不同预设并一键切换；支持 Prompt 块、占位块与「最终提示词」调试，可导入酒馆预设 JSON、酒馆正则和状态栏。',
                '角色相册升级：公用相册与角色专属相册，支持照片 / GIF / 实况 / 视频，可设公开（朋友圈、INS、私聊）或私密；聊天、朋友圈、INS 会按描述自动选图，并避免重复发送同一张。',
                '聊天发图面板新增「角色相册」页签，点一张直接发送；实况照片会自动静音循环播放。',
                '线下生图增强：NAI 角色表（char/user/NPC caption）、可选副 API 专门提取 Danbooru 标签（GPT 生图不调用副 API）、镜头随机与多角色防串特征；生图尺寸/比例可配置，聊天 / 线下 / 朋友圈 / 朋友圈配图都会跟随。',
                '线下文生图支持专属主 API / 副 API 开关；副 API 仅用于线下 NAI 标签提取，避免误调用和重复扣费。',
                '酒馆互通新增「离线激活票」：用 nano-bridge 酒馆扩展生成激活票 PNG / NANO1 激活码，导入 Nano 即可验证，无后端也能用。',
                '修复线下/线上记忆时间线：以最近一次线下见面时间为准，不再把「几个月没见」这类旧记忆当成刚发生的事；返回线上后会保留轻量最近线下轮次承接剧情。',
                '朋友圈 / INS 生图与配图优化：按生图频率生成真实图片，配图可来自角色相册，生图失败会提示原因；评论区可按名单生成角色/NPC/网友，避免不该出现的角色乱入。',
                '新增好友名片小窗（角色 × 角色的悄悄话），支持多轮生成、旁白引导，关闭时归档并总结双方记忆；小号/马甲功能完善，可用小号搜索角色、绑定认识的 char。',
                '角色动态状态账本与关系状态：亲密度/熟悉度/怨气、关系阶段、人物成长、约定与未完成事件会随聊天和记忆总结更新，覆盖初始角色卡设定。',
                '世界书、角色卡正则与状态栏支持在角色设置里开关与导入；酒馆正则与状态栏仅线下生效。',
                '集市备份支持导出 / 导入备份文件；后台日志新增请求与本地错误记录，并可过滤 Nano 自己的后端请求。',
                '新增「成年人向 · 按剧情自然展开」规则：日常生活与正剧占主要内容，亲密场景只在剧情和氛围自然到位时发生，不再每轮硬往性上带。',
                '修复流式输出中的思维链 / 心声 / 剧情标签解析，减少空回复与中转站吞正文；修复时间前缀、旧话引用、角色卡导入等问题。'
            ]
        },
        {
            version: '2.6.0',
            date: '2026-12-15',
            items: [
                '新增「对话预设」编辑页：可导入酒馆预设 JSON、编辑主指令 / 规则与文风 / 末尾强指令，添加 Prompt 块与占位块；线上预设与线下预设分开绑定，切换角色/预设时自动应用。',
                '新增 Prompt 占位变量：{{char}}、{{user}}、{{charSetting}}、{{userSetting}}、{{worldbook}}、{{memory}}、{{charState}}、{{time}} 等会在生成时自动替换；支持查看「最终提示词」调试本次实际发送内容。',
                '角色相册管理页上线：支持添加、编辑、分组、删除、批量导入，可设置照片描述、是否可做头像/情头、公开或私密；聊天中对方要照片时角色会优先从相册挑选并按描述匹配。',
                '线下设置新增酒馆正则 / 状态栏导入与开关、生图设置；线下生图支持 NAI 角色表与提示词预设管理。',
                '支持实况照片与视频发送、GIF 动图保留动画；朋友圈和 Ins 发布支持配图、评论与点赞，角色会按自身设定生成动态。',
                '新增小号 / 马甲与朋友圈视角：可设置这个号认识的 char，小号帖子可让 NPC / 陌生网友评论私信，角色不知道是你的大号。',
                '新增酒馆扩展 nano-bridge（Nano × 酒馆激活票）：在 SillyTavern 生成激活票 PNG，导入 Nano 账号页即可离线验证互通。',
                '新增 API 后台日志页：记录请求、报错与本地异常，方便排查空回复、中转站失败等问题；API 悬浮球图片迁移到 IndexedDB，修复保存失败。'
            ]
        },
        {
            version: '2.5.0',
            date: '2026-12-12',
            items: [
                '聊天新增流式实时预览：生成时在「正在输入」气泡里实时显示思考与正文，减少等待焦虑。',
                '修复模型空回复 / 中转站吞正文：流式与非流式都兼容 delta、message、completion、顶层 content/text/response 等返回格式，推理内容不再被当成正文。',
                '优化在线/线下输出顺序与完整性：正文优先，思维链、心声、剧情推荐、心愫等标签尽量输出但不为了凑格式导致空回。',
                '旧话引用与回忆卡片只会匹配当前聊天记录里仍然存在的消息，不再从已删除记忆里翻出旧话。',
                '新增记忆与角色状态同步：总结记忆时同时更新关系阶段、好感、熟悉度、当前时段、约定等动态状态账本。',
                '优化世界书、长期记忆、角色卡设定与输出格式的读取顺序，减少人设冲突和格式错乱。',
                '新增云备份 / 备份导入导出与存储占用查看，支持集市资源备份。'
            ]
        },
        {
            version: '2.4.6',
            date: '2026-12-09',
            items: [
                '新增「流式输出」开关：回复老是空白时，可在「聊天设置」里打开，减少空回。',
                '导入更规范：「导入文件」只用于设定文本，酒馆卡统一走「导入角色卡 PNG」入口。',
                '角色更有温度：面对真心话，不再一味傲娇、嘴硬、冷漠。',
                '长文更稳：先保证正文完整，再写心声；调用工具后也会保持原来的格式。',
                '角色更会主动：会自己查天气、热点、定位、抖音链接等内置工具。',
                '修复设置页顶栏跳动。',
                '修复部分中转站「扣了钱却没有正文」时的提示，能直接看出原因。',
                '修复「设置 → 其他 → 显示悬浮球」开关点不动、关不掉的问题。',
                '情侣空间「相识纪念日」现在可以自己编辑日期，默认仍从创建时间开始算。'
            ]
        }
    ];

    var MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'Jun.', 'Jul.', 'Aug.', 'Sep.', 'Oct.', 'Nov.', 'Dec.'];

    function safeGet(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
    function safeSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

    function currentEntry() {
        for (var i = 0; i < CHANGELOG.length; i++) {
            if (CHANGELOG[i] && CHANGELOG[i].version === CURRENT_VERSION) return CHANGELOG[i];
        }
        return CHANGELOG[0] || { version: CURRENT_VERSION, items: [] };
    }

    // 更新弹窗同时展示「今天」和「昨天」的更新内容（含当前版本）。
    function entriesToShow() {
        var cur = currentEntry();
        var dates = [String(cur.date || '')];
        try {
            var d = new Date(String(cur.date || '') + 'T00:00:00');
            if (!isNaN(d.getTime())) {
                d.setDate(d.getDate() - 1);
                var y = d.getFullYear(), m = ('0' + (d.getMonth() + 1)).slice(-2), day = ('0' + d.getDate()).slice(-2);
                dates.push(y + '-' + m + '-' + day);
            }
        } catch (e) {}
        var list = CHANGELOG.filter(function (e) { return e && dates.indexOf(String(e.date || '')) !== -1; });
        return list.length ? list : [cur];
    }

    function prettyDate(iso) {
        var p = String(iso || '').split('-');
        if (p.length < 3) return '';
        var m = parseInt(p[1], 10) - 1;
        var d = parseInt(p[2], 10);
        if (!(m >= 0 && m < 12) || !d) return '';
        var suf = 'th';
        if (d % 100 < 11 || d % 100 > 13) {
            if (d % 10 === 1) suf = 'st';
            else if (d % 10 === 2) suf = 'nd';
            else if (d % 10 === 3) suf = 'rd';
        }
        return (MONTHS[m] || '') + ' ' + d + suf;
    }

    function injectCSS() {
        if (document.getElementById('nanoUpdateStyle')) return;
        var css = [
            "@font-face{font-family:'NanoScript';src:url('fonts/MarckScript-Regular.woff2') format('woff2');font-weight:400;font-style:normal;font-display:swap;}",
            '#nanoUpdateMask{position:fixed;left:0;right:0;top:0;bottom:0;z-index:2147483200;',
            'display:flex;align-items:center;justify-content:center;padding:20px;',
            'background:rgba(18,18,18,.4);-webkit-backdrop-filter:blur(7px);backdrop-filter:blur(7px);',
            'opacity:0;transition:opacity .24s ease;font-family:-apple-system,BlinkMacSystemFont,"SF Pro SC","PingFang SC","Microsoft YaHei",sans-serif;}',
            '#nanoUpdateMask.show{opacity:1;}',
            '#nanoUpdateCard{width:100%;max-width:374px;max-height:88vh;display:flex;flex-direction:column;',
            'background:#fff;color:#111;border:2px solid #f4b8cf;border-radius:20px;overflow:hidden;',
            'box-shadow:7px 7px 0 rgba(244,184,207,.35),0 24px 60px rgba(0,0,0,.18);',
            'transform:translateY(16px) scale(.97);transition:transform .28s cubic-bezier(.2,.85,.25,1);}',
            '#nanoUpdateMask.show #nanoUpdateCard{transform:translateY(0) scale(1);}',

            '.nu-top{display:flex;align-items:flex-end;justify-content:space-between;gap:10px;padding:23px 22px 8px;}',
            ".nu-script{font-family:'NanoScript',cursive;font-size:33px;line-height:1;color:#111;transform:rotate(-2deg);}",
            ".nu-date{font-family:'NanoScript',cursive;font-size:27px;line-height:1;color:#111;transform:rotate(-5deg);white-space:nowrap;}",

            '.nu-body{padding:6px 22px 2px;overflow-y:auto;-webkit-overflow-scrolling:touch;}',
            '.nu-body::-webkit-scrollbar{width:4px;}',
            '.nu-body::-webkit-scrollbar-thumb{background:#e8d3db;border-radius:4px;}',
            '.nu-item{display:flex;gap:12px;align-items:flex-start;padding:11px 0;border-bottom:1px dashed rgba(0,0,0,.09);}',
            '.nu-item:last-child{border-bottom:none;}',
            '.nu-ver{font-size:12px;font-weight:800;color:#111;padding:12px 0 4px;margin-top:4px;border-top:1px solid rgba(0,0,0,.08);letter-spacing:.2px;}',
            '.nu-ver:first-child{border-top:0;margin-top:0;padding-top:2px;}',
            '.nu-ico{flex:none;width:22px;height:22px;margin-top:1px;color:#111;}',
            '.nu-ico svg{display:block;width:22px;height:22px;}',
            '.nu-text{font-size:14px;line-height:1.62;color:#1b1b1b;}',
            '.nu-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;',
            'padding:12px 20px calc(16px + env(safe-area-inset-bottom,0px));border-top:1px solid rgba(0,0,0,.06);}',
            '.nu-check{display:inline-flex;align-items:center;gap:8px;font-size:13px;color:#3b3b3b;cursor:pointer;user-select:none;}',
            '.nu-check input{appearance:none;-webkit-appearance:none;width:17px;height:17px;border:1.6px solid #111;border-radius:5px;',
            'background:#fff;position:relative;outline:none;cursor:pointer;transition:.15s;flex:none;}',
            '.nu-check input:checked{background:#111;}',
            '.nu-check input:checked:after{content:"";position:absolute;left:4.5px;top:1.5px;width:5px;height:9px;',
            'border:solid #fff;border-width:0 2px 2px 0;transform:rotate(45deg);}',
            ".nu-ok{font-family:'NanoScript',cursive;font-size:22px;line-height:1;color:#111;background:#fff;border:2px solid #111;",
            'border-radius:999px;padding:7px 24px;cursor:pointer;transform:rotate(-1.5deg);box-shadow:2px 2px 0 #111;',
            'transition:transform .1s ease,box-shadow .1s ease;-webkit-tap-highlight-color:transparent;}',
            '.nu-ok:active{transform:rotate(-1.5deg) translate(2px,2px);box-shadow:0 0 0 #111;}'
        ].join('');
        var st = document.createElement('style');
        st.id = 'nanoUpdateStyle';
        st.textContent = css;
        (document.head || document.documentElement).appendChild(st);
    }

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
        });
    }

    function renderContent() {
        var body = document.getElementById('nanoUpdateBody');
        if (!body) return;
        var entries = entriesToShow();
        var check = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.2"></circle><path d="M7.6 12.4l3 3 5.8-6.3"></path></svg>';
        var html = '';
        entries.forEach(function (entry, ei) {
            var items = (entry && entry.items) || [];
            if (entries.length > 1) {
                html += '<div class="nu-ver">v' + esc(entry.version || '') + (entry.date ? ' · ' + esc(prettyDate(entry.date)) : '') + '</div>';
            }
            if (items.length) {
                items.forEach(function (it) {
                    html += '<div class="nu-item"><span class="nu-ico">' + check + '</span><span class="nu-text">' + esc(it) + '</span></div>';
                });
            } else if (entries.length === 1) {
                html = '<div class="nu-item"><span class="nu-text">本次没有单独的更新说明。</span></div>';
            }
        });
        if (!html) html = '<div class="nu-item"><span class="nu-text">本次没有单独的更新说明。</span></div>';
        body.innerHTML = html;
    }

    function close() {
        var mask = document.getElementById('nanoUpdateMask');
        var only = document.getElementById('nanoUpdateOnly');
        // 勾选「下次不再提示」：记录已读，本次在下次更新前不再弹出；未勾选则下次进入还会再提醒。
        // 无论哪种，下次大更新（版本号变）都会照常弹出。
        if (!only || only.checked) safeSet(SEEN_KEY, CURRENT_VERSION);
        if (!mask) return;
        mask.classList.remove('show');
        setTimeout(function () { try { mask.remove(); } catch (e) {} }, 260);
    }

    function build() {
        injectCSS();
        if (document.getElementById('nanoUpdateMask')) return;
        var entry = currentEntry();
        var mask = document.createElement('div');
        mask.id = 'nanoUpdateMask';
        mask.innerHTML =
            '<div id="nanoUpdateCard" role="dialog" aria-modal="true" aria-label="更新内容">' +
                '<div class="nu-top">' +
                    '<div class="nu-script">What\'s New</div>' +
                    '<div class="nu-date">' + esc(prettyDate(entry.date)) + '</div>' +
                '</div>' +
                '<div class="nu-body" id="nanoUpdateBody"></div>' +
                '<div class="nu-foot">' +
                    '<label class="nu-check" title="勾选后本次更新不再提示；下次更新仍会提醒"><input type="checkbox" id="nanoUpdateOnly" checked>下次不再提示</label>' +
                    '<button class="nu-ok" id="nanoUpdateOk">I know</button>' +
                '</div>' +
            '</div>';
        document.body.appendChild(mask);
        renderContent();

        var ok = document.getElementById('nanoUpdateOk');
        if (ok) ok.addEventListener('click', close);
        mask.addEventListener('click', function (e) { if (e.target === mask) close(); });
        document.addEventListener('keydown', function onKey(e) {
            if (e && e.key === 'Escape') { document.removeEventListener('keydown', onKey); close(); }
        });
        requestAnimationFrame(function () { mask.classList.add('show'); });
    }

    function maybeShow() {
        if (safeGet(SEEN_KEY) === CURRENT_VERSION) return;
        var started = Date.now();
        function tick() {
            if (safeGet(SEEN_KEY) === CURRENT_VERSION) return;
            // 后台时不弹；年龄确认（#nanoAdultGate）还在时先让用户确认，避免两个弹窗叠在一起。
            if (document.hidden || document.getElementById('nanoAdultGate')) {
                if (Date.now() - started < 10 * 60 * 1000) { setTimeout(tick, 800); }
                return;
            }
            build();
        }
        setTimeout(tick, 1500);
    }

    function reset() { try { localStorage.removeItem(SEEN_KEY); } catch (e) {} }

    window.NanoUpdate = {
        version: CURRENT_VERSION,
        changelog: CHANGELOG,
        show: function () { build(); },
        reset: reset
    };

    if (window.__NANO_CHANGELOG_PAGE) return;
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', maybeShow);
    } else {
        maybeShow();
    }
})();
