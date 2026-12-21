// 解析 iOS 实况照片包（.livp）。.livp 本质是 ZIP，里面包含一张静态图和一段动态视频（.mov）。
// 浏览器相册选择器直接选「照片」里的实况照片通常只会拿到静态封面，拿不到配对视频；
// 从「文件」里选 .livp 时可以用这里解出动态视频和封面。
(function () {
  'use strict';

  function isLivp(file) {
    if (!file) return false;
    var name = String(file.name || '');
    if (/\.livp$/i.test(name)) return true;
    return false;
  }

  function pickImageName(names) {
    var score = function (n) {
      if (/\.gif$/i.test(n)) return 4;
      if (/\.jpe?g$/i.test(n)) return 3;
      if (/\.png$/i.test(n)) return 3;
      if (/\.webp$/i.test(n)) return 2;
      if (/\.avif$/i.test(n)) return 2;
      // HEIC/HEIF 很多浏览器无法直接显示，只作为最后兜底
      if (/\.hei[cf]$/i.test(n)) return 1;
      return 0;
    };
    var list = names.filter(function (n) { return score(n) > 0; }).sort(function (a, b) { return score(b) - score(a); });
    return list[0] || '';
  }

  function mimeFromName(name, kind) {
    var n = String(name || '').toLowerCase();
    if (kind === 'video') {
      if (/\.mov$/.test(n)) return 'video/quicktime';
      if (/\.webm$/.test(n)) return 'video/webm';
      return 'video/mp4';
    }
    if (/\.gif$/.test(n)) return 'image/gif';
    if (/\.png$/.test(n)) return 'image/png';
    if (/\.webp$/.test(n)) return 'image/webp';
    if (/\.avif$/.test(n)) return 'image/avif';
    if (/\.hei[cf]$/.test(n)) return 'image/heic';
    return 'image/jpeg';
  }

  function toFile(blob, name, type) {
    try { return new File([blob], name, { type: type }); } catch (e) {
      try { blob.name = name; blob.type = type; } catch (e2) {}
      return blob;
    }
  }

  async function extract(file) {
    if (!window.JSZip) throw new Error('缺少 ZIP 解压组件，暂时无法读取 .livp');
    var zip;
    try { zip = await window.JSZip.loadAsync(file); }
    catch (e) { throw new Error('这个 .livp 文件无法解压，请确认是 iOS 实况照片包'); }
    var names = Object.keys(zip.files).filter(function (n) { return zip.files[n] && !zip.files[n].dir; });
    var videoName = names.filter(function (n) { return /\.(mov|mp4|m4v|webm)$/i.test(n); })[0] || '';
    if (!videoName) throw new Error('.livp 里没有找到动态视频');
    var videoBlob = await zip.files[videoName].async('blob');
    var videoFile = toFile(videoBlob, videoName, mimeFromName(videoName, 'video'));
    var imageName = pickImageName(names);
    var imageFile = null;
    if (imageName) {
      try {
        var imgBlob = await zip.files[imageName].async('blob');
        imageFile = toFile(imgBlob, imageName, mimeFromName(imageName, 'image'));
      } catch (e) { imageFile = null; }
    }
    return { videoFile: videoFile, videoName: videoName, imageFile: imageFile, imageName: imageName };
  }

  window.NanoLivePhoto = {
    isLivp: isLivp,
    extract: extract
  };
})();
