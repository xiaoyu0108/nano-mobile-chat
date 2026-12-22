// ============================================================
// nano-export.js — 统一的「导出文件」入口
// ------------------------------------------------------------
// 用法： window.NanoExport.file({ name: 'xx.json', text: '...', blob: Blob })
//   与「表情包导出」同一套行为：
//     - iOS：走系统分享（navigator.share）→ iOS 原生的半屏底部弹出（分享/存储到文件），
//            不再自建内置弹窗、也不会卡在“存储到文件”页面出不来；
//            不支持分享时退回复制到剪贴板。
//     - 其它平台：直接下载到本地。
//     - 极少数都不支持时：给一个可长按复制的兜底。
// ============================================================
(function () {
  'use strict';
  if (window.NanoExport) return;

  function isIOS() {
    try {
      return /iP(hone|ad|od)/.test(navigator.platform || '') ||
        ((navigator.userAgent || '').indexOf('Mac') >= 0 && 'ontouchend' in document);
    } catch (e) { return false; }
  }

  function toast(msg) {
    try {
      var t = document.createElement('div');
      t.textContent = msg;
      t.style.cssText = 'position:fixed;left:50%;bottom:80px;transform:translateX(-50%);z-index:2147483647;'
        + 'background:rgba(0,0,0,.8);color:#fff;font-size:13px;padding:9px 16px;border-radius:12px;'
        + 'font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;pointer-events:none;opacity:0;transition:opacity .2s;';
      document.body.appendChild(t);
      requestAnimationFrame(function () { t.style.opacity = '1'; });
      setTimeout(function () { t.style.opacity = '0'; setTimeout(function () { try { t.remove(); } catch (e) {} }, 250); }, 1600);
    } catch (e) {}
  }

  function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
      }
    } catch (e) {}
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
      return Promise.resolve(true);
    } catch (e) { return Promise.resolve(false); }
  }

  function textareaFallback(text, filename) {
    try {
      var ov = document.createElement('div');
      ov.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:20px;';
      var card = document.createElement('div');
      card.style.cssText = 'width:100%;max-width:460px;background:#fff;border-radius:16px;padding:14px;display:flex;flex-direction:column;gap:10px;';
      card.innerHTML = '<div style="font-size:14px;font-weight:600;color:#222;">' + filename + '（长按全选复制）</div>';
      var ta = document.createElement('textarea');
      ta.style.cssText = 'width:100%;height:240px;font-size:12px;border:1px solid #eee;border-radius:10px;padding:8px;';
      ta.value = text;
      var close = document.createElement('button');
      close.textContent = '关闭';
      close.style.cssText = 'height:40px;border:0;border-radius:10px;background:#1f1f1f;color:#fff;font-size:14px;';
      close.onclick = function () { ov.remove(); };
      card.appendChild(ta); card.appendChild(close); ov.appendChild(card);
      document.body.appendChild(ov);
      ta.focus(); ta.select();
    } catch (e) { toast('导出失败'); }
  }

  function isDesktop() {
    try {
      return !isIOS() && !/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
    } catch (e) { return false; }
  }

  function tryParentDownloadDirect(blob, filename, text, type) {
    try {
      if (!window.parent || window.parent === window) return false;
      var doc = window.parent.document;
      if (!doc || !doc.body) return false;
      var a = doc.createElement('a');
      var url = '';
      if (text && text.length < 2000000) {
        a.href = 'data:' + (type || 'application/json') + ';charset=utf-8,' + encodeURIComponent(text);
      } else {
        url = URL.createObjectURL(blob);
        a.href = url;
      }
      a.download = filename; a.rel = 'noopener';
      doc.body.appendChild(a); a.click();
      setTimeout(function () { try { if (url) URL.revokeObjectURL(url); a.remove(); } catch (e) {} }, 3000);
      return true;
    } catch (e) { return false; }
  }

  function showDesktopFallback(blob, filename, text) {
    try {
      if (document.getElementById('nano-export-sheet')) return;
      var ov = document.createElement('div');
      ov.id = 'nano-export-sheet';
      ov.style.cssText = 'position:fixed;inset:0;z-index:2147483645;background:rgba(0,0,0,.35);display:flex;align-items:flex-end;';
      var sheet = document.createElement('div');
      sheet.style.cssText = 'width:100%;max-height:50vh;background:#fff;border-radius:18px 18px 0 0;padding:16px 16px 22px;'
        + 'display:flex;flex-direction:column;gap:10px;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;';
      var title = document.createElement('div');
      title.textContent = '导出 ' + filename;
      title.style.cssText = 'font-size:15px;font-weight:600;color:#222;word-break:break-all;';
      var tip = document.createElement('div');
      tip.textContent = '点「下载文件」保存；如果系统没有反应，就点「复制 JSON」再粘贴保存。';
      tip.style.cssText = 'font-size:12px;color:#777;line-height:1.5;';
      var dl = document.createElement('button');
      dl.type = 'button'; dl.textContent = '下载文件';
      dl.style.cssText = 'height:44px;border:0;border-radius:12px;background:#1f1f1f;color:#fff;font-size:15px;font-weight:600;';
      dl.onclick = function () {
        if (directDownload(blob, filename, text)) return;
        if (tryParentDownload(blob, filename, text)) { toast('已开始下载'); return; }
        toast('下载被拦截，请点「复制 JSON」');
      };
      var cp = document.createElement('button');
      cp.type = 'button'; cp.textContent = '复制 JSON';
      cp.style.cssText = 'height:44px;border:0;border-radius:12px;background:#f1f1f3;color:#222;font-size:15px;font-weight:500;';
      cp.onclick = function () {
        copyText(text).then(function (ok) {
          toast(ok ? '已复制到剪贴板' : '复制失败，请手动选择文本');
        });
      };
      var close = document.createElement('button');
      close.type = 'button'; close.textContent = '关闭';
      close.style.cssText = 'height:38px;border:0;background:transparent;color:#8e8e93;font-size:14px;';
      close.onclick = function () { try { ov.remove(); } catch (e) {} };
      ov.addEventListener('click', function (e) { if (e.target === ov) { try { ov.remove(); } catch (err) {} } });
      sheet.appendChild(title); sheet.appendChild(tip);
      sheet.appendChild(dl); sheet.appendChild(cp); sheet.appendChild(close);
      ov.appendChild(sheet); document.body.appendChild(ov);
    } catch (e) {}
  }

  function saveWithPicker(blob, filename, text, preferShare) {
    if (!isDesktop() || typeof window.showSaveFilePicker !== 'function') return false;
    try {
      window.showSaveFilePicker({ suggestedName: filename })
        .then(function (handle) { return handle.createWritable(); })
        .then(function (writable) {
          return writable.write(blob).then(function () { return writable.close(); });
        })
        .then(function () { toast('已导出'); })
        .catch(function (err) {
          if (err && err.name === 'AbortError') return;
          if (preferShare) { showDesktopFallback(blob, filename, text); return; }
          if (!downloadBlob(blob, filename)) textareaFallback(text, filename);
        });
      return true;
    } catch (e) { return false; }
  }

  function tryParentDownload(blob, filename, text) {
    try {
      if (!window.parent || window.parent === window) return false;
      var payload = { type: 'nanoDownloadFile', name: filename, mime: blob.type || 'application/octet-stream' };
      if (blob.arrayBuffer) {
        blob.arrayBuffer().then(function (buf) {
          try { window.parent.postMessage(Object.assign({}, payload, { buffer: buf }), '*', [buf]); } catch (e) {}
        }).catch(function () {
          try { window.parent.postMessage(Object.assign({}, payload, { text: text }), '*'); } catch (e) {}
        });
      } else {
        window.parent.postMessage(Object.assign({}, payload, { text: text }), '*');
      }
      return true;
    } catch (e) { return false; }
  }

  function downloadBlob(blob, filename, text, type) {
    try {
      var a = document.createElement('a');
      var url = '';
      if (text && text.length < 2000000) {
        a.href = 'data:' + (type || blob.type || 'application/json') + ';charset=utf-8,' + encodeURIComponent(text);
      } else {
        url = URL.createObjectURL(blob);
        a.href = url;
      }
      a.download = filename; a.rel = 'noopener';
      document.body.appendChild(a); a.click();
      setTimeout(function () { try { if (url) URL.revokeObjectURL(url); a.remove(); } catch (e) {} }, 3000);
      toast('已开始下载');
      return true;
    } catch (e) { return false; }
  }

  function directDownload(blob, filename, text) {
    var type = blob.type || 'application/json';
    if (tryParentDownloadDirect(blob, filename, text, type)) return true;
    return downloadBlob(blob, filename, text, type);
  }

  // opts: { name, text, blob }
  function file(opts) {
    opts = opts || {};
    var filename = opts.name || 'nano-export.json';
    var text = opts.text != null ? String(opts.text) : '';
    var blob = opts.blob || new Blob([text], { type: 'application/json' });
    var type = blob.type || 'application/json';

    var mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
    if (mobile && (opts.preferShare || isIOS()) && navigator.share) {
      // 手机端系统半屏分享 / 保存面板：只分享源文件本身。
      // 不能带 title / text，否则 iOS 分享面板会多出一个空的「文本」条目。
      try {
        var f = new File([blob], filename, { type: type });
        var can = !navigator.canShare || navigator.canShare({ files: [f] });
        if (can) {
          navigator.share({ files: [f] })
            .then(function () { toast('已导出'); }, function (err) {
              if (err && err.name === 'AbortError') return;
              toast('导出失败');
            });
          return;
        }
      } catch (e) {}
    }

    if (opts.directDownload) {
      if (directDownload(blob, filename, text)) return;
      if (opts.preferShare) { showDesktopFallback(blob, filename, text); return; }
    }

    if (isIOS()) {
      copyText(text).then(function (ok) {
        if (ok) toast('已复制到剪贴板，可粘贴保存');
        else textareaFallback(text, filename);
      });
      return;
    }

    if (saveWithPicker(blob, filename, text, !!opts.preferShare)) return;
    if (opts.preferShare) { showDesktopFallback(blob, filename, text); return; }

    if (!downloadBlob(blob, filename, text, type)) {
      copyText(text).then(function (ok) {
        if (ok) toast('已复制到剪贴板');
        else textareaFallback(text, filename);
      });
    }
  }

  window.NanoExport = { file: file, isIOS: isIOS };
})();
