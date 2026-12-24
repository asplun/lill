/* blackH · 全站 PJAX 路由器 v1.0.0
   - 服务端 X-PJAX 片段载荷（预生成静态快照 + 动态回退），不重复传输 head/脚本壳层
   - 持久壳层：内页页头与主题开关；仅替换页面主体；首页与内页之间整壳切换并正确销毁/重建 React、WebGL、音频
   - Navigation 风格生命周期：模块 mount 返回 cleanup，离开时统一释放，异步挂载带 generation 令牌防竞态
   - View Transitions API 过渡（不支持时静默退化）、滚动位置记忆、hover/focus/idle 预取、AbortController 取消过期导航 */
(function () {
  'use strict';
  if (window.BHPjax) return;

  var VERSION = '1.5.1';
  var HOME_BUNDLE = window.BH_HOME_BUNDLE || '/themes/blackh/assets/blackh-home.js?v=2.26.1';
  var BRIDGE_URL = '/themes/blackh/bridge.js?v=1.8.0';
  var PAGES_URL = '/themes/blackh/pages.js?v=2.4.3';
  var MUSIC_URL = '/themes/blackh/assets/js/music-room.js?v=4.7.1';
  var PREFETCH_TTL = 30000;
  var PREFETCH_MAX = 24;
  var CLASSIC = {
    detail: { path: '/themes/blackh/assets/js/detail.js?v=1.12.0', global: 'BHDetail' },
    'post-enhance': { path: '/themes/blackh/post-enhance.js?v=1.6.0', global: 'BHPostEnhance' },
    'article-reader': { path: '/themes/blackh/assets/js/article-reader.js?v=1.1.1', global: 'BHArticleReader' },
    articles: { path: '/themes/blackh/assets/js/articles.js?v=2.1.0', global: 'BHArticles' },
    'gallery-folders': { path: '/themes/blackh/assets/js/gallery-folders.js?v=2.2.0', global: 'BHGalleryFolders' },
    videos: { path: '/themes/blackh/assets/js/videos.js?v=3.1.1', global: 'BHVideoRuntime' },
    'faint-gallery': { path: '/themes/blackh/assets/js/faint-gallery.js?v=4.1.0', global: 'BHFaintGallery' },
    'moments-page': { path: '/themes/blackh/assets/js/moments-page.js?v=1.0.5', global: 'BHMomentsPage' },
    'moment-detail': { path: '/themes/blackh/assets/js/moment-detail.js?v=1.1.1', global: 'BHMomentDetail' },
    'media-duo': { path: '/themes/blackh/assets/js/media-duo.js?v=3.2.2', global: 'BHMediaDuo' }
  };
  var PAGES_HOST_SELECTOR = '[data-bh-articles],[data-bh-gallery-host],[data-bh-videos-host],[data-bh-archive-host],[data-bh-moments-feed],[data-bh-moment-page],[data-bh-friends],[data-about-stats]';
  var reducedMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  var cleanups = [];
  var pageGen = 0;
  var navToken = 0;
  var navigationAbort = null;
  var classicPromises = new Map();
  var modulePromises = new Map();
  var prefetchCache = new Map();
  var scrollPositions = new Map();
  var currentKey = '';
  var currentHistoryId = '';
  var historySeq = 0;
  var booted = false;
  var progressEl = null;
  var scrollRaf = 0;
  var prefetchTimer = 0;
  var prefetchTarget = null;
  var idlePrefetchStarted = false;
  /* 全站 CSS 统一级联顺序：样式表只插入一次、永不移动/重建；页面切换只切 media，
     避免移动 <link> 导致浏览器重载样式表造成无样式闪烁，也避免重复下载。 */
  var STYLE_ORDER = [
    '/themes/blackh/style.css',
    '/themes/blackh/assets/blackh-home.css',
    '/themes/blackh/assets/css/inner.css',
    '/themes/blackh/assets/css/nav-music.css',
    '/themes/blackh/assets/css/articles.css',
    '/themes/blackh/assets/css/music-room.css',
    '/themes/blackh/assets/css/gallery-folders.css',
    '/themes/blackh/assets/css/videos.css',
    '/themes/blackh/assets/css/faint-gallery.css',
    '/themes/blackh/assets/css/moments.css',
    '/themes/blackh/assets/css/media-duo.css',
    '/themes/blackh/assets/css/water-surface.css',
    '/themes/blackh/assets/css/pjax.css',
    '/themes/blackh/assets/css/dark-mode.css',
    '/themes/blackh/assets/css/liquid-metal.css'
  ];

  function urlKey(href) {
    try {
      var u = new URL(href, location.href);
      return u.pathname + u.search;
    } catch (_) {
      return String(href || '');
    }
  }

  function normHref(href) {
    try {
      var u = new URL(href, location.href);
      return u.pathname + u.search;
    } catch (_) {
      return String(href || '');
    }
  }

  function isInternal(href) {
    try {
      var u = new URL(href, location.href);
      if (u.origin !== location.origin) return false;
      var p = u.pathname;
      if (p.indexOf('/admin') === 0 || p.indexOf('/api/') === 0 || p.indexOf('/themes/') === 0 || p.indexOf('/uploads/') === 0 || p.indexOf('/chunks/') === 0 || p.indexOf('/_astro/') === 0) return false;
      if (p === '/feed.xml' || p === '/sitemap.xml' || p === '/robots.txt' || p === '/api.js' || p === '/theme.js' || p === '/moments.js') return false;
      if (/\.[a-z0-9]{2,6}$/i.test(p) && !/\.html?$/i.test(p)) return false;
      return true;
    } catch (_) {
      return false;
    }
  }

  function isSamePage(u) {
    return u.pathname === location.pathname && u.search === location.search;
  }

  function track(result) {
    if (typeof result === 'function') {
      cleanups.push(result);
      return result;
    }
    if (result && typeof result.then === 'function') {
      var live = true;
      var resolved = null;
      cleanups.push(function () {
        live = false;
        if (resolved) {
          var fn = resolved;
          resolved = null;
          try { fn(); } catch (e) { console.error('[BH PJAX] cleanup', e); }
        }
      });
      result.then(function (cleanup) {
        if (typeof cleanup !== 'function') return;
        if (live) resolved = cleanup;
        else { try { cleanup(); } catch (e) { console.error('[BH PJAX] late cleanup', e); } }
      }, function () {});
      return result;
    }
    return result;
  }

  function runCleanups() {
    var list = cleanups;
    cleanups = [];
    pageGen++;
    for (var i = list.length - 1; i >= 0; i--) {
      try { list[i](); } catch (e) { console.error('[BH PJAX] cleanup', e); }
    }
  }

  function generation() { return pageGen; }
  function isAlive(gen) { return gen === pageGen; }

  function classicLoaded(globalName) {
    return !!(globalName && window[globalName]);
  }

  function loadClassic(name) {
    var def = CLASSIC[name];
    if (!def) return Promise.reject(new Error('Unknown classic module: ' + name));
    if (classicLoaded(def.global)) return Promise.resolve();
    if (classicPromises.has(name)) return classicPromises.get(name);
    var pathOnly = def.path.split('?')[0];
    var existing = null;
    var scripts = document.scripts;
    for (var i = 0; i < scripts.length; i++) {
      var s = scripts[i];
      try {
        if (s.src && new URL(s.src, location.href).pathname === pathOnly) { existing = s; break; }
      } catch (_) {}
    }
    var p;
    if (existing) {
      if (classicLoaded(def.global)) {
        p = Promise.resolve();
      } else {
        p = new Promise(function (resolve) {
          existing.addEventListener('load', resolve, { once: true });
          existing.addEventListener('error', resolve, { once: true });
          setTimeout(resolve, 1500);
        });
      }
    } else {
      p = new Promise(function (resolve, reject) {
        var el = document.createElement('script');
        el.src = def.path;
        el.async = true;
        el.setAttribute('data-bh-pjax-classic', name);
        var prev = window.__BH_PJAX_DEFER_AUTO__ || 0;
        window.__BH_PJAX_DEFER_AUTO__ = prev + 1;
        el.onload = function () { window.__BH_PJAX_DEFER_AUTO__ = Math.max(0, (window.__BH_PJAX_DEFER_AUTO__ || 1) - 1); resolve(); };
        el.onerror = function () { window.__BH_PJAX_DEFER_AUTO__ = Math.max(0, (window.__BH_PJAX_DEFER_AUTO__ || 1) - 1); reject(new Error('Failed to load script: ' + name)); };
        document.head.appendChild(el);
      });
    }
    classicPromises.set(name, p);
    pollClassic(name, def, p);
    return p;
  }

  function pollClassic(name, def, promise) {
    var tries = 0;
    function check() {
      if (classicLoaded(def.global)) return;
      if (tries++ > 100) return;
      promise.then(function () {
        if (!classicLoaded(def.global)) setTimeout(check, 20);
      });
    }
    promise.then(function () { if (!classicLoaded(def.global)) setTimeout(check, 20); });
  }

  function mountFromResult(name) {
    var def = CLASSIC[name];
    var mod = def ? window[def.global] : null;
    if (!mod || typeof mod.mount !== 'function') return null;
    var res = mod.mount();
    track(res);
    return res;
  }

  async function mountExternal(name, gen) {
    if (typeof gen === 'number' && gen !== pageGen) return null;
    await loadClassic(name);
    if (typeof gen === 'number' && gen !== pageGen) return null;
    var res = mountFromResult(name);
    if (res && typeof res.then === 'function') { try { await res; } catch (e) { console.error('[BH PJAX] mount', name, e); } }
    return res;
  }

  function importModule(key, url) {
    if (modulePromises.has(key)) return modulePromises.get(key);
    var p = (async function () {
      var prev = window.__BH_PJAX_DEFER_AUTO__ || 0;
      window.__BH_PJAX_DEFER_AUTO__ = prev + 1;
      try { return await import(url); }
      finally { window.__BH_PJAX_DEFER_AUTO__ = Math.max(0, (window.__BH_PJAX_DEFER_AUTO__ || 1) - 1); }
    })();
    modulePromises.set(key, p);
    return p;
  }

  async function mountModule(key, url, exportName, gen) {
    if (typeof gen === 'number' && gen !== pageGen) return null;
    var mod = await importModule(key, url);
    if (typeof gen === 'number' && gen !== pageGen) return null;
    var fn = mod && mod[exportName];
    if (typeof fn !== 'function') return null;
    var res = fn();
    track(res);
    if (res && typeof res.then === 'function') { try { await res; } catch (e) { console.error('[BH PJAX] mount', key, e); } }
    return res;
  }

  function createProgress() {
    if (progressEl || !document.body) return;
    progressEl = document.createElement('div');
    progressEl.className = 'bh-pjax-progress';
    progressEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(progressEl);
  }

  function setLoading(on) {
    createProgress();
    document.documentElement.classList.toggle('is-pjax-loading', !!on);
  }

  /* 空闲时预热全站核心样式表：以 media="not all" 提前拉取并解析进缓存，切页时 0ms 瞬时生效 */
  var WARM_STYLES = [
    '/themes/blackh/assets/css/inner.css?v=2.8.1',
    '/themes/blackh/assets/css/nav-music.css?v=1.0.5',
    '/themes/blackh/assets/css/articles.css?v=2.1.0',
    '/themes/blackh/assets/css/gallery-folders.css?v=6.0.1',
    '/themes/blackh/assets/css/faint-gallery.css?v=5.0.1',
    '/themes/blackh/assets/css/videos.css?v=6.0.2',
    '/themes/blackh/assets/css/media-duo.css?v=3.2.1',
    '/themes/blackh/assets/css/moments.css?v=3.2.0',
    '/themes/blackh/assets/css/music-room.css?v=4.6.6',
    '/themes/blackh/assets/blackh-home.css?v=2.26.1'
  ];

  function pathOnlyOf(href) {
    try { return new URL(href, location.href).pathname; }
    catch (_) { return String(href || '').split('?')[0]; }
  }

  function findStylesheet(href) {
    var target = normHref(href);
    var targetPath = pathOnlyOf(href);
    var links = document.querySelectorAll('link[rel="stylesheet"]');
    var fallback = null;
    for (var i = 0; i < links.length; i++) {
      var cur = links[i].getAttribute('href') || links[i].href;
      if (normHref(cur) === target) return links[i];
      if (!fallback && pathOnlyOf(cur) === targetPath) fallback = links[i];
    }
    return fallback;
  }

  function styleRank(href) {
    try {
      var path = new URL(href, location.href).pathname;
      var idx = STYLE_ORDER.indexOf(path);
      return idx === -1 ? 500 : idx;
    } catch (_) {
      return 500;
    }
  }

  function styleIsActive(link) {
    var media = link && link.media;
    return !media || media === 'all';
  }

  /* 新样式表按统一级联顺序插入到正确位置；已存在的样式表绝不移动（移动会触发重新加载） */
  function insertStyleLink(link) {
    var rank = styleRank(link.getAttribute('href') || link.href);
    var links = document.querySelectorAll('head link[rel="stylesheet"][data-bh-pjax-css]');
    var before = null;
    for (var i = 0; i < links.length; i++) {
      if (links[i] === link) continue;
      if (styleRank(links[i].getAttribute('href') || links[i].href) > rank) { before = links[i]; break; }
    }
    if (before && before.parentNode === document.head) {
      document.head.insertBefore(link, before);
      return;
    }
    var last = links.length ? links[links.length - 1] : null;
    if (last && last.parentNode === document.head) document.head.insertBefore(link, last.nextSibling);
    else document.head.appendChild(link);
  }

  function watchStyleLoad(link) {
    if (!link.__bhLoadPromise) {
      link.__bhLoadPromise = new Promise(function (resolve) {
        var settled = false;
        var done = function () {
          if (settled) return;
          settled = true;
          link.__bhLoaded = true;
          resolve(link);
        };
        link.addEventListener('load', done, { once: true });
        link.addEventListener('error', done, { once: true });
        setTimeout(done, 3500);
      });
    }
    return link.__bhLoadPromise;
  }

  /* 预载目标页面样式：以 media="not all" 保持休眠、严格等待 onload 完成后再切换，
     绝不误信未加载完成的空 link.sheet，彻底消除切页无样式闪烁与样式跳变 */
  function prepareStyles(styles, priority) {
    var desired = [];
    var seen = Object.create(null);
    (styles || []).forEach(function (href) {
      if (!href) return;
      var key = normHref(href);
      if (seen[key]) return;
      seen[key] = 1;
      desired.push(key);
    });
    var links = [];
    var pending = [];
    desired.forEach(function (key) {
      var link = findStylesheet(key);
      if (!link) {
        link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = key;
        link.media = 'not all';
        if (priority === 'high') {
          try { link.fetchPriority = 'high'; } catch (_) {}
        }
        link.setAttribute('data-bh-pjax-css', '1');
        link.setAttribute('data-bh-pjax-dormant', '1');
        link.__bhLoaded = false;
        watchStyleLoad(link);
        insertStyleLink(link);
      } else {
        if (!link.hasAttribute('data-bh-pjax-css')) link.setAttribute('data-bh-pjax-css', '1');
        if (normHref(link.getAttribute('href') || link.href) !== key) {
          link.__bhLoaded = false;
          link.__bhLoadPromise = null;
          link.href = key;
          watchStyleLoad(link);
        }
      }
      links.push(link);
      if (!link.__bhLoaded) pending.push(watchStyleLoad(link));
    });
    return { desired: desired, links: links, ready: pending.length ? Promise.all(pending) : Promise.resolve() };
  }

  /* 与 DOM 替换同一任务内切换样式：只切 media 启用/休眠，并同步刷新样式树，无网络请求、无重排移动 */
  function commitStyles(plan) {
    if (!plan) return;
    var desiredPathMap = Object.create(null);
    (plan.desired || []).forEach(function (key) { desiredPathMap[pathOnlyOf(key)] = 1; });
    var managed = document.querySelectorAll('head link[rel="stylesheet"][data-bh-pjax-css]');
    Array.prototype.forEach.call(managed, function (link) {
      var p = pathOnlyOf(link.getAttribute('href') || link.href);
      if (desiredPathMap[p]) {
        if (!styleIsActive(link)) link.media = 'all';
        link.removeAttribute('data-bh-pjax-dormant');
      } else {
        if (styleIsActive(link)) link.media = 'not all';
        link.setAttribute('data-bh-pjax-dormant', '1');
      }
    });
    (plan.links || []).forEach(function (link) {
      if (!link) return;
      if (!styleIsActive(link)) link.media = 'all';
      link.removeAttribute('data-bh-pjax-dormant');
    });
    void document.documentElement.offsetHeight;
  }

  function warmAllStyles() {
    var nav = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (nav && nav.saveData) return;
    prepareStyles(WARM_STYLES, 'low');
  }

  /* 在切换 DOM 之前并行预热目标页 JS 模块与文章数据缓存，避免先切空白 DOM 再等接口跳出内容 */
  function primeForNavigation(payload, url) {
    if (!payload) return Promise.resolve();
    var tasks = [];
    var isHome = payload.pageType === 'index' || payload.home === true;
    if (isHome) {
      if (!window.BHHome) {
        tasks.push(
          importModule('bridge', BRIDGE_URL)
            .then(function (bridge) {
              if (bridge && typeof bridge.bootHome === 'function') return bridge.bootHome();
            })
            .then(function () { return importModule('home', HOME_BUNDLE); })
            .catch(function () {})
        );
      }
      return tasks.length ? Promise.all(tasks) : Promise.resolve();
    }
    var html = payload.html || '';
    var template = payload.template || '';
    var slug = String(payload.slug || '').toLowerCase();
    var hasPagesHost = /data-bh-(articles|gallery-host|videos-host|archive-host|moments-feed|moment-page|friends)|data-about-stats/.test(html);
    if (hasPagesHost) {
      tasks.push(loadClassic('detail').catch(function () {}));
      tasks.push(
        importModule('pages', PAGES_URL).then(function () {
          if (typeof window.BHPrefetchPosts === 'function' && /data-bh-(articles|gallery-host|videos-host|archive-host)/.test(html)) {
            return window.BHPrefetchPosts();
          }
        }).catch(function () {})
      );
      if (template === 'page-articles' || slug === 'articles') tasks.push(loadClassic('articles').catch(function () {}));
      if (template === 'page-gallery' || slug === 'gallery') {
        tasks.push(loadClassic('gallery-folders').catch(function () {}));
        if (url && /[?&](?:item|album|photo)=/.test(url)) tasks.push(loadClassic('faint-gallery').catch(function () {}));
      }
      if (template === 'page-videos' || slug === 'videos') tasks.push(loadClassic('videos').catch(function () {}));
    }
    if (/data-mp/.test(html) || template === 'page-music' || slug === 'music') {
      tasks.push(importModule('music', MUSIC_URL).catch(function () {}));
    }
    if (/data-bh-duo/.test(html) || template === 'page-douban' || template === 'page-bangumi' || slug === 'douban' || slug === 'bangumi' || slug === 'bilibili') {
      tasks.push(loadClassic('media-duo').catch(function () {}));
    }
    if (payload.pageType === 'post' || /data-article-shell|bh-faint-shell|bh-screening-room/.test(html)) {
      tasks.push(loadClassic('detail').then(function () {
        return Promise.all([
          loadClassic('post-enhance').catch(function () {}),
          loadClassic('article-reader').catch(function () {})
        ]);
      }).catch(function () {}));
    }
    return tasks.length ? Promise.all(tasks) : Promise.resolve();
  }

  function primeAssets(payload, url) {
    if (!payload) return;
    prepareStyles(payload.styles || []);
    if (payload.pageType === 'index' || payload.home === true) return;
    var html = payload.html || '';
    var template = payload.template || '';
    var slug = String(payload.slug || '').toLowerCase();
    var hasPagesHost = /data-bh-(articles|gallery-host|videos-host|archive-host|moments-feed|moment-page|friends)|data-about-stats/.test(html);
    if (hasPagesHost) {
      loadClassic('detail').catch(function () {});
      importModule('pages', PAGES_URL).catch(function () {});
      if (template === 'page-gallery' || slug === 'gallery' || (url && /[?&](?:item|album|photo)=/.test(url))) loadClassic('faint-gallery').catch(function () {});
      if (template === 'page-videos' || slug === 'videos') loadClassic('videos').catch(function () {});
    }
    if (/data-mp/.test(html) || template === 'page-music' || slug === 'music') {
      importModule('music', MUSIC_URL).catch(function () {});
    }
    if (/data-bh-duo/.test(html) || template === 'page-douban' || template === 'page-bangumi' || slug === 'douban' || slug === 'bangumi' || slug === 'bilibili') {
      loadClassic('media-duo').catch(function () {});
    }
    if (payload.pageType === 'post' || /data-article-shell|bh-faint-shell|bh-screening-room/.test(html)) {
      loadClassic('detail').then(function () {
        var type = 'post';
        try {
          var post = payload.scope && payload.scope.post;
          if (post && window.BHDetail && window.BHDetail.contentTypeOf) type = window.BHDetail.contentTypeOf(post);
        } catch (_) {}
        loadClassic('post-enhance').catch(function () {});
        if (type === 'gallery') loadClassic('faint-gallery').catch(function () {});
        else if (type === 'video') loadClassic('videos').catch(function () {});
        else loadClassic('article-reader').catch(function () {});
      }).catch(function () {});
    }
  }

  function fetchPayload(url, options) {
    options = options || {};
    var headers = { 'X-PJAX': '1', 'Accept': 'application/json, text/html;q=0.8' };
    return fetch(url, {
      method: 'GET',
      credentials: 'same-origin',
      redirect: 'follow',
      headers: headers,
      signal: options.signal,
      priority: options.priority || 'auto'
    }).then(function (res) {
      var ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.indexOf('application/json') !== -1) {
        return res.json().then(function (data) {
          if (!data || typeof data.html !== 'string') throw new Error('Invalid PJAX payload');
          data._finalUrl = res.url || url;
          data._status = res.status;
          if (res.status >= 500) throw new Error('HTTP ' + res.status);
          return data;
        });
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text().then(function (html) { return parseFullHtml(html, res.url || url); });
    });
  }

  function parseFullHtml(html, url) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var app = doc.getElementById('lill-app');
    var pageType = (app && app.getAttribute('data-page')) || 'page';
    var title = doc.title;
    var descEl = doc.querySelector('meta[name="description"]');
    var scope = {};
    var scripts = doc.querySelectorAll('script:not([src])');
    for (var i = 0; i < scripts.length; i++) {
      var text = scripts[i].textContent || '';
      var idx = text.indexOf('window.__LILL_SSR__=');
      if (idx !== -1) {
        try {
          var jsonText = text.slice(idx + 'window.__LILL_SSR__='.length).replace(/;\s*$/, '');
          var parsed = JSON.parse(jsonText);
          if (parsed && parsed.scope) scope = parsed.scope;
        } catch (_) {}
        break;
      }
    }
    var styles = Array.prototype.slice.call(doc.querySelectorAll('head link[rel="stylesheet"]')).map(function (l) { return l.getAttribute('href'); }).filter(Boolean);
    var template = null;
    var slug = '';
    if (doc.querySelector('[data-bh-articles]')) template = 'page-articles';
    else if (doc.querySelector('[data-bh-gallery-host]')) template = 'page-gallery';
    else if (doc.querySelector('[data-bh-videos-host]')) template = 'page-videos';
    else if (doc.querySelector('[data-mp]')) template = 'page-music';
    else if (doc.querySelector('[data-about-stats]')) template = 'page-about';
    else if (doc.querySelector('[data-bh-archive-host]')) template = 'page-archive';
    else if (doc.querySelector('[data-bh-moments-feed]')) template = 'page-moments';
    else if (doc.querySelector('[data-bh-moment-page]')) template = 'moment';
    else if (doc.querySelector('[data-bh-friends]')) template = 'page-friends';
    else if (doc.querySelector('[data-bh-duo="douban"]')) template = 'page-douban';
    else if (doc.querySelector('[data-bh-duo="bangumi"]')) template = 'page-bangumi';
    var isHome = pageType === 'index';
    return {
      pjax: 1,
      ssr: true,
      home: isHome,
      pageType: pageType,
      template: template,
      slug: slug,
      title: title,
      description: descEl ? descEl.getAttribute('content') : '',
      styles: styles,
      html: app ? app.innerHTML : '',
      scope: scope,
      _finalUrl: url
    };
  }

  function prefetch(url) {
    if (!isInternal(url)) return Promise.resolve(null);
    var key = urlKey(url);
    if (key === currentKey) return Promise.resolve(null);
    var hit = prefetchCache.get(key);
    var now = Date.now();
    if (hit && now - hit.at < PREFETCH_TTL) return hit.promise;
    if (hit) prefetchCache.delete(key);
    var nav = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (nav && nav.saveData) return Promise.resolve(null);
    while (prefetchCache.size >= PREFETCH_MAX) {
      var firstKey = prefetchCache.keys().next().value;
      prefetchCache.delete(firstKey);
    }
    var promise = fetchPayload(url, { priority: 'low' }).then(function (data) {
      if (data) primeAssets(data, url);
      return data;
    }).catch(function () { return null; });
    prefetchCache.set(key, { at: now, promise: promise });
    return promise;
  }

  function schedulePrefetch(url, delay) {
    clearTimeout(prefetchTimer);
    prefetchTarget = url;
    prefetchTimer = setTimeout(function () {
      if (prefetchTarget === url && isInternal(url)) prefetch(url);
    }, delay == null ? 55 : delay);
  }

  function getCachedPayload(url, opts) {
    var key = urlKey(url);
    var hit = prefetchCache.get(key);
    if (hit && Date.now() - hit.at < PREFETCH_TTL) {
      return hit.promise.then(function (data) {
        if (data) return data;
        return fetchPayload(url, opts);
      });
    }
    return fetchPayload(url, opts);
  }

  function applyMeta(payload) {
    if (payload.title) document.title = payload.title;
    function setAttr(sel, attr, value, removeIfEmpty) {
      var el = document.head.querySelector(sel);
      if (!el) {
        if (!value) return;
        el = document.createElement('meta');
        var m = /^meta\[(name|property)="([^"]+)"\]$/.exec(sel);
        if (!m) return;
        el.setAttribute(m[1], m[2]);
        document.head.appendChild(el);
      }
      if (value || !removeIfEmpty) el.setAttribute(attr, value || '');
      else el.removeAttribute(attr);
    }
    setAttr('meta[name="description"]', 'content', payload.description || '');
    setAttr('meta[property="og:title"]', 'content', payload.title || '');
    setAttr('meta[property="og:site_name"]', 'content', payload.siteName || '');
    setAttr('meta[property="og:description"]', 'content', payload.description || '');
    setAttr('meta[property="og:type"]', 'content', payload.ogType || 'website');
    setAttr('meta[property="og:image"]', 'content', payload.ogImage || '');
    setAttr('meta[name="twitter:title"]', 'content', payload.title || '');
    setAttr('meta[name="twitter:description"]', 'content', payload.description || '');
  }

  function applyBodyClasses(payload) {
    var base = [];
    document.body.classList.forEach(function (c) { if (c.indexOf('layout-') === 0 || c.indexOf('width-') === 0) base.push(c); });
    ['bh-home','bh-inner','bh-music','bh-videos','bh-articles','bh-moments','bh-post','bh-video-single','is-cinema-theater'].forEach(function (c) { document.body.classList.remove(c); });
    var desired = base.slice();
    var pageKind = 'inner';
    if (payload.pageType === 'index') {
      desired.push('bh-home');
      pageKind = 'home';
    } else {
      desired.push('bh-inner');
      var tpl = payload.template || '';
      var slug = String(payload.slug || '').toLowerCase();
      if (tpl === 'page-music' || slug === 'music') { desired.push('bh-music'); pageKind = 'music'; }
      if (tpl === 'page-videos' || slug === 'videos') { desired.push('bh-videos'); pageKind = 'videos'; }
      if (payload.pageType === 'moments' || payload.pageType === 'moment' || tpl === 'page-moments' || slug === 'moments') { desired.push('bh-moments'); pageKind = 'moments'; }
    }
    desired.forEach(function (c) { document.body.classList.add(c); });
    document.documentElement.setAttribute('data-bh-page', pageKind);
  }

  function parseFragment(html) {
    var tpl = document.createElement('template');
    tpl.innerHTML = html || '';
    var frag = tpl.content;
    var header = frag.querySelector('header.masthead');
    var main = frag.querySelector('main#main') || frag.querySelector('main');
    var nodes = Array.prototype.slice.call(frag.childNodes);
    return { header: header, main: main, nodes: nodes };
  }

  function cleanScripts(el) {
    if (!el || el.nodeType !== 1) return el;
    Array.prototype.slice.call(el.querySelectorAll('script')).forEach(function (s) { s.remove(); });
    return el;
  }

  function updateHeader(currentHeader, targetHeader) {
    if (!currentHeader || !targetHeader) return currentHeader;
    var curInner = currentHeader.querySelector('.masthead__inner');
    var tarInner = targetHeader.querySelector('.masthead__inner');
    if (curInner && tarInner) curInner.classList.toggle('is-music-bar', tarInner.classList.contains('is-music-bar'));
    var curPill = currentHeader.querySelector('.nav-pill');
    var tarPill = targetHeader.querySelector('.nav-pill');
    if (curPill && tarPill) {
      var curLinks = Array.prototype.slice.call(curPill.querySelectorAll('.nav-pill__link'));
      var tarLinks = Array.prototype.slice.call(tarPill.querySelectorAll('.nav-pill__link'));
      tarLinks.forEach(function (tl, i) {
        var cl = curLinks[i];
        if (!cl) return;
        var href = tl.getAttribute('href');
        if (href) cl.setAttribute('href', href);
        var on = tl.classList.contains('is-current');
        cl.classList.toggle('is-current', on);
        if (on) cl.setAttribute('aria-current', 'page'); else cl.removeAttribute('aria-current');
      });
      var curItems = Array.prototype.slice.call(curPill.querySelectorAll('.nav-pill__item'));
      var tarItems = Array.prototype.slice.call(tarPill.querySelectorAll('.nav-pill__item'));
      tarItems.forEach(function (ti, i) {
        var ci = curItems[i];
        if (!ci) return;
        ci.classList.toggle('is-current', ti.classList.contains('is-current'));
      });
      var curSubLinks = Array.prototype.slice.call(curPill.querySelectorAll('.nav-submenu__link'));
      var tarSubLinks = Array.prototype.slice.call(tarPill.querySelectorAll('.nav-submenu__link'));
      tarSubLinks.forEach(function (tl, i) {
        var cl = curSubLinks[i];
        if (!cl) return;
        var href = tl.getAttribute('href');
        if (href) cl.setAttribute('href', href);
        var on = tl.classList.contains('is-current');
        cl.classList.toggle('is-current', on);
        if (on) cl.setAttribute('aria-current', 'page'); else cl.removeAttribute('aria-current');
      });
    }
    var curCenter = currentHeader.querySelector('.masthead__center');
    var tarCenter = targetHeader.querySelector('.masthead__center');
    var right = currentHeader.querySelector('.masthead__right');
    if (tarCenter && !curCenter && right) {
      var centerClone = document.importNode(tarCenter, true);
      centerClone.querySelectorAll('[data-nav-indicator]').forEach(function (ind) {
        ind.removeAttribute('data-nav-ready');
        ind.classList.remove('is-visible', 'is-moving');
      });
      right.parentNode.insertBefore(centerClone, right);
    } else if (!tarCenter && curCenter) {
      if (window.BHThemeRuntime && window.BHThemeRuntime.destroyTrack) window.BHThemeRuntime.destroyTrack(curCenter);
      curCenter.remove();
    }
    return currentHeader;
  }

  function setAppPage(pageType) {
    var app = document.getElementById('lill-app');
    if (app) app.setAttribute('data-page', pageType || 'page');
  }

  async function mountHome(token, gen) {
    if (!window.BHHome) {
      var bridge = await importModule('bridge', BRIDGE_URL);
      if (token !== navToken) return;
      if (bridge && typeof bridge.bootHome === 'function') await bridge.bootHome();
      if (token !== navToken) return;
      await importModule('home', HOME_BUNDLE);
      if (token !== navToken) return;
    }
    if (window.BHHome && typeof window.BHHome.mount === 'function') {
      var res = window.BHHome.mount();
      track(res);
      if (res && typeof res.then === 'function') await res;
    }
    /* React createRoot().render 为异步提交；等 #root 真正出现内容再结束过渡，避免快照抓到空白首页 */
    var root = document.getElementById('root');
    var tries = 0;
    while (token === navToken && root && !root.firstElementChild && tries++ < 90) {
      await new Promise(function (resolve) { requestAnimationFrame(resolve); });
    }
    if (token !== navToken) return;
    if (window.BHTheme) window.BHTheme.refresh && window.BHTheme.refresh();
  }

  async function mountInner(payload, token, gen) {
    applyBodyClasses(payload);
    if (typeof window.lillEnhance === 'function') {
      try { window.lillEnhance(); } catch (e) { console.error('[BH PJAX] lillEnhance', e); }
    }
    if (typeof window.lillMomentsSync === 'function') {
      try { window.lillMomentsSync(); } catch (e) { console.error('[BH PJAX] moments sync', e); }
    }
    var themeRt = window.BHThemeRuntime;
    if (themeRt && themeRt.refresh) {
      try { themeRt.refresh({ animateNav: true }); } catch (e) { console.error('[BH PJAX] theme refresh', e); }
    }
    var isMusic = !!document.querySelector('[data-mp]');
    if (isMusic && themeRt && themeRt.prepareMusic) {
      try { themeRt.prepareMusic(); } catch (e) { console.error('[BH PJAX] music header', e); }
    }
    if (themeRt && themeRt.refreshVideoStages) {
      try { themeRt.refreshVideoStages(); } catch (e) {}
    }
    var hasPagesHost = !!document.querySelector(PAGES_HOST_SELECTOR);
    if (hasPagesHost) {
      await loadClassic('detail');
      if (token !== navToken) return;
      await mountModule('pages', PAGES_URL, 'mountPages', gen);
      if (token !== navToken) return;
    }
    if (isMusic) {
      if (token !== navToken) return;
      await mountModule('music', MUSIC_URL, 'mountMusicRoom', gen);
      if (token !== navToken) return;
    }
    if (document.querySelector('[data-bh-duo]')) {
      await mountExternal('media-duo', gen);
      if (token !== navToken) return;
    }
    var isPost = payload.pageType === 'post' || (!hasPagesHost && (!!document.querySelector('[data-article-shell]') || !!document.querySelector('.bh-screening-room') || !!document.querySelector('.bh-faint-shell')));
    if (isPost) {
      await loadClassic('detail');
      if (token !== navToken) return;
      await mountExternal('post-enhance', gen);
      if (token !== navToken) return;
      if (document.querySelector('[data-article-shell]')) {
        await mountExternal('article-reader', gen);
      }
    }
  }

  function applyPayloadDom(payload, opts) {
    var isHome = payload.pageType === 'index' || payload.home === true;
    var app = document.getElementById('lill-app');
    if (!app) return false;
    applyMeta(payload);
    window.__LILL_SSR__ = { scope: payload.scope || {} };
    window.__LILL_SCOPE__ = payload.scope || {};
    app.setAttribute('data-page', payload.pageType || (isHome ? 'index' : 'page'));

    var parsed = parseFragment(payload.html || '');
    var currentHeader = app.querySelector('header.masthead');
    var wasHome = document.body.classList.contains('bh-home') || !currentHeader;

    if (isHome) {
      if (window.BHTheme && window.BHTheme.cleanup) window.BHTheme.cleanup(app);
      app.innerHTML = '';
      parsed.nodes.forEach(function (node) {
        if (node.nodeType === 1 && node.tagName === 'SCRIPT') return;
        if (node.nodeType === 1 && node.tagName === 'NOSCRIPT') return;
        app.appendChild(document.importNode(node, true));
      });
      var root = app.querySelector('#root');
      if (root) root.classList.add('home-shell');
    } else {
      if (wasHome) {
        if (window.BHTheme && window.BHTheme.cleanup) window.BHTheme.cleanup(app);
        app.innerHTML = '';
        parsed.nodes.forEach(function (node) {
          if (node.nodeType !== 1) return;
          if (node.tagName === 'SCRIPT' || node.tagName === 'NOSCRIPT') return;
          var clone = document.importNode(node, true);
          cleanScripts(clone);
          app.appendChild(clone);
        });
        if (window.BHTheme && window.BHTheme.refresh) window.BHTheme.refresh();
      } else if (currentHeader) {
        updateHeader(currentHeader, parsed.header);
        var skip = app.querySelector(':scope > .skip-link');
        var targetMain = parsed.main ? cleanScripts(document.importNode(parsed.main, true)) : null;
        Array.prototype.slice.call(app.childNodes).forEach(function (node) {
          if (node === currentHeader) return;
          if (node.nodeType === 1 && node.classList.contains('skip-link')) return;
          app.removeChild(node);
        });
        if (!skip) {
          var targetSkip = parsed.nodes.filter(function (n) { return n.nodeType === 1 && n.classList && n.classList.contains('skip-link'); })[0];
          if (targetSkip) app.insertBefore(document.importNode(targetSkip, true), currentHeader);
        }
        if (targetMain) app.appendChild(targetMain);
        parsed.nodes.forEach(function (node) {
          if (node.nodeType !== 1) return;
          if (node.tagName === 'SCRIPT' || node.tagName === 'NOSCRIPT') return;
          if (node === parsed.header || node === parsed.main) return;
          if (node.classList && (node.classList.contains('skip-link') || node.classList.contains('masthead'))) return;
          var clone = cleanScripts(document.importNode(node, true));
          app.appendChild(clone);
        });
        var activeHeader = app.querySelector('header.masthead');
        if (activeHeader && window.BHTheme && window.BHTheme.refresh) {
          /* theme GL hydration is auto via MutationObserver, explicit refresh for header changes */
          window.BHTheme.refresh();
        }
        return true;
      }
    }
    return true;
  }

  function newHistoryId() {
    historySeq++;
    return 'h' + Date.now().toString(36) + '-' + historySeq;
  }

  function saveScroll() {
    if (!currentHistoryId) return;
    scrollPositions.set(currentHistoryId, [window.scrollX || window.pageXOffset || 0, window.scrollY || window.pageYOffset || 0]);
  }

  function scrollToPos(x, y) {
    try { window.scrollTo({ left: x || 0, top: y || 0, behavior: 'instant' }); }
    catch (_) { window.scrollTo(x || 0, y || 0); }
  }

  function scrollToHash(hash, smooth) {
    if (!hash) return false;
    var id = hash.charAt(0) === '#' ? hash.slice(1) : hash;
    if (!id) return false;
    var el;
    try { el = document.getElementById(decodeURIComponent(id)); } catch (_) { el = document.getElementById(id); }
    if (!el) return false;
    el.scrollIntoView({ behavior: smooth && !reducedMotion.matches ? 'smooth' : 'auto', block: 'start' });
    return true;
  }

  async function navigate(url, opts) {
    opts = opts || {};
    var target;
    try { target = new URL(url, location.href); } catch (_) { location.href = url; return; }
    if (!isInternal(target.href)) { location.href = target.href; return; }
    if (opts.pop && urlKey(target.href) === currentKey) {
      var sameDestId = opts.historyId || '';
      if (sameDestId && sameDestId !== currentHistoryId) {
        saveScroll();
        currentHistoryId = sameDestId;
        if (!target.hash) {
          var samePos = scrollPositions.get(sameDestId);
          if (samePos) scrollToPos(samePos[0], samePos[1]);
          return;
        }
      }
      if (target.hash) scrollToHash(target.hash, false);
      return;
    }
    if (!opts.pop && isSamePage(target)) {
      navToken++;
      if (navigationAbort) { try { navigationAbort.abort(); } catch (_) {} navigationAbort = null; }
      setLoading(false);
      if (target.hash) {
        saveScroll();
        var hashId = opts.push ? newHistoryId() : (currentHistoryId || newHistoryId());
        if (opts.push) {
          history.pushState({ bh: true, key: urlKey(target.href), id: hashId, hash: target.hash }, '', target.href);
          currentHistoryId = hashId;
          scrollPositions.set(hashId, [window.scrollX || 0, window.scrollY || 0]);
        } else {
          currentHistoryId = hashId;
          history.replaceState(Object.assign({}, history.state || {}, { bh: true, key: urlKey(target.href), id: hashId }), '', target.href);
        }
        scrollToHash(target.hash, true);
      } else {
        var sameId = currentHistoryId || newHistoryId();
        currentHistoryId = sameId;
        history.replaceState(Object.assign({}, history.state || {}, { bh: true, key: urlKey(target.href), id: sameId }), '', target.href);
        scrollToPos(0, 0);
      }
      return;
    }
    var token = ++navToken;
    var started = performance.now();
    saveScroll();
    if (navigationAbort) { try { navigationAbort.abort(); } catch (_) {} }
    navigationAbort = new AbortController();
    setLoading(true);
    try {
      var payload = await getCachedPayload(target.href, { signal: navigationAbort.signal, priority: 'high' });
      if (token !== navToken) return;
      if (!payload || payload.ssr === false || payload.fallback) { location.href = target.href; return; }
      var finalUrl = payload._finalUrl || target.href;
      /* fetch 的 Response.url 不含 URL fragment；保留用户目标 hash，供 pushState 与落点滚动使用 */
      try {
        var resolvedFinal = new URL(finalUrl, location.href);
        if (target.hash && !resolvedFinal.hash) resolvedFinal.hash = target.hash;
        finalUrl = resolvedFinal.href;
      } catch (_) {}
      var finalTarget = new URL(finalUrl, location.href);
      if (!Array.isArray(payload.styles) || !payload.styles.length) { location.href = target.href; return; }
      var stylePlan = prepareStyles(payload.styles, 'high');
      await Promise.all([stylePlan.ready, primeForNavigation(payload, finalUrl)]);
      if (token !== navToken) return;

      var update = async function () {
        if (token !== navToken) return;
        if (window.BHNavMusicUI && window.BHNavMusicUI.beforeNavigate) {
          try { window.BHNavMusicUI.beforeNavigate(); } catch (e) {}
        }
        var leavingHome = document.body.classList.contains('bh-home') || !!document.querySelector('#lill-app[data-page="index"]');
        if (leavingHome && window.BHTheme && window.BHTheme.cleanup) {
          /* 首页移动菜单 Theme Switch 通过 Portal 挂在 body 下，离开首页需全文档回收 GL 控制器 */
          window.BHTheme.cleanup(document);
        }
        runCleanups();
        if (token !== navToken) return;
        var isHome = payload.pageType === 'index' || payload.home === true;
        document.documentElement.classList.add('is-pjax-swapping');
        commitStyles(stylePlan);
        applyBodyClasses(payload);
        applyPayloadDom(payload, opts);
        void document.documentElement.offsetHeight;
        if (window.BHNavMusicUI && window.BHNavMusicUI.sync) {
          try { window.BHNavMusicUI.sync(); } catch (e) {}
        }
        if (isHome && window.BHWater && typeof window.BHWater.setActive === 'function') {
          /* 首页由 React HomeWater 接管：进入首页当帧立刻收起内页水波层，不等过渡结束 */
          try { window.BHWater.setActive(false); } catch (_) {}
        }
        var destKey = urlKey(finalUrl);
        var destHistoryId = opts.pop ? (opts.historyId || '') : (opts.push ? newHistoryId() : (currentHistoryId || newHistoryId()));
        if (!destHistoryId) destHistoryId = newHistoryId();
        if (opts.push) {
          history.pushState({ bh: true, key: destKey, id: destHistoryId }, '', finalUrl);
        } else if (!opts.pop) {
          history.replaceState(Object.assign({}, history.state || {}, { bh: true, key: destKey, id: destHistoryId }), '', finalUrl);
        } else {
          try { history.replaceState(Object.assign({}, history.state || {}, { bh: true, key: destKey, id: destHistoryId }), '', finalUrl); } catch (_) {}
        }
        currentHistoryId = destHistoryId;
        currentKey = destKey;
        var scrollPos = opts.pop ? (scrollPositions.get(destHistoryId) || opts.scroll || [0, 0]) : [0, 0];
        scrollPositions.set(destHistoryId, scrollPos);
        if (isHome) await mountHome(token, pageGen);
        else await mountInner(payload, token, pageGen);
        if (token !== navToken) return;
        if (window.BHNavMusicUI && window.BHNavMusicUI.sync) {
          try { window.BHNavMusicUI.sync(); } catch (e) {}
        }
        var restoreSaved = opts.pop && scrollPos && (scrollPos[0] || scrollPos[1]);
        if (finalTarget.hash && !restoreSaved) {
          requestAnimationFrame(function () { if (!scrollToHash(finalTarget.hash, false)) scrollToPos(scrollPos[0], scrollPos[1]); });
        } else {
          scrollToPos(scrollPos[0], scrollPos[1]);
        }
        /* 同步提交新页样式与 DOM 布局，让 ViewTransition 捕获完整新页快照
           （切勿在 startViewTransition 回调内 await requestAnimationFrame，否则 Chromium 冻结 rAF 触发 4000ms 超时） */
        void document.documentElement.offsetHeight;
      };

      var involveHome = payload.pageType === 'index' || payload.home === true || document.body.classList.contains('bh-home') || !!document.querySelector('#lill-app[data-page="index"]');
      var involveMusic = document.body.classList.contains('bh-music') || !!document.querySelector('[data-mp]') || payload.template === 'page-music' || String(payload.slug || '').toLowerCase() === 'music' || /data-mp/.test(payload.html || '');
      if (document.startViewTransition && !reducedMotion.matches && opts.viewTransition !== false && !document.documentElement.classList.contains('is-pjax-no-vt') && !involveHome && !involveMusic) {
        var vt = null;
        try {
          vt = document.startViewTransition(async function () { await update(); });
          if (vt) {
            /* 连续快速导航会跳过上一段过渡，ready/finished 可能 reject；全部吞掉，避免未处理 Promise */
            if (vt.ready && typeof vt.ready.catch === 'function') vt.ready.catch(function () {});
            if (vt.finished && typeof vt.finished.catch === 'function') vt.finished.catch(function () {});
            if (vt.updateCallbackDone && typeof vt.updateCallbackDone.catch === 'function') await vt.updateCallbackDone.catch(function () {});
          }
        } catch (e) {
          if (!vt) await update();
        }
      } else {
        await update();
      }
      if (token !== navToken) {
        document.documentElement.classList.remove('is-pjax-swapping');
        return;
      }
      window.dispatchEvent(new CustomEvent('bh:pjax:enter', { detail: { payload: payload, url: finalUrl, pop: !!opts.pop } }));
      setLoading(false);
      requestAnimationFrame(function () {
        document.documentElement.classList.remove('is-pjax-swapping');
      });
    } catch (err) {
      document.documentElement.classList.remove('is-pjax-swapping');
      if (err && err.name === 'AbortError') return;
      console.error('[BH PJAX] navigation failed, falling back', err);
      if (token === navToken) { setLoading(false); window.location.href = target.href; }
    }
  }

  function onDocumentClick(event) {
    if (event.defaultPrevented) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    var el = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (!el) return;
    if (el.hasAttribute('download') || el.hasAttribute('data-no-pjax')) return;
    var targetAttr = el.getAttribute('target');
    if (targetAttr && targetAttr !== '_self') return;
    var rel = (el.getAttribute('rel') || '').toLowerCase();
    if (rel.indexOf('external') !== -1) return;
    var href = el.getAttribute('href');
    if (!href || href.charAt(0) === '#' || href.indexOf('javascript:') === 0 || href.indexOf('mailto:') === 0 || href.indexOf('tel:') === 0) return;
    var u;
    try { u = new URL(href, location.href); } catch (_) { return; }
    if (!isInternal(u.href)) return;
    if (isSamePage(u)) {
      event.preventDefault();
      navigate(u.href, { push: true });
      return;
    }
    event.preventDefault();
    navigate(u.href, { push: true, source: 'click' });
  }

  function onDocumentSubmit(event) {
    if (event.defaultPrevented) return;
    var form = event.target;
    if (!form || form.tagName !== 'FORM') return;
    if (form.hasAttribute('data-no-pjax')) return;
    var targetAttr = form.getAttribute('target');
    if (targetAttr && targetAttr !== '_self') return;
    var method = (form.getAttribute('method') || 'get').toLowerCase();
    if (method !== 'get') return;
    var action = form.getAttribute('action') || location.href;
    var u;
    try { u = new URL(action, location.href); } catch (_) { return; }
    if (!isInternal(u.href)) return;
    var fd = new FormData(form);
    var params = new URLSearchParams();
    fd.forEach(function (value, key) { if (typeof value === 'string') params.append(key, value); });
    u.search = params.toString();
    event.preventDefault();
    navigate(u.href, { push: true, source: 'form' });
  }

  function onPointerOver(event) {
    if (event.pointerType && event.pointerType !== 'mouse') return;
    var el = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (!el) return;
    if (el.hasAttribute('download') || el.hasAttribute('data-no-pjax')) return;
    var targetAttr = el.getAttribute('target');
    if (targetAttr && targetAttr !== '_self') return;
    var href = el.getAttribute('href');
    if (!href || href.charAt(0) === '#' || !isInternal(href)) return;
    schedulePrefetch(new URL(href, location.href).href, 55);
  }

  function onPointerOut(event) {
    if (event.relatedTarget && event.relatedTarget.closest && event.relatedTarget.closest('a[href]')) return;
    clearTimeout(prefetchTimer);
    prefetchTarget = null;
  }

  function onFocusIn(event) {
    var el = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (!el) return;
    var href = el.getAttribute('href');
    if (!href || href.charAt(0) === '#' || !isInternal(href)) return;
    prefetch(new URL(href, location.href).href);
  }

  function onTouchStart(event) {
    var el = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (!el) return;
    var href = el.getAttribute('href');
    if (!href || href.charAt(0) === '#' || !isInternal(href)) return;
    prefetch(new URL(href, location.href).href);
  }

  function onScroll() {
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(function () {
      scrollRaf = 0;
      saveScroll();
    });
  }

  function onPopState(event) {
    var key = urlKey(location.href);
    var state = event.state;
    if (state && state.bh) {
      if (key === currentKey && location.hash && state.id === currentHistoryId) {
        scrollToHash(location.hash, false);
        return;
      }
      navigate(location.href, { push: false, pop: true, historyId: state.id || '', scroll: state.scroll || null });
      return;
    }
    if (key === currentKey) {
      if (location.hash) scrollToHash(location.hash, false);
      return;
    }
    if (isInternal(location.href)) navigate(location.href, { push: false, pop: true, historyId: '', scroll: null });
    else location.reload();
  }

  function idlePrefetchNav() {
    if (idlePrefetchStarted) return;
    idlePrefetchStarted = true;
    var seen = Object.create(null);
    var links = [];
    Array.prototype.slice.call(document.querySelectorAll('.nav-pill a[href], .masthead__brand[href], .identity[href]')).forEach(function (a) {
      var href = a.getAttribute('href');
      if (!href || seen[href]) return;
      seen[href] = 1;
      links.push(a);
    });
    var i = 0;
    function next() {
      if (i >= links.length) return;
      var href = links[i++].getAttribute('href');
      if (href && isInternal(href)) {
        var key = urlKey(href);
        if (key !== currentKey && !prefetchCache.has(key)) prefetch(new URL(href, location.href).href);
      }
      scheduleIdle(next);
    }
    function scheduleIdle(fn) {
      if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(fn, { timeout: 1500 });
      else setTimeout(fn, 300);
    }
    scheduleIdle(next);
  }

  function boot() {
    if (booted) return;
    booted = true;
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    currentKey = urlKey(location.href);
    currentHistoryId = (history.state && history.state.bh && history.state.id) || newHistoryId();
    scrollPositions.set(currentHistoryId, [window.scrollX || 0, window.scrollY || 0]);
    try { history.replaceState(Object.assign({}, history.state || {}, { bh: true, key: currentKey, id: currentHistoryId }), '', location.href); } catch (_) {}
    createProgress();
    Array.prototype.slice.call(document.querySelectorAll('link[rel="stylesheet"]')).forEach(function (link) {
      link.setAttribute('data-bh-pjax-css', '1');
      if (link.sheet) link.__bhLoaded = true;
      else watchStyleLoad(link);
    });
    document.addEventListener('click', onDocumentClick, false);
    document.addEventListener('submit', onDocumentSubmit, false);
    document.addEventListener('pointerover', onPointerOver, { passive: true });
    document.addEventListener('pointerout', onPointerOut, { passive: true });
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('popstate', onPopState);
    window.addEventListener('bh:pjax:prefetch', function (e) {
      if (e && e.detail && e.detail.url) prefetch(e.detail.url);
    });
    /* 首屏绘制稳定后空闲预热全站轻量 CSS，后续任意切页 0ms 瞬时出样式、不跳变 */
    var scheduleWarm = function () {
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(warmAllStyles, { timeout: 1800 });
      } else {
        setTimeout(warmAllStyles, 900);
      }
    };
    if (document.readyState === 'complete') scheduleWarm();
    else window.addEventListener('load', scheduleWarm, { once: true });
  }

  window.BHPjax = {
    version: VERSION,
    navigate: navigate,
    prefetch: prefetch,
    track: track,
    onLeave: track,
    generation: generation,
    isAlive: isAlive,
    mountExternal: mountExternal,
    loadClassic: loadClassic,
    mountModule: mountModule,
    boot: boot
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
