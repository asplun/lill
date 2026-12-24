/* blackH · 单篇文章增强：相册详情 / 视频沉浸式放映室 / 普通文章 note 与首图封面
   详情构建逻辑统一复用 assets/js/detail.js（window.BHDetail）。
   可被 PJAX 重复挂载：mount() 返回清理函数，异步阶段带 generation 令牌防过期写入。 */
(function () {
  'use strict';

  function enhanceStandard(p, f) {
    var note = f.note || f.momentTag || '';
    var h1 = document.querySelector('.article-title');
    if (note && h1 && !document.querySelector('.article-note')) {
      var noteEl = document.createElement('p');
      noteEl.className = 'article-note';
      noteEl.textContent = note;
      h1.insertAdjacentElement('afterend', noteEl);
    }
    var cover = document.querySelector('.article-cover img');
    if (cover && /fallback-mist/.test(cover.getAttribute('src') || '')) {
      var first = document.querySelector('.article-body img');
      if (first) cover.src = first.currentSrc || first.src;
    }
  }

  async function init() {
    var D = window.BHDetail;
    var scope = window.__LILL_SSR__ && window.__LILL_SSR__.scope;
    var p = scope && scope.post;
    if (!p || !D) return;
    var gen = window.BHPjax ? window.BHPjax.generation() : 0;
    var alive = function () {
      return !window.BHPjax || window.BHPjax.isAlive(gen);
    };
    var f = D.parseFields(p);
    var theme = scope.theme || {};
    var type = D.contentTypeOf(p);
    var contentEl = document.querySelector('.article-body');
    var contentHtml = contentEl ? contentEl.innerHTML : '';
    var commentsEl = document.querySelector('#comments');

    if (type === 'gallery') {
      if (!alive()) return;
      await D.renderGalleryDetail({ post: p, fields: f, theme: theme, commentsEl: commentsEl, bodyEl: contentEl });
      return;
    }
    if (type === 'video') {
      var allVideos = await D.loadAllVideoItems(theme);
      if (!alive()) return;
      await D.renderVideoDetail({ post: p, fields: f, theme: theme, commentsEl: commentsEl, contentHtml: contentHtml, allVideos: allVideos });
      return;
    }
    enhanceStandard(p, f);
  }

  function mount() {
    return init().then(function () {
      return function () {};
    });
  }

  window.BHPostEnhance = { mount: mount };

  if (!window.__BH_PJAX_DEFER_AUTO__) {
    var auto = function () {
      var res = mount();
      if (window.BHPjax && window.BHPjax.track) window.BHPjax.track(res);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto, { once: true });
    else auto();
  }
})();
