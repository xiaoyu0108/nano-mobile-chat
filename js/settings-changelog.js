(function () {
    'use strict';

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }

    function render() {
        var wrap = document.getElementById('changelogList');
        if (!wrap) return;
        var list = (window.NanoUpdate && Array.isArray(window.NanoUpdate.changelog)) ? window.NanoUpdate.changelog : [];
        wrap.innerHTML = '';
        if (!list.length) {
            wrap.appendChild(el('div', 'hint', '暂无更新日志。'));
            return;
        }
        list.forEach(function (entry) {
            if (!entry) return;
            var card = el('section', 'cl-card');
            var head = el('div', 'cl-head');
            head.appendChild(el('span', 'cl-ver', 'v' + String(entry.version || '')));
            head.appendChild(el('span', 'cl-date', String(entry.date || '')));
            card.appendChild(head);
            var ul = el('ul', 'cl-items');
            (Array.isArray(entry.items) ? entry.items : []).forEach(function (text) {
                if (!text) return;
                ul.appendChild(el('li', '', String(text)));
            });
            card.appendChild(ul);
            wrap.appendChild(card);
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
    else render();
})();
