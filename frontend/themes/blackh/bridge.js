/* blackH · lill 数据桥：把 lill public API / SSR scope 适配成 blackH 主题所需结构 */

const THEME_URL = '/themes/blackh';
const DEFAULT_METING_API = '/api/v1/meting';
const DEFAULT_COVER = '/samples/lead-sea-steps.jpg';

function pad2(n) { return n < 10 ? '0' + n : '' + n; }
export function fmtDate(raw) {
  const s = String(raw || '').slice(0, 10);
  return s ? s.replace(/-/g, '.') : '';
}
function fmtShort(raw) {
  const s = String(raw || '').slice(0, 10);
  return s ? s.slice(5).replace('-', '.') : '';
}
export function parseFields(post) {
  let fields = {};
  try {
    const raw = post && post.fields;
    if (typeof raw === 'string' && raw.trim()) fields = JSON.parse(raw) || {};
    else if (raw && typeof raw === 'object') fields = raw;
  } catch (_) { fields = {}; }
  if (post && post.theme_fields && typeof post.theme_fields === 'object') fields = { ...fields, ...post.theme_fields };
  return fields;
}
function contentTypeOf(post) {
  const f = parseFields(post);
  const raw = String(f.contentType || f.xContentType || '').trim().toLowerCase();
  if (['post', 'moment', 'gallery', 'video'].includes(raw)) return raw;
  const cat = String(post.category_slug || '').toLowerCase();
  const customMomentSlug = String((((window.__LILL_SSR__ || {}).scope || {}).theme || {}).momentsCategorySlug || '').trim().toLowerCase();
  if (['moments', 'moment'].includes(cat) || (customMomentSlug && cat === customMomentSlug)) return 'moment';
  if (['gallery', 'photos', 'album'].includes(cat)) return 'gallery';
  if (['videos', 'video'].includes(cat)) return 'video';
  return 'post';
}
function coverOf(post, idx) {
  const f = parseFields(post);
  return post.cover_image || f.cover || f.videoPoster || f.xGalleryCover ||
    ['/samples/fallback-mist.jpg', '/samples/art-warm-coffee.jpg', '/samples/lead-sea-steps.jpg'][(idx || 0) % 3];
}
function postUrl(post) { return post.route || post.permalink || post.url || '#'; }

function mapArticle(post, idx) {
  const date = fmtDate(post.published_at || post.created_at);
  const f = parseFields(post);
  return {
    id: String(post.id || 'p-' + idx),
    cid: idx + 1,
    date,
    shortDate: date.slice(5),
    category: post.category_name || '随笔',
    categorySlug: post.category_slug || '',
    categoryUrl: post.category_slug ? '/category/' + post.category_slug + '/' : '',
    views: (post.view_count || 0).toLocaleString('en-US') + '°',
    comments: post.comment_count || 0,
    title: post.title || '未命名',
    excerpt: post.excerpt || '',
    note: f.note || f.momentTag || '',
    image: post.cover_image || f.cover || f.videoPoster || f.xGalleryCover || '/samples/fallback-mist.jpg',
    permalink: postUrl(post),
    url: postUrl(post),
  };
}
function mapMoment(m) {
  const date = fmtDate(m.created_at || m.updated_at);
  const content = String(m.content || '').trim();
  const title = content.split(/[\n。！？!?]/)[0].slice(0, 34) || '此刻';
  const images = Array.isArray(m.images) ? m.images : [];
  return {
    id: String(m.id || ''),
    date,
    shortDate: fmtShort(m.created_at),
    timeNote: fmtShort(m.created_at),
    location: m.location || '',
    mood: m.mood || '',
    title,
    views: (m.likes || 0).toLocaleString('en-US') + '°',
    comments: m.comment_count || 0,
    content,
    extraNote: '',
    image: images[0] || '',
    imageCaption: '',
    permalink: '/moments',
    url: '/moments',
    createdAt: m.created_at || m.updated_at || '',
  };
}
function mapPostMoment(post, idx) {
  const date = fmtDate(post.published_at || post.created_at);
  const f = parseFields(post);
  const content = String(post.excerpt || f.note || '').trim();
  return {
    id: 'post-m-' + String(post.id || idx),
    date,
    shortDate: fmtShort(post.published_at || post.created_at),
    timeNote: fmtShort(post.published_at || post.created_at),
    location: '',
    mood: f.mediaMeta || f.note || '',
    title: post.title || '此刻',
    views: (post.view_count || 0).toLocaleString('en-US') + '°',
    comments: post.comment_count || 0,
    content: content || post.title || '',
    extraNote: '',
    image: post.cover_image || f.cover || f.videoPoster || f.xGalleryCover || '',
    imageCaption: '',
    permalink: postUrl(post),
    url: postUrl(post),
    createdAt: post.published_at || post.created_at || '',
  };
}
function mapComment(c, idx) {
  return {
    id: String(c.id || 'c-' + idx),
    author: c.author || '访客',
    avatar: c.avatar || '',
    date: fmtDate(c.created_at),
    dateTime: c.created_at || '',
    articleId: c.post_id || '',
    article: c.post_title || '文章',
    quote: c.content || '',
    articleUrl: c.post_url || c.post_route || '',
    commentUrl: (c.post_url || c.post_route || '') + '#comments',
    site: '',
  };
}

