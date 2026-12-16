// ==UserScript==
// @name         Nano × 酒馆 激活票（免安装扩展）
// @namespace    nano-bridge
// @version      1.1.0
// @description  在 SillyTavern 页面左下角生成 Nano 离线激活票 PNG / 激活码，无需上传扩展目录
// @match        http://localhost:*/*
// @match        http://127.0.0.1:*/*
// @match        http://192.168.*.*:*/*
// @match        http://10.*.*.*:*/*
// @match        https://*/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==
(function () {
  if (window.__nanoBridgeUserscriptLoaded) return;
  window.__nanoBridgeUserscriptLoaded = true;
  try {
    var st = document.createElement('style');
    st.textContent = "#nano-bridge-panel {\n  position: fixed;\n  left: 12px;\n  bottom: 12px;\n  z-index: 9998;\n  width: 260px;\n  padding: 12px;\n  border-radius: 14px;\n  background: rgba(255, 255, 255, 0.96);\n  border: 1px solid #e4dfe6;\n  box-shadow: 0 10px 30px rgba(60, 40, 60, 0.16);\n  font-family: -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif;\n  color: #3d3536;\n}\n#nano-bridge-panel .nb-head { font-size: 13px; font-weight: 700; margin-bottom: 4px; }\n#nano-bridge-panel .nb-desc { font-size: 11px; line-height: 1.5; color: #8a7f86; margin-bottom: 8px; }\n#nano-bridge-panel .nb-row { display: flex; gap: 6px; }\n#nano-bridge-panel button {\n  flex: 1;\n  height: 34px;\n  border: 0;\n  border-radius: 9px;\n  background: #f0e8ee;\n  color: #5b4a57;\n  font-size: 12px;\n  font-weight: 700;\n  cursor: pointer;\n}\n#nano-bridge-panel button:hover { background: #e8dbe5; }\n#nano-bridge-panel .nb-out { margin-top: 8px; font-size: 11px; line-height: 1.5; color: #6f626b; word-break: break-all; }\n";
    (document.head || document.documentElement).appendChild(st);
  } catch (e) {}
// Nano × 酒馆 激活票扩展（无后端离线签名）
// 安装到 SillyTavern 的 public/scripts/extensions/third-party/nano-bridge/
// 在扩展菜单里点「生成 Nano 激活票 PNG」，把导出的 PNG 导入 Nano 小手机即可。
// 说明：签名私钥内嵌在扩展里，仅作为离线授权票使用（防普通转发，不是强 DRM）。

// NANO2：纯 JS RSA-PKCS1v1.5 + SHA-256 签名（不依赖 crypto.subtle，http 局域网酒馆也能签）
const RSA_PRIV = {
  n: '2Rsf93K9SW0c48k6U2rN4B3aWmqB8ZslGXnyv1Fi3ii2LMetAdkn1ZrjHuUlDbZpLtXjgE5JKkVU20BOMP40n0QZB2cHmWEHybVENg2OsOTahVvZkulkWUgPRGbGT0M3iSmAUOCi9wcGIRfmh6nNYJIeHeTwF-kBZ-DgIlKy4mN2N0qcB0rmpGvrk5hLFhRjPSXCUn30u8BG4gkfJI-okb-6wJewDfNiLWnnYrO-Wgl1JIDrYmj04KRWnWU0_FyZYj5wSQXdQCTkB1MI1M5s6gTVzp-rETNiqQz3ylgfviuBZZ9P_edNq0O_TaiQLjZGeG1IYrxjImOUpT60RzQMuQ',
  e: 'AQAB',
  d: 'QuzgKUz2-cwHdFaDQtSxOy2osmeTwBFV2ekkQgLKKfa91ccF14SECY5SBiOYDQaWnQf1Nger-TpfIqlLkUHDofcBii0iBA-LsYvNx6XdPz2E-UgrpWSJ-RXEEw9lgWiUlZU0B3p_8gt5wbjW6SoYc_UHEKsSsiQzOTzyitIYb72tBjfZB2r82eJ9XlmrNzRifEmZ_zvphZEkg_zsG-eKyKVU2ZV812H1i1iXU6u16zbKPLt5d-_ZQyvO0By6LYlfh8rmkMeixdjkStrclf67kWNuxf6PPpGV8E_ZLQAvrKIPHY-jZVDYfbDnom-zkOX46hcncK1jnXSLlaU3EyNuWw'
};

const ST_INSTALL_KEY = 'nano_bridge_st_install_id';

function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

function randomHex(n) {
  const b = new Uint8Array(n || 16);
  if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(b);
  else for (let i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 256);
  return Array.from(b).map(function (x) { return x.toString(16).padStart(2, '0'); }).join('');
}

function getInstallId() {
  let id = lsGet(ST_INSTALL_KEY);
  if (!id) {
    id = 'ST-' + randomHex(6).toUpperCase();
    lsSet(ST_INSTALL_KEY, id);
  }
  return id;
}

function bytesToB64u(bytes) {
  let bin = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function textBytes(text) {
  if (window.TextEncoder) return new TextEncoder().encode(text);
  const s = unescape(encodeURIComponent(text));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function b64uToBigInt(s) {
  s = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  let h = '0x';
  for (let i = 0; i < bin.length; i++) h += (bin.charCodeAt(i) < 16 ? '0' : '') + bin.charCodeAt(i).toString(16);
  return BigInt(h);
}
function bigIntToBytes(v, len) {
  let h = v.toString(16);
  while (h.length < len * 2) h = '0' + h;
  if (h.length > len * 2) h = h.slice(-len * 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}
function modPow(base, exp, mod) {
  let result = 1n;
  base %= mod;
  while (exp > 0n) {
    if (exp & 1n) result = (result * base) % mod;
    base = (base * base) % mod;
    exp >>= 1n;
  }
  return result;
}
const SHA_K = [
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
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const len = bytes.length;
  const bitLen = len * 8;
  const total = ((len + 9 + 63) >> 6) << 6;
  const msg = new Uint8Array(total);
  msg.set(bytes);
  msg[len] = 0x80;
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  msg[total - 8] = (hi >>> 24) & 255; msg[total - 7] = (hi >>> 16) & 255;
  msg[total - 6] = (hi >>> 8) & 255; msg[total - 5] = hi & 255;
  msg[total - 4] = (lo >>> 24) & 255; msg[total - 3] = (lo >>> 16) & 255;
  msg[total - 2] = (lo >>> 8) & 255; msg[total - 1] = lo & 255;
  const W = new Array(64);
  for (let off = 0; off < total; off += 64) {
    let i;
    for (i = 0; i < 16; i++) {
      const p = off + i * 4;
      W[i] = ((msg[p] << 24) | (msg[p + 1] << 16) | (msg[p + 2] << 8) | msg[p + 3]) >>> 0;
    }
    for (i = 16; i < 64; i++) {
      const s0 = ((W[i - 15] >>> 7) | (W[i - 15] << 25)) ^ ((W[i - 15] >>> 18) | (W[i - 15] << 14)) ^ (W[i - 15] >>> 3);
      const s1 = ((W[i - 2] >>> 17) | (W[i - 2] << 15)) ^ ((W[i - 2] >>> 19) | (W[i - 2] << 13)) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + (s0 >>> 0) + W[i - 7] + (s1 >>> 0)) >>> 0;
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + (S1 >>> 0) + (ch >>> 0) + SHA_K[i] + W[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = ((S0 >>> 0) + (maj >>> 0)) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  const out = new Uint8Array(32);
  for (let j = 0; j < 8; j++) {
    out[j * 4] = (H[j] >>> 24) & 255; out[j * 4 + 1] = (H[j] >>> 16) & 255;
    out[j * 4 + 2] = (H[j] >>> 8) & 255; out[j * 4 + 3] = H[j] & 255;
  }
  return out;
}
const DIGEST_INFO_PREFIX = [0x30,0x31,0x30,0x0d,0x06,0x09,0x60,0x86,0x48,0x01,0x65,0x03,0x04,0x02,0x01,0x05,0x00,0x04,0x20];
function rsaSignPkcs1Sha256(payloadBytes) {
  const k = 256;
  const hash = sha256Bytes(payloadBytes);
  const tLen = DIGEST_INFO_PREFIX.length + hash.length;
  const psLen = k - tLen - 3;
  const em = new Uint8Array(k);
  em[0] = 0; em[1] = 1;
  for (let i = 0; i < psLen; i++) em[2 + i] = 0xFF;
  em[2 + psLen] = 0;
  em[3 + psLen] = DIGEST_INFO_PREFIX[0];
  em.set(DIGEST_INFO_PREFIX, 3 + psLen);
  em.set(hash, 3 + psLen + DIGEST_INFO_PREFIX.length);
  let m = 0n;
  for (let i = 0; i < em.length; i++) m = (m << 8n) | BigInt(em[i]);
  const n = b64uToBigInt(RSA_PRIV.n);
  const d = b64uToBigInt(RSA_PRIV.d);
  const s = modPow(m, d, n);
  return bigIntToBytes(s, k);
}

function makeCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  function part(len) {
    let s = '';
    const b = new Uint8Array(len);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(b);
    else for (let i = 0; i < len; i++) b[i] = Math.floor(Math.random() * 256);
    for (let i = 0; i < len; i++) s += A[b[i] % A.length];
    return s;
  }
  return 'NANO-' + part(4) + '-' + part(4) + '-' + part(4);
}

async function makeTicketCode() {
  const payload = {
    v: 2,
    typ: 'nano_tavern_ticket',
    code: makeCode(),
    deviceId: getInstallId(),
    nonce: randomHex(12),
    iat: Date.now(),
    exp: Date.now() + 10 * 365 * 24 * 3600 * 1000,
    scope: ['tavern_png', 'tavern_preset', 'tavern'],
    issuer: 'nano-bridge-st'
  };
  const bytes = textBytes(JSON.stringify(payload));
  const sig = rsaSignPkcs1Sha256(bytes);
  return {
    payload: payload,
    ticket: 'NANO2.' + bytesToB64u(bytes) + '.' + bytesToB64u(sig)
  };
}

// ----- PNG tEXt chunk writer -----
const CRC_TABLE = (function () {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function u32be(n) {
  return new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
}
function makeChunk(type, data) {
  const typeBytes = new Uint8Array([type.charCodeAt(0), type.charCodeAt(1), type.charCodeAt(2), type.charCodeAt(3)]);
  const crcBuf = new Uint8Array(typeBytes.length + data.length);
  crcBuf.set(typeBytes, 0);
  crcBuf.set(data, typeBytes.length);
  const crc = u32be(crc32(crcBuf));
  const out = new Uint8Array(4 + 4 + data.length + 4);
  out.set(u32be(data.length), 0);
  out.set(typeBytes, 4);
  out.set(data, 8);
  out.set(crc, 8 + data.length);
  return out;
}
function insertTextChunk(pngBytes, key, value) {
  const keyBytes = new Uint8Array(key.length);
  for (let i = 0; i < key.length; i++) keyBytes[i] = key.charCodeAt(i) & 255;
  const valBytes = new Uint8Array(value.length);
  for (let i = 0; i < value.length; i++) valBytes[i] = value.charCodeAt(i) & 255;
  const data = new Uint8Array(keyBytes.length + 1 + valBytes.length);
  data.set(keyBytes, 0);
  data[keyBytes.length] = 0;
  data.set(valBytes, keyBytes.length + 1);
  const chunk = makeChunk('tEXt', data);
  // insert before IEND (last 12 bytes: len 0 + IEND + crc)
  const iendStart = pngBytes.length - 12;
  const out = new Uint8Array(pngBytes.length + chunk.length);
  out.set(pngBytes.subarray(0, iendStart), 0);
  out.set(chunk, iendStart);
  out.set(pngBytes.subarray(iendStart), iendStart + chunk.length);
  return out;
}

async function buildTicketPng(ticketInfo) {
  const W = 640, H = 400;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#f6e9f0');
  g.addColorStop(1, '#e4e7f5');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,.72)';
  const r = 26;
  ctx.beginPath();
  ctx.moveTo(28 + r, 28); ctx.arcTo(W - 28, 28, W - 28, H - 28, r);
  ctx.arcTo(W - 28, H - 28, 28, H - 28, r); ctx.arcTo(28, H - 28, 28, 28, r);
  ctx.arcTo(28, 28, W - 28, 28, r); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#5b4a57';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText('Nano × Tavern 授权票', 60, 100);
  ctx.font = '16px sans-serif';
  ctx.fillStyle = '#7d6c79';
  ctx.fillText('把这张 PNG 导入 Nano 小手机即可离线激活', 60, 140);
  ctx.font = 'bold 22px monospace';
  ctx.fillStyle = '#b05d86';
  ctx.fillText(ticketInfo.payload.code, 60, 200);
  ctx.font = '13px monospace';
  ctx.fillStyle = '#8b7b88';
  ctx.fillText('设备：' + ticketInfo.payload.deviceId, 60, 240);
  ctx.fillText('有效期至：' + new Date(ticketInfo.payload.exp).toLocaleDateString(), 60, 264);
  ctx.fillText('请勿公开分享这张票（它绑定本机酒馆扩展）', 60, 330);
  const blob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/png'); });
  const pngBytes = new Uint8Array(await blob.arrayBuffer());
  const out = insertTextChunk(pngBytes, 'nano_activation', encodeURIComponent(ticketInfo.ticket));
  return new Blob([out], { type: 'image/png' });
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(function () { try { a.remove(); URL.revokeObjectURL(url); } catch (e) {} }, 1500);
}

let panelBuilt = false;
function buildPanel() {
  if (panelBuilt || !document.body) return;
  panelBuilt = true;
  const box = document.createElement('div');
  box.id = 'nano-bridge-panel';
  box.innerHTML = ''
    + '<div class="nb-head">Nano × 酒馆</div>'
    + '<div class="nb-desc">无需后端：在本机生成一张绑定此酒馆的 Nano 激活票 PNG，导入小手机即可解锁酒馆 PNG / 预设导入。</div>'
    + '<div class="nb-row"><button type="button" id="nbMakePng">生成激活票 PNG</button>'
    + '<button type="button" id="nbMakeCode">只看激活码</button></div>'
    + '<div id="nbOut" class="nb-out">尚未生成</div>';
  document.body.appendChild(box);
  const out = box.querySelector('#nbOut');
  box.querySelector('#nbMakePng').onclick = async function () {
    try {
      out.textContent = '正在生成…';
      const info = await makeTicketCode();
      const blob = await buildTicketPng(info);
      downloadBlob(blob, 'Nano-Tavern-' + info.payload.code + '.png');
      out.innerHTML = '已导出 PNG：<b>' + info.payload.code + '</b><br>把下载的 PNG 导入 Nano 即可。';
    } catch (e) {
      out.textContent = '生成失败：' + (e && e.message ? e.message : e);
    }
  };
  box.querySelector('#nbMakeCode').onclick = async function () {
    try {
      out.textContent = '正在生成…';
      const info = await makeTicketCode();
      out.innerHTML = '<div style="font-size:11px;color:#777;margin-bottom:4px">激活码（复制后粘贴到 Nano）：</div><textarea readonly rows="3" style="width:100%;box-sizing:border-box;font-size:11px">' + info.ticket + '</textarea>';
      const ta = out.querySelector('textarea');
      if (ta) { ta.focus(); ta.select(); try { document.execCommand('copy'); } catch (e) {} }
    } catch (e) {
      out.textContent = '生成失败：' + (e && e.message ? e.message : e);
    }
  };
}

async function init() {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', buildPanel, { once: true });
  } else {
    buildPanel();
  }
}

window.NanoBridgeExtension = {
  makeTicketCode: makeTicketCode,
  buildTicketPng: buildTicketPng,
  getInstallId: getInstallId
};

if (window.jQuery) {
  jQuery(function () { try { buildPanel(); } catch (e) {} });
}

  function looksLikeTavern() {
    try {
      return !!(window.SillyTavern || document.querySelector('#send_textarea, #chat, textarea#send_textarea'));
    } catch (e) { return false; }
  }
  function tryInit() {
    if (looksLikeTavern()) {
      buildPanel();
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tryInit, { once: true });
  else tryInit();
  setTimeout(tryInit, 1500);
  setTimeout(tryInit, 4000);
})();
