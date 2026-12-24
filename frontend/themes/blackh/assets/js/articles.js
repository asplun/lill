/* ==========================================================================
   blackH · 文章列表交互引擎 v2.1.0（高信息密度卡片 / 列表双视图）
   - 分类 / 搜索 / 排序 / 卡片与列表视图实时联动（状态持久化）
   - 收藏钮与首页共享 localStorage('bohe-card-likes')
   ========================================================================== */
(function () {
  'use strict';

  var LIKE_KEY = 'bohe-card-likes';
  var VIEW_KEY = 'bohe-articles-view';

  function readLikes() {
    try { return JSON.parse(localStorage.getItem(LIKE_KEY) || '{}') || {}; }
    catch (_) { return {}; }
  }

  function toggleLike(id) {
    var map = readLikes();
    var next = !map[id];
    if (next) map[id] = true;
    else delete map[id];
    try { localStorage.setItem(LIKE_KEY, JSON.stringify(map)); } catch (_) {}
    return next;
  }

  function syncLikeBtn(btn, liked) {
    btn.classList.toggle('is-liked', liked);
    btn.setAttribute('aria-pressed', liked ? 'true' : 'false');
    var svg = btn.querySelector('svg');
    if (svg) svg.setAttribute('fill', liked ? 'currentColor' : 'none');
  }

  function mount() {
    var root = document.querySelector('[data-bh-articles]');
    if (!root) return function () {};

    var ac = new AbortController();
    var grid = root.querySelector('[data-art-grid]');
    var cards = grid ? Array.prototype.slice.call(grid.querySelectorAll('[data-art-card]')) : [];
    var catBtns = Array.prototype.slice.call(root.querySelectorAll('[data-art-cat]'));
    var sortBtns = Array.prototype.slice.call(root.querySelectorAll('[data-art-sort]'));
    var viewBtns = Array.prototype.slice.call(root.querySelectorAll('[data-art-view]'));
    var searchInput = root.querySelector('[data-art-search]');
    var clearBtn = root.querySelector('[data-art-clear]');
    var totalEl = root.querySelector('[data-art-total]');
    var emptyEl = root.querySelector('[data-art-empty]');
    var totalCount = cards.length;

    var activeCat = root.getAttribute('data-initial-cat') || '';
    var activeSort = 'desc';
    var activeView = 'grid';
    try {
      var savedView = localStorage.getItem(VIEW_KEY);
      if (savedView === 'list' || savedView === 'grid') activeView = savedView;
    } catch (_) {}
    var query = '';

    function applyView(v, persist) {
      activeView = v === 'list' ? 'list' : 'grid';
      if (grid) grid.setAttribute('data-view', activeView);
      viewBtns.forEach(function (b) {
        var on = b.getAttribute('data-art-view') === activeView;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-checked', String(on));
      });
      if (persist) {
        try { localStorage.setItem(VIEW_KEY, activeView); } catch (_) {}
      }
    }

    var saved = readLikes();
    cards.forEach(function (card) {
      var btn = card.querySelector('[data-art-like]');
      if (!btn) return;
      var id = btn.getAttribute('data-art-like') || '';
      syncLikeBtn(btn, Boolean(saved[id]));
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        syncLikeBtn(btn, toggleLike(id));
      }, { signal: ac.signal });
    });

    function applyFilters() {
      if (!grid) return;
      var sorted = cards.slice().sort(function (a, b) {
        var pinDiff = Number(b.getAttribute('data-sticky') || 0) - Number(a.getAttribute('data-sticky') || 0);
        if (pinDiff !== 0) return pinDiff;
        var diff = Number(b.getAttribute('data-created') || 0) - Number(a.getAttribute('data-created') || 0);
        return activeSort === 'asc' ? -diff : diff;
      });

      var visible = 0;
      sorted.forEach(function (card) {
        var catMatch = !activeCat || card.getAttribute('data-cat-slug') === activeCat;
        var qMatch = !query || (card.getAttribute('data-search') || '').indexOf(query) !== -1;
        var show = catMatch && qMatch;
        card.hidden = !show;
        if (show) visible++;
        grid.appendChild(card);
      });

      if (totalEl) {
        totalEl.textContent = visible === totalCount
          ? (totalCount + ' 篇')
          : (visible + ' / ' + totalCount + ' 篇');
      }
      if (emptyEl) emptyEl.hidden = visible > 0;
    }

    function setCategory(slug, pushUrl) {
      activeCat = slug || '';
      catBtns.forEach(function (btn) {
        var on = (btn.getAttribute('data-art-cat') || '') === activeCat;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-current', on ? 'true' : 'false');
      });
      if (pushUrl && window.history && window.history.replaceState) {
        try {
          var u = new URL(window.location.href);
          if (activeCat) u.searchParams.set('cat', activeCat);
          else u.searchParams.delete('cat');
          window.history.replaceState(window.history.state, '', u.toString());
        } catch (_) {}
      }
      applyFilters();
    }

    catBtns.forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        if (btn.hasAttribute('data-art-client-filter')) {
          e.preventDefault();
          setCategory(btn.getAttribute('data-art-cat') || '', true);
        }
      }, { signal: ac.signal });
    });

    sortBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var next = btn.getAttribute('data-art-sort') || 'desc';
        if (next === activeSort) return;
        activeSort = next;
        sortBtns.forEach(function (b) {
          var on = b === btn;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-checked', String(on));
        });
        applyFilters();
      }, { signal: ac.signal });
    });

    viewBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        applyView(btn.getAttribute('data-art-view') || 'grid', true);
      }, { signal: ac.signal });
    });

    function syncClear() {
      if (clearBtn) clearBtn.hidden = !(searchInput && searchInput.value.length > 0);
    }

    if (searchInput) {
      searchInput.addEventListener('input', function () {
        query = searchInput.value.trim().toLowerCase();
        syncClear();
        applyFilters();
      }, { signal: ac.signal });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        if (!searchInput) return;
        searchInput.value = '';
        query = '';
        syncClear();
        applyFilters();
        searchInput.focus();
      }, { signal: ac.signal });
    }

    applyView(activeView, false);
    applyFilters();

    window.__BH_ARTICLES = {
      version: '2.1.0',
      total: function () { return totalCount; },
      visible: function () { return cards.filter(function (c) { return !c.hidden; }).length; },
      setCategory: function (s) { setCategory(s, true); },
      setView: function (v) { applyView(v, true); },
      setSort: function (s) {
        activeSort = s === 'asc' ? 'asc' : 'desc';
        sortBtns.forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-art-sort') === activeSort); });
        applyFilters();
      }
    };

    return function cleanup() {
      try { ac.abort(); } catch (_) {}
      if (window.__BH_ARTICLES) window.__BH_ARTICLES = null;
    };
  }

  window.BHArticles = { mount: mount };
})();
