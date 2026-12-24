/* ==========================================================================
   blackH · 视频页 & 单视频影院交互引擎 v1.4.0
   参考风记星辰 (thyuu.com) 源码移植与 blackH 水玻璃系统适配：
   1. 统一视频框加载引擎 (对照 thyuu-class.js THYUUloader / THYUUEmbeds)：
      - 点击封面水玻璃圆环播放钮即挂载官方播放器（B站 player.bilibili.com?isOutside=true / 抖音 / 原生）
      - 顶置毛玻璃旋转环加载胶囊（加载中 / 失败可点重试），loaded 后 420ms 淡入、4500ms 安全兜底
   2. 抖音横屏悬停底栏机制 (对照 thyuu global.css:844-847)：
      - 桌面默认 16:9 纯净画面，悬停向下延展 35px 吐出操控栏并用负边距防布局抖动
   3. 原生 <video> 自研毛玻璃悬浮操控栏 (对照 thyuu .tabbed-tool / .auto SVG 289 进度环)：
      - 播放/暂停 SVG 进度环按钮、可拖拽进度条、时长、静音、倍速、网页全屏与原生全屏、2.4s 静置自动收隐
   4. 外链视频框悬停微操控胶囊 (底部零遮挡、抖音自动泊左上避让水印)
   5. 保留视频列表页四维联动筛选、双排滑轨与单页横竖屏切换 / 网页全屏
   ========================================================================== */
