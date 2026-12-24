/* ==========================================================================
   blackH · 单条说说 v1.0.0
   单条纸张 + 留言（纸张留言条）+ 图片灯箱 + 喜欢 + 删除
   ========================================================================== */
(function () {
  'use strict';

  var FALLBACK_AVATAR = '/themes/blackh/assets/samples/lead-sea-steps.jpg';
  var LS_TOKEN = 'lill_token';
  var LS_CSRF = 'lill_csrf_token';
  var LS_LIKED = 'bohe-moment-likes';

  var ICON_BACK = '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 4.6 6.2 10l5.3 5.4"></path><path d="M6.6 10h8.2"></path></svg>';
  var ICON_HEART = '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 16.1s-5.5-3.2-5.5-7.2A3.15 3.15 0 0 1 10 6.8a3.15 3.15 0 0 1 5.5 2.1c0 4-5.5 7.2-5.5 7.2Z"></path></svg>';
  var ICON_TRASH = '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.6 6h10.8"></path><path d="M8 6V4.4h4V6"></path><path d="M6.2 6l.55 9.4h6.5L13.8 6"></path><path d="M8.4 8.6v4.2M11.6 8.6v4.2"></path></svg>';
  var ICON_CLOSE = '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5.2" y1="5.2" x2="14.8" y2="14.8"></line><line x1="14.8" y1="5.2" x2="5.2" y2="14.8"></line></svg>';
  var ICON_CHEV_L = '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.2 5.4L7.6 10L12.2 14.6"></path></svg>';
  var ICON_CHEV_R = '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.8 5.4L12.4 10L7.8 14.6"></path></svg>';
  var ICON_SEND = '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.4 10 16.2 4.2 12.4 16l-3-4.6L3.4 10Z"></path><path d="M9.4 11.4 16.2 4.2"></path></svg>';

  var activeCleanup = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function mediaUrl(raw) {
    var s = String(raw || '').trim();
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
  function fullDate(raw) {
    var m = String(raw || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[1] + '.' + m[2] + '.' + m[3] : '';
  }
  function shortTime(raw) {
    var m = String(raw || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    if (!m) return String(raw || '').slice(0, 16);
    return m[1] + '.' + m[2] + '.' + m[3] + ' ' + m[4] + ':' + m[5];
  }
  function safeRead(key) { try { return window.localStorage.getItem(key); } catch (_) { return null; } }
  function safeWrite(key, value) { try { window.localStorage.setItem(key, value); } catch (_) {} }
  function readLiked() {
    try {
      var arr = JSON.parse(safeRead(LS_LIKED) || '[]');
      var map = {};
      if (Array.isArray(arr)) arr.forEach(function (id) { map[String(id)] = true; });
      return map;
    } catch (_) { return {}; }
  }
  function authHeaders() {
    var headers = { 'Accept': 'application/json' };
    var token = safeRead(LS_TOKEN);
    if (token) headers['Authorization'] = 'Bearer ' + token;
    var csrf = safeRead(LS_CSRF);
    if (csrf) headers['X-CSRF-Token'] = csrf;
    return headers;
  }
  async function apiRequest(path, opts) {
    opts = opts || {};
    var headers = authHeaders();
    if (opts.body) headers['Content-Type'] = 'application/json';
    var res = await fetch(path, {
      method: opts.method || 'GET',
      credentials: 'same-origin',
      headers: headers,
      body: opts.body || undefined
    });
    var body = null;
    try { body = await res.json(); } catch (_) {}
    if (!res.ok || !body || body.code !== 0) {
      throw new Error((body && body.message) || '请求失败');
    }
    return body.data;
  }

  function mount() {
    if (typeof activeCleanup === 'function') {
      try { activeCleanup(); } catch (_) {}
      activeCleanup = null;
    }
    var host = document.querySelector('[data-bh-moment-page]');
    if (!host) return function () {};

    var scope = (window.__LILL_SSR__ && window.__LILL_SSR__.scope) || {};
    var theme = scope.theme || {};
    var ac = new AbortController();
    var alive = true;
    var likedMap = readLiked();
    var moment = scope.moment || null;
    var comments = Array.isArray(scope.momentComments) ? scope.momentComments.slice() : [];
    var me = null;
    var lightbox = null;
    var lightboxState = { open: false, images: [], index: 0, lastFocus: null };
    var keyBound = false;

    function avatarFor(item) {
      return mediaUrl(item && (item.author_avatar || item.avatar)) || mediaUrl(theme.authorAvatar) || FALLBACK_AVATAR;
    }
    function authorFor(item) {
      return (item && (item.author || item.author_name)) || theme.authorName || '薄荷';
    }
    function canDelete(item) {
      if (!me || !item) return false;
      return ['admin', 'editor'].indexOf(me.role) >= 0 || String(item.author_id || '') === String(me.id || '');
    }
    function emptyShell() {
      host.innerHTML = '<div class="md-empty"><p>这条说说不见了。</p><a class="md-back" href="/moments">' + ICON_BACK + '<span>全部说说</span></a></div>';
    }

    function photoGrid(images) {
      if (!images.length) return '';
      var count = images.length > 9 ? 9 : images.length;
      var shown = images.slice(0, count);
      var cls = count === 1 ? 'md-media--1' : count === 2 ? 'md-media--2' : count === 3 ? 'md-media--3' : count === 4 ? 'md-media--4' : 'md-media--more';
      return '<div class="md-media ' + cls + '">' + shown.map(function (url, i) {
        return '<button type="button" class="md-photo" data-md-img="' + i + '" aria-label="查看图片 ' + (i + 1) + '">' +
          '<img src="' + esc(url) + '" alt="" loading="lazy" decoding="async" draggable="false">' +
          (images.length > 9 && i === 8 ? '<span class="md-photo__more">+' + (images.length - 9) + '</span>' : '') +
          '</button>';
      }).join('') + '</div>';
    }

    function commentHtml(c) {
      var av = mediaUrl(c.avatar);
      var initial = String(authorFor(c) || '匿').trim().charAt(0) || '匿';
      return '<article class="md-comment">' +
        (av ? '<img class="md-comment__avatar" src="' + esc(av) + '" alt="" width="24" height="24" loading="lazy" decoding="async">' : '<span class="md-comment__avatar md-comment__avatar--text" aria-hidden="true">' + esc(initial) + '</span>') +
        '<div class="md-comment__main">' +
          '<header class="md-comment__head"><span class="md-comment__author">' + esc(authorFor(c)) + '</span><time class="md-comment__time">' + esc(shortTime(c.created_at)) + '</time></header>' +
          '<div class="md-comment__body">' + esc(c.content || '').replace(/\n/g, '<br>') + '</div>' +
        '</div>' +
      '</article>';
    }
    function renderComments() {
      var listEl = host.querySelector('[data-md-comments]');
      var countEl = host.querySelector('[data-md-comment-count]');
      if (countEl) countEl.textContent = String(comments.length);
      if (!listEl) return;
      listEl.innerHTML = comments.length
        ? comments.map(commentHtml).join('')
        : '<p class="md-comments__empty">还没有留言，来说点什么。</p>';
    }
    function renderCommentForm() {
      var form = host.querySelector('[data-md-comment-form]');
      if (!form) return;
      var guest = form.querySelector('[data-md-guest]');
      if (guest) guest.hidden = !!me;
      var ta = form.querySelector('textarea[name="content"]');
      if (ta) ta.placeholder = me ? '以 ' + authorFor(me) + ' 的身份留言…' : '写一条留言…';
      var submit = form.querySelector('button[type="submit"]');
      if (submit) submit.disabled = false;
    }

    function render() {
      var images = normalizeImages(moment.images);
      var place = [moment.location, moment.mood].filter(Boolean).join(' · ');
      var liked = !!likedMap[String(moment.id)];
      var canDel = canDelete(moment);
      var dateText = fullDate(moment.created_at);
      var scope = (window.__LILL_SSR__ && window.__LILL_SSR__.scope) || {};
      var commentMax = parseInt((scope.options && scope.options.comment_max_length) || '2000', 10);
      if (!isFinite(commentMax) || commentMax < 100) commentMax = 2000;
      commentMax = Math.min(5000, commentMax);
      host.innerHTML =
        '<div class="md-wrap">' +
          '<header class="md-top">' +
            '<a class="md-back" href="/moments">' + ICON_BACK + '<span>全部说说</span></a>' +
            '<div class="md-date" aria-hidden="true">' +
              '<span class="md-date__year">' + esc(String(moment.created_at || '').slice(0, 4)) + '</span>' +
              '<span class="md-date__day">' + esc(String(moment.created_at || '').slice(5, 7)) + '.' + esc(String(moment.created_at || '').slice(8, 10)) + '</span>' +
            '</div>' +
          '</header>' +
          '<article class="md-sheet" data-md-card>' +
            '<div class="md-sheet__layout">' +
              '<aside class="md-meta">' +
                '<img class="md-avatar" src="' + esc(avatarFor(moment)) + '" alt="" width="36" height="36" loading="lazy" decoding="async">' +
                '<span class="md-author">' + esc(authorFor(moment)) + '</span>' +
                (place ? '<span class="md-place" title="' + esc(place) + '">' + esc(place) + '</span>' : '') +
                '<button type="button" class="md-like' + (liked ? ' is-liked' : '') + '" data-md-like data-id="' + esc(moment.id) + '" aria-pressed="' + (liked ? 'true' : 'false') + '" aria-label="喜欢">' +
                  ICON_HEART + '<span data-md-like-n>' + (Number(moment.likes) || 0) + '</span>' +
                '</button>' +
              '</aside>' +
              '<div class="md-content">' +
                '<div class="md-body">' + esc(moment.content || '').replace(/\n/g, '<br>') + '</div>' +
                photoGrid(images) +
                '<footer class="md-sheet__foot">' +
                  '<time class="md-sheet__time">' + esc(dateText) + '</time>' +
                  (canDel ? '<button type="button" class="md-del" data-md-del aria-label="删除这条说说" title="删除">' + ICON_TRASH + '</button>' : '') +
                '</footer>' +
              '</div>' +
            '</div>' +
          '</article>' +
          '<section class="md-comments" aria-label="留言" data-md-comments-section>' +
            '<header class="md-comments__head"><h2>留言</h2><span class="md-comments__count" data-md-comment-count>' + comments.length + '</span></header>' +
            '<form class="md-comment-form" data-md-comment-form novalidate>' +
              '<div class="md-guest" data-md-guest>' +
                '<input class="md-field" type="text" name="authorName" maxlength="40" placeholder="你的昵称" autocomplete="nickname">' +
              '</div>' +
              '<textarea class="md-field md-field--area" name="content" rows="3" maxlength="' + commentMax + '" placeholder="写一条留言…"></textarea>' +
              '<div class="md-comment-form__bar">' +
                '<span class="md-comment-form__status" data-md-comment-status role="status" aria-live="polite"></span>' +
                '<button type="submit" class="md-submit">' + ICON_SEND + '<span>留言</span></button>' +
              '</div>' +
            '</form>' +
            '<div class="md-comment-list" data-md-comments></div>' +
          '</section>' +
        '</div>' +
        '<div class="mo-lb" hidden role="dialog" aria-modal="true" aria-label="查看图片">' +
          '<div class="mo-lb__bar"><span class="mo-lb__count" data-md-lb-count></span><button type="button" class="mo-lb__btn" data-md-lb-close aria-label="关闭图片">' + ICON_CLOSE + '</button></div>' +
          '<button type="button" class="mo-lb__nav mo-lb__nav--prev" data-md-lb-prev aria-label="上一张">' + ICON_CHEV_L + '</button>' +
          '<img class="mo-lb__img" data-md-lb-img src="" alt="" draggable="false">' +
          '<button type="button" class="mo-lb__nav mo-lb__nav--next" data-md-lb-next aria-label="下一张">' + ICON_CHEV_R + '</button>' +
        '</div>';
      lightbox = host.querySelector('.mo-lb');
      renderComments();
      renderCommentForm();
      bindEvents(images);
    }

    /* ---------------- 图片灯箱 ---------------- */
    function syncLightbox() {
      if (!lightbox) return;
      var st = lightboxState;
      var total = st.images.length;
      var img = lightbox.querySelector('[data-md-lb-img]');
      var count = lightbox.querySelector('[data-md-lb-count]');
      var prev = lightbox.querySelector('[data-md-lb-prev]');
      var next = lightbox.querySelector('[data-md-lb-next]');
      if (count) count.textContent = pad2(st.index + 1) + ' / ' + pad2(total);
      if (prev) { prev.hidden = total < 2; prev.disabled = st.index <= 0; }
      if (next) { next.hidden = total < 2; next.disabled = st.index >= total - 1; }
      if (img) { img.src = st.images[st.index]; img.alt = ''; }
    }
    function openLightbox(images, index, trigger) {
      if (!lightbox || !images.length) return;
      lightboxState.open = true;
      lightboxState.images = images;
      lightboxState.index = Math.max(0, Math.min(images.length - 1, index || 0));
      lightboxState.lastFocus = trigger || document.activeElement;
      syncLightbox();
      lightbox.hidden = false;
      document.documentElement.classList.add('mo-modal-open');
      requestAnimationFrame(function () { if (lightboxState.open && lightbox) lightbox.classList.add('is-open'); });
      var close = lightbox.querySelector('[data-md-lb-close]');
      if (close) close.focus({ preventScroll: true });
    }
    function closeLightbox() {
      if (!lightbox || !lightboxState.open) return;
      lightboxState.open = false;
      lightbox.classList.remove('is-open');
      document.documentElement.classList.remove('mo-modal-open');
      var lb = lightbox;
      setTimeout(function () { if (lb && !lightboxState.open) lb.hidden = true; }, 200);
      if (lightboxState.lastFocus && typeof lightboxState.lastFocus.focus === 'function') lightboxState.lastFocus.focus({ preventScroll: true });
      lightboxState.lastFocus = null;
    }
    function stepLightbox(delta) {
      var next = lightboxState.index + delta;
      if (!lightboxState.open || next < 0 || next >= lightboxState.images.length) return;
      lightboxState.index = next;
      syncLightbox();
    }

    async function toggleLike(btn) {
      if (!btn || btn.dataset.busy) return;
      btn.dataset.busy = '1';
      var wasLiked = btn.classList.contains('is-liked');
      var nextLiked = !wasLiked;
      var countEl = btn.querySelector('[data-md-like-n]');
      var prev = Number(moment.likes) || 0;
      var nextCount = Math.max(0, prev + (nextLiked ? 1 : -1));
      btn.classList.toggle('is-liked', nextLiked);
      btn.setAttribute('aria-pressed', nextLiked ? 'true' : 'false');
      if (countEl) countEl.textContent = String(nextCount);
      try {
        var res = await apiRequest('/api/v1/moments/' + encodeURIComponent(moment.id) + '/like', {
          method: 'POST',
          body: JSON.stringify({ action: nextLiked ? 'like' : 'unlike' })
        });
        var finalCount = res && typeof res.likes === 'number' ? res.likes : nextCount;
        moment.likes = finalCount;
        if (countEl) countEl.textContent = String(finalCount);
        if (nextLiked) likedMap[String(moment.id)] = true;
        else delete likedMap[String(moment.id)];
        safeWrite(LS_LIKED, JSON.stringify(Object.keys(likedMap)));
      } catch (_) {
        btn.classList.toggle('is-liked', wasLiked);
        btn.setAttribute('aria-pressed', wasLiked ? 'true' : 'false');
        if (countEl) countEl.textContent = String(prev);
      } finally {
        delete btn.dataset.busy;
      }
    }

    async function deleteMoment(btn) {
      if (btn.dataset.busy) return;
      if (!window.confirm('删除这条说说？')) return;
      btn.dataset.busy = '1';
      try {
        await apiRequest('/api/v1/moments/' + encodeURIComponent(moment.id), { method: 'DELETE' });
        window.location.href = '/moments';
      } catch (err) {
        delete btn.dataset.busy;
        window.alert((err && err.message) || '删除失败');
      }
    }

    function setCommentStatus(text, isError) {
      var el = host.querySelector('[data-md-comment-status]');
      if (!el) return;
      el.textContent = text || '';
      el.classList.toggle('is-error', !!isError);
    }

    async function submitComment(form) {
      var ta = form.querySelector('textarea[name="content"]');
      var nameInput = form.querySelector('input[name="authorName"]');
      var content = (ta && ta.value || '').trim();
      if (!content) { setCommentStatus('留言内容不能为空', true); if (ta) ta.focus(); return; }
      var authorName = (nameInput && nameInput.value || '').trim();
      if (!me && !authorName) { setCommentStatus('请填写昵称', true); if (nameInput) nameInput.focus(); return; }
      var submit = form.querySelector('button[type="submit"]');
      if (submit && submit.disabled) return;
      if (submit) submit.disabled = true;
      setCommentStatus('正在发送…', false);
      try {
        var payload = { content: content };
        if (!me) payload.authorName = authorName;
        var res = await apiRequest('/api/v1/moments/' + encodeURIComponent(moment.id) + '/comments', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        if (ta) ta.value = '';
        if (res && res.pending) {
          setCommentStatus('留言已提交，审核后显示。', false);
        } else {
          setCommentStatus('留言已发布。', false);
          await loadComments();
          setCommentStatus('留言已发布。', false);
        }
      } catch (err) {
        setCommentStatus((err && err.message) || '发送失败', true);
      } finally {
        if (submit) submit.disabled = false;
      }
    }

    async function loadComments() {
      try {
        var res = await apiRequest('/api/v1/moments/' + encodeURIComponent(moment.id) + '/comments');
        if (res && Array.isArray(res.items)) {
          comments = res.items;
          renderComments();
        }
      } catch (_) {}
    }

    function bindEvents(images) {
      if (!host || !alive) return;
      var card = host.querySelector('[data-md-card]');
      if (card) {
        card.addEventListener('click', function (e) {
          var t = e.target;
          if (!t || !t.closest) return;
          var imgBtn = t.closest('[data-md-img]');
          if (imgBtn) {
            e.preventDefault();
            openLightbox(images, Number(imgBtn.getAttribute('data-md-img')) || 0, imgBtn);
            return;
          }
          var likeBtn = t.closest('[data-md-like]');
          if (likeBtn) { e.preventDefault(); toggleLike(likeBtn); return; }
          var delBtn = t.closest('[data-md-del]');
          if (delBtn) { e.preventDefault(); deleteMoment(delBtn); }
        }, { signal: ac.signal });
      }
      var form = host.querySelector('[data-md-comment-form]');
      if (form) {
        form.addEventListener('submit', function (e) { e.preventDefault(); submitComment(form); }, { signal: ac.signal });
      }
      if (lightbox) {
        lightbox.addEventListener('click', function (e) {
          if (e.target === lightbox) closeLightbox();
        }, { signal: ac.signal });
        var close = lightbox.querySelector('[data-md-lb-close]');
        if (close) close.addEventListener('click', closeLightbox, { signal: ac.signal });
        var prev = lightbox.querySelector('[data-md-lb-prev]');
        if (prev) prev.addEventListener('click', function () { stepLightbox(-1); }, { signal: ac.signal });
        var next = lightbox.querySelector('[data-md-lb-next]');
        if (next) next.addEventListener('click', function () { stepLightbox(1); }, { signal: ac.signal });
      }
      if (!keyBound) {
        keyBound = true;
        document.addEventListener('keydown', function (e) {
          if (!lightboxState.open) return;
          if (e.key === 'Escape') { e.preventDefault(); closeLightbox(); }
          else if (e.key === 'ArrowLeft') { e.preventDefault(); stepLightbox(-1); }
          else if (e.key === 'ArrowRight') { e.preventDefault(); stepLightbox(1); }
        }, { signal: ac.signal });
      }
    }

    async function start() {
      if (!moment) {
        var id = host.getAttribute('data-moment-id') || '';
        try {
          var data = await apiRequest('/api/v1/moments?pageSize=50');
          var items = (data && data.items) || [];
          moment = items.filter(function (x) { return String(x.id) === String(id); })[0] || null;
        } catch (_) {}
      }
      if (!alive) return;
      if (!moment) { emptyShell(); return; }
      moment.id = String(moment.id);
      moment.images = normalizeImages(moment.images);
      render();
      loadComments();
      var token = safeRead(LS_TOKEN);
      if (token) {
        try {
          var meRes = await apiRequest('/api/v1/auth/me');
          if (alive && meRes && meRes.id) { me = meRes; renderCommentForm(); if (canDelete(moment)) render(); }
        } catch (_) {}
      }
    }
    start();

    var cleanup = function () {
      alive = false;
      if (lightboxState.open) closeLightbox();
      try { ac.abort(); } catch (_) {}
      if (activeCleanup === cleanup) activeCleanup = null;
    };
    activeCleanup = cleanup;
    return cleanup;
  }

  window.BHMomentDetail = { mount: mount };
})();
