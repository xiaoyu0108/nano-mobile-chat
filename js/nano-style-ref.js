(function () {
  'use strict';
  var ROOT_ONLINE = 'body.nano-chat-inner';
  var ROOT_GROUP = 'body.nano-groups';
  var ROOT_OFFLINE = '.app';
  var ROOT_XINSU = 'body.xs-page';
  var ROOT_CHAT = 'body.nano-chat';

  function I(name, sel, desc) { return { name: name, sel: sel, desc: desc }; }

  var SCOPES = [
    {
      id: 'online',
      title: '线上 · 私聊',
      root: ROOT_ONLINE,
      categories: [
        {
          title: '整体与顶栏',
          items: [
            I('聊天内页根节点', ROOT_ONLINE, '线上私聊内页专用根节点；所有 .nano-* 别名都在它下面，旧类名全部保留。'),
            I('聊天容器', '.chat-container', '整体布局容器，包含顶栏、消息滚动区与底栏。'),
            I('聊天背景层', '.chat-bg', '背景图/渐变专用图层，位于消息层下方。'),
            I('消息滚动区', '#messageScroll / .message-scroll', '可滚动区域，可改留白、背景、滚动条。'),
            I('消息列表容器', '#messageContainer', '消息行与时间分割线的父容器。'),
            I('顶栏', '.topbar / .nano-topbar', '顶栏外层；新美化建议用 .nano-topbar。'),
            I('返回按钮', '.back-btn / .nano-topbar-back', '顶栏返回按钮。'),
            I('聊天标题', '#chatTitle / .topbar-title / .nano-topbar-title', '显示角色名字的标题。'),
            I('角色头像（char）', '#topbarAvatar / .topbar-avatar / .nano-topbar-avatar--char', '顶栏角色头像，同时带 .nano-topbar-avatar。'),
            I('我的头像（user）', '#topbarUserAvatar / .topbar-user-avatar / .nano-topbar-avatar--user', '顶栏用户头像，故意不带 .topbar-avatar，默认 display:none（旧美化不会误显示）；新美化里写 display:flex!important 才显示，可和 char 头像并排。'),
            I('顶栏头像通用', '.nano-topbar-avatar', '同时作用于 char / user 两个顶栏头像。'),
            I('多选模式栏', '.multi-select-bar / .ms-left / .ms-count / .ms-right / .ms-cancel / .ms-delete', '长按多选时的顶部操作栏。'),
            I('顶栏双头像示例', ROOT_ONLINE + ' .nano-topbar-avatar--user { display:flex !important; }', '让顶栏同时显示角色与用户头像；再配合 order / margin / position 调整位置。')
          ]
        },
        {
          title: '消息行与时间',
          items: [
            I('消息行', '.message-row / .nano-row', '单条消息外层；同时带 .left / .right。'),
            I('对方消息行', '.message-row.left / .nano-row--in', '左侧 incoming。'),
            I('我方消息行', '.message-row.right / .nano-row--out', '右侧 outgoing。'),
            I('连发首条', '.nano-row--head', '同一侧连续消息的第一条。'),
            I('连发中间条', '.nano-row--mid', '同一侧连续消息中间条。'),
            I('连发末条', '.nano-row--tail', '同一侧连续消息最后一条；旧类名 .tail-end 保留。'),
            I('单条消息', '.nano-row--single', '单独一条时同时是首条和末条。'),
            I('连发分组标记', '.grouped-row / .nano-row--grouped', '同侧连续消息的分组标记。'),
            I('撤回消息', '.recalled / .nano-row--recalled', '撤回状态的消息行。'),
            I('系统/居中行', '.centered / .sys-notice / .nano-row--system', '系统提示、居中卡片等。'),
            I('时间分割线', '.chat-time-divider / .date-label / .nano-day-label', '聊天中插入的日期/时间分隔线。'),
            I('折叠更早消息按钮', '.collapse-btn', '展开更早消息的按钮。'),
            I('跳转高亮', '.jump-highlight', '搜索/跳转消息时的高亮态。')
          ]
        },
        {
          title: '头像、内容与气泡',
          items: [
            I('消息头像', '.message-avatar / .nano-avatar', '每条消息头像；方向修饰 .nano-avatar--in / .nano-avatar--out。'),
            I('消息内容外层', '.message-content / .nano-message', '气泡/卡片/图片外层。'),
            I('文字气泡', '.bubble / .nano-bubble', '同时带 .other（对方）或 .me（我方）；方向修饰 .nano-bubble--in / .nano-bubble--out。'),
            I('连发气泡', '.bubble.grouped / .nano-bubble--grouped', '连发中的气泡。'),
            I('链接预览', '.link-preview / .link-preview-thumb / .link-preview-body / .link-preview-site / .link-preview-title / .link-preview-desc', '文字消息附带的链接卡片。'),
            I('引用块', '.quote-block / .nano-quote', '气泡内的引用区域；折叠按钮 .quote-fold。'),
            I('引用名字/内容', '.quote-name / .quote-text / .nano-quote-name / .nano-quote-text', '引用来源名与引用文字。'),
            I('翻译文本', '.translation-text / .nano-translation', '气泡附带译文；独立译文气泡 .translation-bubble。'),
            I('语音行/气泡', '.voice-line / .voice-bubble / .nano-voice-line / .nano-voice', '语音消息外层与波形气泡。'),
            I('语音子元素', '.voice-wave / .bar / .playing / .voice-duration / .voice-actions / .voice-act / .play-icon / .unread-dot', '波形、时长、播放状态与操作按钮。'),
            I('语音转文字', '.voice-transcript / .voice-transcript-bubble', '语音转文字显示。'),
            I('图片消息', '.image-bubble / .nano-image / .image-wrapper / .image-actions', '图片气泡、图片区域与操作按钮。'),
            I('图片变体', '.text-image-bubble / .image-group / .image-group-stack / .image-group-count / .image-desc-bubble', '文字图、多图堆叠、图片描述。'),
            I('闪照/视频/加载态', '.flash-photo / .flash-photo-label / .burned / .video / .video-duration / .image-loading / .img-spinner / .img-retry', '闪照、视频与加载失败状态。'),
            I('思维链', '.msg-think / .think-content / .msg-think-toggle / .msg-think-body / .msg-think-icon / .nano-think', '思维链块及相关展开控件。'),
            I('工具调用', '.msg-tools / .msg-tool / .msg-tool-name / .msg-tool-args / .msg-tool-res / .msg-tool-pics / .has-tools', 'MCP/工具调用结果块。'),
            I('系统与旁白', '.recall-notice / .narrator-note / .family-notice-link / .action-note / .nano-system-note', '撤回提示、旁白、亲属卡通知、动作备注。')
          ]
        },
        {
          title: '卡片（完整）',
          items: [
            I('卡片基础', '.bubble-card / .nano-card', '所有特殊卡片外层；类型类见下。'),
            I('卡片方向', '.bubble-card.left / .bubble-card.right', '区分对方卡片与我方卡片。'),
            I('卡片类型：转账', '.nano-card--transfer / .bubble-card.transfer', '转账卡片。'),
            I('卡片类型：礼物', '.nano-card--gift / .bubble-card.gift', '礼物卡片；礼物清单 .gift-items / .gift-item / .gift-item-name / .gift-item-price。'),
            I('卡片类型：其他', '.nano-card--store / --familycard / --takeout / --addfriend / --friendRec / --invite / --listen / --offline / --couple / --travelInvite / --travelReport / --travelShare / --fanfic', '对应 cardData.cardType 的卡片类型别名。'),
            I('卡片头部', '.card-header / .status / .time', '卡片顶部状态行与时间（NanoCardUI 卡片）。'),
            I('卡片主区', '.main-section / .main-text / .main-icon / .icon-wrap / .main-label / .main-title / .main-sub / .amount', '金额/图标主区及标题、副标题、金额。'),
            I('卡片信息区', '.info-section / .info-grid / .info-item / .info-content / .icon-box / .info-label / .info-value', '两列信息网格。'),
            I('卡片留言与图片', '.message-box / .card-note / .card-image', '卡片留言与配图。'),
            I('卡片底栏', '.card-footer / .nano-card-footer', '卡片底部操作/结果行；已处理转账/礼物会在这里显示结果。'),
            I('卡片结果文字', '.card-footer-text / .nano-card-footer-text / .card-result-footer', '底部结果文字，内容为「已接收」「已退还」。'),
            I('卡片按钮区', '.card-actions / .nano-card-actions', '按钮容器。'),
            I('卡片按钮', '.card-btn / .nano-card-btn / .btn / .primary / .secondary / .return-btn', '按钮及方向修饰 .nano-card-btn--receive / .nano-card-btn--return。'),
            I('卡片状态', '.claimed / .response / .received / .returned / .accepted / .rejected / .opened', '旧状态类；同时提供 .nano-card--pending / --done / --received / --returned / --accepted / --rejected。'),
            I('卡片提示', '.card-hint / .card-footer.status-only', '等待确认等提示文字。'),
            I('取送/跑腿卡片', '.tk-bubble-head / .tk-bubble-food / .tk-bubble-shop / .tk-bubble-note / .tk-bubble-map / .tk-bubble-route / .tk-bubble-eta / .tk-pin-start / .tk-pin-end / .tk-bubble-btn / .tk-bubble-status', '外卖/跑腿卡片内部结构。'),
            I('物流进度', '.card-ship / .card-ship-head / .card-ship-track / .ship-dot / .ship-line', '礼物/商城订单物流进度。'),
            I('转发聊天', '.ms-forward / .fw-box / .fw-list / .fw-line / .fw-meta / .fw-text / .fw-preview-line / .fw-open-hint', '合并转发卡片。'),
            I('心愫卡片', '.xinsu / .xs-card / .xs-card-head / .xs-avatar / .xs-card-name / .xs-badge / .xs-card-label / .xs-card-title / .xs-card-excerpt / .xs-card-foot', '聊天内的心愫卡片。')
          ]
        },
        {
          title: '底栏与输入区',
          items: [
            I('底栏', '.bottom-bar / .nano-bottom-bar', '底部输入栏。'),
            I('加号按钮', '#moreBtn / .more-btn / .nano-more-btn', '更多功能按钮。'),
            I('输入外壳', '.input-shell / .nano-input-shell', '输入框与表情/语音按钮外壳。'),
            I('输入框上方', '.above-input', '引用条/推荐等上方区域。'),
            I('输入框引用条', '.quote-bar / #quoteBar / .nano-quote-bar', '回复某条消息时的引用预览。'),
            I('引用条子元素', '.quote-name / .quote-text / .quote-cancel / .nano-quote-name / .nano-quote-text / .nano-quote-cancel', '引用预览名字、内容与取消按钮。'),
            I('输入行', '.input-row', '输入框与表情/语音按钮行。'),
            I('输入框', '#messageInput / .input / .nano-input', '文字输入框。'),
            I('表情/语音按钮', '.emoji-voice-group / .emoji-btn / .voice-btn / .nano-emoji-btn / .nano-voice-btn', '表情与语音切换按钮。'),
            I('发送按钮', '#sendBtn / .send-btn / .nano-send-btn', '发送按钮；禁用态 .disabled。'),
            I('输入中指示', '.typing-indicator / .ti-avatar / .ti-bubble / .dot / .ti-stop', '对方正在输入提示；流式态 .live / .live-think / .live-messages / .live-bubble / .partial。'),
            I('表情推荐', '.emoji-recommend / .er-item', '输入区上方的表情推荐。')
          ]
        },
        {
          title: '弹层、菜单与弹窗',
          items: [
            I('长按菜单', '.longpress-menu / .menu-item / .mi-icon / .danger / .menu-divider', '长按消息弹出的菜单。'),
            I('更多面板', '.more-overlay / .more-item / .mi-icon / .mi-label', '底部更多功能面板。'),
            I('图片查看器', '.image-viewer / .iv-image / .iv-nav / .iv-nav-btn / .iv-counter / .iv-actions / .iv-close / .iv-text / .iv-download', '点击图片进入的全屏查看器。'),
            I('图片操作面板', '.iv-sheet / .iv-sheet-card / .iv-sheet-head / .iv-sheet-title / .iv-sheet-x / .iv-sheet-desc / .iv-sheet-input / .iv-sheet-imgwrap / .iv-sheet-actions / .iv-sheet-btn', '图片查看器底部弹层。'),
            I('语音/表情面板', '.voice-sheet-overlay / .voice-sheet / .vs-header / .vs-tabs / .vs-body / .vs-btn / .emoji-panel-overlay / .emoji-panel / .ep-header / .ep-groups / .ep-grid / .ep-item', '语音条/表情包选择面板。'),
            I('通用弹窗', '.ios-alert-overlay / .ios-alert-box / .ios-alert-title / .ios-alert-message / .ios-alert-button', 'ios 风格提示框；输入弹窗 .ios-popup-*。'),
            I('通话记录面板', '.call-sheet / .call-sheet-nav / .call-sheet-title / .call-sheet-body / .call-msg / .call-msg-row / .call-duration / .call-check', '通话记录查看面板。')
          ]
        }
      ]
    },
    {
      id: 'groups',
      title: '群聊',
      root: ROOT_GROUP,
      categories: [
        {
          title: '整体与顶栏',
          items: [
            I('群聊根节点', ROOT_GROUP, '群聊页面根节点，同时带 .nano-chat-inner。'),
            I('容器与顶栏', '.chat-container / .topbar / .back-btn / .topbar-title / .g-meta / .topbar-avatar', '群聊顶栏与标题区域。'),
            I('群公告栏', '.group-notice-bar / .notice-icon / .notice-text / .notice-more / .notice-close', '顶部群公告提示。'),
            I('多选栏', '.multi-select-bar / .ms-actions', '多选操作栏。')
          ]
        },
        {
          title: '消息与气泡',
          items: [
            I('消息区', '.message-scroll / .date-label / .group-typing / .typing-indicator', '消息滚动区、时间与输入中提示。'),
            I('消息行', '.message-row / .left / .right / .tip-row-wrap / .centered / .recalled / .sys-notice', '群聊消息行各种状态。'),
            I('头像与内容', '.message-avatar / .message-content / .chat-time-divider / .msg-name-line / .n-badge / .n-title-inner / .n-name / .name-clickable', '群成员头像、名字与徽标。'),
            I('气泡', '.bubble / .other / .me / .grouped / .mention / .quote-block / .quote-fold / .quote-name / .quote-text', '群聊文字气泡、@ 与引用。'),
            I('翻译/语音/图片', '.translation-text / .translation-bubble / .voice-wrapper / .voice-bubble / .image-bubble / .img-lightbox', '群聊翻译、语音、图片。'),
            I('卡片', '.bubble-card / .card-header / .main-section / .info-section / .card-footer / .card-footer-text / .card-actions / .card-btn / .claimed / .received / .returned / .accepted / .rejected', '群聊卡片通用结构。'),
            I('红包卡片', '.rp-overlay / .rp-nav / .rp-body / .rp-field / .rp-amount-display / .rp-send-btn / .openrp-overlay / .openrp-card / .openrp-open-btn / .rp-detail-overlay / .rp-detail-info / .rp-detail-amount', '群聊红包发送/打开/详情。')
          ]
        },
        {
          title: '底栏',
          items: [
            I('底栏', '.bottom-bar / .more-btn / .input-shell / .above-input / .quote-bar', '群聊输入区。'),
            I('输入', '.input-row / .input / .emoji-btn / .voice-btn / .send-btn', '群聊输入框与按钮。'),
            I('面板', '.more-overlay / .more-item / .longpress-menu / .menu-item / .emoji-panel / .ep-grid / .img-lightbox', '群聊菜单与弹层。')
          ]
        }
      ]
    },
    {
      id: 'offline',
      title: '线下',
      root: ROOT_OFFLINE,
      categories: [
        {
          title: '整体与顶部',
          items: [
            I('线下根节点', '.app', '线下页面最外层容器（offline.html 的 .app）。'),
            I('顶栏', '.topbar / .top-title / .top-btn / .back-icon / .more-icon', '线下的返回、标题与更多按钮。'),
            I('场景栏', '.scene-tabs / .scene-tab / .active / .scene-indicator / .select-bar / .select-actions', '场景切换与选择操作栏。'),
            I('生成状态', '.gen-status / .gen-spinner', '生成中状态提示。')
          ]
        },
        {
          title: '聊天内容',
          items: [
            I('聊天区', '.chat / .empty', '线下正文消息区。'),
            I('消息', '.message / .selected / .message-head / .diary-title', '单条线下消息与选中态。'),
            I('身份行', '.identity-row / .avatar / .avatar-fallback / .nickname / .role-label', '角色/用户头像、昵称与角色标签。'),
            I('心声与思考', '.heart-state / .show-heart / .thinking / .show-thinking', '心声展示与思考展开。'),
            I('状态栏', '.nano-status / .nano-status-head / .nano-status-title / .nano-status-arrow / .nano-status-body', '线下状态栏模块。'),
            I('酒馆状态栏', '.tavern-bar-list / .tavern-bar-row / .tavern-bar-k / .tavern-bar-v / .tavern-bar-text / .tavern-bar-media', 'Tavern 状态栏渲染。'),
            I('开场与信息', '.opening-switcher / .opening-sw-btn / .opening-sw-count / .bio-list / .bio-item / .bio-k / .bio-v / .bio-meter', '开场白切换与角色 Bio 信息。'),
            I('正文块', '.content / .env-block / .psych-block / .dialogue-block / .action-block / .inner-block / .highlight / .editing', '线下正文分块与高亮编辑态。'),
            I('时间与剧情', '.time-row / .clock-icon / .plot-area / .plot-toggle / .plot-options / .plot-opt / .picked', '时间行与剧情选项。'),
            I('操作栏', '.actions / .action / .action-icon / .more-action / .actions-collapsible / .actions-toggle / .edit-bar / .done / .more-menu', '消息操作按钮与编辑栏。')
          ]
        },
        {
          title: '底栏与弹层',
          items: [
            I('输入区', '.bottom / .composer / .round-btn / .avatar-btn / .avatar-fallback / .input / .send / .composer-icon', '线下底部输入与发送。'),
            I('弹窗', '.modal-backdrop / .modal / .error-modal / .modal-body / .modal-title / .modal-text / .modal-buttons / .modal-delete', '通用弹窗。'),
            I('退出/继续弹窗', '.exit-modal / .exit-mem-toggle / .exit-actions / .exit-btn / .exit-cancel / .continue-modal / .modal-continue-ok', '退出与继续生成弹窗。'),
            I('流式与打字', '.typing-card / .typing-dots / .typing-stop / .streaming / .live-reply / .live-think / .live-text / .narration-block', '线下流式输出与打字状态。'),
            I('拍立得/看图', '.offline-polaroid / .offline-polaroid-tape / .offline-polaroid-photo / .offline-polaroid-cap / .offline-iv / .offline-iv-img / .offline-iv-caption / .offline-iv-actions', '线下图片与查看器。'),
            I('线下语音/通话', '.offline-voice / .ov-voice-row / .ov-voice-pill / .ov-wave / .ov-voice-dur / .ov-voice-tools / .offline-call-divider / .oc-line / .oc-label', '线下语音条与通话分隔。')
          ]
        }
      ]
    },
    {
      id: 'xinsu',
      title: '心声',
      root: ROOT_XINSU,
      categories: [
        {
          title: '心声页面',
          items: [
            I('页面根节点', '.xs-page / .xs-app', '心声页面容器，白色卡片式布局。'),
            I('顶部栏', '.xs-top / .xs-icon-btn / .xs-top-title / .xs-top-spacer', '心声顶部返回与标题。'),
            I('正文区', '.xs-main / .xs-article / .xs-author / .xs-avatar / .xs-avatar-fallback / .xs-author-meta', '心声文章与作者信息。'),
            I('作者行', '.xs-name-row / .xs-name / .xs-badge / .xs-date', '作者名称、认证徽标与日期。'),
            I('文章', '.xs-essay-title / .xs-essay-body', '心声标题与正文。'),
            I('空态', '.xs-empty / .xs-empty-title / .xs-empty-sub', '空列表提示。'),
            I('历史列表', '.xs-history / .xs-history-list / .xs-history-open / .xs-hitem / .xs-hitem-main / .xs-hitem-date / .xs-hitem-title / .xs-hitem-excerpt / .xs-hitem-arrow', '历史心声列表。')
          ]
        }
      ]
    },
    {
      id: 'chat-list',
      title: 'chat · 聊天列表',
      root: ROOT_CHAT,
      categories: [
        {
          title: '聊天列表与顶部',
          items: [
            I('页面根节点', '.nano-chat / .app', '聊天 App 列表页根节点。'),
            I('顶栏', '.top-bar / .left / .icon-btn / .title / .right', '列表页顶部栏。'),
            I('头像切换器', '.avatar-switcher / .thin-sep / .user-dropdown / .dropdown-item / .d-avatar / .d-name', '切换当前用户面具/头像菜单。'),
            I('搜索', '.search-wrap / .search-box / .search-clear', '聊天搜索栏。'),
            I('标签切换', '.tabs / .tab-group / .tab / .tab-btn / .active', '消息 / 群聊等标签。'),
            I('列表区域', '.list-area / .chat-list / .chat-item-wrap', '聊天列表容器。'),
            I('会话项', '.chat-item / .chat-item-inner / .chat-avatar / .content / .row1 / .name / .time / .msg / .chat-unread / .pinned', '单个聊天项：头像、名字、预览、时间、未读与置顶。'),
            I('左滑操作', '.chat-swipe-actions / .chat-swipe-front / .swiped / .chat-swipe-btn / .pin / .del', '会话项左滑置顶/删除。'),
            I('空态', '.no-result / .empty', '无结果/空列表提示。'),
            I('建群弹窗', '.group-modal / .group-modal-card / .group-form-group / .group-avatar-picker / .g-avatar / .group-member-list / .group-member-item / .gm-avatar / .gm-name / .gm-remove / .group-modal-actions', '新建群聊弹窗。')
          ]
        },
        {
          title: '个人主页（chat 内）',
          items: [
            I('资料头', '.profile-header / .profile-avatar-wrap / .profile-avatar / .profile-info / .profile-stats / .stat / .num / .label', '个人主页头部与统计。'),
            I('名字与个签', '.profile-name-row / .profile-name / .profile-bio / .profile-actions', '网名、个签与编辑操作区。'),
            I('功能列表', '.func-list / .func-card / .icon-wrap / .func-text / .func-title / .func-desc / .arrow', '设置/功能入口列表。'),
            I('底部坞', '.dock-wrap / .dock / .dock-btn', '个人主页底部按钮栏。')
          ]
        }
      ]
    },
    {
      id: 'character',
      title: 'chat · 角色页',
      root: '.app-container',
      categories: [
        {
          title: '角色页结构',
          items: [
            I('页面容器', '.app-container / .content', '角色卡片列表页。'),
            I('导航栏', '.nav-bar / .page-header / .page-back / .page-title / .at-btn', '顶部返回、标题、@ 按钮。'),
            I('编辑控制', '.edit-controls / .edit-title / .edit-btn / .cancel-btn / .danger', '多选/编辑/删除控件。'),
            I('角色卡网格', '.card-grid / .character-card / .w3 / .org / .selected / .card-avatar / .card-name / .card-badge / .card-check', '角色卡片及头像、名字、徽标、选中态。'),
            I('空态与存储提示', '.empty-state / .empty-icon / .empty-title / .empty-desc / .storage-warning', '空态与存储警告。'),
            I('悬浮操作', '.rail / .lens / .action-btn / .scrim', '侧边/悬浮操作按钮。'),
            I('弹窗', '.modal-overlay / .modal-card / .modal-title / .form-group / .modal-actions / .form-btn / .modal-btn', '编辑角色/导入等弹窗。'),
            I('编辑面板', '.edit-topbar / .edit-topbar-back / .edit-topbar-title / .edit-topbar-save / .edit-body', '角色详情编辑页顶栏与正文。'),
            I('头像设置', '.avatar-center / .avatar-picker / .avatar-modal-card / .avatar-subtitle / .avatar-inset-card / .avatar-form-row / .avatar-row-label / .avatar-row-content / .avatar-action-link / .avatar-url-input / .avatar-thumb / .avatar-reset-btn / .avatar-modal-footer / .avatar-footer-btn', '角色头像选择/上传弹窗。'),
            I('世界书绑定', '.worldbook-area / .worldbook-list / .worldbook-tag / .wb-remove / .wb-group / .worldbook-add-row / .btn-add-wb / .btn-select-all / .worldbook-group-bind-row / .btn-bind-group', '角色绑定世界书区域。'),
            I('正则/导出', '.regex-area / .regex-item / .regex-item-main / .regex-item-name / .regex-item-sub / .regex-foot / .ticket-export-btn / .ticket-export-hint', '角色正则与导出票券。'),
            I('提示框', '.ios-alert-card / .ios-alert-title / .ios-alert-message / .ios-alert-footer / .ios-alert-btn', '角色页提示弹窗。')
          ]
        }
      ]
    },
    {
      id: 'moments',
      title: 'chat · 朋友圈',
      root: '.moments-container',
      categories: [
        {
          title: '朋友圈结构',
          items: [
            I('页面容器', '.moments-container / .page-view / .active', '朋友圈页面与页面视图。'),
            I('顶栏', '.top-nav / .nav-back / .nav-title / .nav-actions / .nav-icon-plain / .nav-right-btn / .nav-action', '朋友圈顶部导航。'),
            I('个人头部', '.moments-header / .cover-img / .user-info-box / .user-text-wrap / .user-name / .user-avatar', '封面、头像、昵称区域。'),
            I('动态列表', '.feed-list / .feed-item / .feed-avatar / .feed-content-box / .feed-author / .feed-text', '动态列表项、作者与正文。'),
            I('图片网格', '.grid-photos / .grid-1 / .grid-2 / .grid-3 / .grid-4 / .detail-images / .timeline-img-box', '配图九宫格/单图。'),
            I('元信息', '.feed-meta / .feed-time-location / .more-action-btn / .action-popover / .detail-action-popover / .show / .pop-item', '时间地点与更多操作弹出菜单。'),
            I('互动', '.interaction-box / .likes-line / .comments-area / .comments-icon / .comments-list / .comment-item / .comment-user / .comment-del', '点赞与评论区。'),
            I('发布', '.post-input / .upload-grid / .upload-item / .upload-add-icon / .remove-img / .post-option-list / .post-option-item / .option-left / .option-right', '发布动态输入、图片上传与选项。'),
            I('个人时间线', '.profile-header / .profile-timeline / .timeline-row / .timeline-date / .timeline-day / .timeline-month / .timeline-content / .timeline-text', '个人朋友圈时间线。'),
            I('详情', '.detail-content / .detail-author / .d-name / .detail-text / .detail-more-menu', '动态详情。'),
            I('弹窗/菜单', '.modal-mask / .modal-sheet / .modal-sheet-item / .modal-content-body / .modal-input / .modal-btn-confirm / .comment-textarea', '评论/操作底部弹层。'),
            I('封面设置', '.cover-modal-content / .cover-modal-icon / .sub-desc / .cover-option-grid / .cover-option-btn / .cover-opt-icon / .cover-opt-label / .cover-opt-hint / .cover-modal-divider / .cover-modal-cancel', '朋友圈封面设置弹层。'),
            I('图片查看器', '.mm-viewer / .mm-viewer-stage / .mm-viewer-text / .mm-viewer-bar / .mm-vbtn / .mm-sheet / .mm-sheet-card', '朋友圈大图/文字查看器。'),
            I('加载/错误', '.moments-loading / .ml-spinner / .api-err-block / .api-err-label / .api-err-value / .api-err-reason / .api-err-hint / .api-err-badge', '加载与 API 错误提示。')
          ]
        }
      ]
    },
    {
      id: 'home',
      title: 'chat · 主页',
      root: '#app',
      categories: [
        {
          title: '主页（home）',
          items: [
            I('主页容器', '.phone / .pager / .topbar', '主页手机外壳与顶栏。'),
            I('编辑与按钮', '.eb / .add / .fin / .strip / .dots / .sizepop', '编辑、完成、添加、分页点与尺寸弹层。'),
            I('底部坞', '.dock / .sheet / .mask / .panel / .grab / .toast', '底部快捷栏与弹出面板。'),
            I('内容卡片', '.edbody / .edrow / .edname / .chips / .chk / .grow / .btn', '编辑面板与选项。'),
            I('消息/应用卡片', '.msg / .card / .photo / .title / .sub / .row / .t / .tt / .hd / .who / .more / .ft', '桌面/主页常用消息、应用、照片卡片。'),
            I('壁纸与组件', '.img-slot / .custom-fill / .app-icon-custom / .app-name / .ring / .bubble / .inp', '壁纸、自定义图标与输入框。'),
            I('底部/播放器', '.dock .play / .lyr / .prog / .trk / .fr / .mini / .ttl / .cap', '主页底部与播放器组件。')
          ]
        }
      ]
    }
  ];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m];
    });
  }

  var page = document.getElementById('styleRefPage');
  if (!page) return;
  var scopeSel = document.getElementById('styleRefScope');
  var scopeTitle = document.getElementById('styleRefScopeTitle');
  var searchEl = document.getElementById('styleRefSearch');
  var listEl = document.getElementById('styleRefList');
  var emptyEl = document.getElementById('styleRefEmpty');
  var scrollEl = document.getElementById('styleRefScroll');
  var toastEl = document.getElementById('toast');
  var currentScope = SCOPES[0].id;
  var openKeys = {};

  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { toastEl.classList.remove('show'); }, 1500);
  }
  function copyText(text, ok) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast(ok || '已复制'); }, function () { fallback(text, ok); });
        return;
      }
    } catch (e) {}
    fallback(text, ok);
  }
  function fallback(text, ok) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      toast(ok || '已复制');
    } catch (e) { toast('复制失败'); }
  }

  function getScope(id) {
    for (var i = 0; i < SCOPES.length; i++) if (SCOPES[i].id === id) return SCOPES[i];
    return SCOPES[0];
  }
  function scopeAllText(scope) {
    var out = ['Nano 样式类名参考 · ' + scope.title, '根节点：' + scope.root, '所有 .nano-* 都是额外别名，旧类名全部保留。', ''];
    scope.categories.forEach(function (cat) {
      out.push('【' + cat.title + '】');
      cat.items.forEach(function (it) {
        out.push('- ' + it.name + '\n  ' + it.sel + '\n  ' + it.desc);
      });
      out.push('');
    });
    return out.join('\n');
  }

  function render() {
    var scope = getScope(currentScope);
    if (scopeTitle) scopeTitle.textContent = scope.title;
    var q = String(searchEl && searchEl.value || '').trim().toLowerCase();
    var html = '';
    var total = 0;
    scope.categories.forEach(function (cat, ci) {
      var items = cat.items.filter(function (it) {
        if (!q) return true;
        return (it.name + ' ' + it.sel + ' ' + it.desc).toLowerCase().indexOf(q) >= 0;
      });
      if (!items.length) return;
      total += items.length;
      html += '<div class="sr-cat"><div class="sr-cat-head"><div class="sr-cat-title">' + esc(cat.title) + '</div><div class="sr-cat-count">' + items.length + '</div></div>';
      items.forEach(function (it) {
        var key = scope.id + '|' + ci + '|' + it.sel + '|' + it.name;
        var open = !!openKeys[key];
        html += '<div class="sr-item' + (open ? ' open' : '') + '" data-key="' + esc(key) + '">'
          + '<button class="sr-item-row" type="button">'
          + '<span class="sr-item-name">' + esc(it.name) + '</span>'
          + '<svg class="sr-item-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>'
          + '</button>'
          + '<div class="sr-item-body">'
          + '<code class="sr-sel">' + esc(it.sel) + '</code>'
          + (it.desc ? '<div class="sr-item-desc">' + esc(it.desc) + '</div>' : '')
          + '<div class="sr-item-actions"><button class="sr-item-copy" type="button" data-copy="' + esc(it.sel) + '">复制选择器</button></div>'
          + '</div></div>';
      });
      html += '</div>';
    });
    listEl.innerHTML = html;
    if (emptyEl) emptyEl.style.display = total ? 'none' : 'block';
    Array.prototype.forEach.call(listEl.querySelectorAll('.sr-item-row'), function (btn) {
      btn.addEventListener('click', function () {
        var item = btn.closest('.sr-item');
        if (!item) return;
        var key = item.getAttribute('data-key');
        var willOpen = !item.classList.contains('open');
        item.classList.toggle('open', willOpen);
        if (willOpen) openKeys[key] = true; else delete openKeys[key];
      });
    });
    Array.prototype.forEach.call(listEl.querySelectorAll('.sr-item-copy'), function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        copyText(btn.getAttribute('data-copy') || '', '已复制选择器');
      });
    });
  }

  function buildScopeOptions() {
    if (!scopeSel) return;
    scopeSel.innerHTML = SCOPES.map(function (s) {
      return '<option value="' + esc(s.id) + '">' + esc(s.title) + '</option>';
    }).join('');
    scopeSel.value = currentScope;
  }

  function openPage() {
    page.classList.add('show');
    page.setAttribute('aria-hidden', 'false');
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    if (scrollEl) scrollEl.scrollTop = 0;
    render();
  }
  function closePage() {
    page.classList.remove('show');
    page.setAttribute('aria-hidden', 'true');
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
    // 返回到美化 app 后保持滚动位置不变
  }

  var openBtn = document.getElementById('openStyleRef');
  if (openBtn) openBtn.addEventListener('click', openPage);
  var backBtn = document.getElementById('styleRefBack');
  if (backBtn) backBtn.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    closePage();
  });
  if (scopeSel) scopeSel.addEventListener('change', function () {
    currentScope = scopeSel.value;
    openKeys = {};
    render();
  });
  if (searchEl) searchEl.addEventListener('input', render);
  var copyAllBtn = document.getElementById('styleRefCopyAll');
  if (copyAllBtn) copyAllBtn.addEventListener('click', function () {
    copyText(scopeAllText(getScope(currentScope)), '已复制类名参考');
  });

  buildScopeOptions();
  render();
})();