(function () {
  'use strict';

  function mount() {
  var destroyed = false;
  var ac = new AbortController();
  var ro = null;
  var scrollRaf = 0;
  var cleanupFns = [];
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  var finePointer = window.matchMedia('(pointer: fine)');
  var RING_CIRC = 289; // 2 * Math.PI * 46, matches thyuu global.css:735

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) return '00:00';
    var s = Math.floor(sec);
    var m = Math.floor(s / 60);
    var r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }

  /* 对照 thyuu-class.js THYUUloader：顶部毛玻璃加载胶囊 */
  function createFrameLoader(container) {
    var existing = container.querySelector('[data-vframe-loader]');
    if (existing) existing.remove();
    var el = document.createElement('div');
    el.className = 'bh-vframe__loader';
    el.setAttribute('data-vframe-loader', '1');
    el.innerHTML = '<span class="bh-vframe__spinner" aria-hidden="true"></span><span data-loader-text>加载中</span>';
    container.appendChild(el);
    return {
      el: el,
      complete: function () {
        el.classList.add('is-done');
        setTimeout(function () {
          if (el.parentNode) el.remove();
        }, 420);
      },
      error: function (retryCb) {
        var txt = el.querySelector('[data-loader-text]');
        if (txt) txt.textContent = '加载失败，点击重试';
        el.classList.add('is-error');
        el.style.cursor = 'pointer';
        el.addEventListener('click', function () {
          if (txt) txt.textContent = '加载中';
          el.classList.remove('is-error');
          el.style.cursor = '';
          if (typeof retryCb === 'function') retryCb();
        }, { once: true });
      },
      destroy: function () {
        if (el.parentNode) el.remove();
      },
    };
  }

  /* 原生 <video> 自研毛玻璃胶囊操控栏（移植风记星辰圆环进度钮 + 悬浮玻璃条） */
  function attachNativeControls(frame, video, opts) {
    if (!frame || !video || frame._bhNativeCtrl) return frame._bhNativeCtrl;
    opts = opts || {};
    video.controls = false;
    video.playsInline = true;

    var bar = document.createElement('div');
    bar.className = 'bh-vctrl';
    bar.setAttribute('data-vctrl', '1');
    bar.innerHTML =
      '<button type="button" class="bh-vctrl__play" data-vc-play aria-label="播放 / 暂停">' +
        '<svg class="bh-vctrl__ring" viewBox="0 0 100 100" aria-hidden="true"><circle class="bh-vctrl__ring-bg" cx="50" cy="50" r="46"/><circle class="bh-vctrl__ring-fg" data-vc-ring cx="50" cy="50" r="46"/></svg>' +
        '<svg class="bohe-icon bh-vctrl__ico-play" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4.8 15.2 10 7 15.2Z"/></svg>' +
        '<svg class="bohe-icon bh-vctrl__ico-pause" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><line x1="7.2" y1="5.2" x2="7.2" y2="14.8"/><line x1="12.8" y1="5.2" x2="12.8" y2="14.8"/></svg>' +
      '</button>' +
      '<div class="bh-vctrl__scrub" data-vc-scrub role="slider" tabindex="0" aria-label="播放进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">' +
        '<span class="bh-vctrl__rail"><span class="bh-vctrl__buf" data-vc-buf></span><span class="bh-vctrl__fill" data-vc-fill></span><span class="bh-vctrl__knob" data-vc-knob></span></span>' +
      '</div>' +
      '<span class="bh-vctrl__time" data-vc-time>00:00 / 00:00</span>' +
      '<button type="button" class="bh-vctrl__btn" data-vc-mute aria-label="静音">' +
        '<svg class="bohe-icon bh-vctrl__ico-vol" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.6 8.2h2.8l3.8-3.2v10l-3.8-3.2H3.6Z"/><path d="M13.2 7.2a4 4 0 0 1 0 5.6M15.4 5.2a6.8 6.8 0 0 1 0 9.6"/></svg>' +
        '<svg class="bohe-icon bh-vctrl__ico-muted" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.6 8.2h2.8l3.8-3.2v10l-3.8-3.2H3.6Z"/><path d="M13 7.4 17 12.6M17 7.4 13 12.6"/></svg>' +
      '</button>' +
      '<button type="button" class="bh-vctrl__rate" data-vc-rate aria-label="切换倍速">1.0×</button>' +
      (typeof opts.onTheater === 'function'
        ? '<button type="button" class="bh-vctrl__btn" data-vc-theater aria-label="网页全屏" title="网页全屏"><svg class="bohe-icon" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 7.5V4.5h3M16.5 7.5V4.5h-3M3.5 12.5v3h3M16.5 12.5v3h-3"/></svg></button>'
        : '') +
      '<button type="button" class="bh-vctrl__btn" data-vc-fs aria-label="全屏" title="全屏">' +
        '<svg class="bohe-icon" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 8.2V4.2h4M15.8 8.2V4.2h-4M4.2 11.8v4h4M15.8 11.8v4h-4"/></svg>' +
      '</button>';

    frame.appendChild(bar);

    var playBtn = bar.querySelector('[data-vc-play]');
    var ringFg = bar.querySelector('[data-vc-ring]');
    var scrub = bar.querySelector('[data-vc-scrub]');
    var bufEl = bar.querySelector('[data-vc-buf]');
    var fillEl = bar.querySelector('[data-vc-fill]');
    var knobEl = bar.querySelector('[data-vc-knob]');
    var timeEl = bar.querySelector('[data-vc-time]');
    var muteBtn = bar.querySelector('[data-vc-mute]');
    var rateBtn = bar.querySelector('[data-vc-rate]');
    var theaterBtn = bar.querySelector('[data-vc-theater]');
    var fsBtn = bar.querySelector('[data-vc-fs]');

    var rates = [1, 1.25, 1.5, 2, 0.75];
    var rateIdx = 0;
    var idleTimer = 0;
    var dragging = false;

    function wakeControls() {
      frame.classList.remove('is-controls-idle');
      clearTimeout(idleTimer);
      if (!video.paused && !video.ended) {
        idleTimer = setTimeout(function () {
          if (!video.paused && !dragging) frame.classList.add('is-controls-idle');
        }, 2400);
      }
    }

    function syncProgress() {
      var dur = video.duration || 0;
      var cur = video.currentTime || 0;
      var ratio = dur > 0 ? Math.max(0, Math.min(1, cur / dur)) : 0;
      var pct = (ratio * 100).toFixed(2) + '%';
      if (fillEl) fillEl.style.width = pct;
      if (knobEl) knobEl.style.left = pct;
      if (ringFg) ringFg.style.strokeDashoffset = (RING_CIRC * (1 - ratio)).toFixed(1);
      if (scrub) scrub.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
      if (timeEl) timeEl.textContent = fmtTime(cur) + ' / ' + fmtTime(dur);
      if (bufEl && dur > 0 && video.buffered && video.buffered.length) {
        var bEnd = video.buffered.end(video.buffered.length - 1);
        bufEl.style.width = Math.min(100, (bEnd / dur) * 100).toFixed(2) + '%';
      }
    }

    function syncState() {
      var playing = !video.paused && !video.ended;
      bar.classList.toggle('is-playing', playing);
      frame.classList.toggle('is-native-paused', !playing);
      if (muteBtn) muteBtn.classList.toggle('is-muted', video.muted || video.volume === 0);
      wakeControls();
      syncProgress();
    }

    function togglePlay() {
      if (video.paused || video.ended) {
        video.play().catch(function () {});
      } else {
        video.pause();
      }
    }

    function seekByClientX(clientX) {
      var rect = scrub.getBoundingClientRect();
      if (!rect.width) return;
      var ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      if (isFinite(video.duration) && video.duration > 0) {
        video.currentTime = ratio * video.duration;
        syncProgress();
      }
    }

    if (playBtn) playBtn.addEventListener('click', function (e) { e.stopPropagation(); togglePlay(); });
    video.addEventListener('click', togglePlay);
    video.addEventListener('dblclick', function () {
      if (document.fullscreenElement) document.exitFullscreen().catch(function () {});
      else if (frame.requestFullscreen) frame.requestFullscreen().catch(function () {});
    });

    if (scrub) {
      scrub.addEventListener('pointerdown', function (e) {
        e.stopPropagation();
        dragging = true;
        scrub.setPointerCapture && scrub.setPointerCapture(e.pointerId);
        seekByClientX(e.clientX);
        wakeControls();
      });
      scrub.addEventListener('pointermove', function (e) {
        if (dragging) seekByClientX(e.clientX);
      });
      var endDrag = function () { dragging = false; wakeControls(); };
      scrub.addEventListener('pointerup', endDrag);
      scrub.addEventListener('pointercancel', endDrag);
    }

    if (muteBtn) {
      muteBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        video.muted = !video.muted;
        syncState();
      });
    }

    if (rateBtn) {
      rateBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        rateIdx = (rateIdx + 1) % rates.length;
        video.playbackRate = rates[rateIdx];
        rateBtn.textContent = rates[rateIdx].toFixed(rates[rateIdx] % 1 === 0 ? 1 : 2).replace(/0$/, '') + '×';
        wakeControls();
      });
    }

    if (theaterBtn && typeof opts.onTheater === 'function') {
      theaterBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        opts.onTheater();
      });
    }

    if (fsBtn) {
      fsBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(function () {});
        } else if (frame.requestFullscreen) {
          frame.requestFullscreen().catch(function () {});
        } else if (video.webkitEnterFullscreen) {
          video.webkitEnterFullscreen();
        }
      });
    }

    frame.addEventListener('pointermove', wakeControls, { passive: true });
    frame.addEventListener('pointerleave', function () {
      if (!video.paused && !dragging) {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(function () { frame.classList.add('is-controls-idle'); }, 600);
      }
    });

    video.addEventListener('play', syncState);
    video.addEventListener('pause', syncState);
    video.addEventListener('ended', syncState);
    video.addEventListener('timeupdate', syncProgress);
    video.addEventListener('progress', syncProgress);
    video.addEventListener('loadedmetadata', syncProgress);
    video.addEventListener('volumechange', syncState);

    syncState();

    var api = {
      bar: bar,
      togglePlay: togglePlay,
      destroy: function () {
        clearTimeout(idleTimer);
        if (bar.parentNode) bar.remove();
        delete frame._bhNativeCtrl;
      },
    };
    frame._bhNativeCtrl = api;
    return api;
  }

  /* ---------- 1. 视频列表页 ---------- */
  var root = document.querySelector('[data-bh-videos]');
  if (root) {
    var scrollWrap = root.querySelector('[data-videos-scroll]');
    var sections = Array.prototype.slice.call(root.querySelectorAll('[data-video-section]'));
    var cards = Array.prototype.slice.call(root.querySelectorAll('[data-video-card]'));
    var orientBtns = Array.prototype.slice.call(root.querySelectorAll('[data-videos-orient]'));
    var sortBtns = Array.prototype.slice.call(root.querySelectorAll('[data-videos-sort]'));
    var providerBtns = Array.prototype.slice.call(root.querySelectorAll('[data-videos-provider]'));

    var searchWrap = root.querySelector('[data-videos-search-wrap]');
    var searchInput = root.querySelector('[data-videos-search]');
    var clearBtn = root.querySelector('[data-videos-clear]');
    var countEl = root.querySelector('[data-videos-count]');
    var emptyEl = root.querySelector('[data-videos-empty]');
    var totalCount = countEl ? Number(countEl.getAttribute('data-total') || cards.length) : cards.length;

    var hero = root.querySelector('[data-stream-hero]');
    var heroGhost = hero ? hero.querySelector('[data-hero-ghost]') : null;
    var heroImg = hero ? hero.querySelector('[data-hero-img]') : null;
    var heroAmbientImg = root.querySelector('[data-hero-ambient-img]');
    var tvAmbientWall = root.querySelector('[data-tv-ambient]');
    var heroProvider = hero ? hero.querySelector('[data-hero-provider]') : null;
    var heroBadge = hero ? hero.querySelector('[data-hero-badge]') : null;
    var heroCat = hero ? hero.querySelector('[data-hero-cat]') : null;
    var heroTitle = hero ? hero.querySelector('[data-hero-title]') : null;
    var heroRatio = hero ? hero.querySelector('[data-hero-ratio]') : null;
    var heroAuthor = hero ? hero.querySelector('[data-hero-author]') : null;
    var heroDate = hero ? hero.querySelector('[data-hero-date]') : null;
    var heroComments = hero ? hero.querySelector('[data-hero-comments]') : null;
    var heroDesc = hero ? hero.querySelector('[data-hero-desc]') : null;
    var heroPlayLink = hero ? hero.querySelector('[data-hero-play]') : null;
    var heroInlineBtn = hero ? hero.querySelector('[data-hero-inline-play]') : null;
    var heroCenterPlay = hero ? hero.querySelector('[data-hero-center-play]') : null;
    var heroCmtLink = hero ? hero.querySelector('[data-hero-cmt]') : null;
    var heroPlayerSlot = hero ? hero.querySelector('[data-hero-player]') : null;
    var heroPlayerDock = hero ? hero.querySelector('[data-hero-player-dock]') : null;
    var heroDockDetail = hero ? hero.querySelector('[data-hero-dock-detail]') : null;
    var heroPlayerClose = hero ? hero.querySelector('[data-hero-player-close]') : null;
    var heroThumbs = hero ? Array.prototype.slice.call(hero.querySelectorAll('[data-hero-thumb]')) : [];
    var heroDur = hero ? hero.querySelector('[data-hero-duration]') : null;
    var iqPrevBtn = hero ? hero.querySelector('[data-iq-prev]') : null;
    var iqNextBtn = hero ? hero.querySelector('[data-iq-next]') : null;
    var iqNextTitle = hero ? hero.querySelector('[data-iq-next-title]') : null;
    var iqDots = hero ? Array.prototype.slice.call(hero.querySelectorAll('[data-iq-dot]')) : [];

    var activeCard = cards.find(function (c) { return c.classList.contains('is-active'); }) || cards[0] || null;
    var switchTimer = 0;
    var ghostTimer = 0;
    var heroLoader = null;
    var heroFallbackTimer = 0;
    var posterSeq = 0;
    var filterOrient = '';
    var filterProvider = '';
    var filterQuery = '';
    var sortOrder = 'desc';

    function stopInlinePlayer() {
      if (!hero || !heroPlayerSlot) return;
      clearTimeout(heroFallbackTimer);
      if (heroLoader) { heroLoader.destroy(); heroLoader = null; }
      if (heroPlayerSlot._bhNativeCtrl) heroPlayerSlot._bhNativeCtrl.destroy();
      heroPlayerSlot.innerHTML = '';
      heroPlayerSlot.hidden = true;
      heroPlayerSlot.classList.remove('is-loaded', 'is-playing');
      heroPlayerSlot.removeAttribute('data-provider');
      if (heroPlayerDock) heroPlayerDock.hidden = true;
      hero.classList.remove('is-inline-playing');
      hero.removeAttribute('data-inline-provider');
    }

    function playInlineHero() {
      if (!hero || !heroPlayerSlot || !activeCard) return;
      var kind = activeCard.getAttribute('data-video-kind') || 'none';
      var src = activeCard.getAttribute('data-video-src') || '';
      var refPol = activeCard.getAttribute('data-video-ref') || 'strict-origin-when-cross-origin';
      var provKey = activeCard.getAttribute('data-provider-key') || 'link';
      var title = activeCard.getAttribute('data-title') || '视频播放';
      var poster = activeCard.getAttribute('data-poster') || '';
      var url = activeCard.getAttribute('data-url') || '#';
      if ((kind !== 'iframe' && kind !== 'native') || !src) return;

      stopInlinePlayer();
      heroPlayerSlot.setAttribute('data-provider', provKey);
      hero.setAttribute('data-inline-provider', provKey);
      if (heroDockDetail) heroDockDetail.setAttribute('href', url);

      heroLoader = createFrameLoader(heroPlayerSlot);
      var settled = false;
      var markLoaded = function () {
        if (settled) return;
        settled = true;
        clearTimeout(heroFallbackTimer);
        heroPlayerSlot.classList.add('is-loaded');
        if (heroLoader) { heroLoader.complete(); heroLoader = null; }
      };
      heroFallbackTimer = setTimeout(markLoaded, 4500);

      if (kind === 'iframe') {
        var ifr = document.createElement('iframe');
        ifr.src = src;
        ifr.title = title;
        ifr.setAttribute('scrolling', 'no');
        ifr.setAttribute('frameborder', '0');
        ifr.setAttribute('allow', 'autoplay; accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen');
        ifr.setAttribute('allowfullscreen', 'true');
        ifr.setAttribute('referrerpolicy', refPol);
        ifr.addEventListener('load', markLoaded, { once: true });
        heroPlayerSlot.appendChild(ifr);
      } else {
        var vid = document.createElement('video');
        vid.src = src;
        if (poster) vid.poster = poster;
        vid.playsInline = true;
        vid.autoplay = true;
        vid.addEventListener('loadeddata', markLoaded, { once: true });
        heroPlayerSlot.appendChild(vid);
        attachNativeControls(heroPlayerSlot, vid);
        vid.play().catch(function () {});
      }
      heroPlayerSlot.hidden = false;
      heroPlayerSlot.classList.add('is-playing');
      if (heroPlayerDock) heroPlayerDock.hidden = false;
      hero.classList.add('is-inline-playing');
    }

    if (heroInlineBtn) heroInlineBtn.addEventListener('click', playInlineHero);
    if (heroCenterPlay) heroCenterPlay.addEventListener('click', playInlineHero);
    if (heroPlayerClose) heroPlayerClose.addEventListener('click', stopInlinePlayer);

    function selectHero(card, animate) {
      if (!card || !hero) return;
      if (animate === undefined) animate = true;
      stopInlinePlayer();
      activeCard = card;

      var activeCid = card.getAttribute('data-cid') || '';
      cards.forEach(function (c) {
        var on = (c.getAttribute('data-cid') || '') === activeCid;
        c.classList.toggle('is-active', on);
        var btn = c.querySelector('[data-stream-select]');
        if (btn) btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      heroThumbs.forEach(function (t) {
        var on = t.getAttribute('data-hero-thumb') === activeCid;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      iqDots.forEach(function (d) {
        var on = d.getAttribute('data-iq-dot') === activeCid;
        d.classList.toggle('is-active', on);
        d.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      if (iqNextTitle) {
        var primaryGrid = root.querySelector('[data-videos-grid="all"]');
        var visCards = primaryGrid
          ? Array.prototype.slice.call(primaryGrid.querySelectorAll('[data-video-card]')).filter(function (c) { return !c.hidden; })
          : [];
        if (visCards.length > 1) {
          var ci = visCards.findIndex(function (c) { return (c.getAttribute('data-cid') || '') === activeCid; });
          var nextCard = visCards[(ci >= 0 ? ci + 1 : 1) % visCards.length];
          iqNextTitle.textContent = nextCard ? (nextCard.getAttribute('data-title') || '') : '';
        }
      }

      var poster = card.getAttribute('data-poster') || '';
      var isPortrait = card.getAttribute('data-orientation') === 'portrait';
      var prov = card.getAttribute('data-provider') || '视频';
      var cat = card.getAttribute('data-category') || '';
      var title = card.getAttribute('data-title') || '';
      var url = card.getAttribute('data-url') || '#';
      var desc = card.getAttribute('data-desc') || '';
      var date = card.getAttribute('data-date') || '';
      var duration = card.getAttribute('data-duration') || '';
      var author = card.getAttribute('data-author') || '';
      var comments = card.getAttribute('data-comments') || '0';
      var kind = card.getAttribute('data-video-kind') || 'none';
      var canPlay = (kind === 'iframe' || kind === 'native');

      var applyMeta = function () {
        hero.setAttribute('data-hero-cid', card.getAttribute('data-cid') || '');
        hero.classList.toggle('is-portrait-focus', isPortrait);
        if (heroProvider) heroProvider.textContent = prov;
        if (heroBadge) heroBadge.textContent = (card.getAttribute('data-provider-key') === 'native') ? '原创' : prov;
        if (heroCat) {
          heroCat.textContent = cat;
          heroCat.hidden = !cat;
        }
        if (heroTitle) {
          heroTitle.textContent = title;
          heroTitle.setAttribute('href', url);
        }
        if (heroRatio) heroRatio.textContent = isPortrait ? '9:16 竖屏' : '16:9 HD';
        if (heroDur) {
          heroDur.textContent = duration;
          heroDur.hidden = !duration;
        }
        if (heroAuthor) heroAuthor.textContent = author;
        if (heroDate) heroDate.textContent = date;
        if (heroComments) heroComments.textContent = comments + ' 条留言';
        if (heroDesc) heroDesc.textContent = desc;
        if (heroPlayLink) { heroPlayLink.setAttribute('href', url); heroPlayLink.hidden = canPlay; }
        if (heroCmtLink) heroCmtLink.setAttribute('href', url + '#comments');
        if (heroDockDetail) heroDockDetail.setAttribute('href', url);
        if (heroInlineBtn) heroInlineBtn.hidden = !canPlay;
        if (heroCenterPlay) heroCenterPlay.hidden = !canPlay;

        if (heroAmbientImg && poster) {
          heroAmbientImg.src = poster;
          heroAmbientImg.hidden = false;
        }
        if (tvAmbientWall && poster) {
          tvAmbientWall.src = poster;
          tvAmbientWall.hidden = false;
        }

        if (heroImg) {
          if (!poster) {
            heroImg.hidden = true;
          } else if (heroImg.getAttribute('src') !== poster) {
            var mySeq = ++posterSeq;
            var commitPoster = function () {
              if (mySeq !== posterSeq) return;
              if (heroGhost && animate && !reduceMotion.matches && heroImg.getAttribute('src')) {
                clearTimeout(ghostTimer);
                heroGhost.classList.remove('is-exiting');
                heroGhost.src = heroImg.currentSrc || heroImg.getAttribute('src');
                heroGhost.classList.add('is-holding');
                heroGhost.getBoundingClientRect();
              }
              heroImg.classList.add('is-entering');
              heroImg.hidden = false;
              heroImg.src = poster;
              heroImg.alt = title;
              heroImg.getBoundingClientRect();
              requestAnimationFrame(function () {
                if (mySeq !== posterSeq) return;
                heroImg.classList.remove('is-entering');
                if (heroGhost && heroGhost.classList.contains('is-holding')) {
                  heroGhost.classList.remove('is-holding');
                  heroGhost.classList.add('is-exiting');
                  ghostTimer = setTimeout(function () {
                    heroGhost.classList.remove('is-exiting');
                  }, 420);
                }
              });
            };
            var pre = new Image();
            var settled = false;
            var done = function () {
              if (settled) return;
              settled = true;
              clearTimeout(safeT);
              commitPoster();
            };
            var safeT = setTimeout(done, 900);
            pre.onload = done;
            pre.onerror = done;
            pre.src = poster;
            if (pre.complete && pre.naturalWidth > 0) done();
          } else {
            heroImg.hidden = false;
            heroImg.alt = title;
          }
        }
      };

      clearTimeout(switchTimer);
      if (animate && !reduceMotion.matches) {
        hero.classList.add('is-switching');
        switchTimer = setTimeout(function () {
          applyMeta();
          requestAnimationFrame(function () {
            hero.classList.remove('is-switching');
          });
        }, 120);
      } else {
        applyMeta();
      }
    }

    /* 滑轨左右桨叶滚动 + Netflix 右上分页横线联动 */
    sections.forEach(function (sec) {
      var rail = sec.querySelector('[data-stream-rail]');
      if (!rail) return;
      var step = function () { return Math.max(240, Math.round(rail.clientWidth * 0.72)); };
      var prev = sec.querySelector('[data-shelf-prev]');
      var next = sec.querySelector('[data-shelf-next]');
      var dashes = Array.prototype.slice.call(sec.querySelectorAll('[data-shelf-dashes] i'));
      var syncDashes = function () {
        if (!dashes.length) return;
        var maxScroll = Math.max(1, rail.scrollWidth - rail.clientWidth);
        var ratio = Math.min(1, Math.max(0, rail.scrollLeft / maxScroll));
        var idx = Math.min(dashes.length - 1, Math.round(ratio * (dashes.length - 1)));
        dashes.forEach(function (d, i) { d.classList.toggle('is-active', i === idx); });
      };
      rail.addEventListener('scroll', syncDashes, { passive: true });
      if (prev) prev.addEventListener('click', function () {
        rail.scrollBy({ left: -step(), behavior: reduceMotion.matches ? 'auto' : 'smooth' });
      });
      if (next) next.addEventListener('click', function () {
        rail.scrollBy({ left: step(), behavior: reduceMotion.matches ? 'auto' : 'smooth' });
      });
    });

    /* 四维筛选与排序 */
    function applyFilters() {
      var seenCids = {};
      var visibleTotal = 0;
      var firstVisible = null;

      sections.forEach(function (sec) {
        var secKey = sec.getAttribute('data-video-section') || '';
        var grid = sec.matches('[data-videos-grid]') ? sec : sec.querySelector('[data-videos-grid]');
        if (!grid) return;
        var list = Array.prototype.slice.call(grid.querySelectorAll('[data-video-card]')).sort(function (a, b) {
          var diff = Number(b.getAttribute('data-created') || 0) - Number(a.getAttribute('data-created') || 0);
          return sortOrder === 'asc' ? -diff : diff;
        });

        var secCount = 0;
        list.forEach(function (card) {
          var cardOrient = card.getAttribute('data-orientation') || 'landscape';
          var orientMatch = !filterOrient || ((secKey === 'all' || secKey === 'top') ? cardOrient === filterOrient : filterOrient === secKey);
          var provMatch = !filterProvider || card.getAttribute('data-provider') === filterProvider;
          var qMatch = !filterQuery || (card.getAttribute('data-search') || '').indexOf(filterQuery) !== -1;
          var show = orientMatch && provMatch && qMatch;
          card.hidden = !show;
          if (show) {
            secCount++;
            var rankEl = card.querySelector('.bh-nf-rank-svg text');
            if (rankEl) rankEl.textContent = String(secCount);
            if (!firstVisible) firstVisible = card;
            var cid = card.getAttribute('data-cid') || '';
            if (cid && !seenCids[cid]) {
              seenCids[cid] = true;
              visibleTotal++;
            }
          }
          grid.appendChild(card);
        });

        sec.hidden = secCount === 0;
        var secCountEl = sec.querySelector('[data-sec-count]');
        if (secCountEl) secCountEl.textContent = (secCount < 10 ? '0' : '') + secCount;
      });

      if (firstVisible && (!activeCard || activeCard.hidden)) {
        selectHero(firstVisible, true);
      }

      var hasFilter = Boolean(filterOrient || filterProvider || filterQuery);
      if (countEl) {
        countEl.textContent = String(hasFilter ? visibleTotal : totalCount) + ' 部';
      }
      if (emptyEl) {
        emptyEl.hidden = visibleTotal > 0;
        if (visibleTotal === 0) {
          emptyEl.textContent = filterOrient === 'portrait'
            ? '暂无竖屏影像。'
            : filterOrient === 'landscape'
              ? '暂无横屏影像。'
              : '当前筛选条件下暂无影像。';
        }
      }
    }

    orientBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        filterOrient = btn.getAttribute('data-videos-orient') || '';
        orientBtns.forEach(function (b) {
          var on = b === btn;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-checked', String(on));
        });
        applyFilters();
      });
    });

    providerBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        filterProvider = btn.getAttribute('data-videos-provider') || '';
        providerBtns.forEach(function (b) {
          var on = b === btn;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-checked', String(on));
        });
        applyFilters();
      });
    });

    sortBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var nextSort = btn.getAttribute('data-videos-sort') || 'desc';
        if (nextSort === sortOrder) return;
        sortOrder = nextSort;
        sortBtns.forEach(function (b) {
          var on = b === btn;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-checked', String(on));
        });
        applyFilters();
      });
    });

    function syncSearchUI() {
      var hasVal = Boolean(searchInput && searchInput.value.length > 0);
      if (clearBtn) clearBtn.hidden = !hasVal;
      if (searchWrap) searchWrap.classList.toggle('has-value', hasVal);
    }

    if (searchInput) {
      searchInput.addEventListener('input', function () {
        filterQuery = searchInput.value.trim().toLowerCase();
        syncSearchUI();
        applyFilters();
      });
    }
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        if (!searchInput) return;
        searchInput.value = '';
        filterQuery = '';
        syncSearchUI();
        applyFilters();
        searchInput.focus();
      });
    }

    /* Netflix「更多信息」暗幕预览浮层 */
    var nfModal = root.querySelector('[data-nf-modal]');
    var nfMoreBtn = root.querySelector('[data-hero-more-info]');
    function openNfModal(card) {
      if (!nfModal || !card) return;
      var cid = card.getAttribute('data-cid') || '';
      var title = card.getAttribute('data-title') || '';
      var url = card.getAttribute('data-url') || '#';
      var poster = card.getAttribute('data-poster') || '';
      var desc = card.getAttribute('data-desc') || '';
      var date = card.getAttribute('data-date') || '';
      var duration = card.getAttribute('data-duration') || '';
      var author = card.getAttribute('data-author') || '';
      var provider = card.getAttribute('data-provider') || '';
      var cat = card.getAttribute('data-category') || '影像';
      var comments = Number(card.getAttribute('data-comments') || 0);
      var isPort = card.getAttribute('data-orientation') === 'portrait';

      var mPoster = nfModal.querySelector('[data-nf-m-poster]');
      if (mPoster) { mPoster.src = poster; mPoster.alt = title; }
      var setTxt = function (sel, val) { var el = nfModal.querySelector(sel); if (el) el.textContent = val; };
      setTxt('[data-nf-m-title]', title);
      setTxt('[data-nf-m-date]', date);
      setTxt('[data-nf-m-ratio]', isPort ? '9:16 竖屏' : '16:9 HD');
      setTxt('[data-nf-m-provider]', provider);
      setTxt('[data-nf-m-provider-2]', provider);
      setTxt('[data-nf-m-desc]', desc);
      setTxt('[data-nf-m-author]', author || '薄荷');
      setTxt('[data-nf-m-cat]', cat || '影像');
      setTxt('[data-nf-m-comments]', comments + ' 条留言');
      var mPlay = nfModal.querySelector('[data-nf-m-play]');
      if (mPlay) mPlay.setAttribute('href', url);
      var mCmt = nfModal.querySelector('[data-nf-m-cmt]');
      if (mCmt) mCmt.setAttribute('href', url + '#comments');

      var relBox = nfModal.querySelector('[data-nf-m-related]');
      if (relBox) {
        relBox.innerHTML = '';
        var seenPeer = {};
        var peers = cards.filter(function (c) {
          var pcid = c.getAttribute('data-cid') || '';
          if (!pcid || pcid === cid || seenPeer[pcid]) return false;
          seenPeer[pcid] = true;
          return true;
        }).slice(0, 6);
        peers.forEach(function (peer) {
          var a = document.createElement('a');
          a.className = 'bh-nf-rel-card';
          a.href = peer.getAttribute('data-url') || '#';
          var pImg = peer.getAttribute('data-poster') || '';
          var pTitle = peer.getAttribute('data-title') || '';
          var pProv = peer.getAttribute('data-provider') || '';
          var pDate = peer.getAttribute('data-date') || '';
          a.innerHTML =
            '<span class="bh-nf-rel-thumb">' +
              (pImg ? '<img src="' + pImg.replace(/"/g, '&quot;') + '" alt="" loading="lazy">' : '') +
              '<span class="bh-nf-rel-badge">' + pProv.replace(/</g, '&lt;') + '</span>' +
            '</span>' +
            '<span class="bh-nf-rel-body">' +
              '<span class="bh-nf-rel-title">' + pTitle.replace(/</g, '&lt;') + '</span>' +
              '<span class="bh-nf-rel-meta">' + pDate.replace(/</g, '&lt;') + '</span>' +
            '</span>';
          relBox.appendChild(a);
        });
      }

      nfModal.hidden = false;
      document.documentElement.style.overflow = 'hidden';
    }
    function closeNfModal() {
      if (!nfModal || nfModal.hidden) return;
      nfModal.hidden = true;
      document.documentElement.style.overflow = '';
    }
    if (nfMoreBtn) {
      nfMoreBtn.addEventListener('click', function () {
        if (activeCard) openNfModal(activeCard);
      });
    }
    if (nfModal) {
      Array.prototype.slice.call(nfModal.querySelectorAll('[data-nf-modal-close]')).forEach(function (el) {
        el.addEventListener('click', closeNfModal);
      });
    }

    heroThumbs.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var cid = btn.getAttribute('data-hero-thumb') || '';
        var targetCard = cards.find(function (c) { return c.getAttribute('data-cid') === cid; });
        if (targetCard) selectHero(targetCard, true);
      });
    });

    iqDots.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var cid = btn.getAttribute('data-iq-dot') || '';
        var targetCard = cards.find(function (c) { return c.getAttribute('data-cid') === cid; });
        if (targetCard) selectHero(targetCard, true);
      });
    });

    function stepHero(dir) {
      var primaryGrid = root.querySelector('[data-videos-grid="all"]');
      var visCards = primaryGrid
        ? Array.prototype.slice.call(primaryGrid.querySelectorAll('[data-video-card]')).filter(function (c) { return !c.hidden; })
        : [];
      if (visCards.length < 2) return;
      var curCid = activeCard ? activeCard.getAttribute('data-cid') : '';
      var idx = visCards.findIndex(function (c) { return c.getAttribute('data-cid') === curCid; });
      if (idx < 0) idx = 0;
      var nextIdx = (idx + dir + visCards.length) % visCards.length;
      selectHero(visCards[nextIdx], true);
    }

    if (iqPrevBtn) iqPrevBtn.addEventListener('click', function () { stepHero(-1); });
    if (iqNextBtn) iqNextBtn.addEventListener('click', function () { stepHero(1); });

    if (scrollWrap) {
      scrollWrap.addEventListener('click', function (e) {
        var openModalBtn = e.target.closest('[data-nf-open-modal]');
        if (openModalBtn) {
          e.preventDefault();
          e.stopPropagation();
          var mCard = openModalBtn.closest('[data-video-card]');
          if (mCard) openNfModal(mCard);
          return;
        }
        var sel = e.target.closest('[data-stream-select]');
        if (!sel) return;
        e.preventDefault();
        var card = sel.closest('[data-video-card]');
        if (!card) return;
        if (card === activeCard && !hero.classList.contains('is-inline-playing')) {
          var kind = card.getAttribute('data-video-kind') || 'none';
          if (kind === 'iframe' || kind === 'native') {
            playInlineHero();
            return;
          }
        }
        selectHero(card, true);
      });
    }

    var hoverFocusTimer = 0;
    if (finePointer.matches) {
      cards.forEach(function (card) {
        var hv = card.querySelector('[data-hover-video]');
        card.addEventListener('pointerenter', function () {
          clearTimeout(hoverFocusTimer);
          hoverFocusTimer = setTimeout(function () {
            if (hero && hero.classList.contains('is-inline-playing')) return;
            var curCid = activeCard ? activeCard.getAttribute('data-cid') : '';
            var nextCid = card.getAttribute('data-cid') || '';
            if (nextCid && nextCid !== curCid) selectHero(card, true);
          }, 90);
          if (hv && !reduceMotion.matches) {
            card.classList.add('is-hover-playing');
            hv.play().catch(function () {});
          }
        });
        card.addEventListener('pointerleave', function () {
          clearTimeout(hoverFocusTimer);
          if (hv) {
            card.classList.remove('is-hover-playing');
            hv.pause();
          }
        });
      });
    }

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (nfModal && !nfModal.hidden) { closeNfModal(); return; }
        if (hero && hero.classList.contains('is-inline-playing')) { stopInlinePlayer(); }
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        var tag = (document.activeElement && document.activeElement.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if ((nfModal && !nfModal.hidden) || (hero && hero.classList.contains('is-inline-playing'))) return;
        var primaryGrid = root.querySelector('[data-videos-grid="all"]');
        var visibleList = primaryGrid
          ? Array.prototype.slice.call(primaryGrid.querySelectorAll('[data-video-card]')).filter(function (c) { return !c.hidden; })
          : [];
        if (visibleList.length < 2) return;
        var curCid = activeCard ? activeCard.getAttribute('data-cid') : '';
        var idx = visibleList.findIndex(function (c) { return c.getAttribute('data-cid') === curCid; });
        if (idx < 0) idx = 0;
        var nextIdx = e.key === 'ArrowRight'
          ? (idx + 1) % visibleList.length
          : (idx - 1 + visibleList.length) % visibleList.length;
        e.preventDefault();
        selectHero(visibleList[nextIdx], true);
      }
    }, { signal: ac.signal });

    cleanupFns.push(function () {
      clearTimeout(hoverFocusTimer);
      document.body.classList.remove('bh-nf-scrolled');
      clearTimeout(switchTimer);
      clearTimeout(ghostTimer);
      clearTimeout(heroFallbackTimer);
      try { stopInlinePlayer(); } catch (_) {}
      if (nfModal && !nfModal.hidden) { try { closeNfModal(); } catch (_) {} }
      if (window.__BH_VIDEOS) window.__BH_VIDEOS = null;
    });

    window.__BH_VIDEOS = {
      version: '2.4.0',
      mode: 'list',
      heroCid: function () { return hero ? Number(hero.getAttribute('data-hero-cid') || 0) : 0; },
      totalCount: function () { return cards.length; },
      visibleCount: function () { return cards.filter(function (c) { return !c.hidden; }).length; },
      inlinePlaying: function () { return Boolean(hero && hero.classList.contains('is-inline-playing')); },
      selectIndex: function (i) { if (cards[i]) selectHero(cards[i], true); },
      openModal: function (i) { var c = typeof i === 'number' ? cards[i] : activeCard; if (c) openNfModal(c); },
      closeModal: closeNfModal,
      playInline: playInlineHero,
      stopInline: stopInlinePlayer,
    };
  }

  /* ---------- 2. 单视频原创沉浸式放映室 v2.2.0 ---------- */
  var cinema = document.querySelector('[data-bh-cinema]');
  if (cinema) {
    var deck = cinema.querySelector('[data-cinema-grid]') || cinema.querySelector('[data-cinema-hero]');
    var stageCol = cinema.querySelector('[data-cinema-stage-col]');
    var screenEl = cinema.querySelector('[data-cinema-screen]');
    var player = cinema.querySelector('[data-cinema-player]');
    var mountEl = player ? player.querySelector('[data-vframe-mount]') : null;
    var facadePlayBtn = player ? player.querySelector('[data-vframe-play]') : null;
    var primaryBtn = cinema.querySelector('[data-cinema-primary-action]');
    var directIframe = player ? player.querySelector('[data-direct-iframe]') : null;
    var orientToggles = Array.prototype.slice.call(cinema.querySelectorAll('[data-cinema-orient-toggle]'));
    var orientLabels = Array.prototype.slice.call(cinema.querySelectorAll('[data-cinema-orient-label]'));
    var ratioText = cinema.querySelector('[data-cinema-ratio-text]');
    var ratioShort = cinema.querySelector('[data-cinema-ratio-short]');
    var ratioShortTop = cinema.querySelector('[data-cinema-ratio-short-top]');
    var theaterBtns = Array.prototype.slice.call(cinema.querySelectorAll('[data-cinema-theater]'));
    var theaterLabels = Array.prototype.slice.call(cinema.querySelectorAll('[data-cinema-theater-label]'));
    var theaterExit = cinema.querySelector('[data-cinema-theater-exit]');

    var cinemaLoader = null;
    var cinemaFallbackTimer = 0;

    function fitPlayer(reloadDouyin) {
      if (!player) return;
      var w = player.clientWidth;
      var h = player.clientHeight;
      if (!w || !h) return;
      var isPortrait = player.classList.contains('is-portrait');
      var prov = player.getAttribute('data-provider') || '';
      var isDouyin = prov === 'douyin';
      var isBili = prov === 'bilibili';
      if (isDouyin) {
        if (isPortrait) {
          player.classList.remove('is-native-fit');
          player.style.setProperty('--dy-scale', Math.min(w / 324, h / 720).toFixed(5));
        } else {
          // 对照风记星辰 thyuu-video[data-type="dy"]：桌面横屏固定 16:9 原生填满，悬停向下延展 35px 操控栏
          player.classList.add('is-native-fit');
          player.style.removeProperty('--dy-scale');
        }
      } else if (isPortrait && !isBili) {
        player.style.setProperty('--vp-scale', Math.min(w / 576, h / 1024).toFixed(5));
      } else {
        player.style.removeProperty('--vp-scale');
      }
      if (reloadDouyin && isDouyin) {
        var ifr = player.querySelector('iframe');
        if (ifr && ifr.src) {
          var s = ifr.src;
          ifr.src = s;
        }
      }
    }

    function trackDirectIframe(ifr) {
      if (!player || !ifr) return;
      clearTimeout(cinemaFallbackTimer);
      if (cinemaLoader) { cinemaLoader.destroy(); cinemaLoader = null; }
      player.classList.remove('is-loaded');
      player.classList.add('is-playing');
      cinemaLoader = createFrameLoader(player);
      var settled = false;
      var finish = function () {
        if (settled) return;
        settled = true;
        clearTimeout(cinemaFallbackTimer);
        player.classList.add('is-loaded');
        if (cinemaLoader) { cinemaLoader.complete(); cinemaLoader = null; }
        fitPlayer(false);
      };
      cinemaFallbackTimer = setTimeout(finish, 4000);
      ifr.addEventListener('load', function () {
        setTimeout(finish, 320);
      }, { once: true });
      ifr.addEventListener('error', function () {
        if (cinemaLoader) cinemaLoader.error(function () { reloadCinemaIframe(); });
      }, { once: true });
    }

    function reloadCinemaIframe() {
      if (!directIframe || !player) return;
      var s = player.getAttribute('data-video-src') || directIframe.src;
      trackDirectIframe(directIframe);
      directIframe.src = 'about:blank';
      requestAnimationFrame(function () {
        directIframe.src = s;
      });
    }

    function startCinemaPlayback() {
      if (!player || !mountEl) return;
      var kind = player.getAttribute('data-video-kind') || '';
      if (kind === 'native') {
        var vid = mountEl.querySelector('video');
        if (vid) {
          attachNativeControls(player, vid, {
            onTheater: function () { setTheater(!(screenEl && screenEl.classList.contains('is-theater'))); },
          });
          player.classList.add('is-playing', 'is-loaded');
          if (vid.paused) vid.play().catch(function () {});
          else vid.pause();
        }
        return;
      }
      if (kind === 'iframe') {
        reloadCinemaIframe();
      }
    }

    // 外链播放器直接挂载（对照风记星辰 THYUUEmbeds：加载期封面+毛玻璃加载胶囊托底，load 后平滑淡入，一击即播）
    if (directIframe && player) {
      trackDirectIframe(directIframe);
    }

    if (facadePlayBtn) {
      facadePlayBtn.addEventListener('click', startCinemaPlayback);
    }
    if (primaryBtn) {
      primaryBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        startCinemaPlayback();
      });
    }

    // 原生直链在初始化时即挂好自研毛玻璃操控栏（但停在海报态等待点击）
    if (player && player.getAttribute('data-video-kind') === 'native' && mountEl) {
      var initVid = mountEl.querySelector('video');
      if (initVid) {
        attachNativeControls(player, initVid, {
          onTheater: function () { setTheater(!(screenEl && screenEl.classList.contains('is-theater'))); },
        });
      }
    }

    if (player) {
      fitPlayer(false);
      if (typeof ResizeObserver === 'function') {
        ro = new ResizeObserver(function () { fitPlayer(false); });
        ro.observe(player);
      } else {
        window.addEventListener('resize', function () { fitPlayer(false); }, { passive: true, signal: ac.signal });
      }
    }

    function toggleOrientation() {
      var nextPortrait = !(deck && deck.classList.contains('is-portrait'));
      var prov = player ? (player.getAttribute('data-provider') || '') : '';
      if (deck) {
        deck.classList.toggle('is-portrait', nextPortrait);
        deck.classList.toggle('is-landscape', !nextPortrait);
      }
      if (player) {
        player.classList.toggle('is-portrait', nextPortrait);
        player.classList.toggle('is-landscape', !nextPortrait);
      }
      if (screenEl) {
        screenEl.classList.toggle('has-dy-hover', prov === 'douyin' && !nextPortrait);
      }
      if (stageCol) {
        stageCol.classList.toggle('has-dy-stage', prov === 'douyin' && !nextPortrait);
      }
      cinema.setAttribute('data-orientation', nextPortrait ? 'portrait' : 'landscape');
      orientLabels.forEach(function (el) { el.textContent = nextPortrait ? '竖屏 9:16' : '横屏 16:9'; });
      if (ratioText) ratioText.textContent = nextPortrait ? '9:16 竖屏影像' : '16:9 宽幕影像';
      if (ratioShort) ratioShort.textContent = nextPortrait ? '9:16' : '16:9';
      if (ratioShortTop) ratioShortTop.textContent = nextPortrait ? '9:16' : '16:9';
      Array.prototype.slice.call(cinema.querySelectorAll('[data-orient-icon]')).forEach(function (ico) {
        ico.innerHTML = nextPortrait
          ? '<rect x="6" y="2.8" width="8" height="14.4" rx="1.6"/>'
          : '<rect x="2.8" y="5.2" width="14.4" height="9.6" rx="1.6"/>';
      });
      requestAnimationFrame(function () { fitPlayer(true); });
    }

    orientToggles.forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        toggleOrientation();
      });
    });

    function setTheater(on) {
      if (!screenEl) return;
      screenEl.classList.toggle('is-theater', on);
      document.body.classList.toggle('is-cinema-theater', on);
      if (theaterExit) theaterExit.hidden = !on;
      theaterLabels.forEach(function (el) { el.textContent = on ? '退出全屏' : '网页全屏'; });
      document.documentElement.style.overflow = on ? 'hidden' : '';
      requestAnimationFrame(function () { fitPlayer(false); });
    }

    theaterBtns.forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        setTheater(!(screenEl && screenEl.classList.contains('is-theater')));
      });
    });
    if (theaterExit) {
      theaterExit.addEventListener('click', function () { setTheater(false); });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && screenEl && screenEl.classList.contains('is-theater')) {
        setTheater(false);
      }
      // 原生视频快捷键（非输入态）
      if (player && player.getAttribute('data-video-kind') === 'native' && player.classList.contains('is-playing')) {
        var tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea') return;
        var v = mountEl ? mountEl.querySelector('video') : null;
        if (!v) return;
        if (e.code === 'Space') { e.preventDefault(); v.paused ? v.play().catch(function () {}) : v.pause(); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); v.currentTime = Math.min(v.duration || 0, v.currentTime + 5); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); v.currentTime = Math.max(0, v.currentTime - 5); }
        else if (e.key === 'm' || e.key === 'M') { v.muted = !v.muted; }
      }
    }, { signal: ac.signal });

    Array.prototype.slice.call(cinema.querySelectorAll('[data-cinema-comments-jump]')).forEach(function (a) {
      a.addEventListener('click', function (e) {
        var target = document.getElementById('comments');
        if (!target) return;
        e.preventDefault();
        target.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
        setTimeout(function () {
          var ta = target.querySelector('textarea');
          if (ta) ta.focus({ preventScroll: true });
        }, 260);
      });
    });

    // 环境光景深：随页面向下阅读影评，封面氛围背景柔和加深，让影评区阅读更静谧
    var atmoBg = cinema.querySelector('[data-cinema-atmo]');
    if (atmoBg && !reduceMotion.matches) {
      var bgTicking = false;
      var updateBgDepth = function () {
        bgTicking = false;
        var p = Math.min(1, Math.max(0, window.scrollY / Math.max(360, window.innerHeight * 0.9)));
        cinema.style.setProperty('--atmo-scroll', p.toFixed(3));
      };
      window.addEventListener('scroll', function () {
        if (!bgTicking && !destroyed) {
          bgTicking = true;
          scrollRaf = requestAnimationFrame(function () {
            updateBgDepth();
            scrollRaf = 0;
          });
        }
      }, { passive: true, signal: ac.signal });
      updateBgDepth();
    }

    cleanupFns.push(function () {
      clearTimeout(cinemaFallbackTimer);
      if (cinemaLoader && cinemaLoader.destroy) { try { cinemaLoader.destroy(); } catch (_) {} }
      if (screenEl && screenEl.classList.contains('is-theater')) {
        document.body.classList.remove('is-cinema-theater');
        document.documentElement.style.overflow = '';
      }
      if (window.__BH_VIDEOS) window.__BH_VIDEOS = null;
    });

    window.__BH_VIDEOS = {
      version: '2.4.0',
      mode: 'cinema',
      play: startCinemaPlayback,
      reload: reloadCinemaIframe,
      isPlaying: function () { return Boolean(player && player.classList.contains('is-playing')); },
      isLoaded: function () { return Boolean(player && player.classList.contains('is-loaded')); },
      orientation: function () { return cinema.getAttribute('data-orientation') || 'landscape'; },
      toggleOrientation: toggleOrientation,
      theater: function () { return Boolean(screenEl && screenEl.classList.contains('is-theater')); },
      setTheater: setTheater,
      provider: function () { return player ? (player.getAttribute('data-provider') || '') : ''; },
    };
  }

  return function cleanup() {
    destroyed = true;
    try { ac.abort(); } catch (_) {}
    if (ro) { try { ro.disconnect(); } catch (_) {} ro = null; }
    if (scrollRaf) { cancelAnimationFrame(scrollRaf); scrollRaf = 0; }
    cleanupFns.forEach(function (fn) { try { fn(); } catch (_) {} });
    Array.prototype.slice.call(document.querySelectorAll('[data-bh-videos] video, [data-bh-cinema] video, [data-bh-videos] audio, [data-bh-cinema] audio')).forEach(function (m) {
      try { m.pause(); m.removeAttribute('src'); m.load(); } catch (_) {}
    });
    Array.prototype.slice.call(document.querySelectorAll('[data-bh-videos] iframe, [data-bh-cinema] iframe')).forEach(function (f) {
      try { f.src = 'about:blank'; } catch (_) {}
    });
  };
  }

  window.BHVideoRuntime = { mount: mount };
})();
