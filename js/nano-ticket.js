// nano-ticket.js — 无后端离线激活票（Nano × Tavern）
// 酒馆扩展用 ECDSA P-256 私钥签发每人不同的激活票（可导出 PNG / 文本码）；
// Nano 端只保存公钥离线验签，通过后解锁酒馆 PNG / 预设导入权限。
(function () {
  'use strict';
  if (window.NanoTicket) return;

  var STORAGE_KEY = 'nano_offline_activation_ticket_v1';
  var PUBLIC_JWK = {
    kty: 'EC',
    x: 'huHzJpYxo3QmjQ_Z6_vBD5sL3DcvBdgvNae5MCUfnAc',
    y: 'ke_xCN4k8Ktc2PjtJqfNE7eI-FrP1wKAO1Qzjxsrr1s',
    crv: 'P-256'
  };

  // NANO2：纯 JS RSA-PKCS1v1.5 + SHA-256 验签（不依赖 crypto.subtle，HTTP 环境也能用）
  var RSA_JWK = {
    n: '2Rsf93K9SW0c48k6U2rN4B3aWmqB8ZslGXnyv1Fi3ii2LMetAdkn1ZrjHuUlDbZpLtXjgE5JKkVU20BOMP40n0QZB2cHmWEHybVENg2OsOTahVvZkulkWUgPRGbGT0M3iSmAUOCi9wcGIRfmh6nNYJIeHeTwF-kBZ-DgIlKy4mN2N0qcB0rmpGvrk5hLFhRjPSXCUn30u8BG4gkfJI-okb-6wJewDfNiLWnnYrO-Wgl1JIDrYmj04KRWnWU0_FyZYj5wSQXdQCTkB1MI1M5s6gTVzp-rETNiqQz3ylgfviuBZZ9P_edNq0O_TaiQLjZGeG1IYrxjImOUpT60RzQMuQ',
    e: 'AQAB'
  };
  function b64uToBigInt(s) {
    var b = b64uToBytes(s);
    var h = '0x';
    for (var i = 0; i < b.length; i++) h += (b[i] < 16 ? '0' : '') + b[i].toString(16);
    return BigInt(h);
  }
  function modPow(base, exp, mod) {
    var result = 1n;
    base %= mod;
    while (exp > 0n) {
      if (exp & 1n) result = (result * base) % mod;
      base = (base * base) % mod;
      exp >>= 1n;
    }
    return result;
  }
  var SHA_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  function sha256Bytes(bytes) {
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var len = bytes.length;
    var bitLen = len * 8;
    var total = ((len + 9 + 63) >> 6) << 6;
    var msg = new Uint8Array(total);
    msg.set(bytes);
    msg[len] = 0x80;
    var hi = Math.floor(bitLen / 0x100000000);
    var lo = bitLen >>> 0;
    msg[total - 8] = (hi >>> 24) & 255;
    msg[total - 7] = (hi >>> 16) & 255;
    msg[total - 6] = (hi >>> 8) & 255;
    msg[total - 5] = hi & 255;
    msg[total - 4] = (lo >>> 24) & 255;
    msg[total - 3] = (lo >>> 16) & 255;
    msg[total - 2] = (lo >>> 8) & 255;
    msg[total - 1] = lo & 255;
    var W = new Array(64);
    for (var off = 0; off < total; off += 64) {
      var i;
      for (i = 0; i < 16; i++) {
        var p = off + i * 4;
        W[i] = ((msg[p] << 24) | (msg[p + 1] << 16) | (msg[p + 2] << 8) | msg[p + 3]) >>> 0;
      }
      for (i = 16; i < 64; i++) {
        var s0 = ((W[i - 15] >>> 7) | (W[i - 15] << 25)) ^ ((W[i - 15] >>> 18) | (W[i - 15] << 14)) ^ (W[i - 15] >>> 3);
        var s1 = ((W[i - 2] >>> 17) | (W[i - 2] << 15)) ^ ((W[i - 2] >>> 19) | (W[i - 2] << 13)) ^ (W[i - 2] >>> 10);
        W[i] = (W[i - 16] + (s0 >>> 0) + W[i - 7] + (s1 >>> 0)) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (i = 0; i < 64; i++) {
        var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        var ch = (e & f) ^ (~e & g);
        var t1 = (h + (S1 >>> 0) + (ch >>> 0) + SHA_K[i] + W[i]) >>> 0;
        var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = ((S0 >>> 0) + (maj >>> 0)) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    var out = new Uint8Array(32);
    for (var j = 0; j < 8; j++) {
      out[j * 4] = (H[j] >>> 24) & 255;
      out[j * 4 + 1] = (H[j] >>> 16) & 255;
      out[j * 4 + 2] = (H[j] >>> 8) & 255;
      out[j * 4 + 3] = H[j] & 255;
    }
    return out;
  }
  var SHA256_DIGEST_INFO_PREFIX = [0x30,0x31,0x30,0x0d,0x06,0x09,0x60,0x86,0x48,0x01,0x65,0x03,0x04,0x02,0x01,0x05,0x00,0x04,0x20];
  function verifyRsaPkcs1Sha256(payloadBytes, sigBytes) {
    try {
      var N = b64uToBigInt(RSA_JWK.n);
      var E = b64uToBigInt(RSA_JWK.e);
      var k = 256;
      if (sigBytes.length !== k) return false;
      var s = b64uToBigInt(bytesToB64u(sigBytes).length ? bytesToB64u(sigBytes) : '');
      // b64uToBigInt expects base64url; use hex conversion directly
      var hx = '0x';
      for (var i = 0; i < sigBytes.length; i++) hx += (sigBytes[i] < 16 ? '0' : '') + sigBytes[i].toString(16);
      s = BigInt(hx);
      if (s >= N) return false;
      var em = modPow(s, E, N);
      var emHex = em.toString(16);
      if (emHex.length > k * 2) return false;
      while (emHex.length < k * 2) emHex = '0' + emHex;
      var emBytes = new Uint8Array(k);
      for (var j = 0; j < k; j++) emBytes[j] = parseInt(emHex.substr(j * 2, 2), 16);
      var hash = sha256Bytes(payloadBytes);
      var t = new Uint8Array(SHA256_DIGEST_INFO_PREFIX.length + hash.length);
      t.set(SHA256_DIGEST_INFO_PREFIX, 0);
      t.set(hash, SHA256_DIGEST_INFO_PREFIX.length);
      var psLen = k - t.length - 3;
      if (psLen < 8) return false;
      if (emBytes[0] !== 0 || emBytes[1] !== 1) return false;
      for (var p = 2; p < 2 + psLen; p++) if (emBytes[p] !== 0xFF) return false;
      if (emBytes[2 + psLen] !== 0) return false;
      for (var q = 0; q < t.length; q++) if (emBytes[3 + psLen + q] !== t[q]) return false;
      return true;
    } catch (e) { return false; }
  }
  function bytesToB64u(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

  function b64uToBytes(s) {
    s = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function bytesToText(bytes) {
    try { return new TextDecoder('utf-8').decode(bytes); }
    catch (e) {
      var s = '';
      for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
      try { return decodeURIComponent(escape(s)); } catch (e2) { return s; }
    }
  }
  function textToBytes(text) {
    try { return new TextEncoder().encode(String(text)); }
    catch (e) {
      var s = unescape(encodeURIComponent(String(text)));
      var out = new Uint8Array(s.length);
      for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
      return out;
    }
  }

  var keyCache = null;
  async function getPublicKey() {
    if (keyCache) return keyCache;
    if (!window.crypto || !crypto.subtle) throw new Error('当前环境不支持离线验签');
    keyCache = await crypto.subtle.importKey(
      'jwk', PUBLIC_JWK, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']
    );
    return keyCache;
  }

  function parseTicketParts(code) {
    var raw = String(code || '').trim();
    if (!raw) throw new Error('激活票为空');
    // 允许直接粘贴整段 PNG 导出的文本 / 带换行的内容
    var m = raw.match(/NANO[12]\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
    if (!m) throw new Error('不是有效的 Nano 激活票格式');
    var parts = m[0].split('.');
    var payloadBytes = b64uToBytes(parts[1]);
    var sigBytes = b64uToBytes(parts[2]);
    var payload = JSON.parse(bytesToText(payloadBytes));
    return { version: parts[0], ticket: parts.join('.'), payload: payload, payloadBytes: payloadBytes, sigBytes: sigBytes };
  }

  async function verifyTicket(code) {
    var p = parseTicketParts(code);
    var payload = p.payload || {};
    if (payload.typ !== 'nano_tavern_ticket') throw new Error('激活票类型不正确');
    if (!payload.code || !payload.deviceId) throw new Error('激活票内容不完整');
    if (payload.exp && Number(payload.exp) < Date.now()) throw new Error('这张激活票已过期');
    var ok = false;
    if (p.version === 'NANO2') {
      ok = verifyRsaPkcs1Sha256(p.payloadBytes, p.sigBytes);
    } else {
      try {
        var key = await getPublicKey();
        ok = await crypto.subtle.verify(
          { name: 'ECDSA', hash: { name: 'SHA-256' } },
          key,
          p.sigBytes,
          p.payloadBytes
        );
      } catch (e) { ok = false; }
    }
    if (!ok) throw new Error('激活票签名校验失败');
    return { payload: payload, ticket: p.ticket };
  }

  function saveTicket(ticket, payload) {
    lsSet(STORAGE_KEY, JSON.stringify({ ticket: ticket, payload: payload, at: Date.now() }));
  }

  function readStored() {
    try {
      var d = JSON.parse(lsGet(STORAGE_KEY) || 'null');
      if (!d || !d.payload || !d.ticket) return null;
      return d;
    } catch (e) { return null; }
  }

  function hasScope(payload, scope) {
    var scopes = Array.isArray(payload && payload.scope) ? payload.scope : [];
    if (!scope) return scopes.length > 0;
    if (scopes.indexOf(scope) >= 0) return true;
    if (scope === 'tavern_png' || scope === 'tavern_preset') {
      return scopes.indexOf('tavern_png') >= 0 || scopes.indexOf('tavern_preset') >= 0 || scopes.indexOf('tavern') >= 0;
    }
    if (scope === 'tavern') return scopes.indexOf('tavern') >= 0 || scopes.indexOf('tavern_png') >= 0 || scopes.indexOf('tavern_preset') >= 0;
    return scopes.indexOf(scope) >= 0;
  }

  function getValidTicket(scope) {
    var d = readStored();
    if (!d) return null;
    var p = d.payload || {};
    if (p.typ !== 'nano_tavern_ticket') return null;
    if (p.exp && Number(p.exp) < Date.now()) return null;
    if (!hasScope(p, scope || 'tavern')) return null;
    return p;
  }

  function hasValidTicket(scope) {
    return !!getValidTicket(scope);
  }

  async function importFromCode(code) {
    try {
      var v = await verifyTicket(code);
      saveTicket(v.ticket, v.payload);
      try { lsSet('nano_ticket_last_error', ''); } catch (e) {}
      return v.payload;
    } catch (e) {
      try { lsSet('nano_ticket_last_error', e && e.message ? e.message : String(e)); } catch (e2) {}
      throw e;
    }
  }
  function getLastError() {
    try { return lsGet('nano_ticket_last_error') || ''; } catch (e) { return ''; }
  }

  // 读取 PNG 的 tEXt chunk：keyword = nano_activation
  function extractPngTicket(buf) {
    var bytes = new Uint8Array(buf);
    if (bytes.length < 8) throw new Error('不是 PNG 文件');
    var sig = [137, 80, 78, 71, 13, 10, 26, 10];
    for (var i = 0; i < 8; i++) if (bytes[i] !== sig[i]) throw new Error('不是 PNG 文件');
    var pos = 8;
    function readU32(p) {
      return ((bytes[p] << 24) | (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3]) >>> 0;
    }
    while (pos + 12 <= bytes.length) {
      var len = readU32(pos);
      var type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
      var dataStart = pos + 8;
      var dataEnd = dataStart + len;
      if (dataEnd + 4 > bytes.length) break;
      if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') {
        var data = bytes.subarray(dataStart, dataEnd);
        var text = '';
        for (var j = 0; j < data.length; j++) text += String.fromCharCode(data[j]);
        var idx = text.indexOf('\0');
        var key = idx >= 0 ? text.slice(0, idx) : '';
        var val = idx >= 0 ? text.slice(idx + 1) : '';
        if (key === 'nano_activation' || key === 'nano_ticket') {
          if (type === 'iTXt') {
            try {
              var parts = val.split('\0');
              val = parts[parts.length - 1] || '';
            } catch (e) {}
          }
          if (val) {
            try { return decodeURIComponent(val); } catch (e) { return val; }
          }
        }
      }
      pos = dataEnd + 4;
      if (type === 'IEND') break;
    }
    throw new Error('这张 PNG 里没有找到 Nano 激活票');
  }

  function readFileBuffer(file) {
    if (file && typeof file.arrayBuffer === 'function') return file.arrayBuffer();
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(new Error('读取文件失败')); };
      fr.readAsArrayBuffer(file);
    });
  }

  async function importFromFile(file) {
    if (!file) throw new Error('没有选择文件');
    var buf = await readFileBuffer(file);
    var code = extractPngTicket(buf);
    return await importFromCode(code);
  }

  function clearTicket() { lsDel(STORAGE_KEY); }

  function openImportModal(onDone) {
    var old = document.getElementById('nanoTicketModal');
    if (old) old.remove();
    var ov = document.createElement('div');
    ov.id = 'nanoTicketModal';
    ov.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(20,18,22,.45);display:flex;align-items:center;justify-content:center;padding:18px;box-sizing:border-box';
    ov.innerHTML = ''
      + '<div style="width:min(440px,100%);background:#fff;border-radius:16px;padding:18px;box-shadow:0 18px 50px rgba(0,0,0,.22);font-family:-apple-system,BlinkMacSystemFont,sans-serif;color:#222">'
      + '<div style="font-size:17px;font-weight:700;margin-bottom:6px">导入酒馆激活票</div>'
      + '<div style="font-size:12px;line-height:1.6;color:#777;margin-bottom:12px">在酒馆的「Nano × 酒馆」扩展里点「生成激活票 PNG」或复制激活码，然后在这里导入。完全本地验签，不需要后端账号绑定。</div>'
      + '<div id="ntErr" style="display:none;font-size:12px;color:#c0392b;background:#fff1f0;border-radius:9px;padding:8px 10px;margin-bottom:10px"></div>'
      + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">'
      + '<button type="button" id="ntPickPng" style="flex:1;min-width:130px;height:42px;border:0;border-radius:11px;background:#f3edf1;color:#51424d;font-weight:700;font-size:13px;cursor:pointer">选择激活票 PNG</button>'
      + '</div>'
      + '<input type="file" id="ntFile" accept="image/png,.png" style="display:none">'
      + '<div style="font-size:11px;color:#999;margin:8px 0 6px">或者粘贴文本激活码：</div>'
      + '<textarea id="ntCode" rows="3" placeholder="NANO1.…" style="width:100%;box-sizing:border-box;border:1px solid #ddd;border-radius:10px;padding:9px 10px;font-size:12px;font-family:ui-monospace,Menlo,Consolas,monospace;outline:none;resize:vertical"></textarea>'
      + '<div style="display:flex;gap:8px;margin-top:12px">'
      + '<button type="button" id="ntCancel" style="flex:1;height:42px;border:0;border-radius:11px;background:#f2f2f4;color:#666;font-weight:700;cursor:pointer">取消</button>'
      + '<button type="button" id="ntOk" style="flex:1;height:42px;border:0;border-radius:11px;background:#d97fa6;color:#fff;font-weight:700;cursor:pointer">验证并激活</button>'
      + '</div></div>';
    document.body.appendChild(ov);
    var errEl = ov.querySelector('#ntErr');
    function showErr(msg) {
      errEl.style.display = 'block';
      errEl.textContent = msg || '验证失败';
    }
    function done(payload) {
      try { ov.remove(); } catch (e) {}
      if (typeof onDone === 'function') {
        try { onDone(payload); } catch (e) {}
      }
    }
    ov.querySelector('#ntCancel').onclick = function () { try { ov.remove(); } catch (e) {} };
    ov.addEventListener('click', function (e) { if (e.target === ov) { try { ov.remove(); } catch (e2) {} } });
    var fileEl = ov.querySelector('#ntFile');
    ov.querySelector('#ntPickPng').onclick = function () { fileEl.click(); };
    fileEl.onchange = async function () {
      var f = fileEl.files && fileEl.files[0];
      if (!f) return;
      errEl.style.display = 'none';
      try {
        var p = await importFromFile(f);
        done(p);
      } catch (e) { showErr(e && e.message ? e.message : 'PNG 导入失败'); }
    };
    ov.querySelector('#ntOk').onclick = async function () {
      errEl.style.display = 'none';
      var code = String(ov.querySelector('#ntCode').value || '').trim();
      if (!code) { showErr('请粘贴激活码或选择 PNG'); return; }
      try {
        var p = await importFromCode(code);
        done(p);
      } catch (e) { showErr(e && e.message ? e.message : '激活码无效'); }
    };
  }

  window.NanoTicket = {
    VERIFY_VERSION: 1,
    extractPngTicket: extractPngTicket,
    verifyTicket: verifyTicket,
    importFromCode: importFromCode,
    importFromFile: importFromFile,
    getValidTicket: getValidTicket,
    hasValidTicket: hasValidTicket,
    clearTicket: clearTicket,
    getLastError: getLastError,
    openImportModal: openImportModal
  };
})();
