/* ==========================================================================
   blackH · 说说页引擎 v1.0.0
   - 左栏打字机：登录后在纸张内发布；未登录时纸张循环展示随机动态（打字机效果）
   - 右栏纸张卡片瀑布流：1/2/3 列自适应均衡分列，支持图片灯箱、点赞、删除
   - 数据来自 SSR scope.moments（含后台动态模板文章），缺失时回退 API
   ========================================================================== */
(function () {
  'use strict';

  var VERSION = '1.0.0';
  var FALLBACK_AVATAR = '/themes/blackh/assets/samples/lead-sea-steps.jpg';
  var LS_TOKEN = 'lill_token';
  var LS_CSRF = 'lill_csrf_token';
  var LS_LIKED = 'bohe-moment-likes';
  var MAX_IMAGES = 4;
  var MAX_FILE = 8 * 1024 * 1024;
  var SCOPE_THEME = (((window.__LILL_SSR__ || {}).scope || {}).theme) || {};
  var PAGE_CFG = Object.assign({}, { pageSize: SCOPE_THEME.momentsPageSize, quoteInterval: SCOPE_THEME.momentsQuoteInterval }, window.__BH_MOMENTS_CONFIG || {});
  function cfgNumber(name, fallback, min, max) {
    var n = Number(PAGE_CFG[name]);
    if (!isFinite(n)) n = fallback;
    n = Math.round(n);
    return Math.min(max, Math.max(min, n));
  }
  var MOMENTS_PAGE_SIZE = cfgNumber('pageSize', 50, 1, 100);
  var QUOTE_INTERVAL_MS = cfgNumber('quoteInterval', 9, 3, 60) * 1000;

  var ICON_IMAGE = '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="4.4" width="13.6" height="11.2" rx="2.2"></rect><circle cx="7.6" cy="8.4" r="1.15"></circle><path d="M4.2 13.6l3.6-3.1 2.7 2.2 2-1.7 3.1 2.6"></path></svg>';
  var ICON_HEART = '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 16.1s-5.5-3.2-5.5-7.2A3.15 3.15 0 0 1 10 6.8a3.15 3.15 0 0 1 5.5 2.1c0 4-5.5 7.2-5.5 7.2Z"></path></svg>';
  var ICON_TRASH = '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.6 6h10.8"></path><path d="M8 6V4.4h4V6"></path><path d="M6.2 6l.55 9.4h6.5L13.8 6"></path><path d="M8.4 8.6v4.2M11.6 8.6v4.2"></path></svg>';
  var ICON_ARROW = '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4.2" y1="10" x2="15.4" y2="10"></line><path d="M11.2 5.8L15.6 10L11.2 14.2"></path></svg>';
  var ICON_CLOSE = '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5.2" y1="5.2" x2="14.8" y2="14.8"></line><line x1="14.8" y1="5.2" x2="5.2" y2="14.8"></line></svg>';
  var ICON_CHEV_L = '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.2 5.4L7.6 10L12.2 14.6"></path></svg>';
  var ICON_CHEV_R = '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.8 5.4L12.4 10L7.8 14.6"></path></svg>';

  var activeCleanup = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function mediaUrl(u) {
    var s = String(u || '').trim();
    if (!s) return '';
    if (/^(https?:|data:|\/\/)/i.test(s)) return s;
    if (s.indexOf('/samples/') === 0 || s.indexOf('/fonts/') === 0 || s.indexOf('/brand/') === 0) return '/themes/blackh/assets' + s;
    if (s.indexOf('samples/') === 0) return '/themes/blackh/assets/' + s;
    return s;
  }
  function normalizeImages(images) {
    var out = [];
    if (Array.isArray(images)) {
      images.forEach(function (u) {
        var url = mediaUrl(typeof u === 'string' ? u : (u && u.url));
        if (url) out.push(url);
      });
    }
    return out;
  }
  function parseFields(post) {
    var fields = {};
    try {
      if (post && typeof post.fields === 'string' && post.fields.trim()) fields = JSON.parse(post.fields) || {};
      else if (post && post.fields && typeof post.fields === 'object') fields = post.fields;
    } catch (_) { fields = {}; }
    if (post && post.theme_fields && typeof post.theme_fields === 'object') fields = Object.assign({}, fields, post.theme_fields);
    return fields;
  }
  function shortTime(raw) {
    var m = String(raw || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    if (!m) return String(raw || '').slice(0, 16);
    var nowYear = String(new Date().getFullYear());
    var datePart = m[1] === nowYear ? m[2] + '.' + m[3] : m[1] + '.' + m[2] + '.' + m[3];
    return datePart + ' ' + m[4] + ':' + m[5];
  }
  function fullDate(raw) {
    var m = String(raw || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[1] + '.' + m[2] + '.' + m[3] : '';
  }
  function nowString() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function momentText(m) {
    if (!m) return '';
    return String(m.content || m.excerpt || m.note || (m.kind === 'post' ? m.title : '') || '').trim();
  }
  function safeReadStorage(key) {
    try { return window.localStorage.getItem(key); } catch (_) { return null; }
  }
  function safeWriteStorage(key, value) {
    try { window.localStorage.setItem(key, value); } catch (_) {}
  }
  function readLiked() {
    try {
      var arr = JSON.parse(safeReadStorage(LS_LIKED) || '[]');
      var map = {};
      if (Array.isArray(arr)) arr.forEach(function (id) { map[String(id)] = true; });
      return map;
    } catch (_) { return {}; }
  }

  function normalizeItem(raw) {
    var m = Object.assign({}, raw || {});
    m.kind = m.kind === 'post' ? 'post' : 'moment';
    m.id = m.id == null ? '' : String(m.id);
    m.images = normalizeImages(m.images);
    m.likes = Number(m.likes || 0);
    m.comment_count = Number(m.comment_count || 0);
    m.created_at = String(m.created_at || m.published_at || m.updated_at || '');
    return m;
  }

  async function fetchFallbackItems() {
    var out = [];
    try {
      var res = await fetch('/api/v1/moments?pageSize=' + MOMENTS_PAGE_SIZE, { credentials: 'same-origin' });
      var body = await res.json();
      if (body && body.code === 0 && body.data && Array.isArray(body.data.items)) {
        body.data.items.forEach(function (m) { out.push(normalizeItem(m)); });
      }
    } catch (_) {}
    try {
      var res2 = await fetch('/api/v1/posts?pageSize=200&full=1', { credentials: 'same-origin' });
      var body2 = await res2.json();
      var posts = (body2 && body2.data && Array.isArray(body2.data.items)) ? body2.data.items : [];
      posts.forEach(function (p) {
        var f = parseFields(p);
        var rawType = String(f.contentType || f.xContentType || '').trim().toLowerCase();
        var cat = String(p.category_slug || '').toLowerCase();
        var customMomentSlug = String(SCOPE_THEME.momentsCategorySlug || '').trim().toLowerCase();
        if (!(rawType === 'moment' || (rawType === '' && (cat === 'moments' || cat === 'moment' || (customMomentSlug && cat === customMomentSlug))))) return;
        var cover = p.cover_image || f.cover || f.xGalleryCover || f.videoPoster || '';
        out.push(normalizeItem({
          id: p.id,
          kind: 'post',
          title: p.title || '',
          permalink: p.route || p.url || p.permalink || '#',
          content: p.excerpt || f.note || '',
          images: cover ? [cover] : [],
          location: '',
          mood: f.mediaMeta || '',
          author: p.author_nickname || '',
          author_avatar: p.author_avatar || null,
          likes: p.likes || 0,
          comment_count: p.comment_count || 0,
          created_at: p.published_at || p.created_at || ''
        }));
      });
    } catch (_) {}
    out.sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); });
    return out;
  }

  function mount() {
    if (typeof activeCleanup === 'function') {
      try { activeCleanup(); } catch (_) {}
      activeCleanup = null;
    }
    var host = document.querySelector('[data-bh-moments-page]');
    if (!host) return function () {};

    var scope = (window.__LILL_SSR__ && window.__LILL_SSR__.scope) || {};
    var theme = scope.theme || {};
    var feed = host.querySelector('[data-mo-masonry]');
    var paperEl = host.querySelector('[data-mo-paper]');
    var machineEl = host.querySelector('[data-mo-machine]');
    var keysEl = host.querySelector('[data-mo-keys]');
    var totalEl = host.querySelector('[data-mo-total]');

    var ac = new AbortController();
    var reduceMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

    var alive = true;
    var items = [];
    var me = null;
    var likedMap = readLiked();
    var currentCols = 0;
    var quoteCandidates = [];
    var lastQuoteId = null;
    var typingTimer = 0;
    var quoteTimer = 0;
    var keyTimer = 0;
    var readyTimer = 0;
    var statusTimer = 0;
    var resizeRaf = 0;
    var pendingImages = [];
    var posting = false;
    var lightbox = null;
    var lightboxState = { open: false, images: [], index: 0, lastFocus: null, token: 0 };

    function pageTextForQuote(m) {
      if (!m) return '';
      var text = String(m.content || '').trim();
      if (!text) text = String(m.title || '').trim();
      if (!text) text = String(m.excerpt || m.note || '').trim();
      return text;
    }

    /* ---------------- 打字机按键 ---------------- */
    if (keysEl) {
      var keyRows = ['1234567', 'QWERTYU', 'ASDFGHJ', 'ZXCVBNM'];
      var keyIndex = 0;
      var keysHtml = '';
      for (var kr = 0; kr < keyRows.length; kr++) {
        var row = keyRows[kr];
        keysHtml += '<div class="mo-krow">';
        for (var kc = 0; kc < row.length; kc++) {
          keysHtml += '<span class="mo-key" style="--k:' + keyIndex + '">' + row.charAt(kc) + '</span>';
          keyIndex++;
        }
        keysHtml += '</div>';
      }
      keysEl.innerHTML = keysHtml;
    }
    function bumpKeys() {
      if (!machineEl || reduceMotion.matches) return;
      machineEl.classList.remove('is-typing');
      void machineEl.offsetWidth;
      machineEl.classList.add('is-typing');
      clearTimeout(keyTimer);
      keyTimer = setTimeout(function () { if (machineEl) machineEl.classList.remove('is-typing'); }, 240);
    }

    /* ---------------- 认证与请求 ---------------- */
    function authHeaders(extra) {
      var headers = extra || {};
      var token = safeReadStorage(LS_TOKEN);
      if (token) headers.Authorization = 'Bearer ' + token;
      var csrf = safeReadStorage(LS_CSRF) || '';
      if (csrf) headers['X-CSRF-Token'] = csrf;
      return headers;
    }
    async function apiRequest(path, options) {
      options = options || {};
      var headers = authHeaders(options.headers || {});
      if (options.body !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
      var res = await fetch(path, {
        method: options.method || 'GET',
        headers: headers,
        body: options.body,
        credentials: 'same-origin'
      });
      var data = null;
      try { data = await res.json(); } catch (_) {}
      if (res.status === 401) {
        try {
          window.localStorage.removeItem(LS_TOKEN);
          window.localStorage.removeItem(LS_CSRF);
        } catch (_) {}
      }
      if (!res.ok || !data || data.code !== 0) {
        throw new Error((data && (data.message || data.error)) || ('请求失败（HTTP ' + res.status + '）'));
      }
      return data.data;
    }
    async function loadMe() {
      var token = safeReadStorage(LS_TOKEN);
      if (!token) return null;
      try {
        var res = await fetch('/api/v1/auth/me', {
          headers: authHeaders({}),
          credentials: 'same-origin'
        });
        if (!res.ok) {
          if (res.status === 401) {
            try {
              window.localStorage.removeItem(LS_TOKEN);
              window.localStorage.removeItem(LS_CSRF);
            } catch (_) {}
          }
          return null;
        }
        var body = await res.json();
        var user = body && body.code === 0 ? (body.data && (body.data.user || body.data)) : null;
        if (!user) return null;
        var role = user.role || '';
        if (['admin', 'editor', 'author'].indexOf(role) < 0) return null;
        return { id: user.id || '', role: role, username: user.nickname || user.username || '' };
      } catch (_) {
        return null;
      }
    }

    /* ---------------- 左栏：随机动态纸张（未登录） ---------------- */
    function clearTyping() {
      if (typingTimer) {
        clearInterval(typingTimer);
        typingTimer = 0;
      }
    }
    function stopQuoteLoop() {
      clearTyping();
      if (quoteTimer) {
        clearInterval(quoteTimer);
        quoteTimer = 0;
      }
    }
    function pickQuote() {
      if (!quoteCandidates.length) return null;
      if (quoteCandidates.length === 1) return quoteCandidates[0];
      var idx = Math.floor(Math.random() * quoteCandidates.length);
      if (String(quoteCandidates[idx].id) === String(lastQuoteId)) idx = (idx + 1) % quoteCandidates.length;
      lastQuoteId = quoteCandidates[idx].id;
      return quoteCandidates[idx];
    }
    function showQuote() {
      if (!paperEl || !alive) return;
      var item = pickQuote();
      if (!item) {
        paperEl.innerHTML = '<div class="mo-note"><p class="mo-note__text"><span data-mo-typed></span><span class="mo-caret" aria-hidden="true"></span></p></div>';
        return;
      }
      var text = pageTextForQuote(item);
      if (!paperEl.querySelector('.mo-note')) {
        paperEl.innerHTML =
          '<div class="mo-note" data-mo-note>' +
            '<p class="mo-note__text" data-mo-note-text><span data-mo-typed></span><span class="mo-caret" aria-hidden="true"></span></p>' +
            '<footer class="mo-note__foot"><time data-mo-note-date></time></footer>' +
          '</div>';
      }
      var typedEl = paperEl.querySelector('[data-mo-typed]');
      var dateEl = paperEl.querySelector('[data-mo-note-date]');
      if (dateEl) dateEl.textContent = fullDate(item.created_at);
      clearTyping();
      paperEl.scrollTop = 0;
      if (reduceMotion.matches || !text) {
        if (typedEl) typedEl.textContent = text;
        return;
      }
      if (typedEl) typedEl.textContent = '';
      var pos = 0;
      var len = text.length;
      var chunk = Math.max(1, Math.ceil(len / 42));
      bumpKeys();
      typingTimer = setInterval(function () {
        if (!alive || !typedEl) { clearTyping(); return; }
        pos = Math.min(len, pos + chunk);
        typedEl.textContent = text.slice(0, pos);
        if (pos % (chunk * 4) < chunk && pos < len) bumpKeys();
        if (pos >= len) clearTyping();
      }, 18);
    }
    function renderQuoteMode() {
      stopQuoteLoop();
      quoteCandidates = items.filter(function (m) { return !!pageTextForQuote(m); });
      showQuote();
      if (quoteCandidates.length > 1 && !reduceMotion.matches) {
        quoteTimer = setInterval(function () {
          if (document.hidden || !alive) return;
          showQuote();
        }, QUOTE_INTERVAL_MS);
      }
    }

    /* ---------------- 左栏：前台发布（已登录） ---------------- */
    function fileToBase64(file) {
      return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onload = function () { resolve(String(reader.result || '')); };
        reader.onerror = function () { reject(new Error('读取图片失败')); };
        reader.readAsDataURL(file);
      });
    }
    function clearPendingImages() {
      pendingImages.forEach(function (p) { try { URL.revokeObjectURL(p.url); } catch (_) {} });
      pendingImages = [];
    }
    function renderPreviews(form) {
      var wrap = form && form.querySelector('[data-mo-previews]');
      if (!wrap) return;
      if (!pendingImages.length) {
        wrap.hidden = true;
        wrap.innerHTML = '';
        return;
      }
      wrap.hidden = false;
      wrap.innerHTML = pendingImages.map(function (p, i) {
        return '<span class="mo-preview"><img src="' + esc(p.url) + '" alt=""><button type="button" data-mo-remove="' + i + '" aria-label="移除图片">×</button></span>';
      }).join('');
    }
    function setStatus(form, text, tone) {
      var status = form && form.querySelector('[data-mo-status]');
      if (!status) return;
      status.className = 'mo-status' + (tone ? ' is-' + tone : '');
      status.textContent = text || '';
    }
    function bindComposer(form) {
      var input = form.querySelector('[data-mo-input]');
      var fileInput = form.querySelector('[data-mo-file]');
      var previews = form.querySelector('[data-mo-previews]');
      if (input) {
        input.addEventListener('input', function () { bumpKeys(); }, { signal: ac.signal });
        input.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            if (typeof form.requestSubmit === 'function') form.requestSubmit();
          }
        }, { signal: ac.signal });
      }
      form.querySelectorAll('.mo-meta-input').forEach(function (inp) {
        inp.addEventListener('input', function () { bumpKeys(); }, { signal: ac.signal });
      });
      if (fileInput) {
        fileInput.addEventListener('change', function () {
          var files = Array.prototype.slice.call(fileInput.files || []);
          fileInput.value = '';
          if (!files.length) return;
          for (var i = 0; i < files.length; i++) {
            if (pendingImages.length >= MAX_IMAGES) {
              setStatus(form, '最多 ' + MAX_IMAGES + ' 张图片', 'error');
              break;
            }
            var file = files[i];
            if (!file.type || file.type.indexOf('image/') !== 0) {
              setStatus(form, '只能添加图片', 'error');
              continue;
            }
            if (file.size > MAX_FILE) {
              setStatus(form, '单张图片不要超过 8MB', 'error');
              continue;
            }
            pendingImages.push({ file: file, url: URL.createObjectURL(file) });
          }
          renderPreviews(form);
          bumpKeys();
        }, { signal: ac.signal });
      }
      if (previews) {
        previews.addEventListener('click', function (e) {
          var btn = e.target && e.target.closest ? e.target.closest('[data-mo-remove]') : null;
          if (!btn) return;
          e.preventDefault();
          var idx = Number(btn.getAttribute('data-mo-remove'));
          if (isNaN(idx) || !pendingImages[idx]) return;
          try { URL.revokeObjectURL(pendingImages[idx].url); } catch (_) {}
          pendingImages.splice(idx, 1);
          renderPreviews(form);
        }, { signal: ac.signal });
      }
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        if (posting) return;
        var contentInput = form.querySelector('[data-mo-input]');
        var content = contentInput ? contentInput.value.trim() : '';
        var status = form.querySelector('[data-mo-status]');
        if (!content) {
          setStatus(form, '写点什么再发布', 'error');
          if (contentInput) contentInput.focus();
          return;
        }
        posting = true;
        var btn = form.querySelector('[data-mo-submit]');
        if (btn) btn.disabled = true;
        setStatus(form, pendingImages.length ? '上传图片…' : '发布中…', '');
        try {
          var images = [];
          for (var i = 0; i < pendingImages.length; i++) {
            var file = pendingImages[i].file;
            var data = await fileToBase64(file);
            var media = await apiRequest('/api/v1/admin/media/upload', {
              method: 'POST',
              body: JSON.stringify({ name: file.name, mime: file.type || 'application/octet-stream', data: data })
            });
            if (media && media.url) images.push(media.url);
          }
          var locInput = form.querySelector('[data-mo-loc]');
          var moodInput = form.querySelector('[data-mo-mood]');
          var created = await apiRequest('/api/v1/moments', {
            method: 'POST',
            body: JSON.stringify({
              content: content,
              images: images,
              location: locInput ? locInput.value.trim() : '',
              mood: moodInput ? moodInput.value.trim() : ''
            })
          });
          if (!alive) return;
          var item = normalizeItem(Object.assign({
            kind: 'moment',
            id: created && created.id,
            content: content,
            images: images,
            location: locInput ? locInput.value.trim() : '',
            mood: moodInput ? moodInput.value.trim() : '',
            likes: 0,
            comment_count: 0,
            author: (created && created.author) || (me && me.username) || theme.authorName || '',
            author_id: (created && created.author_id) || (me && me.id) || '',
            created_at: (created && created.created_at) || nowString()
          }, created || {}));
          if (contentInput) contentInput.value = '';
          if (locInput) locInput.value = '';
          if (moodInput) moodInput.value = '';
          clearPendingImages();
          renderPreviews(form);
          appendMoment(item, true);
          setStatus(form, '已发布', 'ok');
          clearTimeout(statusTimer);
          statusTimer = setTimeout(function () {
            if (status && status.textContent === '已发布') setStatus(form, '', '');
          }, 2000);
          if (contentInput) contentInput.focus({ preventScroll: true });
        } catch (err) {
          if (alive) setStatus(form, (err && err.message) || '发布失败', 'error');
        } finally {
          posting = false;
          if (btn && alive) btn.disabled = false;
        }
      }, { signal: ac.signal });
    }
    function renderComposer() {
      if (!paperEl) return;
      stopQuoteLoop();
      clearPendingImages();
      paperEl.innerHTML =
        '<form class="mo-compose" data-mo-compose novalidate>' +
          '<textarea class="mo-input" data-mo-input maxlength="2000" placeholder="写点什么…" aria-label="说说内容"></textarea>' +
          '<div class="mo-previews" data-mo-previews hidden></div>' +
          '<div class="mo-compose__meta">' +
            '<input class="mo-meta-input" data-mo-loc maxlength="80" placeholder="地点" aria-label="地点">' +
            '<input class="mo-meta-input" data-mo-mood maxlength="40" placeholder="心情" aria-label="心情">' +
          '</div>' +
          '<div class="mo-compose__bar">' +
            '<label class="mo-photo-btn" title="添加图片" aria-label="添加图片">' + ICON_IMAGE + '<input type="file" accept="image/*" multiple data-mo-file></label>' +
            '<span class="mo-status" data-mo-status role="status"></span>' +
            '<button type="submit" class="mo-submit" data-mo-submit>发布</button>' +
          '</div>' +
        '</form>';
      bindComposer(paperEl.querySelector('[data-mo-compose]'));
    }

    /* ---------------- 右栏：卡片渲染与瀑布流 ---------------- */
    function avatarFor(item) {
      return mediaUrl(item && item.author_avatar) || mediaUrl(theme.authorAvatar) || FALLBACK_AVATAR;
    }
    function authorFor(item) {
      return (item && item.author) || theme.authorName || '薄荷';
    }
    function renderMedia(images) {
      if (!images || !images.length) return '';
      var shown = images.length > 4 ? images.slice(0, 4) : images;
      var kind = shown.length > 4 ? 4 : shown.length;
      var cells = shown.map(function (url, i) {
        var more = images.length > 4 && i === 3 ? '<span class="mo-media__more">+' + (images.length - 4) + '</span>' : '';
        return '<button type="button" class="mo-media__cell" data-mo-img="' + i + '" aria-label="查看图片 ' + (i + 1) + '">' +
          '<img src="' + esc(url) + '" alt="" loading="lazy" decoding="async" draggable="false">' + more + '</button>';
      }).join('');
      return '<div class="mo-card__media mo-media mo-media--n' + kind + '" data-mo-media>' + cells + '</div>';
    }
    function canDelete(item) {
      if (!me || !item || item.kind === 'post') return false;
      return ['admin', 'editor'].indexOf(me.role) >= 0 || String(item.author_id || '') === String(me.id || '');
    }
    function cardHtml(item, index) {
      var isPost = item.kind === 'post';
      var text = momentText(item);
      var detailHref = !isPost && item.id ? '/moments/' + encodeURIComponent(item.id) : '';
      var titleHtml = isPost && item.title ? '<h2 class="mo-card__title"><a href="' + esc(item.permalink || '#') + '">' + esc(item.title) + '</a></h2>' : '';
      var bodyHtml = text ? (detailHref ? '<a class="mo-card__body mo-card__body--link" href="' + esc(detailHref) + '">' + esc(text).replace(/\n/g, '<br>') + '</a>' : '<div class="mo-card__body">' + esc(text).replace(/\n/g, '<br>') + '</div>') : '';
      var place = [item.location, item.mood].filter(Boolean).join(' · ');
      var liked = !!likedMap[String(item.id)];
      var likeBtn = '';
      if (!isPost && item.id) {
        likeBtn = '<button type="button" class="mo-like' + (liked ? ' is-liked' : '') + '" data-mo-like="' + esc(item.id) + '" aria-pressed="' + (liked ? 'true' : 'false') + '" aria-label="喜欢">' + ICON_HEART + '<span data-mo-like-n>' + item.likes + '</span></button>';
      }
      var delBtn = canDelete(item) ? '<button type="button" class="mo-del" data-mo-del="' + esc(item.id) + '" aria-label="删除这条说说" title="删除">' + ICON_TRASH + '</button>' : '';
      var readHref = isPost ? (item.permalink || '') : detailHref;
      var readLabel = isPost ? '阅读全文' : '查看这条说说';
      var readLink = readHref ? '<a class="mo-card__read" href="' + esc(readHref) + '" aria-label="' + readLabel + '" title="' + readLabel + '">' + ICON_ARROW + '</a>' : '';
      return '<article class="mo-card" data-mo-card data-id="' + esc(item.id) + '" data-kind="' + (isPost ? 'post' : 'moment') + '" data-author-id="' + esc(item.author_id || '') + '" style="--i:' + Math.min(index, 11) + '">' +
        '<header class="mo-card__head">' +
          '<img class="mo-card__avatar" src="' + esc(avatarFor(item)) + '" alt="" width="24" height="24" loading="lazy">' +
          '<span class="mo-card__author">' + esc(authorFor(item)) + '</span>' +
          (place ? '<span class="mo-card__place" title="' + esc(place) + '">' + esc(place) + '</span>' : '') +
        '</header>' +
        titleHtml +
        bodyHtml +
        renderMedia(item.images) +
        '<footer class="mo-card__foot">' + likeBtn + '<span class="mo-card__foot-right">' +
          '<time class="mo-card__time">' + esc(fullDate(item.created_at) || shortTime(item.created_at)) + '</time>' +
          delBtn + readLink + '</span></footer>' +
      '</article>';
    }
    function createCardElement(item, index, isNew) {
      var wrap = document.createElement('div');
      wrap.innerHTML = cardHtml(item, index).trim();
      var el = wrap.firstElementChild;
      if (el && isNew) el.classList.add('mo-card--new');
      return el;
    }
    function updateCount() {
      if (totalEl) totalEl.textContent = String(items.length);
    }
    function columnCountFor(width) {
      if (width >= 940) return 3;
      if (width >= 620) return 2;
      return 1;
    }
    function currentColumnCount() {
      var w = feed ? feed.clientWidth : 0;
      if (!w) w = host.clientWidth || window.innerWidth;
      return columnCountFor(w);
    }
    function distribute(cards, cols) {
      if (!feed) return;
      feed.innerHTML = '';
      var colsEl = [];
      for (var i = 0; i < cols; i++) {
        var col = document.createElement('div');
        col.className = 'mo-col';
        feed.appendChild(col);
        colsEl.push(col);
      }
      var heights = new Array(cols);
      for (var h = 0; h < cols; h++) heights[h] = 0;
      var gap = parseFloat(window.getComputedStyle(feed).columnGap || window.getComputedStyle(feed).gap || '22') || 22;
      cards.forEach(function (card) {
        var target = 0;
        for (var c = 1; c < cols; c++) {
          if (heights[c] < heights[target] - 1) target = c;
        }
        colsEl[target].appendChild(card);
        heights[target] += (card.offsetHeight || 220) + gap;
      });
      currentCols = cols;
    }
    function orderedCards() {
      var map = {};
      if (!feed) return [];
      Array.prototype.forEach.call(feed.querySelectorAll('[data-mo-card]'), function (c) {
        map[c.getAttribute('data-id')] = c;
      });
      var list = [];
      items.forEach(function (it) {
        var c = map[String(it.id)];
        if (c) list.push(c);
      });
      return list;
    }
    function renderFeed() {
      if (!feed) return;
      clearTimeout(readyTimer);
      feed.classList.remove('is-ready');
      if (!items.length) {
        feed.innerHTML = '<p class="mo-empty">还没有说说</p>';
        currentCols = 0;
        return;
      }
      var cards = items.map(function (it, idx) { return createCardElement(it, idx, false); });
      distribute(cards, currentColumnCount());
      readyTimer = setTimeout(function () {
        if (feed && alive) feed.classList.add('is-ready');
      }, 900);
    }
    function reflowFeed(force) {
      if (!feed) return;
      var cards = orderedCards();
      if (!cards.length) {
        if (!items.length) feed.innerHTML = '<p class="mo-empty">还没有说说</p>';
        return;
      }
      var cols = currentColumnCount();
      if (!force && cols === currentCols) return;
      feed.classList.add('is-ready');
      distribute(cards, cols);
    }
    function appendMoment(item, animate) {
      items.unshift(item);
      updateCount();
      if (!feed) return;
      if (feed.querySelector('.mo-empty') || !feed.querySelector('.mo-col')) {
        renderFeed();
        return;
      }
      var el = createCardElement(item, 0, !!animate);
      var col = feed.querySelector('.mo-col');
      col.insertBefore(el, col.firstChild);
      if (!animate) el.classList.remove('mo-card--new');
    }
    function removeMoment(id) {
      items = items.filter(function (it) { return String(it.id) !== String(id); });
      updateCount();
      if (!feed) return;
      var card = Array.prototype.slice.call(feed.querySelectorAll('[data-mo-card]')).filter(function (c) {
        return c.getAttribute('data-id') === String(id);
      })[0];
      if (card) card.remove();
      if (!items.length) {
        renderFeed();
        return;
      }
      reflowFeed(true);
    }
    function updateLikeState(id, liked, count) {
      var item = items.filter(function (it) { return String(it.id) === String(id); })[0];
      if (item) item.likes = count;
      if (liked) likedMap[String(id)] = true;
      else delete likedMap[String(id)];
      safeWriteStorage(LS_LIKED, JSON.stringify(Object.keys(likedMap)));
    }
    async function toggleLike(btn) {
      var id = btn.getAttribute('data-mo-like');
      if (!id || btn.dataset.busy) return;
      btn.dataset.busy = '1';
      var wasLiked = btn.classList.contains('is-liked');
      var countEl = btn.querySelector('[data-mo-like-n]');
      var item = items.filter(function (it) { return String(it.id) === String(id); })[0];
      var prev = Number(item ? item.likes : (countEl ? countEl.textContent : 0)) || 0;
      var nextLiked = !wasLiked;
      var nextCount = Math.max(0, prev + (nextLiked ? 1 : -1));
      btn.classList.toggle('is-liked', nextLiked);
      btn.setAttribute('aria-pressed', nextLiked ? 'true' : 'false');
      if (countEl) countEl.textContent = String(nextCount);
      try {
        var res = await apiRequest('/api/v1/moments/' + encodeURIComponent(id) + '/like', {
          method: 'POST',
          body: JSON.stringify({ action: nextLiked ? 'like' : 'unlike' })
        });
        var finalCount = res && typeof res.likes === 'number' ? res.likes : nextCount;
        if (countEl) countEl.textContent = String(finalCount);
        updateLikeState(id, nextLiked, finalCount);
      } catch (_) {
        btn.classList.toggle('is-liked', wasLiked);
        btn.setAttribute('aria-pressed', wasLiked ? 'true' : 'false');
        if (countEl) countEl.textContent = String(prev);
      } finally {
        delete btn.dataset.busy;
      }
    }
    async function deleteMoment(id, btn) {
      if (!id || btn.dataset.busy) return;
      if (!window.confirm('删除这条说说？')) return;
      btn.dataset.busy = '1';
      try {
        await apiRequest('/api/v1/moments/' + encodeURIComponent(id), { method: 'DELETE' });
        if (alive) removeMoment(id);
      } catch (err) {
        btn.dataset.busy = '';
        window.alert((err && err.message) || '删除失败');
      }
    }

    /* ---------------- 图片灯箱 ---------------- */
    function ensureLightbox() {
      if (lightbox) return lightbox;
      lightbox = document.createElement('div');
      lightbox.className = 'mo-lb';
      lightbox.hidden = true;
      lightbox.setAttribute('role', 'dialog');
      lightbox.setAttribute('aria-modal', 'true');
      lightbox.setAttribute('aria-label', '查看图片');
      lightbox.innerHTML =
        '<div class="mo-lb__bar">' +
          '<span class="mo-lb__count" data-mo-lb-count></span>' +
          '<button type="button" class="mo-lb__btn" data-mo-lb-close aria-label="关闭图片">' + ICON_CLOSE + '</button>' +
        '</div>' +
        '<button type="button" class="mo-lb__nav mo-lb__nav--prev" data-mo-lb-prev aria-label="上一张">' + ICON_CHEV_L + '</button>' +
        '<img class="mo-lb__img" data-mo-lb-img src="" alt="" draggable="false">' +
        '<button type="button" class="mo-lb__nav mo-lb__nav--next" data-mo-lb-next aria-label="下一张">' + ICON_CHEV_R + '</button>';
      host.appendChild(lightbox);
      lightbox.addEventListener('click', function (e) {
        if (e.target === lightbox) closeLightbox();
      }, { signal: ac.signal });
      lightbox.querySelector('[data-mo-lb-close]').addEventListener('click', closeLightbox, { signal: ac.signal });
      lightbox.querySelector('[data-mo-lb-prev]').addEventListener('click', function () { stepLightbox(-1); }, { signal: ac.signal });
      lightbox.querySelector('[data-mo-lb-next]').addEventListener('click', function () { stepLightbox(1); }, { signal: ac.signal });
      return lightbox;
    }
    function syncLightbox(animate, dir) {
      if (!lightbox) return;
      var st = lightboxState;
      var total = st.images.length;
      var img = lightbox.querySelector('[data-mo-lb-img]');
      var count = lightbox.querySelector('[data-mo-lb-count]');
      var prev = lightbox.querySelector('[data-mo-lb-prev]');
      var next = lightbox.querySelector('[data-mo-lb-next]');
      if (count) count.textContent = pad2(st.index + 1) + ' / ' + pad2(total);
      if (prev) {
        prev.hidden = total < 2;
        prev.disabled = st.index <= 0;
      }
      if (next) {
        next.hidden = total < 2;
        next.disabled = st.index >= total - 1;
      }
      var url = st.images[st.index];
      if (img && img.getAttribute('src') !== url) {
        var token = ++st.token;
        var pre = new Image();
        pre.src = url;
        var ready = pre.decode ? pre.decode().catch(function () {}) : Promise.resolve();
        ready.then(function () {
          if (!lightboxState.open || token !== lightboxState.token) return;
          img.setAttribute('src', url);
          if (animate && !reduceMotion.matches && typeof img.animate === 'function') {
            var x = dir > 0 ? '28px' : dir < 0 ? '-28px' : '0px';
            img.animate(
              [{ opacity: 0, transform: 'translate3d(' + x + ',0,0)' }, { opacity: 1, transform: 'none' }],
              { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
            );
          }
        });
      }
    }
    function openLightbox(item, index, trigger) {
      var images = normalizeImages(item && item.images);
      if (!images.length) return;
      var lb = ensureLightbox();
      lightboxState.open = true;
      lightboxState.images = images;
      lightboxState.index = Math.max(0, Math.min(images.length - 1, index || 0));
      lightboxState.lastFocus = trigger || document.activeElement;
      lightboxState.token = 0;
      var img = lb.querySelector('[data-mo-lb-img]');
      if (img) {
        img.setAttribute('src', images[lightboxState.index]);
        img.setAttribute('alt', '');
      }
      syncLightbox(false, 0);
      lb.hidden = false;
      document.documentElement.classList.add('mo-modal-open');
      requestAnimationFrame(function () {
        if (lightboxState.open && lightbox) lightbox.classList.add('is-open');
      });
      var close = lb.querySelector('[data-mo-lb-close]');
      if (close) close.focus({ preventScroll: true });
    }
    function closeLightbox() {
      if (!lightbox || !lightboxState.open) return;
      lightboxState.open = false;
      lightboxState.token++;
      lightbox.classList.remove('is-open');
      document.documentElement.classList.remove('mo-modal-open');
      var lb = lightbox;
      setTimeout(function () {
        if (lb && !lightboxState.open) lb.hidden = true;
      }, reduceMotion.matches ? 0 : 200);
      if (lightboxState.lastFocus && typeof lightboxState.lastFocus.focus === 'function') {
        lightboxState.lastFocus.focus({ preventScroll: true });
      }
      lightboxState.lastFocus = null;
    }
    function stepLightbox(delta) {
      if (!lightboxState.open) return;
      var next = lightboxState.index + delta;
      if (next < 0 || next >= lightboxState.images.length) return;
      lightboxState.index = next;
      syncLightbox(true, delta);
    }
    function trapLightboxFocus(e) {
      if (!lightbox) return;
      var buttons = Array.prototype.slice.call(lightbox.querySelectorAll('button')).filter(function (b) {
        return !b.hidden && !b.disabled;
      });
      if (!buttons.length) return;
      var pos = buttons.indexOf(document.activeElement);
      e.preventDefault();
      var next;
      if (e.shiftKey) next = pos <= 0 ? buttons.length - 1 : pos - 1;
      else next = pos < 0 || pos >= buttons.length - 1 ? 0 : pos + 1;
      buttons[next].focus({ preventScroll: true });
    }

    /* ---------------- 事件绑定 ---------------- */
    if (feed) {
      feed.addEventListener('click', function (e) {
        var t = e.target;
        if (!t || !t.closest) return;
        var likeBtn = t.closest('[data-mo-like]');
        if (likeBtn) {
          e.preventDefault();
          toggleLike(likeBtn);
          return;
        }
        var delBtn = t.closest('[data-mo-del]');
        if (delBtn) {
          e.preventDefault();
          deleteMoment(delBtn.getAttribute('data-mo-del'), delBtn);
          return;
        }
        var imgBtn = t.closest('[data-mo-img]');
        if (imgBtn) {
          var card = imgBtn.closest('[data-mo-card]');
          var id = card && card.getAttribute('data-id');
          var item = items.filter(function (it) { return String(it.id) === String(id); })[0];
          if (item) {
            e.preventDefault();
            var idx = Number(imgBtn.getAttribute('data-mo-img')) || 0;
            openLightbox(item, idx, imgBtn);
          }
        }
      }, { signal: ac.signal });
    }

    document.addEventListener('keydown', function (e) {
      if (!lightboxState.open) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        closeLightbox();
        return;
      }
      if (e.key === 'Tab') {
        trapLightboxFocus(e);
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepLightbox(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepLightbox(1);
      }
    }, { signal: ac.signal });

    window.addEventListener('resize', function () {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(function () {
        resizeRaf = 0;
        if (alive) reflowFeed(false);
      });
    }, { signal: ac.signal, passive: true });

    /* ---------------- 启动 ---------------- */
    async function start() {
      Array.prototype.forEach.call(document.querySelectorAll('#lill-moment-fab, #lill-moment-login, #lill-moment-modal'), function (el) {
        if (el.parentNode) el.parentNode.removeChild(el);
      });
      var raw = scope.moments;
      if (Array.isArray(raw)) {
        items = raw.map(normalizeItem).sort(function (a, b) {
          return String(b.created_at || '').localeCompare(String(a.created_at || ''));
        });
      } else {
        items = await fetchFallbackItems();
      }
      if (!alive) return;
      updateCount();
      renderFeed();
      var token = safeReadStorage(LS_TOKEN);
      if (token) {
        var user = await loadMe();
        if (!alive) return;
        me = user;
      }
      if (me) renderComposer();
      else renderQuoteMode();
    }
    start();

    function cleanup() {
      if (!alive) return;
      alive = false;
      try { ac.abort(); } catch (_) {}
      stopQuoteLoop();
      clearTimeout(keyTimer);
      clearTimeout(readyTimer);
      clearTimeout(statusTimer);
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      clearPendingImages();
      closeLightbox();
      document.documentElement.classList.remove('mo-modal-open');
      if (lightbox && lightbox.parentNode) lightbox.parentNode.removeChild(lightbox);
      lightbox = null;
      if (window.BHMomentsPage && window.BHMomentsPage._cleanup === cleanup) {
        window.BHMomentsPage._cleanup = null;
        window.__BH_MOMENTS = null;
      }
    }
    activeCleanup = cleanup;
    window.BHMomentsPage._cleanup = cleanup;

    window.__BH_MOMENTS = {
      version: VERSION,
      mode: function () { return me ? 'composer' : 'quote'; },
      items: function () { return items.slice(); },
      openLightbox: openLightbox,
      cleanup: cleanup
    };

    return cleanup;
  }

  window.BHMomentsPage = { mount: mount, version: VERSION, _cleanup: null };
})();
