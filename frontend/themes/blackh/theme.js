/* blackH · lill 主题运行时：导航选中下划线、视频播放器、音乐页歌单标签与通用增强 */
(function () {
  'use strict';

  /* ---------- lill 站内搜索入口兼容（首页 React 的 /?s= 转到 /search） ---------- */
  document.addEventListener('click', function (event) {
    var a = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (!a) return;
    var raw = a.getAttribute('href') || '';
    if (/(^|\/)\?s=$/.test(raw) || raw === '/?s=' || raw === '?s=') {
      event.preventDefault();
      if (window.BHPjax && typeof window.BHPjax.navigate === 'function') window.BHPjax.navigate('/search', { push: true });
      else window.location.href = '/search';
    }
  }, true);

  /* ---------- 视频卡片原地播放（文章页 / 视频详情） ---------- */
  function initVideoStages() {
    var stages = document.querySelectorAll('[data-video-stage]');
    if (!stages.length) return;
    function stopStage(stage) {
      var mount = stage.querySelector('[data-video-mount]');
      if (mount) mount.remove();
      var loader = stage.querySelector('[data-video-loader]');
      if (loader) loader.remove();
      var hit = stage.querySelector('[data-video-play]');
      var closeBtn = stage.querySelector('[data-video-close]');
      if (hit) hit.hidden = false;
      if (closeBtn) closeBtn.hidden = true;
      stage.classList.remove('is-playing', 'is-loaded');
    }
    function playStage(stage) {
      var kind = stage.getAttribute('data-video-kind') || 'none';
      var src = stage.getAttribute('data-video-src') || '';
      var refPol = stage.getAttribute('data-video-ref') || 'strict-origin-when-cross-origin';
      if (kind === 'none' || !src) return;
      stages.forEach(function (other) {
        if (other !== stage && other.classList.contains('is-playing')) stopStage(other);
      });
      stopStage(stage);
      var loader = document.createElement('div');
      loader.className = 'video-card__loader';
      loader.setAttribute('data-video-loader', '1');
      loader.innerHTML = '<span class="video-card__spinner" aria-hidden="true"></span><span>加载中</span>';
      stage.appendChild(loader);
      var wrap = document.createElement('div');
      wrap.className = 'video-card__mount';
      wrap.setAttribute('data-video-mount', '1');
      var settled = false;
      var markLoaded = function () {
        if (settled) return;
        settled = true;
        stage.classList.add('is-loaded');
        loader.classList.add('is-done');
        setTimeout(function () { if (loader.parentNode) loader.remove(); }, 500);
      };
      var fallbackTimer = setTimeout(markLoaded, 4500);
      if (kind === 'iframe') {
        var iframe = document.createElement('iframe');
        iframe.className = 'video-card__iframe';
        iframe.src = src;
        iframe.title = stage.getAttribute('data-video-title') || '视频播放';
        iframe.setAttribute('allow', 'autoplay; accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen');
        iframe.setAttribute('allowfullscreen', 'true');
        iframe.setAttribute('referrerpolicy', refPol);
        iframe.setAttribute('scrolling', 'no');
        iframe.setAttribute('frameborder', '0');
        iframe.addEventListener('load', function () { clearTimeout(fallbackTimer); markLoaded(); }, { once: true });
        wrap.appendChild(iframe);
      } else {
        var vid = document.createElement('video');
        vid.className = 'video-card__native';
        vid.src = src;
        vid.poster = stage.getAttribute('data-video-poster') || '';
        vid.controls = true;
        vid.playsInline = true;
        vid.autoplay = true;
        vid.addEventListener('loadeddata', function () { clearTimeout(fallbackTimer); markLoaded(); }, { once: true });
        wrap.appendChild(vid);
        vid.play().catch(function () {});
      }
      stage.appendChild(wrap);
      var hit = stage.querySelector('[data-video-play]');
      var closeBtn = stage.querySelector('[data-video-close]');
      if (hit) hit.hidden = true;
      if (closeBtn) closeBtn.hidden = false;
      stage.classList.add('is-playing');
    }
    stages.forEach(function (stage) {
      var hit = stage.querySelector('[data-video-play]');
      var closeBtn = stage.querySelector('[data-video-close]');
      if (hit && hit.dataset.bhVideoBound !== '1') {
        hit.dataset.bhVideoBound = '1';
        hit.addEventListener('click', function () { playStage(stage); });
      }
      if (closeBtn && closeBtn.dataset.bhVideoBound !== '1') {
        closeBtn.dataset.bhVideoBound = '1';
        closeBtn.addEventListener('click', function (e) { e.stopPropagation(); stopStage(stage); });
      }
    });
  }

  /* ---------- 音乐页：兼容文本歌单转为 JSON ---------- */
  function initMusicData() {
    var page = document.querySelector('[data-mp]');
    if (!page) return;
    var raw = (page.getAttribute('data-tracks') || '').trim();
    if (!raw || raw.charAt(0) === '[') return;
    var tracks = raw.split(/\r?\n/).map(function (line) {
      var s = line.trim();
      if (!s || s.charAt(0) === '#') return null;
      var p = s.split('|').map(function (x) { return x.trim(); });
      if (!p[0]) return null;
      var dur = parseInt(p[5], 10);
      return {
        title: p[0],
        artist: p[1] || '',
        year: p[2] || '',
        cover: p[3] || '',
        audioUrl: p[4] || '',
        durationSec: isFinite(dur) ? dur : 180,
        lyrics: p[6] || ''
      };
    }).filter(Boolean);
    page.setAttribute('data-tracks', JSON.stringify(tracks));
  }

  /* ---------- 音乐页：根据 data-playlists 生成顶部歌单标签 ---------- */
  function initMusicTabs() {
    var page = document.querySelector('[data-mp]');
    if (!page) return;
    var track = document.querySelector('.mp-nav-playlists');
    if (!track) return;
    var list = track.querySelector('.mp-tabs-list');
    if (!list) return;
    var playlists = [];
    try {
      var parsed = JSON.parse(page.getAttribute('data-playlists') || '[]');
      if (Array.isArray(parsed)) playlists = parsed;
    } catch (_) { playlists = []; }
    if (!playlists.length) return;
    var single = playlists.length <= 1;
    var html = '';
    playlists.forEach(function (pl, idx) {
      var type = String(pl.type || 'playlist');
      var prefix = type === 'album' ? '专辑 ' : '歌单 ';
      var label = String(pl.name || '').trim() || (single ? '我的歌单' : prefix + (idx + 1));
      html += '<button type="button" class="mp-tab' + (idx === 0 ? ' is-active' : '') + '" data-disc="' + idx +
        '" data-pl-id="' + String(pl.id || '').replace(/"/g, '&quot;') + '" data-name="' +
        String(pl.name || '').replace(/"/g, '&quot;') + '" aria-pressed="' + (idx === 0 ? 'true' : 'false') + '">' +
        label.replace(/[<>&]/g, '') + '</button>';
    });
    list.innerHTML = html;
  }

  /* ---------- 导航选中态：2px 墨线贴胶囊底边，随选中项切换收拢展开 ---------- */
  function initNavTracks() {
    var navTracks = [];
    var lastTabClickAt = 0;
    var globalsBound = false;

    function initNavTrack(track) {
      var indicator = track.querySelector('[data-nav-indicator]');
      if (!indicator) return null;
      if (track.__bhNavApi) return track.__bhNavApi;
      var selector = track.getAttribute('data-nav-items') || '.nav-pill__link';
      var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
      var token = 0;
      var timer = 0;
      var hoverItem = null;
      var observer = null;

      function items() {
        return Array.prototype.slice.call(track.querySelectorAll(selector));
      }
      function findItem(target) {
        var node = target;
        while (node && node !== track) {
          if (node.nodeType === 1 && node.matches && node.matches(selector)) return node;
          node = node.parentNode;
        }
        return null;
      }
      function setHover(item) {
        if (hoverItem === item) return;
        hoverItem = item;
        track.classList.toggle('is-nav-hovering', !!item);
        settle(true);
      }
      function measure(item) {
        var trackRect = track.getBoundingClientRect();
        var itemRect = item.getBoundingClientRect();
        var sx = track.offsetWidth > 0 ? trackRect.width / track.offsetWidth : 1;
        return {
          x: (itemRect.left - trackRect.left) / (sx || 1),
          width: itemRect.width / (sx || 1),
        };
      }
      function setLine(pos, scale, opacity, animate) {
        var width = pos.width || parseFloat(indicator.style.getPropertyValue('--nav-indicator-width')) || 0;
        var x = pos.x;
        if (!animate) indicator.style.transition = 'none';
        if (typeof x === 'number') indicator.style.setProperty('--nav-indicator-x', x + 'px');
        if (width) indicator.style.setProperty('--nav-indicator-width', width + 'px');
        indicator.style.setProperty('--nav-indicator-scale', String(scale));
        indicator.style.opacity = String(opacity);
        indicator.classList.toggle('is-visible', opacity > 0);
        if (!animate) {
          void indicator.offsetWidth;
          indicator.style.removeProperty('transition');
        }
      }
      function settle(animate) {
        track.style.setProperty('--nav-scroll', track.scrollLeft + 'px');
        var list = items();
        var current = hoverItem && hoverItem.isConnected ? hoverItem : null;
        if (!current) {
          for (var i = 0; i < list.length; i++) {
            var el = list[i];
            if (el.classList.contains('is-current') || el.classList.contains('is-active') || el.getAttribute('aria-current') === 'page' || el.querySelector('.is-current,[aria-current="page"]')) {
              current = el;
              break;
            }
          }
        }
        if (!current) {
          indicator.classList.remove('is-visible', 'is-moving');
          indicator.style.opacity = '0';
          return;
        }
        var target = measure(current);
        var ready = indicator.dataset.navReady === '1';
        var prevX = parseFloat(indicator.style.getPropertyValue('--nav-indicator-x')) || 0;
        var prevWidth = parseFloat(indicator.style.getPropertyValue('--nav-indicator-width')) || 0;
        var moved = Math.abs(prevX - target.x) > 0.6 || Math.abs(prevWidth - target.width) > 0.6;
        var my = ++token;
        clearTimeout(timer);
        timer = 0;
        if (!ready || !animate || reduced.matches || !moved) {
          indicator.classList.remove('is-moving');
          setLine(target, 1, 1, false);
          indicator.dataset.navReady = '1';
          return;
        }
        // Inspora 9-6 tabs choreography in three stages:
        // 1) the line collapses to a dot at its current centre;
        // 2) the dot glides along the capsule's bottom edge to the new item;
        // 3) the dot grows out into the full-width hairline under that item.
        var dotWidth = prevWidth || target.width;
        var glideX = target.x + target.width / 2 - dotWidth / 2;
        indicator.classList.add('is-moving');
        indicator.dataset.navReady = '1';
        indicator.style.transition = 'transform .26s cubic-bezier(.55,0,.78,.18), opacity .2s ease';
        indicator.style.setProperty('--nav-indicator-scale', '0.04');
        indicator.style.opacity = '1';
        timer = setTimeout(function () {
          if (my !== token) return;
          indicator.style.transition = 'transform .34s cubic-bezier(.22,1,.36,1), opacity .22s ease';
          indicator.style.setProperty('--nav-indicator-x', glideX + 'px');
          indicator.style.opacity = '0.72';
          timer = setTimeout(function () {
            if (my !== token) return;
            indicator.style.transition = 'none';
            indicator.style.setProperty('--nav-indicator-x', target.x + 'px');
            indicator.style.setProperty('--nav-indicator-width', target.width + 'px');
            indicator.style.setProperty('--nav-indicator-scale', '0.04');
            indicator.style.opacity = '0.72';
            void indicator.offsetWidth;
            indicator.style.transition = 'transform .56s cubic-bezier(.16,.84,.24,1), opacity .32s ease';
            indicator.style.setProperty('--nav-indicator-scale', '1');
            indicator.style.opacity = '1';
            timer = setTimeout(function () {
              if (my !== token) return;
              indicator.style.removeProperty('transition');
              indicator.classList.remove('is-moving');
              timer = 0;
            }, 600);
          }, 340);
        }, 260);
      }

      var isTabs = !!track.querySelector('.mp-tab');
      var onScroll = function () {
        if (isTabs && Date.now() - lastTabClickAt < 900) return;
        settle(false);
      };
      track.addEventListener('scroll', onScroll, { passive: true });
      track.addEventListener('pointerover', function (event) {
        var item = findItem(event.target);
        if (item) setHover(item);
      });
      track.addEventListener('pointerout', function (event) {
        if (!hoverItem) return;
        var next = event.relatedTarget && event.relatedTarget.closest ? event.relatedTarget.closest(selector) : null;
        if (next && track.contains(next)) return;
        setHover(null);
      });
      track.addEventListener('pointerleave', function () {
        if (hoverItem) setHover(null);
      });
      var innerList = track.querySelector('.mp-tabs-list');
      if (innerList) innerList.addEventListener('scroll', onScroll, { passive: true });
      if (typeof MutationObserver !== 'undefined') {
        observer = new MutationObserver(function (mutations) {
          for (var i = 0; i < mutations.length; i++) {
            if (indicator.contains(mutations[i].target)) continue;
            settle(true);
            return;
          }
        });
        observer.observe(track, { attributes: true, attributeFilter: ['class'], subtree: true });
      }
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(function () { if (track.isConnected) settle(false); });
      }
      settle(true);
      var api = {
        track: track,
        settle: settle,
        destroy: function () {
          token++;
          clearTimeout(timer);
          if (observer) { try { observer.disconnect(); } catch (_) {} observer = null; }
          track.__bhNavApi = null;
        }
      };
      track.__bhNavApi = api;
      return api;
    }

    function settleNavTracks(animate) {
      navTracks = navTracks.filter(function (api) { return api.track && api.track.isConnected; });
      navTracks.forEach(function (api) { api.settle(animate); });
    }
    function revealCurrentNav() {
      var nav = document.querySelector('.nav-pill');
      if (!nav) return;
      var current = nav.querySelector('.nav-pill__item.is-current') || nav.querySelector('.nav-pill__link.is-current');
      if (!current || nav.scrollWidth <= nav.clientWidth + 1) return;
      var navRect = nav.getBoundingClientRect();
      var curRect = current.getBoundingClientRect();
      var target = nav.scrollLeft + (curRect.left - navRect.left) - (navRect.width - curRect.width) / 2;
      nav.scrollLeft = Math.max(0, Math.min(nav.scrollWidth - nav.clientWidth, target));
    }
    function syncMusicTabs(animate) {
      var lists = document.querySelectorAll('.mp-tabs-list');
      lists.forEach(function (list) {
        var tabs = list.querySelectorAll('.mp-tab');
        var contentWidth = tabs.length > 1 ? 2 * (tabs.length - 1) : 0;
        tabs.forEach(function (tab) { contentWidth += tab.offsetWidth; });
        var scrollable = contentWidth > list.clientWidth + 1;
        list.classList.toggle('is-scrollable', scrollable);
        if (!scrollable) {
          list.scrollLeft = 0;
          return;
        }
        var current = list.querySelector('.mp-tab.is-active');
        if (!current) return;
        var listRect = list.getBoundingClientRect();
        var curRect = current.getBoundingClientRect();
        if (curRect.left < listRect.left || curRect.right > listRect.right) {
          var target = list.scrollLeft + (curRect.left - listRect.left) - (list.clientWidth - curRect.width) / 2;
          list.scrollLeft = Math.max(0, Math.min(list.scrollWidth - list.clientWidth, target));
        }
      });
      settleNavTracks(!!animate);
    }

    function bindTracks() {
      document.querySelectorAll('[data-nav-track]').forEach(function (track) {
        if (track.closest('#root')) return;
        if (track.__bhNavApi) {
          if (navTracks.indexOf(track.__bhNavApi) === -1) navTracks.push(track.__bhNavApi);
          return;
        }
        var api = initNavTrack(track);
        if (api) navTracks.push(api);
      });
      navTracks = navTracks.filter(function (api) { return api.track && api.track.isConnected; });
    }

    function refresh(animate) {
      bindTracks();
      revealCurrentNav();
      syncMusicTabs(animate === true);
      settleNavTracks(animate === true);
    }

    function destroyTrack(track) {
      if (!track) return;
      if (track.__bhNavApi && typeof track.__bhNavApi.destroy === 'function') track.__bhNavApi.destroy();
      navTracks = navTracks.filter(function (api) { return api.track !== track && api.track && api.track.isConnected; });
    }

    function bindGlobals() {
      if (globalsBound) return;
      globalsBound = true;
      window.addEventListener('resize', function () {
        revealCurrentNav();
        syncMusicTabs(false);
      }, { passive: true });
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(function () {
          revealCurrentNav();
          syncMusicTabs(false);
        });
      }
      document.addEventListener('click', function (event) {
        var tab = event.target && event.target.closest ? event.target.closest('.mp-tab') : null;
        if (!tab) return;
        lastTabClickAt = Date.now();
        requestAnimationFrame(function () { syncMusicTabs(true); });
      }, true);
    }

    bindGlobals();
    refresh(false);
    return { refresh: refresh, destroyTrack: destroyTrack, settle: settleNavTracks };
  }

  /* ---------- 导航子菜单：悬停展开、点击开关、移动端浮动面板 ---------- */
  var navSubState = { item: null, flyout: null };

  function closeNavSubmenus() {
    if (navSubState.item) {
      navSubState.item.classList.remove('is-open');
      var caret = navSubState.item.querySelector('[data-nav-sub-toggle]');
      if (caret) caret.setAttribute('aria-expanded', 'false');
    }
    if (navSubState.flyout && navSubState.flyout.parentNode) navSubState.flyout.parentNode.removeChild(navSubState.flyout);
    navSubState.item = null;
    navSubState.flyout = null;
  }

  function positionNavFlyout(flyout, item) {
    var rect = item.getBoundingClientRect();
    var width = flyout.offsetWidth || 180;
    var height = flyout.offsetHeight || 100;
    var left = rect.left + rect.width / 2 - width / 2;
    left = Math.max(12, Math.min(window.innerWidth - width - 12, left));
    var top = rect.bottom + 8;
    if (top + height > window.innerHeight - 12) top = Math.max(12, rect.top - height - 8);
    flyout.style.left = Math.round(left) + 'px';
    flyout.style.top = Math.round(top) + 'px';
  }

  function toggleNavSubmenu(item, trigger) {
    if (!item) return;
    var wasOpen = item.classList.contains('is-open');
    closeNavSubmenus();
    if (wasOpen) return;
    item.classList.add('is-open');
    var caret = item.querySelector('[data-nav-sub-toggle]');
    if (caret) caret.setAttribute('aria-expanded', 'true');
    var sub = item.querySelector('.nav-submenu');
    if (sub && window.matchMedia('(max-width: 760px)').matches) {
      var flyout = document.createElement('div');
      flyout.className = 'nav-submenu-flyout';
      flyout.setAttribute('role', 'menu');
      flyout.innerHTML = sub.innerHTML;
      document.body.appendChild(flyout);
      positionNavFlyout(flyout, item);
      navSubState.flyout = flyout;
    }
    navSubState.item = item;
    if (trigger && trigger.focus) {
      // 键盘用户：展开后把焦点送进子菜单首项（仅桌面内联面板）
      if (!window.matchMedia('(max-width: 760px)').matches && sub) {
        var first = sub.querySelector('a');
        if (first) first.focus();
      }
    }
  }

  function initNavSubmenus() {
    if (window.__bhNavSubBound) return;
    window.__bhNavSubBound = true;
    document.addEventListener('click', function (event) {
      var target = event.target;
      if (!target || !target.closest) return;
      var parentToggle = target.closest('.nav-pill__link[data-nav-toggle]');
      if (parentToggle) {
        event.preventDefault();
        toggleNavSubmenu(parentToggle.closest('.nav-pill__item'), parentToggle);
        return;
      }
      var caret = target.closest('[data-nav-sub-toggle]');
      if (caret) {
        event.preventDefault();
        event.stopPropagation();
        toggleNavSubmenu(caret.closest('.nav-pill__item'), caret);
        return;
      }
      if (navSubState.flyout && target.closest('.nav-submenu-flyout')) {
        setTimeout(closeNavSubmenus, 0);
        return;
      }
      if (navSubState.item && (!target.closest('.nav-pill__item') || target.closest('.nav-pill__link, .nav-submenu__link'))) {
        closeNavSubmenus();
      }
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') closeNavSubmenus();
    });
    window.addEventListener('resize', closeNavSubmenus, { passive: true });
    window.addEventListener('scroll', function () { if (navSubState.item) closeNavSubmenus(); }, true);
  }

  function initCommentReply() {
    document.addEventListener('click', function (event) {
      var btn = event.target && event.target.closest ? event.target.closest('.bh-reply-btn') : null;
      if (!btn) return;
      var form = btn.closest('main') && btn.closest('main').querySelector('form.lill-comment-form');
      if (!form) return;
      var id = btn.getAttribute('data-comment-id') || '';
      var author = btn.getAttribute('data-comment-author') || '';
      var parent = form.querySelector('[name="parentId"]');
      if (parent) parent.value = id;
      var target = form.querySelector('.comment-reply-target');
      if (target) {
        target.hidden = false;
        var span = target.querySelector('span');
        if (span) span.textContent = '回复 ' + author;
      }
      form.scrollIntoView({ behavior: 'smooth', block: 'center' });
      var ta = form.querySelector('textarea[name="content"]');
      if (ta) ta.focus();
    });
    document.addEventListener('click', function (event) {
      var cancel = event.target && event.target.closest ? event.target.closest('.comment-cancel-reply') : null;
      if (!cancel) return;
      var form = cancel.closest('form');
      if (!form) return;
      var parent = form.querySelector('[name="parentId"]');
      if (parent) parent.value = '';
      var target = form.querySelector('.comment-reply-target');
      if (target) target.hidden = true;
    });
  }

  var navRuntime = null;

  function refreshRuntime(opts) {
    initVideoStages();
    if (navRuntime) navRuntime.refresh(!!(opts && opts.animateNav));
  }

  function prepareMusic() {
    initMusicData();
    initMusicTabs();
    if (navRuntime) navRuntime.refresh(false);
  }

  function init() {
    initVideoStages();
    initMusicData();
    initMusicTabs();
    navRuntime = initNavTracks();
    initNavSubmenus();
    initCommentReply();
    window.BHThemeRuntime = {
      refresh: refreshRuntime,
      prepareMusic: prepareMusic,
      refreshVideoStages: initVideoStages,
      destroyTrack: function (track) { if (navRuntime) navRuntime.destroyTrack(track); }
    };
  }

  init();
})();
