/* Matrix 点阵 · 主题可视化设置工作台（对齐 blackH 架构） */
(function () {
  'use strict';

  var THEME_ID = 'matrix';
  var API_BASE = '/api/v1/admin/themes/' + THEME_ID + '/settings';
  var TOKEN = '';
  var CSRF = '';
  try {
    TOKEN = localStorage.getItem('lill_token') || '';
    CSRF = localStorage.getItem('lill_csrf_token') || '';
  } catch (e) {}

  var PANELS = [
    {
      id: 'brand', section: '全站外观', title: '点阵与品牌', icon: '▦',
      desc: 'LED 点阵大字、主光色、默认明暗、社交页脚与自定义样式。',
      groups: [
        { id: 'brand-hero', title: '首屏与色彩', icon: '✦', desc: '配置首屏大图、点阵字标、点阵主色与默认明暗模式。', keys: ['heroImage', 'hero_matrix_text', 'logo_text', 'hero_tagline', 'accent_color', 'default_mode'] },
        { id: 'brand-footer', title: '社交与页脚', icon: '◌', desc: '首页 Dock 社交链接、页脚点阵标语与备案号。', keys: ['social_github', 'social_email', 'footer_text', 'icpCode'] },
        { id: 'brand-css', title: '自定义 CSS', icon: '⌘', desc: '向 <head> 追加自定义样式规则。', keys: ['custom_css'] }
      ]
    },
    {
      id: 'pages', section: '布局结构', title: '菜单与页面', icon: '☰',
      desc: '分别配置文章列表上方菜单（TriM3 首页原地刷新模板）、左侧悬浮主菜单（含子菜单）及独立页路径。',
      groups: [
        { id: 'pages-list-menu', title: '列表菜单（文章上方）', icon: '▤', desc: '首页 Hero 下方、文章列表正上方的横向菜单；支持首页原地无刷新加载各模板页内容。', keys: ['listMenuItems'] },
        { id: 'pages-nav', title: '主菜单（悬浮导轨）', icon: '☰', desc: '左侧悬浮点阵导轨主导航：增删、排序、二级子菜单与搜索/明暗/后台按钮开关。', keys: ['navMenuItems', 'navShowSearch', 'navShowThemeToggle', 'navShowAdmin'] },
        { id: 'pages-links', title: '独立页路径', icon: '↗', desc: '覆盖各独立模板页直达 URL。', keys: ['articlesPageUrl', 'momentsPageUrl', 'galleryPageUrl', 'videosPageUrl', 'musicPageUrl', 'doubanPageUrl', 'bangumiPageUrl', 'friendsPageUrl', 'archivePageUrl', 'aboutPageUrl'] },
        { id: 'pages-about', title: '关于页档案', icon: '▦', desc: '配置 Matrix 点阵档案页的头像、点阵肖像模式、个人信息与站点足迹。', keys: ['aboutAvatar', 'aboutName', 'aboutSubtitle', 'aboutStatus', 'aboutLocation', 'aboutRole', 'aboutLaunchDate', 'aboutMotto', 'aboutTags', 'aboutAsciiMode', 'aboutMilestones'] },
        { id: 'pages-preview', title: '快捷预览', icon: '◈', special: 'links', desc: '新窗口直达测试站对应前台页面。' }
      ]
    },
    {
      id: 'music', section: '页面内容', title: '音乐室', icon: '♫',
      desc: '歌单标签配置、4 平台扫码登录、Cookie 状态巡检与接口连通测试。',
      groups: [
        { id: 'music-playlists', title: '歌单与音源', icon: '▣', desc: '可视化管理音乐页歌单/专辑标签与 Meting API 地址。', keys: ['metingServer', 'metingPlaylists', 'metingApiUrl', 'musicPlaylist'] },
        { id: 'music-auth', title: '扫码与认证', icon: '⚿', desc: '网易云 / QQ 音乐 / 酷狗 / 汽水直接扫码写入服务端 Cookie，不回显浏览器。', keys: ['musicBitrate', 'musicCookieNetease', 'musicCookieTencent', 'musicCookieKugou', 'musicCookieKuwo', 'musicCookieMigu', 'musicCookieQishui', 'qishuiSignerUrl', 'metingUpstreamUrl'] },
        { id: 'music-test', title: '接口测试', icon: '⌁', special: 'meting', desc: '实时请求第一张歌单检查 Meting 接口连通性。' }
      ]
    },
    {
      id: 'shelf', section: '页面内容', title: '豆瓣与番剧', icon: '◫',
      desc: '配置豆瓣书影音与 B 站 / Bangumi.tv 追番同步源。',
      groups: [
        { id: 'shelf-douban', title: '豆瓣书影音', icon: '◧', desc: '填写豆瓣 UID 自动同步看过/在看/想看；Cookie 仅存于服务端。', keys: ['doubanUid', 'doubanCookie', 'doubanTypes', 'doubanFeedUrl'] },
        { id: 'shelf-bangumi', title: 'B站 / 番剧', icon: '◨', desc: '支持 B 站 UID（公开或 SESSDATA）与 Bangumi.tv 同步。', keys: ['bangumiSource', 'bilibiliUid', 'bilibiliSessdata', 'bilibiliBangumiType', 'bangumiUsername', 'bangumiFeedUrl'] }
      ]
    },
    {
      id: 'media', section: '页面内容', title: '相册与友链', icon: '▧',
      desc: '可视化维护相册照片集、自定义视频与邻居友链列表。',
      groups: [
        { id: 'media-gallery', title: '相册数据源', icon: '▨', desc: '同一相册分组名的照片会自动归类进同一相册文件夹。', keys: ['galleryItems'] },
        { id: 'media-videos', title: '视频数据源', icon: '▩', desc: '可选补充视频条目；默认同时自动读取后台已发布视频文章。', keys: ['videoItems'] },
        { id: 'media-friends', title: '友链列表', icon: '◉', desc: '友链页邻居站点列表，支持圆形头像预览与拖拽排序。', keys: ['friendLinks'] },
        { id: 'media-moments', title: '说说分类', icon: '☷', desc: '配置说说页顶部菜单的独立分类（每行「名称|slug」，如：日常|daily）；留空时自动按说说的「心情」归类。', keys: ['momentCategories'] }
      ]
    },
    {
      id: 'backup', section: '系统维护', title: '备份与配置', icon: '⛁',
      desc: '导出 JSON 备份、导入恢复或重置全部 Matrix 主题配置。',
      groups: [
        { id: 'backup-io', title: '导出与恢复', icon: '⇅', special: 'backup', desc: '导出不会包含任何 Cookie 凭据；导入或重置后需点击保存生效。' }
      ]
    }
  ];

  var ACCENT_SWATCH = { violet: '#a78bfa', cyan: '#38bdf8', emerald: '#34d399', amber: '#fbbf24' };
  var TOGGLE_KEYS = { navShowSearch: true, navShowThemeToggle: true, navShowAdmin: true };
  var SEG_KEYS = { accent_color: true, default_mode: true, metingServer: true, musicBitrate: true, doubanTypes: true, bangumiSource: true, bilibiliBangumiType: true, aboutDefaultScheme: true, aboutAsciiMode: true };
  var NAV_MENU_KEY = 'navMenuItems';
  var LIST_MENU_KEY = 'listMenuItems';
  var LIST_MODE_OPTIONS = [
    ['template', '原地刷新模板'],
    ['home', '首页文章流'],
    ['posts', '文章 + 分类态'],
    ['link', '普通整页跳转']
  ];
  var LIST_MODE_SHORT = { template: '原地', home: '首页', posts: '分类', link: '跳转' };

  var LIST_DEFS = {
    metingPlaylists: {
      title: '音乐页歌单列表',
      addLabel: '+ 添加歌单 / 专辑',
      mediaProp: 'cover',
      mediaClass: '',
      create: function () { return { type: 'playlist', id: '', name: '', server: '', cover: '' }; },
      fields: [
        { prop: 'type', label: '类型', type: 'seg', options: [['playlist', '歌单'], ['album', '专辑']] },
        { prop: 'server', label: '平台', type: 'select', options: [['', '跟随默认'], ['netease', '网易云'], ['tencent', 'QQ 音乐'], ['kugou', '酷狗'], ['kuwo', '酷我'], ['migu', '咪咕'], ['qishui', '汽水音乐']] },
        { prop: 'id', label: '歌单 / 专辑 ID', type: 'text', placeholder: '如 1805318654' },
        { prop: 'name', label: '名称（留空自动读取）', type: 'text', placeholder: '歌单名' },
        { prop: 'cover', label: '封面 URL（可选）', type: 'text', placeholder: 'https://…', span2: true }
      ]
    },
    galleryItems: {
      title: '相册数据源',
      addLabel: '+ 添加照片',
      mediaProp: 'image',
      mediaClass: 'is-wide',
      create: function () { return { title: '', date: '', album: '', note: '', image: '', span: 'span-6', url: '' }; },
      fields: [
        { prop: 'title', label: '标题', type: 'text', placeholder: '照片标题' },
        { prop: 'album', label: '相册分组', type: 'text', placeholder: '同名归入同相册' },
        { prop: 'date', label: '日期', type: 'text', placeholder: '2026-12-22' },
        { prop: 'image', label: '图片 URL', type: 'text', placeholder: 'https://…', span2: true },
        { prop: 'note', label: '说明', type: 'text', placeholder: '一句话说明' }
      ]
    },
    videoItems: {
      title: '自定义视频列表',
      addLabel: '+ 添加视频',
      mediaProp: 'image',
      mediaClass: 'is-wide',
      create: function () { return { title: '', date: '', duration: '', caption: '', image: '', videoSrc: '', url: '' }; },
      fields: [
        { prop: 'title', label: '标题', type: 'text', placeholder: '视频标题' },
        { prop: 'duration', label: '时长', type: 'text', placeholder: '03:12' },
        { prop: 'date', label: '日期', type: 'text', placeholder: '2026-12-22' },
        { prop: 'image', label: '封面 URL', type: 'text', placeholder: 'https://…' },
        { prop: 'videoSrc', label: '视频 URL / B站 / 抖音链接', type: 'text', placeholder: 'mp4 或外链', span2: true }
      ]
    },
    friendLinks: {
      title: '友链列表',
      addLabel: '+ 添加友链',
      mediaProp: 'avatar',
      mediaClass: 'is-round',
      create: function () { return { name: '', url: '', bio: '', avatar: '' }; },
      fields: [
        { prop: 'name', label: '名称', type: 'text', placeholder: '站点名' },
        { prop: 'url', label: '网址', type: 'text', placeholder: 'https://…' },
        { prop: 'avatar', label: '头像 URL', type: 'text', placeholder: 'https://…' },
        { prop: 'bio', label: '简介', type: 'text', placeholder: '一句话介绍', full: true }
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

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function isSecretField(field) {
    return !!field && (field.type === 'password' || /cookie|sessdata|password|passwd/i.test(field.key || ''));
  }

  function toast(msg, isError) {
    var el = document.getElementById('set-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('is-error', !!isError);
    el.classList.add('is-show');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { el.classList.remove('is-show'); }, 2500);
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

  /* ---------------- 文章列表上方菜单构建器（TriM3 特色：首页原地刷新模板） ---------------- */
  function defaultListMenu() {
    var v = state.values || {};
    return [
      { label: '首页', href: '/', mode: 'home' },
      { label: '文章', href: String(v.articlesPageUrl || '').trim() || '/page/articles', mode: 'posts' },
      { label: '说说', href: String(v.momentsPageUrl || '').trim() || '/moments', mode: 'template' },
      { label: '相册', href: String(v.galleryPageUrl || '').trim() || '/page/gallery', mode: 'template' },
      { label: '视频', href: String(v.videosPageUrl || '').trim() || '/page/videos', mode: 'template' },
      { label: '音乐', href: String(v.musicPageUrl || '').trim() || '/page/music', mode: 'template' },
      { label: '豆瓣', href: String(v.doubanPageUrl || '').trim() || '/page/douban', mode: 'template' },
      { label: '番剧', href: String(v.bangumiPageUrl || '').trim() || '/page/bilibili', mode: 'template' },
      { label: '友链', href: String(v.friendsPageUrl || '').trim() || '/page/friends', mode: 'template' },
      { label: '归档', href: String(v.archivePageUrl || '').trim() || '/archive', mode: 'template' }
    ];
  }

  function normalizeListMenu(raw) {
    var text = String(raw == null ? '' : raw).trim();
    if (!text) return defaultListMenu();
    var arr = null;
    try { arr = JSON.parse(text); } catch (e) { arr = null; }
    if (!Array.isArray(arr)) return defaultListMenu();
    return arr.map(function (entry) {
      var o = entry && typeof entry === 'object' ? entry : {};
      var mode = String(o.mode || '').trim();
      if (['home', 'posts', 'template', 'link'].indexOf(mode) < 0) {
        var href = String(o.href || o.url || '').trim();
        mode = href === '/' ? 'home' : (/^https?:\/\//i.test(href) ? 'link' : 'template');
      }
      return {
        label: String(o.label || '').trim(),
        href: String(o.href || o.url || '').trim(),
        mode: mode
      };
    }).filter(function (item) { return item.label || item.href; });
  }

  function serializeListMenu() {
    return JSON.stringify((state.lists[LIST_MENU_KEY] || []).map(function (item) {
      return {
        label: String(item.label || '').trim(),
        href: String(item.href || '').trim(),
        mode: String(item.mode || 'template')
      };
    }));
  }

  function listMenuPreviewHTML() {
    var items = state.lists[LIST_MENU_KEY] || [];
    var bar = items.length ? items.map(function (item, idx) {
      var label = String(item.label || '').trim() || '未命名';
      var tag = LIST_MODE_SHORT[item.mode] || '原地';
      return '<span class="mx-nav-preview__item' + (idx === 0 ? ' is-current' : '') + '">' + esc(label) +
        '<span class="mx-nav-preview__tag">' + esc(tag) + '</span></span>';
    }).join('') : '<span class="mx-nav-preview__empty">当前无列表菜单项</span>';
    return '<div class="mx-nav-preview">' +
      '<div class="mx-nav-preview__head"><span>文章列表菜单预览</span><em>位于首页 Hero 下方；设为「原地刷新模板」时点击直接替换列表区，不刷新顶部</em></div>' +
      '<div class="mx-nav-preview__bar">' + bar + '</div></div>';
  }

  function listMenuItemHTML(item, index, total) {
    var mode = item.mode || 'template';
    var opts = LIST_MODE_OPTIONS.map(function (o) {
      return '<option value="' + esc(o[0]) + '"' + (mode === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('');
    return '<div class="mx-nav-card"><div class="mx-nav-card__row">' +
      '<span class="mx-nav-card__badge">' + (index + 1 < 10 ? '0' + (index + 1) : String(index + 1)) + '</span>' +
      '<input type="text" class="mx-nav-input mx-nav-input--label" data-lmenu-field="label" data-lmenu-index="' + index + '" value="' + esc(item.label || '') + '" placeholder="菜单名">' +
      '<input type="text" class="mx-nav-input mx-nav-input--href" data-lmenu-field="href" data-lmenu-index="' + index + '" value="' + esc(item.href || '') + '" placeholder="模板页路径，如 /page/gallery">' +
      '<select class="mx-nav-select" data-lmenu-field="mode" data-lmenu-index="' + index + '" aria-label="打开方式">' + opts + '</select>' +
      '<div class="mx-nav-card__ops">' +
      '<button type="button" class="mx-icon-btn" data-lmenu-up="' + index + '"' + (index === 0 ? ' disabled' : '') + ' title="上移">↑</button>' +
      '<button type="button" class="mx-icon-btn" data-lmenu-down="' + index + '"' + (index === total - 1 ? ' disabled' : '') + ' title="下移">↓</button>' +
      '<button type="button" class="mx-icon-btn" data-lmenu-remove="' + index + '" title="删除">✕</button>' +
      '</div></div></div>';
  }

  function renderListMenuBuilder() {
    var host = document.getElementById('set-list-menu-builder');
    if (!host) return;
    var list = state.lists[LIST_MENU_KEY] || [];
    host.innerHTML = '<div id="lmenu-preview-slot">' + listMenuPreviewHTML() + '</div>' +
      '<div class="mx-nav-list">' + (list.length ? list.map(function (it, idx) { return listMenuItemHTML(it, idx, list.length); }).join('') : '<div class="mx-list-empty">暂无列表菜单项，点击下方添加或恢复默认。</div>') + '</div>' +
      '<div class="mx-nav-builder__foot">' +
      '<button type="button" class="mx-btn mx-btn--tiny mx-btn--primary" data-lmenu-add="1">+ 添加列表菜单</button>' +
      '<button type="button" class="mx-btn mx-btn--tiny mx-btn--ghost" data-lmenu-reset="1">恢复默认列表菜单</button>' +
      '<span class="mx-nav-builder__hint">「文章 + 分类态」会展开 TriM3 分类计数条；「原地刷新模板」直接在首页切换对应模板页。</span>' +
      '</div>';
  }

  function updateListMenuPreview() {
    var slot = document.getElementById('lmenu-preview-slot');
    if (slot) slot.innerHTML = listMenuPreviewHTML();
  }

  /* ---------------- 悬浮导轨主菜单构建器（支持二级子菜单） ---------------- */
  function defaultNavMenu() {
    var v = state.values || {};
    return [
      { label: '首页', href: '/', children: [] },
      { label: '文章', href: String(v.articlesPageUrl || '').trim() || '/page/articles', children: [] },
      { label: '说说', href: String(v.momentsPageUrl || '').trim() || '/moments', children: [] },
      { label: '相册', href: String(v.galleryPageUrl || '').trim() || '/page/gallery', children: [] },
      { label: '视频', href: String(v.videosPageUrl || '').trim() || '/page/videos', children: [] },
      { label: '音乐', href: String(v.musicPageUrl || '').trim() || '/page/music', children: [] },
      { label: '关于', href: String(v.aboutPageUrl || '').trim() || '/page/about', children: [] }
    ];
  }

  function normalizeNavChildren(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.map(function (c) {
      var o = c && typeof c === 'object' ? c : {};
      return { label: String(o.label || '').trim(), href: String(o.href || o.url || '').trim() };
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
      return {
        label: String(item.label || '').trim(),
        href: String(item.href || '').trim(),
        children: normalizeNavChildren(item.children)
      };
    }));
  }

  function navPreviewHTML() {
    var items = state.lists[NAV_MENU_KEY] || [];
    var bar = items.length ? items.map(function (item, idx) {
      var label = String(item.label || '').trim() || '未命名';
      var kids = Array.isArray(item.children) ? item.children : [];
      return '<span class="mx-nav-preview__item' + (idx === 0 ? ' is-current' : '') + '">' + esc(label) +
        (kids.length ? '<span class="mx-mono" style="opacity:.7">▾' + kids.length + '</span>' : '') + '</span>';
    }).join('') : '<span class="mx-nav-preview__empty">当前无菜单项</span>';
    return '<div class="mx-nav-preview">' +
      '<div class="mx-nav-preview__head"><span>悬浮主菜单预览</span><em>对应左侧悬浮点阵导轨（滚动即现 · 内页常驻 · 支持二级子菜单）</em></div>' +
      '<div class="mx-nav-preview__bar">' + bar + '</div></div>';
  }

  function navMenuItemHTML(item, index, total) {
    var children = Array.isArray(item.children) ? item.children : [];
    var childHTML = children.map(function (child, ci) {
      return '<div class="mx-nav-child">' +
        '<span class="mx-nav-child__arrow" aria-hidden="true">↳</span>' +
        '<input type="text" class="mx-nav-input mx-nav-input--child-label" data-nav-child-field="label" data-nav-index="' + index + '" data-nav-child-index="' + ci + '" value="' + esc(child.label || '') + '" placeholder="子菜单名">' +
        '<input type="text" class="mx-nav-input mx-nav-input--href" data-nav-child-field="href" data-nav-index="' + index + '" data-nav-child-index="' + ci + '" value="' + esc(child.href || '') + '" placeholder="子菜单链接，如 /category/tech">' +
        '<div class="mx-nav-card__ops">' +
        '<button type="button" class="mx-icon-btn" data-nav-child-up="' + index + '" data-nav-child-index="' + ci + '"' + (ci === 0 ? ' disabled' : '') + ' title="上移">↑</button>' +
        '<button type="button" class="mx-icon-btn" data-nav-child-down="' + index + '" data-nav-child-index="' + ci + '"' + (ci === children.length - 1 ? ' disabled' : '') + ' title="下移">↓</button>' +
        '<button type="button" class="mx-icon-btn" data-nav-child-remove="' + index + '" data-nav-child-index="' + ci + '" title="删除">✕</button>' +
        '</div></div>';
    }).join('');
    return '<div class="mx-nav-card">' +
      '<div class="mx-nav-card__row">' +
      '<span class="mx-nav-card__badge">' + (index + 1 < 10 ? '0' + (index + 1) : String(index + 1)) + '</span>' +
      '<input type="text" class="mx-nav-input mx-nav-input--label" data-nav-field="label" data-nav-index="' + index + '" value="' + esc(item.label || '') + '" placeholder="菜单名">' +
      '<input type="text" class="mx-nav-input mx-nav-input--href" data-nav-field="href" data-nav-index="' + index + '" value="' + esc(item.href || '') + '" placeholder="链接地址（留空仅展开子菜单）">' +
      '<button type="button" class="mx-nav-mini' + (children.length ? ' has-children' : '') + '" data-nav-child-add="' + index + '">+子菜单' + (children.length ? '<em>' + children.length + '</em>' : '') + '</button>' +
      '<div class="mx-nav-card__ops">' +
      '<button type="button" class="mx-icon-btn" data-nav-up="' + index + '"' + (index === 0 ? ' disabled' : '') + ' title="上移">↑</button>' +
      '<button type="button" class="mx-icon-btn" data-nav-down="' + index + '"' + (index === total - 1 ? ' disabled' : '') + ' title="下移">↓</button>' +
      '<button type="button" class="mx-icon-btn" data-nav-remove="' + index + '" title="删除">✕</button>' +
      '</div></div>' +
      (children.length ? '<div class="mx-nav-children">' + childHTML + '</div>' : '') +
      '</div>';
  }

  function renderNavBuilder() {
    var host = document.getElementById('set-nav-builder');
    if (!host) return;
    var list = state.lists[NAV_MENU_KEY] || [];
    host.innerHTML = '<div id="nav-preview-slot">' + navPreviewHTML() + '</div>' +
      '<div class="mx-nav-list">' + (list.length ? list.map(function (item, idx) { return navMenuItemHTML(item, idx, list.length); }).join('') : '<div class="mx-list-empty">暂无主菜单，点击下方添加或恢复默认。</div>') + '</div>' +
      '<div class="mx-nav-builder__foot">' +
      '<button type="button" class="mx-btn mx-btn--tiny mx-btn--primary" data-nav-add="1">+ 添加主菜单</button>' +
      '<button type="button" class="mx-btn mx-btn--tiny mx-btn--ghost" data-nav-reset="1">恢复默认菜单</button>' +
      '<span class="mx-nav-builder__hint">主菜单带子菜单时，悬停或点击会自动弹出二级点阵子菜单。</span>' +
      '</div>';
  }

  function updateNavPreview() {
    var slot = document.getElementById('nav-preview-slot');
    if (slot) slot.innerHTML = navPreviewHTML();
  }

  /* ---------------- 通用列表解析与序列化 ---------------- */
  function parseJsonOrLines(raw) {
    var text = String(raw == null ? '' : raw).trim();
    if (!text) return [];
    if (text.charAt(0) === '[') {
      try { var v = JSON.parse(text); return Array.isArray(v) ? v : []; } catch (e) {}
    }
    return text.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(function (l) { return l && l.charAt(0) !== '#'; }).map(function (l) {
      return l.split('|').map(function (s) { return s.trim(); });
    });
  }

  function normalizeList(key, raw) {
    var def = LIST_DEFS[key];
    return parseJsonOrLines(raw).map(function (row) {
      var base = def.create();
      if (Array.isArray(row)) {
        if (key === 'metingPlaylists') { base.type = row[0] || 'playlist'; base.id = row[1] || ''; base.name = row[2] || ''; base.server = row[3] || ''; base.cover = row[4] || ''; }
        else if (key === 'galleryItems') { base.title = row[0] || ''; base.date = row[1] || ''; base.note = row[2] || ''; base.image = row[3] || ''; base.url = row[4] || ''; base.span = row[5] || 'span-6'; base.album = row[6] || ''; }
        else if (key === 'videoItems') { base.title = row[0] || ''; base.date = row[1] || ''; base.duration = row[2] || ''; base.caption = row[3] || ''; base.image = row[4] || ''; base.videoSrc = row[5] || ''; base.url = row[6] || ''; }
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

  function readValuesFromState() {
    var body = {};
    state.schema.forEach(function (f) {
      var key = f.key;
      if (key === LIST_MENU_KEY) body[key] = serializeListMenu();
      else if (key === NAV_MENU_KEY) body[key] = serializeNavMenu();
      else if (LIST_DEFS[key]) body[key] = JSON.stringify(state.lists[key] || []);
      else body[key] = state.values[key] === undefined || state.values[key] === null ? '' : String(state.values[key]);
    });
    var clears = Object.keys(state.clearSecrets).filter(function (k) { return state.clearSecrets[k]; });
    if (clears.length) body._clearSecrets = clears;
    return body;
  }

  function isDirty() { return JSON.stringify(readValuesFromState()) !== state.savedSnapshot; }
  function updateDirtyBadge() {
    var dot = document.getElementById('set-dirty');
    var label = document.getElementById('set-saved-state');
    var dirty = isDirty();
    if (dot) dot.classList.toggle('is-dirty', dirty);
    if (label && dirty) label.textContent = '有未保存更改';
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
    return '<span class="mx-item__media ' + (cls || '') + '" data-preview-wrap>' +
      (u ? '<img src="' + esc(u) + '" alt="">' : '<span>' + (cls === 'is-round' ? 'IMG' : 'PIC') + '</span>') + '</span>';
  }

  function listItemHTML(key, item, index, total) {
    var def = LIST_DEFS[key];
    var media = def.mediaProp ? previewHTML(item[def.mediaProp], def.mediaClass) : '';
    var fieldsHTML = def.fields.map(function (f) {
      var val = item[f.prop] == null ? '' : String(item[f.prop]);
      var input = '';
      if (f.type === 'seg') {
        input = '<div class="mx-seg">' + f.options.map(function (opt) {
          return '<button type="button" data-list-seg="' + esc(key) + '" data-index="' + index + '" data-prop="' + esc(f.prop) + '" data-value="' + esc(opt[0]) + '" class="' + (val === opt[0] ? 'is-active' : '') + '">' + esc(opt[1]) + '</button>';
        }).join('') + '</div>';
      } else if (f.type === 'select') {
        input = '<select data-list-input="' + esc(key) + '" data-index="' + index + '" data-prop="' + esc(f.prop) + '">' + f.options.map(function (opt) {
          return '<option value="' + esc(opt[0]) + '"' + (val === opt[0] ? ' selected' : '') + '>' + esc(opt[1]) + '</option>';
        }).join('') + '</select>';
      } else {
        input = '<input type="text" data-list-input="' + esc(key) + '" data-index="' + index + '" data-prop="' + esc(f.prop) + '" value="' + esc(val) + '" placeholder="' + esc(f.placeholder || '') + '">';
      }
      var cls = 'mx-item-field' + (f.full ? ' mx-item-field--full' : f.span2 ? ' mx-item-field--2' : '');
      return '<div class="' + cls + '"><label>' + esc(f.label) + '</label>' + input + '</div>';
    }).join('');
    var previewProp = def.mediaProp ? ' data-preview-prop="' + esc(def.mediaProp) + '"' : '';
    return '<div class="mx-item" data-list-item="' + esc(key) + ':' + index + '"' + previewProp + '>' + media +
      '<div class="mx-item__body">' + fieldsHTML + '</div>' +
      '<div class="mx-item__ops">' +
      '<button type="button" class="mx-icon-btn" data-list-up="' + esc(key) + '" data-index="' + index + '"' + (index === 0 ? ' disabled' : '') + ' title="上移">↑</button>' +
      '<button type="button" class="mx-icon-btn" data-list-down="' + esc(key) + '" data-index="' + index + '"' + (index === total - 1 ? ' disabled' : '') + ' title="下移">↓</button>' +
      '<button type="button" class="mx-icon-btn" data-list-remove="' + esc(key) + '" data-index="' + index + '" title="删除">✕</button>' +
      '</div></div>';
  }

  function renderListEditor(key) {
    var def = LIST_DEFS[key];
    var wrap = document.querySelector('[data-list-editor="' + key + '"]');
    if (!wrap) return;
    var list = state.lists[key] || [];
    wrap.innerHTML = (list.length ? list.map(function (item, idx) { return listItemHTML(key, item, idx, list.length); }).join('') : '<div class="mx-list-empty">暂无条目，点击下方按钮添加</div>') +
      '<div class="mx-list__add"><button type="button" class="mx-btn mx-btn--tiny mx-btn--primary" data-list-add="' + esc(key) + '">' + esc(def.addLabel) + '</button></div>';
    bindListEvents(wrap);
  }

  function controlHTML(field) {
    var key = field.key;
    var val = state.values[key] === undefined || state.values[key] === null ? '' : String(state.values[key]);
    if (TOGGLE_KEYS[key]) {
      var on = val === '1' || val === 'true' || val === 'on';
      return '<div class="mx-field"><span class="mx-field__label">' + esc(field.label) + '</span>' +
        '<label class="mx-switch"><input type="checkbox" data-toggle="' + esc(key) + '"' + (on ? ' checked' : '') + '><span class="mx-switch__track"></span><span class="mx-switch__text">' + (on ? '已开启' : '已关闭') + '</span></label></div>';
    }
    if (SEG_KEYS[key] && Array.isArray(field.options)) {
      return '<div class="mx-field"><span class="mx-field__label">' + esc(field.label) + '</span><div class="mx-seg" role="group">' +
        field.options.map(function (o) {
          var sw = key === 'accent_color' && ACCENT_SWATCH[o.value] ? '<span class="mx-swatch" style="background:' + ACCENT_SWATCH[o.value] + '"></span>' : '';
          return '<button type="button" data-seg-key="' + esc(key) + '" data-seg-value="' + esc(o.value) + '" class="' + (val === String(o.value) ? 'is-active' : '') + '">' + sw + esc(o.label) + '</button>';
        }).join('') + '</div></div>';
    }
    if (isSecretField(field)) {
      var configured = !!(state.secretSet && state.secretSet[key]);
      var placeholder = configured ? '已保存，留空保持原值；输入新值替换' : '未配置，粘贴 Cookie 或凭据';
      return '<div class="mx-field mx-field--inline"><label for="set-' + esc(key) + '">' + esc(field.label) + '</label>' +
        '<div class="mx-secret"><input id="set-' + esc(key) + '" type="password" autocomplete="new-password" data-bind="' + esc(key) + '" value="' + esc(val) + '" placeholder="' + esc(placeholder) + '">' +
        '<span class="mx-secret-pill' + (configured ? ' is-set' : '') + '" data-secret-state="' + esc(key) + '">' + (configured ? '已配置' : '未配置') + '</span>' +
        (configured ? '<button type="button" class="mx-btn mx-btn--tiny mx-btn--danger" data-secret-clear="' + esc(key) + '">清除</button>' : '') +
        '</div></div>';
    }
    if (field.type === 'select' && Array.isArray(field.options)) {
      return '<div class="mx-field"><label for="set-' + esc(key) + '">' + esc(field.label) + '</label><select id="set-' + esc(key) + '" data-bind="' + esc(key) + '">' +
        field.options.map(function (o) { return '<option value="' + esc(o.value) + '"' + (val === String(o.value) ? ' selected' : '') + '>' + esc(o.label) + '</option>'; }).join('') + '</select></div>';
    }
    if (field.type === 'textarea') {
      return '<div class="mx-field mx-field--full"><label for="set-' + esc(key) + '">' + esc(field.label) + '</label><textarea id="set-' + esc(key) + '" rows="4" data-bind="' + esc(key) + '">' + esc(val) + '</textarea>' +
        (field.description ? '<p class="mx-field__hint">' + esc(field.description) + '</p>' : '') + '</div>';
    }
    return '<div class="mx-field"><label for="set-' + esc(key) + '">' + esc(field.label) + '</label><input id="set-' + esc(key) + '" type="text" data-bind="' + esc(key) + '" value="' + esc(val) + '"' + (field.description ? ' title="' + esc(field.description) + '"' : '') + '></div>';
  }

  function panelById(id) { return state.panels.filter(function (p) { return p.id === id; })[0] || null; }
  function updateHash() {
    try { history.replaceState(null, '', '#' + encodeURIComponent(state.activePanel) + '/' + encodeURIComponent(state.activeGroup)); } catch (e) {}
  }

  function renderGroup(panel, group, groupIndex) {
    var kicker = '0' + (groupIndex + 1);
    var html = '<div class="mx-card"><div class="mx-card__head">' +
      '<div class="mx-card__title-wrap"><span class="mx-card__kicker">' + kicker + '</span><h2 class="mx-card__subtitle">' + esc(group.title) + '</h2></div>' +
      (group.desc ? '<p class="mx-card__hint">' + esc(group.desc) + '</p>' : '') + '</div>';

    if (group.id === 'music-auth') {
      html += '<div class="mx-qr-entry"><div><strong>音乐平台扫码登录</strong><p>网易云 / QQ 音乐 / 酷狗（概念版·正版）/ 汽水音乐直接扫码，Cookie 自动写入服务端。</p></div><button type="button" class="mx-btn mx-btn--primary" id="set-open-qr">扫码登录</button></div>';
      html += '<div class="mx-auth-status"><div class="mx-auth-status__head"><div><strong>Cookie 状态巡检</strong><p>实时检测登录态与会员状态；QQ 音乐临期自动续期。</p></div><button type="button" class="mx-btn mx-btn--tiny" id="set-auth-check-all">全部检测</button></div><div class="mx-auth-status__list" id="set-auth-list"><p class="mx-auth-status__empty">正在读取 Cookie 状态…</p></div></div>';
    }
    if (group.special === 'meting') {
      var apiUrl = state.values.metingApiUrl || '/api/v1/meting';
      html += '<div class="mx-inline-bar"><span class="mx-url-preview">接口：' + esc(apiUrl) + '</span>' +
        '<button type="button" class="mx-btn mx-btn--primary" id="set-test-meting">测试第一张歌单</button>' +
        '<span class="mx-url-preview" id="set-meting-result">尚未测试</span></div></div>';
      return html;
    }
    if (group.special === 'links') {
      var links = [
        ['首页', '/'], ['文章', state.values.articlesPageUrl || '/page/articles'], ['说说', state.values.momentsPageUrl || '/moments'],
        ['相册', state.values.galleryPageUrl || '/page/gallery'], ['视频', state.values.videosPageUrl || '/page/videos'],
        ['音乐', state.values.musicPageUrl || '/page/music'], ['豆瓣', state.values.doubanPageUrl || '/page/douban'],
        ['番剧', state.values.bangumiPageUrl || '/page/bilibili'], ['友链', state.values.friendsPageUrl || '/page/friends'],
        ['归档', state.values.archivePageUrl || '/archive'], ['关于', state.values.aboutPageUrl || '/page/about']
      ];
      html += '<div class="mx-inline-bar">' + links.map(function (x) {
        return '<a class="mx-btn" href="' + esc(x[1]) + '" target="_blank" rel="noopener">' + esc(x[0]) + ' ↗</a>';
      }).join('') + '</div></div>';
      return html;
    }
    if (group.special === 'backup') {
      html += '<div class="mx-inline-bar" style="margin-bottom:8px">' +
        '<button type="button" class="mx-btn" data-backup-action="export">导出 matrix-theme-settings.json</button>' +
        '<label class="mx-btn">导入 JSON 配置<input type="file" id="set-backup-import" accept="application/json" hidden></label>' +
        '<button type="button" class="mx-btn mx-btn--danger" data-backup-action="reset">恢复默认</button>' +
        '<button type="button" class="mx-btn mx-btn--primary" data-backup-action="save">保存设置</button>' +
        '</div><p class="mx-field__hint">导出文件自动剔除所有 Cookie 凭据；导入或恢复默认后需点击「保存设置」才会写入数据库。</p></div>';
      return html;
    }

    var regularFields = group.fields.filter(function (f) { return !LIST_DEFS[f.key] && f.key !== NAV_MENU_KEY && f.key !== LIST_MENU_KEY; });
    var listFields = group.fields.filter(function (f) { return LIST_DEFS[f.key] && f.key !== NAV_MENU_KEY && f.key !== LIST_MENU_KEY; });
    if (group.id === 'pages-list-menu') html += '<div id="set-list-menu-builder" class="mx-nav-builder"></div>';
    if (group.id === 'pages-nav') html += '<div id="set-nav-builder" class="mx-nav-builder"></div>';
    if (regularFields.length) html += '<div class="mx-grid">' + regularFields.map(controlHTML).join('') + '</div>';
    listFields.forEach(function (f) {
      var def = LIST_DEFS[f.key];
      var showLabel = group.title !== (f.label || def.title);
      html += (showLabel ? '<h3 class="mx-list__title">' + esc(f.label || def.title) + '</h3>' : '') +
        '<div class="mx-list" data-list-editor="' + esc(f.key) + '"></div>';
    });
    return html + '</div>';
  }

  function renderPanel(panelId, groupId) {
    var panel = panelById(panelId) || state.panels[0];
    if (!panel) return;
    var group = panel.groups.filter(function (g) { return g.id === groupId; })[0] ||
      panel.groups.filter(function (g) { return g.id === state.activeGroup; })[0] ||
      panel.groups[0];
    state.activePanel = panel.id;
    state.activeGroup = group.id;

    var html = '<header class="mx-panel-head"><div class="mx-panel-head__left"><h1>' + esc(panel.title) + '</h1><p>' + esc(panel.desc || '') + '</p></div>' +
      '<span class="mx-panel-status"><span class="mx-dot" id="set-dirty"></span><span id="set-saved-state">已同步</span></span></header>';

    if (panel.groups.length > 1) {
      html += '<nav class="mx-subnav" aria-label="小类导航">' + panel.groups.map(function (g) {
        return '<button type="button" class="mx-subnav__pill' + (g.id === group.id ? ' is-active' : '') + '" data-subnav="' + esc(g.id) + '"><i>' + esc(g.icon || '·') + '</i><span>' + esc(g.title) + '</span></button>';
      }).join('') + '</nav>';
    }
    html += renderGroup(panel, group, panel.groups.indexOf(group));

    var main = document.getElementById('set-main');
    main.innerHTML = html;

    if (!group.special) group.fields.forEach(function (f) {
      if (f.key === LIST_MENU_KEY) renderListMenuBuilder();
      else if (f.key === NAV_MENU_KEY) renderNavBuilder();
      else if (LIST_DEFS[f.key]) renderListEditor(f.key);
    });
    bindSectionControls();

    var qrEntryBtn = document.getElementById('set-open-qr');
    if (qrEntryBtn) qrEntryBtn.addEventListener('click', openQrModal);
    if (document.getElementById('set-auth-list')) { bindAuthStatus(); loadAuthStatus(); }
    $all('[data-subnav]', main).forEach(function (btn) {
      btn.addEventListener('click', function () { renderPanel(panel.id, btn.getAttribute('data-subnav')); });
    });
    $all('[data-backup-action]', main).forEach(function (btn) {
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

  function bindListEvents(scope) {
    $all('[data-list-add]', scope).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-list-add');
        state.lists[key] = state.lists[key] || [];
        state.lists[key].push(LIST_DEFS[key].create());
        renderListEditor(key);
        updateDirtyBadge();
      });
    });
    $all('[data-list-remove]', scope).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-list-remove');
        state.lists[key].splice(parseInt(btn.getAttribute('data-index'), 10), 1);
        renderListEditor(key);
        updateDirtyBadge();
      });
    });
    $all('[data-list-up]', scope).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-list-up');
        var idx = parseInt(btn.getAttribute('data-index'), 10);
        if (idx <= 0) return;
        var arr = state.lists[key];
        var t = arr[idx - 1]; arr[idx - 1] = arr[idx]; arr[idx] = t;
        renderListEditor(key);
        updateDirtyBadge();
      });
    });
    $all('[data-list-down]', scope).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-list-down');
        var idx = parseInt(btn.getAttribute('data-index'), 10);
        var arr = state.lists[key];
        if (idx >= arr.length - 1) return;
        var t = arr[idx + 1]; arr[idx + 1] = arr[idx]; arr[idx] = t;
        renderListEditor(key);
        updateDirtyBadge();
      });
    });
    $all('[data-list-seg]', scope).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-list-seg');
        state.lists[key][parseInt(btn.getAttribute('data-index'), 10)][btn.getAttribute('data-prop')] = btn.getAttribute('data-value');
        renderListEditor(key);
        updateDirtyBadge();
      });
    });
    $all('[data-list-input]', scope).forEach(function (input) {
      input.addEventListener(input.tagName === 'SELECT' ? 'change' : 'input', function () {
        var key = input.getAttribute('data-list-input');
        var idx = parseInt(input.getAttribute('data-index'), 10);
        var prop = input.getAttribute('data-prop');
        state.lists[key][idx][prop] = input.value;
        var itemEl = input.closest('.mx-item');
        if (itemEl && itemEl.getAttribute('data-preview-prop') === prop) {
          var wrap = itemEl.querySelector('[data-preview-wrap]');
          if (wrap) {
            var isRound = wrap.classList.contains('is-round');
            wrap.innerHTML = input.value.trim() ? '<img src="' + esc(input.value.trim()) + '" alt="">' : '<span>' + (isRound ? 'IMG' : 'PIC') + '</span>';
          }
        }
        updateDirtyBadge();
      });
    });
  }

  function bindSectionControls() {
    var main = document.getElementById('set-main');
    $all('[data-bind]', main).forEach(function (input) {
      input.addEventListener(input.tagName === 'SELECT' ? 'change' : 'input', function () {
        var bindKey = input.getAttribute('data-bind');
        state.values[bindKey] = input.value;
        if (isSecretField({ key: bindKey, type: input.type })) {
          if (input.value.trim()) delete state.clearSecrets[bindKey];
          var pill = main.querySelector('[data-secret-state="' + bindKey + '"]');
          if (pill) {
            if (input.value.trim()) { pill.textContent = '待更新'; pill.className = 'mx-secret-pill is-pending'; }
            else if (state.secretSet && state.secretSet[bindKey]) { pill.textContent = '已配置'; pill.className = 'mx-secret-pill is-set'; }
            else { pill.textContent = '未配置'; pill.className = 'mx-secret-pill'; }
          }
        }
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
        if (input) { input.value = ''; input.placeholder = '将清除已保存凭据，保存后生效'; }
        var pill = main.querySelector('[data-secret-state="' + key + '"]');
        if (pill) { pill.textContent = '将清除'; pill.className = 'mx-secret-pill is-pending'; }
        btn.remove();
        updateDirtyBadge();
      });
    });
    $all('[data-toggle]', main).forEach(function (input) {
      input.addEventListener('change', function () {
        state.values[input.getAttribute('data-toggle')] = input.checked ? '1' : '0';
        var txt = input.closest('.mx-switch') && input.closest('.mx-switch').querySelector('.mx-switch__text');
        if (txt) txt.textContent = input.checked ? '已开启' : '已关闭';
        updateDirtyBadge();
      });
    });
    $all('[data-seg-key]', main).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-seg-key');
        state.values[key] = btn.getAttribute('data-seg-value');
        $all('button', btn.parentElement).forEach(function (b) { b.classList.toggle('is-active', b === btn); });
        updateDirtyBadge();
      });
    });
    bindNavBuilderEvents(main);
    var testBtn = document.getElementById('set-test-meting');
    if (testBtn) testBtn.addEventListener('click', testMeting);
  }

  function bindNavBuilderEvents(main) {
    if (!main || main.__mxNavBound) return;
    main.__mxNavBound = true;
    main.addEventListener('input', function (event) {
      var t = event.target;
      if (!t || !t.matches) return;
      var lField = t.getAttribute('data-lmenu-field');
      if (lField) {
        var lList = state.lists[LIST_MENU_KEY] || [];
        var lItem = lList[parseInt(t.getAttribute('data-lmenu-index'), 10)];
        if (lItem) { lItem[lField] = t.value; updateListMenuPreview(); updateDirtyBadge(); }
        return;
      }
      var field = t.getAttribute('data-nav-field');
      var childField = t.getAttribute('data-nav-child-field');
      if (!field && !childField) return;
      var list = state.lists[NAV_MENU_KEY] || [];
      var item = list[parseInt(t.getAttribute('data-nav-index'), 10)];
      if (!item) return;
      if (field) item[field] = t.value;
      else {
        var ci = parseInt(t.getAttribute('data-nav-child-index'), 10);
        item.children = Array.isArray(item.children) ? item.children : [];
        if (!item.children[ci]) item.children[ci] = { label: '', href: '' };
        item.children[ci][childField] = t.value;
      }
      updateNavPreview();
      updateDirtyBadge();
    });
    main.addEventListener('change', function (event) {
      var t = event.target;
      if (!t || !t.matches) return;
      var lField = t.getAttribute('data-lmenu-field');
      if (lField === 'mode') {
        var lList = state.lists[LIST_MENU_KEY] || [];
        var lItem = lList[parseInt(t.getAttribute('data-lmenu-index'), 10)];
        if (lItem) { lItem.mode = t.value; updateListMenuPreview(); updateDirtyBadge(); }
      }
    });
    main.addEventListener('click', function (event) {
      var target = event.target && event.target.closest ? event.target.closest('button') : null;
      if (!target) return;
      function intAttr(n) { return parseInt(target.getAttribute(n), 10); }
      // 列表菜单按钮事件
      var lList = state.lists[LIST_MENU_KEY] || [];
      function rerenderL() { renderListMenuBuilder(); updateDirtyBadge(); }
      if (target.hasAttribute('data-lmenu-add')) { lList.push({ label: '新模板', href: '/page/', mode: 'template' }); state.lists[LIST_MENU_KEY] = lList; rerenderL(); return; }
      if (target.hasAttribute('data-lmenu-reset')) { state.lists[LIST_MENU_KEY] = defaultListMenu(); rerenderL(); return; }
      var lIdx = intAttr('data-lmenu-remove');
      if (!isNaN(lIdx)) { lList.splice(lIdx, 1); rerenderL(); return; }
      lIdx = intAttr('data-lmenu-up');
      if (!isNaN(lIdx) && lIdx > 0) { var la = lList[lIdx - 1]; lList[lIdx - 1] = lList[lIdx]; lList[lIdx] = la; rerenderL(); return; }
      lIdx = intAttr('data-lmenu-down');
      if (!isNaN(lIdx) && lIdx < lList.length - 1) { var lb = lList[lIdx + 1]; lList[lIdx + 1] = lList[lIdx]; lList[lIdx] = lb; rerenderL(); return; }

      var list = state.lists[NAV_MENU_KEY] || [];
      function rerender() { renderNavBuilder(); updateDirtyBadge(); }
      if (target.hasAttribute('data-nav-add')) { list.push({ label: '新菜单', href: '/', children: [] }); state.lists[NAV_MENU_KEY] = list; rerender(); return; }
      if (target.hasAttribute('data-nav-reset')) { state.lists[NAV_MENU_KEY] = defaultNavMenu(); rerender(); return; }
      var idx = intAttr('data-nav-remove');
      if (!isNaN(idx)) { list.splice(idx, 1); rerender(); return; }
      idx = intAttr('data-nav-up');
      if (!isNaN(idx) && idx > 0) { var a = list[idx - 1]; list[idx - 1] = list[idx]; list[idx] = a; rerender(); return; }
      idx = intAttr('data-nav-down');
      if (!isNaN(idx) && idx < list.length - 1) { var b = list[idx + 1]; list[idx + 1] = list[idx]; list[idx] = b; rerender(); return; }
      idx = intAttr('data-nav-child-add');
      if (!isNaN(idx) && list[idx]) { list[idx].children = list[idx].children || []; list[idx].children.push({ label: '子菜单', href: '/' }); rerender(); return; }
      idx = intAttr('data-nav-child-remove');
      if (!isNaN(idx) && list[idx] && list[idx].children) { list[idx].children.splice(intAttr('data-nav-child-index'), 1); rerender(); return; }
      idx = intAttr('data-nav-child-up');
      if (!isNaN(idx) && list[idx] && list[idx].children) {
        var ci1 = intAttr('data-nav-child-index');
        if (ci1 > 0) { var c1 = list[idx].children[ci1 - 1]; list[idx].children[ci1 - 1] = list[idx].children[ci1]; list[idx].children[ci1] = c1; rerender(); }
        return;
      }
      idx = intAttr('data-nav-child-down');
      if (!isNaN(idx) && list[idx] && list[idx].children) {
        var ci2 = intAttr('data-nav-child-index');
        if (ci2 < list[idx].children.length - 1) { var c2 = list[idx].children[ci2 + 1]; list[idx].children[ci2 + 1] = list[idx].children[ci2]; list[idx].children[ci2] = c2; rerender(); }
      }
    });
  }

  async function testMeting() {
    var out = document.getElementById('set-meting-result');
    var first = (state.lists.metingPlaylists || [])[0];
    var apiUrl = String(state.values.metingApiUrl || '').trim() || '/api/v1/meting';
    if (!first || !first.id) { if (out) out.textContent = '请先添加一张带 ID 的歌单'; return; }
    if (out) out.textContent = '请求中…';
    var server = first.server || state.values.metingServer || 'netease';
    var type = first.type === 'album' ? 'album' : 'playlist';
    var url = apiUrl + (apiUrl.indexOf('?') >= 0 ? '&' : '?') + 'server=' + encodeURIComponent(server) + '&type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(first.id);
    try {
      var res = await fetch(url, { credentials: 'omit' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var data = await res.json();
      var rows = Array.isArray(data) ? data : Array.isArray(data && data.data) ? data.data : [];
      if (out) out.textContent = rows.length ? ('正常 · ' + rows.length + ' 首（首曲：' + (rows[0].name || rows[0].title || '未命名') + '）') : '返回空列表';
    } catch (err) {
      if (out) out.textContent = '失败：' + (err && err.message ? err.message : '未知错误');
    }
  }

  /* ---------------- 4 平台扫码登录与 Cookie 状态维护 ---------------- */
  var QR_PLATFORMS = {
    netease: { label: '网易云', key: 'musicCookieNetease', instruction: '请使用网易云音乐 App 扫码', waiting: '等待扫码…', scanHint: '已扫码，请在手机确认', hint: '凭证仅保存于服务端，用于曲目与歌词解析。' },
    tencent: { label: 'QQ 音乐', key: 'musicCookieTencent', instruction: '请使用 QQ 音乐 App 扫码', waiting: '等待扫码…', scanHint: '已扫码，请在 App 上确认', hint: '支持临期自动续期，登录成功后自动写入服务端。' },
    kugou: { label: '酷狗', key: 'musicCookieKugou', instruction: '请使用酷狗音乐 App 扫码', waiting: '等待扫码…', scanHint: '已扫码，请在 App 上确认', hint: '概念版与正版 token 互不通用，可切换后分别扫码。' },
    qishui: { label: '汽水', key: 'musicCookieQishui', instruction: '请使用已登录的汽水音乐 App 扫码', waiting: '等待扫码…', scanHint: '已扫码，请在 App 上确认', hint: '若触发安全验证，弹窗内将自动展开验证窗口。' }
  };
  var qrState = { platform: 'netease', kugouEdition: 'lite', key: '', timer: null, runId: 0, phase: 'waiting', busy: false, verifySubmitted: false };
  function qrEl(id) { return document.getElementById(id); }
  function qrSetDot(p, st) {
    var tab = document.querySelector('.mx-qr-tab[data-qr-platform="' + p + '"]');
    var dot = tab && tab.querySelector('.mx-qr-dot');
    if (dot) dot.className = 'mx-qr-dot' + (st ? ' ' + st : '');
  }
  function qrSetStatus(text, kind) {
    var el = qrEl('set-qr-status');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'mx-qr-status' + (kind ? ' ' + kind : '');
  }
  function qrPreferMsg(m, fb) { var t = String(m || '').trim(); return /[\u4e00-\u9fa5]/.test(t) ? t : fb; }
  function qrShowPlaceholder(text) {
    var img = qrEl('set-qr-image'), ov = qrEl('set-qr-overlay'), ph = qrEl('set-qr-placeholder');
    if (!img || !ov || !ph) return;
    img.hidden = true; ov.hidden = true; ph.hidden = false;
    ph.querySelector('span:last-child').textContent = text || '正在生成二维码…';
  }
  function qrShowImage(src) {
    var img = qrEl('set-qr-image'), ov = qrEl('set-qr-overlay'), ph = qrEl('set-qr-placeholder');
    if (!img || !ov || !ph) return;
    ph.hidden = true; ov.hidden = true; img.src = src; img.hidden = false;
  }
  function qrShowOverlay(text, expired) {
    var img = qrEl('set-qr-image'), ov = qrEl('set-qr-overlay'), ph = qrEl('set-qr-placeholder');
    if (!img || !ov || !ph) return;
    ph.hidden = true; img.hidden = true; ov.hidden = false;
    ov.className = 'mx-qr-overlay' + (expired ? ' expired' : '');
    ov.textContent = text;
  }
  function qrStopPolling() { clearInterval(qrState.timer); qrState.timer = null; }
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
  function qrRenderChrome() {
    var ed = qrEl('set-qr-edition');
    var meta = QR_PLATFORMS[qrState.platform];
    if (ed) {
      ed.hidden = qrState.platform !== 'kugou';
      $all('[data-qr-edition]', ed).forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-qr-edition') === qrState.kugouEdition); });
    }
    var inst = qrEl('set-qr-instruction'), hint = qrEl('set-qr-hint');
    if (inst) inst.textContent = meta.instruction;
    if (hint) hint.textContent = meta.hint;
    $all('.mx-qr-tab').forEach(function (tab) {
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
    toast(meta.label + ' Cookie 已写入服务端');
    state.secretSet[meta.key] = true;
    qrCloseModal();
    renderPanel(state.activePanel, state.activeGroup);
    if (document.getElementById('set-auth-list')) refreshAuthStatus(platform);
  }
  async function qrPoll() {
    var runId = qrState.runId, platform = qrState.platform;
    if (!qrState.key || qrState.busy) return;
    qrState.busy = true;
    var res;
    try { res = await api('/api/v1/admin/meting/qr/check', { method: 'POST', body: JSON.stringify({ platform: platform, key: qrState.key }) }); }
    catch (err) { res = { error: err && err.message ? err.message : '状态查询失败' }; }
    finally { qrState.busy = false; }
    if (runId !== qrState.runId || platform !== qrState.platform) return;
    if (res && res.error) { qrStopPolling(); qrSetDot(platform, 'err'); qrSetStatus(res.error, 'error'); qrShowOverlay('查询失败', true); return; }
    var meta = QR_PLATFORMS[platform], status = String((res && res.status) || '').toLowerCase();
    if (status === 'confirmed') { qrCloseVerify(); await qrFinishLogin(platform); return; }
    if (status === 'second_verify') {
      qrState.phase = 'scanned'; qrSetDot(platform, 'busy');
      qrSetStatus(qrState.verifySubmitted ? '验证中…' : '请在下方完成安全验证');
      var box = qrEl('set-qr-verify'); if (box && box.hidden) qrOpenVerify(qrState.key);
      return;
    }
    if (status === 'expired' || status === 'error') {
      qrStopPolling(); qrSetDot(platform, 'err');
      qrSetStatus(qrPreferMsg(res.message, status === 'expired' ? '二维码已过期，请刷新' : '扫码异常'), 'error');
      qrShowOverlay(status === 'expired' ? '二维码已过期' : '扫码失败', true);
      return;
    }
    if (status === 'scanned') { qrState.phase = 'scanned'; qrSetDot(platform, 'busy'); qrSetStatus(qrPreferMsg(res.message, meta.scanHint)); return; }
    if (qrState.phase !== 'scanned') qrSetStatus(qrPreferMsg(res.message, meta.waiting));
  }
  async function qrStart() {
    var runId = ++qrState.runId, platform = qrState.platform, meta = QR_PLATFORMS[platform];
    qrStopPolling(); qrState.verifySubmitted = false; qrCloseVerify();
    qrState.key = ''; qrState.phase = 'waiting'; qrState.busy = false;
    qrRenderChrome(); qrSetDot(platform, 'busy'); qrShowPlaceholder('正在生成二维码…'); qrSetStatus('初始化中…');
    var payload = { platform: platform };
    if (platform === 'kugou') payload.kugouPlatform = qrState.kugouEdition;
    var data;
    try { data = await api('/api/v1/admin/meting/qr/create', { method: 'POST', body: JSON.stringify(payload) }); }
    catch (err) {
      if (runId !== qrState.runId) return;
      qrSetDot(platform, 'err'); qrShowOverlay('二维码生成失败', true);
      qrSetStatus(err && err.message ? err.message : '生成失败', 'error');
      return;
    }
    if (runId !== qrState.runId || platform !== qrState.platform) return;
    var image = data && (data.qrimg || (data.qrurl ? 'https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=' + encodeURIComponent(data.qrurl) : ''));
    var key = data && (data.key || data.token || data.qrsig || '');
    if (!key || !image) { qrSetDot(platform, 'err'); qrShowOverlay('生成失败', true); qrSetStatus('未返回二维码', 'error'); return; }
    qrState.key = key; qrShowImage(image); qrSetStatus(qrPreferMsg(data.message, meta.waiting));
    qrState.timer = setInterval(qrPoll, platform === 'qishui' ? 3000 : 2000);
    await qrPoll();
  }
  function openQrModal() { var m = qrEl('set-qr-modal'); if (m) { m.hidden = false; qrStart(); } }
  function qrCloseModal() { qrState.runId += 1; qrStopPolling(); qrCloseVerify(); var m = qrEl('set-qr-modal'); if (m) m.hidden = true; }

  var AUTH_LABELS = { valid: '有效', invalid: '失效', error: '异常', pending: '待检', unconfigured: '未配置' };
  function renderAuthStatus(data) {
    var list = document.getElementById('set-auth-list');
    if (!list) return;
    var platforms = (data && data.platforms) || {};
    list.innerHTML = ['netease', 'tencent', 'kugou', 'qishui'].map(function (p) {
      var meta = QR_PLATFORMS[p], st = platforms[p] || {}, status = String(st.status || 'unconfigured');
      var cls = status === 'valid' ? 'is-valid' : status === 'invalid' ? 'is-invalid' : status === 'error' ? 'is-error' : '';
      var user = st.userInfo || {};
      var sub = user.nickname ? (user.nickname + (Number(user.vipType) >= 2 ? '·SVIP' : Number(user.vipType) === 1 ? '·VIP' : '')) : (st.message || '');
      return '<div class="mx-auth-row"><div class="mx-auth-row__main"><span class="mx-auth-row__name">' + esc(meta.label) + '</span>' +
        '<span class="mx-auth-badge ' + cls + '">' + esc(AUTH_LABELS[status] || status) + '</span>' +
        (sub ? '<span class="mx-auth-row__sub" title="' + esc(sub) + '">' + esc(sub) + '</span>' : '') +
        '</div><div class="mx-auth-row__ops">' +
        '<button type="button" class="mx-btn mx-btn--tiny mx-btn--ghost" data-auth-refresh="' + p + '">检</button>' +
        '<button type="button" class="mx-btn mx-btn--tiny" data-auth-scan="' + p + '">' + (st.configured ? '重扫' : '扫码') + '</button>' +
        '</div></div>';
    }).join('');
  }
  async function loadAuthStatus() {
    var list = document.getElementById('set-auth-list');
    if (!list) return;
    try { renderAuthStatus(await api('/api/v1/admin/meting/qr/status')); }
    catch (err) { list.innerHTML = '<p class="mx-auth-status__empty">读取失败：' + esc(err && err.message ? err.message : '未知错误') + '</p>'; }
  }
  async function refreshAuthStatus(platform) {
    var allBtn = document.getElementById('set-auth-check-all');
    if (allBtn && !platform) { allBtn.disabled = true; allBtn.textContent = '检测中…'; }
    try {
      var data = await api('/api/v1/admin/meting/qr/refresh', { method: 'POST', body: JSON.stringify(platform ? { platform: platform } : {}) });
      renderAuthStatus(data);
      if (platform) toast(QR_PLATFORMS[platform].label + ' 状态已更新');
    } catch (err) {
      toast(err && err.message ? err.message : '检测失败', true);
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
    list.addEventListener('click', function (ev) {
      var r = ev.target.closest('[data-auth-refresh]');
      if (r) { refreshAuthStatus(r.getAttribute('data-auth-refresh')); return; }
      var s = ev.target.closest('[data-auth-scan]');
      if (s && QR_PLATFORMS[s.getAttribute('data-auth-scan')]) { qrState.platform = s.getAttribute('data-auth-scan'); openQrModal(); }
    });
  }
  function initQrUi() {
    var modal = qrEl('set-qr-modal');
    if (!modal) return;
    $all('[data-qr-close]', modal).forEach(function (el) { el.addEventListener('click', qrCloseModal); });
    var rf = qrEl('set-qr-refresh'); if (rf) rf.addEventListener('click', qrStart);
    var vc = qrEl('set-qr-verify-close'); if (vc) vc.addEventListener('click', qrCloseVerify);
    $all('.mx-qr-tab', modal).forEach(function (tab) {
      tab.addEventListener('click', function () {
        var p = tab.getAttribute('data-qr-platform');
        if (QR_PLATFORMS[p] && p !== qrState.platform) { qrState.platform = p; qrStart(); }
      });
    });
    $all('[data-qr-edition]', modal).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var ed = btn.getAttribute('data-qr-edition');
        if (ed !== qrState.kugouEdition) { qrState.kugouEdition = ed; if (qrState.platform === 'kugou') qrStart(); else qrRenderChrome(); }
      });
    });
    window.addEventListener('message', function (ev) {
      var frame = qrEl('set-qr-verify-frame');
      if (ev.data && ev.data.type === 'qishui-second-verify-complete' && frame && ev.source === frame.contentWindow) {
        qrState.verifySubmitted = true; qrSetStatus('验证已提交，确认中…'); qrPoll();
      }
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !modal.hidden) qrCloseModal(); });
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
      return '<p class="mx-set-nav__section">' + esc(s.name) + '</p>' + s.panels.map(function (p) {
        return '<button type="button" class="mx-set-nav__item' + (p.id === state.activePanel ? ' is-active' : '') + '" data-panel-nav="' + esc(p.id) + '"><i>' + esc(p.icon || '·') + '</i><span>' + esc(p.title) + '</span></button>';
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
      state.values[f.key] = String(v);
    });
    state.schema.forEach(function (f) {
      if (f.key === LIST_MENU_KEY) state.lists[f.key] = normalizeListMenu(state.values[f.key]);
      else if (f.key === NAV_MENU_KEY) state.lists[f.key] = normalizeNavMenu(state.values[f.key]);
      else if (LIST_DEFS[f.key]) state.lists[f.key] = normalizeList(f.key, state.values[f.key]);
    });
    state.savedSnapshot = JSON.stringify(readValuesFromState());
  }

  async function save() {
    var btn = document.getElementById('set-save');
    if (btn) btn.disabled = true;
    try {
      var res = await api(API_BASE, { method: 'PUT', body: JSON.stringify(readValuesFromState()) });
      if (res && res.secretSet) state.secretSet = res.secretSet;
      state.clearSecrets = {};
      state.schema.forEach(function (f) { if (isSecretField(f)) state.values[f.key] = ''; });
      state.savedSnapshot = JSON.stringify(readValuesFromState());
      renderPanel(state.activePanel, state.activeGroup);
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
    a.download = 'matrix-theme-settings.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function importConfig(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        fillStateFromValues(JSON.parse(String(reader.result || '{}')));
        renderPanel(state.activePanel || state.panels[0].id, state.activeGroup);
        toast('已导入配置，请点击保存生效');
      } catch (e) { toast('配置文件不是有效的 JSON', true); }
    };
    reader.readAsText(file);
  }

  function resetDefaults() {
    if (!confirm('确定将所有 Matrix 主题设置恢复为默认值？需点击「保存设置」才写入。')) return;
    var values = {};
    state.schema.forEach(function (f) { values[f.key] = f.default !== undefined ? f.default : ''; });
    fillStateFromValues(values);
    renderPanel(state.activePanel || state.panels[0].id, state.activeGroup);
    toast('已恢复默认值，请点击保存生效');
  }

  function bindGlobal() {
    initQrUi();
    var themeBtn = document.getElementById('set-theme-toggle');
    if (themeBtn) themeBtn.addEventListener('click', function () {
      var next = document.documentElement.getAttribute('data-mx-theme') === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-mx-theme', next);
      try { localStorage.setItem('matrix-theme', next); } catch (e) {}
    });
    document.getElementById('set-save').addEventListener('click', save);
    document.getElementById('set-export').addEventListener('click', exportConfig);
    document.getElementById('set-import').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (file) importConfig(file);
      e.target.value = '';
    });
    document.getElementById('set-reset').addEventListener('click', resetDefaults);
    document.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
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
      var verEl = document.getElementById('set-version');
      if (verEl) verEl.textContent = state.panels.length + ' 大类 · ' + subCount + ' 小类 · ' + state.schema.length + ' 项';
      fillStateFromValues(r.values || {}, r.secretSet || {});
      if (!state.panels.length) {
        document.getElementById('set-main').innerHTML = '<div class="mx-loading">该主题没有可配置的选项</div>';
        return;
      }
      var startPanel = state.panels[0], startGroup = startPanel.groups[0];
      try {
        var parts = decodeURIComponent((location.hash || '').replace(/^#/, '')).split('/');
        var hp = panelById(parts[0]);
        if (hp) {
          startPanel = hp;
          var hg = hp.groups.filter(function (g) { return g.id === parts[1]; })[0];
          if (hg) startGroup = hg;
        }
      } catch (e) {}
      renderPanel(startPanel.id, startGroup.id);
    } catch (err) {
      document.getElementById('set-main').innerHTML = '<div class="mx-loading">读取主题设置失败：' + esc(err.message || '未知错误') + '</div>';
    }
  }

  init();
})();
