/* ==========================================================================
   Matrix · 全套独立模板页运行时 v1.3.0
   支持：文章 / 相册 / 豆瓣 / 番剧 / 友链 / 说说 / 音乐（含 LED 频谱与歌词）/ 视频（B站+抖音）/ 归档 / 关于
   ========================================================================== */
(function () {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtDate(raw) {
    var s = String(raw || '').slice(0, 10);
    return s ? s.replace(/-/g, '.') : '';
  }

  function parseFields(p) {
    var f = {};
    try {
      if (p && typeof p.fields === 'string' && p.fields.trim()) f = JSON.parse(p.fields) || {};
      else if (p && p.fields && typeof p.fields === 'object') f = p.fields;
    } catch (_) {}
    if (p && p.theme_fields && typeof p.theme_fields === 'object') f = Object.assign({}, f, p.theme_fields);
    return f;
  }

  /* 内容形态只看文章分类：说说 / 相册 / 影像 都是普通文章分类 */
  function contentTypeOf(p) {
    var cat = String((p && p.category_slug) || '').toLowerCase();
    if (['moments', 'moment'].indexOf(cat) >= 0) return 'moment';
    if (['gallery', 'photos', 'album'].indexOf(cat) >= 0) return 'gallery';
    if (['videos', 'video'].indexOf(cat) >= 0) return 'video';
    return 'post';
  }

  var activeCleanups = [];
  function registerCleanup(fn) {
    if (typeof fn === 'function') activeCleanups.push(fn);
  }
  function runCleanups() {
    while (activeCleanups.length) {
      var fn = activeCleanups.pop();
      try { fn(); } catch (_) {}
    }
  }

  function refreshVisuals() {
    if (typeof window.MXRefreshDither === 'function') window.MXRefreshDither();
  }

  function fetchJson(url) {
    return fetch(url, { credentials: 'same-origin' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function fetchPosts() {
    return fetchJson('/api/v1/posts?pageSize=200&full=1').then(function (j) {
      var d = j && j.data;
      return Array.isArray(d) ? d : ((d && d.items) || []);
    }).catch(function () { return []; });
  }

  function fetchMoments() {
    return fetchJson('/api/v1/moments?pageSize=50').then(function (j) {
      var d = j && j.data;
      return Array.isArray(d) ? d : ((d && d.items) || []);
    }).catch(function () { return []; });
  }

  function postCardHtml(p) {
    var url = p.url || p.permalink || p.route || ('/post/' + encodeURIComponent(p.slug || p.id || ''));
    var slug = p.slug || p.id || 'post';
    var catSlug = p.category_slug || 'default';
    var catName = p.category_name || '';
    var excerpt = String(p.excerpt || '').replace(/\s+/g, ' ').trim();
    if (excerpt.length > 140) excerpt = excerpt.slice(0, 140) + '…';
    var cover = p.cover_image || '';
    var rightHtml = cover
      ? '<a class="mx-card-thumb" href="' + esc(url) + '" tabindex="-1" aria-hidden="true"><img src="' + esc(cover) + '" alt="' + esc(p.title || '') + '" loading="lazy" decoding="async" referrerpolicy="no-referrer"></a>'
      : '<a class="mx-card-badge" href="' + esc(url) + '" tabindex="-1" aria-hidden="true" data-mx-glyph="' + esc(catName || '文') + '"></a>';
    return '<article class="mx-card' + (cover ? ' has-cover' : '') + '" data-mx-dither-card data-mx-seed="' + esc(slug) + '" data-mx-cat="' + esc(catSlug) + '">' +
      '<div class="mx-card-dither" aria-hidden="true"></div>' +
      '<div class="mx-card-body">' +
        '<div class="mx-card-meta">' +
          '<time class="mx-mono">' + esc(fmtDate(p.published_at || p.created_at || p.date)) + '</time>' +
          (catName ? '<a class="mx-cat-chip" href="/category/' + esc(catSlug) + '">' + esc(catName) + '</a>' : '') +
          (p.view_count ? '<span class="mx-mono mx-muted">' + Number(p.view_count) + ' 阅读</span>' : '') +
        '</div>' +
        '<h2 class="mx-card-title"><a href="' + esc(url) + '">' + esc(p.title || '') + '</a></h2>' +
        (excerpt ? '<p class="mx-card-excerpt">' + esc(excerpt) + '</p>' : '') +
      '</div>' +
      rightHtml +
    '</article>';
  }

  /* ==================== 1. 文章汇总页 (page-articles) ==================== */
  function initArticles(root) {
    var catsEl = root.querySelector('[data-mx-art-cats]');
    var listEl = root.querySelector('[data-mx-art-list]');
    var searchEl = root.querySelector('[data-mx-art-search]');
    var countEl = document.querySelector('[data-mx-articles-count]');
    var state = { cat: 'all', q: '', sort: 'desc', view: 'card', posts: [] };

    function render() {
      var list = state.posts.filter(function (p) {
        if (state.cat !== 'all' && (p.category_slug || '') !== state.cat) return false;
        if (state.q) {
          var hay = ((p.title || '') + ' ' + (p.excerpt || '') + ' ' + (p.category_name || '')).toLowerCase();
          if (hay.indexOf(state.q) === -1) return false;
        }
        return true;
      }).sort(function (a, b) {
        var ta = Date.parse(a.published_at || a.created_at || '') || 0;
        var tb = Date.parse(b.published_at || b.created_at || '') || 0;
        return state.sort === 'asc' ? ta - tb : tb - ta;
      });

      if (countEl) countEl.textContent = list.length + ' 篇';
      if (!list.length) {
        listEl.innerHTML = '<div class="mx-empty"><p>没有匹配的文章。</p></div>';
        return;
      }
      if (state.view === 'list') {
        listEl.innerHTML = '<div class="mx-group-panel"><div class="mx-group-list">' +
          list.map(function (p) {
            var url = p.url || p.permalink || p.route || '#';
            return '<a class="mx-pill-row" href="' + esc(url) + '" data-mx-dither-card data-mx-seed="' + esc(p.slug || p.id) + '" data-mx-cat="' + esc(p.category_slug || 'post') + '">' +
              '<div class="mx-card-dither" aria-hidden="true"></div>' +
              '<span class="mx-pill-row-title">' + esc(p.title || '') + '</span>' +
              '<time class="mx-pill-row-date mx-mono">' + esc(fmtDate(p.published_at || p.created_at)) + '</time>' +
            '</a>';
          }).join('') +
        '</div></div>';
      } else {
        listEl.innerHTML = list.map(postCardHtml).join('');
      }
      refreshVisuals();
    }

    fetchPosts().then(function (all) {
      state.posts = all.filter(function (p) { return contentTypeOf(p) === 'post'; });
      var catMap = {};
      state.posts.forEach(function (p) {
        var s = p.category_slug || 'uncategorized';
        var n = p.category_name || '未分类';
        if (!catMap[s]) catMap[s] = { slug: s, name: n, count: 0 };
        catMap[s].count++;
      });
      var pills = ['<button type="button" class="mx-pill is-active" data-cat="all">全部 <span class="mx-menu-count mx-mono">' + state.posts.length + '</span></button>'];
      Object.keys(catMap).forEach(function (k) {
        var c = catMap[k];
        pills.push('<button type="button" class="mx-pill" data-cat="' + esc(c.slug) + '">' + esc(c.name) + ' <span class="mx-menu-count mx-mono">' + c.count + '</span></button>');
      });
      if (catsEl) {
        catsEl.innerHTML = pills.join('');
        catsEl.addEventListener('click', function (e) {
          var b = e.target.closest('button[data-cat]');
          if (!b) return;
          state.cat = b.getAttribute('data-cat');
          Array.prototype.forEach.call(catsEl.querySelectorAll('button'), function (x) { x.classList.toggle('is-active', x === b); });
          render();
        });
      }
      render();
    });

    if (searchEl) {
      searchEl.addEventListener('input', function () {
        state.q = searchEl.value.trim().toLowerCase();
        render();
      });
    }
    Array.prototype.forEach.call(root.querySelectorAll('[data-mx-art-sort]'), function (b) {
      b.addEventListener('click', function () {
        state.sort = b.getAttribute('data-mx-art-sort');
        Array.prototype.forEach.call(root.querySelectorAll('[data-mx-art-sort]'), function (x) { x.classList.toggle('is-active', x === b); });
        render();
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-mx-art-view]'), function (b) {
      b.addEventListener('click', function () {
        state.view = b.getAttribute('data-mx-art-view');
        Array.prototype.forEach.call(root.querySelectorAll('[data-mx-art-view]'), function (x) { x.classList.toggle('is-active', x === b); });
        render();
      });
    });
  }

  /* ==================== 2. 相册页 (page-gallery / page-albums) ==================== */
  function openLightbox(photos, idx) {
    var cur = Math.max(0, Math.min(photos.length - 1, idx || 0));
    var box = document.createElement('div');
    box.className = 'mx-lightbox';
    box.innerHTML =
      '<div class="mx-lightbox-backdrop" data-lb-close></div>' +
      '<div class="mx-lightbox-body">' +
        '<img data-lb-img alt="">' +
        '<div class="mx-lightbox-bar">' +
          '<span class="mx-mono" data-lb-cap></span>' +
          '<div class="mx-lightbox-acts">' +
            '<button type="button" class="mx-action-pill" data-lb-prev>上一张</button>' +
            '<button type="button" class="mx-action-pill" data-lb-next>下一张</button>' +
            '<button type="button" class="mx-action-pill" data-lb-close>关闭</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(box);
    var img = box.querySelector('[data-lb-img]');
    var cap = box.querySelector('[data-lb-cap]');
    function show(i) {
      cur = (i + photos.length) % photos.length;
      var ph = photos[cur];
      img.src = ph.url;
      cap.textContent = (cur + 1) + ' / ' + photos.length + (ph.title ? ' · ' + ph.title : '');
    }
    show(cur);
    function close() {
      document.removeEventListener('keydown', onKey);
      box.remove();
    }
    function onKey(e) {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft') show(cur - 1);
      else if (e.key === 'ArrowRight') show(cur + 1);
    }
    document.addEventListener('keydown', onKey);
    box.addEventListener('click', function (e) {
      if (e.target.closest('[data-lb-close]')) close();
      else if (e.target.closest('[data-lb-prev]')) show(cur - 1);
      else if (e.target.closest('[data-lb-next]')) show(cur + 1);
    });
  }

  function initGallery(root) {
    var host = root.querySelector('[data-mx-gallery-host]');
    var countEl = document.querySelector('[data-mx-gallery-count]');
    var demoAlbums = [
      {
        title: '海与山谷', desc: '沿着海岸与山谷慢慢走，风把云吹得很低。', date: '2026.11',
        photos: [
          { url: '/themes/blackh/assets/samples/photo-1.jpg', title: '退潮后的湿石阶' },
          { url: '/themes/blackh/assets/samples/photo-2.jpg', title: '雾里的山谷' },
          { url: '/themes/blackh/assets/samples/photo-3.jpg', title: '午后林间光' },
          { url: '/themes/blackh/assets/samples/photo-4.jpg', title: '黄昏海平线' }
        ]
      },
      {
        title: '城市夜色与咖啡', desc: '天黑以后，窗玻璃里反出街灯和杯口热气。', date: '2026.10',
        photos: [
          { url: '/themes/blackh/assets/samples/art-night-city.jpg', title: '夜航街道' },
          { url: '/themes/blackh/assets/samples/art-warm-coffee.jpg', title: '手冲与旧木桌' },
          { url: '/themes/blackh/assets/samples/art-bright-desk.jpg', title: '清晨书桌' }
        ]
      },
      {
        title: '秋日森林与日落', desc: '把路过的好天气装进点阵相纸里。', date: '2026.09',
        photos: [
          { url: '/themes/blackh/assets/samples/art-vivid-forest.jpg', title: '深林溪水' },
          { url: '/themes/blackh/assets/samples/art-red-autumn.jpg', title: '十月枫红' },
          { url: '/themes/blackh/assets/samples/art-warm-sunset.jpg', title: '余晖' }
        ]
      }
    ];

    function renderAlbums(albums, activeIdx) {
      var totalPhotos = albums.reduce(function (s, a) { return s + a.photos.length; }, 0);
      if (countEl) countEl.textContent = albums.length + ' 本 · ' + totalPhotos + ' 张';

      if (typeof activeIdx === 'number' && albums[activeIdx]) {
        var al = albums[activeIdx];
        host.innerHTML =
          '<div class="mx-album-top">' +
            '<button type="button" class="mx-action-pill" data-mx-album-back>← 返回全部相册</button>' +
            '<div class="mx-album-title-group"><strong>' + esc(al.title) + '</strong><span class="mx-mono mx-muted">' + al.photos.length + ' 张</span></div>' +
          '</div>' +
          '<div class="mx-photo-grid">' +
            al.photos.map(function (ph, i) {
              return '<button type="button" class="mx-photo-tile" data-mx-open-photo="' + i + '">' +
                '<img src="' + esc(ph.url) + '" alt="' + esc(ph.title || al.title) + '" loading="lazy" decoding="async">' +
                (ph.title ? '<span class="mx-photo-cap">' + esc(ph.title) + '</span>' : '') +
              '</button>';
            }).join('') +
          '</div>';
        host.querySelector('[data-mx-album-back]').addEventListener('click', function () { renderAlbums(albums, null); });
        Array.prototype.forEach.call(host.querySelectorAll('[data-mx-open-photo]'), function (btn) {
          btn.addEventListener('click', function () { openLightbox(al.photos, Number(btn.getAttribute('data-mx-open-photo'))); });
        });
        return;
      }

      host.innerHTML = '<div class="mx-albums-grid">' + albums.map(function (al, i) {
        var cover = al.photos[0] ? al.photos[0].url : '';
        return '<button type="button" class="mx-album-card" data-mx-open-album="' + i + '" data-mx-dither-card data-mx-seed="al-' + i + '-' + esc(al.title) + '" data-mx-cat="gallery">' +
          '<div class="mx-card-dither" aria-hidden="true"></div>' +
          '<div class="mx-album-cover">' + (cover ? '<img src="' + esc(cover) + '" alt="' + esc(al.title) + '" loading="lazy" decoding="async">' : '') + '<span class="mx-album-badge mx-mono">' + al.photos.length + 'P</span></div>' +
          '<div class="mx-album-info"><strong>' + esc(al.title) + '</strong>' + (al.desc ? '<p>' + esc(al.desc) + '</p>' : '') + '</div>' +
        '</button>';
      }).join('') + '</div>';
      Array.prototype.forEach.call(host.querySelectorAll('[data-mx-open-album]'), function (btn) {
        btn.addEventListener('click', function () { renderAlbums(albums, Number(btn.getAttribute('data-mx-open-album'))); });
      });
      refreshVisuals();
    }

    fetchPosts().then(function (all) {
      var galleryPosts = all.filter(function (p) { return contentTypeOf(p) === 'gallery'; });
      var albums = [];
      galleryPosts.forEach(function (p) {
        var f = parseFields(p);
        var photos = [];
        if (f.xGalleryPhotos) {
          var arr = f.xGalleryPhotos;
          if (typeof arr === 'string') { try { arr = JSON.parse(arr); } catch (_) { arr = []; } }
          if (Array.isArray(arr)) arr.forEach(function (x) { if (x && x.url) photos.push({ url: x.url, title: x.title || '' }); });
        }
        if (!photos.length && (p.cover_image || f.xGalleryCover)) {
          photos.push({ url: p.cover_image || f.xGalleryCover, title: p.title || '' });
        }
        if (photos.length) albums.push({ title: p.title || '相册', desc: p.excerpt || '', date: fmtDate(p.published_at), photos: photos });
      });
      renderAlbums(albums.length ? albums : demoAlbums, null);
    });
  }

  /* ==================== 3. 豆瓣 & 番剧页 (page-douban / page-bangumi) ==================== */
  function openMediaDrawer(item) {
    var box = document.createElement('div');
    box.className = 'mx-drawer';
    var tags = (item.tags || []).slice(0, 6).map(function (t) { return '<span class="mx-tag-pill">' + esc(t) + '</span>'; }).join('');
    var pct = typeof item.progressPct === 'number' ? item.progressPct : null;
    box.innerHTML =
      '<div class="mx-search-backdrop" data-dr-close></div>' +
      '<div class="mx-drawer-card" data-mx-dither-card data-mx-seed="dr-' + esc(item.id || item.title) + '" data-mx-cat="' + esc(item.type || 'media') + '">' +
        '<div class="mx-card-dither" aria-hidden="true"></div>' +
        '<div class="mx-drawer-top">' +
          '<img class="mx-drawer-poster" src="' + esc(item.cover || '') + '" alt="' + esc(item.title || '') + '" referrerpolicy="no-referrer">' +
          '<div class="mx-drawer-meta">' +
            '<div class="mx-card-meta">' +
              (item.typeLabel ? '<span class="mx-cat-chip">' + esc(item.typeLabel) + '</span>' : '') +
              (item.statusLabel ? '<span class="mx-pin-chip">' + esc(item.statusLabel) + '</span>' : '') +
              (item.score ? '<span class="mx-mono mx-score">★ ' + esc(item.score) + '</span>' : '') +
            '</div>' +
            '<h2>' + esc(item.title || '') + '</h2>' +
            (item.origTitle && item.origTitle !== item.title ? '<p class="mx-muted mx-mono" style="font-size:12px;margin:2px 0 8px">' + esc(item.origTitle) + '</p>' : '') +
            (item.subtitle ? '<p class="mx-drawer-sub">' + esc(item.subtitle) + '</p>' : '') +
            (pct !== null && item.progress ? '<div class="mx-prog-wrap"><div class="mx-prog-bar"><span style="width:' + Math.max(0, Math.min(100, pct)) + '%"></span></div><span class="mx-mono mx-muted">' + esc(item.progress) + '</span></div>' : '') +
            (tags ? '<div class="mx-tags" style="margin-top:10px">' + tags + '</div>' : '') +
          '</div>' +
        '</div>' +
        (item.comment ? '<blockquote class="mx-drawer-quote">' + esc(item.comment) + '</blockquote>' : '') +
        (item.summary ? '<p class="mx-drawer-sum">' + esc(item.summary) + '</p>' : '') +
        '<div class="mx-drawer-foot">' +
          (item.url ? '<a class="mx-submit-btn" href="' + esc(item.url) + '" target="_blank" rel="noopener noreferrer">前往原站</a>' : '<span></span>') +
          '<button type="button" class="mx-action-pill" data-dr-close>关闭</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(box);
    refreshVisuals();
    function close() { document.removeEventListener('keydown', onK); box.remove(); }
    function onK(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onK);
    box.addEventListener('click', function (e) { if (e.target.closest('[data-dr-close]')) close(); });
  }

  function initMedia(root) {
    var kind = root.getAttribute('data-mx-media-kind') || 'douban';
    var grid = root.querySelector('[data-mx-media-grid]');
    var countEl = document.querySelector('[data-mx-media-count]');
    var searchEl = root.querySelector('[data-mx-media-search]');
    var typeBar = root.querySelector('[data-mx-media-types]');
    var statusBar = root.querySelector('[data-mx-media-statuses]');
    var state = { type: 'all', status: 'all', q: '', items: [] };

    function render() {
      var list = state.items.filter(function (it) {
        if (state.type !== 'all' && (it.type || '') !== state.type) return false;
        if (state.status !== 'all' && (it.status || '') !== state.status) return false;
        if (state.q) {
          var hay = ((it.title || '') + ' ' + (it.origTitle || '') + ' ' + (it.subtitle || '') + ' ' + (it.tags || []).join(' ')).toLowerCase();
          if (hay.indexOf(state.q) === -1) return false;
        }
        return true;
      });
      if (countEl) countEl.textContent = list.length + ' 部';
      if (!list.length) {
        grid.innerHTML = '<div class="mx-empty"><p>没有找到符合条件的记录。</p></div>';
        return;
      }
      grid.innerHTML = list.map(function (it, idx) {
        var pct = kind === 'bangumi' && typeof it.progressPct === 'number' ? it.progressPct : null;
        return '<button type="button" class="mx-poster-card" data-mx-media-idx="' + idx + '">' +
          '<div class="mx-poster-img-wrap">' +
            '<img src="' + esc(it.cover || '') + '" alt="' + esc(it.title || '') + '" loading="lazy" decoding="async" referrerpolicy="no-referrer">' +
            (it.score ? '<span class="mx-poster-score mx-mono">' + esc(it.score) + '</span>' : '') +
            (it.statusLabel ? '<span class="mx-poster-status">' + esc(it.statusLabel) + '</span>' : '') +
            (pct !== null ? '<span class="mx-poster-prog"><i style="width:' + Math.max(0, Math.min(100, pct)) + '%"></i></span>' : '') +
          '</div>' +
          '<strong class="mx-poster-title">' + esc(it.title || '') + '</strong>' +
          '<span class="mx-poster-sub mx-mono">' + esc(it.progress || it.year || it.typeLabel || '') + '</span>' +
        '</button>';
      }).join('');
      Array.prototype.forEach.call(grid.querySelectorAll('[data-mx-media-idx]'), function (btn) {
        btn.addEventListener('click', function () { openMediaDrawer(list[Number(btn.getAttribute('data-mx-media-idx'))]); });
      });
    }

    if (typeBar) {
      typeBar.addEventListener('click', function (e) {
        var b = e.target.closest('button[data-type]');
        if (!b) return;
        state.type = b.getAttribute('data-type');
        Array.prototype.forEach.call(typeBar.querySelectorAll('button'), function (x) { x.classList.toggle('is-active', x === b); });
        render();
      });
    }
    if (statusBar) {
      statusBar.addEventListener('click', function (e) {
        var b = e.target.closest('button[data-status]');
        if (!b) return;
        state.status = b.getAttribute('data-status');
        Array.prototype.forEach.call(statusBar.querySelectorAll('button'), function (x) { x.classList.toggle('is-active', x === b); });
        render();
      });
    }
    if (searchEl) {
      searchEl.addEventListener('input', function () { state.q = searchEl.value.trim().toLowerCase(); render(); });
    }

    fetchJson('/api/v1/media?kind=' + encodeURIComponent(kind)).then(function (j) {
      var d = j && j.data;
      state.items = Array.isArray(d) ? d : ((d && d.items) || []);
      render();
    }).catch(function () {
      grid.innerHTML = '<div class="mx-empty"><p>同步接口暂不可用，请在主题设置中检查账号配置。</p></div>';
    });
  }

  /* ==================== 4. 友链页 (page-friends / page-links) ==================== */
  function initFriends(root) {
    var grid = root.querySelector('[data-mx-friends-grid]');
    var countEl = document.querySelector('[data-mx-friends-count]');
    var raw = (root.getAttribute('data-mx-friends-raw') || '').trim();
    var links = [];
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) links = parsed;
      } catch (_) {
        raw.split(/\r?\n/).forEach(function (line) {
          var t = line.trim();
          if (!t || t.charAt(0) === '#') return;
          var parts = t.split('|').map(function (x) { return x.trim(); });
          if (parts[0] && parts[1]) links.push({ name: parts[0], url: parts[1], desc: parts[2] || '', avatar: parts[3] || '' });
        });
      }
    }
    /* 若配置为空，自动提取正文中的外链列表作为友链 */
    if (!links.length) {
      var prose = root.querySelector('[data-mx-friends-prose]');
      if (prose) {
        Array.prototype.forEach.call(prose.querySelectorAll('a[href^="http"]'), function (a) {
          links.push({ name: a.textContent.trim() || a.hostname, url: a.href, desc: a.title || a.hostname, avatar: '' });
        });
      }
    }
    if (countEl) countEl.textContent = links.length + ' 位朋友';
    if (!links.length) {
      grid.innerHTML = '<div class="mx-empty"><p>还没有配置友链，可在主题设置「友链列表」中添加。</p></div>';
      return;
    }
    grid.innerHTML = links.map(function (lk, i) {
      var host = '';
      try { host = new URL(lk.url).hostname.replace(/^www\./, ''); } catch (_) {}
      var initial = (lk.name || 'F').slice(0, 1).toUpperCase();
      return '<a class="mx-friend-card" href="' + esc(lk.url) + '" target="_blank" rel="noopener noreferrer" data-mx-dither-card data-mx-seed="fr-' + i + '-' + esc(lk.name) + '" data-mx-cat="friends">' +
        '<div class="mx-card-dither" aria-hidden="true"></div>' +
        '<div class="mx-friend-avatar">' + (lk.avatar ? '<img src="' + esc(lk.avatar) + '" alt="' + esc(lk.name) + '" loading="lazy">' : '<span class="mx-mono">' + esc(initial) + '</span>') + '</div>' +
        '<div class="mx-friend-info">' +
          '<strong>' + esc(lk.name) + '</strong>' +
          '<p>' + esc(lk.desc || host) + '</p>' +
        '</div>' +
      '</a>';
    }).join('');
    refreshVisuals();
  }

  /* ==================== 5. 说说模板页 (page-moments / page-moment) ==================== */
  function initMomentsPage(root) {
    var host = root.querySelector('[data-mx-moments-host]');
    var countEl = document.querySelector('[data-mx-moments-count]');
    Promise.all([fetchMoments(), fetchPosts()]).then(function (res) {
      var scope = (window.__LILL_SSR__ && window.__LILL_SSR__.scope) || {};
      var cats = Array.isArray(scope.momentCategories) ? scope.momentCategories : [];
      var catNames = {};
      cats.forEach(function (c) { if (c && c.slug) catNames[c.slug] = c.name || c.slug; });
      var items = (res[0] || []).slice();
      (res[1] || []).forEach(function (p) {
        if (contentTypeOf(p) !== 'moment') return;
        var f = parseFields(p);
        items.push({
          id: p.id,
          kind: 'post',
          permalink: p.url || p.permalink || p.route || '',
          author: p.author_nickname || '薄荷',
          created_at: p.published_at || p.created_at || '',
          content: p.excerpt || f.note || '',
          images: p.cover_image ? [p.cover_image] : [],
          location: '',
          mood: f.mediaMeta || f.note || '',
          cat: f.moment_cat || f.cat || '',
          likes: p.likes || 0,
          comment_count: p.comment_count || 0
        });
      });
      items.sort(function (a, b) {
        return String(b.created_at || '').localeCompare(String(a.created_at || ''));
      });
      var catFilter = '';
      try { catFilter = new URLSearchParams(location.search).get('cat') || ''; } catch (_) {}
      if (catFilter) {
        var fallbackMood = !scope.momentCategoriesCustom;
        items = items.filter(function (m) {
          var slug = String(m.cat || '') || (fallbackMood ? String(m.mood || '') : '');
          return slug === catFilter;
        });
      }
      if (countEl) countEl.textContent = items.length + ' 条';
      if (!items.length) {
        host.innerHTML = '<div class="mx-empty"><p>还没有说说动态。</p></div>';
        return;
      }
      host.innerHTML = items.map(function (m) {
        var catSlug = String(m.cat || '');
        var catName = catSlug ? (catNames[catSlug] || '') : '';
        var showCat = catName && catName !== (m.mood || '');
        var imgs = Array.isArray(m.images) && m.images.length
          ? '<div class="mx-moment-imgs">' + m.images.map(function (src) {
              return '<a href="' + esc(src) + '" target="_blank" rel="noopener"><img src="' + esc(src) + '" alt="" loading="lazy" decoding="async"></a>';
            }).join('') + '</div>'
          : '';
        var foot = m.kind === 'post'
          ? (m.permalink ? '<a class="mx-action-pill" href="' + esc(m.permalink) + '">查看原文 ↗</a>' : '')
          : '<span class="mx-action-pill">♥ ' + Number(m.likes || 0) + '</span>';
        return '<article class="mx-moment-card" data-moment-id="' + esc(m.id || '') + '" data-mx-moment-cat="' + esc(catSlug) + '" data-mx-dither-card data-mx-seed="pm-' + esc(m.id || '') + '" data-mx-cat="moments">' +
          '<div class="mx-card-dither" aria-hidden="true"></div>' +
          '<header class="mx-moment-head">' +
            '<strong>' + esc(m.author || '薄荷') + '</strong>' +
            '<time class="mx-mono mx-muted">' + esc(String(m.created_at || '').slice(0, 16).replace(/-/g, '.')) + '</time>' +
            (showCat ? '<a class="mx-cat-chip mx-cat-chip--cat" href="' + esc((scope.theme && scope.theme.momentsPageUrl) || '/moments') + '?cat=' + encodeURIComponent(catSlug) + '">' + esc(catName) + '</a>' : '') +
            (m.location ? '<span class="mx-cat-chip">' + esc(m.location) + '</span>' : '') +
            (m.mood ? '<span class="mx-cat-chip">' + esc(m.mood) + '</span>' : '') +
          '</header>' +
          '<div class="mx-moment-body">' + esc(m.content || '').replace(/\n/g, '<br>') + '</div>' +
          imgs +
          '<footer class="mx-moment-foot">' +
            foot +
            '<span class="mx-mono mx-muted">' + Number(m.comment_count || 0) + ' 条评论</span>' +
          '</footer>' +
        '</article>';
      }).join('');
      refreshVisuals();
    });
  }

  /* ==================== 6. 音乐室页 (page-music: 真实 Meting + LED 频谱 + 歌词) ==================== */
  function parseLrc(text) {
    var out = [];
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var matches = line.match(/\[(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?\]/g);
      if (!matches) return;
      var txt = line.replace(/\[[^\]]+\]/g, '').trim();
      if (!txt) return;
      matches.forEach(function (m) {
        var p = m.match(/\[(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?\]/);
        var sec = Number(p[1]) * 60 + Number(p[2]) + (p[3] ? Number(p[3].padEnd(3, '0')) / 1000 : 0);
        out.push({ t: sec, text: txt });
      });
    });
    return out.sort(function (a, b) { return a.t - b.t; });
  }

  function fmtSec(s) {
    if (!isFinite(s) || s < 0) return '00:00';
    var m = Math.floor(s / 60), r = Math.floor(s % 60);
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }

  /* 同源 meting 音频走支持 Range + CORS 的代理流，保证 WebAudio AnalyserNode 读到真实无污染 PCM/FFT */
  function resolvePlayableAudio(rawUrl) {
    if (!rawUrl) return { src: '', cors: false };
    try {
      var parsed = new URL(rawUrl, location.origin);
      var sameOrigin = parsed.origin === location.origin;
      var isMetingUrl = /\/meting(?:\.php)?$/i.test(parsed.pathname) && parsed.searchParams.get('type') === 'url';
      if (sameOrigin && isMetingUrl) {
        parsed.searchParams.set('stream', '1');
        parsed.searchParams.set('_v', String(Date.now()));
        return { src: parsed.toString(), cors: true };
      }
      return { src: rawUrl, cors: sameOrigin };
    } catch (_) {
      return { src: rawUrl, cors: false };
    }
  }

  function getMusicEngine() {
    if (window.__MXMusicEngine) return window.__MXMusicEngine;
    var audio = new Audio();
    audio.preload = 'metadata';
    var eng = {
      audio: audio,
      audioCtx: null,
      analyser: null,
      freqData: null,
      tracks: [],
      playlists: [],
      activePlIdx: 0,
      curIdx: -1,
      lrcLines: [],
      curLyric: '',
      listeners: [],
      ensureAnalyser: function () {
        if (eng.analyser) return eng.analyser;
        try {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return null;
          if (!eng.audioCtx) eng.audioCtx = new AC();
          if (eng.audioCtx.state === 'suspended') eng.audioCtx.resume().catch(function () {});
          if (!eng._analyserBound) {
            var srcNode = eng.audioCtx.createMediaElementSource(audio);
            var an = eng.audioCtx.createAnalyser();
            an.fftSize = 1024;
            an.smoothingTimeConstant = 0.72;
            an.minDecibels = -90;
            an.maxDecibels = -20;
            srcNode.connect(an);
            an.connect(eng.audioCtx.destination);
            eng.analyser = an;
            eng.freqData = new Uint8Array(an.frequencyBinCount);
            eng._analyserBound = true;
          }
        } catch (_) {}
        return eng.analyser;
      },
      getSpectrum: function (cols) {
        if (!cols || cols < 1) return new Float32Array(0);
        if (!eng._specCache) eng._specCache = {};
        var st = eng._specCache[cols];
        if (!st) {
          st = eng._specCache[cols] = {
            out: new Float32Array(cols),
            smooth: new Float32Array(cols),
            raw: new Float32Array(cols),
            peak: 0.22
          };
        }
        var out = st.out;
        var smooth = st.smooth;
        var raw = st.raw;
        var playing = !audio.paused && !audio.ended;
        if (!playing || !eng.analyser || !eng.freqData) {
          for (var z = 0; z < cols; z++) { smooth[z] = 0; out[z] = 0; }
          return out;
        }
        /* 纯真实音频 FFT：对数频段映射，无任何合成假波形 */
        eng.analyser.getByteFrequencyData(eng.freqData);
        var bins = eng.freqData.length;
        var sampleRate = (eng.audioCtx && eng.audioCtx.sampleRate) || 44100;
        var fftSize = eng.analyser.fftSize || 1024;
        var binHz = sampleRate / fftSize;
        var minHz = 45;
        var maxHz = Math.min(15000, sampleRate * 0.45);
        var logRatio = Math.log(maxHz / minHz);
        var maxRaw = 0;
        for (var c = 0; c < cols; c++) {
          var f0 = minHz * Math.exp(logRatio * (c / cols));
          var f1 = minHz * Math.exp(logRatio * ((c + 1) / cols));
          var lo = f0 / binHz;
          var hi = f1 / binHz;
          var val = 0;
          if (hi - lo >= 1.2) {
            var i0 = Math.max(0, Math.floor(lo));
            var i1 = Math.min(bins, Math.ceil(hi));
            var peak = 0, sum = 0, n = 0;
            for (var b = i0; b < i1; b++) {
              var fv = eng.freqData[b];
              if (fv > peak) peak = fv;
              sum += fv;
              n++;
            }
            val = n ? (peak * 0.55 + (sum / n) * 0.45) : 0;
          } else {
            var mid = (lo + hi) * 0.5;
            var mi = Math.max(0, Math.min(bins - 2, Math.floor(mid)));
            var frac = Math.max(0, Math.min(1, mid - mi));
            val = eng.freqData[mi] * (1 - frac) + eng.freqData[mi + 1] * frac;
          }
          /* 高频能量天然偏低：按列做轻度倾斜补偿，全宽都随真实音乐起伏 */
          val = (val / 255) * (1 + 0.65 * (c / Math.max(1, cols - 1)));
          raw[c] = val;
          if (val > maxRaw) maxRaw = val;
        }
        /* 慢衰减自动增益：安静段也能看清真实动态，同时避免大音量削顶 */
        st.peak = Math.max(maxRaw, st.peak * 0.985, 0.22);
        var norm = 1 / st.peak;
        for (var c2 = 0; c2 < cols; c2++) {
          var target = raw[c2] * norm;
          target = Math.max(0, target - 0.07) / 0.93;
          target = Math.min(1, Math.pow(target, 0.8));
          var prev = smooth[c2];
          prev += (target - prev) * (target > prev ? 0.62 : 0.16);
          if (prev < 0.015) prev = 0;
          smooth[c2] = prev;
          out[c2] = prev;
        }
        return out;
      },
      emit: function () {
        eng.syncStageLed(true);
        eng.listeners.forEach(function (fn) { try { fn(); } catch (_) {} });
      },
      syncStageLed: function (keepActive) {
        var tr = eng.tracks[eng.curIdx] || eng.tracks[0] || null;
        var playing = !audio.paused && !audio.ended;
        var shouldActive = keepActive || playing;
        if (typeof window.MXRefreshMatrixPanels === 'function') {
          window.MXRefreshMatrixPanels();
        }
        if (!window.MXStageLed) return;
        window.MXStageLed.setMusicState({
          active: shouldActive,
          playing: playing,
          title: tr ? (tr.name || tr.title || 'MUSIC') : '',
          artist: tr ? (tr.artist || tr.author || '') : '',
          lyric: playing ? eng.curLyric : '',
          cover: tr ? (tr.pic || tr.cover || '') : '',
          getSpectrum: eng.getSpectrum,
          onToggle: eng.toggle,
          onPrev: eng.prev,
          onNext: eng.next
        });
      },
      playTrack: function (idx) {
        if (!eng.tracks[idx]) return;
        eng.curIdx = idx;
        var tr = eng.tracks[idx];
        eng.lrcLines = [];
        eng.curLyric = '';
        eng.emit();
        if (tr.lrc) {
          if (/^https?:\/\/|^\//.test(tr.lrc)) {
            fetch(tr.lrc).then(function (r) { return r.text(); }).then(function (txt) {
              if (eng.curIdx !== idx) return;
              eng.lrcLines = parseLrc(txt);
              eng.curLyric = eng.lrcLines.length ? eng.lrcLines[0].text : '';
              eng.emit();
            }).catch(function () {});
          } else {
            eng.lrcLines = parseLrc(tr.lrc);
            eng.curLyric = eng.lrcLines.length ? eng.lrcLines[0].text : '';
            eng.emit();
          }
        }
        if (!tr.url) return;
        var resolved = resolvePlayableAudio(tr.url);
        try {
          if (resolved.cors) audio.crossOrigin = 'anonymous';
          else audio.removeAttribute('crossorigin');
        } catch (_) {}
        audio.src = resolved.src;
        eng.ensureAnalyser();
        if (eng.audioCtx && eng.audioCtx.state === 'suspended') eng.audioCtx.resume().catch(function () {});
        audio.play().catch(function () { eng.emit(); });
      },
      toggle: function () {
        if (eng.curIdx < 0 && eng.tracks.length) { eng.playTrack(0); return; }
        if (audio.paused) {
          eng.ensureAnalyser();
          if (eng.audioCtx && eng.audioCtx.state === 'suspended') eng.audioCtx.resume().catch(function () {});
          audio.play().catch(function () {});
        } else {
          audio.pause();
        }
      },
      prev: function () { if (eng.tracks.length) eng.playTrack((eng.curIdx <= 0 ? eng.tracks.length : eng.curIdx) - 1); },
      next: function () { if (eng.tracks.length) eng.playTrack((eng.curIdx + 1) % eng.tracks.length); },
      pause: function () { if (!audio.paused) audio.pause(); }
    };
    audio.addEventListener('play', function () {
      if (eng.audioCtx && eng.audioCtx.state === 'suspended') eng.audioCtx.resume().catch(function () {});
      eng.emit();
    });
    audio.addEventListener('pause', function () { eng.emit(); });
    audio.addEventListener('ended', function () { if (eng.tracks.length) eng.playTrack((eng.curIdx + 1) % eng.tracks.length); });
    audio.addEventListener('timeupdate', function () {
      var cur = audio.currentTime || 0;
      if (eng.lrcLines.length) {
        var active = eng.lrcLines[0].text;
        for (var i = 0; i < eng.lrcLines.length; i++) {
          if (cur >= eng.lrcLines[i].t) active = eng.lrcLines[i].text;
          else break;
        }
        if (active !== eng.curLyric) {
          eng.curLyric = active;
          eng.syncStageLed(true);
        }
      }
      eng.listeners.forEach(function (fn) { try { fn('time'); } catch (_) {} });
    });
    window.__MXMusicEngine = eng;
    return eng;
  }

  function initMusic(root) {
    var api = root.getAttribute('data-api') || '/api/v1/meting';
    var defServer = root.getAttribute('data-server') || 'netease';
    var rawPlaylists = (root.getAttribute('data-playlists') || '').trim();
    var rawFallback = (root.getAttribute('data-fallback') || '').trim();

    var coverEl = root.querySelector('[data-mx-music-cover]');
    var titleEl = root.querySelector('[data-mx-music-title]');
    var artistEl = root.querySelector('[data-mx-music-artist]');
    var curEl = root.querySelector('[data-mx-music-cur]');
    var durEl = root.querySelector('[data-mx-music-dur]');
    var rangeEl = root.querySelector('[data-mx-music-range]');
    var toggleBtn = root.querySelector('[data-mx-music-toggle]');
    var prevBtn = root.querySelector('[data-mx-music-prev]');
    var nextBtn = root.querySelector('[data-mx-music-next]');
    var lrcEl = root.querySelector('[data-mx-music-lrc]');
    var tabsEl = root.querySelector('[data-mx-music-tabs]');
    var listEl = root.querySelector('[data-mx-music-list]');
    var countEl = root.querySelector('[data-mx-music-count]');
    var statusEl = document.querySelector('[data-mx-music-status]');

    var eng = getMusicEngine();
    var audio = eng.audio;
    var disposed = false;

    function syncUI(kind) {
      if (disposed) return;
      var cur = audio.currentTime || 0, dur = audio.duration || 0;
      if (curEl) curEl.textContent = fmtSec(cur);
      if (durEl) durEl.textContent = fmtSec(dur);
      if (dur > 0 && rangeEl) rangeEl.value = String(Math.round((cur / dur) * 100));
      if (kind === 'time') {
        if (eng.curLyric && lrcEl) lrcEl.innerHTML = '<span>' + esc(eng.curLyric) + '</span>';
        return;
      }
      var on = !audio.paused && !audio.ended;
      root.classList.toggle('is-playing', on);
      if (statusEl) statusEl.textContent = on ? '正在播放 · 点阵联动中' : (eng.curIdx >= 0 ? '已暂停' : '点阵已就绪');
      var tr = eng.tracks[eng.curIdx] || eng.tracks[0];
      if (tr) {
        if (titleEl) titleEl.textContent = tr.name || tr.title || '未知曲目';
        if (artistEl) artistEl.textContent = tr.artist || tr.author || '—';
        if (coverEl) {
          coverEl.innerHTML = (tr.pic || tr.cover)
            ? '<img src="' + esc(tr.pic || tr.cover) + '" alt="" referrerpolicy="no-referrer">'
            : '<span class="mx-mono mx-muted">LED</span>';
        }
      } else {
        if (coverEl) coverEl.innerHTML = '<span class="mx-mono mx-muted">LED</span>';
      }
      Array.prototype.forEach.call(listEl.querySelectorAll('.mx-pill-row'), function (row, i) {
        row.classList.toggle('is-active', i === eng.curIdx);
      });
      if (lrcEl) {
        if (eng.curLyric) lrcEl.innerHTML = '<span>' + esc(eng.curLyric) + '</span>';
        else if (eng.curIdx >= 0) lrcEl.innerHTML = '<span class="mx-muted">纯音乐 / 暂无歌词</span>';
      }
    }

    eng.listeners.push(syncUI);
    registerCleanup(function () {
      disposed = true;
      eng.listeners = eng.listeners.filter(function (fn) { return fn !== syncUI; });
      eng.syncStageLed(false);
    });

    function renderTracks(list) {
      eng.tracks = list || [];
      if (countEl) countEl.textContent = eng.tracks.length + ' 首';
      if (!eng.tracks.length) {
        listEl.innerHTML = '<div class="mx-empty"><p>暂未配置歌单，请在主题设置「音乐室」填写 Meting 歌单。</p></div>';
        return;
      }
      listEl.innerHTML = eng.tracks.map(function (tr, i) {
        return '<button type="button" class="mx-pill-row mx-track-row' + (i === eng.curIdx ? ' is-active' : '') + '" data-mx-track="' + i + '" data-mx-dither-card data-mx-seed="tr-' + i + '-' + esc(tr.name || tr.title) + '" data-mx-cat="music">' +
          '<div class="mx-card-dither" aria-hidden="true"></div>' +
          '<span class="mx-pill-row-title"><b class="mx-mono mx-muted" style="margin-right:10px">' + (i + 1 < 10 ? '0' : '') + (i + 1) + '</b>' + esc(tr.name || tr.title || '未命名') + '</span>' +
          '<span class="mx-pill-row-date">' + esc(tr.artist || tr.author || '') + '</span>' +
        '</button>';
      }).join('');
      Array.prototype.forEach.call(listEl.querySelectorAll('[data-mx-track]'), function (b) {
        b.addEventListener('click', function () { eng.playTrack(Number(b.getAttribute('data-mx-track'))); });
      });
      refreshVisuals();
      syncUI();
      eng.syncStageLed(true);
    }

    function loadPlaylist(pl) {
      listEl.innerHTML = '<div class="mx-empty"><p>正在拉取歌单...</p></div>';
      var q = api + (api.indexOf('?') >= 0 ? '&' : '?') + 'server=' + encodeURIComponent(pl.server || defServer) + '&type=' + encodeURIComponent(pl.type || 'playlist') + '&id=' + encodeURIComponent(pl.id || '');
      fetchJson(q).then(function (arr) {
        if (disposed) return;
        renderTracks(Array.isArray(arr) ? arr : (arr && arr.data || []));
      }).catch(function () {
        if (!disposed) listEl.innerHTML = '<div class="mx-empty"><p>歌单加载失败，请检查 Meting 配置或 Cookie。</p></div>';
      });
    }

    rangeEl.addEventListener('input', function () {
      if (isFinite(audio.duration) && audio.duration > 0) audio.currentTime = (Number(rangeEl.value) / 100) * audio.duration;
    });
    toggleBtn.addEventListener('click', eng.toggle);
    prevBtn.addEventListener('click', eng.prev);
    nextBtn.addEventListener('click', eng.next);

    var playlists = [];
    if (rawPlaylists) {
      try {
        var p = JSON.parse(rawPlaylists);
        if (Array.isArray(p)) playlists = p.filter(function (x) { return x && x.id; });
      } catch (_) {}
    }
    if (playlists.length) {
      eng.playlists = playlists;
      if (playlists.length > 1) {
        tabsEl.hidden = false;
        tabsEl.innerHTML = playlists.map(function (pl, i) {
          return '<button type="button" class="mx-pill' + (i === eng.activePlIdx ? ' is-active' : '') + '" data-pl-idx="' + i + '">' + esc(pl.name || ('歌单 ' + (i + 1))) + '</button>';
        }).join('');
        tabsEl.addEventListener('click', function (e) {
          var b = e.target.closest('button[data-pl-idx]');
          if (!b) return;
          eng.activePlIdx = Number(b.getAttribute('data-pl-idx'));
          Array.prototype.forEach.call(tabsEl.querySelectorAll('button'), function (x) { x.classList.toggle('is-active', x === b); });
          loadPlaylist(playlists[eng.activePlIdx]);
        });
      }
      if (eng.tracks.length) renderTracks(eng.tracks);
      else loadPlaylist(playlists[eng.activePlIdx] || playlists[0]);
    } else if (rawFallback) {
      var fb = [];
      rawFallback.split(/\r?\n/).forEach(function (ln) {
        var p = ln.trim().split('|').map(function (x) { return x.trim(); });
        if (p[0]) fb.push({ name: p[0], artist: p[1] || '', url: p[2] || '', pic: p[3] || '' });
      });
      renderTracks(fb);
    } else {
      renderTracks([]);
    }
  }

  /* ==================== 7. 视频页 (page-videos: 真实 B站 + 抖音点阵放映室) ==================== */
  function embedVideoUrl(rawUrl) {
    var u = String(rawUrl || '').trim();
    if (!u) return { kind: 'none', label: '外链', embed: '', ref: 'strict-origin-when-cross-origin' };
    var parsed;
    try { parsed = new URL(u, location.origin); } catch (_) { return { kind: 'none', label: '外链', embed: '', ref: 'strict-origin-when-cross-origin' }; }
    var host = parsed.hostname.toLowerCase();
    if (/(^|\.)bilibili\.com$/.test(host)) {
      var bm = parsed.pathname.match(/\/(BV[0-9A-Za-z]+)/i);
      var bvid = parsed.searchParams.get('bvid') || (bm && bm[1]);
      if (bvid) return { kind: 'iframe', label: 'B站', embed: 'https://player.bilibili.com/player.html?isOutside=true&bvid=' + encodeURIComponent(bvid) + '&p=1&danmaku=0&high_quality=1&autoplay=1', ref: 'strict-origin-when-cross-origin' };
    }
    if (/(^|\.)douyin\.com$/.test(host)) {
      var dm = parsed.pathname.match(/\/(?:video|share\/video)\/(\d{15,20})/);
      var vid = parsed.searchParams.get('vid') || (dm && dm[1]);
      if (vid) return { kind: 'iframe', label: '抖音', embed: 'https://open.douyin.com/player/video?vid=' + encodeURIComponent(vid), ref: 'unsafe-url' };
    }
    if (/\.(mp4|webm|ogv|m4v)(\?|#|$)/i.test(u)) return { kind: 'native', label: '直链', embed: u, ref: 'strict-origin-when-cross-origin' };
    return { kind: 'none', label: '外链', embed: '', ref: 'strict-origin-when-cross-origin' };
  }

  function initVideos(root) {
    var grid = root.querySelector('[data-mx-video-grid]');
    var stage = root.querySelector('[data-mx-video-stage]');
    var frame = root.querySelector('[data-mx-video-frame]');
    var nowTitle = root.querySelector('[data-mx-video-now-title]');
    var closeBtn = root.querySelector('[data-mx-video-close]');
    var orientBar = root.querySelector('[data-mx-video-orient]');
    var provBar = root.querySelector('[data-mx-video-prov]');
    var searchEl = root.querySelector('[data-mx-video-search]');
    var countEl = document.querySelector('[data-mx-videos-count]');
    var state = { orient: 'all', prov: 'all', q: '', items: [] };

    function openPlayer(it) {
      if (!it || it.emb.kind === 'none') return;
      if (window.__MXMusicEngine && typeof window.__MXMusicEngine.pause === 'function') window.__MXMusicEngine.pause();
      stage.hidden = false;
      stage.classList.toggle('is-portrait', it.orient === 'portrait');
      nowTitle.textContent = it.title + ' · ' + it.emb.label;
      if (it.emb.kind === 'iframe') {
        frame.innerHTML = '<iframe src="' + esc(it.emb.embed) + '" title="' + esc(it.title) + '" frameborder="0" allowfullscreen referrerpolicy="' + esc(it.emb.ref) + '" allow="autoplay; fullscreen; picture-in-picture"></iframe>';
      } else {
        frame.innerHTML = '<video src="' + esc(it.emb.embed) + '" controls autoplay playsinline></video>';
      }
      stage.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    closeBtn.addEventListener('click', function () { stage.hidden = true; frame.innerHTML = ''; });

    function render() {
      var list = state.items.filter(function (it) {
        if (state.orient !== 'all' && it.orient !== state.orient) return false;
        if (state.prov !== 'all' && it.emb.label !== state.prov) return false;
        if (state.q && (it.title + ' ' + it.desc + ' ' + it.emb.label).toLowerCase().indexOf(state.q) === -1) return false;
        return true;
      });
      if (countEl) countEl.textContent = list.length + ' 部';
      if (!list.length) {
        grid.innerHTML = '<div class="mx-empty"><p>没有匹配的视频。</p></div>';
        return;
      }
      grid.innerHTML = list.map(function (it, i) {
        return '<button type="button" class="mx-video-card" data-mx-play-vid="' + i + '" data-mx-dither-card data-mx-seed="vid-' + esc(it.slug || i) + '" data-mx-cat="' + esc(it.emb.label) + '">' +
          '<div class="mx-card-dither" aria-hidden="true"></div>' +
          '<div class="mx-video-thumb">' +
            '<img src="' + esc(it.cover) + '" alt="' + esc(it.title) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer">' +
            '<span class="mx-video-badge">' + esc(it.emb.label) + '</span>' +
            (it.duration ? '<span class="mx-video-dur mx-mono">' + esc(it.duration) + '</span>' : '') +
          '</div>' +
          '<div class="mx-video-meta">' +
            '<strong>' + esc(it.title) + '</strong>' +
            '<span class="mx-mono mx-muted">' + esc(it.date) + ' · ' + (it.orient === 'portrait' ? '9:16 竖屏' : '16:9 横屏') + '</span>' +
          '</div>' +
        '</button>';
      }).join('');
      Array.prototype.forEach.call(grid.querySelectorAll('[data-mx-play-vid]'), function (b) {
        b.addEventListener('click', function () { openPlayer(list[Number(b.getAttribute('data-mx-play-vid'))]); });
      });
      refreshVisuals();
    }

    orientBar.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-orient]');
      if (!b) return;
      state.orient = b.getAttribute('data-orient');
      Array.prototype.forEach.call(orientBar.querySelectorAll('button'), function (x) { x.classList.toggle('is-active', x === b); });
      render();
    });
    searchEl.addEventListener('input', function () { state.q = searchEl.value.trim().toLowerCase(); render(); });

    fetchPosts().then(function (all) {
      var vids = all.filter(function (p) { return contentTypeOf(p) === 'video'; });
      state.items = vids.map(function (p) {
        var f = parseFields(p);
        var url = f.videoUrl || f.videoSrc || f.mediaUrl || '';
        return {
          slug: p.slug || p.id,
          title: p.title || '未命名影像',
          desc: p.excerpt || '',
          cover: p.cover_image || f.videoPoster || '',
          date: fmtDate(p.published_at || p.created_at),
          duration: f.videoDuration || '',
          orient: f.videoOrientation === 'portrait' ? 'portrait' : 'landscape',
          emb: embedVideoUrl(url)
        };
      });
      var provs = {};
      state.items.forEach(function (it) { provs[it.emb.label] = 1; });
      provBar.innerHTML = '<button type="button" class="is-active" data-prov="all">全部来源</button>' +
        Object.keys(provs).map(function (k) { return '<button type="button" data-prov="' + esc(k) + '">' + esc(k) + '</button>'; }).join('');
      provBar.addEventListener('click', function (e) {
        var b = e.target.closest('button[data-prov]');
        if (!b) return;
        state.prov = b.getAttribute('data-prov');
        Array.prototype.forEach.call(provBar.querySelectorAll('button'), function (x) { x.classList.toggle('is-active', x === b); });
        render();
      });
      render();
    });
  }

  /* ==================== 8. 归档单页 (page-archive) ==================== */
  function initArchivePage(root) {
    var host = root.querySelector('[data-mx-archive-host]');
    var countEl = document.querySelector('[data-mx-archive-count]');
    fetchPosts().then(function (all) {
      if (countEl) countEl.textContent = all.length + ' 篇';
      if (!all.length) { host.innerHTML = '<div class="mx-empty"><p>暂无归档记录。</p></div>'; return; }
      var map = {};
      var order = [];
      all.forEach(function (p) {
        var ym = String(p.published_at || p.created_at || '').slice(0, 7) || '未知';
        if (!map[ym]) { map[ym] = []; order.push(ym); }
        map[ym].push(p);
      });
      host.innerHTML = order.map(function (ym) {
        var list = map[ym];
        return '<section class="mx-group-panel"><header class="mx-group-head"><h2 class="mx-group-title mx-mono">' + esc(ym) + '</h2><span class="mx-mono mx-muted">' + list.length + ' 篇</span></header><div class="mx-group-list">' +
          list.map(function (p) {
            var url = p.url || p.permalink || p.route || '#';
            return '<a class="mx-pill-row" href="' + esc(url) + '" data-mx-dither-card data-mx-seed="' + esc(p.slug || p.id) + '" data-mx-cat="' + esc(ym) + '">' +
              '<div class="mx-card-dither" aria-hidden="true"></div>' +
              '<span class="mx-pill-row-title">' + esc(p.title || '') + '</span>' +
              '<time class="mx-pill-row-date mx-mono">' + esc(String(p.published_at || p.created_at || '').slice(5, 10).replace('-', '.')) + '</time>' +
            '</a>';
          }).join('') +
        '</div></section>';
      }).join('');
      refreshVisuals();
    });
  }

  /* ==================== 9. 关于页：Matrix 点阵档案 × OLED LED 肖像 (page-about) ==================== */
  function initAbout(root) {
    var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function pad2(n) { return n < 10 ? '0' + n : String(n); }
    function toHex(r, g, b) {
      return '#' + [r, g, b].map(function (v) { return v.toString(16).padStart(2, '0'); }).join('').toUpperCase();
    }

    var ds = root.dataset || {};
    var user = String(ds.abName || 'BOHE').trim() || 'BOHE';
    var sub = String(ds.abSub || '').trim();
    var statusText = String(ds.abStatus || '正在打磨细节与记录日常').trim();
    var locText = String(ds.abLocation || '中国 · 东八区').trim();
    var roles = String(ds.abRole || '独立博主').split(/[|,，、\r\n]+/).map(function (s) { return s.trim(); }).filter(Boolean);
    var mottos = String(ds.abMotto || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
    var tags = String(ds.abTags || '').split(/[,，\r\n]+/).map(function (s) { return s.split(':')[0].trim(); }).filter(Boolean);
    var avatarUrl = String(ds.abAvatar || '/themes/matrix/assets/avatar-default.jpg').trim();

    var roleOut = root.querySelector('[data-ab-role-out]');
    if (roleOut && roles.length) roleOut.textContent = roles.join(' · ');

    var tagsHost = root.querySelector('[data-ab-tags-host]');
    if (tagsHost) {
      tagsHost.innerHTML = tags.map(function (t) {
        return '<span class="mx-about-tag">' + esc(t) + '</span>';
      }).join('');
    }

    /* 1. 物理 OLED LED 点阵肖像画布（42×42 圆角方形 LED 颗粒阵，支持全彩点阵 / 单色点阵 / 原图） */
    var canvas = root.querySelector('[data-ab-portrait-canvas]');
    var photoBox = root.querySelector('[data-ab-photo]');
    var probeEl = root.querySelector('[data-ab-probe]');
    var portraitCol = root.querySelector('[data-ab-portrait-col]');
    var modeBtns = Array.prototype.slice.call(root.querySelectorAll('[data-ab-mode]'));
    var GRID = 42;
    var initMode = String(ds.abPortraitDefault || 'color');
    var mode = (initMode === 'mono' || initMode === 'photo') ? initMode : 'color';
    var pixels = null; // Float/Uint8 { r, g, b, lum }[]
    var hoverCell = null;
    var revealRow = GRID;
    var revealRaf = 0;

    function syncModeButtons() {
      modeBtns.forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-ab-mode') === mode); });
    }

    function drawPortrait() {
      syncModeButtons();
      if (!canvas) return;
      if (mode === 'photo') {
        canvas.hidden = true;
        if (photoBox) photoBox.hidden = false;
        if (probeEl) probeEl.textContent = 'ORIGINAL · 原图';
        return;
      }
      canvas.hidden = false;
      if (photoBox) photoBox.hidden = true;
      var rect = canvas.getBoundingClientRect();
      var size = Math.max(200, Math.round(rect.width || 272));
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== size * dpr || canvas.height !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }
      var ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var cs = getComputedStyle(document.documentElement);
      var isLight = document.documentElement.getAttribute('data-mx-theme') === 'light';
      var bg = (cs.getPropertyValue('--mx-bg') || (isLight ? '#f3f3f6' : '#09090b')).trim();
      var cellOff = (cs.getPropertyValue('--mx-cell-off') || (isLight ? '#e1e1e8' : '#1c1c21')).trim();
      var accentRgb = (cs.getPropertyValue('--mx-accent-rgb') || '167, 139, 250').trim();

      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, size, size);

      var pad = 10;
      var step = (size - pad * 2) / GRID;
      var cell = Math.max(2.6, step * 0.76);
      var rad = Math.min(2, cell * 0.28);

      for (var y = 0; y < GRID; y++) {
        for (var x = 0; x < GRID; x++) {
          var cx = pad + x * step + (step - cell) * 0.5;
          var cy = pad + y * step + (step - cell) * 0.5;
          var px = pixels && y < revealRow ? pixels[y * GRID + x] : null;
          var dist = hoverCell ? Math.hypot(x - hoverCell.x, y - hoverCell.y) : 99;
          var hoverBoost = dist < 4.5 ? (1 - dist / 4.5) * 0.35 : 0;

          if (!px) {
            ctx.fillStyle = cellOff;
          } else if (mode === 'mono') {
            var intensity = isLight ? (1 - px.norm) : px.norm;
            var alpha = Math.min(1, Math.max(0.06, Math.pow(intensity, 0.85) + hoverBoost));
            if (intensity < 0.08 && hoverBoost === 0) ctx.fillStyle = cellOff;
            else ctx.fillStyle = 'rgba(' + accentRgb + ',' + alpha.toFixed(2) + ')';
          } else {
            if ((!isLight && px.norm < 0.05 && hoverBoost === 0) || (isLight && px.norm > 0.96 && hoverBoost === 0)) {
              ctx.fillStyle = cellOff;
            } else {
              var boost = 1 + hoverBoost;
              var rr = Math.min(255, Math.round((isLight ? px.rL : px.rD) * boost));
              var gg = Math.min(255, Math.round((isLight ? px.gL : px.gD) * boost));
              var bb = Math.min(255, Math.round((isLight ? px.bL : px.bD) * boost));
              ctx.fillStyle = 'rgb(' + rr + ',' + gg + ',' + bb + ')';
            }
          }
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(cx, cy, cell, cell, rad);
          else ctx.rect(cx, cy, cell, cell);
          ctx.fill();
        }
      }
    }

    function playReveal() {
      cancelAnimationFrame(revealRaf);
      if (reduceMotion || mode === 'photo') { revealRow = GRID; drawPortrait(); return; }
      revealRow = 0;
      function stepAnim() {
        revealRow = Math.min(GRID, revealRow + 2);
        drawPortrait();
        if (revealRow < GRID) revealRaf = requestAnimationFrame(stepAnim);
      }
      revealRaf = requestAnimationFrame(stepAnim);
    }

    function setPortraitMode(next) {
      if (['color', 'mono', 'photo'].indexOf(next) < 0) {
        next = mode === 'color' ? 'mono' : (mode === 'mono' ? 'photo' : 'color');
      }
      mode = next;
      if (probeEl && mode !== 'photo') probeEl.textContent = 'LED · ' + GRID + '×' + GRID + ' ' + (mode === 'color' ? 'RGB' : 'MONO');
      drawPortrait();
      return mode;
    }

    var img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = function () {
      try {
        var c = document.createElement('canvas');
        c.width = GRID; c.height = GRID;
        var ctx = c.getContext('2d', { willReadFrequently: true });
        var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        var side = Math.min(w, h);
        ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, GRID, GRID);
        var data = ctx.getImageData(0, 0, GRID, GRID).data;
        var lums = new Float32Array(GRID * GRID), minL = 255, maxL = 0;
        for (var i = 0; i < GRID * GRID; i++) {
          var p = i * 4;
          var lum = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
          lums[i] = lum;
          if (lum < minL) minL = lum;
          if (lum > maxL) maxL = lum;
        }
        var span = Math.max(24, maxL - minL);
        pixels = new Array(GRID * GRID);
        for (var j = 0; j < GRID * GRID; j++) {
          var q = j * 4, r0 = data[q], g0 = data[q + 1], b0 = data[q + 2], avg = (r0 + g0 + b0) / 3;
          var norm = Math.max(0, Math.min(1, (lums[j] - minL) / span));
          pixels[j] = {
            norm: norm,
            rD: Math.max(32, Math.min(255, Math.round((avg + (r0 - avg) * 1.38) * 1.28 + 20))),
            gD: Math.max(32, Math.min(255, Math.round((avg + (g0 - avg) * 1.38) * 1.28 + 20))),
            bD: Math.max(38, Math.min(255, Math.round((avg + (b0 - avg) * 1.38) * 1.28 + 24))),
            rL: Math.max(16, Math.min(210, Math.round((avg + (r0 - avg) * 1.32) * 0.9))),
            gL: Math.max(16, Math.min(206, Math.round((avg + (g0 - avg) * 1.32) * 0.88))),
            bL: Math.max(20, Math.min(216, Math.round((avg + (b0 - avg) * 1.32) * 0.92)))
          };
        }
        if (probeEl && mode !== 'photo') probeEl.textContent = 'LED · ' + GRID + '×' + GRID + ' ' + (mode === 'color' ? 'RGB' : 'MONO');
        playReveal();
      } catch (_) { setPortraitMode('photo'); }
    };
    img.onerror = function () { setPortraitMode('photo'); };
    img.src = avatarUrl;

    modeBtns.forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); setPortraitMode(b.getAttribute('data-ab-mode')); });
    });
    if (canvas) {
      canvas.addEventListener('click', function () { setPortraitMode(); });
      canvas.addEventListener('pointermove', function (e) {
        if (!pixels || mode === 'photo') return;
        var rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        var cx = Math.max(0, Math.min(GRID - 1, Math.floor(((e.clientX - rect.left) / rect.width) * GRID)));
        var cy = Math.max(0, Math.min(GRID - 1, Math.floor(((e.clientY - rect.top) / rect.height) * GRID)));
        hoverCell = { x: cx, y: cy };
        drawPortrait();
        if (probeEl) {
          var isLight = document.documentElement.getAttribute('data-mx-theme') === 'light';
          var p = pixels[cy * GRID + cx];
          var hex = toHex(isLight ? p.rL : p.rD, isLight ? p.gL : p.gD, isLight ? p.bL : p.bD);
          probeEl.innerHTML = 'LED (' + pad2(cx) + ',' + pad2(cy) + ') · <span style="color:' + hex + '">■</span> ' + hex;
        }
      });
      canvas.addEventListener('pointerleave', function () {
        hoverCell = null;
        drawPortrait();
        if (probeEl && mode !== 'photo') probeEl.textContent = 'LED · ' + GRID + '×' + GRID + ' ' + (mode === 'color' ? 'RGB' : 'MONO');
      });
    }
    if (photoBox) photoBox.addEventListener('click', function () { setPortraitMode('color'); });

    // 监听全站明暗或主色变化自动重绘点阵肖像
    if (typeof MutationObserver === 'function') {
      var obs = new MutationObserver(function () { drawPortrait(); });
      obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mx-theme', 'data-mx-accent'] });
      registerCleanup(function () { obs.disconnect(); });
    }
    var onResize = function () { drawPortrait(); };
    window.addEventListener('resize', onResize, { passive: true });
    registerCleanup(function () { cancelAnimationFrame(revealRaf); window.removeEventListener('resize', onResize); });

    /* 2. 实时运行时间 + 本地时钟 */
    var launchStr = String(ds.abLaunch || '').trim();
    var launchTs = /^\d{4}-\d{2}-\d{2}$/.test(launchStr) ? Math.floor(Date.parse(launchStr + 'T00:00:00') / 1000) : 0;
    var uptimeEl = root.querySelector('[data-ab-uptime]');
    var clockEl = root.querySelector('[data-ab-clock]');
    function formatUptime() {
      var nowSec = Math.floor(Date.now() / 1000);
      var diff = Math.max(0, nowSec - (launchTs || (nowSec - 86400)));
      var days = Math.max(1, Math.floor(diff / 86400));
      var hrs = Math.floor((diff % 86400) / 3600);
      var mins = Math.floor((diff % 3600) / 60);
      var secs = diff % 60;
      return days + '天 ' + pad2(hrs) + '时 ' + pad2(mins) + '分 ' + pad2(secs) + '秒';
    }
    function tickClock() {
      var now = new Date();
      if (clockEl) clockEl.textContent = pad2(now.getHours()) + ':' + pad2(now.getMinutes()) + ':' + pad2(now.getSeconds());
      if (uptimeEl && launchTs > 0) uptimeEl.textContent = formatUptime();
    }
    tickClock();
    var clockTimer = setInterval(tickClock, 1000);
    registerCleanup(function () { clearInterval(clockTimer); });

    /* 3. 点赞按钮 */
    var likeBtn = root.querySelector('[data-ab-like]');
    var likeCountEl = root.querySelector('[data-ab-like-count]');
    var likeIcEl = root.querySelector('[data-ab-like-ic]');
    var LIKE_FLAG = 'matrix:aboutLiked', LIKE_NUM = 'matrix:aboutLikes';
    var liked = false, likeCount = 12;
    try {
      liked = localStorage.getItem(LIKE_FLAG) === '1';
      var sn = parseInt(localStorage.getItem(LIKE_NUM) || '', 10);
      if (!isNaN(sn) && sn >= 0) likeCount = sn;
    } catch (_) {}
    function syncLike() {
      if (likeBtn) likeBtn.classList.toggle('is-liked', liked);
      if (likeIcEl) likeIcEl.textContent = liked ? '♥' : '♡';
      if (likeCountEl) likeCountEl.textContent = String(likeCount);
    }
    function triggerLike() {
      if (liked) return { already: true, count: likeCount };
      liked = true; likeCount += 1;
      try { localStorage.setItem(LIKE_FLAG, '1'); localStorage.setItem(LIKE_NUM, String(likeCount)); } catch (_) {}
      syncLike();
      return { already: false, count: likeCount };
    }
    syncLike();
    if (likeBtn) {
      likeBtn.addEventListener('click', function () {
        likeBtn.classList.add('is-pop');
        setTimeout(function () { likeBtn.classList.remove('is-pop'); }, 220);
        triggerLike();
      });
    }

    /* 4. 邮箱一键复制 + 跳留言板 */
    var copyEmailBtn = root.querySelector('[data-ab-copy-email]');
    if (copyEmailBtn) {
      copyEmailBtn.addEventListener('click', function () {
        var em = copyEmailBtn.getAttribute('data-ab-copy-email') || '';
        if (!em || !navigator.clipboard) return;
        navigator.clipboard.writeText(em).then(function () {
          copyEmailBtn.textContent = '已复制 ✓';
          setTimeout(function () { copyEmailBtn.textContent = em; }, 1800);
        }).catch(function () {});
      });
    }
    var scrollCmt = root.querySelector('[data-ab-scroll-comments]');
    if (scrollCmt) {
      scrollCmt.addEventListener('click', function (e) {
        var cmt = document.getElementById('comments');
        if (!cmt) return;
        e.preventDefault();
        cmt.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      });
    }

    /* 5. 拉取真实站点统计 + 24 周点阵活跃图 + 站点足迹时间轴 */
    var liveStats = { posts: 0, moments: 0, videos: 0, words: '0' };
    var milestones = [];
    (function parseMs() {
      var raw = String(ds.abMilestones || '').trim();
      if (!raw) return;
      if (raw.charAt(0) === '[') {
        try {
          var arr = JSON.parse(raw);
          if (Array.isArray(arr)) milestones = arr.map(function (m) {
            return { year: String(m.year || ''), title: String(m.title || ''), desc: String(m.desc || '') };
          }).filter(function (m) { return m.year || m.title; });
        } catch (_) {}
      } else {
        raw.split(/\r?\n/).forEach(function (line) {
          var p = line.split('|').map(function (x) { return x.trim(); });
          if (p[0] || p[1]) milestones.push({ year: p[0] || '', title: p[1] || p[0], desc: p[2] || '' });
        });
      }
    })();

    function renderTimeline(list) {
      var tl = root.querySelector('[data-ab-timeline]');
      if (!tl) return;
      tl.innerHTML = list.map(function (m, idx) {
        return '<li class="mx-tl-item' + (idx === 0 ? ' is-head' : '') + '">' +
          '<span class="mx-tl-dot" aria-hidden="true"></span>' +
          '<div class="mx-tl-body">' +
            '<div class="mx-tl-top"><span class="mx-tl-year mx-mono">' + esc(m.year) + '</span><strong>' + esc(m.title) + '</strong></div>' +
            (m.desc ? '<p>' + esc(m.desc) + '</p>' : '') +
          '</div></li>';
      }).join('');
    }

    Promise.all([fetchPosts(), fetchMoments()]).then(function (res) {
      var posts = res[0], nativeMoments = res[1];
      var postMoments = posts.filter(function (p) { return contentTypeOf(p) === 'moment'; });
      var vids = 0, arts = 0, totalChars = 0, earliest = Date.now(), dayCounts = {};
      function record(rawDate, text) {
        var ms = Date.parse(rawDate || '');
        if (!isNaN(ms) && ms > 0) {
          if (ms < earliest) earliest = ms;
          var d = new Date(ms);
          var dk = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
          dayCounts[dk] = (dayCounts[dk] || 0) + 1;
        }
        var clean = String(text || '').replace(/<[^>]+>/g, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\s+/g, '');
        totalChars += clean.length;
      }
      posts.forEach(function (p) {
        var kind = contentTypeOf(p);
        if (kind === 'video') vids++;
        else if (kind !== 'moment') arts++;
        record(p.published_at || p.created_at, p.content || p.html_content || p.excerpt || p.title);
      });
      postMoments.forEach(function (p) { record(p.published_at || p.created_at, p.excerpt || p.title); });
      nativeMoments.forEach(function (m) { record(m.created_at, m.content); });
      var momentCount = nativeMoments.length + postMoments.length;

      if (!launchTs) launchTs = Math.floor(earliest / 1000);
      liveStats = { posts: arts, moments: momentCount, videos: vids, words: totalChars.toLocaleString('en-US') };
      var setStat = function (k, v) { var el = root.querySelector('[data-ab-stat="' + k + '"]'); if (el) el.textContent = String(v); };
      setStat('posts', arts); setStat('moments', momentCount); setStat('videos', vids); setStat('words', liveStats.words);
      tickClock();

      var heatEl = root.querySelector('[data-ab-heat]');
      if (heatEl) {
        var today = new Date(); today.setHours(0, 0, 0, 0);
        var cells = [];
        for (var w = 23; w >= 0; w--) {
          var end = new Date(today.getTime() - w * 7 * 86400000);
          var start = new Date(end.getTime() - 6 * 86400000);
          var sum = 0;
          for (var d = 0; d < 7; d++) {
            var cur = new Date(start.getTime() + d * 86400000);
            var key = cur.getFullYear() + '-' + pad2(cur.getMonth() + 1) + '-' + pad2(cur.getDate());
            sum += dayCounts[key] || 0;
          }
          var lvl = sum >= 4 ? 4 : sum === 3 ? 3 : sum === 2 ? 2 : sum === 1 ? 1 : 0;
          var tip = pad2(start.getMonth() + 1) + '.' + pad2(start.getDate()) + '–' + pad2(end.getMonth() + 1) + '.' + pad2(end.getDate()) + ' · ' + sum + ' 次更新';
          cells.push('<i class="l-' + lvl + '" title="' + esc(tip) + '"></i>');
        }
        heatEl.innerHTML = cells.join('');
      }

      if (!milestones.length) {
        var nowD = new Date(), launchD = new Date(launchTs * 1000);
        milestones = [
          { year: nowD.getFullYear() + '.' + pad2(nowD.getMonth() + 1), title: '持续打理中 · Matrix 点阵', desc: '已沉淀 ' + arts + ' 篇文章、' + momentCount + ' 条说说与 ' + vids + ' 部影像。' },
          { year: String(launchD.getFullYear()), title: '写下第一段公开记录', desc: '搭起这方独立小站，用点阵记录日常、代码与光影。' }
        ];
      }
      renderTimeline(milestones);
      refreshVisuals();
    });

    /* 6. Matrix 轻量化点阵指令栏 */
    var logEl = root.querySelector('[data-ab-cmd-log]');
    var formEl = root.querySelector('[data-ab-cmd-form]');
    var inputEl = root.querySelector('[data-ab-cmd-input]');
    var cmdHist = [], histIdx = 0;

    function pushLog(cmd, html) {
      if (!logEl) return;
      var row = document.createElement('div');
      row.className = 'mx-cmd-entry';
      row.innerHTML = '<div class="mx-cmd-echo mx-mono"><span>&gt;</span> ' + esc(cmd) + '</div><div class="mx-cmd-res">' + html + '</div>';
      logEl.appendChild(row);
      if (logEl.childElementCount > 12) logEl.firstElementChild.remove();
    }

    function execCmd(raw) {
      var s = String(raw || '').trim();
      if (!s) return;
      cmdHist.push(s); histIdx = cmdHist.length;
      var head = s.split(/\s+/)[0].toLowerCase();
      if (head === 'clear' || head === 'cls') { if (logEl) logEl.innerHTML = ''; return; }
      if (head === 'help' || head === '?') {
        pushLog(s, '<span class="mx-mono">whoami</span> 身份档案 · <span class="mx-mono">stats</span> 站点统计 · <span class="mx-mono">uptime</span> 运行时间 · <span class="mx-mono">mode</span> 切换点阵肖像 · <span class="mx-mono">like</span> 点赞 · <span class="mx-mono">clear</span> 清屏');
        return;
      }
      if (head === 'whoami') {
        pushLog(s, '<strong>' + esc(user) + '</strong> · ' + esc(roles.join(' / ')) + '<br><span class="mx-muted">' + esc(locText + ' · ' + statusText) + '</span>');
        return;
      }
      if (head === 'stats') {
        pushLog(s, '文章 <strong class="mx-mono">' + liveStats.posts + '</strong> · 说说 <strong class="mx-mono">' + liveStats.moments + '</strong> · 影像 <strong class="mx-mono">' + liveStats.videos + '</strong> · 累计 <strong class="mx-mono">' + esc(liveStats.words) + '</strong> 字');
        return;
      }
      if (head === 'uptime') {
        pushLog(s, '已稳定运行 <strong class="mx-mono">' + esc(formatUptime()) + '</strong>');
        return;
      }
      if (head === 'mode' || head === 'ascii' || head === 'matrix') {
        var next = setPortraitMode();
        var names = { color: '全彩点阵 LED', mono: '单色点阵 LED', photo: '原图' };
        pushLog(s, '肖像画布已切换为 <strong>' + esc(names[next] || next) + '</strong>');
        return;
      }
      if (head === 'like') {
        var r = triggerLike();
        pushLog(s, r.already ? '已经点过赞啦（共 <strong class="mx-mono">' + r.count + ' ♥</strong>）' : '收到你的喜欢 +1（共 <strong class="mx-mono">' + r.count + ' ♥</strong>）');
        return;
      }
      pushLog(s, '<span class="mx-muted">未知指令：' + esc(head) + ' — 输入 help 查看可用指令</span>');
    }

    if (formEl && inputEl) {
      formEl.addEventListener('submit', function (e) { e.preventDefault(); var v = inputEl.value; inputEl.value = ''; execCmd(v); });
      inputEl.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowUp' && cmdHist.length) { e.preventDefault(); histIdx = Math.max(0, histIdx - 1); inputEl.value = cmdHist[histIdx] || ''; }
        else if (e.key === 'ArrowDown' && cmdHist.length) { e.preventDefault(); histIdx = Math.min(cmdHist.length, histIdx + 1); inputEl.value = cmdHist[histIdx] || ''; }
      });
    }
    Array.prototype.forEach.call(root.querySelectorAll('[data-ab-exec]'), function (btn) {
      btn.addEventListener('click', function () { execCmd(btn.getAttribute('data-ab-exec') || ''); });
    });
  }

  function bootPages(scope) {
    var root = (scope || document).querySelector('[data-mx-page]');
    if (!root || root.getAttribute('data-mx-booted') === '1') return;
    root.setAttribute('data-mx-booted', '1');
    var kind = root.getAttribute('data-mx-page');
    if (kind === 'articles') initArticles(root);
    else if (kind === 'gallery') initGallery(root);
    else if (kind === 'media') initMedia(root);
    else if (kind === 'friends') initFriends(root);
    else if (kind === 'moments') initMomentsPage(root);
    else if (kind === 'music') initMusic(root);
    else if (kind === 'videos') initVideos(root);
    else if (kind === 'archive') initArchivePage(root);
    else if (kind === 'about') initAbout(root);
  }

  window.MXBootPages = bootPages;
  window.MXCleanupPages = runCleanups;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { bootPages(document); }, { once: true });
  else bootPages(document);
})();
