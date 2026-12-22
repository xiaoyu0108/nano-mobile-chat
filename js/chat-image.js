// ===== 图片 / 视频功能 =====
(function() {
    const imagePopup = document.getElementById('imagePopup');
    const imageFileInput = document.getElementById('imageFileInput');
    const imagePreview = document.getElementById('imagePreview');
    const imagePreviewBox = document.getElementById('imagePreviewBox');
    const imgTabFlash = document.getElementById('imgTabFlash');
    const imgPaneFlash = document.getElementById('imgPaneFlash');
    const flashFileInput = document.getElementById('flashFileInput');
    const flashPreviewBox = document.getElementById('flashPreviewBox');
    const flashPreview = document.getElementById('flashPreview');
    const imageTextInput = document.getElementById('imageTextInput');
    const imageCancel = document.getElementById('imageCancel');
    const imageConfirm = document.getElementById('imageConfirm');
    const imgTabText = document.getElementById('imgTabText');
    const imgTabFile = document.getElementById('imgTabFile');
    const imgTabAlbum = document.getElementById('imgTabAlbum');
    const imgPaneText = document.getElementById('imgPaneText');
    const imgPaneFile = document.getElementById('imgPaneFile');
    const imgPaneAlbum = document.getElementById('imgPaneAlbum');
    const imageAlbumGrid = document.getElementById('imageAlbumGrid');
    const imageAlbumTabs = document.getElementById('imageAlbumTabs');
    const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
    const MAX_VIDEO_SECONDS = 60;
    let selectedMedia = [];
    let imgTab = 'text';

    function isVideoFile(file) {
        return /^video\//i.test(file.type || '') || /\.(mp4|mov|m4v|webm|ogv|avi|mkv|3gp)$/i.test(file.name || '');
    }
    function isImageFile(file) {
        return /^image\//i.test(file.type || '') || /\.(jpg|jpeg|png|gif|webp|heic|heif|bmp|avif)$/i.test(file.name || '');
    }
    function readAsDataURL(file) {
        return new Promise(function (resolve, reject) {
            const reader = new FileReader();
            reader.onload = function (e) { resolve(e.target.result); };
            reader.onerror = function () { reject(new Error('读取文件失败')); };
            reader.readAsDataURL(file);
        });
    }

    // 从视频里截取第一帧当封面：聊天气泡显示封面，模型也只看这一帧
    function readVideoMeta(file) {
        return new Promise(function (resolve) {
            const url = URL.createObjectURL(file);
            const video = document.createElement('video');
            let finished = false;
            let timer = null;
            try {
                video.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
                document.body.appendChild(video);
            } catch (e) {}
            function cleanup() {
                try { video.removeAttribute('src'); video.load(); } catch (e) {}
                try { if (video.parentNode) video.parentNode.removeChild(video); } catch (e) {}
                try { URL.revokeObjectURL(url); } catch (e) {}
            }
            function done(poster, duration) {
                if (finished) return;
                finished = true;
                if (timer) clearTimeout(timer);
                cleanup();
                resolve({ poster: poster || '', duration: duration || 0 });
            }
            video.preload = 'metadata';
            video.muted = true;
            video.playsInline = true;
            video.onloadedmetadata = function () {
                const dur = isFinite(video.duration) ? video.duration : 0;
                if (dur > MAX_VIDEO_SECONDS + 1) { done('', dur); return; }
                try { video.currentTime = Math.min(0.3, Math.max(0, dur / 2)); }
                catch (e) { done('', dur); }
            };
            video.onseeked = function () {
                try {
                    const w = video.videoWidth || 320;
                    const h = video.videoHeight || 240;
                    const scale = Math.min(1, 640 / Math.max(w, h));
                    const cv = document.createElement('canvas');
                    cv.width = Math.max(1, Math.round(w * scale));
                    cv.height = Math.max(1, Math.round(h * scale));
                    cv.getContext('2d').drawImage(video, 0, 0, cv.width, cv.height);
                    done(cv.toDataURL('image/jpeg', 0.82), isFinite(video.duration) ? video.duration : 0);
                } catch (e) {
                    done('', isFinite(video.duration) ? video.duration : 0);
                }
            };
            video.onerror = function () { done('', 0); };
            timer = setTimeout(function () { done('', isFinite(video.duration) ? video.duration : 0); }, 4500);
            video.src = url;
            try { video.load(); } catch (e) {}
        });
    }

    function renderThumbs() {
        const box = document.getElementById('imageThumbs');
        if (box) {
            box.innerHTML = '';
            selectedMedia.forEach(function (m) {
                const cell = document.createElement('div');
                cell.className = 'ios-img-thumb' + (m.kind === 'video' ? ' video' : '');
                const im = document.createElement('img');
                im.src = m.kind === 'video' ? (m.poster || '') : m.url;
                im.alt = '预览';
                cell.appendChild(im);
                if (m.kind === 'video') {
                    const play = document.createElement('span');
                    play.className = 'ios-img-thumb-play';
                    play.textContent = '▶';
                    cell.appendChild(play);
                }
                box.appendChild(cell);
            });
        }
        if (imagePreviewBox) {
            const first = selectedMedia[0];
            imagePreviewBox.style.display = selectedMedia.length ? 'block' : 'none';
            imagePreviewBox.classList.toggle('is-video', !!(first && first.kind === 'video'));
        }
        if (imagePreview) {
            const first = selectedMedia[0];
            imagePreview.src = first ? (first.kind === 'video' ? (first.poster || '') : first.url) : '';
            imagePreview.alt = first && first.kind === 'video' ? '视频封面' : '预览';
        }
    }

    function resetMedia() {
        selectedMedia = [];
        if (imageFileInput) imageFileInput.value = '';
        if (imagePreviewBox) {
            imagePreviewBox.style.display = 'none';
            imagePreviewBox.classList.remove('is-video');
        }
        if (imagePreview) imagePreview.src = '';
        var _ft = document.getElementById('flashPhotoToggle'); if (_ft) _ft.checked = false;
        var _fa = document.getElementById('flashPhotoAlbumToggle'); if (_fa) _fa.checked = false;
        if (flashFileInput) flashFileInput.value = '';
        if (flashPreviewBox) flashPreviewBox.style.display = 'none';
        if (flashPreview) flashPreview.src = '';
        renderThumbs();
    }

    function setImgTab(t) {
        imgTab = t;
        if (imgTabText) imgTabText.classList.toggle('active', t === 'text');
        if (imgTabFile) imgTabFile.classList.toggle('active', t === 'file');
        if (imgTabAlbum) imgTabAlbum.classList.toggle('active', t === 'album');
        if (imgTabFlash) imgTabFlash.classList.toggle('active', t === 'flash');
        if (imgPaneText) imgPaneText.style.display = (t === 'text') ? '' : 'none';
        if (imgPaneFile) imgPaneFile.style.display = (t === 'file') ? '' : 'none';
        if (imgPaneAlbum) imgPaneAlbum.style.display = (t === 'album') ? '' : 'none';
        if (imgPaneFlash) imgPaneFlash.style.display = (t === 'flash') ? '' : 'none';
        if (t === 'album') renderAlbumTab();
        if (t === 'flash') renderFlashPreview();
    }
    if (imgTabText) imgTabText.addEventListener('click', function () { setImgTab('text'); });
    if (imgTabFile) imgTabFile.addEventListener('click', function () { setImgTab('file'); });
    if (imgTabAlbum) imgTabAlbum.addEventListener('click', function () { setImgTab('album'); });
    if (imgTabFlash) imgTabFlash.addEventListener('click', function () { setImgTab('flash'); });
    setImgTab('text');

    function renderFlashPreview() {
        const first = selectedMedia.find(function (x) { return x.kind === 'image'; });
        if (flashPreviewBox) flashPreviewBox.style.display = first ? 'block' : 'none';
        if (flashPreview) flashPreview.src = first ? first.url : '';
    }
    if (flashFileInput) {
        flashFileInput.addEventListener('change', async function () {
            const file = flashFileInput.files && flashFileInput.files[0];
            if (!file) return;
            try {
                if (!isImageFile(file)) { window.__chat.showAlert('提示', '闪照只能选择一张普通图片'); return; }
                if (file.size > 20 * 1024 * 1024) { window.__chat.showAlert('图片太大', '单张图片请控制在 20MB 以内。'); return; }
                const url = await readAsDataURL(file);
                selectedMedia = [{ kind: 'image', url: url }];
                renderFlashPreview();
                renderThumbs();
            } catch (err) {
                console.warn('[闪照] 读取失败', err);
            }
        });
    }

    imageFileInput.addEventListener('change', async function(e) {
        const files = Array.prototype.slice.call(e.target.files || []);
        if (!files.length) return;
        const picked = [];
        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            try {
                if (window.NanoLivePhoto && NanoLivePhoto.isLivp(file)) {
                    if (file.size > MAX_VIDEO_BYTES * 2) {
                        window.__chat.showAlert('实况文件太大', '.livp 文件请控制在 25MB 左右。');
                        continue;
                    }
                    const ex = await NanoLivePhoto.extract(file);
                    if (ex.videoFile && ex.videoFile.size > MAX_VIDEO_BYTES) {
                        window.__chat.showAlert('视频太大', '实况动态视频请控制在 25MB 以内。');
                        continue;
                    }
                    const meta = await readVideoMeta(ex.videoFile);
                    if (meta.duration > MAX_VIDEO_SECONDS + 1) {
                        window.__chat.showAlert('视频太长', '实况动态视频请控制在 ' + MAX_VIDEO_SECONDS + ' 秒以内。');
                        continue;
                    }
                    const url = await readAsDataURL(ex.videoFile);
                    picked.push({ kind: 'video', url: url, poster: meta.poster || '', duration: meta.duration || 0, live: true });
                } else if (isVideoFile(file)) {
                    if (file.size > MAX_VIDEO_BYTES) {
                        window.__chat.showAlert('视频太大', '单个视频请控制在 25MB 以内，可以先裁剪或压缩后再发。');
                        continue;
                    }
                    const meta = await readVideoMeta(file);
                    if (meta.duration > MAX_VIDEO_SECONDS + 1) {
                        window.__chat.showAlert('视频太长', '视频请控制在 ' + MAX_VIDEO_SECONDS + ' 秒以内。');
                        continue;
                    }
                    const url = await readAsDataURL(file);
                    picked.push({ kind: 'video', url: url, poster: meta.poster || '', duration: meta.duration || 0 });
                } else if (isImageFile(file)) {
                    if (file.size > 20 * 1024 * 1024) {
                        window.__chat.showAlert('图片太大', '单张图片请控制在 20MB 以内。');
                        continue;
                    }
                    const url = await readAsDataURL(file);
                    picked.push({ kind: 'image', url: url });
                }
            } catch (err) {
                console.warn('[图片] 读取失败', err);
            }
        }
        selectedMedia = picked;
        renderThumbs();
        try { imageFileInput.value = ''; } catch (e) {}
    });

    imageCancel.addEventListener('click', function() {
        resetMedia();
        imagePopup.classList.remove('active');
    });

    imageConfirm.addEventListener('click', function() {
        const textContent = imageTextInput.value.trim();
        if (imgTab === 'file' || imgTab === 'album' || imgTab === 'flash') {
            if (!selectedMedia.length) { window.__chat.showAlert('提示', imgTab === 'flash' ? '请先选择一张要发送的闪照图片' : '请选择照片、视频或相册图片'); return; }
        } else if (!textContent) {
            window.__chat.showAlert('提示', '请输入要生成的文字');
            return;
        }
        const now = new Date();
        const h = String(now.getHours()).padStart(2, '0');
        const m = String(now.getMinutes()).padStart(2, '0');
        const timeStr = h + ':' + m;

        if (imgTab === 'flash') {
            const imgs = selectedMedia.filter(function (x) { return x.kind === 'image'; });
            if (imgs.length !== 1 || selectedMedia.length !== 1) {
                window.__chat.showAlert('无法发送闪照', '闪照一次只能发送一张普通图片，不能包含视频或实况。');
                return;
            }
            window.__chat.addMessage('right', '', timeStr, null, false, false, null, null, null,
                null, false, null, true, { url: imgs[0].url, desc: '闪照', flash: true, flashBurned: false });
            window.__chat.saveMessages();
            resetMedia();
            imagePopup.classList.remove('active');
            return;
        }
        if (imgTab === 'file' || imgTab === 'album') {
            const images = selectedMedia.filter(function (x) { return x.kind === 'image'; });
            const videos = selectedMedia.filter(function (x) { return x.kind === 'video'; });
            const _f1 = document.getElementById('flashPhotoToggle');
            const _f2 = document.getElementById('flashPhotoAlbumToggle');
            const flashOn = !!((imgTab === 'file' && _f1 && _f1.checked) || (imgTab === 'album' && _f2 && _f2.checked));
            if (flashOn) {
                if (videos.length || images.length !== 1) {
                    window.__chat.showAlert('无法发送闪照', '闪照一次只能发送一张普通图片，不能包含视频或实况。');
                    return;
                }
                window.__chat.addMessage('right', '', timeStr, null, false, false, null, null, null,
                    null, false, null, true, { url: images[0].url, desc: '闪照', flash: true, flashBurned: false });
                window.__chat.saveMessages();
                resetMedia();
                imagePopup.classList.remove('active');
                return;
            }
            if (images.length > 1) {
                // 多张一起发：一条消息里横向滑动查看（类似微信），点「展开」逐张放大
                window.__chat.addMessage('right', '', timeStr, null, false, false, null, null, null,
                    null, false, null, true, { urls: images.map(function (x) { return x.url; }), desc: '图片' });
            } else if (images.length === 1) {
                window.__chat.addMessage('right', '', timeStr, null, false, false, null, null, null,
                    null, false, null, true, { url: images[0].url, desc: '图片' });
            }
            videos.forEach(function (v) {
                window.__chat.addMessage('right', '', timeStr, null, false, false, null, null, null,
                    null, false, null, true, {
                        url: v.url,
                        poster: v.poster || '',
                        video: true,
                        live: !!v.live,
                        duration: v.duration || 0,
                        desc: v.live ? '实况' : '视频'
                    });
            });
        } else {
            window.__chat.addMessage('right', textContent, timeStr, null, false, false, null, null, null, null, false, null, true, { textImage: true, desc: textContent, genPerspective: 'user' });
        }
        window.__chat.saveMessages();
        resetMedia();
        imagePopup.classList.remove('active');
    });

    imagePopup.addEventListener('click', function(e) {
        if (e.target === this) {
            resetMedia();
            imagePopup.classList.remove('active');
        }
    });

    function albumEsc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    // 第三个 tab：角色相册（按相册分组切换，像表情包面板一样展开，不堆叠）
    let albumRenderSeq = 0;
    let albumGroupKey = '';
    function paintAlbumGroup(items, groupKey) {
        const grid = imageAlbumGrid;
        if (!grid) return;
        const list = items.filter(function (it) { return String(it.group || '') === groupKey; });
        grid.innerHTML = list.length
            ? list.map(function (it) {
                const isGif = /^data:image\/gif/i.test(String(it.url || ''));
                const thumb = it.url ? ('<img src="' + albumEsc(it.url) + '" alt="" loading="lazy">') : '<span class="album-pick-empty">' + (it.type === 'video' ? '视频' : '实况') + '</span>';
                const badge = it.type === 'live'
                    ? '<span class="album-pick-badge">' + (isGif ? 'GIF' : 'LIVE') + '</span>'
                    : (it.type === 'video' ? '<span class="album-pick-badge">视频</span>' : '');
                return '<div class="album-pick-item" role="button" tabindex="0" data-id="' + albumEsc(it.id) + '">' + thumb + badge
                    + '<span class="album-pick-name">' + albumEsc(it.name || it.group || '未命名照片') + '</span></div>';
            }).join('')
            : '<div class="album-pick-empty-tip">这个分组还没有照片。</div>';
        const pick = function (el) {
            const it = items.find(function (x) { return String(x.id) === String(el.getAttribute('data-id')); });
            if (!it) return;
            if ((it.type === 'video' || it.type === 'live') && it.videoUrl) {
                selectedMedia = [{ kind: 'video', url: it.videoUrl, poster: it.url || '', duration: it.duration || 0, live: it.type === 'live' }];
            } else if (it.url) {
                selectedMedia = [{ kind: 'image', url: it.url }];
            } else {
                window.__chat.showAlert('提示', '这张照片没有可用文件'); return;
            }
            renderThumbs();
            imageConfirm.click();
        };
        grid.querySelectorAll('.album-pick-item').forEach(function (el) {
            el.onclick = function () { pick(el); };
            el.onkeydown = function (e) {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(el); }
            };
        });
    }
    async function renderAlbumTab() {
        const grid = imageAlbumGrid;
        if (!grid) return;
        if (imageAlbumTabs) imageAlbumTabs.innerHTML = '';
        const seq = ++albumRenderSeq;
        if (!window.NanoAlbumStore) {
            grid.innerHTML = '<div class="album-pick-empty-tip">相册存储未加载</div>';
            return;
        }
        grid.innerHTML = '<div class="album-pick-empty-tip">正在读取相册…</div>';
        const chatId = (window.__chat && window.__chat.chatId) || '';
        let items = [];
        try { items = await window.NanoAlbumStore.listForChar(chatId); } catch (e) { items = []; }
        if (seq !== albumRenderSeq || imgTab !== 'album') return;
        if (!items.length) {
            grid.innerHTML = '<div class="album-pick-empty-tip">相册还是空的，先去「我的 → 相册」添加。</div>';
            return;
        }
        const groups = [];
        const counts = {};
        items.forEach(function (it) {
            const key = String(it.group || '');
            if (!Object.prototype.hasOwnProperty.call(counts, key)) { groups.push(key); counts[key] = 0; }
            counts[key]++;
        });
        if (albumGroupKey !== '' && groups.indexOf(albumGroupKey) < 0) albumGroupKey = groups[0];
        if (albumGroupKey === '' && groups.indexOf('') < 0) albumGroupKey = groups[0];
        if (imageAlbumTabs && groups.length > 1) {
            imageAlbumTabs.innerHTML = groups.map(function (g) {
                const label = (g || '未分组') + ' ' + counts[g];
                return '<button type="button" class="album-group-tab' + (g === albumGroupKey ? ' active' : '') + '" data-group="' + albumEsc(g) + '">' + albumEsc(label) + '</button>';
            }).join('');
            imageAlbumTabs.querySelectorAll('.album-group-tab').forEach(function (btn) {
                btn.onclick = function () {
                    albumGroupKey = btn.getAttribute('data-group') || '';
                    imageAlbumTabs.querySelectorAll('.album-group-tab').forEach(function (b2) {
                        b2.classList.toggle('active', b2 === btn);
                    });
                    paintAlbumGroup(items, albumGroupKey);
                };
            });
        }
        paintAlbumGroup(items, albumGroupKey);
    }
})();
