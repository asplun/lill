/* blackH · 文章阅读器：阅读时長 / 进度条 / 阅读设置（字号·行高·正文宽）/ 分享·打印 / 目录与滚动高亮
   山月记阅读理念移植，沿用 BOHE 白纸玻璃语言。相册 / 视频详情由 detail.js 接管，本脚本自动跳过。 */
(function () {
  'use strict';

  var READER_KEY = 'bohe-reader';
  var SCOPE_THEME = (((window.__LILL_SSR__ || {}).scope || {}).theme) || {};
  var CFG = Object.assign({}, SCOPE_THEME, (window.__BH_READER_DEFAULTS && typeof window.__BH_READER_DEFAULTS === 'object') ? window.__BH_READER_DEFAULTS : {});
  var RANGES = {
    fontSize: { min: 15, max: 21, step: 1 },
    lineHeight: { min: 1.55, max: 2.05, step: 0.05 },
    contentWidth: { min: 640, max: 860, step: 10 }
  };
  function defaultOf(key, fallback) {
    var n = Number(CFG[key]);
    if (!isFinite(n)) return fallback;
    var range = RANGES[key];
    n = Math.min(range.max, Math.max(range.min, n));
    if (key === 'lineHeight') n = Math.round(n * 100) / 100;
    return n;
  }
  var DEFAULTS = { fontSize: defaultOf('fontSize', 17), lineHeight: defaultOf('lineHeight', 1.8), contentWidth: defaultOf('contentWidth', 750) };

  function clampSetting(key, value) {
    var range = RANGES[key];
    var n = Number(value);
    if (!isFinite(n)) n = DEFAULTS[key];
    n = Math.min(range.max, Math.max(range.min, n));
    if (key === 'lineHeight') n = Math.round(n * 100) / 100;
    return n;
  }

  function loadSettings() {
    var out = { fontSize: DEFAULTS.fontSize, lineHeight: DEFAULTS.lineHeight, contentWidth: DEFAULTS.contentWidth };
    try {
      var raw = JSON.parse(localStorage.getItem(READER_KEY) || 'null');
      if (raw && typeof raw === 'object') {
        Object.keys(out).forEach(function (key) { out[key] = clampSetting(key, raw[key]); });
      }
    } catch (e) {}
    return out;
  }

  function init() {
    var shell = document.querySelector('[data-article-shell]');
    var body = shell && shell.querySelector('.article-body');
    if (!shell || !body) return function () {};
    var scope = window.__LILL_SSR__ && window.__LILL_SSR__.scope;
    var post = scope && scope.post;
    if (post && window.BHDetail && window.BHDetail.contentTypeOf) {
      var type = window.BHDetail.contentTypeOf(post);
      if (type === 'gallery' || type === 'video') return function () {};
    }
    var destroyed = false;
    var scrollRaf = 0;

    /* ---------- 阅读时长 ---------- */
    var readingEl = shell.querySelector('[data-reading-time]');
    if (readingEl) {
      var text = (body.textContent || '').replace(/\s+/g, ' ').trim();
      var cjk = (text.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
      var latin = (text.replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ').match(/[A-Za-z0-9]+/g) || []).length;
      var minutes = Math.max(1, Math.round((cjk + latin * 0.6) / 360));
      readingEl.textContent = minutes + ' 分钟';
    }

    /* ---------- 阅读设置（字号 / 行高 / 正文宽度） ---------- */
    var settings = loadSettings();
    var settingsBox = shell.querySelector('[data-reader-settings]');
    var feedback = shell.querySelector('[data-reader-feedback]');
    var resetBtn = shell.querySelector('[data-reader-reset]');

    function applySettings() {
      shell.style.setProperty('--reader-font-size', settings.fontSize + 'px');
      shell.style.setProperty('--reader-line-height', String(settings.lineHeight));
      shell.style.setProperty('--reader-content-width', settings.contentWidth + 'px');
      if (settingsBox) {
        Array.prototype.forEach.call(settingsBox.querySelectorAll('[data-reader-setting]'), function (input) {
          var key = input.getAttribute('data-reader-setting');
          input.value = String(settings[key]);
          var out = settingsBox.querySelector('[data-reader-output="' + key + '"]');
          if (out) {
            out.textContent = key === 'fontSize' ? settings.fontSize + ' px'
              : key === 'contentWidth' ? settings.contentWidth + ' px'
              : settings.lineHeight.toFixed(2);
          }
        });
      }
    }
    function saveSettings() {
      try { localStorage.setItem(READER_KEY, JSON.stringify(settings)); } catch (e) {}
    }
    applySettings();
    if (settingsBox) {
      Array.prototype.forEach.call(settingsBox.querySelectorAll('[data-reader-setting]'), function (input) {
        input.addEventListener('input', function () {
          var key = input.getAttribute('data-reader-setting');
          settings[key] = clampSetting(key, input.value);
          applySettings();
          saveSettings();
        });
      });
    }
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        settings = { fontSize: DEFAULTS.fontSize, lineHeight: DEFAULTS.lineHeight, contentWidth: DEFAULTS.contentWidth };
        applySettings();
        saveSettings();
        say('已恢复默认阅读设置');
      });
    }

    /* ---------- 分享 / 打印 ---------- */
    function say(message) {
      if (!feedback) return;
      feedback.textContent = message;
      clearTimeout(say._timer);
      say._timer = setTimeout(function () { if (feedback) feedback.textContent = ''; }, 2600);
    }
    function copyLink(url) {
      return new Promise(function (resolve) {
        var settled = false;
        function finish(ok) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(ok);
        }
        // Some embedded browsers leave the clipboard promise pending without a
        // permission prompt; fall back to execCommand so the share button always answers.
        var timer = setTimeout(function () { finish(legacyCopy(url)); }, 600);
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(function () { finish(true); }, function () { finish(legacyCopy(url)); });
        } else {
          finish(legacyCopy(url));
        }
      });
    }
    function legacyCopy(url) {
      try {
        var ta = document.createElement('textarea');
        ta.value = url;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch (e) { return false; }
    }
    var shareBtn = shell.querySelector('[data-article-share]');
    if (shareBtn) {
      shareBtn.addEventListener('click', function () {
        var tools = shell.querySelector('[data-reader-tools]');
        var title = (tools && tools.getAttribute('data-share-title')) || document.title;
        var url = location.href;
        if (navigator.share) {
          navigator.share({ title: title, url: url }).then(function () { say('已分享'); }).catch(function (err) {
            if (err && err.name === 'AbortError') return;
            copyLink(url).then(function (ok) { say(ok ? '链接已复制' : '分享失败，请复制地址栏链接'); });
          });
          return;
        }
        copyLink(url).then(function (ok) { say(ok ? '链接已复制' : '复制失败，请复制地址栏链接'); });
      });
    }
    var printBtn = shell.querySelector('[data-article-print]');
    if (printBtn) printBtn.addEventListener('click', function () { window.print(); });

    /* ---------- 目录生成 / 滚动高亮 / 移动端抽屉 ---------- */
    var toc = shell.querySelector('[data-article-toc]');
    var tocList = toc && toc.querySelector('[data-toc-list]');
    var tocToggle = shell.querySelector('[data-toc-toggle]');
    var tocBackdrop = shell.querySelector('[data-toc-backdrop]');
    var headings = Array.prototype.slice.call(body.querySelectorAll('h2, h3'));
    var tocLinks = [];
    if (toc && tocList && headings.length) {
      var navHtml = '';
      headings.forEach(function (heading, index) {
        if (!heading.id) heading.id = 'article-section-' + (index + 1);
        var level = heading.tagName === 'H2' ? 2 : 3;
        var label = (heading.textContent || '').trim();
        if (!label) return;
        navHtml += '<a href="#' + heading.id.replace(/"/g, '&quot;') + '" data-level="' + level + '">' + label.replace(/[<>&]/g, function (c) { return ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]; }) + '</a>';
      });
      tocList.innerHTML = navHtml;
      toc.hidden = false;
      toc.removeAttribute('aria-hidden');
      if (tocToggle) { tocToggle.hidden = false; tocToggle.removeAttribute('aria-hidden'); }
      shell.classList.add('has-toc');
      tocLinks = Array.prototype.slice.call(tocList.querySelectorAll('a'));
    }

    function setTocOpen(open) {
      if (!toc || !tocToggle) return;
      toc.classList.toggle('is-open', open);
      if (tocBackdrop) {
        tocBackdrop.classList.toggle('is-open', open);
        tocBackdrop.hidden = !open;
        tocBackdrop.tabIndex = open ? 0 : -1;
      }
      tocToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      tocToggle.setAttribute('aria-label', open ? '关闭文章目录' : '打开文章目录');
      if (open) {
        var first = tocLinks[0];
        if (first && window.matchMedia('(max-width: 1320px)').matches) first.focus({ preventScroll: true });
      }
    }
    if (tocToggle) {
      tocToggle.addEventListener('click', function () {
        setTocOpen(!(toc && toc.classList.contains('is-open')));
      });
    }
    if (tocBackdrop) tocBackdrop.addEventListener('click', function () { setTocOpen(false); });
    if (tocList) {
      tocList.addEventListener('click', function (event) {
        var link = event.target && event.target.closest ? event.target.closest('a[href^="#"]') : null;
        if (!link) return;
        var id = decodeURIComponent(link.getAttribute('href').slice(1));
        var target = id && document.getElementById(id);
        if (!target) return;
        event.preventDefault();
        setTocOpen(false);
        target.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
        if (history.replaceState) history.replaceState(history.state, '', '#' + id);
      });
    }
    function onKeydown(event) {
      if (event.key === 'Escape' && toc && toc.classList.contains('is-open')) setTocOpen(false);
    }
    document.addEventListener('keydown', onKeydown);

    var progressBar = document.querySelector('[data-reading-progress]');
    var progressWrap = document.querySelector('.reading-progress');
    var activeId = '';
    var ticking = false;
    function updateScrollUi() {
      ticking = false;
      scrollRaf = 0;
      if (destroyed) return;
      var scrollY = window.scrollY || window.pageYOffset || 0;
      var vh = window.innerHeight || 1;
      var rect = body.getBoundingClientRect();
      var bodyTop = rect.top + scrollY;
      var bodyHeight = Math.max(1, rect.height);
      var ratio = Math.min(1, Math.max(0, (scrollY + vh * 0.42 - bodyTop) / bodyHeight));
      if (progressBar) progressBar.style.transform = 'scaleX(' + ratio.toFixed(4) + ')';
      if (progressWrap) progressWrap.classList.toggle('is-visible', scrollY > 24);

      if (tocLinks.length) {
        var probe = scrollY + vh * 0.32;
        var current = headings[0];
        for (var i = 0; i < headings.length; i++) {
          if (headings[i].getBoundingClientRect().top + scrollY <= probe) current = headings[i];
          else break;
        }
        var id = current && current.id;
        if (id !== activeId) {
          activeId = id || '';
          tocLinks.forEach(function (link) {
            var on = link.getAttribute('href') === '#' + activeId;
            link.classList.toggle('is-active', on);
            if (on) link.setAttribute('aria-current', 'location');
            else link.removeAttribute('aria-current');
          });
        }
      }
    }
    function onScroll() {
      if (ticking || destroyed) return;
      ticking = true;
      scrollRaf = requestAnimationFrame(updateScrollUi);
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    updateScrollUi();

    return function cleanup() {
      destroyed = true;
      ticking = false;
      if (scrollRaf) cancelAnimationFrame(scrollRaf);
      clearTimeout(say._timer);
      document.removeEventListener('keydown', onKeydown);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (toc && toc.classList.contains('is-open')) setTocOpen(false);
      shell.classList.remove('has-toc');
    };
  }

  function mount() {
    return init();
  }

  window.BHArticleReader = { mount: mount };

  if (!window.__BH_PJAX_DEFER_AUTO__) {
    var auto = function () {
      var res = mount();
      if (window.BHPjax && window.BHPjax.track) window.BHPjax.track(res);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto, { once: true });
    else auto();
  }
})();
