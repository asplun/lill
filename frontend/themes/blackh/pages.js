/* blackH · lill 内页数据渲染 */
import { parseGallery, parseVideos, parseJsonOrLines, themeAsset } from '/themes/blackh/bridge.js?v=1.8.0';

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function pad2(n) { return n < 10 ? '0' + n : '' + n; }
function fmtDate(raw) {
  var s = String(raw || '').slice(0, 10);
  return s ? s.replace(/-/g, '.') : '';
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
function contentTypeOf(post) {
  var f = parseFields(post);
  var raw = String(f.contentType || f.xContentType || '').trim().toLowerCase();
  if (['post', 'moment', 'gallery', 'video'].indexOf(raw) >= 0) return raw;
  var cat = String(post.category_slug || '').toLowerCase();
  var theme = themeOf();
  var momentSlug = String(theme.momentsCategorySlug || '').trim().toLowerCase();
  if (['moments', 'moment'].indexOf(cat) >= 0 || (momentSlug && cat === momentSlug)) return 'moment';
  if (['gallery', 'photos', 'album'].indexOf(cat) >= 0) return 'gallery';
  if (['videos', 'video'].indexOf(cat) >= 0) return 'video';
  return 'post';
}
function postUrl(p) { return p.route || p.url || p.permalink || '#'; }
function coverOf(p, f) {
  return p.cover_image || f.cover || f.videoPoster || f.xGalleryCover || '/themes/blackh/assets/samples/fallback-mist.jpg';
}
async function api(path) {
  try {
    var res = await fetch(path, { credentials: 'same-origin' });
    if (!res.ok) return null;
    var body = await res.json();
    return body && body.code === 0 ? body.data : null;
  } catch (_) { return null; }
}
var _postsCache = { at: 0, promise: null };
async function loadPosts(force) {
  var now = Date.now();
  if (!force && _postsCache.promise && now - _postsCache.at < 60000) {
    return _postsCache.promise;
  }
  _postsCache.at = now;
  _postsCache.promise = api('/api/v1/posts?pageSize=200&full=1').then(function (data) {
    return data && Array.isArray(data.items) ? data.items : [];
  }).catch(function () {
    _postsCache.promise = null;
    return [];
  });
  return _postsCache.promise;
}
if (typeof window !== 'undefined') window.BHPrefetchPosts = function () { return loadPosts(false); };
function injectScript(src) {
  return new Promise(function (resolve) {
    var s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = resolve;
    document.body.appendChild(s);
  });
}

let activePage = null;
function beginPage() {
  const token = { cancelled: false, gen: 0 };
  token.gen = window.BHPjax ? window.BHPjax.generation() : 0;
  activePage = token;
  if (window.BHPjax && window.BHPjax.track) {
    window.BHPjax.track(function () {
      token.cancelled = true;
      if (activePage === token) activePage = null;
    });
  }
  return token;
}
function pageAlive(token) {
  if (!token || token.cancelled) return false;
  if (window.BHPjax && typeof token.gen === 'number' && !window.BHPjax.isAlive(token.gen)) return false;
  return activePage === token;
}
async function mountRuntime(name, token) {
  if (!pageAlive(token)) return;
  if (window.BHPjax && window.BHPjax.mountExternal) return window.BHPjax.mountExternal(name, token.gen);
  var fallback = {
    articles: '/themes/blackh/assets/js/articles.js?v=2.1.0',
    'gallery-folders': '/themes/blackh/assets/js/gallery-folders.js?v=2.2.0',
    videos: '/themes/blackh/assets/js/videos.js?v=3.1.1'
  }[name];
  if (fallback) await injectScript(fallback);
}

/* ---------------- 文章列表（与首页分类卡 100% 同源的无边全出血竖卡） ---------------- */
var ART_COVER_POOL = [
  '/samples/art-red-autumn.jpg',
  '/samples/art-warm-coffee.jpg',
  '/samples/art-portrait-alley.jpg',
  '/samples/photo-1.jpg',
  '/samples/photo-2.jpg',
  '/samples/art-warm-sunset.jpg',
  '/samples/photo-3.jpg',
  '/samples/photo-4.jpg',
  '/samples/art-bright-desk.jpg',
  '/samples/art-night-city.jpg',
  '/samples/art-vivid-forest.jpg'
];

function isDefaultArtCover(url) {
  var s = String(url || '').trim();
  return !s || s.indexOf('/samples/fallback-mist.jpg') !== -1;
}

function cleanArticleExcerpt(raw) {
  return String(raw || '')
    .replace(/\{[a-z0-9_-]+[^}]*\}/gi, '')
    .replace(/\[[^\]]+\]\([^)]+\)/g, '')
    .replace(/[*_`#>~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function articleGlassCard(a, idx) {
  var readMin = Math.max(1, Math.min(18, Math.round(((a.wordCount || 0) + (a.title || '').length * 4) / 320) || 3));
  var excerpt = cleanArticleExcerpt(a.excerpt);
  var searchBlob = (a.title + ' ' + excerpt + ' ' + a.category + ' ' + a.date).toLowerCase();
  var calSvg = '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="4.5" width="13.6" height="12.2" rx="2.4"/><path d="M6.8 2.8v3.2M13.2 2.8v3.2M3.4 8.6h13.2"/></svg>';
  var clockSvg = '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="6.8"/><path d="M10 6.5V10l2.4 1.6"/></svg>';
  var msgSvg = '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 14.2 3.5 17l3.2-1a6.8 6.8 0 1 0-2.5-1.8Z"/></svg>';
  var eyeSvg = '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 10s3-5 7.5-5 7.5 5 7.5 5-3 5-7.5 5-7.5-5-7.5-5Z"/><circle cx="10" cy="10" r="2.2"/></svg>';
  var heartSvg = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.4s-7.2-4.6-9.2-8.7C1.4 8.7 3.2 5.2 6.6 5.2c2 0 3.5 1.1 4.4 2.4.9-1.3 2.4-2.4 4.4-2.4 3.4 0 5.2 3.5 3.8 6.5-2 4.1-9.2 8.7-9.2 8.7Z"/></svg>';
  var metaItems =
    '<span class="bh-art-card__cat-inline">' + esc(a.category) + '</span>' +
    '<span class="bh-art-card__meta-item">' + calSvg + '<span>' + esc(a.date) + '</span></span>' +
    '<span class="bh-art-card__meta-item">' + clockSvg + '<span>' + readMin + ' 分钟</span></span>' +
    (a.views > 0 ? '<span class="bh-art-card__meta-item">' + eyeSvg + '<span>' + a.views + '</span></span>' : '') +
    (a.comments > 0 ? '<span class="bh-art-card__meta-item">' + msgSvg + '<span>' + a.comments + '</span></span>' : '');
  return '<article class="bh-art-card" data-art-card data-cat-slug="' + esc(a.categorySlug) + '" data-created="' + a.created + '" data-sticky="' + (a.sticky ? 1 : 0) + '" data-search="' + esc(searchBlob) + '">' +
    '<div class="bh-art-card__media">' +
      '<img class="bh-art-card__img" src="' + esc(a.image) + '" alt=""' + (idx < 12 ? '' : ' loading="lazy"') + ' decoding="async" draggable="false">' +
      '<span class="bh-art-card__cat">' + esc(a.category) + '</span>' +
    '</div>' +
    '<div class="bh-art-card__body">' +
      '<div class="bh-art-card__top">' +
        '<h2 class="bh-art-card__title">' + (a.sticky ? '<span class="bh-art-card__pin">置顶</span>' : '') + esc(a.title) + '</h2>' +
        '<button type="button" class="bh-art-card__like" data-art-like="' + esc(a.id) + '" aria-label="收藏：' + esc(a.title) + '" aria-pressed="false">' + heartSvg + '</button>' +
      '</div>' +
      (excerpt ? '<p class="bh-art-card__excerpt">' + esc(excerpt) + '</p>' : '') +
      '<div class="bh-art-card__foot">' + metaItems + '</div>' +
    '</div>' +
    '<a class="bh-art-card__hit" href="' + esc(a.url) + '" draggable="false" aria-label="阅读：' + esc(a.title) + '"></a>' +
  '</article>';
}
async function initArticles(token) {
  var root = document.querySelector('[data-bh-articles]');
  if (!root) return;
  var raw = await loadPosts();
  if (!pageAlive(token)) return;
  var posts = raw.filter(function (p) { return contentTypeOf(p) === 'post'; });
  if (!posts.length) posts = raw;
  var spareIdx = 0;
  var articles = posts.map(function (p, i) {
    var f = parseFields(p);
    var created = Date.parse(String(p.published_at || p.created_at || '').replace(' ', 'T') + 'Z') || 0;
    var rawImg = coverOf(p, f);
    var resolvedImg = isDefaultArtCover(rawImg)
      ? themeAsset(ART_COVER_POOL[spareIdx++ % ART_COVER_POOL.length])
      : rawImg;
    var bodyLen = String(p.content || p.html_content || '').replace(/<[^>]+>/g, '').length;
    return {
      id: String(p.id || 'p-' + i),
      url: postUrl(p), title: p.title || '未命名', excerpt: p.excerpt || '',
      category: p.category_name || '随笔', categorySlug: p.category_slug || '',
      date: fmtDate(p.published_at || p.created_at), created: Math.floor(created / 1000),
      image: resolvedImg, views: Number(p.view_count || 0), comments: Number(p.comment_count || 0),
      sticky: Number(p.sticky || 0) > 0,
      wordCount: bodyLen || (p.excerpt || '').length * 6
    };
  });
  var totalEl = root.querySelector('[data-art-total]');
  if (totalEl) totalEl.textContent = articles.length + ' 篇';
  var catStats = {};
  articles.forEach(function (a) {
    if (!a.categorySlug) return;
    if (!catStats[a.categorySlug]) catStats[a.categorySlug] = { slug: a.categorySlug, name: a.category, count: 0 };
    catStats[a.categorySlug].count++;
  });
  var artQuery = '';
  try { artQuery = new URLSearchParams(location.search).get('cat') || ''; } catch (_) { artQuery = ''; }
  root.setAttribute('data-initial-cat', artQuery);
  var catsEl = root.querySelector('[data-art-cats]');
  if (catsEl) {
    var allActive = !artQuery;
    var html = '<a class="bh-art-cat' + (allActive ? ' is-active' : '') + '" href="' + location.pathname + '" data-art-cat="" data-art-client-filter aria-current="' + (allActive ? 'true' : 'false') + '"><span>全部</span><span class="bh-art-cat__count">' + articles.length + '</span></a>';
    Object.keys(catStats).forEach(function (slug) {
      var c = catStats[slug];
      var isOn = artQuery === slug;
      html += '<a class="bh-art-cat' + (isOn ? ' is-active' : '') + '" href="' + location.pathname + '?cat=' + encodeURIComponent(slug) + '" data-art-cat="' + esc(slug) + '" data-art-client-filter aria-current="' + (isOn ? 'true' : 'false') + '"><span>' + esc(c.name) + '</span><span class="bh-art-cat__count">' + c.count + '</span></a>';
    });
    catsEl.innerHTML = html;
  }
  var grid = root.querySelector('[data-art-grid]');
  if (grid) grid.innerHTML = articles.map(articleGlassCard).join('');
  await mountRuntime('articles', token);
}

/* ---------------- 相册 ---------------- */
function themeOf() {
  return (window.__LILL_SSR__ && window.__LILL_SSR__.scope && window.__LILL_SSR__.scope.theme) || {};
}
function defaultGalleryItems() {
  return [
    { title: '退潮以后的湿石阶与海湾', date: '2026.11.24', note: '沿着岸边走了快五公里，风不大', image: '/samples/lead-sea-steps.jpg', album: '海与山谷' },
    { title: '深秋山谷里还没散完的晨雾', date: '2026.11.16', note: '赶早出门才撞见这一段亮色', image: '/samples/photo-2.jpg', album: '海与山谷' },
    { title: '午后斜进玻璃幕墙的冷白线条', date: '2026.11.09', note: '抬头正好切出干净的几何影', image: '/samples/art-night-city.jpg', album: '街角与窗' },
    { title: '老街河边的旧白墙和木船', date: '2026.10.30', note: '买菜绕路顺手按的', image: '/samples/art-portrait-alley.jpg', album: '街角与窗' },
    { title: '凑太近的小猫鼻子', date: '2026.10.22', note: '它在嗅镜头盖', image: '/samples/art-portrait-cat.jpg', album: '近处的光' },
    { title: '关掉手机那晚的书桌一角', date: '2026.10.14', note: '桌上只剩本子和半杯温水', image: '/samples/art-bright-desk.jpg', album: '近处的光' },
    { title: '雨后林间的瀑布和青苔', date: '2026.09.28', note: '水汽把镜头糊了一圈', image: '/samples/photo-1.jpg', album: '海与山谷' },
    { title: '木桌、咖啡杯和靠窗的空位', date: '2026.09.11', note: '坐着改完半篇草稿', image: '/samples/art-warm-coffee.jpg', album: '街角与窗' },
    { title: '山脊背后的晚风与云层', date: '2026.08.24', note: '天色暗下来只用了十分钟', image: '/samples/photo-3.jpg', album: '海与山谷' },
    { title: '阴天海面的三种灰，一直站到天黑才往回走', date: '2026.08.06', note: '十张里最喜欢的一张，留着以后慢慢翻', image: '/samples/photo-4.jpg', album: '海与山谷' }
  ].map(function (x, i) { return Object.assign({ id: 'g-' + (i + 1), span: i % 3 === 0 ? 'span-6' : 'span-4' }, x); });
}
const DEMO_ALBUM_META = {
  '海与山谷': { desc: '沿着海岸与山谷慢慢走，风把云吹得很低。', location: '东南海岸' },
  '街角与窗': { desc: '城市转折处的冷白线条，和窗边的空位。', location: '老城巷口' },
  '近处的光': { desc: '书桌、猫和午后没有走远的光。', location: '书桌旁' }
};
function demoAlbumGroups(items) {
  var map = {};
  var order = [];
  (items || []).forEach(function (it) {
    var name = String(it.album || '精选光影');
    if (!map[name]) {
      var meta = DEMO_ALBUM_META[name] || {};
      map[name] = { title: name, desc: it.desc || meta.desc || '', location: it.location || meta.location || '', date: '', cover: '', photos: [] };
      order.push(name);
    }
    var album = map[name];
    var url = themeAsset(it.image || '/samples/fallback-mist.jpg');
    album.photos.push({ url: url, title: it.title || '未命名照片', desc: it.note || '', date: it.date || '' });
    if (!album.cover) album.cover = url;
    if (it.date && it.date > album.date) album.date = it.date;
  });
  return order.map(function (name, idx) {
    var a = map[name];
    a.idx = idx;
    a.href = location.pathname + '?album=' + idx;
    a.hrefFor = function (i) { return location.pathname + '?album=' + idx + '&photo=' + i; };
    return a;
  });
}
function folderCard(album, idx) {
  var photos = album.photos || [];
  var sheets = '';
  var fanPhotos = photos.slice(0, 4);
  if (!fanPhotos.length) fanPhotos = [{ url: album.cover || '/themes/blackh/assets/samples/fallback-mist.jpg', title: album.title }];
  fanPhotos.forEach(function (ph, i) {
    var img = i === 0 && album.cover ? album.cover : ph.url;
    var more = i === 3 && photos.length > 4 ? '<span class="bh-folder__more">+' + (photos.length - 4) + '</span>' : '';
    sheets += '<a class="bh-folder__sheet" data-folder-sheet="' + i + '" href="' + esc(album.hrefFor(i)) + '" style="--n:' + i + '" aria-label="查看照片：' + esc(ph.title || album.title) + '" tabindex="-1"><img src="' + esc(img) + '" alt="' + esc(ph.title || '') + '"' + (i === 0 ? '' : ' loading="lazy"') + ' decoding="async"><span class="bh-folder__sheet-cap">' + esc(ph.title || '') + '</span>' + more + '</a>';
  });
  var metaParts = [(photos.length || 1) + ' 张'];
  if (album.location) metaParts.push(esc(album.location));
  var metaHtml = metaParts.join(' · ');
  var footHtml = (album.desc || album.date)
    ? '<div class="bh-folder__foot">' +
        (album.desc ? '<p class="bh-folder__desc">' + esc(album.desc) + '</p>' : '<span></span>') +
        (album.date ? '<span class="bh-folder__date">' + esc(album.date) + '</span>' : '') +
      '</div>'
    : '';
  return '<article class="bh-folder" data-bh-folder="' + idx + '" data-open="false" style="--i:' + idx + ';--cover:url(\'' + esc(album.cover || '') + '\')" aria-label="相册：' + esc(album.title) + '">' +
    '<div class="bh-folder__stage">' +
      '<span class="bh-folder__back" aria-hidden="true"></span>' +
      '<div class="bh-folder__sheets" aria-hidden="true">' + sheets + '</div>' +
      '<div class="bh-folder__face-wrap">' +
        '<div class="bh-folder__face">' +
          '<span class="bh-folder__tint" aria-hidden="true"></span>' +
          '<span class="bh-folder__content">' +
            '<span class="bh-folder__name">' + esc(album.title) + '</span>' +
            '<span class="bh-folder__meta">' + metaHtml + '</span>' +
          '</span>' +
        '</div>' +
        '<a class="bh-folder__link" data-folder-link href="' + esc(album.href) + '" aria-label="进入相册：' + esc(album.title) + '"></a>' +
      '</div>' +
    '</div>' +
    footHtml +
  '</article>';
}
async function initGallery(token) {
  var host = document.querySelector('[data-bh-gallery-host]');
  if (!host) return;
  var theme = themeOf();
  var allPosts = await loadPosts();
  if (!pageAlive(token)) return;
  var posts = allPosts.filter(function (p) { return contentTypeOf(p) === 'gallery'; });
  var params = new URLSearchParams(location.search);
  var itemParam = params.get('item');
  var albumParam = params.get('album');
  var themeGallery = parseGallery(theme.galleryItems || '');
  if (!themeGallery.length) themeGallery = defaultGalleryItems();
  var demoAlbums = demoAlbumGroups(themeGallery);

  if (!posts.length && window.BHDetail) {
    if (albumParam !== null) {
      var demoAlbumIdx = parseInt(albumParam, 10) || 0;
      var demoAlbum = demoAlbums[demoAlbumIdx] || demoAlbums[0];
      if (demoAlbum) {
        if (!pageAlive(token)) return;
        await window.BHDetail.renderGalleryDetail({
          post: { id: 'demo-album-' + demoAlbumIdx, title: demoAlbum.title, published_at: '', created_at: '', excerpt: demoAlbum.desc || '', cover_image: demoAlbum.cover || '' },
          fields: { xGalleryDesc: demoAlbum.desc || '', xGalleryLocation: demoAlbum.location || '', xGalleryDate: demoAlbum.date || '' },
          photos: demoAlbum.photos,
          initialPhoto: parseInt(params.get('photo') || '0', 10) || 0,
          theme: theme,
          hideComments: true,
          listUrl: location.pathname,
          token: token
        });
        return;
      }
    }
    if (itemParam !== null) {
      var demoIdx = parseInt(itemParam, 10);
      if (!isNaN(demoIdx) && demoIdx >= 0 && demoIdx < themeGallery.length) {
        var demoPhotos = themeGallery.map(function (it) {
          return { url: themeAsset(it.image || '/samples/fallback-mist.jpg'), title: it.title || '未命名照片', desc: it.note || '', date: it.date || '' };
        });
        if (!pageAlive(token)) return;
        await window.BHDetail.renderGalleryDetail({
          post: { id: 'demo-gallery', title: '精选光影', published_at: '', created_at: '', excerpt: themeGallery[demoIdx].note || '', cover_image: demoPhotos[demoIdx].url },
          fields: { xGalleryDesc: themeGallery[demoIdx].note || '', xGalleryDate: themeGallery[demoIdx].date || '' },
          photos: demoPhotos,
          initialPhoto: demoIdx,
          theme: theme,
          hideComments: true,
          listUrl: location.pathname,
          token: token
        });
        return;
      }
    }
  }

  var albums = [];
  if (posts.length) {
    posts.forEach(function (p) {
      var f = parseFields(p);
      var photos = [];
      if (window.BHDetail && window.BHDetail.extractAlbumPhotos) {
        photos = window.BHDetail.extractAlbumPhotos(p, f, null);
      }
      if (!photos.length && f.xGalleryPhotos) {
        try {
          var arr = typeof f.xGalleryPhotos === 'string' ? JSON.parse(f.xGalleryPhotos) : f.xGalleryPhotos;
          if (Array.isArray(arr)) {
            photos = arr.filter(function (x) { return x && x.url; }).map(function (x) {
              return { url: themeAsset(x.url), title: x.title || '', desc: x.desc || '', date: x.date || '' };
            });
          }
        } catch (_) {}
      }
      if (!photos.length) photos = [{ url: coverOf(p, f), title: p.title || '', desc: '', date: '' }];
      var date = fmtDate(p.published_at || p.created_at);
      var baseHref = postUrl(p);
      albums.push({
        title: p.title || '未命名相册',
        desc: f.xGalleryDesc || p.excerpt || '',
        location: f.xGalleryLocation || '',
        date: f.xGalleryDate || date,
        cover: coverOf(p, f),
        photos: photos.map(function (ph) { return { url: themeAsset(ph.url), title: ph.title || p.title || '', desc: ph.desc || '', date: ph.date || '' }; }),
        href: baseHref,
        hrefFor: function (i) { return baseHref + '?photo=' + i; }
      });
    });
  } else {
    albums = demoAlbums;
  }
  var albumLimit = parseInt(theme.galleryAlbumLimit, 10);
  if (!isFinite(albumLimit) || albumLimit < 4) albumLimit = 24;
  albumLimit = Math.min(60, albumLimit);
  albums = albums.slice(0, albumLimit);
  if (!albums.length) { host.innerHTML = '<p class="bh-folders-empty">还没有相册，发布一篇相册模板的文章试试。</p>'; return; }
  var totalPhotos = 0;
  albums.forEach(function (a) { totalPhotos += (a.photos || []).length; });
  var galleryTitle = theme.galleryPageTitle || '相册';
  host.innerHTML =
    '<div class="bh-folders-inner" data-bh-folders>' +
      '<header class="page-head bh-folders-head">' +
        '<span class="page-head__watermark" aria-hidden="true">GALLERY</span>' +
        '<div class="page-head__copy">' +
          '<h1 class="page-head__title">' + esc(galleryTitle) + '</h1>' +
        '</div>' +
        '<span class="bh-folders-count">' + albums.length + ' 本 · ' + totalPhotos + ' 张</span>' +
      '</header>' +
      '<div class="bh-folders-grid" data-folders-grid>' + albums.map(folderCard).join('') + '</div>' +
    '</div>';
  await mountRuntime('gallery-folders', token);
}

/* ---------------- 视频 ---------------- */
function defaultVideoItems() {
  return [
    { date: '2026.11.19', views: '5,420°', comments: 16, title: '雨停前的港口三分钟', caption: '架着三脚架拍完一阵小雨，画面几乎没动，只有灯塔反光和水波在慢慢挪，站着听雨声比剪片子还解压。', spec: '16:9 · 24fps · 环境原声', duration: '03:12', orientation: 'landscape', aspectRatio: '16/9', image: '/samples/video-1.jpg', videoSrc: '/samples/video-1.webm' },
    { date: '2026.10.22', views: '2,860°', comments: 11, title: '雨后巷口的一束侧光', caption: '傍晚收伞时手机竖着举了四十秒，墙面反潮的光慢慢退下去，窄巷只剩下屋檐滴水声。', spec: '9:16 · 竖屏封面占位', duration: '00:42', orientation: 'portrait', aspectRatio: '9/16', image: '/samples/art-portrait-alley.jpg', videoSrc: '' },
    { date: '2026.09.27', views: '3,180°', comments: 9, title: '风过芦苇与慢门', caption: '傍晚起风的时候随手录的两段长镜头，风声比画面本身还让人安静。', spec: '16:9 · 24fps · 现场拾音', duration: '02:08', orientation: 'landscape', aspectRatio: '16/9', image: '/samples/video-2.jpg', videoSrc: '/samples/video-2.webm' },
    { date: '2026.08.14', views: '3,640°', comments: 14, title: '窗台边打盹的橘猫', caption: '午后太阳挪过半张书桌，楼下那只猫蹲在窗台外头打盹，竖屏刚好把光斑和胡须都框进去。', spec: '9:16 · 竖屏封面占位', duration: '00:36', orientation: 'portrait', aspectRatio: '9/16', image: '/samples/art-portrait-cat.jpg', videoSrc: '' }
  ];
}
function videoEmbed(url) {
  if (window.BHDetail && window.BHDetail.embedOf) return window.BHDetail.embedOf(url);
  var u = String(url || '').trim();
  if (!u) return { kind: 'none', src: '', embedUrl: '', embedAutoplayUrl: '', provider: 'link', label: '外链', isNative: false, isPortrait: false, referrerPolicy: '' };
  if (/\.(mp4|webm|ogv|m4v)(\?|#|$)/i.test(u)) {
    return { kind: 'native', src: u, embedUrl: u, embedAutoplayUrl: u, provider: 'native', label: '直链', isNative: true, isPortrait: false, referrerPolicy: '' };
  }
  return { kind: 'iframe', src: u, embedUrl: u, embedAutoplayUrl: u, provider: 'link', label: '外链', isNative: false, isPortrait: false, referrerPolicy: '' };
}
function normalizeVideo(v, idx, author) {
  var f = v.fields && typeof v.fields === 'object' ? v.fields : parseFields(v);
  var url = v.videoSrc || v.mediaUrl || v.videoUrl || f.mediaUrl || f.videoUrl || f.video || '';
  var embed = videoEmbed(url);
  var storedOrient = v.orientation || v.videoOrientation || f.videoOrientation || '';
  var orientation = storedOrient === 'portrait' ? 'portrait' : (storedOrient === 'landscape' ? 'landscape' : (embed.isPortrait ? 'portrait' : 'landscape'));
  var date = fmtDate(v.published_at || v.created_at || v.date);
  var poster = themeAsset(v.poster || v.image || v.cover_image || f.videoPoster || f.xGalleryCover || f.cover || '/samples/video-1.jpg');
  var desc = v.caption || v.desc || v.excerpt || '';
  var title = v.title || '未命名影像';
  var permalink = v.route || v.permalink || v.url || (v.id ? postUrl(v) : (url || '#'));
  return {
    index: idx, cid: idx + 1, id: v.id || '', title: title, url: permalink, permalink: permalink,
    created: Number(v.created || 0) || (Date.parse(date.replace(/\./g, '-')) || 0),
    date: date, duration: v.duration || f.videoDuration || '', poster: poster, image: poster, videoUrl: url, embed: embed, orientation: orientation,
    desc: desc, category: v.category_name || v.category || '', comments: v.comment_count || v.comments || 0,
    views: v.views || '0°', author: author || '薄荷',
    search: (title + ' ' + desc + ' ' + embed.label).toLowerCase()
  };
}
function videoEmptyHtml() {
  var theme = themeOf();
  var title = theme.videosPageTitle || '影像';
  return '<div class="paper-main paper-main--wide"><header class="page-head"><span class="page-head__watermark" aria-hidden="true">MOTION</span><div class="page-head__copy"><h1 class="page-head__title">' + esc(title) + '</h1></div></header><div class="archive-empty"><p class="archive-empty__title">暂无视频</p></div></div>';
}
function iqCardHtml(item, active, vertical) {
  var emb = item.embed;
  var isPortrait = item.orientation === 'portrait';
  var poster = item.poster;
  var nativeVideo = emb.isNative && item.videoUrl;
  var durText = item.duration || (isPortrait ? '9:16 竖屏' : '16:9 HD');
  var cornerBadge = emb.provider === 'bilibili'
    ? '<span class="bh-iq-corner is-green">B站</span>'
    : (emb.provider === 'douyin'
      ? '<span class="bh-iq-corner is-gold">抖音</span>'
      : (emb.isNative
        ? '<span class="bh-iq-corner is-green">原创</span>'
        : '<span class="bh-iq-corner is-gold">' + esc(emb.label || '精选') + '</span>'));
  var thumbMedia = nativeVideo && poster
    ? '<img class="bh-iq-pic__img" src="' + esc(poster) + '" alt="' + esc(item.title) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer"><video class="bh-stream-hover-video" src="' + esc(item.videoUrl) + '#t=0.5" muted playsinline loop preload="none" data-hover-video></video>'
    : (poster ? '<img class="bh-iq-pic__img" src="' + esc(poster) + '" alt="' + esc(item.title) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '<span class="bh-iq-pic__empty" aria-hidden="true"></span>');
  return '<article class="bh-iq-card' + (vertical ? ' is-vertical' : ' is-wide') + (active ? ' is-active' : '') + '" data-video-card data-cid="' + item.cid + '" data-created="' + item.created + '" data-orientation="' + item.orientation + '" data-provider="' + esc(emb.label) + '" data-provider-key="' + esc(emb.provider) + '" data-category="' + esc(item.category) + '" data-title="' + esc(item.title) + '" data-url="' + esc(item.url) + '" data-video-kind="' + esc(emb.kind) + '" data-video-src="' + esc(emb.embedAutoplayUrl || emb.src) + '" data-video-ref="' + esc(emb.referrerPolicy || 'strict-origin-when-cross-origin') + '" data-poster="' + esc(poster) + '" data-desc="' + esc(item.desc) + '" data-date="' + esc(item.date) + '" data-duration="' + esc(item.duration || '') + '" data-author="' + esc(item.author) + '" data-comments="' + item.comments + '" data-search="' + esc(item.search) + '">' +
    '<a class="bh-iq-card__link" href="' + esc(item.url) + '" aria-label="播放：' + esc(item.title) + '">' +
      '<div class="bh-iq-pic">' +
        thumbMedia +
        cornerBadge +
        '<div class="bh-iq-pic__layer" aria-hidden="true">' +
          '<span class="bh-iq-pic__update">' + esc(durText) + '</span>' +
          '<span class="bh-iq-pic__play"><svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M8 5.2 19 12 8 18.8Z"/></svg></span>' +
        '</div>' +
      '</div>' +
      '<h3 class="bh-iq-card__title">' + esc(item.title) + '</h3>' +
      '<p class="bh-iq-card__sub">' + esc(item.date || '') + (item.comments ? ' · ' + item.comments + ' 留言' : '') + '</p>' +
    '</a>' +
  '</article>';
}
async function initVideos(token) {
  var host = document.querySelector('[data-bh-videos-host]');
  if (!host) return;
  var theme = themeOf();
  var allPosts = await loadPosts();
  if (!pageAlive(token)) return;
  var rawPosts = allPosts.filter(function (p) { return contentTypeOf(p) === 'video'; });
  var raw = rawPosts.length ? rawPosts : parseVideos(theme.videoItems || '');
  if (!raw.length) raw = defaultVideoItems();
  var author = theme.authorName || '薄荷';
  var videoLimit = parseInt(theme.videoItemLimit, 10);
  if (!isFinite(videoLimit) || videoLimit < 4) videoLimit = 32;
  videoLimit = Math.min(80, videoLimit);
  var items = raw.slice(0, videoLimit).map(function (v, i) { return normalizeVideo(v, i, author); });
  if (!items.length) { host.innerHTML = videoEmptyHtml(); return; }
  if (!rawPosts.length) {
    items.forEach(function (it, i) { it.url = it.permalink = location.pathname + '?item=' + i; });
  }
  var vParams = new URLSearchParams(location.search);
  var vItemParam = vParams.get('item');
  if (!rawPosts.length && vItemParam !== null && window.BHDetail) {
    var vIdx = parseInt(vItemParam, 10);
    if (!isNaN(vIdx) && vIdx >= 0 && vIdx < items.length) {
      if (!pageAlive(token)) return;
      await window.BHDetail.renderVideoDetail({ allVideos: items, currentIndex: vIdx, theme: theme, hideComments: true, listUrl: location.pathname, token: token });
      return;
    }
  }
  var heroItem = items[0];
  var nextItem = items[1] || items[0];
  var hEmb = heroItem.embed;
  var hPortrait = heroItem.orientation === 'portrait';
  var hCanPlay = hEmb.kind === 'iframe' || hEmb.kind === 'native';
  var providers = {};
  items.forEach(function (x) { providers[x.embed.label] = (providers[x.embed.label] || 0) + 1; });
  var providerNames = Object.keys(providers);
  var heroCid = heroItem.cid;
  var wideRowHtml = items.map(function (item) { return iqCardHtml(item, item.cid === heroCid, false); }).join('');
  var posterRowHtml = items.map(function (item) { return iqCardHtml(item, item.cid === heroCid, true); }).join('');
  var dotsHtml = items.slice(0, 8).map(function (it) {
    var on = it.cid === heroCid;
    return '<button type="button" class="bh-iq-dot' + (on ? ' is-active' : '') + '" data-iq-dot="' + it.cid + '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="切换到：' + esc(it.title) + '"></button>';
  }).join('');

  var channelBarHtml =
    '<div class="bh-iq-bar">' +
      '<div class="bh-iq-bar__left">' +
        '<nav class="bh-iq-tabs" role="radiogroup" aria-label="画幅方向">' +
          '<button type="button" class="is-active" role="radio" data-videos-orient="" aria-checked="true">精选</button>' +
          '<button type="button" role="radio" data-videos-orient="landscape" aria-checked="false">横屏电影</button>' +
          '<button type="button" role="radio" data-videos-orient="portrait" aria-checked="false">竖屏短片</button>' +
        '</nav>' +
        (providerNames.length > 1
          ? '<span class="bh-iq-bar__sep" aria-hidden="true"></span><nav class="bh-iq-tabs" role="radiogroup" aria-label="视频来源">' +
              '<button type="button" class="is-active" role="radio" data-videos-provider="" aria-checked="true">全部来源</button>' +
              providerNames.map(function (n) { return '<button type="button" role="radio" data-videos-provider="' + esc(n) + '" aria-checked="false">' + esc(n) + '</button>'; }).join('') +
            '</nav>'
          : '') +
      '</div>' +
      '<div class="bh-iq-bar__right">' +
        '<label class="bh-iq-search" data-videos-search-wrap>' +
          '<input type="search" data-videos-search placeholder="搜索片名 / 来源" autocomplete="off" aria-label="搜索影像">' +
          '<button type="button" class="bh-iq-search__clear" data-videos-clear aria-label="清空搜索" hidden><svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5.5 5.5 14.5 14.5M14.5 5.5 5.5 14.5"/></svg></button>' +
          '<span class="bh-iq-search__ico" aria-hidden="true"><svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="9" r="5.2"></circle><path d="M12.9 12.9 16.4 16.4"></path></svg></span>' +
        '</label>' +
        '<div class="bh-iq-tabs bh-iq-tabs--sort" role="radiogroup" aria-label="排序">' +
          '<button type="button" class="is-active" role="radio" data-videos-sort="desc" aria-checked="true">最新</button>' +
          '<button type="button" role="radio" data-videos-sort="asc" aria-checked="false">最早</button>' +
        '</div>' +
        '<span class="bh-iq-count" data-videos-count data-total="' + items.length + '">' + items.length + ' 部</span>' +
      '</div>' +
    '</div>';

  var heroHtml =
    '<section class="bh-iq-hero' + (hPortrait ? ' is-portrait-focus' : '') + '" data-stream-hero data-hero-cid="' + heroCid + '">' +
      '<div class="bh-iq-hero__stage">' +
        '<div class="bh-iq-hero__media">' +
          '<img class="bh-iq-hero__backdrop" data-hero-ambient-img src="' + esc(heroItem.poster) + '" alt="" aria-hidden="true" referrerpolicy="no-referrer"' + (heroItem.poster ? '' : ' hidden') + '>' +
          '<img class="bh-iq-hero__ghost" data-hero-ghost src="" alt="" aria-hidden="true" referrerpolicy="no-referrer">' +
          '<img class="bh-iq-hero__bg" data-hero-img src="' + esc(heroItem.poster) + '" alt="' + esc(heroItem.title) + '" fetchpriority="high" decoding="async" referrerpolicy="no-referrer"' + (heroItem.poster ? '' : ' hidden') + '>' +
          '<div class="bh-iq-mask-top" aria-hidden="true"></div>' +
          '<div class="bh-iq-mask-left" aria-hidden="true"></div>' +
          '<div class="bh-iq-mask-right" aria-hidden="true"></div>' +
          '<div class="bh-iq-mask-bottom" aria-hidden="true"></div>' +
        '</div>' +
        channelBarHtml +
        (items.length > 1
          ? '<button type="button" class="bh-iq-arrow is-prev" data-iq-prev aria-label="上一部精选"><svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>' +
            '<button type="button" class="bh-iq-arrow is-next" data-iq-next aria-label="下一部精选"><span class="bh-iq-next-title" data-iq-next-title>' + esc(nextItem.title) + '</span><svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg></button>'
          : '') +
        '<div class="bh-iq-desc" data-hero-copy>' +
          '<h1 class="bh-iq-title"><a data-hero-title href="' + esc(heroItem.url) + '">' + esc(heroItem.title) + '</a></h1>' +
          '<div class="bh-iq-labels">' +
            '<span class="bh-iq-label is-original" data-hero-badge>' + esc(hEmb.isNative ? '原创' : (hEmb.label || '精选')) + '</span>' +
            '<span class="bh-iq-label is-vip">精选</span>' +
            '<span class="bh-iq-label is-glass" data-hero-ratio>' + (hPortrait ? '9:16 竖屏' : '16:9 HD') + '</span>' +
          '</div>' +
          '<div class="bh-iq-info">' +
            '<span class="bh-iq-score"><svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M12 2.4l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.3 6.1 20.4l1.2-6.5L2.5 9.3l6.6-.9z"/></svg><span>9.8</span></span>' +
            '<span class="bh-iq-info-item" data-hero-date>' + esc(heroItem.date) + '</span>' +
            '<span class="bh-iq-info-item" data-hero-duration' + (heroItem.duration ? '' : ' hidden') + '>' + esc(heroItem.duration || '') + '</span>' +
            '<span class="bh-iq-info-item" data-hero-comments>' + heroItem.comments + ' 条留言</span>' +
          '</div>' +
          '<div class="bh-iq-tags">' +
            '<span data-hero-provider>' + esc(hEmb.label) + '</span>' +
            '<span>BOHE 影像馆</span>' +
            '<span>环境原声</span>' +
          '</div>' +
          '<p class="bh-iq-synopsis" data-hero-desc' + (heroItem.desc ? '' : ' hidden') + '>' + esc(heroItem.desc) + '</p>' +
        '</div>' +
        '<div class="bh-iq-actions">' +
          '<button type="button" class="bh-iq-orb is-play" data-hero-inline-play title="立即播放" aria-label="立即播放"' + (hCanPlay ? '' : ' hidden') + '><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M8.5 5.6 19 12 8.5 18.4Z"/></svg></button>' +
          '<a class="bh-iq-orb is-play" data-hero-play href="' + esc(heroItem.url) + '" title="进入影院播放" aria-label="进入影院播放"' + (hCanPlay ? ' hidden' : '') + '><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M8.5 5.6 19 12 8.5 18.4Z"/></svg></a>' +
          '<button type="button" class="bh-iq-orb is-info" data-hero-more-info title="详情与片单" aria-label="更多信息"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6v12M6 12h12"/></svg><span class="bh-iq-tooltip">更多信息</span></button>' +
        '</div>' +
        (items.length > 1 ? '<div class="bh-iq-dots" role="group" aria-label="切换轮播">' + dotsHtml + '</div>' : '') +
      '</div>' +
      '<div class="bh-video-hero__player bh-vg-player" data-hero-player hidden></div>' +
      '<div class="bh-vg-dock" data-hero-player-dock hidden>' +
        '<a class="bh-vdock-btn" data-hero-dock-detail href="' + esc(heroItem.url) + '"><span>进入影院</span></a>' +
        '<button type="button" class="bh-vdock-btn" data-hero-player-close aria-label="收起播放"><span>收起</span></button>' +
      '</div>' +
    '</section>';

  var shelvesHtml =
    '<div class="bh-iq-rows" data-videos-scroll>' +
      '<section class="bh-iq-row" data-video-section="all">' +
        '<div class="bh-iq-row__head">' +
          '<h2 class="bh-iq-row__title">为你推荐</h2>' +
          '<span class="bh-iq-row__count" data-sec-count>' + pad2(items.length) + '</span>' +
        '</div>' +
        '<div class="bh-iq-grid is-wide-grid" data-videos-grid="all" data-stream-rail>' + wideRowHtml + '</div>' +
      '</section>' +
      '<section class="bh-iq-row" data-video-section="top">' +
        '<div class="bh-iq-row__head">' +
          '<h2 class="bh-iq-row__title">高分影集</h2>' +
          '<span class="bh-iq-row__count" data-sec-count>' + pad2(items.length) + '</span>' +
        '</div>' +
        '<div class="bh-iq-grid is-poster-grid" data-videos-grid="top" data-stream-rail>' + posterRowHtml + '</div>' +
      '</section>' +
      '<p class="bh-vg-empty" data-videos-empty hidden>当前筛选条件下暂无影像。</p>' +
    '</div>';

  var modalHtml =
    '<div class="bh-nf-modal" data-nf-modal hidden role="dialog" aria-modal="true" aria-labelledby="bh-nf-modal-title">' +
      '<div class="bh-nf-modal__backdrop" data-nf-modal-close></div>' +
      '<div class="bh-nf-modal__dialog">' +
        '<button type="button" class="bh-nf-modal__close" data-nf-modal-close aria-label="关闭"><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 5l10 10M15 5 5 15"/></svg></button>' +
        '<div class="bh-nf-modal__hero">' +
          '<img data-nf-m-poster src="" alt="">' +
          '<div class="bh-nf-modal__scrim" aria-hidden="true"></div>' +
          '<div class="bh-nf-modal__hero-copy">' +
            '<h3 id="bh-nf-modal-title" data-nf-m-title></h3>' +
            '<div class="bh-nf-modal__cta">' +
              '<a class="bh-iq-mbtn is-green" data-nf-m-play href="#"><svg viewBox="0 0 20 20" width="15" height="15" fill="currentColor"><path d="M5.8 3.8 16.4 10 5.8 16.2Z"/></svg><span>立即播放</span></a>' +
              '<a class="bh-iq-mbtn is-ghost" data-nf-m-cmt href="#">查看留言</a>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="bh-nf-modal__body">' +
          '<div class="bh-nf-modal__info">' +
            '<div class="bh-nf-modal__meta"><span class="bh-iq-score-inline">★ 9.8</span><span data-nf-m-date></span><span class="bh-iq-badge-inline" data-nf-m-ratio>16:9 HD</span><span data-nf-m-provider></span></div>' +
            '<p class="bh-nf-modal__desc" data-nf-m-desc></p>' +
          '</div>' +
          '<dl class="bh-nf-modal__credits">' +
            '<div><dt>作者：</dt><dd data-nf-m-author></dd></div>' +
            '<div><dt>分类：</dt><dd data-nf-m-cat></dd></div>' +
            '<div><dt>留言：</dt><dd data-nf-m-comments></dd></div>' +
          '</dl>' +
        '</div>' +
        '<div class="bh-nf-modal__more"><h4>更多推荐</h4><div class="bh-nf-modal__grid" data-nf-m-related></div></div>' +
      '</div>' +
    '</div>';

  host.innerHTML = '<div class="bh-iq-shell">' + heroHtml + shelvesHtml + modalHtml + '</div>';
  await mountRuntime('videos', token);
}

/* ---------------- 归档 / 动态 / 友链 / 关于 ---------------- */
async function initArchivePage(token) {
  var host = document.querySelector('[data-bh-archive-host]');
  if (!host) return;
  var posts = await loadPosts();
  if (!pageAlive(token)) return;
  var byYear = {};
  posts.forEach(function (p) {
    var year = String(p.published_at || p.created_at || '').slice(0, 4) || '未知';
    (byYear[year] = byYear[year] || []).push(p);
  });
  var years = Object.keys(byYear).sort().reverse();
  if (!years.length) { host.innerHTML = '<div class="archive-empty"><p class="archive-empty__title">这里暂时没有内容。</p></div>'; return; }
  host.innerHTML = '<div class="timeline-years">' + years.map(function (y) {
    var rows = byYear[y];
    return '<section class="timeline-year" aria-label="' + esc(y) + '"><h2 class="timeline-year__heading"><span>' + esc(y) + '</span><span class="timeline-year__count" data-year-count>' + rows.length + ' 条</span></h2><ul class="timeline-list">' + rows.map(function (p) {
      var t = contentTypeOf(p);
      var label = { post: '文章', moment: '动态', gallery: '相册', video: '视频' }[t] || '文章';
      return '<li class="timeline-item" data-archive-type="' + esc(t) + '"><a href="' + esc(postUrl(p)) + '"><time class="timeline-item__date">' + esc(fmtDate(p.published_at || p.created_at).slice(5)) + '</time><span class="timeline-item__title">' + esc(p.title) + '</span><span class="timeline-item__type">' + label + '</span></a></li>';
    }).join('') + '</ul></section>';
  }).join('') + '</div>';
  var filterBtns = Array.prototype.slice.call(document.querySelectorAll('[data-archive-filter]'));
  filterBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var val = btn.getAttribute('data-archive-filter') || '';
      filterBtns.forEach(function (b) { b.classList.toggle('is-active', b === btn); });
      Array.prototype.slice.call(document.querySelectorAll('.timeline-year')).forEach(function (sec) {
        var count = 0;
        Array.prototype.slice.call(sec.querySelectorAll('.timeline-item')).forEach(function (li) {
          var show = !val || li.getAttribute('data-archive-type') === val;
          li.hidden = !show;
          if (show) count++;
        });
        sec.hidden = count === 0;
        var countEl = sec.querySelector('[data-year-count]');
        if (countEl) countEl.textContent = count + ' 条';
      });
    });
  });
}
async function initMomentsPage(token) {
  var host = document.querySelector('[data-bh-moments-page]');
  if (!host) return;
  document.body.classList.add('bh-moments');
  if (!pageAlive(token)) return;
  if (window.BHPjax && typeof window.BHPjax.mountExternal === 'function') {
    return window.BHPjax.mountExternal('moments-page', token.gen);
  }
  if (!window.BHMomentsPage) await injectScript('/themes/blackh/assets/js/moments-page.js?v=1.0.5');
  if (!pageAlive(token) || !window.BHMomentsPage) return;
  return window.BHMomentsPage.mount();
}
async function initMomentDetail(token) {
  var host = document.querySelector('[data-bh-moment-page]');
  if (!host) return;
  document.body.classList.add('bh-moments');
  if (!pageAlive(token)) return;
  if (window.BHPjax && typeof window.BHPjax.mountExternal === 'function') {
    return window.BHPjax.mountExternal('moment-detail', token.gen);
  }
  if (!window.BHMomentDetail) await injectScript('/themes/blackh/assets/js/moment-detail.js?v=1.1.1');
  if (!pageAlive(token) || !window.BHMomentDetail) return;
  return window.BHMomentDetail.mount();
}
async function initFriends(token) {
  var grid = document.querySelector('[data-bh-friends]');
  if (!grid || !pageAlive(token)) return;
  var theme = themeOf();
  var items = parseJsonOrLines(grid.getAttribute('data-source') || theme.friendLinks || '').map(function (row) {
    if (Array.isArray(row)) return { name: row[0] || '', url: row[1] || '#', bio: row[2] || '', avatar: row[3] || '' };
    var o = row || {};
    return { name: o.name || '', url: o.url || '#', bio: o.bio || '', avatar: o.avatar || '' };
  }).filter(function (x) { return x.name; });
  if (!items.length) {
    items = [
      { name: '林间慢行', url: 'https://example.com', bio: '记录手冲咖啡、胶片散步与安静的独立写作。', avatar: '/samples/art-warm-coffee.jpg' },
      { name: '海岸线录音', url: 'https://example.com', bio: '收集不同季节的海风、雨声和旧唱片笔记。', avatar: '/samples/photo-1.jpg' },
      { name: '旧城胶片', url: 'https://example.com', bio: '蓝调时刻的巷口和永远慢半拍的快门。', avatar: '/samples/art-portrait-alley.jpg' },
      { name: '北窗杂记', url: 'https://example.com', bio: '关于字距、版式、工具与慢生活的小站。', avatar: '/samples/art-bright-desk.jpg' }
    ];
  }
  grid.innerHTML = items.map(function (f) {
    var avSrc = themeAsset(f.avatar);
    var av = avSrc ? '<img src="' + esc(avSrc) + '" alt="' + esc(f.name) + '" loading="lazy">' : '<span>' + esc(f.name.slice(0, 1)) + '</span>';
    return '<a class="friend-card" href="' + esc(f.url) + '" target="_blank" rel="noopener noreferrer"><span class="friend-card__avatar">' + av + '</span><span class="friend-card__copy"><span class="friend-card__name">' + esc(f.name) + '</span><span class="friend-card__bio">' + esc(f.bio) + '</span></span></a>';
  }).join('');
}
async function initAboutStats(token) {
  var wrap = document.querySelector('[data-about-stats]');
  if (!wrap) return;
  var theme = themeOf();
  var results = await Promise.all([loadPosts(), api('/api/v1/moments?pageSize=1')]);
  if (!pageAlive(token)) return;
  var posts = results[0] || [];
  var counts = { post: 0, moment: 0, gallery: 0, video: 0, tracks: 0 };
  posts.forEach(function (p) { var t = contentTypeOf(p); if (counts[t] != null) counts[t]++; });
  var mm = results[1] && results[1].meta;
  counts.moment = (mm && (mm.total || (mm.pagination && mm.pagination.total))) || 0;
  if (!counts.gallery) counts.gallery = parseGallery(theme.galleryItems || '').length || 10;
  if (!counts.video) counts.video = parseVideos(theme.videoItems || '').length || 4;
  try { var pls = JSON.parse(theme.metingPlaylists || '[]'); counts.tracks = Array.isArray(pls) && pls.length ? pls.length : (parseJsonOrLines(theme.musicPlaylist || '').length || 4); } catch (_) { counts.tracks = 4; }
  Object.keys(counts).forEach(function (k) {
    var el = wrap.querySelector('[data-stat="' + k + '"]');
    if (el) el.textContent = String(counts[k]);
  });
}

export async function mountPages() {
  const token = beginPage();
  const cleanup = function () {
    token.cancelled = true;
    if (activePage === token) activePage = null;
  };
  await Promise.all([
    initArticles(token),
    initGallery(token),
    initVideos(token),
    initArchivePage(token),
    initMomentsPage(token),
    initMomentDetail(token),
    initFriends(token),
    initAboutStats(token)
  ].map(function (p) { return p.catch(function (e) { if (pageAlive(token)) console.error('[blackH] pages init', e); }); }));
  return cleanup;
}

window.BHPages = { mount: mountPages };

if (!window.__BH_PJAX_DEFER_AUTO__) {
  mountPages();
}
