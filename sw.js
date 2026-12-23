/* sw.js — 用于 PWA 安装、通知点击聚焦、静态资源加速。
   缓存策略（解决“每次打开都要好几秒”与“每次更新都整站重载”）：
     · 缓存名固定、发版不清空：未改动的资源一直命中缓存，只下载真正改过的文件。
       只有从更老的版本升级上来时，才会清理一次旧名字的缓存。
     · HTML：首屏 index.html 与 home.html 先联网（no-store），最多等 0.25 秒就先用缓存；
       其余子页面先用缓存秒开，后台静默更新，下次打开即最新。
       页面 URL 不再拼构建号，避免每次发版所有 iframe 换 key 全部重新下载。
     · CSS / JS / 图片 / 图标 / 字体：先用缓存秒开；改过的文件请同步改对应的 ?v=，
       没有 ?v= 的资源会在后台静默更新。
     · 跨域（CDN）请求不拦截，交给浏览器自己的缓存
   注意：Service Worker 无法在应用被关闭后持续运行 AI 生成，
   “后台回复”依赖页面常驻 + 音频保活；真正的“关闭也能收到”需要服务端配合（见 push 事件）。 */
'use strict';

// 缓存代号固定不变：发版不要改这里。改了会触发一次整站缓存清理，所有页面又要重新下载。
  var CACHE = 'nano-static-v457';
var STATIC_RE = /\.(css|js|json|png|jpg|jpeg|webp|svg|gif|ico|woff2?|ttf|mp3)$/i;
var HTML_NET_TIMEOUT_MS = 250;        // 首屏 HTML 有缓存时最多等 0.25 秒，超时立刻上缓存

// 与客户端 NanoScope.appId 使用同一套算法：用「站点根目录」区分不同部署。
// 例如 /nano-mobile-chat/ 和 /nano/ 会得到不同 appId，旧 Nano 的推送不会弹到新纳米。
function appIdFromRoot(root) {
    var s = '';
    try {
        var u = new URL(root, self.location.href);
        s = u.origin + u.pathname.replace(/\/+$/, '');
    } catch (e) { s = String(root || self.location.href); }
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return 'app_' + h.toString(36);
}
var APP_ID = appIdFromRoot(self.registration.scope);

function cachePut(cache, req, res) {
    try {
        var h = new Headers(res.headers);
        h.set('x-nano-at', String(Date.now()));
        return cache.put(req, new Response(res.clone().body, {
            status: res.status, statusText: res.statusText, headers: h
        }));
    } catch (e) {}
}

function shouldRevalidate(cached, url) {
    // 不带 ?v= 的资源每次都后台更新；带 ?v= 的版本化资源视为不可变，
    // 但超过 12 小时也后台校验一次，避免“某页忘了改 ?v= 导致永远拿旧文件”。
    if (!url.searchParams.has('v')) return true;
    try {
        var at = Number(cached.headers.get('x-nano-at') || 0);
        if (!at) return true;
        return (Date.now() - at) > 12 * 60 * 60 * 1000;
    } catch (e) { return false; }
}

