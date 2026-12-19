// ============================================================
// nano-app-permissions.js — Nano App 权限清单 / 默认授予 / 运行时判断
// ============================================================
(function () {
  'use strict';
  var LIST = [
    { key: 'characters', label: '角色列表', desc: '读取角色名字、头像与简介' },
    { key: 'persona', label: '人设与头像', desc: '读取当前用户设定、角色人设与头像' },
    { key: 'worldbook', label: '世界书', desc: '读取角色绑定的世界书内容' },
    { key: 'memory', label: '长期记忆', desc: '读取角色长期记忆' },
    { key: 'api', label: '主 API 配置', desc: '读取当前主 API 地址与模型名称（不暴露密钥）' },
    { key: 'chat', label: '调用 AI 聊天', desc: '使用你的主 API 发送对话' },
    { key: 'image', label: '生图', desc: '调用你的生图配置生成图片' },
    { key: 'tts', label: '语音合成', desc: '调用 TTS 朗读文字' },
    { key: 'files', label: '文件库', desc: '读写 Nano 文件库' },
    { key: 'gallery', label: '图库', desc: '读写 Nano 图库' },
    { key: 'notify', label: '系统通知', desc: '发送应用通知' },
    { key: 'clipboard', label: '剪贴板', desc: '读写剪贴板' },
    { key: 'apps', label: '应用列表与互开', desc: '列出并打开其他已安装应用' },
    { key: 'storage', label: '本地存储', desc: '保存应用自己的本地数据' },
    { key: 'openUrl', label: '打开页面', desc: '打开内部页面或外部链接' }
  ];
  var KEYS = LIST.map(function (x) { return x.key; });

  function uniqKnown(arr) {
    var out = [];
    (Array.isArray(arr) ? arr : []).forEach(function (k) {
      k = String(k || '');
      if (KEYS.indexOf(k) >= 0 && out.indexOf(k) < 0) out.push(k);
    });
    return out;
  }

  function requested(manifest) {
    var raw = (manifest && Array.isArray(manifest.permissions)) ? manifest.permissions : [];
    if (raw.indexOf('*') >= 0) return KEYS.slice();
    return uniqKnown(raw);
  }

  function defaultsFromManifest(manifest) {
    if (!manifest) return [];
    var raw = Array.isArray(manifest.permissions) ? manifest.permissions : [];
    if (manifest.highPermission || raw.indexOf('*') >= 0 || raw.length === 0) return KEYS.slice();
    return uniqKnown(raw);
  }

  function grantedFor(rec) {
    if (!rec) return [];
    if (Array.isArray(rec.grantedPermissions)) return uniqKnown(rec.grantedPermissions);
    return defaultsFromManifest(rec);
  }

  function isGranted(rec, key) {
    if (!key) return true;
    return grantedFor(rec).indexOf(String(key)) >= 0;
  }

  function setGranted(rec, keys) {
    if (!rec) return rec;
    rec.grantedPermissions = uniqKnown(keys);
    return rec;
  }

  window.NanoAppPermissions = {
    LIST: LIST,
    KEYS: KEYS,
    requested: requested,
    defaultsFromManifest: defaultsFromManifest,
    grantedFor: grantedFor,
    isGranted: isGranted,
    setGranted: setGranted
  };
})();
