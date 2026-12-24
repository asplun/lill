/* blackH · 内页详情构建器：视频沉浸式放映室 / 相册详情（从 Typecho 主题 inc/video-detail.php、inc/gallery-detail.php 完整移植）
   暴露 window.BHDetail，供文章详情页 post-enhance.js 与列表页 pages.js（demo 放映/相册详情）复用。 */
(function () {
  'use strict';

  var FALLBACK_IMG = '/themes/blackh/assets/samples/fallback-mist.jpg';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function parseFields(p) {
    var fields = {};
    try {
      if (p && typeof p.fields === 'string' && p.fields.trim()) fields = JSON.parse(p.fields) || {};
      else if (p && p.fields && typeof p.fields === 'object') fields = p.fields;
    } catch (_) { fields = {}; }
    if (p && p.theme_fields && typeof p.theme_fields === 'object') fields = Object.assign({}, fields, p.theme_fields);
    return fields;
  }
  function contentTypeOf(p) {
    var f = parseFields(p);
    var raw = String(f.contentType || f.xContentType || '').trim().toLowerCase();
    if (['post', 'moment', 'gallery', 'video'].indexOf(raw) >= 0) return raw;
    var cat = String((p && p.category_slug) || '').toLowerCase();
    if (['moments', 'moment'].indexOf(cat) >= 0) return 'moment';
    if (['gallery', 'photos', 'album'].indexOf(cat) >= 0) return 'gallery';
    if (['videos', 'video'].indexOf(cat) >= 0) return 'video';
    return 'post';
  }
  function mediaUrl(raw, fallback) {
    var u = String(raw || '').trim();
    if (!u) return fallback || '';
    if (/^(https?:)?\/\//i.test(u) || u.indexOf('data:') === 0) return u;
    if (u.indexOf('/samples/') === 0 || u.indexOf('/fonts/') === 0 || u.indexOf('/brand/') === 0 || u === '/bohe.svg') {
      return '/themes/blackh/assets' + u;
    }
    if (u.charAt(0) === '/') return u;
    if (u.indexOf('samples/') === 0 || /\.(jpg|jpeg|png|webp|gif|avif|svg|webm|mp4|m4v|ogv)(\?|#|$)/i.test(u)) {
      return '/themes/blackh/assets/samples/' + u.replace(/^samples\//, '');
    }
    return u;
  }
  function shortDate(raw) {
    var s = String(raw || '').slice(0, 10);
    return s ? s.replace(/-/g, '.') : '';
  }
  function shortDateFromTs(ts) {
    var n = Number(ts) || 0;
    if (!n) return '';
    if (n < 100000000000) n *= 1000;
    var d = new Date(n);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate());
  }
  function longDate(raw) {
    var s = String(raw || '').trim();
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
    if (!m) return s;
    return m[1] + '年' + m[2] + '月' + m[3] + '日' + (m[4] ? ' ' + m[4] + ':' + m[5] : '');
  }
  function coverOf(p, f) {
    return mediaUrl((p && (p.cover_image || p.poster || p.image)) || f.cover || f.videoPoster || f.xGalleryCover || '', FALLBACK_IMG);
  }
  function injectCss(href) {
    var key = href.split('?')[0];
    var targetPath = key;
    try { targetPath = new URL(key, window.location.href).pathname; } catch (_) {}
    var links = document.querySelectorAll('link[rel="stylesheet"]');
    for (var i = 0; i < links.length; i++) {
      var ex = links[i];
      var raw = ex.getAttribute('href') || ex.href || '';
      var path = raw.split('?')[0];
      try { path = new URL(raw, window.location.href).pathname; } catch (_) {}
      if (path === targetPath) {
        if (ex.media && ex.media !== 'all') ex.media = 'all';
        ex.removeAttribute('data-bh-pjax-dormant');
        if (ex.__bhLoaded) return Promise.resolve();
        if (ex.__bhLoadPromise) return ex.__bhLoadPromise;
        return new Promise(function (resolve) {
          ex.addEventListener('load', function () { ex.__bhLoaded = true; resolve(); }, { once: true });
          ex.addEventListener('error', resolve, { once: true });
          setTimeout(resolve, 1800);
        });
      }
    }
    return new Promise(function (resolve) {
      var l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = href;
      l.setAttribute('data-bh-css', key);
      l.setAttribute('data-bh-pjax-css', '1');
      var done = function () { l.__bhLoaded = true; resolve(); };
      l.addEventListener('load', done, { once: true });
      l.addEventListener('error', done, { once: true });
      setTimeout(done, 2500);
      var anchor = document.querySelector('head link[href*="water-surface.css"], head link[href*="dark-mode.css"]');
      if (anchor && anchor.parentNode === document.head) document.head.insertBefore(l, anchor);
      else document.head.appendChild(l);
    });
  }
  function injectScript(src) {
    return new Promise(function (resolve) {
      var key = src.split('?')[0];
      if (document.querySelector('script[data-bh-js="' + key + '"]')) { resolve(); return; }
      var s = document.createElement('script');
      s.src = src;
      s.setAttribute('data-bh-js', key);
      s.onload = resolve;
      s.onerror = resolve;
      document.body.appendChild(s);
    });
  }
  function mountExternal(name, fallbackSrc, gen, token) {
    if (token && token.cancelled) return Promise.resolve();
    if (window.BHPjax && typeof window.BHPjax.mountExternal === 'function') {
      if (typeof gen === 'number' && !window.BHPjax.isAlive(gen)) return Promise.resolve();
      return window.BHPjax.mountExternal(name, gen);
    }
    return injectScript(fallbackSrc);
  }

  /* ============================ 视频地址解析（对齐 blackh_video_embed） ============================ */
  function embedOf(rawUrl) {
    var url = String(rawUrl || '').trim();
    var base = {
      kind: 'none', provider: 'link', label: '外链', src: '', embedUrl: '',
      embedAutoplayUrl: '', isNative: false, isPortrait: false,
      referrerPolicy: 'strict-origin-when-cross-origin'
    };
    if (!url) return base;
    if (url.indexOf('//') === 0) url = 'https:' + url;
    var parsed;
    try { parsed = new URL(url, window.location.origin); } catch (_) { parsed = null; }
    var host = parsed ? parsed.hostname.toLowerCase() : '';
    var path = parsed ? parsed.pathname : '';
    var q = {};
    if (parsed) parsed.searchParams.forEach(function (v, k) { q[k] = v; });

    // Bilibili
    if (host && /(^|\.)bilibili\.com$/.test(host)) {
      if (!q.bvid) {
        var bm = path.match(/\/(BV[0-9A-Za-z]+)(?:\/|$)/i);
        if (bm) q.bvid = bm[1];
      }
      if (!q.aid) {
        var am = path.match(/\/video\/av(\d+)(?:\/|$)/i);
        if (am) q.aid = am[1];
      }
      var pageNum = q.p && /^\d{1,4}$/.test(String(q.p)) ? String(q.p) : '1';
      if (q.bvid && /^BV[0-9A-Za-z]+$/i.test(String(q.bvid))) {
        var e = 'https://player.bilibili.com/player.html?isOutside=true&bvid=' + encodeURIComponent(q.bvid) + '&p=' + pageNum + '&danmaku=0&high_quality=1';
        return { kind: 'iframe', provider: 'bilibili', label: 'B站', src: e + '&autoplay=1', embedUrl: e + '&autoplay=0', embedAutoplayUrl: e + '&autoplay=1', isNative: false, isPortrait: false, referrerPolicy: 'strict-origin-when-cross-origin' };
      }
      if (q.aid && /^\d{1,12}$/.test(String(q.aid))) {
        var ea = 'https://player.bilibili.com/player.html?isOutside=true&aid=' + encodeURIComponent(q.aid) + '&p=' + pageNum + '&danmaku=0&high_quality=1';
        return { kind: 'iframe', provider: 'bilibili', label: 'B站', src: ea + '&autoplay=1', embedUrl: ea + '&autoplay=0', embedAutoplayUrl: ea + '&autoplay=1', isNative: false, isPortrait: false, referrerPolicy: 'strict-origin-when-cross-origin' };
      }
      if (host.indexOf('player.bilibili.com') >= 0) {
        var basePlayer = url.toLowerCase().indexOf('isoutside=') < 0 ? url + (url.indexOf('?') >= 0 ? '&' : '?') + 'isOutside=true' : url;
        var auto = basePlayer.toLowerCase().indexOf('autoplay=') < 0 ? basePlayer + '&autoplay=1&danmaku=0' : basePlayer;
        var noAuto = basePlayer.toLowerCase().indexOf('autoplay=') < 0 ? basePlayer + '&autoplay=0&danmaku=0' : basePlayer.replace(/([?&]autoplay=)1\b/i, '$1' + '0');
        return { kind: 'iframe', provider: 'bilibili', label: 'B站', src: auto, embedUrl: noAuto, embedAutoplayUrl: auto, isNative: false, isPortrait: false, referrerPolicy: 'strict-origin-when-cross-origin' };
      }
    }

    // 抖音
    if (host && (/(^|\.)douyin\.com$/.test(host) || /(^|\.)iesdouyin\.com$/.test(host) || host === 'v.douyin.com')) {
      var dyId = String(q.vid || q.video_id || q.modal_id || q.aweme_id || '');
      if (!dyId) {
        var dm = url.indexOf('v.douyin.com') >= 0 ? null : path.match(/\/(?:video|share\/video|note)\/(\d{15,20})(?:\/|$)/);
        if (dm) dyId = dm[1];
      }
      if (/^\d{15,20}$/.test(dyId)) {
        var ed = 'https://open.douyin.com/player/video?vid=' + encodeURIComponent(dyId);
        return { kind: 'iframe', provider: 'douyin', label: '抖音', src: ed, embedUrl: ed, embedAutoplayUrl: ed, isNative: false, isPortrait: false, referrerPolicy: 'unsafe-url' };
      }
    }

    // YouTube（含 Shorts）
    if (host && (/(^|\.)youtube\.com$/.test(host) || /(^|\.)youtube-nocookie\.com$/.test(host) || host === 'youtu.be')) {
      var ytId = '';
      var isShort = path.indexOf('/shorts/') >= 0;
      if (host === 'youtu.be') ytId = path.replace(/^\/+|\/+$/g, '');
      else if (path.match(/\/(?:embed|shorts)\/([\w-]+)/)) ytId = path.match(/\/(?:embed|shorts)\/([\w-]+)/)[1];
      else if (/(^|\.)youtube-nocookie\.com$/.test(host)) ytId = path.split('/').pop() || '';
      else ytId = String(q.v || '');
      if (/^[\w-]{6,20}$/.test(ytId)) {
        var ey = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(ytId) + '?rel=0';
        return { kind: 'iframe', provider: 'youtube', label: 'YouTube', src: ey + '&autoplay=1', embedUrl: ey, embedAutoplayUrl: ey + '&autoplay=1', isNative: false, isPortrait: isShort, referrerPolicy: 'strict-origin-when-cross-origin' };
      }
    }

    // Vimeo
    if (host && /(^|\.)vimeo\.com$/.test(host)) {
      var vp = path.replace(/^\/+|\/+$/g, '');
      if (/^[0-9]+$/.test(vp)) {
        var ev = 'https://player.vimeo.com/video/' + encodeURIComponent(vp);
        return { kind: 'iframe', provider: 'vimeo', label: 'Vimeo', src: ev + '?autoplay=1', embedUrl: ev, embedAutoplayUrl: ev + '?autoplay=1', isNative: false, isPortrait: false, referrerPolicy: 'strict-origin-when-cross-origin' };
      }
    }

    // 腾讯视频
    if ((host === 'v.qq.com' || host === 'm.v.qq.com') && /^\/(?:page|cover)\/[^/]+\/([A-Za-z0-9]+)\.html$/.test(path)) {
      var qv = path.match(/^\/(?:page|cover)\/[^/]+\/([A-Za-z0-9]+)\.html$/)[1];
      var eq = 'https://v.qq.com/txp/iframe/player.html?vid=' + encodeURIComponent(qv);
      return { kind: 'iframe', provider: 'qq', label: '腾讯视频', src: eq + '&auto=1', embedUrl: eq, embedAutoplayUrl: eq + '&auto=1', isNative: false, isPortrait: false, referrerPolicy: 'strict-origin-when-cross-origin' };
    }

    // 优酷
    if (host === 'v.youku.com') {
      var um = path.match(/\/(?:v_show\/id_|embed\/)([A-Za-z0-9=]+)/);
      if (um) {
        var eu = 'https://player.youku.com/embed/' + encodeURIComponent(um[1]);
        return { kind: 'iframe', provider: 'youku', label: '优酷', src: eu, embedUrl: eu, embedAutoplayUrl: eu, isNative: false, isPortrait: false, referrerPolicy: 'strict-origin-when-cross-origin' };
      }
    }

    // 原生直链
    var safe = mediaUrl(url, '');
    if (safe && /\.(mp4|webm|ogv|m4v)(?:$|[?#])/i.test(safe)) {
      return { kind: 'native', provider: 'native', label: '直链', src: safe, embedUrl: safe, embedAutoplayUrl: safe, isNative: true, isPortrait: false, referrerPolicy: 'strict-origin-when-cross-origin' };
    }
    if (safe) { base.src = safe; }
    return base;
  }

  /* ============================ 相册详情 ============================ */
  function extractAlbumPhotos(post, fields, bodyEl) {
    var photos = [];
    var seen = {};
    var pDate = shortDate((post && (post.published_at || post.created_at)) || '');
    function push(url, title, desc, date) {
      var u = mediaUrl(url, '');
      if (!u || seen[u]) return;
      seen[u] = 1;
      photos.push({ url: u, title: String(title || '').trim(), desc: String(desc || '').trim(), date: String(date || '').trim() || pDate });
    }
    if (fields && fields.xGalleryPhotos) {
      var arr = fields.xGalleryPhotos;
      if (typeof arr === 'string') { try { arr = JSON.parse(arr); } catch (_) { arr = []; } }
      if (Array.isArray(arr)) {
        arr.forEach(function (x) {
          if (!x || !x.url) return;
          var d = x.date || (x.created ? shortDateFromTs(x.created) : '');
          push(x.url, x.title, x.desc, d);
        });
      }
    }
    if (bodyEl) {
      Array.prototype.slice.call(bodyEl.querySelectorAll('img')).forEach(function (img) {
        push(img.getAttribute('src') || img.src, img.getAttribute('alt') || (post && post.title) || '', '');
      });
    }
    if (!photos.length) {
      var fb = (fields && (fields.xGalleryCover || fields.cover)) || (post && post.cover_image) || '';
      push(fb || FALLBACK_IMG, (post && post.title) || '', '');
    }
    return photos;
  }

  function renderGalleryDetail(opts) {
    opts = opts || {};
    var gen = window.BHPjax ? window.BHPjax.generation() : 0;
    var post = opts.post || {};
    var fields = opts.fields || parseFields(post);
    var theme = opts.theme || ((window.__LILL_SSR__ && window.__LILL_SSR__.scope && window.__LILL_SSR__.scope.theme) || {});
    var photos = Array.isArray(opts.photos) ? opts.photos.map(function (x) {
      return { url: mediaUrl(x.url, ''), title: x.title || '', desc: x.desc || '', date: x.date || '' };
    }).filter(function (x) { return !!x.url; }) : extractAlbumPhotos(post, fields, opts.bodyEl);
    if (!photos.length) photos.push({ url: coverOf(post, fields), title: post.title || '', desc: '', date: shortDate(post.published_at || post.created_at) });
    var initial = 0;
    if (typeof opts.initialPhoto === 'number' && !isNaN(opts.initialPhoto)) initial = opts.initialPhoto;
    else {
      try { initial = parseInt(new URLSearchParams(location.search).get('photo') || '0', 10) || 0; } catch (_) { initial = 0; }
    }
    initial = Math.max(0, Math.min(photos.length - 1, initial));
    var firstPhoto = photos[initial];
    var albumDesc = fields.xGalleryDesc || post.excerpt || '';
    var albumLoc = fields.xGalleryLocation || '';
    var albumDate = fields.xGalleryDate || shortDate(post.published_at || post.created_at);
    var galleryListUrl = opts.listUrl || theme.galleryPageUrl || '/page/gallery';

    var chevLeft = '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.2 5.4L7.6 10L12.2 14.6"></path></svg>';
    var chevRight = '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.8 5.4L12.4 10L7.8 14.6"></path></svg>';
    var closeIcon = '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5.2" y1="5.2" x2="14.8" y2="14.8"></line><line x1="14.8" y1="5.2" x2="5.2" y2="14.8"></line></svg>';
    var expandIcon = '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.8 8V4.8H8"></path><path d="M12 4.8h3.2V8"></path><path d="M15.2 12v3.2H12"></path><path d="M8 15.2H4.8V12"></path></svg>';
    var thumbs = photos.map(function (ph, i) {
      return '<button type="button" class="ff-tile' + (i === initial ? ' is-active' : '') + '" data-faint-thumb="' + i + '"' + (i === initial ? ' aria-current="true"' : '') + ' aria-label="第 ' + (i + 1) + ' 张：' + esc(ph.title || post.title || '') + '"><img src="' + esc(ph.url) + '" alt="" draggable="false"' + (i < 12 ? '' : ' loading="lazy"') + ' decoding="async"></button>';
    }).join('');
    var metaLine = [albumDate, albumLoc].filter(Boolean).join(' · ');

    var html =
      '<section class="bh-faint-shell" data-faint-gallery data-initial-photo="' + initial + '" data-photos="' + esc(JSON.stringify(photos)) + '" aria-label="' + esc(post.title || '相册') + '">' +
        '<div class="ff-exhibit">' +
          '<aside class="ff-plaque">' +
            (metaLine ? '<p class="ff-kicker">' + esc(metaLine) + '</p>' : '') +
            '<h1 class="ba-title ff-title">' + esc(post.title || '') + '</h1>' +
            (albumDesc ? '<p class="ff-album-desc">' + esc(albumDesc) + '</p>' : '') +
            '<div class="ff-rule" aria-hidden="true"></div>' +
            '<div class="ff-shot-meta">' +
              '<span class="ff-counter"><b data-faint-current>' + pad2(initial + 1) + '</b><i>/</i>' + pad2(photos.length) + '</span>' +
              '<strong class="ff-shot-title" data-faint-photo-title>' + esc(firstPhoto.title || post.title || '') + '</strong>' +
              '<p class="ff-shot-desc" data-faint-photo-desc>' + esc(firstPhoto.desc || firstPhoto.date || '') + '</p>' +
            '</div>' +
          '</aside>' +
          '<div class="ff-stage" data-faint-stage>' +
            '<button type="button" class="ff-frame" data-faint-preview-btn aria-label="放大查看原图：' + esc(firstPhoto.title || post.title || '') + '">' +
              '<span class="ba-layers" data-ba-layers>' +
                '<img class="ba-photo is-active" data-shot="0" src="' + esc(firstPhoto.url) + '" alt="' + esc(firstPhoto.title || post.title || '') + '" fetchpriority="high" decoding="async" draggable="false">' +
                '<img class="ba-photo" data-shot="1" alt="" decoding="async" draggable="false" aria-hidden="true">' +
              '</span>' +
            '</button>' +
          '</div>' +
          '<aside class="ff-contact" aria-label="相册索引">' +
            '<div class="ff-contact__grid" data-faint-strip>' + thumbs + '</div>' +
          '</aside>' +
        '</div>' +
        '<nav class="ff-dock" aria-label="相册控制">' +
          '<button type="button" class="ff-dock__btn" data-faint-prev aria-label="上一张">' + chevLeft + '<span>上一张</span></button>' +
          '<span class="ff-dock__sep" aria-hidden="true"></span>' +
          '<a class="ff-dock__btn ff-dock__back" data-faint-back href="' + esc(galleryListUrl) + '" aria-label="返回相册">' + closeIcon + '<span>相册</span></a>' +
          '<button type="button" class="ff-dock__btn ff-dock__zoom" data-faint-open-lb aria-label="查看原图">' + expandIcon + '<span>原图</span></button>' +
          '<span class="ff-dock__sep" aria-hidden="true"></span>' +
          '<button type="button" class="ff-dock__btn" data-faint-next aria-label="下一张"><span>下一张</span>' + chevRight + '</button>' +
        '</nav>' +
      '</section>' +
      '<div class="ba-lightbox" data-faint-lightbox role="dialog" aria-modal="true" aria-label="原图查看" hidden>' +
        '<div class="ba-lightbox__bar">' +
          '<span class="ba-lightbox__counter"><b data-lb-index>' + pad2(initial + 1) + '</b><i>/</i>' + pad2(photos.length) + '</span>' +
          '<button type="button" class="ba-lightbox__btn" data-lb-close aria-label="关闭原图查看">' + closeIcon + '</button>' +
        '</div>' +
        '<button type="button" class="ba-lightbox__nav ba-lightbox__nav--prev" data-lb-prev aria-label="上一张">' + chevLeft + '</button>' +
        '<img class="ba-lightbox__img" data-lb-img alt="" draggable="false">' +
        '<button type="button" class="ba-lightbox__nav ba-lightbox__nav--next" data-lb-next aria-label="下一张">' + chevRight + '</button>' +
        '<p class="ba-lightbox__caption"><span data-lb-caption></span></p>' +
      '</div>' +
      (opts.hideComments ? '' : '<div class="faint-comments-wrap" id="bh-post-comments"></div>');

    var main = document.getElementById('main') || document.querySelector('main');
    if (!main) return Promise.resolve();
    return injectCss('/themes/blackh/assets/css/faint-gallery.css?v=5.0.1').then(function () {
      if (opts.token && opts.token.cancelled) return;
      document.body.classList.remove('bh-videos', 'bh-post', 'bh-video-single', 'bh-articles', 'bh-music');
      document.body.classList.add('bh-inner');
      document.documentElement.setAttribute('data-bh-page', 'inner');
      main.className = '';
      main.innerHTML = html;
      if (!opts.hideComments && opts.commentsEl) {
        var wrap = document.getElementById('bh-post-comments');
        if (wrap) wrap.appendChild(opts.commentsEl);
      }
      void document.documentElement.offsetHeight;
      return mountExternal('faint-gallery', '/themes/blackh/assets/js/faint-gallery.js?v=4.1.0', gen, opts.token);
    });
  }

  /* ============================ 视频沉浸式放映室 ============================ */
  function toVideoEntry(v) {
    if (v && v.__bhEntry) return v;
    v = v || {};
    var f = parseFields(v);
    var media = v.mediaUrl || v.videoUrl || v.videoSrc || f.mediaUrl || f.videoUrl || f.video || '';
    media = mediaUrl(media, '');
    var emb = embedOf(media);
    var stored = String(v.videoOrientation || v.orientation || f.videoOrientation || '').toLowerCase();
    var orient = (stored === 'portrait' || stored === 'landscape') ? stored : (emb.isPortrait ? 'portrait' : 'landscape');
    var id = String(v.id || v.cid || '');
    var permalink = v.route || v.permalink || v.url || '#';
    var poster = mediaUrl(v.cover_image || v.image || v.poster || f.videoPoster || f.xGalleryCover || f.cover || '', FALLBACK_IMG);
    var title = v.title || '未命名影像';
    return {
      __bhEntry: true,
      id: id, cid: v.cid || 0, title: title, permalink: permalink, url: permalink,
      mediaUrl: media, videoUrl: media, embed: emb, poster: poster, image: poster,
      orientation: orient, date: v.date || shortDate(v.published_at || v.created_at),
      created: v.created || 0, category: v.category_name || v.category || '',
      comments: v.comment_count || v.comments || 0,
      excerpt: v.excerpt || v.caption || v.desc || '',
      note: f.note || v.note || v.caption || v.desc || '',
      fields: f
    };
  }

  async function loadAllVideoItems(theme) {
    try {
      var res = await fetch('/api/v1/posts?pageSize=200&full=1', { credentials: 'same-origin' });
      if (!res.ok) return [];
      var body = await res.json();
      var items = (body && body.data && body.data.items) || [];
      return items.filter(function (p) { return contentTypeOf(p) === 'video'; }).map(toVideoEntry);
    } catch (_) { return []; }
  }

  function renderVideoDetail(opts) {
    opts = opts || {};
    var gen = window.BHPjax ? window.BHPjax.generation() : 0;
    var theme = opts.theme || ((window.__LILL_SSR__ && window.__LILL_SSR__.scope && window.__LILL_SSR__.scope.theme) || {});
    var entries = Array.isArray(opts.allVideos) ? opts.allVideos.map(toVideoEntry) : [];
    var idx = -1;
    var post = opts.post || null;
    var current = null;

    if (typeof opts.currentIndex === 'number' && entries[opts.currentIndex]) {
      idx = opts.currentIndex;
      current = entries[idx];
    } else if (post) {
      var pId = String(post.id || '');
      var pPerm = post.route || post.permalink || post.url || '';
      idx = entries.findIndex(function (e) {
        return (pId && e.id === pId) || (pPerm && (e.permalink === pPerm || e.url === pPerm));
      });
      if (idx < 0) {
        var pe = toVideoEntry(post);
        entries.unshift(pe);
        idx = 0;
      }
      current = toVideoEntry(post);
      // Keep sequence entry poster/title in sync with current post
      if (current && entries[idx] && current.poster && /fallback-mist/.test(entries[idx].poster || '')) {
        entries[idx] = Object.assign({}, entries[idx], { poster: current.poster });
      }
    } else if (entries[0]) {
      idx = 0;
      current = entries[0];
    }
    if (!current) return Promise.resolve();

    var cover = current.poster || coverOf(post || {}, current.fields || {});
    var vUrl = current.mediaUrl || '';
    var emb = current.embed || embedOf(vUrl);
    var isPortrait = current.orientation === 'portrait';
    var vOrient = isPortrait ? 'portrait' : 'landscape';
    var vListUrl = opts.listUrl || theme.videosPageUrl || '/page/videos';
    var note = (current.note || '').trim();
    var content = opts.contentHtml || '';
    var rawPlain = String(content || '').replace(/<[^>]*>/g, '').trim();
    var title = current.title || (post && post.title) || '视频';
    var author = theme.authorName || '薄荷';
    var avatar = mediaUrl(theme.authorAvatar || '', '/themes/blackh/assets/samples/lead-sea-steps.jpg');
    var dateRaw = (post && (post.published_at || post.created_at)) || '';
    var dateLabel = dateRaw ? longDate(dateRaw) : '';
    if (!dateLabel) {
      var fallbackDate = current.date || shortDateFromTs(current.created) || '';
      var dm = fallbackDate.match(/^(\d{4})\.(\d{2})\.(\d{2})$/);
      dateLabel = dm ? (dm[1] + '年' + dm[2] + '月' + dm[3] + '日') : fallbackDate;
    }
    var categoryName = current.category || '';
    var categorySlug = (post && post.category_slug) || '';
    var commentCount = current.comments || (post && post.comment_count) || 0;
    var totalVideos = Math.max(entries.length, 1);
    var currentPos = idx >= 0 ? idx : 0;
    var screeningNo = pad2(currentPos + 1);
    var screeningTotal = pad2(totalVideos);
    var prevVideo = currentPos > 0 ? entries[currentPos - 1] : null;
    var nextVideo = currentPos >= 0 && currentPos + 1 < entries.length ? entries[currentPos + 1] : null;
    var isDyLandscape = emb.provider === 'douyin' && !isPortrait;
    var canPlay = (emb.kind === 'native' || emb.kind === 'iframe') && !!emb.embedUrl;
    var directSrc = emb.embedUrl || '';
    var frameCls = 'bh-video-frame ' + (isPortrait ? 'is-portrait' : 'is-landscape') + (emb.kind === 'iframe' ? ' is-direct-embed is-playing' : '');

    var playerHtml = '';
    if (canPlay) {
      if (emb.kind === 'native') {
        playerHtml =
          '<div class="' + frameCls + '" data-provider="' + esc(emb.provider) + '" data-video-kind="native" data-video-src="' + esc(directSrc) + '" data-video-ref="' + esc(emb.referrerPolicy) + '" data-video-title="' + esc(title) + '" data-video-poster="' + esc(cover) + '" data-video-origin="' + esc(vUrl) + '" data-cinema-player>' +
            '<div class="bh-vframe__facade' + (cover ? '' : ' is-no-poster') + '" data-vframe-facade>' +
              (cover ? '<img class="bh-vframe__poster" src="' + esc(cover) + '" alt="' + esc(title) + '" fetchpriority="high" decoding="async">' : '') +
              '<span class="bh-vframe__scrim" aria-hidden="true"></span>' +
              '<button type="button" class="bh-vframe__hit" data-vframe-play aria-label="播放《' + esc(title) + '》"><span class="bh-vplay-btn" aria-hidden="true"><svg class="bh-vplay-ring" viewBox="0 0 100 100"><circle class="bh-vplay-ring__track" cx="50" cy="50" r="46"></circle><circle class="bh-vplay-ring__arc" cx="50" cy="50" r="46"></circle></svg><svg class="bohe-icon bh-vplay-ico" viewBox="0 0 20 20" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.2 4.8 15.6 10 7.2 15.2Z"></path></svg></span></button>' +
            '</div>' +
            '<div class="bh-vframe__mount" data-vframe-mount><video class="bh-native-video" controls playsinline preload="metadata"' + (cover ? ' poster="' + esc(cover) + '"' : '') + '><source src="' + esc(directSrc) + '"></video></div>' +
          '</div>';
      } else {
        playerHtml =
          '<div class="' + frameCls + '" data-provider="' + esc(emb.provider) + '" data-video-kind="iframe" data-video-src="' + esc(directSrc) + '" data-video-ref="' + esc(emb.referrerPolicy) + '" data-video-title="' + esc(title) + '" data-video-poster="' + esc(cover) + '" data-video-origin="' + esc(vUrl) + '" data-cinema-player>' +
            '<div class="bh-vframe__facade is-loader-backdrop' + (cover ? '' : ' is-no-poster') + '" data-vframe-facade aria-hidden="true">' +
              (cover ? '<img class="bh-vframe__poster" src="' + esc(cover) + '" alt="" fetchpriority="high" decoding="async">' : '<span class="bh-vframe__watermark"><svg viewBox="0 0 24 24" width="64" height="64" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4.5" width="19" height="15" rx="2.5"></rect><path d="M7 4.5v15M17 4.5v15M2.5 9.5H7M2.5 14.5H7M17 9.5h4.5M17 14.5h4.5M10.2 9.2l4.4 2.8-4.4 2.8Z"></path></svg></span>') +
            '</div>' +
            '<div class="bh-vframe__mount" data-vframe-mount><iframe src="' + esc(directSrc) + '" title="' + esc(title) + '" scrolling="no" frameborder="0" allow="autoplay; accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen="true" loading="eager" referrerpolicy="' + esc(emb.referrerPolicy) + '" data-direct-iframe></iframe></div>' +
          '</div>';
      }
    } else {
      playerHtml = '<div class="' + frameCls + ' is-fallback">' + (cover ? '<img src="' + esc(cover) + '" alt="' + esc(title) + '">' : '') + (vUrl ? '<a class="bh-sbar-action bh-video-fallback-link" href="' + esc(vUrl) + '" target="_blank" rel="noopener noreferrer">前往来源站点观看</a>' : '') + '</div>';
    }

    var backIcon = '<svg class="bohe-icon" viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="15.4" y1="10" x2="4.6" y2="10"></line><path d="M8.8 5.8 4.4 10l4.4 4.2"></path></svg>';
    var primaryIcon = emb.kind === 'native'
      ? '<svg class="bohe-icon" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4.8 15.2 10 7 15.2Z"></path></svg>'
      : '<svg class="bohe-icon" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15.6 10a5.6 5.6 0 1 1-1.6-4"></path><path d="M15.6 4.4V7.8h-3.4"></path></svg>';
    var orientIcon = isPortrait
      ? '<rect x="6" y="2.8" width="8" height="14.4" rx="1.6"></rect>'
      : '<rect x="2.8" y="5.2" width="14.4" height="9.6" rx="1.6"></rect>';
    var upnextTiles = entries.slice(0, 16).map(function (rv, ri) {
      var isCurrent = (idx === ri);
      return '<li class="bh-upnext-tile' + (isCurrent ? ' is-current' : '') + '"><a href="' + esc(rv.permalink) + '"' + (isCurrent ? ' aria-current="page"' : '') + '>' +
        '<span class="bh-upnext-thumb">' + (rv.poster ? '<img src="' + esc(rv.poster) + '" alt="" loading="lazy" decoding="async">' : '') + '<span class="bh-rail-no">' + pad2(ri + 1) + '</span></span>' +
        '<span class="bh-upnext-title">' + esc(rv.title) + '</span></a></li>';
    }).join('');
    var portraitNav = '<nav class="bh-screening-portrait-nav" aria-label="相邻影像">' +
      (prevVideo ? '<a href="' + esc(prevVideo.permalink) + '"><em>‹ 上一部</em><span>' + esc(prevVideo.title) + '</span></a>' : '') +
      (nextVideo ? '<a href="' + esc(nextVideo.permalink) + '"><em>下一部 ›</em><span>' + esc(nextVideo.title) + '</span></a>' : '') +
      '</nav>';
    var stripLinks = (prevVideo ? '<a href="' + esc(prevVideo.permalink) + '">‹ 上一部</a>' : '') +
      (nextVideo ? '<a href="' + esc(nextVideo.permalink) + '">下一部 ›</a>' : '') +
      '<a href="' + esc(vListUrl) + '">全部影像</a>';
    var categoryHtml = categoryName
      ? '<a href="' + esc(categorySlug ? '/category/' + categorySlug + '/' : '#') + '">' + esc(categoryName) + '</a>'
      : '影像';
    var html =
      '<div class="bh-cinema-atmo" data-cinema-atmo aria-hidden="true">' + (cover ? '<img src="' + esc(cover) + '" alt="" decoding="async">' : '') + '</div>' +
      '<div class="bh-screening-shell ' + (isPortrait ? 'is-portrait' : 'is-landscape') + '" data-cinema-grid>' +
        '<header class="bh-screening-bar">' +
          '<div class="bh-screening-bar__left"><a class="bh-sbar-back" href="' + esc(vListUrl) + '">' + backIcon + '<span>返回影像</span></a><span class="bh-sbar-dot" aria-hidden="true">/</span><span class="bh-sbar-meta"><span>NO.' + esc(screeningNo) + ' · ' + esc(screeningTotal) + '</span><i aria-hidden="true">·</i><span>' + esc(emb.label) + '</span></span></div>' +
          '<div class="bh-screening-bar__right">' +
            '<button type="button" class="bh-sbar-action" data-cinema-primary-action title="' + (emb.kind === 'native' ? '播放 / 暂停' : '重载播放器') + '">' + primaryIcon + '<span>' + (emb.kind === 'native' ? '播放' : '重载') + '</span></button>' +
            '<button type="button" class="bh-sbar-action" data-cinema-orient-toggle title="切换横屏 16:9 / 竖屏 9:16"><svg class="bohe-icon" data-orient-icon viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + orientIcon + '</svg><span data-cinema-orient-label>' + (isPortrait ? '竖屏 9:16' : '横屏 16:9') + '</span></button>' +
            '<button type="button" class="bh-sbar-action" data-cinema-theater title="切换网页全屏放映"><svg class="bohe-icon" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 7.5V4.5h3M16.5 7.5V4.5h-3M3.5 12.5v3h3M16.5 12.5v3h-3"></path></svg><span data-cinema-theater-label>网页全屏</span></button>' +
            (vUrl ? '<a class="bh-sbar-action" href="' + esc(vUrl) + '" target="_blank" rel="noopener noreferrer"><span>原视频</span><svg class="bohe-icon" viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.2 13.8 13.8 6.2M7.6 6.2h6.2v6.2"></path></svg></a>' : '') +
          '</div>' +
        '</header>' +
        '<div class="bh-screening-workspace">' +
          '<div class="bh-screening-stage' + (isDyLandscape ? ' has-dy-stage' : '') + '" data-cinema-stage-col>' +
            '<div class="bh-stage-wrap">' +
              (cover ? '<div class="bh-stage-ambilight" aria-hidden="true"><img src="' + esc(cover) + '" alt="" decoding="async"></div>' : '') +
              '<div class="bh-cinema-screen' + (isDyLandscape ? ' has-dy-hover' : '') + '" data-cinema-screen>' +
                '<button type="button" class="bh-cinema-theater-exit" data-cinema-theater-exit aria-label="退出网页全屏" hidden><svg class="bohe-icon" viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M5.2 5.2 14.8 14.8M14.8 5.2 5.2 14.8"></path></svg><span>退出全屏</span></button>' +
                playerHtml +
              '</div>' +
            '</div>' +
            (isDyLandscape ? '<span class="bh-stage-dy-hint">悬停画面展开抖音操控栏</span>' : '') +
          '</div>' +
          '<section class="bh-screening-details">' +
            '<div class="bh-screening-head"><h1 class="bh-screening-title">' + esc(title) + '</h1><div class="bh-screening-byline">' +
              '<span class="bh-screening-author"><img src="' + esc(avatar) + '" alt="" width="20" height="20" loading="lazy"><span>' + esc(author) + '</span></span><i aria-hidden="true">·</i>' +
              '<time datetime="' + esc(dateRaw) + '">' + esc(dateLabel) + '</time><i aria-hidden="true">·</i>' +
              '<span class="bh-screening-cat">' + categoryHtml + '</span><i aria-hidden="true">·</i>' +
              '<span>' + esc(emb.label) + '</span><i aria-hidden="true">·</i>' +
              '<span data-cinema-ratio-text>' + (isPortrait ? '竖屏 9:16' : '宽幕 16:9') + '</span>' +
            '</div></div>' +
            ((note || rawPlain) ? '<div class="bh-screening-notes">' + (note ? '<p class="bh-screening-lead">' + esc(note) + '</p>' : '') + (rawPlain ? '<article class="bh-screening-prose article-body">' + content + '</article>' : '') + '</div>' : '') +
            '<div class="bh-upnext-strip" aria-label="放映序列"><div class="bh-upnext-strip__head"><div class="bh-upnext-strip__title"><span>放映序列</span><em>' + esc(screeningNo) + ' / ' + esc(screeningTotal) + '</em></div><div class="bh-upnext-strip__links">' + stripLinks + '</div></div><ol class="bh-upnext-row">' + upnextTiles + '</ol></div>' +
            portraitNav +
          '</section>' +
          '<aside class="bh-screening-comments bh-screening-discuss" id="comments-anchor" aria-label="影评与留言">' +
            (opts.hideComments ? '' : '<div class="bh-screening-discuss__head"><h2>影评与留言</h2><em>' + (commentCount > 0 ? (commentCount + ' 条') : '欢迎留一句') + '</em></div><div class="bh-screening-discuss__body" id="bh-post-comments"></div>') +
          '</aside>' +
        '</div>' +
      '</div>';

    var main = document.getElementById('main') || document.querySelector('main');
    if (!main) return Promise.resolve();
    return injectCss('/themes/blackh/assets/css/videos.css?v=6.0.1').then(function () {
      if (opts.token && opts.token.cancelled) return;
      document.body.classList.remove('bh-videos', 'bh-post', 'bh-articles', 'bh-music');
      document.body.classList.add('bh-inner', 'bh-video-single');
      document.documentElement.setAttribute('data-bh-page', 'inner');
      main.className = 'bh-screening-room';
      main.setAttribute('data-bh-cinema', '');
      main.setAttribute('data-orientation', vOrient);
      main.innerHTML = html;
      if (!opts.hideComments && opts.commentsEl) {
        var body = document.getElementById('bh-post-comments');
        if (body) body.appendChild(opts.commentsEl);
      }
      void document.documentElement.offsetHeight;
      return mountExternal('videos', '/themes/blackh/assets/js/videos.js?v=3.1.0', gen, opts.token);
    });
  }

  window.BHDetail = {
    esc: esc, pad2: pad2, parseFields: parseFields, contentTypeOf: contentTypeOf,
    mediaUrl: mediaUrl, coverOf: coverOf, embedOf: embedOf,
    extractAlbumPhotos: extractAlbumPhotos, toVideoEntry: toVideoEntry,
    loadAllVideoItems: loadAllVideoItems,
    renderGalleryDetail: renderGalleryDetail, renderVideoDetail: renderVideoDetail
  };
})();