function parseLines(raw) {
  return String(raw || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}
function parseJsonOrLines(raw) {
  const text = String(raw || '').trim();
  if (!text) return [];
  if (text.startsWith('[')) {
    try { const v = JSON.parse(text); return Array.isArray(v) ? v : []; } catch (_) {}
  }
  return parseLines(text).map((line) => line.split('|').map((s) => s.trim()));
}
function themeAsset(url) {
  const u = String(url || '').trim();
  if (!u) return '';
  if (/^(https?:)?\/\//i.test(u) || u.startsWith('data:')) return u;
  if (u.startsWith('/samples/') || u.startsWith('/fonts/') || u.startsWith('/brand/') || u === '/bohe.svg') return '/themes/blackh/assets' + u;
  if (u.startsWith('/')) return u;
  return '/themes/blackh/assets/samples/' + u.replace(/^samples\//, '');
}
function parseGallery(raw) {
  return parseJsonOrLines(raw).map((row, idx) => {
    const obj = Array.isArray(row)
      ? { title: row[0], date: row[1], note: row[2], image: row[3], url: row[4], span: row[5], album: row[6] }
      : row || {};
    return {
      id: 'ph-' + (idx + 1),
      date: obj.date || '',
      title: obj.title || '',
      note: obj.note || '',
      album: obj.album || '',
      desc: obj.desc || '',
      location: obj.location || '',
      image: themeAsset(obj.image) || '/themes/blackh/assets/samples/fallback-mist.jpg',
      permalink: obj.url || '',
      link: obj.url || '',
      span: obj.span === 'span-4' ? 'span-4' : 'span-6',
    };
  }).filter((x) => x.title || x.note).slice(0, 16);
}
function parseVideos(raw) {
  return parseJsonOrLines(raw).map((row, idx) => {
    const obj = Array.isArray(row)
      ? { title: row[0], date: row[1], duration: row[2], spec: row[3], caption: row[4], image: row[5], videoSrc: row[6], permalink: row[7] }
      : row || {};
    return {
      id: obj.id || 'vd-' + (idx + 1),
      date: obj.date || '',
      views: obj.views || '0°',
      comments: obj.comments || 0,
      title: obj.title || '',
      caption: obj.caption || '',
      spec: obj.spec || '16:9 · 影像',
      duration: obj.duration || '00:48',
      orientation: obj.orientation === 'portrait' ? 'portrait' : 'landscape',
      aspectRatio: obj.orientation === 'portrait' ? '9/16' : '16/9',
      image: themeAsset(obj.image) || '/themes/blackh/assets/samples/video-1.jpg',
      videoSrc: themeAsset(obj.videoSrc) || '',
      permalink: obj.permalink || obj.url || '',
    };
  }).filter((x) => x.title);
}

export async function fetchJson(path) {
  try {
    const res = await fetch(path, { credentials: 'same-origin' });
    if (!res.ok) return null;
    const body = await res.json();
    return body && body.code === 0 ? body.data : null;
  } catch (_) { return null; }
}
async function fetchMeting(api, server, type, id) {
  const text = String(api || DEFAULT_METING_API).trim() || DEFAULT_METING_API;
  const sep = text.includes('?') ? '&' : '?';
  const url = text + sep + 'server=' + encodeURIComponent(server || 'netease') + '&type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id);
  try {
    const res = await fetch(url, { credentials: 'omit' });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : Array.isArray(data && data.data) ? data.data : [];
  } catch (_) { return []; }
}
function freshMetingAudio(raw) {
  try {
    const u = new URL(raw, window.location.origin);
    if (u.origin === window.location.origin && /\/meting(?:\.php)?$/i.test(u.pathname) && u.searchParams.get('type') === 'url') {
      u.searchParams.set('stream', '1');
      u.searchParams.set('_v', String(Date.now()));
      return u.toString();
    }
  } catch (_) {}
  return raw;
}
function compactCoverUrl(raw) {
  const u = String(raw || '').trim();
  if (!u) return '';
  if (/\/meting(?:\.php)?\b/i.test(u) && /[?&]type=pic\b/i.test(u)) {
    return u.replace(/([?&]param=)(?:800y800|600y600|500y500)\b/i, '$1240y240');
  }
  return u;
}
function toTrack(t, idx, fallbackCover) {
  const title = t.title || t.name || '';
  if (!title) return null;
  const audioUrl = freshMetingAudio(t.audioUrl || t.url || '');
  const cover = compactCoverUrl(t.cover || t.pic || '');
  return {
    id: t.id || 'trk-' + (idx + 1),
    title,
    artist: t.artist || t.author || 'BOHE',
    year: String(t.year || ''),
    cover: cover ? themeAsset(cover) : (fallbackCover || DEFAULT_COVER),
    durationSec: Number(t.durationSec || 0) || 180,
    audioUrl: audioUrl || undefined,
    lyrics: t.lyrics || t.lrc || '',
  };
}
function mapMetingRows(rows, fallbackCover) {
  return (rows || []).map((r, i) => toTrack({ title: r.name || r.title, artist: r.artist || r.author, cover: r.pic || r.cover, audioUrl: r.url }, i, fallbackCover)).filter(Boolean);
}
function parsePlaylistTracks(raw, fallbackCover) {
  return parseJsonOrLines(raw).map((row, idx) => {
    const obj = Array.isArray(row)
      ? { title: row[0], artist: row[1], year: row[2], cover: row[3], audioUrl: row[4], durationSec: row[5], lyrics: row[6] }
      : row || {};
    return toTrack({
      title: obj.title || obj.name, artist: obj.artist, year: obj.year,
      cover: obj.cover || obj.pic, audioUrl: obj.audioUrl || obj.url || obj.audio,
      durationSec: obj.durationSec || obj.duration, lyrics: obj.lyrics || obj.lrc,
    }, idx, fallbackCover);
  }).filter(Boolean);
}

const MUSIC_SESSION_TTL = 5 * 60 * 1000;

function homeMusicKey(theme) {
  return JSON.stringify([
    theme.homeMusicEnabled, theme.homeMusicSourceMode, theme.homeMusicSingles,
    theme.homeMusicPlaylistId, theme.homeMusicSourceType, theme.homeMusicServer,
    theme.metingPlaylists, theme.musicPlaylist, theme.metingApiUrl, theme.metingServer,
    theme.homeMusicDefaultMode, theme.homeMusicDefaultVolume,
  ]);
}

function readCachedHomeMusic(theme) {
  const key = homeMusicKey(theme);
  try {
    const raw = sessionStorage.getItem('bh_home_music_v1');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.key === key && parsed.ts && (Date.now() - parsed.ts) < MUSIC_SESSION_TTL && parsed.data) {
      return parsed.data;
    }
  } catch (_) {}
  return null;
}

function writeCachedHomeMusic(key, data) {
  try {
    sessionStorage.setItem('bh_home_music_v1', JSON.stringify({ key, ts: Date.now(), data }));
  } catch (_) {}
}

async function resolveHomeMusic(theme) {
  const key = homeMusicKey(theme);
  const cached = readCachedHomeMusic(theme);
  if (cached) return cached;
  const g = window.__BH_HOME_MUSIC_INFLIGHT__ || (window.__BH_HOME_MUSIC_INFLIGHT__ = {});
  if (g.key === key && g.promise) return g.promise;
  g.key = key;
  g.promise = resolveHomeMusicUncached(theme).then((res) => {
    writeCachedHomeMusic(key, res);
    return res;
  }).catch((e) => {
    if (g.key === key) { g.key = ''; g.promise = null; }
    throw e;
  });
  return g.promise;
}

async function resolveHomeMusicUncached(theme) {
  const enabled = String(theme.homeMusicEnabled ?? '1') !== '0';
  const sourceMode = theme.homeMusicSourceMode || 'inherit';
  const defaultMode = theme.homeMusicDefaultMode || 'order';
  const defaultVolume = Number(theme.homeMusicDefaultVolume || 75) || 75;
  const api = theme.metingApiUrl || DEFAULT_METING_API;
  const defaultServer = theme.metingServer || 'netease';
  let tracks = [];
  if (enabled) {
    if (sourceMode === 'singles') {
      const singles = parseJsonOrLines(theme.homeMusicSingles);
      const result = [];
      for (let i = 0; i < singles.length; i++) {
        const item = Array.isArray(singles[i]) ? null : singles[i];
        if (!item) continue;
        if (item.sourceType === 'custom' || (item.url && !item.id)) {
          const tr = toTrack({ title: item.name || '未名曲目', artist: item.artist, audioUrl: item.url, cover: item.cover || item.pic, lyrics: item.lrc }, result.length);
          if (tr) result.push(tr);
        } else if (item.id) {
          const rows = await fetchMeting(api, item.server || defaultServer, 'song', item.id);
          rows.forEach((r) => {
            const tr = toTrack({ title: item.name || r.name || r.title, artist: item.artist || r.artist, audioUrl: r.url, cover: item.cover || r.pic, lyrics: item.lrc || r.lrc }, result.length);
            if (tr) result.push(tr);
          });
        }
      }
      tracks = result;
    } else if (sourceMode === 'playlist' && theme.homeMusicPlaylistId) {
      const ids = String(theme.homeMusicPlaylistId).split(',').map((s) => s.trim()).filter(Boolean);
      const type = theme.homeMusicSourceType || 'playlist';
      const server = theme.homeMusicServer || defaultServer;
      const result = [];
      for (const id of ids) {
        const rows = await fetchMeting(api, server, type === 'song' ? 'song' : type, id);
        rows.forEach((r) => {
          const tr = toTrack({ title: r.name || r.title, artist: r.artist || r.author, audioUrl: r.url, cover: r.pic || r.cover, lyrics: r.lrc }, result.length);
          if (tr) result.push(tr);
        });
      }
      tracks = result;
    } else {
      let pls = [];
      try { pls = JSON.parse(theme.metingPlaylists || '[]'); } catch (_) { pls = []; }
      if (Array.isArray(pls) && pls.length) {
        const pl = pls[0] || {};
        const rows = await fetchMeting(api, pl.server || defaultServer, pl.type === 'album' ? 'album' : 'playlist', pl.id);
        tracks = mapMetingRows(rows, pl.cover || DEFAULT_COVER);
      }
      if (!tracks.length) tracks = parsePlaylistTracks(theme.musicPlaylist, DEFAULT_COVER);
    }
  }
  return { enabled, tracks, homeMusic: { enabled, mode: sourceMode, defaultMode, defaultVolume } };
}

async function fetchAllPosts() {
  const data = await fetchJson('/api/v1/posts?pageSize=100');
  return (data && Array.isArray(data.items) ? data.items : []).map((p) => ({
    ...p,
    url: p.route || p.url || p.permalink || '#',
    permalink: p.route || p.url || p.permalink || '#',
  }));
}

export async function buildHomeData() {
  const scope = (window.__LILL_SSR__ && window.__LILL_SSR__.scope) || {};
  const theme = scope.theme || {};
  const site = scope.site || {};
  const homeMomentLimit = Math.min(40, Math.max(3, parseInt(theme.homeMomentLimit, 10) || 20));
  const homeCommentLimit = Math.min(30, Math.max(3, parseInt(theme.homeCommentLimit, 10) || 10));
  const cachedMusic = readCachedHomeMusic(theme);
  const musicEnabled = String(theme.homeMusicEnabled ?? '1') !== '0';
  const defaultMusic = cachedMusic || {
    enabled: musicEnabled,
    tracks: [],
    homeMusic: {
      enabled: musicEnabled,
      mode: theme.homeMusicSourceMode || 'inherit',
      defaultMode: theme.homeMusicDefaultMode || 'order',
      defaultVolume: Number(theme.homeMusicDefaultVolume || 75) || 75,
    },
  };
  // 外部 Meting 歌单绝不阻塞首屏渲染：有缓存即刻命中，无缓存后台异步拉取并推送给导航音乐引擎
  if (!cachedMusic && musicEnabled) {
    resolveHomeMusic(theme).then((res) => {
      if (!res) return;
      if (window.__BLACKH_DATA__) {
        window.__BLACKH_DATA__.tracks = res.tracks || [];
        window.__BLACKH_DATA__.homeMusic = res.homeMusic || defaultMusic.homeMusic;
      }
      if (window.BHNavMusic && typeof window.BHNavMusic.setTracks === 'function') {
        window.BHNavMusic.setTracks(res.tracks || [], res.homeMusic || null);
      }
    }).catch(() => {});
  }

  const [postsRaw, momentsData, pagesData, commentsData] = await Promise.all([
    fetchAllPosts(),
    fetchJson('/api/v1/moments?pageSize=' + homeMomentLimit),
    fetchJson('/api/v1/pages'),
    fetchJson('/api/v1/comments/recent?limit=' + homeCommentLimit),
  ]);
  const music = defaultMusic;

  const posts = postsRaw.length ? postsRaw : (Array.isArray(scope.posts) ? scope.posts : []);
  const plainPosts = posts.filter((p) => contentTypeOf(p) === 'post');
  const articles = (plainPosts.length ? plainPosts : posts).map((p, i) => mapArticle(p, i));

  const pages = Array.isArray(pagesData) ? pagesData : [];
  const pageBySlug = {};
  pages.forEach((p) => { if (p && p.slug) pageBySlug[String(p.slug).toLowerCase()] = p; });
  const pageUrl = (slug, setting, fallback) => {
    const configured = String(setting || '').trim();
    if (configured) return configured;
    const p = pageBySlug[slug];
    return (p && (p.route || p.url)) || fallback;
  };

  const momentsRaw = momentsData && Array.isArray(momentsData.items) ? momentsData.items : [];
  const momentPosts = posts.filter((p) => contentTypeOf(p) === 'moment').map(mapPostMoment);
  let recentMoments = [...momentPosts, ...momentsRaw.map(mapMoment)]
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .slice(0, homeMomentLimit);
  if (!recentMoments.length && articles.length) {
    recentMoments = articles.slice(0, 6).map((a, idx) => ({
      id: 'm-' + (a.id || idx), date: a.date, shortDate: a.shortDate, timeNote: a.shortDate,
      location: '', mood: a.category, title: a.title, views: a.views, comments: a.comments,
      content: a.excerpt, extraNote: '', image: a.image, imageCaption: '', permalink: a.permalink, url: a.permalink,
    }));
  }

  const cats = scope.sidebar && Array.isArray(scope.sidebar.categories) ? scope.sidebar.categories : [];
  const wanted = String(theme.curatedCategorySlugs || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const metaLines = {};
  parseLines(theme.categoryMetaMap).forEach((line) => {
    const parts = line.split('|').map((s) => s.trim());
    if (parts[0]) metaLines[parts[0].toLowerCase()] = { wm: parts[1] || '', slogan: parts[2] || '' };
  });
  let selected = cats.filter((c) => (c.post_count || 0) > 0);
  if (wanted.length) selected = wanted.map((slug) => cats.find((c) => String(c.slug).toLowerCase() === slug)).filter(Boolean);
  if (!selected.length) selected = cats.slice(0, 3);
  const curatedCategories = selected.slice(0, 3).map((cat, idx) => {
    const slug = String(cat.slug || '');
    const wmMeta = metaLines[slug.toLowerCase()] || {};
    const wm = (wmMeta.wm || slug.replace(/[^a-z0-9]+/gi, ' ').trim() || cat.name || 'NOTES').toUpperCase();
    const catPosts = articles.filter((a) => a.categorySlug === slug);
    return {
      id: 'cat-' + slug, mid: idx + 1, watermark: wm,
      eyebrow: pad2(idx + 1) + ' · ' + wm,
      name: cat.name || slug, slogan: wmMeta.slogan || (cat.description || ''),
      count: cat.post_count || catPosts.length,
      url: cat.route || cat.url || '/category/' + slug + '/',
      permalink: cat.route || cat.url || '/category/' + slug + '/',
      posts: (catPosts.length ? catPosts : articles).slice(0, 8),
    };
  }).filter((c) => c.posts.length > 0);

  const commentRows = Array.isArray(commentsData)
    ? commentsData
    : (commentsData && Array.isArray(commentsData.items) ? commentsData.items : []);
  let mindfulComments = commentRows.map(mapComment);
  if (!mindfulComments.length) {
    mindfulComments = [{
      id: 'welcome', author: theme.authorName || '薄荷',
      avatar: theme.authorAvatar || '/samples/lead-sea-steps.jpg',
      date: fmtDate(new Date().toISOString()), dateTime: new Date().toISOString(),
      articleId: '', article: '欢迎来到' + (theme.siteBrandName || site.name || '薄荷 BOHE'),
      quote: '这里还没有评论。第一句话，留给你。', articleUrl: '', commentUrl: '', site: '', empty: true,
    }];
  }

  const articlesUrl = pageUrl('articles', theme.articlesPageUrl, '/page/articles');
  const momentsUrl = pageUrl('moments', theme.momentsPageUrl, '/moments');
  const galleryUrl = pageUrl('gallery', theme.galleryPageUrl, '/page/gallery');
  const videosUrl = pageUrl('videos', theme.videosPageUrl, '/page/videos');
  const musicUrl = pageUrl('music', theme.musicPageUrl, '/page/music');
  const doubanUrl = pageUrl('douban', theme.doubanPageUrl, '/page/douban');
  const bangumiUrl = pageUrl('bangumi', theme.bangumiPageUrl, '/page/bangumi');
  const aboutUrl = pageUrl('about', theme.aboutPageUrl, '/page/about');
  const friendsUrl = pageUrl('friends', theme.friendsPageUrl, '/page/friends');
  const archiveUrl = String(theme.archivePageUrl || '').trim() || '/archive';
  const guestbookUrl = String(theme.guestbookPageUrl || '').trim() || momentsUrl;

  const galleryPosts = posts.filter((p) => contentTypeOf(p) === 'gallery');
  let galleryItems = galleryPosts.length
    ? galleryPosts.slice(0, 16).map((p, idx) => {
        const f = parseFields(p);
        const url = postUrl(p);
        return {
          id: 'ph-' + String(p.id || idx + 1),
          date: fmtDate(p.published_at || p.created_at),
          title: p.title || '相册',
          note: String(p.excerpt || f.note || '').trim(),
          album: p.title || '',
          desc: String(p.excerpt || '').trim(),
          location: String(f.location || '').trim(),
          image: coverOf(p, idx),
          permalink: url,
          link: url,
          span: idx % 3 === 0 ? 'span-6' : 'span-4',
        };
      })
    : parseGallery(theme.galleryItems).map((it, idx) => ({
        ...it,
        permalink: it.permalink || galleryUrl + '?item=' + idx,
        link: it.link || it.permalink || galleryUrl + '?item=' + idx,
      }));
  if (!galleryItems.length) {
    const samplePhotos = [
      { title: '退潮以后的湿石阶与海湾', date: '2026.11.24', note: '沿着岸边走了快五公里，风不大', image: '/samples/lead-sea-steps.jpg', album: '海与山谷' },
      { title: '深秋山谷里还没散完的晨雾', date: '2026.11.16', note: '赶早出门才撞见这一段亮色', image: '/samples/photo-2.jpg', album: '海与山谷' },
      { title: '午后斜进玻璃幕墙的冷白线条', date: '2026.11.09', note: '抬头正好切出干净的几何影', image: '/samples/art-night-city.jpg', album: '街角与窗' },
      { title: '老街河边的旧白墙和木船', date: '2026.10.30', note: '买菜绕路顺手按的', image: '/samples/art-portrait-alley.jpg', album: '街角与窗' },
      { title: '凑太近的小猫鼻子', date: '2026.10.22', note: '它在嗅镜头盖', image: '/samples/art-portrait-cat.jpg', album: '近处的光' },
      { title: '关掉手机那晚的书桌一角', date: '2026.10.14', note: '桌上只剩本子和半杯温水', image: '/samples/art-bright-desk.jpg', album: '近处的光' },
      { title: '雨后林间的瀑布和青苔', date: '2026.09.28', note: '水汽把镜头糊了一圈', image: '/samples/photo-1.jpg', album: '海与山谷' },
      { title: '木桌、咖啡杯和靠窗的空位', date: '2026.09.11', note: '坐着改完半篇草稿', image: '/samples/art-warm-coffee.jpg', album: '街角与窗' },
      { title: '山脊背后的晚风与云层', date: '2026.08.24', note: '天色暗下来只用了十分钟', image: '/samples/photo-3.jpg', album: '海与山谷' },
      { title: '阴天海面的三种灰，一直站到天黑才往回走', date: '2026.08.06', note: '十张里最喜欢的一张，留着以后慢慢翻', image: '/samples/photo-4.jpg', album: '海与山谷' },
    ];
    galleryItems = samplePhotos.map((it, idx) => ({
      id: 'ph-' + (idx + 1),
      date: it.date,
      title: it.title,
      note: it.note,
      album: it.album,
      image: themeAsset(it.image),
      permalink: galleryUrl + '?item=' + idx,
      link: galleryUrl + '?item=' + idx,
      span: idx % 3 === 0 ? 'span-6' : 'span-4',
    }));
  }

  const videoPosts = posts.filter((p) => contentTypeOf(p) === 'video');
  const videoItems = videoPosts.length
    ? videoPosts.slice(0, 16).map((p, idx) => {
        const f = parseFields(p);
        return {
          id: 'vd-' + String(p.id || idx + 1),
          date: fmtDate(p.published_at || p.created_at),
          views: (p.view_count || 0).toLocaleString('en-US') + '°',
          comments: p.comment_count || 0,
          title: p.title || '影像',
          caption: String(p.excerpt || f.note || '').trim(),
          spec: String(f.videoSpec || f.mediaMeta || '16:9 · 影像'),
          duration: String(f.videoDuration || '00:48'),
          orientation: f.videoOrientation === 'portrait' ? 'portrait' : 'landscape',
          aspectRatio: f.videoOrientation === 'portrait' ? '9/16' : '16/9',
          image: themeAsset(f.videoPoster || p.cover_image) || coverOf(p, idx),
          videoSrc: themeAsset(f.videoUrl || f.videoSrc || ''),
          permalink: postUrl(p),
        };
      })
    : parseVideos(theme.videoItems).map((it) => ({
        ...it,
        permalink: it.permalink || videosUrl,
      }));

  const portals = [
    { id: 'articles', label: '文章', en: 'Articles', summary: '所有按时间写下来的文字，都能在这里翻到。', href: articlesUrl },
    { id: 'moments', label: '动态', en: 'Moments', summary: '平时随手记的碎片、半句话和没配长文的图。', href: momentsUrl },
    { id: 'gallery', label: '相册', en: 'Gallery', summary: '散落在各处的随手拍，按日子收在一块。', href: galleryUrl },
    { id: 'videos', label: '视频', en: 'Videos', summary: '几段站着发呆时录下来的小片子和环境声。', href: videosUrl },
    { id: 'music', label: '音乐', en: 'Music', summary: '写字和发呆时循环最多的一小叠唱片。', href: musicUrl },
    { id: 'douban', label: '豆瓣', en: 'Douban', summary: '看过的电影、读过的书与循环过的唱片。', href: doubanUrl },
    { id: 'bangumi', label: '番剧', en: 'Bangumi', summary: '正在追和已经看完的动画与国创记录。', href: bangumiUrl },
    { id: 'archive', label: '归档', en: 'Timeline', summary: '按年份把文章、动态和影像串成一条时间线。', href: archiveUrl },
    { id: 'friends', label: '友链', en: 'Friends', summary: '平时常去串门的几位独立博客朋友。', href: friendsUrl },
    { id: 'about', label: '关于', en: 'About', summary: '关于博主本人、这个小站怎么来的，以及怎么找到我。', href: aboutUrl },
  ];

  const mapNavItem = (entry) => {
    const raw = entry && typeof entry === 'object' ? entry : {};
    const label = String(raw.label || '').trim();
    const href = String(raw.href || '').trim() || '#';
    const children = Array.isArray(raw.children) ? raw.children.map((child) => {
      const c = child && typeof child === 'object' ? child : {};
      const cLabel = String(c.label || '').trim();
      const cHref = String(c.href || '').trim() || '#';
      if (!cLabel) return null;
      return { label: cLabel, href: cHref, active: Boolean(c.active), external: /^(https?:)?\/\//i.test(cHref) };
    }).filter(Boolean) : [];
    if (!label) return null;
    return {
      label,
      href,
      sectionId: href === '/' || href === '#top' ? 'top' : undefined,
      active: Boolean(raw.active),
      external: /^(https?:)?\/\//i.test(href),
      children,
    };
  };
  const runtimeNav = Array.isArray(theme.navMenu) ? theme.navMenu.map(mapNavItem).filter(Boolean) : null;
  const defaultNav = [
    { label: '首页', href: '/', sectionId: 'top', active: true, external: false, children: [] },
    { label: '文章', href: articlesUrl, active: false, external: false, children: [] },
    { label: '动态', href: momentsUrl, active: false, external: false, children: [] },
    { label: '相册', href: galleryUrl, active: false, external: false, children: [] },
    { label: '视频', href: videosUrl, active: false, external: false, children: [] },
    { label: '音乐', href: musicUrl, active: false, external: false, children: [] },
    { label: '关于', href: aboutUrl, active: false, external: false, children: [] },
  ];

  return {
    mode: 'typecho',
    themeUrl: THEME_URL,
    siteUrl: '',
    site: {
      brand: theme.siteBrandName || site.name || '薄荷 BOHE',
      title: site.name || '薄荷 BOHE',
      description: site.description || '',
      keywords: theme.seoSiteKeywords || site.keywords || '',
      heroTitle: theme.heroTitle || "HI! I'M BOHE",
      heroAnimation: theme.heroAnimation || 'glass',
      heroPixelMediaUrl: String(theme.heroPixelMediaUrl || '').trim(),
      subtitle: theme.heroSubtitle || '写字、拍照，以及一些没用的细节。',
      bio: theme.heroBio || '这里是一张一直在写的白纸。慢慢更新，也慢慢等一场雨。',
      authorName: theme.authorName || '薄荷',
      authorHandle: 'BOHE',
      authorAvatar: theme.authorAvatar || '/samples/lead-sea-steps.jpg',
      footerNote: theme.footerNote || '白纸一张，慢慢写。',
      icp: theme.icpCode || '',
      momentSource: 'lill',
    },
    nav: runtimeNav || defaultNav,
    featuredArticles: articles,
    recentMoments,
    curatedCategories,
    photoWallItems: galleryItems,
    latestVideos: videoItems,
    mindfulComments,
    tracks: music.tracks,
    homeMusic: music.homeMusic,
    portals,
    links: { galleryUrl, videosUrl, guestbookUrl, archiveUrl, adminUrl: '/admin/' },
  };
}

export async function bootHome() {
  document.body.classList.add('bh-home');
  const data = await buildHomeData();
  window.__BLACKH_DATA__ = data;
  if (
    window.BHNavMusic &&
    typeof window.BHNavMusic.setTracks === 'function' &&
    ((data.tracks && data.tracks.length > 0) || (data.homeMusic && data.homeMusic.enabled === false))
  ) {
    window.BHNavMusic.setTracks(data.tracks || [], data.homeMusic || null);
  }
}

export { contentTypeOf, coverOf, postUrl, mapArticle, mapMoment, parseGallery, parseVideos, parseLines, parseJsonOrLines, themeAsset, resolveHomeMusic, THEME_URL, DEFAULT_METING_API };
