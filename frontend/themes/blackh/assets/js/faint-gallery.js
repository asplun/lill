/* ==========================================================================
   blackH · 相册内页引擎 v4.0.0（Album Viewer）
   同一份状态驱动主舞台 + 右侧/底部缩略图带 + 原图灯箱：
   - 双层图片滑动交叉淡入，方向感明确、不闪白；邻居预加载
   - 线性翻页（到头禁用），URL 同步 ?photo=N，刷新/分享保持当前照片
   - 全局 ←/→ 翻页、Home/End 首尾、Tab 焦点陷阱、Esc 关闭灯箱
   - 主舞台拖拽/触控滑动切换；点击图片进入原图灯箱；灯箱与舞台状态同源
   ========================================================================== */
(function () {
  'use strict';

  function mount() {
    var shell = document.querySelector('[data-faint-gallery]');
    if (!shell) return function () {};

    var photos = [];
    try {
      photos = JSON.parse(shell.getAttribute('data-photos') || '[]');
    } catch (_) {
      photos = [];
    }
    if (!photos.length) return function () {};

    var ac = new AbortController();
    var reduceMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    var albumTitle = (shell.querySelector('.ba-title') || {}).textContent || shell.getAttribute('aria-label') || '相册';

    var ambientImg = shell.querySelector('[data-faint-ambient]');
    var frame = shell.querySelector('[data-faint-preview-btn]');
    var layersWrap = shell.querySelector('[data-ba-layers]');
    var layers = Array.prototype.slice.call(shell.querySelectorAll('[data-shot]'));
    var titleEl = shell.querySelector('[data-faint-photo-title]');
    var descEl = shell.querySelector('[data-faint-photo-desc]');
    var currentEl = shell.querySelector('[data-faint-current]');
    var progressEl = shell.querySelector('[data-faint-progress]');
    var strip = shell.querySelector('[data-faint-strip]');
    var thumbs = Array.prototype.slice.call(shell.querySelectorAll('[data-faint-thumb]'));
    var prevBtn = shell.querySelector('[data-faint-prev]');
    var nextBtn = shell.querySelector('[data-faint-next]');
    var openLbBtn = shell.querySelector('[data-faint-open-lb]');

    var lightbox = document.querySelector('[data-faint-lightbox]');
    var lbImg = lightbox ? lightbox.querySelector('[data-lb-img]') : null;
    var lbIndexEl = lightbox ? lightbox.querySelector('[data-lb-index]') : null;
    var lbCaptionEl = lightbox ? lightbox.querySelector('[data-lb-caption]') : null;
    var lbCloseBtn = lightbox ? lightbox.querySelector('[data-lb-close]') : null;
    var lbPrevBtn = lightbox ? lightbox.querySelector('[data-lb-prev]') : null;
    var lbNextBtn = lightbox ? lightbox.querySelector('[data-lb-next]') : null;

    var initial = Number(shell.getAttribute('data-initial-photo') || 0);
    if (isNaN(initial) || initial < 0 || initial >= photos.length) initial = 0;

    var state = {
      index: initial,
      lbOpen: false,
      suppressClick: false,
      activeLayer: 0,
      shownUrl: (photos[initial] && photos[initial].url) || '',
      dragging: false,
      dragStartX: 0,
      dragStartY: 0,
      dragDx: 0,
      dragMoved: false,
      dragCancelled: false,
      pointerId: null
    };
    var displayToken = 0;
    var lbToken = 0;
    var lbTimer = 0;
    var suppressTimer = 0;
    var lastFocus = null;
    var cleaned = false;
    var preloaded = {};

    function pad2(n) { return (n < 10 ? '0' : '') + n; }
    function photoTitle(ph) { return (ph && (ph.title || ph.date)) || albumTitle; }
    function captionOf(ph) {
      var bits = [];
      if (ph.title) bits.push(ph.title);
      if (ph.desc) bits.push(ph.desc);
      else if (ph.date) bits.push(ph.date);
      return bits.join(' · ');
    }
    function cancelAnims(el) {
      if (!el || !el.getAnimations) return;
      try { el.getAnimations().forEach(function (a) { a.cancel(); }); } catch (_) {}
    }
    function updateAmbient(url) {
      if (ambientImg && url && ambientImg.getAttribute('src') !== url) ambientImg.setAttribute('src', url);
    }

    /* ---------- 双层图片切换（先解码，后播放；快速连点用 token 丢弃旧结果） ---------- */
    function paintLayer(layer, url, alt) {
      layer.setAttribute('src', url);
      layer.setAttribute('alt', alt || '');
    }

    function displayPhoto(index, dir, animate) {
      var ph = photos[index];
      if (!ph || layers.length < 2 || !layersWrap) return;
      if (state.shownUrl === ph.url) { updateAmbient(ph.url); return; }
      var token = ++displayToken;
      var outgoing = layers[state.activeLayer];
      var incoming = layers[1 - state.activeLayer];

      function commit() {
        if (token !== displayToken) return;
        cancelAnims(incoming);
        cancelAnims(outgoing);
        /* 无论上一帧停在何处，先让当前照片完整可见，再开始新转场 */
        outgoing.style.opacity = '1';
        outgoing.style.transform = 'none';
        outgoing.style.zIndex = '1';
        outgoing.setAttribute('aria-hidden', 'true');
        incoming.style.zIndex = '2';
        incoming.removeAttribute('aria-hidden');
        incoming.setAttribute('alt', photoTitle(ph));

        var canAnimate = animate && !reduceMotion.matches && typeof incoming.animate === 'function';
        state.activeLayer = 1 - state.activeLayer;
        state.shownUrl = ph.url;
        updateAmbient(ph.url);

        if (!canAnimate) {
          incoming.style.opacity = '1';
          incoming.style.transform = 'none';
          outgoing.style.opacity = '0';
          outgoing.style.transform = 'none';
          return;
        }

        incoming.style.opacity = '0';
        incoming.style.transform = 'none';
        var inX = dir > 0 ? '42px' : dir < 0 ? '-42px' : '0px';
        var outX = dir > 0 ? '-30px' : dir < 0 ? '30px' : '0px';
        var aIn = incoming.animate(
          [
            { opacity: 0, transform: 'translate3d(' + inX + ',0,0) scale(.992)' },
            { opacity: 1, transform: 'translate3d(0,0,0) scale(1)' }
          ],
          { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
        var aOut = outgoing.animate(
          [
            { opacity: 1, transform: 'translate3d(0,0,0)' },
            { opacity: 0, transform: 'translate3d(' + outX + ',0,0)' }
          ],
          { duration: 340, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
        Promise.all([aIn.finished, aOut.finished]).then(function () {
          if (token !== displayToken) return;
          incoming.style.opacity = '1';
          incoming.style.transform = 'none';
          incoming.style.zIndex = '2';
          outgoing.style.opacity = '0';
          outgoing.style.transform = 'none';
          outgoing.style.zIndex = '1';
          try { aIn.cancel(); aOut.cancel(); } catch (_) {}
        }).catch(function () {
          try { aIn.cancel(); aOut.cancel(); } catch (_) {}
        });
      }

      cancelAnims(incoming);
      incoming.style.opacity = '0';
      incoming.style.transform = 'none';
      incoming.style.zIndex = '2';
      incoming.setAttribute('alt', '');
      incoming.setAttribute('src', ph.url);
      var ready = typeof incoming.decode === 'function'
        ? incoming.decode().then(function () { return true; }).catch(function () { return incoming.complete && incoming.naturalWidth > 0; })
        : Promise.resolve(true);
      ready.then(function (ok) {
        if (token !== displayToken) return;
        if (!ok && incoming.naturalWidth === 0) {
          incoming.addEventListener('load', function onLoad() {
            incoming.removeEventListener('load', onLoad);
            commit();
          }, { once: true, signal: ac.signal });
          return;
        }
        commit();
      });
    }

    function preloadNeighbors() {
      var n = photos.length;
      if (n < 2) return;
      var offsets = [1, -1, 2, -2];
      offsets.forEach(function (off) {
        var j = state.index + off;
        if (j < 0 || j >= n) return;
        var ph = photos[j];
        if (!ph || !ph.url || preloaded[ph.url]) return;
        preloaded[ph.url] = true;
        var im = new Image();
        im.decoding = 'async';
        im.src = ph.url;
      });
    }

    function scrollThumbIntoView(index, smooth) {
      var t = thumbs[index];
      if (!t || !strip) return;
      var behavior = smooth && !reduceMotion.matches ? 'smooth' : 'auto';
      if (strip.scrollWidth > strip.clientWidth + 4) {
        var left = t.offsetLeft - (strip.clientWidth - t.offsetWidth) / 2;
        strip.scrollTo({ left: Math.max(0, left), behavior: behavior });
      } else if (strip.scrollHeight > strip.clientHeight + 4) {
        var top = t.offsetTop - (strip.clientHeight - t.offsetHeight) / 2;
        strip.scrollTo({ top: Math.max(0, top), behavior: behavior });
      }
    }

    function syncUrl() {
      try {
        var u = new URL(window.location.href);
        if (u.searchParams.has('item')) return; /* 旧版精选光影 ?item= 路由保持原样 */
        if (u.searchParams.get('photo') === String(state.index) && u.searchParams.has('photo')) return;
        u.searchParams.set('photo', String(state.index));
        window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash);
      } catch (_) {}
    }

    function syncUI() {
      var n = photos.length;
      var i = state.index;
      var ph = photos[i];
      if (!ph) return;
      if (titleEl) titleEl.textContent = photoTitle(ph);
      if (descEl) descEl.textContent = ph.desc || ph.date || '';
      if (currentEl) currentEl.textContent = pad2(i + 1);
      if (progressEl) progressEl.style.width = (((i + 1) / n) * 100).toFixed(2) + '%';
      if (frame) frame.setAttribute('aria-label', '放大查看原图：' + photoTitle(ph));
      if (prevBtn) prevBtn.disabled = i <= 0;
      if (nextBtn) nextBtn.disabled = i >= n - 1;
      if (lbPrevBtn) lbPrevBtn.disabled = i <= 0;
      if (lbNextBtn) lbNextBtn.disabled = i >= n - 1;
      if (lbIndexEl) lbIndexEl.textContent = pad2(i + 1);
      if (lbCaptionEl) lbCaptionEl.textContent = captionOf(ph);
      thumbs.forEach(function (t, k) {
        var on = k === i;
        t.classList.toggle('is-active', on);
        if (on) t.setAttribute('aria-current', 'true');
        else t.removeAttribute('aria-current');
      });
    }

    function select(index, opts) {
      opts = opts || {};
      var n = photos.length;
      var target = Math.max(0, Math.min(n - 1, index));
      var changed = target !== state.index;
      var dir = target > state.index ? 1 : target < state.index ? -1 : 0;
      state.index = target;
      syncUI();
      if (changed || opts.force) displayPhoto(target, dir, opts.animate !== false);
      preloadNeighbors();
      if (opts.scrollThumb !== false) scrollThumbIntoView(target, opts.smooth !== false);
      if (opts.syncUrl) syncUrl();
      if (state.lbOpen) updateLightbox(dir, opts.animate !== false);
      return changed;
    }

    function step(delta) {
      if (state.dragging) return;
      var target = state.index + delta;
      if (target < 0 || target >= photos.length) return;
      select(target, { syncUrl: true, animate: true, smooth: true });
    }

    /* ---------- 原图灯箱 ---------- */
    function updateLightbox(dir, animate) {
      if (!lightbox || !lbImg) return;
      var ph = photos[state.index];
      if (!ph) return;
      var token = ++lbToken;
      var url = ph.url;
      if (lbImg.getAttribute('src') === url) {
        lbImg.setAttribute('alt', photoTitle(ph));
        return;
      }
      var pre = new Image();
      pre.src = url;
      var ready = typeof pre.decode === 'function' ? pre.decode().catch(function () {}) : Promise.resolve();
      ready.then(function () {
        if (token !== lbToken || !state.lbOpen) return;
        lbImg.setAttribute('src', url);
        lbImg.setAttribute('alt', photoTitle(ph));
        if (animate && !reduceMotion.matches && typeof lbImg.animate === 'function') {
          var x = dir > 0 ? '30px' : dir < 0 ? '-30px' : '0px';
          lbImg.animate(
            [
              { opacity: 0, transform: 'translate3d(' + x + ',0,0) scale(.992)' },
              { opacity: 1, transform: 'none' }
            ],
            { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
        }
      });
    }

    function openLightbox(index) {
      if (!lightbox) return;
      if (typeof index === 'number') select(index, { syncUrl: true, animate: true, smooth: false });
      lastFocus = document.activeElement;
      clearTimeout(lbTimer);
      state.lbOpen = true;
      ++lbToken;
      var ph = photos[state.index];
      if (lbImg && ph) {
        lbImg.setAttribute('src', ph.url);
        lbImg.setAttribute('alt', photoTitle(ph));
      }
      syncUI();
      shell.setAttribute('inert', '');
      lightbox.hidden = false;
      document.documentElement.classList.add('ba-modal-open');
      requestAnimationFrame(function () {
        if (state.lbOpen) lightbox.classList.add('is-open');
      });
      if (lbCloseBtn) lbCloseBtn.focus({ preventScroll: true });
    }

    function closeLightbox() {
      if (!lightbox || !state.lbOpen) return;
      state.lbOpen = false;
      ++lbToken;
      lightbox.classList.remove('is-open');
      document.documentElement.classList.remove('ba-modal-open');
      shell.removeAttribute('inert');
      clearTimeout(lbTimer);
      lbTimer = setTimeout(function () {
        if (!state.lbOpen) lightbox.hidden = true;
      }, reduceMotion.matches ? 0 : 230);
      if (lastFocus && typeof lastFocus.focus === 'function') {
        lastFocus.focus({ preventScroll: true });
      }
      lastFocus = null;
    }

    function trapLightboxFocus(e) {
      var list = [lbCloseBtn, lbPrevBtn, lbNextBtn].filter(function (b) { return b && !b.disabled; });
      if (!list.length) return;
      var pos = list.indexOf(document.activeElement);
      e.preventDefault();
      var nextPos;
      if (e.shiftKey) nextPos = pos <= 0 ? list.length - 1 : pos - 1;
      else nextPos = pos < 0 || pos >= list.length - 1 ? 0 : pos + 1;
      list[nextPos].focus({ preventScroll: true });
    }

    /* ---------- 指针拖拽 / 触控滑动（主舞台） ---------- */
    function onPointerDown(e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target && e.target.closest && e.target.closest('.ba-arrow')) return;
      state.dragging = true;
      state.dragStartX = e.clientX;
      state.dragStartY = e.clientY;
      state.dragDx = 0;
      state.dragMoved = false;
      state.dragCancelled = false;
      state.pointerId = e.pointerId;
      try { if (frame && frame.setPointerCapture) frame.setPointerCapture(e.pointerId); } catch (_) {}
    }

    function onPointerMove(e) {
      if (!state.dragging || e.pointerId !== state.pointerId) return;
      var dx = e.clientX - state.dragStartX;
      var dy = e.clientY - state.dragStartY;
      if (!state.dragMoved) {
        if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
        if (Math.abs(dy) > Math.abs(dx)) {
          state.dragCancelled = true;
          state.dragging = false;
          try { if (frame && frame.releasePointerCapture) frame.releasePointerCapture(state.pointerId); } catch (_) {}
          return;
        }
        state.dragMoved = true;
        if (frame) frame.classList.add('is-dragging');
        if (layersWrap) layersWrap.classList.add('is-dragging');
      }
      if (state.dragCancelled || !layersWrap) return;
      var atEdge = (state.index <= 0 && dx > 0) || (state.index >= photos.length - 1 && dx < 0);
      var cap = Math.max(-96, Math.min(96, dx * (atEdge ? 0.24 : 0.46)));
      state.dragDx = dx;
      layersWrap.style.transform = 'translate3d(' + cap.toFixed(1) + 'px,0,0)';
    }

    function finishDrag(e) {
      if (!state.dragging || (e && e.pointerId !== state.pointerId)) return;
      state.dragging = false;
      try { if (frame && frame.releasePointerCapture) frame.releasePointerCapture(state.pointerId); } catch (_) {}
      if (frame) frame.classList.remove('is-dragging');
      if (layersWrap) {
        layersWrap.classList.remove('is-dragging');
        layersWrap.style.transform = 'translate3d(0,0,0)';
      }
      var dx = state.dragDx;
      var moved = state.dragMoved;
      var cancelled = state.dragCancelled;
      state.dragMoved = false;
      state.dragDx = 0;
      state.dragCancelled = false;
      if (!moved) return;
      state.suppressClick = true;
      clearTimeout(suppressTimer);
      suppressTimer = setTimeout(function () { state.suppressClick = false; }, 80);
      if (!cancelled && Math.abs(dx) > 46) {
        step(dx < 0 ? 1 : -1);
      }
    }

    /* ---------- 事件绑定 ---------- */
    if (prevBtn) prevBtn.addEventListener('click', function () { step(-1); }, { signal: ac.signal });
    if (nextBtn) nextBtn.addEventListener('click', function () { step(1); }, { signal: ac.signal });
    if (openLbBtn) openLbBtn.addEventListener('click', function () { openLightbox(); }, { signal: ac.signal });

    thumbs.forEach(function (t) {
      t.addEventListener('click', function () {
        var i = Number(t.getAttribute('data-faint-thumb'));
        if (!isNaN(i)) select(i, { syncUrl: true, animate: true, smooth: true });
      }, { signal: ac.signal });
    });

    if (frame) {
      frame.addEventListener('click', function (e) {
        if (state.suppressClick) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        openLightbox();
      }, { signal: ac.signal });
      frame.addEventListener('dragstart', function (e) { e.preventDefault(); }, { signal: ac.signal });
      frame.addEventListener('pointerdown', onPointerDown, { signal: ac.signal });
      frame.addEventListener('pointermove', onPointerMove, { signal: ac.signal });
      frame.addEventListener('pointerup', finishDrag, { signal: ac.signal });
      frame.addEventListener('pointercancel', finishDrag, { signal: ac.signal });
    }

    if (lbPrevBtn) lbPrevBtn.addEventListener('click', function () { step(-1); }, { signal: ac.signal });
    if (lbNextBtn) lbNextBtn.addEventListener('click', function () { step(1); }, { signal: ac.signal });
    if (lbCloseBtn) lbCloseBtn.addEventListener('click', function () { closeLightbox(); }, { signal: ac.signal });

    if (lightbox) {
      lightbox.addEventListener('click', function (e) {
        if (e.target === lightbox) closeLightbox();
      }, { signal: ac.signal });
      var lbStartX = 0, lbStartY = 0, lbTracking = false;
      lightbox.addEventListener('pointerdown', function (e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.target === lbImg) {
          lbStartX = e.clientX; lbStartY = e.clientY; lbTracking = true;
        }
      }, { signal: ac.signal });
      lightbox.addEventListener('pointerup', function (e) {
        if (!lbTracking) return;
        lbTracking = false;
        var dx = e.clientX - lbStartX;
        var dy = e.clientY - lbStartY;
        if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.2) step(dx < 0 ? 1 : -1);
      }, { signal: ac.signal });
      lightbox.addEventListener('pointercancel', function () { lbTracking = false; }, { signal: ac.signal });
    }

    document.addEventListener('keydown', function (e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.defaultPrevented) return;
      var t = e.target;
      if (t && ((t.closest && t.closest('input, textarea, select, [contenteditable="true"]')) || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      if (e.key === 'Escape') {
        if (state.lbOpen) {
          e.preventDefault();
          closeLightbox();
        }
        return;
      }
      if (e.key === 'Tab' && state.lbOpen) {
        trapLightboxFocus(e);
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        var delta = e.key === 'ArrowLeft' ? -1 : 1;
        var active = document.activeElement;
        var onThumb = active && active.classList && active.classList.contains('ba-thumb');
        e.preventDefault();
        step(delta);
        if (onThumb && !state.lbOpen && thumbs[state.index]) {
          thumbs[state.index].focus({ preventScroll: true });
          scrollThumbIntoView(state.index, true);
        }
        return;
      }
      if ((e.key === 'Home' || e.key === 'End') && state.lbOpen) {
        e.preventDefault();
        select(e.key === 'Home' ? 0 : photos.length - 1, { syncUrl: true, animate: true, smooth: false });
      }
    }, { signal: ac.signal });

    /* 视口变化（切换桌面侧栏/移动横条）时保持当前缩略图可见 */
    var resizeRaf = 0;
    window.addEventListener('resize', function () {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(function () {
        resizeRaf = 0;
        scrollThumbIntoView(state.index, false);
      });
    }, { signal: ac.signal, passive: true });

    /* ---------- 初始渲染 ---------- */
    if (layers.length >= 2) {
      layers.forEach(function (l, i) {
        l.style.opacity = i === state.activeLayer ? '1' : '0';
        l.style.zIndex = i === state.activeLayer ? '2' : '1';
        l.style.transform = 'none';
        if (i !== state.activeLayer) l.setAttribute('aria-hidden', 'true');
      });
    }
    syncUI();
    preloadNeighbors();
    requestAnimationFrame(function () {
      if (!cleaned) scrollThumbIntoView(state.index, false);
    });

    if (typeof window.__BH_GALLERY_DETAIL === 'object' && window.__BH_GALLERY_DETAIL && typeof window.__BH_GALLERY_DETAIL.cleanup === 'function') {
      try { window.__BH_GALLERY_DETAIL.cleanup(); } catch (_) {}
    }

    window.__BH_GALLERY_DETAIL = {
      version: '4.0.0',
      activeIndex: function () { return state.index; },
      lbOpen: function () { return state.lbOpen; },
      select: function (i) { select(i, { syncUrl: true, animate: true, smooth: true }); },
      next: function () { step(1); },
      prev: function () { step(-1); },
      openLightbox: openLightbox,
      closeLightbox: closeLightbox,
      cleanup: null
    };

    function cleanup() {
      if (cleaned) return;
      cleaned = true;
      try { ac.abort(); } catch (_) {}
      clearTimeout(lbTimer);
      clearTimeout(suppressTimer);
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      displayToken++;
      lbToken++;
      document.documentElement.classList.remove('ba-modal-open');
      shell.removeAttribute('inert');
      if (layersWrap) {
        layersWrap.classList.remove('is-dragging');
        layersWrap.style.transform = '';
      }
      if (lightbox) {
        state.lbOpen = false;
        lightbox.classList.remove('is-open');
        lightbox.hidden = true;
      }
      if (window.__BH_GALLERY_DETAIL && window.__BH_GALLERY_DETAIL.version === '4.0.0') {
        window.__BH_GALLERY_DETAIL = null;
      }
    }
    window.__BH_GALLERY_DETAIL.cleanup = cleanup;
    return cleanup;
  }

  window.BHFaintGallery = { mount: mount };
})();