function offlinePage() {
    return new Response(
        '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>离线</title><div style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;padding:32px 20px;color:#333">' +
        '<h2 style="font-size:18px;margin:0 0 8px">当前网络不可用</h2>' +
        '<p style="font-size:14px;color:#777;margin:0">请检查网络后重试，或返回上一页。</p></div>',
        { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
}

// 新 SW 安装时后台预缓存最常用页面引用的 JS/CSS：
// 旧 SW 继续秒开旧缓存，新版本资源在后台下完，下次打开/更新后进入不用再等一堆脚本下载。
var CRITICAL_PRECACHE_PAGES = ['html/chat_inner.html', 'html/moments.html', 'html/offline.html', 'html/ins.html'];
function precacheCritical(cache) {
    var scope = self.registration.scope;
    function cacheOne(u) {
        return cache.match(u).then(function (hit) {
            if (hit) return;
            return fetch(u, { credentials: 'same-origin' }).then(function (res) {
                if (res && res.status === 200) return cachePut(cache, new Request(u), res);
            }).catch(function () {});
        });
    }
    return Promise.all(CRITICAL_PRECACHE_PAGES.map(function (page) {
        var pageUrl = new URL(page, scope).href;
        var cleanUrl = pageUrl.split('#')[0].split('?')[0];
        return fetch(pageUrl, { cache: 'no-store' }).then(function (res) {
            if (!res || res.status !== 200) return null;
            return res.text().then(function (html) {
                try {
                    cachePut(cache, new Request(cleanUrl), new Response(html, {
                        status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' }
                    }));
                } catch (e) {}
                var re = /(?:src|href)\s*=\s*["']([^"']+)["']/gi;
                var urls = [], m;
                while ((m = re.exec(html))) {
                    var s = m[1];
                    if (!s || /^(data:|blob:|about:|javascript:|#)/i.test(s)) continue;
                    if (!/\.(?:js|css)(?:[?#]|$)/i.test(s)) continue;
                    try {
                        var abs = new URL(s, pageUrl);
                        if (abs.origin === self.location.origin) urls.push(abs.href);
                    } catch (e2) {}
                }
                var idx = 0;
                function worker() {
                    if (idx >= urls.length) return Promise.resolve();
                    var u = urls[idx++];
                    return cacheOne(u).then(worker, worker);
                }
                var jobs = [];
                for (var k = 0; k < Math.min(4, urls.length); k++) jobs.push(worker());
                return Promise.all(jobs);
            });
        }).catch(function () {});
    }));
}
self.addEventListener('install', function (event) {
    self.skipWaiting();
    event.waitUntil(caches.open(CACHE).then(precacheCritical).catch(function () {}));
});

self.addEventListener('activate', function (event) {
    event.waitUntil(
        caches.keys().then(function (keys) {
            // 只清理旧版按版本号命名的缓存；当前固定缓存名保留，发版不再整站重新下载。
            return Promise.all(keys.map(function (k) {
                if (k === CACHE) return null;
                if (k.indexOf('nano-static') !== 0) return null;
                return caches.delete(k);
            }));
        }).then(function () { return self.clients.claim(); })
    );
});

self.addEventListener('fetch', function (event) {
    var req = event.request;
    if (req.method !== 'GET') return;
    var url;
    try { url = new URL(req.url); } catch (e) { return; }
    if (url.origin !== self.location.origin) return;

    var isHTML = req.mode === 'navigate' || /\.html?$/i.test(url.pathname) || /\/$/.test(url.pathname);
    if (isHTML) {
        // 首屏 index.html / home.html 先联网，最多等 0.25 秒；网络慢时立刻用缓存。
        // 其余子页面直接命中缓存秒开，后台静默更新，下次打开就是最新。
        // 页面 URL 不拼构建号：发版后未改动的页面继续用缓存，不会整站重新下载。
        var isRoot = /\/$/.test(url.pathname) || /\/index\.html?$/i.test(url.pathname);
        var isHome = /\/home\.html$/i.test(url.pathname);
        // 图库删除逻辑改动后必须拿到新页面，否则旧 HTML 会继续引用旧的 nano-gallery/gallery 脚本。
        var isGallery = /\/gallery\.html$/i.test(url.pathname);
        // 只让真正需要立刻拿到新版本的设置/入口页走短暂联网；聊天、线下、朋友圈等 app 页先上缓存秒开，
        // 后台再静默更新，避免更新后第一次进入一直卡「正在加载」。
        var isEntry = isRoot || isHome || isGallery || /\/chat-presets\.html$/i.test(url.pathname) || /\/settings\.html$/i.test(url.pathname)
            || /\/offline-setting\.html$/i.test(url.pathname)
            || /\/settings-account\.html$/i.test(url.pathname)
            || /\/favorite\.html$/i.test(url.pathname)
            || /\/inner-setting\.html$/i.test(url.pathname);
        var versioned = url.searchParams.has('v');
        var isPrewarm = false;
        try { isPrewarm = !!(req.headers && req.headers.get('x-nano-prewarm') === '1'); } catch (e) {}
        // 页面缓存 key 去掉查询参数：chat_inner.html?chat=xxx 共用同一份 HTML，不必每次换 chat 都重新下载。
        var htmlKey = req;
        try {
            var clean = new URL(url.href);
            clean.search = '';
            clean.hash = '';
            htmlKey = new Request(clean.href, { method: 'GET' });
        } catch (e) { htmlKey = req; }
        event.respondWith(
            caches.open(CACHE).then(function (cache) {
                return cache.match(htmlKey).then(function (c) { return c || cache.match(req); }).then(function (cached) {
                    // 以前 versioned 的缓存 HTML 会直接返回且永不后台更新，发版后 chat_inner/offline 等页面一直拿不到新结构；统一走后缓存秒开 + 后台更新。

                    var network = fetch(req, { cache: 'no-store' }).then(function (res) {
                        try { if (res && res.status === 200) cachePut(cache, htmlKey, res); } catch (e) {}
                        return res;
                    }).catch(function () { return null; });

                    if (isPrewarm) {
                        return network.then(function (res) { return res || cached || offlinePage(); });
                    }
                    if (!cached) {
                        return network.then(function (res) {
                            if (res) return res;
                            if (!isRoot) return offlinePage();
                            return caches.match('./index.html').then(function (r) {
                                return r || offlinePage();
                            });
                        });
                    }
                    // 所有带缓存 HTML 都先用缓存秒开，网络新版本在后台更新；
                    // 最多等 HTML_NET_TIMEOUT_MS，避免弱网/挂起请求把页面卡到几十秒甚至两分钟。
                    event.waitUntil(network.catch(function () {}));
                    return Promise.race([
                        network.then(function (res) { return res || cached; }),
                        new Promise(function (resolve) { setTimeout(function () { resolve(cached); }, HTML_NET_TIMEOUT_MS); })
                    ]).catch(function () { return cached; });
                });
            })
        );
        return;
    }

    // 页面预热清单必须每次拿到最新版本：否则清单被旧缓存挡住，发版后预热永远不知道哪些页面变了。
    if (/\/nano-page-manifest\.json$/i.test(url.pathname)) {
        event.respondWith(
            caches.open(CACHE).then(function (cache) {
                return cache.match(req).then(function (cached) {
                    var network = fetch(req, { cache: 'no-store' }).then(function (res) {
                        try { if (res && res.status === 200) cachePut(cache, req, res); } catch (e) {}
                        return res;
                    }).catch(function () { return null; });
                    if (!cached) {
                        return network.then(function (res) {
                            return res || new Response('{}', { headers: { 'Content-Type': 'application/json' } });
                        });
                    }
                    event.waitUntil(network.catch(function () {}));
                    return Promise.race([
                        network.then(function (res) { return res || cached; }),
                        new Promise(function (resolve) { setTimeout(function () { resolve(cached); }, 500); })
                    ]).catch(function () { return cached; });
                });
            })
        );
        return;
    }

    // JS 采用「先用缓存秒开，后台静默更新」（stale-while-revalidate）：
    // 带 ?v= 的资源是版本化资源，内容不会变，直接命中缓存，不再每次回源；
    // 不带版本号的脚本才在后台静默更新，避免一次打开几十个脚本时把网络占满。
    if (/\.js$/i.test(url.pathname)) {
        event.respondWith(
            caches.open(CACHE).then(function (cache) {
                return cache.match(req).then(function (cached) {
                    if (cached) {
                        if (shouldRevalidate(cached, url)) {
                            event.waitUntil(fetch(req, { cache: 'no-cache' }).then(function (res) {
                                try { if (res && res.status === 200) cachePut(cache, req, res); } catch (e) {}
                            }).catch(function () {}));
                        }
                        return cached;
                    }
                    return fetch(req).then(function (res) {
                        try { if (res && res.status === 200) cachePut(cache, req, res); } catch (e) {}
                        return res;
                    }).catch(function () { return cached; });
                });
            })
        );
        return;
    }

    if (!STATIC_RE.test(url.pathname)) return;
    event.respondWith(
        caches.open(CACHE).then(function (cache) {
            return cache.match(req).then(function (cached) {
                // 有缓存就立刻返回，不再等网络（之前会先等最多 700ms，导致每次打开都慢半拍）。
                if (cached) {
                    if (shouldRevalidate(cached, url)) {
                        event.waitUntil(fetch(req, { cache: 'no-cache' }).then(function (res) {
                            try { if (res && res.status === 200) cachePut(cache, req, res); } catch (e) {}
                        }).catch(function () {}));
                    }
                    return cached;
                }
                return fetch(req).then(function (res) {
                    try { if (res && res.status === 200) cachePut(cache, req, res); } catch (e) {}
                    return res;
                }).catch(function () { return cached; });
            });
        })
    );
});

// 真正的「应用已关闭也能收到」推送需要服务端配合（Web Push）：
// 服务端拿 VAPID 私钥向这里的订阅端点发 push，下面的 push 事件就会弹系统通知。
// 主动消息 / 朋友圈可由 Worker cron 到点生成后推送；内容暂存在服务端，App 打开后再合并。
// 页面/iframe 请求在 SW 上下文弹系统通知（iOS 上比页面直接 showNotification 更稳）
self.addEventListener('message', function (event) {
    var d = event && event.data;
    if (!d || d.type !== 'nanoShowNotification') return;
    var opts = (d.options && typeof d.options === 'object') ? d.options : {};
    event.waitUntil(self.registration.showNotification(d.title || 'Nano', opts).catch(function () {}));
});

self.addEventListener('push', function (event) {
    var data = { title: 'Nano', body: '你有一条新消息', target: '' };
    try {
        if (event.data) {
            try { Object.assign(data, event.data.json()); }
            catch (e) { data.body = event.data.text ? event.data.text() : data.body; }
        }
    } catch (e) {}
    // 服务端如果误把别的站点/别的用户的消息发到这个订阅，直接丢弃。
    // appId 是站点根目录的哈希，不包含用户隐私；旧推送没有 appId 时按旧逻辑放行。
    if (data.appId && data.appId !== APP_ID) {
        event.waitUntil(Promise.resolve());
        return;
    }
    event.waitUntil((async function () {
        var showSystem = function () {
            return self.registration.showNotification(data.title || 'Nano', (function () {
                var o = {
                    body: data.body || '',
                    // 服务端可能给同一角色/多条消息用相同 tag；追加唯一后缀，避免多条通知互相覆盖。
                    tag: (data.tag ? (String(data.tag) + '-') : 'nano-push-') + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
                    icon: data.icon || 'icons/icon-bunny-192.png',
                    badge: data.badge || 'icons/icon-bunny-192.png',
                    silent: data.silent === true,
                    renotify: data.renotify !== false,
                    vibrate: [90, 50, 90],
                    timestamp: Number(data.ts) || Date.now(),
                    data: { target: data.target || '', name: data.name || data.title || '', appId: data.appId || APP_ID }
                };
                if (data.reply && String(data.target || '').indexOf('ss-reply:') === 0) {
                    o.actions = [{ action: 'reply', type: 'text', title: '回复', placeholder: '回复 ' + (data.name || data.title || 'TA') + '…' }];
                }
                return o;
            })());
        };
        // 只有「真正在前台、窗口有焦点且页面可见」时才交给内置胶囊通知栏。
        // 不能只用 visibilityState：开启保活音频后，PWA 退到后台仍可能被判定为
        // visible，页面又可能因为音频保活而误回执，结果系统通知被吞掉。
        // 这里先投递给所有窗口，再由页面用 document.hasFocus() + !document.hidden
        // 决定是否回执；页面没回执（后台/锁屏/被冻结）就一定会走系统通知。
        var pushId = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        var acked = false;
        var onAck = function (e) {
            try {
                if (e && e.data && e.data.type === 'nanoPushAck' && String(e.data.id || '') === pushId) acked = true;
            } catch (err) {}
        };
        try {
            var list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
            var wins = (list || []).filter(Boolean);
            if (wins.length) {
                // iOS 支持 WindowClient.focused/visibilityState 时，后台直接弹系统通知，
                // 前台才投递给页面走站内通知，避免站内/系统同时弹或后台被吞。
                var ua = String((self.navigator && self.navigator.userAgent) || '');
                var isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && (self.navigator && self.navigator.maxTouchPoints || 0) > 1);
                if (isIOS) {
                    var known = wins.some(function (c) { return typeof c.focused === 'boolean'; });
                    var focused = wins.some(function (c) { return c.focused === true && c.visibilityState === 'visible'; });
                    if (known && !focused) return showSystem();
                }
                try { self.addEventListener('message', onAck); } catch (e) {}
                wins.forEach(function (c) {
                    try {
                        c.postMessage({
                            type: 'appNotify',
                            title: data.title || 'Nano',
                            body: data.body || '',
                            app: data.channel || '',
                            avatar: data.icon || '',
                            name: data.name || data.title || '',
                            target: data.target || '',
                            fromPush: true,
                            pushId: pushId
                        });
                    } catch (e) {}
                });
                await new Promise(function (resolve) { setTimeout(resolve, 1500); });
                try { self.removeEventListener('message', onAck); } catch (e) {}
                if (acked) return;
            }
        } catch (e) {}
        return showSystem();
    })());
});

self.addEventListener('notificationclick', function (event) {
    var pdata = event.notification.data || {};
    var ptarget = pdata.target || '';
    // 「通知内直接回复」（Android 网页通知的文本动作）：把文本回传页面，不用打开输入页
    if (event.action === 'reply' && event.reply) {
        event.notification.close();
        var rChat = pdata.chatId || '';
        if (ptarget.indexOf('ss-reply:') === 0) {
            var __sr = ptarget.slice(9);
            var __sc = __sr.indexOf(':');
            rChat = __sc === -1 ? __sr : __sr.slice(0, __sc);
        }
        event.waitUntil(
            self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
                for (var i = 0; i < list.length; i++) {
                    var c = list[i];
                    if ('focus' in c) {
                        try { c.postMessage({ type: 'notifyReply', chatId: rChat, text: String(event.reply) }); } catch (e) {}
                        return c.focus();
                    }
                }
                if (self.clients.openWindow) {
                    return self.clients.openWindow('./index.html?ssreply=' + encodeURIComponent(rChat) + '&sstext=' + encodeURIComponent(String(event.reply)));
                }
            })
        );
        return;
    }
    event.notification.close();
    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
            for (var i = 0; i < list.length; i++) {
                var c = list[i];
                if ('focus' in c) {
                    try { c.postMessage({ type: 'notifyOpen', target: ptarget }); } catch (e) {}
                    return c.focus();
                }
            }
            if (self.clients.openWindow) {
                // 应用已被关闭：把目标带在 URL 上，冷启动后 index.html 会自己跳转
                var t = ptarget;
                return self.clients.openWindow('./index.html' + (t ? ('?open=' + encodeURIComponent(t)) : ''));
            }
        })
    );
});
