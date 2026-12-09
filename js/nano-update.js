// 更新日志弹窗：进入 Nano 时若版本有变，展示一次本次更新内容。
// 白底黑字 + 粉色点缀，英文用手写艺术字；只展示对普通用户有用的更新。
// 每次大更新只要把 CURRENT_VERSION 改掉，并在 CHANGELOG 顶部加一条即可自动再弹一次。
(function () {
    'use strict';

    var CURRENT_VERSION = '2.4.6';
    var SEEN_KEY = 'nano_update_seen_version';

    // 最新版本放最上面；future 更新往上加即可。只写用户能感知到的变化。
    var CHANGELOG = [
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
        var items = (currentEntry().items) || [];
        var check = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.2"></circle><path d="M7.6 12.4l3 3 5.8-6.3"></path></svg>';
        var html = '';
        if (items.length) {
            items.forEach(function (it) {
                html += '<div class="nu-item"><span class="nu-ico">' + check + '</span><span class="nu-text">' + esc(it) + '</span></div>';
            });
        } else {
            html = '<div class="nu-item"><span class="nu-text">本次没有单独的更新说明。</span></div>';
        }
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

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', maybeShow);
    } else {
        maybeShow();
    }
})();
