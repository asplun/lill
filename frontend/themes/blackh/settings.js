/* blackH · 薄荷 BOHE 主题可视化设置工作台 */
(function () {
  'use strict';

  var THEME_ID = 'blackh';
  var API_BASE = '/api/v1/admin/themes/' + THEME_ID + '/settings';
  var TOKEN = '';
  var CSRF = '';
  try {
    TOKEN = localStorage.getItem('lill_token') || '';
    CSRF = localStorage.getItem('lill_csrf_token') || '';
  } catch (e) {}

  var PANELS = [
    {
      id: 'brand', section: '全站外观', title: '基础与首屏', icon: '◐',
      desc: '站点品牌名、首屏玻璃大字、作者信息、站点图标与分享封面。',
      groups: [
        { id: 'brand-hero', title: '品牌与首屏', icon: '✦', desc: '站点显示名、首屏动画样式（玻璃水波大字 / 像素扫描线阵）、扫描线自定义素材、主标题、副标题和简介。', keys: ['siteBrandName', 'heroTitle', 'heroAnimation', 'heroPixelMediaUrl', 'heroSubtitle', 'heroBio'] },
        { id: 'brand-home', title: '首页内容数量', icon: '▦', desc: '首页动态融合列表与走心评论区读取的条数上限。', keys: ['homeMomentLimit', 'homeCommentLimit'] },
        { id: 'brand-author', title: '作者与页脚', icon: '◌', desc: '作者署名、头像、页脚小字与备案号。', keys: ['authorName', 'authorAvatar', 'footerNote', 'icpCode'] },
        { id: 'brand-appearance', title: '明暗外观', icon: '◑', desc: '访客首次打开站点时的默认明暗模式，以及导航栏切换按钮是否显示。', keys: ['themeDefaultMode', 'themeToggleEnabled'] },
        { id: 'brand-icon', title: '站点图标、SEO 与自定义样式', icon: '◈', desc: '浏览器标签图标、社交分享默认封面、SEO 站点信息与全站自定义 CSS。', keys: ['faviconUrl', 'ogImage', 'seoSiteName', 'seoSiteDesc', 'seoSiteKeywords', 'custom_css'] }
      ]
    },
    {
      id: 'music', section: '页面内容', title: '音乐播放器', icon: '♫',
      desc: '首页与全站全局播放器设置、音乐页多歌单配置与播放行为。',
      groups: [
        { id: 'home-music', title: '首页与全站播放器', icon: '♪', desc: '单独为首页顶栏与全站音乐胶囊指定显示策略、音源与播放行为；未填写独立音源时自动跟随音乐页首张歌单。', keys: ['homeMusicEnabled', 'homeMusicSourceMode', 'homeMusicServer', 'homeMusicSourceType', 'homeMusicPlaylistId', 'homeMusicSingles', 'homeMusicDefaultMode', 'homeMusicDefaultVolume'] },
        { id: 'music-playlists', title: '音乐页歌单', icon: '▣', desc: '音乐页按歌单维度管理：自由添加、删除或调整多张歌单与专辑标签，名称和封面留空时自动读取。', keys: ['metingServer', 'metingPlaylists', 'metingApiUrl', 'musicPlaylist'] },
        { id: 'music-behavior', title: '音乐页播放行为', icon: '◎', desc: '音乐页进入播放态时的默认循环方式、初始音量与进度条音频可视化。', keys: ['musicDefaultMode', 'musicDefaultVolume', 'musicVisualizer'] },
        { id: 'music-auth', title: '平台认证与音质', icon: '⚿', desc: '支持网易云 / QQ 音乐 / 酷狗 / 汽水音乐直接扫码登录，Cookie 自动写入服务端；也可手动粘贴 Cookie。Cookie 不回显浏览器，留空保存保持原值。', keys: ['musicBitrate', 'musicCookieTencent', 'musicCookieNetease', 'musicCookieKugou', 'musicCookieKuwo', 'musicCookieMigu', 'musicCookieQishui', 'qishuiSignerUrl', 'metingUpstreamUrl'] },
        { id: 'music-test', title: '接口连通性', icon: '⌁', special: 'meting', desc: '测试当前 Meting 接口是否能按歌单 ID 返回曲目。' }
      ]
    },
    {
      id: 'content', section: '页面内容', title: '内容与分类', icon: '▤',
      desc: '控制首页精选分类、动态分类 slug、分类水印、文章阅读默认值与说说页面行为。',
      groups: [
        { id: 'content-tax', title: '分类与水印映射', icon: '▥', desc: '动态分类、首页精选分类与分类组头英文水印。', keys: ['momentsCategorySlug', 'curatedCategorySlugs', 'categoryMetaMap'] },
        { id: 'content-reading', title: '阅读体验与文章页', icon: '☰', desc: '文章列表每页数量、文章详情页阅读设置的默认字号 / 行高 / 正文宽度，以及文章列表页标题。', keys: ['posts_per_page', 'readerFontSize', 'readerLineHeight', 'readerContentWidth', 'articlesPageTitle', 'articlesPageSlogan'] },
        { id: 'content-moments', title: '说说页面', icon: '✎', desc: '说说页标题、一次加载的动态数量，以及未登录时纸张里随机动态的轮换间隔。', keys: ['momentsPageTitle', 'momentsPageSize', 'momentsQuoteInterval'] }
      ]
    },
    {
      id: 'media', section: '页面内容', title: '相册与视频', icon: '▧',
      desc: '配置相册与影像页面的标题、口号、显示上限与数据源；留空时自动读取对应内容类型文章与内置精选集。',
      groups: [
        { id: 'media-gallery', title: '相册页面', icon: '▨', desc: '相册页标题、口号、最多显示的文件夹数量与照片数据源；留空时使用主题内置精选集。', keys: ['galleryItems', 'galleryPageTitle', 'galleryPageSlogan', 'galleryAlbumLimit'] },
        { id: 'media-video', title: '影像页面', icon: '▩', desc: '影像页标题、口号、最多显示条数与影像数据源；支持直链 mp4/webm、B 站链接或外链播放器。', keys: ['videoItems', 'videosPageTitle', 'videosPageSlogan', 'videoItemLimit'] }
      ]
    },
    {
      id: 'shelf', section: '页面内容', title: '豆瓣与番剧', icon: '◫',
      desc: '配置豆瓣书影音与 B 站 / Bangumi 追番数据源、账号同步、手动补充及 iPhone Duo 双屏展开动效。',
      groups: [
        { id: 'shelf-douban', title: '豆瓣书影音', icon: '◧', desc: '填写豆瓣用户 ID 自动同步看过/在看/想看；Cookie 仅存于服务端，不回显浏览器。', keys: ['doubanPageTitle', 'doubanPageSlogan', 'doubanUid', 'doubanCookie', 'doubanTypes', 'doubanFeedUrl', 'doubanManualItems'] },
        { id: 'shelf-bangumi', title: '番剧追番', icon: '◨', desc: '支持 B 站 UID（公开或 SESSDATA）与 Bangumi.tv 用户名同步，也支持自定义 Feed 或手动补充。', keys: ['bangumiPageTitle', 'bangumiPageSlogan', 'bangumiSource', 'bilibiliUid', 'bilibiliSessdata', 'bilibiliBangumiType', 'bangumiUsername', 'bangumiFeedUrl', 'bangumiManualItems'] },
        { id: 'shelf-display', title: '展示与展开动效', icon: '◩', desc: '统一控制豆瓣与番剧两页的默认分组、桌面海报列数、演示兜底与双屏展开动效档位。', keys: ['mediaDefaultGroup', 'mediaGridColumns', 'mediaDuoMotion', 'mediaShowDemo'] }
      ]
    },
    {
      id: 'pages', section: '布局结构', title: '页面与友链', icon: '↗',
      desc: '覆盖各独立页面直达路径以及邻居友链列表。',
      groups: [
        { id: 'pages-nav', title: '导航栏菜单与显示', icon: '☰', desc: '可视化编辑主导航菜单：增删、排序主菜单，并为任意菜单添加二级子菜单；同时控制搜索按钮与后台入口。', keys: ['navMenuItems', 'navShowSearch', 'navShowAdmin'] },
        { id: 'pages-links', title: '独立页面链接', icon: '↗', desc: '各独立页面、搜索页与归档 / 留言入口的跳转路径。', keys: ['articlesPageUrl', 'momentsPageUrl', 'galleryPageUrl', 'videosPageUrl', 'musicPageUrl', 'doubanPageUrl', 'bangumiPageUrl', 'aboutPageUrl', 'friendsPageUrl', 'guestbookPageUrl', 'archivePageUrl', 'searchPageUrl'] },
        { id: 'pages-friends', title: '友链页面', icon: '◉', desc: '友链页标题、口号与邻居博客列表，支持头像、简介与链接。', keys: ['friendsPageTitle', 'friendsPageSlogan', 'friendLinks'] },
        { id: 'pages-about', title: '关于页面', icon: '◌', desc: '关于页标题与副标题；正文内容在后台独立页面中编辑。', keys: ['aboutPageTitle', 'aboutPageSlogan'] },
        { id: 'pages-preview', title: '预览入口', icon: '◈', special: 'links', desc: '保存后可点击查看对应前台页面。' }
      ]
    },
    {
      id: 'backup', section: '系统维护', title: '备份与配置', icon: '⛁',
      desc: '主题配置导出、导入与恢复默认值。',
      groups: [
        { id: 'backup-io', title: '配置导出与恢复', icon: '⇅', special: 'backup', desc: '把当前全部主题设置导出为 JSON，或从备份文件恢复。' }
      ]
    }
  ];

  var IMAGE_KEYS = { authorAvatar: 'avatar', faviconUrl: 'icon', ogImage: 'wide' };
  var TOGGLE_KEYS = { homeMusicEnabled: true, musicVisualizer: true, themeToggleEnabled: true, navShowSearch: true, navShowAdmin: true, mediaShowDemo: true };
  var SEG_KEYS = { heroAnimation: true, homeMusicSourceMode: true, homeMusicServer: true, homeMusicSourceType: true, homeMusicDefaultMode: true, metingServer: true, musicDefaultMode: true, musicBitrate: true, themeDefaultMode: true, doubanTypes: true, bangumiSource: true, bilibiliBangumiType: true, mediaDefaultGroup: true, mediaGridColumns: true, mediaDuoMotion: true };
  var RANGE_KEYS = { homeMusicDefaultVolume: true, musicDefaultVolume: true, readerFontSize: true, readerLineHeight: true, readerContentWidth: true, momentsQuoteInterval: true };

  /* 分组定义见上方 PANELS（大类 → 小类导航 → 小类卡片）。 */

  var NAV_MENU_KEY = 'navMenuItems';
  var LIST_DEFS = {
    homeMusicSingles: {
      title: '首页 / 全站独立单曲列表',
      hint: '选「独立单曲直链列表」模式时生效。平台单曲 ID 会自动走 Meting 接口解析，自定义直链直接播放。',
      addLabel: '+ 添加单曲',
      mediaProp: 'cover',
      mediaClass: '',
      create: function () { return { sourceType: 'custom', server: '', id: '', name: '', artist: '', url: '', cover: '', lrc: '' }; },
      fields: [
        { prop: 'sourceType', label: '来源', type: 'seg', options: [['custom', '自定义直链'], ['meting', '平台单曲 ID']] },
        { prop: 'server', label: '平台', type: 'select', options: [['', '跟随默认'], ['netease', '网易云'], ['tencent', 'QQ 音乐'], ['kugou', '酷狗'], ['kuwo', '酷我'], ['migu', '咪咕'], ['qishui', '汽水音乐']] },
        { prop: 'id', label: '单曲 ID（平台填）', type: 'text', placeholder: '如 1868553' },
        { prop: 'name', label: '歌名（直链必填）', type: 'text', placeholder: '歌名' },
        { prop: 'artist', label: '歌手（可选）', type: 'text' },
        { prop: 'url', label: '音频直链 URL（直链填）', type: 'text', placeholder: 'https://…mp3', full: true },
        { prop: 'cover', label: '封面图 URL（可选）', type: 'text', full: true },
        { prop: 'lrc', label: '歌词 URL 或 LRC（可选）', type: 'text', full: true }
      ]
    },
    metingPlaylists: {
      title: '音乐页歌单列表',
      hint: '支持不限数量的歌单 / 专辑标签，拖动排序可用上下箭头；填写平台 ID 即可自动读取曲目、封面与歌词。',
      addLabel: '+ 添加歌单 / 专辑',
      mediaProp: 'cover',
      mediaClass: '',
      create: function () { return { type: 'playlist', id: '', name: '', server: '', cover: '' }; },
      fields: [
        { prop: 'type', label: '类型', type: 'seg', options: [['playlist', '歌单'], ['album', '专辑']] },
        { prop: 'server', label: '平台', type: 'select', options: [['', '跟随默认平台'], ['netease', '网易云'], ['tencent', 'QQ 音乐'], ['kugou', '酷狗'], ['kuwo', '酷我'], ['migu', '咪咕'], ['qishui', '汽水音乐']] },
        { prop: 'id', label: '歌单 / 专辑 ID', type: 'text', placeholder: '如 1805318654', full: true },
        { prop: 'name', label: '歌单名称（留空自动读取）', type: 'text', placeholder: '显示在顶部标签上的名称' },
        { prop: 'cover', label: '自定义封面 URL（可选）', type: 'text', placeholder: 'https://…' }
      ]
    },
    galleryItems: {
      title: '相册数据源',
      hint: '留空时相册页使用主题内置精选集；添加条目后优先作为相册页数据源。同一「文件夹分组」名称的照片会收进同一个文件夹。',
      addLabel: '+ 添加照片 / 影集',
      mediaProp: 'image',
      mediaClass: 'is-wide',
      create: function () { return { title: '', date: '', note: '', image: '', url: '', span: 'span-6', album: '' }; },
      fields: [
        { prop: 'title', label: '标题', type: 'text', placeholder: '照片标题' },
        { prop: 'date', label: '日期', type: 'text', placeholder: '2026.11.24' },
        { prop: 'album', label: '文件夹分组', type: 'text', placeholder: '如：海与山谷（同名照片收进同一文件夹）', full: true },
        { prop: 'note', label: '说明', type: 'text', placeholder: '一句话说明', full: true },
        { prop: 'image', label: '图片 URL', type: 'text', placeholder: 'https://…' },
        { prop: 'span', label: '版面跨度', type: 'select', options: [['span-6', '宽（span-6）'], ['span-4', '窄（span-4）']] },
        { prop: 'url', label: '链接 URL（可选）', type: 'text', placeholder: '点击后跳转地址', full: true }
      ]
    },
    videoItems: {
      title: '视频数据源',
      hint: '留空时视频页使用主题内置精选集；添加后优先展示。视频 URL 支持直链 mp4/webm、B 站链接或外链播放器。',
      addLabel: '+ 添加视频',
      mediaProp: 'image',
      mediaClass: 'is-wide',
      create: function () { return { title: '', date: '', duration: '', spec: '16:9 · 24fps', caption: '', image: '', videoSrc: '', url: '' }; },
      fields: [
        { prop: 'title', label: '标题', type: 'text', placeholder: '影像标题' },
        { prop: 'date', label: '日期', type: 'text', placeholder: '2026.11.19' },
        { prop: 'duration', label: '时长', type: 'text', placeholder: '03:12' },
        { prop: 'spec', label: '规格', type: 'text', placeholder: '16:9 · 24fps' },
        { prop: 'caption', label: '说明', type: 'text', placeholder: '影片说明', full: true },
        { prop: 'image', label: '封面 URL', type: 'text', placeholder: 'https://…' },
        { prop: 'videoSrc', label: '视频 URL', type: 'text', placeholder: 'mp4/webm 或 B 站链接' },
        { prop: 'url', label: '链接 URL（可选）', type: 'text', placeholder: '进入影院页地址', full: true }
      ]
    },
    friendLinks: {
      title: '友链列表',
      hint: '留空时友链页使用内置示例邻居。',
      addLabel: '+ 添加友链',
      mediaProp: 'avatar',
      mediaClass: 'is-round',
      create: function () { return { name: '', url: '', bio: '', avatar: '' }; },
      fields: [
        { prop: 'name', label: '名称', type: 'text', placeholder: '站点名称' },
        { prop: 'url', label: '网址', type: 'text', placeholder: 'https://…' },
        { prop: 'bio', label: '一句简介', type: 'text', placeholder: '站点简介', full: true },
        { prop: 'avatar', label: '头像 URL（可选）', type: 'text', placeholder: 'https://…' }
      ]
    },
    categoryMetaMap: {
      title: '分类英文水印与口号',
      hint: '每行的 slug 对应分类别名；英文水印会放大显示在分类组头，口号显示在标题下方。',
      addLabel: '+ 添加分类映射',
      mediaProp: '',
      create: function () { return { slug: '', watermark: '', slogan: '' }; },
      fields: [
        { prop: 'slug', label: '分类 slug', type: 'text', placeholder: 'diary' },
        { prop: 'watermark', label: '英文水印', type: 'text', placeholder: 'DIARY' },
        { prop: 'slogan', label: '一句口号', type: 'text', placeholder: '把散落的日子收进一小叠纸里。', full: true }
      ]
    }
  };

  var state = {
    schema: [],
    panels: [],
    values: {},
    lists: {},
    secretSet: {},
    clearSecrets: {},
    activePanel: '',
    activeGroup: '',
    savedSnapshot: ''
  };


  /* ---------------- 导航栏菜单（支持二级子菜单） ---------------- */
  function defaultNavMenu() {
    var v = state.values || {};
    return [
      { label: '首页', href: '/', children: [] },
      { label: '文章', href: String(v.articlesPageUrl || '').trim() || '/page/articles', children: [] },
      { label: '动态', href: String(v.momentsPageUrl || '').trim() || '/moments', children: [] },
      { label: '相册', href: String(v.galleryPageUrl || '').trim() || '/page/gallery', children: [] },
      { label: '视频', href: String(v.videosPageUrl || '').trim() || '/page/videos', children: [] },
      { label: '音乐', href: String(v.musicPageUrl || '').trim() || '/page/music', children: [] },
      { label: '关于', href: String(v.aboutPageUrl || '').trim() || '/page/about', children: [] }
    ];
  }

  function normalizeNavChildren(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.map(function (child) {
      var c = child && typeof child === 'object' ? child : {};
      return { label: String(c.label || '').trim(), href: String(c.href || c.url || '').trim() };
    }).filter(function (c) { return c.label || c.href; });
  }

  function normalizeNavMenu(raw) {
    var text = String(raw == null ? '' : raw).trim();
    if (!text) return defaultNavMenu();
    var arr = null;
    try { arr = JSON.parse(text); } catch (e) { arr = null; }
    if (!Array.isArray(arr)) return defaultNavMenu();
    return arr.map(function (entry) {
      var o = entry && typeof entry === 'object' ? entry : {};
      return {
        label: String(o.label || '').trim(),
        href: String(o.href || o.url || '').trim(),
        children: normalizeNavChildren(o.children)
      };
    }).filter(function (item) { return item.label || item.href || item.children.length; });
  }

  function serializeNavMenu() {
    return JSON.stringify((state.lists[NAV_MENU_KEY] || []).map(function (item) {
      return { label: String(item.label || '').trim(), href: String(item.href || '').trim(), children: normalizeNavChildren(item.children) };
    }));
  }

  function navPreviewHTML() {
    var items = state.lists[NAV_MENU_KEY] || [];
    var bar = items.length ? items.map(function (item, idx) {
      var label = String(item.label || '').trim() || '未命名';
      var kids = Array.isArray(item.children) ? item.children : [];
      return '<span class="bh-nav-preview__item' + (idx === 0 ? ' is-current' : '') + '">' + esc(label) +
        (kids.length ? '<svg viewBox="0 0 12 12" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.6 4.5 6 7.9l3.4-3.4"></path></svg>' : '') +
        '</span>';
    }).join('') : '<span class="bh-nav-preview__empty">当前没有主菜单项</span>';
    return '<div class="bh-nav-preview">' +
      '<div class="bh-nav-preview__head"><span>实时预览</span><em>桌面顶栏胶囊 · 二级菜单悬停或点击箭头展开</em></div>' +
      '<div class="bh-nav-preview__bar">' + bar + '</div>' +
      '</div>';
  }

  function navMenuItemHTML(item, index, total) {
    var children = Array.isArray(item.children) ? item.children : [];
    var childHTML = children.map(function (child, ci) {
      return '<div class="bh-nav-child" data-nav-child-row="' + ci + '">' +
        '<span class="bh-nav-child__arrow" aria-hidden="true">↳</span>' +
        '<input type="text" class="bh-nav-input bh-nav-input--child-label" data-nav-child-field="label" data-nav-index="' + index + '" data-nav-child-index="' + ci + '" value="' + esc(child.label || '') + '" placeholder="子菜单名称" aria-label="子菜单名称">' +
        '<input type="text" class="bh-nav-input bh-nav-input--href" data-nav-child-field="href" data-nav-index="' + index + '" data-nav-child-index="' + ci + '" value="' + esc(child.href || '') + '" placeholder="子菜单链接，如 /category/diary/" aria-label="子菜单链接">' +
        '<div class="bh-nav-card__ops">' +
        '<button type="button" class="bh-icon-btn" data-nav-child-up="' + index + '" data-nav-child-index="' + ci + '"' + (ci === 0 ? ' disabled' : '') + ' title="上移子菜单">↑</button>' +
        '<button type="button" class="bh-icon-btn" data-nav-child-down="' + index + '" data-nav-child-index="' + ci + '"' + (ci === children.length - 1 ? ' disabled' : '') + ' title="下移子菜单">↓</button>' +
        '<button type="button" class="bh-icon-btn" data-nav-child-remove="' + index + '" data-nav-child-index="' + ci + '" title="删除子菜单" aria-label="删除子菜单">✕</button>' +
        '</div></div>';
    }).join('');
    return '<div class="bh-nav-card" data-nav-item="' + index + '">' +
      '<div class="bh-nav-card__row">' +
      '<span class="bh-nav-card__badge">' + (index + 1 < 10 ? '0' + (index + 1) : String(index + 1)) + '</span>' +
      '<input type="text" class="bh-nav-input bh-nav-input--label" data-nav-field="label" data-nav-index="' + index + '" value="' + esc(item.label || '') + '" placeholder="菜单名称" aria-label="主菜单名称">' +
      '<input type="text" class="bh-nav-input bh-nav-input--href" data-nav-field="href" data-nav-index="' + index + '" value="' + esc(item.href || '') + '" placeholder="链接地址（留空仅展开子菜单）" aria-label="主菜单链接">' +
      '<button type="button" class="bh-nav-mini' + (children.length ? ' has-children' : '') + '" data-nav-child-add="' + index + '" title="添加子菜单"><span>＋ 子菜单</span>' + (children.length ? '<em>' + children.length + '</em>' : '') + '</button>' +
      '<div class="bh-nav-card__ops">' +
      '<button type="button" class="bh-icon-btn" data-nav-up="' + index + '"' + (index === 0 ? ' disabled' : '') + ' title="上移主菜单">↑</button>' +
      '<button type="button" class="bh-icon-btn" data-nav-down="' + index + '"' + (index === total - 1 ? ' disabled' : '') + ' title="下移主菜单">↓</button>' +
      '<button type="button" class="bh-icon-btn" data-nav-remove="' + index + '" title="删除主菜单" aria-label="删除主菜单">✕</button>' +
      '</div></div>' +
      (children.length ? '<div class="bh-nav-children">' + childHTML + '</div>' : '') +
      '</div>';
  }

  function renderNavBuilder() {
    var host = document.getElementById('set-nav-builder');
    if (!host) return;
    var list = state.lists[NAV_MENU_KEY] || [];
    host.innerHTML = '<div id="nav-preview-slot">' + navPreviewHTML() + '</div>' +
      '<div class="bh-nav-list">' + (list.length ? list.map(function (item, idx) { return navMenuItemHTML(item, idx, list.length); }).join('') : '<div class="bh-list-empty">还没有主菜单项，点击下方按钮添加，或恢复默认菜单。</div>') + '</div>' +
      '<div class="bh-nav-builder__foot">' +
      '<button type="button" class="bh-btn bh-btn--tiny bh-btn--primary" data-nav-add="1">+ 添加主菜单</button>' +
      '<button type="button" class="bh-btn bh-btn--tiny bh-btn--ghost" data-nav-reset="1">恢复默认菜单</button>' +
      '<span class="bh-nav-builder__hint">主菜单链接留空时点击仅展开子菜单；删除全部并保存会隐藏主导航。</span>' +
      '</div>';
  }

  function updateNavPreview() {
    var slot = document.getElementById('nav-preview-slot');
    if (slot) slot.innerHTML = navPreviewHTML();
  }

  function isSecretField(field) {
    return !!field && (field.type === 'password' || /cookie|password|passwd/i.test(field.key || ''));
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function toast(msg, isError) {
    var el = document.getElementById('set-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('is-error', !!isError);
    el.classList.add('is-show');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { el.classList.remove('is-show'); }, 2600);
  }

  function api(path, options) {
    options = options || {};
    var headers = Object.assign({}, options.headers || {});
    if (TOKEN) headers.Authorization = 'Bearer ' + TOKEN;
    if (CSRF && options.method && options.method !== 'GET') headers['X-CSRF-Token'] = CSRF;
    if (options.body !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    return fetch(path, {
      method: options.method || 'GET',
      headers: headers,
      body: options.body
    }).then(function (res) {
      if (res.status === 401) {
        try { localStorage.removeItem('lill_token'); localStorage.removeItem('lill_csrf_token'); } catch (e) {}
        location.href = '/admin/login/?next=' + encodeURIComponent(location.pathname + location.search);
        throw new Error('登录已过期');
      }
      return res.json().catch(function () { return null; }).then(function (data) {
        if (!res.ok || !data || data.code !== 0) {
          throw new Error((data && data.message) || ('请求失败（HTTP ' + res.status + '）'));
        }
        return data.data;
      });
    });
  }

  function parseJsonOrLines(raw) {
    var text = String(raw == null ? '' : raw).trim();
    if (!text) return [];
    if (text.charAt(0) === '[') {
      try { var v = JSON.parse(text); return Array.isArray(v) ? v : []; } catch (e) {}
    }
    return text.split(/\r?\n/).map(function (line) { return line.trim(); }).filter(function (line) { return line && line.charAt(0) !== '#'; }).map(function (line) {
      return line.split('|').map(function (s) { return s.trim(); });
    });
  }

  function normalizeList(key, raw) {
    var def = LIST_DEFS[key];
    var rows = parseJsonOrLines(raw);
    if (key === 'categoryMetaMap') {
      return rows.map(function (row) {
        if (Array.isArray(row)) return { slug: row[0] || '', watermark: row[1] || '', slogan: row[2] || '' };
        return { slug: row.slug || '', watermark: row.watermark || row.wm || '', slogan: row.slogan || '' };
      }).filter(function (x) { return x.slug || x.watermark || x.slogan; });
    }
    return rows.map(function (row) {
      var base = def.create();
      if (Array.isArray(row)) {
        if (key === 'metingPlaylists') { base.type = row[0] || 'playlist'; base.id = row[1] || ''; base.name = row[2] || ''; base.server = row[3] || ''; base.cover = row[4] || ''; }
        else if (key === 'homeMusicSingles') { base.title = row[0] || base.title; }
        else if (key === 'galleryItems') { base.title = row[0] || ''; base.date = row[1] || ''; base.note = row[2] || ''; base.image = row[3] || ''; base.url = row[4] || ''; base.span = row[5] || 'span-6'; base.album = row[6] || ''; }
        else if (key === 'videoItems') { base.title = row[0] || ''; base.date = row[1] || ''; base.duration = row[2] || ''; base.spec = row[3] || base.spec; base.caption = row[4] || ''; base.image = row[5] || ''; base.videoSrc = row[6] || ''; base.url = row[7] || ''; }
        else if (key === 'friendLinks') { base.name = row[0] || ''; base.url = row[1] || ''; base.bio = row[2] || ''; base.avatar = row[3] || ''; }
        return base;
      }
      var obj = row || {};
      Object.keys(base).forEach(function (k) {
        if (obj[k] !== undefined) base[k] = obj[k];
        else if (k === 'cover' && (obj.pic || obj.cover)) base[k] = obj.pic || obj.cover;
      });
      return base;
    });
  }

  function serializeList(key) {
    var list = state.lists[key] || [];
    if (key === 'categoryMetaMap') {
      return list.map(function (x) { return [x.slug, x.watermark, x.slogan].map(function (v) { return String(v || '').trim(); }).join('|'); }).join('\n');
    }
    return JSON.stringify(list);
  }

  function readValuesFromState() {
    var body = {};
    state.schema.forEach(function (f) {
      var key = f.key;
      if (key === NAV_MENU_KEY) body[key] = serializeNavMenu();
      else if (LIST_DEFS[key]) body[key] = serializeList(key);
      else body[key] = state.values[key] === undefined || state.values[key] === null ? '' : String(state.values[key]);
    });
    var clears = Object.keys(state.clearSecrets).filter(function (k) { return state.clearSecrets[k]; });
    if (clears.length) body._clearSecrets = clears;
    return body;
  }

  function isDirty() {
    return JSON.stringify(readValuesFromState()) !== state.savedSnapshot;
  }
  function updateDirtyBadge() {
    var badge = document.getElementById('set-dirty');
    if (!badge) return;
    badge.hidden = !isDirty();
  }

  function resolvePanels() {
    var byKey = {};
    var used = {};
    state.schema.forEach(function (f) { byKey[f.key] = f; });
    state.panels = PANELS.map(function (p) {
      var groups = p.groups.map(function (g) {
        if (g.special) return { id: g.id, title: g.title, icon: g.icon, desc: g.desc || '', special: g.special, fields: [] };
        var fields = (g.keys || []).map(function (k) {
          var f = byKey[k];
          if (f) used[k] = true;
          return f;
        }).filter(Boolean);
        return { id: g.id, title: g.title, icon: g.icon, desc: g.desc || '', fields: fields };
      }).filter(function (g) { return g.special || g.fields.length; });
      return { id: p.id, section: p.section, title: p.title, icon: p.icon, desc: p.desc, groups: groups };
    }).filter(function (p) { return p.groups.length; });
    var rest = state.schema.filter(function (f) { return !used[f.key]; });
    if (rest.length) {
      state.panels.push({ id: 'misc', section: '其他', title: '其他设置', icon: '·', desc: '', groups: [
        { id: 'misc-all', title: '未分组设置', icon: '·', desc: '', fields: rest }
      ] });
    }
  }

  function previewHTML(url, cls) {
    var u = String(url || '').trim();
    return '<span class="bh-item__media ' + (cls || '') + '" data-preview-wrap>' + (u ? '<img src="' + esc(u) + '" alt="" data-preview-img>' : '<span data-preview-placeholder>' + (cls === 'is-round' ? '头' : '图') + '</span>') + '</span>';
  }

  function listItemHTML(key, item, index, total) {
    var def = LIST_DEFS[key];
    var media = '';
    if (def.mediaProp) media = previewHTML(item[def.mediaProp], def.mediaClass);
    var fieldsHTML = def.fields.map(function (f) {
      var val = item[f.prop] == null ? '' : String(item[f.prop]);
      var input = '';
      if (f.type === 'seg') {
        input = '<div class="bh-seg" role="group">' + f.options.map(function (opt) {
          return '<button type="button" data-list-seg="' + esc(key) + '" data-index="' + index + '" data-prop="' + esc(f.prop) + '" data-value="' + esc(opt[0]) + '" class="' + (val === opt[0] ? 'is-active' : '') + '">' + esc(opt[1]) + '</button>';
        }).join('') + '</div>';
      } else if (f.type === 'select') {
        input = '<select data-list-input="' + esc(key) + '" data-index="' + index + '" data-prop="' + esc(f.prop) + '">' + f.options.map(function (opt) {
          return '<option value="' + esc(opt[0]) + '"' + (val === opt[0] ? ' selected' : '') + '>' + esc(opt[1]) + '</option>';
        }).join('') + '</select>';
      } else {
        input = '<input type="text" data-list-input="' + esc(key) + '" data-index="' + index + '" data-prop="' + esc(f.prop) + '" value="' + esc(val) + '" placeholder="' + esc(f.placeholder || '') + '">';
      }
      return '<div class="bh-item-field' + (f.full ? ' bh-item-field--full' : '') + '"><label>' + esc(f.label) + '</label>' + input + '</div>';
    }).join('');
    var previewProp = def.mediaProp ? ' data-preview-prop="' + esc(def.mediaProp) + '"' : '';
    return '<div class="bh-item" data-list-item="' + esc(key) + ':' + index + '"' + previewProp + '>' + media +
      '<div class="bh-item__body">' + fieldsHTML + '</div>' +
      '<div class="bh-item__ops">' +
        '<button type="button" class="bh-icon-btn" data-list-up="' + esc(key) + '" data-index="' + index + '"' + (index === 0 ? ' disabled' : '') + ' title="上移">↑</button>' +
        '<button type="button" class="bh-icon-btn" data-list-down="' + esc(key) + '" data-index="' + index + '"' + (index === total - 1 ? ' disabled' : '') + ' title="下移">↓</button>' +
        '<button type="button" class="bh-icon-btn" data-list-remove="' + esc(key) + '" data-index="' + index + '" title="删除" aria-label="删除">✕</button>' +
      '</div></div>';
  }

  function renderListEditor(key) {
    var def = LIST_DEFS[key];
    var wrap = document.querySelector('[data-list-editor="' + key + '"]');
    if (!wrap) return;
    var list = state.lists[key] || [];
    wrap.innerHTML = (list.length ? list.map(function (item, idx) { return listItemHTML(key, item, idx, list.length); }).join('') : '<div class="bh-list-empty">暂无条目，点击下方按钮添加</div>') +
      '<div class="bh-list__add"><button type="button" class="bh-btn bh-btn--tiny" data-list-add="' + esc(key) + '">' + esc(def.addLabel) + '</button></div>';
  }

  function mediaFieldHTML(field) {
    var key = field.key;
    var val = state.values[key] || '';
    var cls = IMAGE_KEYS[key];
    return '<div class="bh-field bh-field--full">' +
      '<span class="bh-field__label">' + esc(field.label) + '</span>' +
      '<div class="bh-media-field">' +
        '<span class="bh-media-field__preview ' + (cls === 'avatar' ? 'is-avatar' : cls === 'icon' ? 'is-icon' : '') + '" data-media-preview="' + esc(key) + '">' + (val ? '<img src="' + esc(val) + '" alt="">' : '<span style="font-size:11px;color:#9698a0">无图</span>') + '</span>' +
        '<div class="bh-media-field__body"><input type="text" data-bind="' + esc(key) + '" value="' + esc(val) + '" placeholder="图片 URL"><p class="bh-field__hint">' + esc(field.description || '') + '</p></div>' +
      '</div></div>';
  }

  function controlHTML(field) {
    var key = field.key;
    var val = state.values[key] === undefined || state.values[key] === null ? '' : String(state.values[key]);
    if (LIST_DEFS[key]) {
      return '<div class="bh-field bh-field--full"><div class="bh-list" data-list-editor="' + esc(key) + '"></div></div>';
    }
    if (IMAGE_KEYS[key]) return mediaFieldHTML(field);
    if (TOGGLE_KEYS[key]) {
      var on = val === '1' || val === 'true' || val === 'on';
      return '<div class="bh-field"><span class="bh-field__label">' + esc(field.label) + '</span>' +
        '<label class="bh-switch"><input type="checkbox" data-toggle="' + esc(key) + '"' + (on ? ' checked' : '') + '><span class="bh-switch__track"></span><span class="bh-switch__text">' + (on ? '已开启' : '已关闭') + '</span></label>' +
        (field.description ? '<p class="bh-field__hint">' + esc(field.description) + '</p>' : '') + '</div>';
    }
    if (SEG_KEYS[key] && Array.isArray(field.options)) {
      return '<div class="bh-field bh-field--full"><span class="bh-field__label">' + esc(field.label) + '</span><div class="bh-seg" role="group" aria-label="' + esc(field.label) + '">' +
        field.options.map(function (o) {
          return '<button type="button" data-seg-key="' + esc(key) + '" data-seg-value="' + esc(o.value) + '" class="' + (val === String(o.value) ? 'is-active' : '') + '">' + esc(o.label) + '</button>';
        }).join('') + '</div>' + (field.description ? '<p class="bh-field__hint">' + esc(field.description) + '</p>' : '') + '</div>';
    }
    if (RANGE_KEYS[key] || field.type === 'range') {
      var min = field.min !== undefined ? Number(field.min) : 0;
      var max = field.max !== undefined ? Number(field.max) : 100;
      var step = field.step !== undefined ? Number(field.step) : 5;
      var unit = field.unit !== undefined ? String(field.unit) : '%';
      var fallback = field.default !== undefined ? Number(field.default) : (key === 'musicDefaultVolume' ? 80 : 75);
      var n = parseFloat(val); if (isNaN(n)) n = isNaN(fallback) ? min : fallback;
      var decimals = String(step).indexOf('.') >= 0 ? String(step).split('.')[1].length : 0;
      var shown = decimals ? n.toFixed(decimals) : String(n);
      return '<div class="bh-field"><label for="set-' + esc(key) + '">' + esc(field.label) + '</label><div class="bh-range"><input id="set-' + esc(key) + '" type="range" min="' + min + '" max="' + max + '" step="' + step + '" value="' + n + '" data-range="' + esc(key) + '" data-unit="' + esc(unit) + '" data-decimals="' + decimals + '"><output data-range-out="' + esc(key) + '">' + esc(shown + unit) + '</output></div>' +
        (field.description ? '<p class="bh-field__hint">' + esc(field.description) + '</p>' : '') + '</div>';
    }
    if (field.type === 'number') {
      var nMin = field.min !== undefined ? ' min="' + esc(field.min) + '"' : '';
      var nMax = field.max !== undefined ? ' max="' + esc(field.max) + '"' : '';
      var nStep = field.step !== undefined ? ' step="' + esc(field.step) + '"' : '';
      var nUnit = field.unit !== undefined ? '<span class="bh-number-unit">' + esc(field.unit) + '</span>' : '';
      return '<div class="bh-field"><label for="set-' + esc(key) + '">' + esc(field.label) + '</label><div class="bh-number-wrap"><input id="set-' + esc(key) + '" type="number"' + nMin + nMax + nStep + ' value="' + esc(val !== '' ? val : (field.default !== undefined ? field.default : '')) + '" data-bind="' + esc(key) + '">' + nUnit + '</div>' +
        (field.description ? '<p class="bh-field__hint">' + esc(field.description) + '</p>' : '') + '</div>';
    }
    if (isSecretField(field)) {
      var configured = !!(state.secretSet && state.secretSet[key]);
      var placeholder = configured ? '已保存，留空保持原值；输入新值可替换' : '未配置，粘贴 Cookie 或凭据';
      return '<div class="bh-field bh-field--full"><label for="set-' + esc(key) + '">' + esc(field.label) + '</label>' +
        '<div class="bh-secret"><input id="set-' + esc(key) + '" type="password" autocomplete="new-password" data-bind="' + esc(key) + '" value="' + esc(val) + '" placeholder="' + esc(placeholder) + '">' +
        (configured ? '<button type="button" class="bh-btn bh-btn--tiny" data-secret-clear="' + esc(key) + '">清除</button>' : '') +
        '</div>' +
        '<p class="bh-field__hint bh-secret__state" data-secret-state="' + esc(key) + '">' + (configured ? '已配置（服务端保存，不回显）' : '尚未配置') + '</p>' +
        (field.description ? '<p class="bh-field__hint">' + esc(field.description) + '</p>' : '') + '</div>';
    }
    if (field.type === 'select' && Array.isArray(field.options)) {
      return '<div class="bh-field"><label for="set-' + esc(key) + '">' + esc(field.label) + '</label><select id="set-' + esc(key) + '" data-bind="' + esc(key) + '">' +
        field.options.map(function (o) {
          return '<option value="' + esc(o.value) + '"' + (val === String(o.value) ? ' selected' : '') + '>' + esc(o.label) + '</option>';
        }).join('') + '</select>' + (field.description ? '<p class="bh-field__hint">' + esc(field.description) + '</p>' : '') + '</div>';
    }
    if (field.type === 'textarea') {
      return '<div class="bh-field bh-field--full"><label for="set-' + esc(key) + '">' + esc(field.label) + '</label><textarea id="set-' + esc(key) + '" rows="3" data-bind="' + esc(key) + '">' + esc(val) + '</textarea>' + (field.description ? '<p class="bh-field__hint">' + esc(field.description) + '</p>' : '') + '</div>';
    }
    return '<div class="bh-field"><label for="set-' + esc(key) + '">' + esc(field.label) + '</label><input id="set-' + esc(key) + '" type="text" data-bind="' + esc(key) + '" value="' + esc(val) + '">' + (field.description ? '<p class="bh-field__hint">' + esc(field.description) + '</p>' : '') + '</div>';
  }

  function panelById(id) {
    return state.panels.filter(function (p) { return p.id === id; })[0] || null;
  }

  function updateHash() {
    try {
      history.replaceState(null, '', '#' + encodeURIComponent(state.activePanel) + '/' + encodeURIComponent(state.activeGroup));
    } catch (e) {}
  }

  function renderGroup(panel, group, groupIndex) {
    var kicker = '小类 ' + (groupIndex + 1 < 10 ? '0' : '') + (groupIndex + 1);
    var desc = group.desc || '';
    if (!group.special && !desc) {
      var firstList = group.fields.filter(function (f) { return LIST_DEFS[f.key]; })[0];
      var regularHint = group.fields.filter(function (f) { return !LIST_DEFS[f.key]; }).map(function (f) { return f.description || ''; }).filter(Boolean)[0];
      desc = regularHint || (firstList ? (firstList.description || LIST_DEFS[firstList.key].hint || '') : '');
    }
    var html = '<div class="bh-card bh-card--sub">' +
      '<div class="bh-card__head"><span class="bh-card__kicker">' + kicker + '</span>' +
      '<h2 class="bh-card__subtitle">' + esc(group.title) + '</h2>' +
      (desc ? '<p class="bh-card__hint">' + esc(desc) + '</p>' : '') + '</div>';

    if (group.id === 'music-auth') {
      html += '<div class="bh-qr-entry"><div><strong>平台扫码登录</strong><p>网易云、QQ 音乐、酷狗（概念版/正版）、汽水音乐均可直接用手机 App 扫码；登录成功后 Cookie 自动写入服务端并生效。</p></div><button type="button" class="bh-btn bh-btn--primary" id="set-open-qr">扫码登录</button></div>';
      html += '<div class="bh-auth-status"><div class="bh-auth-status__head"><div><strong>Cookie 状态维护</strong><p>自动检测登录态与会员状态；QQ 音乐临期 / 失效自动续期，后台约每 30 分钟巡检一次。</p></div><button type="button" class="bh-btn bh-btn--tiny" id="set-auth-check-all">全部检测</button></div><div class="bh-auth-status__list" id="set-auth-list"><p class="bh-auth-status__empty">正在读取 Cookie 状态…</p></div></div>';
    }
    if (group.special === 'meting') {
      var apiUrl = state.values.metingApiUrl || '/api/v1/meting（内置端点，支持 Cookie 与音质）';
      html += '<div class="bh-url-preview" style="margin-bottom:14px">当前接口：' + esc(apiUrl) + '</div>' +
        '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><button type="button" class="bh-btn bh-btn--tiny" id="set-test-meting">测试第一张歌单</button><span class="bh-url-preview" id="set-meting-result">尚未测试</span></div>';
      return html + '</div>';
    }
    if (group.special === 'links') {
      var keys = ['articlesPageUrl', 'momentsPageUrl', 'galleryPageUrl', 'videosPageUrl', 'musicPageUrl', 'doubanPageUrl', 'bangumiPageUrl', 'aboutPageUrl', 'friendsPageUrl', 'archivePageUrl', 'searchPageUrl'];
      var labels = { articles: '文章页', moments: '动态页', gallery: '相册页', videos: '视频页', music: '音乐页', douban: '豆瓣页', bangumi: '番剧页', about: '关于页', friends: '友链页', archive: '归档页', search: '搜索页' };
      html += '<div style="display:flex;flex-wrap:wrap;gap:8px">' + keys.map(function (k) {
        var url = state.values[k] || '';
        var shortKey = k.replace('PageUrl', '');
        return url ? '<a class="bh-btn bh-btn--tiny bh-btn--ghost" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(labels[shortKey] || shortKey) + ' ↗</a>' : '';
      }).join('') + '</div>';
      return html + '</div>';
    }
    if (group.special === 'backup') {
      html += '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:14px">' +
        '<button type="button" class="bh-btn bh-btn--tiny" data-backup-action="export">导出配置 JSON</button>' +
        '<label class="bh-btn bh-btn--tiny">导入配置 JSON<input type="file" id="set-backup-import" accept="application/json" hidden></label>' +
        '<button type="button" class="bh-btn bh-btn--tiny bh-btn--danger" data-backup-action="reset">恢复默认</button>' +
        '<button type="button" class="bh-btn bh-btn--tiny bh-btn--primary" data-backup-action="save">保存当前设置</button>' +
        '</div><p class="bh-field__hint">导出会生成 blackh-theme-settings.json；导入后需要点击「保存设置」才会写入数据库。恢复默认不会立即覆盖已保存配置。</p>';
      return html + '</div>';
    }

    var regularFields = group.fields.filter(function (f) { return !LIST_DEFS[f.key] && f.key !== NAV_MENU_KEY; });
    var listFields = group.fields.filter(function (f) { return LIST_DEFS[f.key] && f.key !== NAV_MENU_KEY; });
    if (group.id === 'pages-nav') html += '<div id="set-nav-builder" class="bh-nav-builder"></div>';
    if (regularFields.length) html += '<div class="bh-grid">' + regularFields.map(controlHTML).join('') + '</div>';
    listFields.forEach(function (f) {
      var def = LIST_DEFS[f.key];
      var showLabel = group.title !== (f.label || def.title);
      html += (showLabel ? '<h3 class="bh-list__title">' + esc(f.label || def.title) + '</h3>' : '') +
        '<div class="bh-list" data-list-editor="' + esc(f.key) + '"></div>';
    });
    html += '</div>';
    return html;
  }

  function renderPanel(panelId, groupId) {
    var panel = panelById(panelId) || state.panels[0];
    if (!panel) return;
    var group = panel.groups.filter(function (g) { return g.id === groupId; })[0] ||
      panel.groups.filter(function (g) { return g.id === state.activeGroup; })[0] ||
      panel.groups[0];
    state.activePanel = panel.id;
    state.activeGroup = group.id;

    var html = '<section class="bh-set-section" data-panel="' + esc(panel.id) + '">' +
      '<header class="bh-set-section__head"><div><h1>' + esc(panel.title) + '</h1><p>' + esc(panel.desc || '') + '</p></div>' +
      '<span class="bh-set-section__saved"><span class="bh-dot" id="set-dirty" hidden></span> <span id="set-saved-state">配置已同步</span></span></header>';

    if (panel.groups.length > 1) {
      html += '<nav class="bh-subnav" aria-label="小类导航">' + panel.groups.map(function (g, i) {
        return '<button type="button" class="bh-subnav__pill' + (g.id === group.id ? ' is-active' : '') + '" data-subnav="' + esc(g.id) + '">' +
          '<i>' + esc(g.icon || (i + 1 < 10 ? '0' + (i + 1) : String(i + 1))) + '</i><span>' + esc(g.title) + '</span></button>';
      }).join('') + '</nav>';
    }
    html += renderGroup(panel, group, panel.groups.indexOf(group)) + '</section>';

    document.getElementById('set-main').innerHTML = html;
    if (!group.special) group.fields.forEach(function (f) {
      if (f.key === NAV_MENU_KEY) renderNavBuilder();
      else if (LIST_DEFS[f.key]) renderListEditor(f.key);
    });
    bindSectionControls();
    var qrEntryBtn = document.getElementById('set-open-qr');
    if (qrEntryBtn) qrEntryBtn.addEventListener('click', openQrModal);
    if (document.getElementById('set-auth-list')) {
      bindAuthStatus();
      loadAuthStatus();
    }
    $all('[data-subnav]', document.getElementById('set-main')).forEach(function (btn) {
      btn.addEventListener('click', function () { renderPanel(panel.id, btn.getAttribute('data-subnav')); });
    });
    $all('[data-backup-action]', document.getElementById('set-main')).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var action = btn.getAttribute('data-backup-action');
        if (action === 'export') exportConfig();
        else if (action === 'reset') resetDefaults();
        else if (action === 'save') save();
      });
    });
    var backupImport = document.getElementById('set-backup-import');
    if (backupImport) backupImport.addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (file) importConfig(file);
      e.target.value = '';
    });
    updateDirtyBadge();
    renderNav();
    updateHash();
  }

  function bindSectionControls() {
    var main = document.getElementById('set-main');
    $all('[data-list-add]', main).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-list-add');
        state.lists[key] = state.lists[key] || [];
        state.lists[key].push(LIST_DEFS[key].create());
        renderListEditor(key);
        updateDirtyBadge();
      });
    });
    $all('[data-list-remove]', main).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-list-remove');
        var idx = parseInt(btn.getAttribute('data-index'), 10);
        state.lists[key].splice(idx, 1);
        renderListEditor(key);
        updateDirtyBadge();
      });
    });
    $all('[data-list-up]', main).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-list-up');
        var idx = parseInt(btn.getAttribute('data-index'), 10);
        if (idx <= 0) return;
        var arr = state.lists[key];
        var tmp = arr[idx - 1]; arr[idx - 1] = arr[idx]; arr[idx] = tmp;
        renderListEditor(key);
        updateDirtyBadge();
      });
    });
    $all('[data-list-down]', main).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-list-down');
        var idx = parseInt(btn.getAttribute('data-index'), 10);
        var arr = state.lists[key];
        if (idx >= arr.length - 1) return;
        var tmp = arr[idx + 1]; arr[idx + 1] = arr[idx]; arr[idx] = tmp;
        renderListEditor(key);
        updateDirtyBadge();
      });
    });
    $all('[data-list-seg]', main).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-list-seg');
        var idx = parseInt(btn.getAttribute('data-index'), 10);
        var prop = btn.getAttribute('data-prop');
        state.lists[key][idx][prop] = btn.getAttribute('data-value');
        renderListEditor(key);
        updateDirtyBadge();
      });
    });
    $all('[data-list-input]', main).forEach(function (input) {
      var evt = input.tagName === 'SELECT' ? 'change' : 'input';
      input.addEventListener(evt, function () {
        var key = input.getAttribute('data-list-input');
        var idx = parseInt(input.getAttribute('data-index'), 10);
        var prop = input.getAttribute('data-prop');
        state.lists[key][idx][prop] = input.value;
        var itemEl = input.closest('.bh-item');
        if (itemEl && itemEl.getAttribute('data-preview-prop') === prop) updateItemPreview(itemEl, input.value);
        updateDirtyBadge();
      });
    });
    $all('[data-bind]', main).forEach(function (input) {
      var evt = input.tagName === 'SELECT' ? 'change' : 'input';
      input.addEventListener(evt, function () {
        var bindKey = input.getAttribute('data-bind');
        state.values[bindKey] = input.value;
        if (isSecretField({ key: bindKey, type: input.type })) {
          if (input.value.trim()) delete state.clearSecrets[bindKey];
          var stateEl = main.querySelector('[data-secret-state="' + bindKey + '"]');
          if (stateEl) stateEl.textContent = input.value.trim() ? '将更新为新值（保存后生效）' : ((state.secretSet && state.secretSet[bindKey]) ? '已配置（服务端保存，不回显）' : '尚未配置');
        }
        if (IMAGE_KEYS[bindKey]) updateMediaPreview(bindKey, input.value);
        updateDirtyBadge();
      });
    });
    $all('[data-secret-clear]', main).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-secret-clear');
        state.clearSecrets[key] = true;
        state.secretSet[key] = false;
        state.values[key] = '';
        var input = main.querySelector('[data-bind="' + key + '"]');
        if (input) { input.value = ''; input.placeholder = '将清除已保存的 Cookie，保存后生效'; }
        var stateEl = main.querySelector('[data-secret-state="' + key + '"]');
        if (stateEl) stateEl.textContent = '将清除（保存后生效）';
        btn.remove();
        updateDirtyBadge();
      });
    });
    $all('[data-toggle]', main).forEach(function (input) {
      input.addEventListener('change', function () {
        var key = input.getAttribute('data-toggle');
        state.values[key] = input.checked ? '1' : '0';
        var txt = input.closest('.bh-switch') && input.closest('.bh-switch').querySelector('.bh-switch__text');
        if (txt) txt.textContent = input.checked ? '已开启' : '已关闭';
        updateDirtyBadge();
      });
    });
    $all('[data-seg-key]', main).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-seg-key');
        state.values[key] = btn.getAttribute('data-seg-value');
        var wrap = btn.parentElement;
        $all('button', wrap).forEach(function (b) { b.classList.toggle('is-active', b === btn); });
        updateDirtyBadge();
      });
    });
    $all('[data-range]', main).forEach(function (range) {
      range.addEventListener('input', function () {
        var key = range.getAttribute('data-range');
        state.values[key] = range.value;
        var out = document.querySelector('[data-range-out="' + key + '"]');
        if (out) {
          var decimals = parseInt(range.getAttribute('data-decimals') || '0', 10) || 0;
          var shown = decimals ? parseFloat(range.value).toFixed(decimals) : String(range.value);
          out.textContent = shown + (range.getAttribute('data-unit') || '%');
        }
        updateDirtyBadge();
      });
    });
    bindNavBuilderEvents(main);
    var testBtn = document.getElementById('set-test-meting');
    if (testBtn) testBtn.addEventListener('click', testMeting);
  }

  function bindNavBuilderEvents(main) {
    if (!main || main.__bhNavBuilderBound) return;
    main.__bhNavBuilderBound = true;
    main.addEventListener('input', function (event) {
      var target = event.target;
      if (!target || !target.matches) return;
      var field = target.getAttribute('data-nav-field');
      var childField = target.getAttribute('data-nav-child-field');
      if (!field && !childField) return;
      var list = state.lists[NAV_MENU_KEY] || [];
      var idx = parseInt(target.getAttribute('data-nav-index'), 10);
      var item = list[idx];
      if (!item) return;
      if (field) item[field] = target.value;
      else {
        var ci = parseInt(target.getAttribute('data-nav-child-index'), 10);
        item.children = Array.isArray(item.children) ? item.children : [];
        if (!item.children[ci]) item.children[ci] = { label: '', href: '' };
        item.children[ci][childField] = target.value;
      }
      updateNavPreview();
      updateDirtyBadge();
    });
    main.addEventListener('click', function (event) {
      var target = event.target && event.target.closest ? event.target.closest('button') : null;
      if (!target) return;
      var list = state.lists[NAV_MENU_KEY] || [];
      function intAttr(name) { return parseInt(target.getAttribute(name), 10); }
      function rerender() { renderNavBuilder(); updateDirtyBadge(); }
      if (target.hasAttribute('data-nav-add')) {
        list.push({ label: '新菜单', href: '/', children: [] });
        state.lists[NAV_MENU_KEY] = list;
        rerender();
        return;
      }
      if (target.hasAttribute('data-nav-reset')) {
        state.lists[NAV_MENU_KEY] = defaultNavMenu();
        rerender();
        return;
      }
      var idx = intAttr('data-nav-remove');
      if (!isNaN(idx)) { list.splice(idx, 1); rerender(); return; }
      idx = intAttr('data-nav-up');
      if (!isNaN(idx) && idx > 0) { var t1 = list[idx - 1]; list[idx - 1] = list[idx]; list[idx] = t1; rerender(); return; }
      idx = intAttr('data-nav-down');
      if (!isNaN(idx) && idx < list.length - 1) { var t2 = list[idx + 1]; list[idx + 1] = list[idx]; list[idx] = t2; rerender(); return; }
      idx = intAttr('data-nav-child-add');
      if (!isNaN(idx)) {
        var item = list[idx];
        if (!item) return;
        item.children = Array.isArray(item.children) ? item.children : [];
        item.children.push({ label: '子菜单', href: '/' });
        rerender();
        return;
      }
      idx = intAttr('data-nav-child-remove');
      if (!isNaN(idx)) {
        var ci = intAttr('data-nav-child-index');
        var item2 = list[idx];
        if (item2 && Array.isArray(item2.children)) item2.children.splice(ci, 1);
        rerender();
        return;
      }
      idx = intAttr('data-nav-child-up');
      if (!isNaN(idx)) {
        var ciUp = intAttr('data-nav-child-index');
        var item3 = list[idx];
        if (item3 && ciUp > 0 && item3.children) {
          var ct1 = item3.children[ciUp - 1]; item3.children[ciUp - 1] = item3.children[ciUp]; item3.children[ciUp] = ct1;
          rerender();
        }
        return;
      }
      idx = intAttr('data-nav-child-down');
      if (!isNaN(idx)) {
        var ciDown = intAttr('data-nav-child-index');
        var item4 = list[idx];
        if (item4 && item4.children && ciDown < item4.children.length - 1) {
          var ct2 = item4.children[ciDown + 1]; item4.children[ciDown + 1] = item4.children[ciDown]; item4.children[ciDown] = ct2;
          rerender();
        }
        return;
      }
    });
  }

  function updateMediaPreview(key, url) {
    var wrap = document.querySelector('[data-media-preview="' + key + '"]');
    if (!wrap) return;
    wrap.innerHTML = url ? '<img src="' + esc(url) + '" alt="">' : '<span style="font-size:11px;color:#9698a0">无图</span>';
  }
  function updateItemPreview(itemEl, url) {
    var wrap = itemEl.querySelector('[data-preview-wrap]');
    if (!wrap) return;
    var isRound = wrap.classList.contains('is-round');
    wrap.innerHTML = url ? '<img src="' + esc(url) + '" alt="" data-preview-img>' : '<span data-preview-placeholder>' + (isRound ? '头' : '图') + '</span>';
  }

  async function testMeting() {
    var out = document.getElementById('set-meting-result');
    var playlists = state.lists.metingPlaylists || [];
    var first = playlists[0];
    var apiUrl = String(state.values.metingApiUrl || '').trim() || '/api/v1/meting';
    if (!first || !first.id) { if (out) out.textContent = '请先添加一张带 ID 的歌单'; return; }
    if (out) out.textContent = '请求中…';
    var server = first.server || state.values.metingServer || 'netease';
    var type = first.type === 'album' ? 'album' : 'playlist';
    var sep = apiUrl.indexOf('?') >= 0 ? '&' : '?';
    var url = apiUrl + sep + 'server=' + encodeURIComponent(server) + '&type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(first.id);
    try {
      var res = await fetch(url, { credentials: 'omit' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var data = await res.json();
      var rows = Array.isArray(data) ? data : Array.isArray(data && data.data) ? data.data : [];
      if (out) out.textContent = rows.length ? ('接口正常，返回 ' + rows.length + ' 首曲目：' + (rows[0].name || rows[0].title || '未命名')) : '接口返回空列表';
    } catch (err) {
      if (out) out.textContent = '接口请求失败：' + (err && err.message ? err.message : '未知错误');
    }
  }

  /* ---------------- 音乐平台扫码登录 ---------------- */
  var QR_PLATFORMS = {
    netease: {
      label: '网易云音乐', key: 'musicCookieNetease', note: '网易云扫码登录',
      instruction: '请使用网易云音乐 App 扫码', waiting: '等待网易云音乐 App 扫码…',
      scanHint: '扫码后请在手机上确认登录', hint: '登录凭证仅保存在服务端，用于获取歌曲与歌词。'
    },
    tencent: {
      label: 'QQ 音乐', key: 'musicCookieTencent', note: 'QQ 音乐扫码登录',
      instruction: '请使用 QQ 音乐 App 扫码', waiting: '等待 QQ 音乐 App 扫码…',
      scanHint: '已扫码，请在 QQ 音乐 App 上确认', hint: 'App 扫码会携带设备指纹，登录成功后自动写入服务端 Cookie。'
    },
    kugou: {
      label: '酷狗音乐', key: 'musicCookieKugou', note: '酷狗扫码登录',
      instruction: '请使用酷狗音乐 App 扫码（酷狗概念版）', waiting: '等待酷狗音乐 App 扫码…',
      scanHint: '已扫码，请在酷狗音乐 App 上确认', hint: '概念版与正版 token 互不通用，可在下方切换后分别扫码。'
    },
    qishui: {
      label: '汽水音乐', key: 'musicCookieQishui', note: '汽水扫码登录',
      instruction: '请使用已登录的汽水音乐 App 扫码', waiting: '等待汽水音乐 App 扫码…',
      scanHint: '已扫码，请在汽水音乐 App 上确认', hint: '汽水登录由本机 Chrome/Chromium 生成签名；若触发安全验证，弹窗内会显示验证窗口。'
    }
  };
  var qrState = { modal: null, platform: 'netease', kugouEdition: 'lite', key: '', timer: null, runId: 0, phase: 'waiting', busy: false, verifySubmitted: false };
  function qrEl(id) { return document.getElementById(id); }
  function qrSetDot(platform, state) {
    var tab = document.querySelector('.bh-qr-tab[data-qr-platform="' + platform + '"]');
    if (!tab) return;
    var dot = tab.querySelector('.bh-qr-dot');
    if (dot) dot.className = 'bh-qr-dot' + (state ? ' ' + state : '');
  }
  function qrSetStatus(text, kind) {
    var el = qrEl('set-qr-status');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'bh-qr-status' + (kind ? ' ' + kind : '');
  }
  function qrPreferMessage(message, fallback) {
    var text = String(message || '').trim();
    return /[\u4e00-\u9fa5]/.test(text) ? text : fallback;
  }
  function qrShowPlaceholder(text) {
    var img = qrEl('set-qr-image'), overlay = qrEl('set-qr-overlay'), holder = qrEl('set-qr-placeholder');
    if (!img || !overlay || !holder) return;
    img.hidden = true; overlay.hidden = true; holder.hidden = false;
    holder.querySelector('span:last-child').textContent = text || '正在生成二维码…';
  }
  function qrShowImage(src) {
    var img = qrEl('set-qr-image'), overlay = qrEl('set-qr-overlay'), holder = qrEl('set-qr-placeholder');
    if (!img || !overlay || !holder) return;
    holder.hidden = true; overlay.hidden = true;
    img.src = src; img.hidden = false;
  }
  function qrShowOverlay(text, expired) {
    var img = qrEl('set-qr-image'), overlay = qrEl('set-qr-overlay'), holder = qrEl('set-qr-placeholder');
    if (!img || !overlay || !holder) return;
    holder.hidden = true; img.hidden = true; overlay.hidden = false;
    overlay.className = 'bh-qr-overlay' + (expired ? ' expired' : '');
    overlay.textContent = text;
  }
  function qrStopPolling() {
    clearInterval(qrState.timer);
    qrState.timer = null;
  }
  function qrCloseVerify() {
    var box = qrEl('set-qr-verify'), frame = qrEl('set-qr-verify-frame');
    if (box) box.hidden = true;
    if (frame) frame.src = 'about:blank';
  }
  function qrOpenVerify(key) {
    var box = qrEl('set-qr-verify'), frame = qrEl('set-qr-verify-frame');
    if (!box || !frame) return;
    frame.src = '/themes/blackh/assets/qishui/security_host.html?key=' + encodeURIComponent(key) +
      '&bridgeRoot=' + encodeURIComponent('/api/v1/admin/meting/qr/qishui/verify');
    box.hidden = false;
  }
  function qrResetVerify() {
    qrState.verifySubmitted = false;
    qrCloseVerify();
  }
  function qrRenderChrome() {
    var editionRow = qrEl('set-qr-edition');
    var meta = QR_PLATFORMS[qrState.platform];
    if (editionRow) {
      editionRow.hidden = qrState.platform !== 'kugou';
      $all('[data-qr-edition]', editionRow).forEach(function (btn) {
        btn.classList.toggle('is-active', btn.getAttribute('data-qr-edition') === qrState.kugouEdition);
      });
    }
    var instruction = qrEl('set-qr-instruction'), hint = qrEl('set-qr-hint');
    if (qrState.platform === 'kugou') {
      var isStd = qrState.kugouEdition === 'standard';
      if (instruction) instruction.textContent = isStd ? '请使用酷狗音乐 App 扫码（酷狗正版）' : '请使用酷狗音乐 App 扫码（酷狗概念版）';
      if (hint) hint.textContent = isStd
        ? '正版扫码用于酷狗正版豪华 VIP / 超级 VIP；与概念版 token 互不通用。'
        : '概念版扫码支持概念 VIP / 畅听 VIP；与正版 token 互不通用。';
    } else {
      if (instruction) instruction.textContent = meta.instruction;
      if (hint) hint.textContent = meta.hint;
    }
    $all('.bh-qr-tab').forEach(function (tab) {
      var active = tab.getAttribute('data-qr-platform') === qrState.platform;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }
  async function qrFinishLogin(platform) {
    var meta = QR_PLATFORMS[platform];
    qrStopPolling();
    qrSetStatus('授权成功，Cookie 已保存', 'success');
    qrSetDot(platform, 'ok');
    toast(meta.label + ' Cookie 已保存，前台约 2 秒内生效');
    state.secretSet[meta.key] = true;
    qrCloseModal();
    renderPanel(state.activePanel, state.activeGroup);
    if (document.getElementById('set-auth-list')) refreshAuthStatus(platform);
  }
  async function qrPoll() {
    var runId = qrState.runId, platform = qrState.platform;
    if (!qrState.key || qrState.busy) return;
    qrState.busy = true;
    var result;
    try {
      result = await api('/api/v1/admin/meting/qr/check', {
        method: 'POST',
        body: JSON.stringify({ platform: platform, key: qrState.key })
      });
    } catch (err) {
      result = { error: err && err.message ? err.message : '扫码状态查询失败' };
    } finally {
      qrState.busy = false;
    }
    if (runId !== qrState.runId || platform !== qrState.platform) return;
    if (result && result.error) {
      qrStopPolling();
      qrSetDot(platform, 'err');
      qrSetStatus(result.error, 'error');
      qrShowOverlay('状态查询失败', true);
      return;
    }
    var meta = QR_PLATFORMS[platform];
    var data = result || {};
    var status = String(data.status || '').toLowerCase();
    if (status === 'confirmed') {
      qrResetVerify();
      await qrFinishLogin(platform);
      return;
    }
    if (status === 'second_verify') {
      qrState.phase = 'scanned';
      qrSetDot(platform, 'busy');
      qrSetStatus(qrState.verifySubmitted ? '汽水验证中，请稍候…' : '请在弹出的验证窗口完成身份验证');
      var box = qrEl('set-qr-verify');
      if (box && box.hidden) qrOpenVerify(qrState.key);
      return;
    }
    if (status === 'expired') {
      qrStopPolling();
      qrSetDot(platform, 'err');
      qrSetStatus(qrPreferMessage(data.message, '二维码已过期，请刷新'), 'error');
      qrShowOverlay(qrPreferMessage(data.message, '二维码已过期'), true);
      return;
    }
    if (status === 'error') {
      qrStopPolling();
      qrSetDot(platform, 'err');
      qrSetStatus(qrPreferMessage(data.message, '扫码异常'), 'error');
      qrShowOverlay('扫码失败', true);
      return;
    }
    if (status === 'scanned') {
      qrState.phase = 'scanned';
      qrSetDot(platform, 'busy');
      qrSetStatus(qrPreferMessage(data.message, meta.scanHint));
      return;
    }
    if (qrState.phase !== 'scanned') qrSetStatus(qrPreferMessage(data.message, meta.waiting));
  }
  async function qrStart() {
    var runId = ++qrState.runId, platform = qrState.platform;
    var meta = QR_PLATFORMS[platform];
    qrStopPolling();
    qrResetVerify();
    qrState.key = '';
    qrState.phase = 'waiting';
    qrState.busy = false;
    qrState.verifySubmitted = false;
    qrRenderChrome();
    qrSetDot(platform, 'busy');
    qrShowPlaceholder('正在生成二维码…');
    qrSetStatus('正在初始化…');
    var payload = { platform: platform };
    if (platform === 'kugou') payload.kugouPlatform = qrState.kugouEdition;
    var data;
    try {
      data = await api('/api/v1/admin/meting/qr/create', { method: 'POST', body: JSON.stringify(payload) });
    } catch (err) {
      if (runId !== qrState.runId) return;
      qrSetDot(platform, 'err');
      qrShowOverlay('二维码生成失败', true);
      qrSetStatus(err && err.message ? err.message : '二维码生成失败', 'error');
      return;
    }
    if (runId !== qrState.runId || platform !== qrState.platform) return;
    var image = data && (data.qrimg || (data.qrurl ? 'https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=' + encodeURIComponent(data.qrurl) : ''));
    var key = data && (data.key || data.token || data.qrsig || '');
    if (!key || !image) {
      qrSetDot(platform, 'err');
      qrShowOverlay('二维码生成失败', true);
      qrSetStatus(data && data.message ? data.message : '二维码生成失败', 'error');
      return;
    }
    qrState.key = key;
    qrShowImage(image);
    qrSetStatus(qrPreferMessage(data.message, meta.waiting));
    qrState.timer = setInterval(qrPoll, platform === 'qishui' ? 3000 : 2000);
    await qrPoll();
  }
  function openQrModal() {
    var modal = qrEl('set-qr-modal');
    if (!modal) return;
    modal.hidden = false;
    qrStart();
  }
  function qrCloseModal() {
    var modal = qrEl('set-qr-modal');
    qrState.runId += 1;
    qrStopPolling();
    qrResetVerify();
    if (modal) modal.hidden = true;
  }
  var AUTH_STATUS_LABELS = { valid: '有效', invalid: '已失效', error: '检测异常', pending: '待检测', unconfigured: '未配置' };
  function renderAuthStatus(data) {
    var list = document.getElementById('set-auth-list');
    if (!list) return;
    var platforms = (data && data.platforms) || {};
    var order = ['netease', 'tencent', 'kugou', 'qishui'];
    list.innerHTML = order.map(function (platform) {
      var meta = QR_PLATFORMS[platform];
      var st = platforms[platform] || {};
      var status = String(st.status || 'unconfigured');
      var cls = status === 'valid' ? 'is-valid' : status === 'invalid' ? 'is-invalid' : status === 'error' ? 'is-error' : 'is-idle';
      var user = st.userInfo || {};
      var sub = user.nickname ? (user.nickname + (Number(user.vipType) >= 2 ? ' · SVIP' : Number(user.vipType) === 1 ? ' · VIP' : '')) : (st.message || '');
      if (st.refreshed) sub += ' · 已自动续期';
      if (st.refreshError && status === 'invalid') sub += ' · ' + st.refreshError;
      var checked = st.checkedAt ? new Date(st.checkedAt).toLocaleString('zh-CN', { hour12: false }) : '';
      var name = meta.label + (platform === 'kugou' && user.kugouPlatform ? (user.kugouPlatform === 'standard' ? ' · 正版' : ' · 概念版') : '');
      return '<div class="bh-auth-row">' +
        '<div class="bh-auth-row__main"><span class="bh-auth-row__name">' + esc(name) + '</span>' +
        '<span class="bh-auth-badge ' + cls + '">' + esc(AUTH_STATUS_LABELS[status] || status) + '</span>' +
        '<span class="bh-auth-row__sub">' + esc(sub) + '</span>' +
        (checked ? '<span class="bh-auth-row__time">检测于 ' + esc(checked) + '</span>' : '') +
        '</div><div class="bh-auth-row__ops">' +
        '<button type="button" class="bh-btn bh-btn--tiny bh-btn--ghost" data-auth-refresh="' + platform + '">检测</button>' +
        '<button type="button" class="bh-btn bh-btn--tiny" data-auth-scan="' + platform + '">' + (st.configured ? '重新扫码' : '扫码登录') + '</button>' +
        '</div></div>';
    }).join('');
  }
  async function loadAuthStatus() {
    var list = document.getElementById('set-auth-list');
    if (!list) return;
    try {
      var data = await api('/api/v1/admin/meting/qr/status');
      if (document.getElementById('set-auth-list')) renderAuthStatus(data);
    } catch (err) {
      if (document.getElementById('set-auth-list')) {
        list.innerHTML = '<p class="bh-auth-status__empty">读取状态失败：' + esc(err && err.message ? err.message : '未知错误') + '</p>';
      }
    }
  }
  async function refreshAuthStatus(platform) {
    var list = document.getElementById('set-auth-list');
    if (list) {
      list.querySelectorAll('[data-auth-refresh]').forEach(function (btn) {
        if (!platform || btn.getAttribute('data-auth-refresh') === platform) {
          btn.disabled = true;
          btn.textContent = '检测中…';
        }
      });
    }
    var allBtn = document.getElementById('set-auth-check-all');
    if (allBtn && !platform) { allBtn.disabled = true; allBtn.textContent = '检测中…'; }
    try {
      var data = await api('/api/v1/admin/meting/qr/refresh', {
        method: 'POST',
        body: JSON.stringify(platform ? { platform: platform } : {})
      });
      if (document.getElementById('set-auth-list')) renderAuthStatus(data);
      if (platform) toast(QR_PLATFORMS[platform].label + ' 状态已更新');
    } catch (err) {
      toast(err && err.message ? err.message : '状态检测失败', true);
      loadAuthStatus();
    } finally {
      if (allBtn) { allBtn.disabled = false; allBtn.textContent = '全部检测'; }
    }
  }
  function bindAuthStatus() {
    var allBtn = document.getElementById('set-auth-check-all');
    if (allBtn) allBtn.addEventListener('click', function () { refreshAuthStatus(''); });
    var list = document.getElementById('set-auth-list');
    if (!list) return;
    list.addEventListener('click', function (event) {
      var refreshBtn = event.target.closest('[data-auth-refresh]');
      if (refreshBtn) {
        refreshAuthStatus(refreshBtn.getAttribute('data-auth-refresh'));
        return;
      }
      var scanBtn = event.target.closest('[data-auth-scan]');
      if (scanBtn) {
        var platform = scanBtn.getAttribute('data-auth-scan');
        if (QR_PLATFORMS[platform]) {
          qrState.platform = platform;
          openQrModal();
        }
      }
    });
  }

  function initQrUi() {
    var modal = qrEl('set-qr-modal');
    if (!modal) return;
    $all('[data-qr-close]', modal).forEach(function (el) { el.addEventListener('click', qrCloseModal); });
    var refresh = qrEl('set-qr-refresh');
    if (refresh) refresh.addEventListener('click', function () { qrStart(); });
    var verifyClose = qrEl('set-qr-verify-close');
    if (verifyClose) verifyClose.addEventListener('click', qrCloseVerify);
    $all('.bh-qr-tab', modal).forEach(function (tab) {
      tab.addEventListener('click', function () {
        var platform = tab.getAttribute('data-qr-platform');
        if (!QR_PLATFORMS[platform] || platform === qrState.platform) return;
        qrState.platform = platform;
        qrStart();
      });
    });
    $all('[data-qr-edition]', modal).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var edition = btn.getAttribute('data-qr-edition');
        if (edition === qrState.kugouEdition) return;
        qrState.kugouEdition = edition;
        if (qrState.platform === 'kugou') qrStart();
        else qrRenderChrome();
      });
    });
    window.addEventListener('message', function (event) {
      if (!event.data || event.data.type !== 'qishui-second-verify-complete') return;
      var frame = qrEl('set-qr-verify-frame');
      if (!frame || event.source !== frame.contentWindow) return;
      qrState.verifySubmitted = true;
      qrSetStatus('验证已提交，正在确认登录…');
      qrPoll();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !modal.hidden) qrCloseModal();
    });
  }

  function renderNav() {
    var nav = document.getElementById('set-nav');
    if (!nav) return;
    var sections = [];
    state.panels.forEach(function (p) {
      var sec = sections.filter(function (s) { return s.name === p.section; })[0];
      if (!sec) { sec = { name: p.section, panels: [] }; sections.push(sec); }
      sec.panels.push(p);
    });
    nav.innerHTML = sections.map(function (s) {
      return '<p class="bh-set-nav__section">' + esc(s.name) + '</p>' + s.panels.map(function (p) {
        return '<button type="button" class="bh-set-nav__item' + (p.id === state.activePanel ? ' is-active' : '') + '" data-panel-nav="' + esc(p.id) + '"><i>' + esc(p.icon || '·') + '</i><span>' + esc(p.title) + '</span></button>';
      }).join('');
    }).join('');
    $all('[data-panel-nav]', nav).forEach(function (btn) {
      btn.addEventListener('click', function () { renderPanel(btn.getAttribute('data-panel-nav')); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    });
  }

  function fillStateFromValues(values, secretSet) {
    state.values = {};
    state.lists = {};
    if (secretSet !== undefined) state.secretSet = secretSet || {};
    state.schema.forEach(function (f) {
      var v = values[f.key];
      if (v === undefined || v === null) v = f.default !== undefined ? f.default : '';
      state.values[f.key] = LIST_DEFS[f.key] || f.key === NAV_MENU_KEY ? (v === undefined ? '' : String(v)) : String(v);
    });
    state.schema.forEach(function (f) {
      var v = state.values[f.key];
      if (f.key === NAV_MENU_KEY) state.lists[f.key] = normalizeNavMenu(v);
      else if (LIST_DEFS[f.key]) state.lists[f.key] = normalizeList(f.key, v);
    });
    state.savedSnapshot = JSON.stringify(readValuesFromState());
  }

  async function save() {
    var btn = document.getElementById('set-save');
    if (btn) btn.disabled = true;
    try {
      var body = readValuesFromState();
      var res = await api(API_BASE, { method: 'PUT', body: JSON.stringify(body) });
      if (res && res.secretSet) state.secretSet = res.secretSet;
      state.clearSecrets = {};
      state.schema.forEach(function (f) { if (isSecretField(f)) state.values[f.key] = ''; });
      state.savedSnapshot = JSON.stringify(readValuesFromState());
      renderPanel(state.activePanel, state.activeGroup);
      updateDirtyBadge();
      var saved = document.getElementById('set-saved-state');
      if (saved) saved.textContent = '已保存 · ' + new Date().toLocaleTimeString('zh-CN', { hour12: false });
      toast('设置已保存，前台约 2 秒内同步');
    } catch (err) {
      toast(err.message || '保存失败', true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function exportConfig() {
    var data = readValuesFromState();
    delete data._clearSecrets;
    state.schema.forEach(function (f) { if (isSecretField(f)) delete data[f.key]; });
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'blackh-theme-settings.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function importConfig(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(String(reader.result || '{}'));
        fillStateFromValues(data);
        renderPanel(state.activePanel || state.panels[0].id, state.activeGroup);
        toast('已导入配置，请点击保存生效');
      } catch (err) {
        toast('配置文件不是有效的 JSON', true);
      }
    };
    reader.readAsText(file);
  }

  function resetDefaults() {
    if (!confirm('确定把所有主题设置恢复为默认值吗？需要点击「保存设置」才会生效。')) return;
    var values = {};
    state.schema.forEach(function (f) { values[f.key] = f.default !== undefined ? f.default : ''; });
    fillStateFromValues(values);
    renderPanel(state.activePanel || state.panels[0].id, state.activeGroup);
    toast('已恢复默认值，请点击保存生效');
  }

  function bindGlobal() {
    initQrUi();
    document.getElementById('set-save').addEventListener('click', save);
    document.getElementById('set-export').addEventListener('click', exportConfig);
    document.getElementById('set-import').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (file) importConfig(file);
      e.target.value = '';
    });
    document.getElementById('set-reset').addEventListener('click', resetDefaults);
    document.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        save();
      }
    });
    window.addEventListener('beforeunload', function (e) {
      if (isDirty()) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  async function init() {
    bindGlobal();
    try {
      var r = await api(API_BASE);
      state.schema = Array.isArray(r.schema) ? r.schema : [];
      resolvePanels();
      var subCount = 0;
      state.panels.forEach(function (p) { subCount += p.groups.length; });
      var versionEl2 = document.getElementById('set-version');
      if (versionEl2) versionEl2.textContent = '共 ' + state.panels.length + ' 大类 · ' + subCount + ' 小类 · ' + state.schema.length + ' 项设置';
      fillStateFromValues(r.values || {}, r.secretSet || {});
      if (!state.panels.length) {
        document.getElementById('set-main').innerHTML = '<div class="bh-card"><div class="bh-loading">该主题没有可配置的选项</div></div>';
        return;
      }
      var startPanel = state.panels[0];
      var startGroup = startPanel.groups[0];
      try {
        var hash = decodeURIComponent((location.hash || '').replace(/^#/, ''));
        var parts = hash.split('/');
        var hashPanel = panelById(parts[0]);
        if (hashPanel) {
          startPanel = hashPanel;
          var hashGroup = hashPanel.groups.filter(function (g) { return g.id === parts[1]; })[0];
          if (hashGroup) startGroup = hashGroup;
        }
      } catch (e) {}
      renderPanel(startPanel.id, startGroup.id);
    } catch (err) {
      document.getElementById('set-main').innerHTML = '<div class="bh-card"><div class="bh-loading">读取主题设置失败：' + esc(err.message || '未知错误') + '</div></div>';
    }
  }

  init();
})();
