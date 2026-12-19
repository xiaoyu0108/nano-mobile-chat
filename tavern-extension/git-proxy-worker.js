// Cloudflare Worker：给 SillyTavern 在国内安装 nano-bridge 扩展用的 Git / ZIP 反代
// 部署后，在 SillyTavern「安装扩展」里填：
//   https://你的worker域名/xiaoyu0108/nano-bridge.git
// 仅代理 xiaoyu0108/nano-bridge，避免变成公开代理。
const ALLOWED_PATH = '/xiaoyu0108/nano-bridge';

export default {
  async fetch(request) {
    const url = new URL(request.url);
    let path = url.pathname;

    if (path === '/' || path === '') {
      return new Response(
        'Nano Bridge Git Proxy\n\n' +
        'SillyTavern 安装扩展地址：\n' +
        '  https://' + url.host + '/xiaoyu0108/nano-bridge.git\n\n' +
        '手动安装 ZIP：\n' +
        '  https://' + url.host + '/xiaoyu0108/nano-bridge/archive/refs/heads/main.zip\n',
        { headers: { 'content-type': 'text/plain; charset=utf-8' } }
      );
    }

    if (path !== ALLOWED_PATH && !path.startsWith(ALLOWED_PATH + '/') && !path.startsWith(ALLOWED_PATH + '.git')) {
      return new Response('Not allowed', { status: 403 });
    }

    // 手动下载 zip / 源码文件走 codeload / raw
    if (path.includes('/archive/')) {
      const target = 'https://codeload.github.com' + path + url.search;
      const res = await fetch(target, { method: 'GET', redirect: 'follow' });
      const headers = new Headers(res.headers);
      headers.set('content-disposition', 'attachment; filename="nano-bridge.zip"');
      return new Response(res.body, { status: res.status, headers });
    }

    // Git Smart HTTP：/xiaoyu0108/nano-bridge.git/info/refs 与 /git-upload-pack
    const targetUrl = 'https://github.com' + path + url.search;
    const headers = new Headers();
    const allow = ['user-agent', 'accept', 'content-type', 'content-length', 'content-encoding',
      'accept-encoding', 'git-protocol', 'authorization', 'pragma', 'cache-control'];
    for (const k of allow) {
      const v = request.headers.get(k);
      if (v) headers.set(k, v);
    }
    if (!headers.has('user-agent')) headers.set('user-agent', 'git/2.43.0');

    const init = {
      method: request.method,
      headers,
      redirect: 'follow'
    };
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      init.body = request.body;
      init.duplex = 'half';
    }
    const res = await fetch(targetUrl, init);
    const out = new Headers();
    for (const k of ['content-type', 'cache-control', 'content-encoding', 'content-length', 'etag', 'last-modified']) {
      const v = res.headers.get(k);
      if (v) out.set(k, v);
    }
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
  }
};
