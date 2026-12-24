/**
 * ═══════════════════════════════════════════════════════════════
 *  lill 主题引擎 + 运行时（Typecho 式：主题 = 模板文件夹）
 * ═══════════════════════════════════════════════════════════════
 *  主题作者只写 HTML + 模板标签，不需要写任何 JS 适配器。
 *
 *  标签语法
 *    {$post.title}                 输出变量（自动 HTML 转义）
 *    {$post.html_content|raw}      输出原始 HTML
 *    {$post.published_at|date}     过滤器
 *    {if $post.sticky}…{elseif}…{else}…{/if}
 *    {loop $posts as $post}…{/loop}
 *    {loop $tags as $i => $tag}…{/loop}
 *    {include header}              引入同目录片段（共享作用域）
 *    {* 注释 *}
 *
 *  过滤器
 *    raw escape e date default truncate upper lower length count
 *    json nl2br urlencode strip number
 * ═══════════════════════════════════════════════════════════════
 */
(function () {
  'use strict';

  /* ══════════════════ 一、模板引擎 ══════════════════ */

  function esc(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function Safe(v) { this.v = String(v === null || v === undefined ? '' : v); }
  Safe.prototype.toString = function () { return this.v; };

  function fmtDate(v, fmt) {
    if (!v) return '';
    var s = String(v).replace(' ', 'T');
    if (!/[Zz]|[+-]\d\d:?\d\d$/.test(s)) s += 'Z';
    var d = new Date(s);
    if (isNaN(d.getTime())) return String(v);
    var pad = function (n) { return n < 10 ? '0' + n : '' + n; };
    var m = { Y: d.getFullYear(), m: pad(d.getMonth() + 1), d: pad(d.getDate()), H: pad(d.getHours()), i: pad(d.getMinutes()), s: pad(d.getSeconds()) };
    if (!fmt || fmt === 'date') return m.Y + '-' + m.m + '-' + m.d;
    return String(fmt).replace(/[YmdHis]/g, function (k) { return m[k]; });
  }

  var FILTERS = {
    raw: function (v) { return new Safe(v); },
    safe: function (v) { return new Safe(v); },
    escape: esc,
    e: esc,
    date: fmtDate,
    'default': function (v, d) { return (v === undefined || v === null || v === '') ? d : v; },
    truncate: function (v, n, suffix) {
      var s = String(v === null || v === undefined ? '' : v).replace(/<[^>]*>/g, '').trim();
      n = parseInt(n) || 100;
      return s.length > n ? s.slice(0, n) + (suffix === undefined ? '…' : suffix) : s;
    },
    upper: function (v) { return String(v == null ? '' : v).toUpperCase(); },
    lower: function (v) { return String(v == null ? '' : v).toLowerCase(); },
    length: function (v) { return (v && v.length) ? v.length : 0; },
    count: function (v) { return (v && v.length) ? v.length : 0; },
    json: function (v) { return JSON.stringify(v === undefined ? null : v); },
    nl2br: function (v) { return new Safe(esc(v).replace(/\n/g, '<br>')); },
    urlencode: function (v) { return encodeURIComponent(v == null ? '' : v); },
    strip: function (v) { return String(v == null ? '' : v).replace(/<[^>]*>/g, ''); },
    number: function (v) { return parseInt(v) || 0; }
  };

  /* ── 1.1 解析：源码 → AST ── */
  function parse(src) {
    var root = { t: 'root', c: [] };
    var stack = [root];
    var i = 0, text = '';
    function cur() { return stack[stack.length - 1]; }
    function flush() { if (text) { cur().c.push({ t: 'text', v: text }); text = ''; } }

    while (i < src.length) {
      var ch = src.charAt(i);
      if (ch !== '{') { text += ch; i++; continue; }

      if (src.substr(i, 2) === '{*') {                       // 注释
        var ce = src.indexOf('*}', i + 2);
        if (ce < 0) { text += src.slice(i); break; }
        i = ce + 2; continue;
      }

      var e = src.indexOf('}', i + 1);
      if (e < 0) { text += src.slice(i); break; }
      var tag = src.slice(i + 1, e).trim();
      var ok = true;

      if (tag.charAt(0) === '$') {
        flush(); cur().c.push({ t: 'out', e: tag });

      } else if (/^if\s/.test(tag)) {
        flush();
        var nIf = { t: 'if', b: [{ cond: tag.slice(3).trim(), c: [] }], e: null };
        cur().c.push(nIf);
        // 压入「条件帧」：c 指向当前分支的正文数组，ifn 指回 if 节点
        stack.push({ c: nIf.b[0].c, ifn: nIf });

      } else if (/^else\s?if\s/.test(tag)) {
        var frIf = stack[stack.length - 1];
        if (stack.length < 2 || !frIf.ifn || frIf.ifn.e) { ok = false; }
        else {
          flush();
          var brIf = { cond: tag.replace(/^else\s?if\s+/, '').trim(), c: [] };
          frIf.ifn.b.push(brIf); frIf.c = brIf.c;
        }

      } else if (tag === 'else') {
        var feIf = stack[stack.length - 1];
        if (stack.length < 2 || !feIf.ifn || feIf.ifn.e) { ok = false; }
        else { flush(); feIf.ifn.e = []; feIf.c = feIf.ifn.e; }

      } else if (tag === '/if') {
        if (stack.length < 2 || !stack[stack.length - 1].ifn) { ok = false; } else { flush(); stack.pop(); }

      } else if (/^loop\s/.test(tag)) {
        var m = tag.slice(5).trim().match(/^(.+?)\s+as\s+(\$[\w$]+)\s*(?:=>\s*(\$[\w$]+))?$/);
        if (!m) { ok = false; }
        else {
          flush();
          var nLoop = { t: 'loop', e: m[1].trim(), val: m[2], key: m[3] || null, c: [] };
          cur().c.push(nLoop); stack.push(nLoop);
        }

      } else if (tag === '/loop') {
        if (stack.length < 2) { ok = false; } else { flush(); stack.pop(); }

      } else if (/^include\s/.test(tag)) {
        flush();
        cur().c.push({ t: 'inc', name: tag.slice(8).trim().replace(/^['"]|['"]$/g, '') });

      } else { ok = false; }

      if (ok) { i = e + 1; continue; }
      text += '{'; i++;   // 不是模板标签（例如 CSS 的 .a{color:red}）→ 当作文本
    }
    flush();
    return root;
  }

  /* ── 1.2 include 展开：把片段内联进 AST（天然共享作用域） ── */
  function expand(nodes, partials) {
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.t === 'inc') {
        var src = partials[n.name];
        if (src !== undefined) {
          var sub = expand(parse(src).c, partials);
          for (var j = 0; j < sub.length; j++) out.push(sub[j]);
        }
        continue;
      }
      if (n.t === 'if') {
        out.push({
          t: 'if',
          b: n.b.map(function (br) { return { cond: br.cond, c: expand(br.c, partials) }; }),
          e: n.e ? expand(n.e, partials) : null
        });
        continue;
      }
      if (n.t === 'loop') { out.push({ t: 'loop', e: n.e, val: n.val, key: n.key, c: expand(n.c, partials) }); continue; }
      out.push(n);
    }
    return out;
  }

  /* ── 1.3 收集模板引用到的片段名 ── */
  function collectIncludes(nodes, acc) {
    nodes.forEach(function (n) {
      if (n.t === 'inc') acc.push(n.name);
      else if (n.t === 'if') {
        collectIncludes(n.b.reduce(function (a, b) { return a.concat(b.c); }, []), acc);
        if (n.e) collectIncludes(n.e, acc);
      } else if (n.t === 'loop') collectIncludes(n.c, acc);
    });
    return acc;
  }

  /* ── 1.4 表达式 ── */
  function exprOf(s) {
    return String(s)
      .replace(/\s+and\s+/g, ' && ')
      .replace(/\s+or\s+/g, ' || ')
      .replace(/^\s*not\s+/, '!');
  }
  // 取值加保护：任意一层为 undefined 也不会中断整页渲染
  function guard(s) { return '__g(function(){return (' + exprOf(s) + ');})'; }

  function splitTop(s, sep) {
    var parts = [], depth = 0, q = null, cur = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (q) { cur += c; if (c === q) q = null; continue; }
      if (c === '"' || c === "'") { q = c; cur += c; continue; }
      if (c === '(' || c === '[') { depth++; cur += c; continue; }
      if (c === ')' || c === ']') { depth--; cur += c; continue; }
      if (c === sep && depth === 0) { parts.push(cur); cur = ''; continue; }
      cur += c;
    }
    parts.push(cur);
    return parts;
  }

  function outputExpr(raw) {
    var parts = splitTop(raw, '|').map(function (p) { return p.trim(); });
    var v = guard(parts.shift());
    parts.forEach(function (p) {
      var m = p.match(/^([A-Za-z_]\w*)\s*(?::([\s\S]*))?$/);
      if (!m) return;
      var name = m[1], args = m[2];
      if (args === undefined || args === '') {
        v = '__f[' + JSON.stringify(name) + '](' + v + ')';
      } else {
        var list = splitTop(args, ':').map(function (a) { return guard(a); });
        v = '__f[' + JSON.stringify(name) + '](' + v + ',' + list.join(',') + ')';
      }
    });
    return v;
  }

  var seq = 0;
  function gen(nodes) {
    var s = '';
    nodes.forEach(function (n) {
      if (n.t === 'text') { s += '__h.push(' + JSON.stringify(n.v) + ');'; return; }
      if (n.t === 'out') { s += '__h.push(__o(' + outputExpr(n.e) + '));'; return; }
      if (n.t === 'if') {
        n.b.forEach(function (br, i) { s += (i === 0 ? 'if(' : 'else if(') + guard(br.cond) + '){' + gen(br.c) + '}'; });
        if (n.e) s += 'else{' + gen(n.e) + '}';
        return;
      }
      if (n.t === 'loop') {
        var id = ++seq;
        var arr = '__a' + id, idx = '__i' + id, key = '__k' + id, item = '__v' + id;
        s += 'var ' + arr + '=__iter(' + guard(n.e) + ');';
        s += 'for(var ' + idx + '=0;' + idx + '<' + arr + '.length;' + idx + '++){';
        s += 'var ' + key + '=' + arr + '[' + idx + '][0],' + item + '=' + arr + '[' + idx + '][1];';
        s += n.val + '=' + item + ';';
        if (n.key) s += n.key + '=' + key + ';';
        s += gen(n.c) + '}';
        return;
      }
    });
    return s;
  }

  function compile(nodes) {
    var src = 'with(__s){' + gen(nodes) + '}';
    try {
      return new Function('__s', '__h', '__o', '__g', '__f', '__iter', src);
    } catch (err) {
      throw new Error('模板语法错误：' + err.message);
    }
  }

  function iter(v) {
    if (!v) return [];
    if (Array.isArray(v)) return v.map(function (x, i) { return [i, x]; });
    if (typeof v === 'object') return Object.keys(v).map(function (k) { return [k, v[k]]; });
    return [];
  }

  // 只有 $ 开头的名字进入 with 作用域（模板变量），避免遮蔽引擎内部的 __h/__g 等
  function makeScope(obj) {
    var target = obj || {};
    return new Proxy(target, {
      has: function (t, k) { return typeof k === 'string' && k.charCodeAt(0) === 36; },
      get: function (t, k) {
        if (t[k] !== undefined) return t[k];
        return (typeof k === 'string' && k.charAt(0) === '$') ? t[k.slice(1)] : undefined;
      }
    });
  }

  var compiledCache = new Map();
  var Engine = {
    esc: esc,
    fmtDate: fmtDate,
    filters: FILTERS,
    parse: parse,
    collectIncludes: collectIncludes,
    render: function (source, partials, scope) {
      partials = partials || {};
      var cacheKey = source + '\0' + Object.keys(partials).sort().map(function (k) { return k + '\0' + partials[k]; }).join('\0');
      var fn = compiledCache.get(cacheKey);
      if (!fn) {
        fn = compile(expand(parse(source).c, partials));
        if (compiledCache.size > 32) compiledCache.clear();
        compiledCache.set(cacheKey, fn);
      }
      var out = [];
      fn(makeScope(scope || {}), out,
        function (v) { return (v instanceof Safe) ? v.v : esc(v); },
        function (f) { try { return f(); } catch (e) { return undefined; } },
        FILTERS, iter);
      return out.join('');
    }
  };

  window.LillEngine = Engine;

  /* ══════════════════ 二、运行时 ══════════════════ */

  var app = document.getElementById('lill-app');
  if (!app) return;

  var API = window.lillAPI;

  // SSR 整页模式：服务端已输出主题 HTML，这里只接管客户端交互，不再请求模板或 bootstrap。
  if (window.__LILL_SSR__ && window.__LILL_SSR__.scope && typeof window.__LILL_SSR__.scope === 'object') {
    window.__LILL_SCOPE__ = window.__LILL_SSR__.scope;
    try { if (localStorage.getItem('lill_dark') === '1') document.documentElement.classList.add('lill-dark'); } catch (e) {}
    window.lillEnhance = function () {
      window.__LILL_SCOPE__ = (window.__LILL_SSR__ && window.__LILL_SSR__.scope) || window.__LILL_SCOPE__ || {};
      enhance();
    };
    enhance();
    return;
  }

  // 搜索防抖：输入停止 300ms 后才触发搜索
  var searchDebounceTimer = null;
  function debounceSearch(callback, delay) {
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(callback, delay || 300);
  }
  var pageType = app.getAttribute('data-page') || 'index';
  var htmlMatch = location.pathname.match(/^\/(?:index\.php\/)?([\w-]+)\.html$/i);
  var routePath = htmlMatch ? location.pathname : location.pathname.replace(/^\/index\.php(?=\/|$)/i, '').replace(/\.html$/i, '');
  /* 后端按 path 反解永久链接（线上是 /archives/{slug}.html），.html 是链接的一部分；
     routePath 为了解析 slug 去掉了 .html，不能再拿它当 path 发给 bootstrap，否则 404。 */
  var bootstrapPath = location.pathname.replace(/^\/index\.php(?=\/|$)/i, '');
  if (htmlMatch) pageType = 'page';
  var segs = routePath.split('/').filter(Boolean);
  var slugRaw = htmlMatch ? htmlMatch[1] : pageType === 'page' && segs.length === 1 ? segs[0]
    : (pageType === 'post' || pageType === 'page' || pageType === 'category' || pageType === 'tag') ? (segs[1] || '') : '';
  // 中文等非 ASCII 别名在 pathname 中是百分号编码，先解码再交给 API（API 层会重新编码）
  var slug = slugRaw;
  if (slug) { try { slug = decodeURIComponent(slug); } catch (e) { slug = slugRaw; } }
  var qs = new URLSearchParams(location.search);
  var pageNum = parseInt(qs.get('page')) || 1;
  var keyword = qs.get('q') || '';
  if (!keyword) {
    var legacySearchPath = routePath.match(/^\/search\/(.+?)\/?$/);
    if (legacySearchPath) {
      try { keyword = decodeURIComponent(legacySearchPath[1]); } catch (e) { keyword = legacySearchPath[1]; }
    }
  }
  var month = qs.get('month') || '';

  function setLoading() {
    app.innerHTML = '<div class="lill-loading"><span class="lill-spinner"></span></div>';
  }
  function fail(msg) {
    app.innerHTML = '<div class="lill-error"><h2>页面加载失败</h2><p>' + esc(msg) + '</p><p><a href="/">返回首页</a></p></div>';
  }
  function assetUrl(themeId, file) {
    return '/themes/' + encodeURIComponent(themeId) + '/' + file;
  }
  var textCache = Object.create(null);
  function fetchText(url) {
    if (textCache[url]) return textCache[url];
    textCache[url] = fetch(url, { cache: 'no-cache' }).then(function (r) {
      return r.ok ? r.text() : null;
    }).catch(function () { return null; });
    return textCache[url];
  }

  // 递归加载模板 + 它引用到的所有片段
  function loadTemplate(themeId, name, partials, seen, version) {
    return fetchText(assetUrl(themeId, name + '.html') + '?v=' + encodeURIComponent(version || '1')).then(function (src) {
      if (src === null) return null;
      partials[name] = src;   // ← 关键：把片段存入共享表，{include} 才能取到
      var incs = collectIncludes(parse(src).c, []);
      var jobs = [];
      incs.forEach(function (inc) {
        if (partials[inc] !== undefined || seen[inc]) return;
        seen[inc] = true;
        jobs.push(loadTemplate(themeId, inc, partials, seen, version));
      });
      return Promise.all(jobs).then(function () { return src; });
    });
  }

  var FALLBACK = { index: [], post: ['index'], page: ['index'], archive: ['index'], category: ['index'], tag: ['index'], search: ['index'], '404': ['index'] };

  function loadPageTemplate(themeId, type, extraFallback, version) {
    var names = [type].concat(extraFallback || []).concat(FALLBACK[type] || []);
    var partials = {}, seen = {};
    function attempt(idx) {
      if (idx >= names.length) return Promise.resolve(null);
      return loadTemplate(themeId, names[idx], partials, seen, version).then(function (src) {
        if (src === null) return attempt(idx + 1);
        return { src: src, partials: partials };
      });
    }
    return attempt(0);
  }

  // 去重注入 <head>：同 href 的样式/图标、同名 meta、title、同 src 脚本只保留一份
  // 主题 darkmode-prepaint.js 会在解析阶段用 document.write 先写一遍 CSS，
  // 引擎随后 fetch head.html 再注入时若不去重，每次加载都会解析两份 CSS、出现两个 title。
  function appendHeadUnique(node) {
    if (!node || node.nodeType === 3) return;
    if (node.nodeType !== 1) { document.head.appendChild(node); return; }
    var tag = node.tagName;
    if (tag === 'LINK') {
      var href = node.getAttribute('href');
      var rel = (node.getAttribute('rel') || '').toLowerCase();
      if (href && (rel === 'stylesheet' || rel === 'icon' || rel === 'alternate' || rel === 'preconnect' || rel === 'dns-prefetch')) {
        var dup = Array.prototype.some.call(document.head.querySelectorAll('link'), function (el) {
          return el.getAttribute('href') === href && (el.getAttribute('rel') || '') === (node.getAttribute('rel') || '');
        });
        if (dup) return;
      }
      document.head.appendChild(node);
      return;
    }
    if (tag === 'META') {
      if (node.getAttribute('charset')) { if (document.head.querySelector('meta[charset]')) return; }
      var name = node.getAttribute('name');
      if (name && document.head.querySelector('meta[name="' + name + '"]')) return;
      var prop = node.getAttribute('property');
      if (prop && document.head.querySelector('meta[property="' + prop + '"]')) return;
      document.head.appendChild(node);
      return;
    }
    if (tag === 'TITLE') { if (document.head.querySelector('title')) return; document.head.appendChild(node); return; }
    if (tag === 'STYLE') {
      if (node.id && document.getElementById(node.id)) return;
      document.head.appendChild(node);
      return;
    }
    if (tag === 'SCRIPT') {
      var src = node.getAttribute('src');
      if (src && Array.prototype.some.call(document.head.querySelectorAll('script[src]'), function (el) { return el.getAttribute('src') === src; })) return;
      document.head.appendChild(node);
      return;
    }
    document.head.appendChild(node);
  }

  function applyHead(boot) {
    var site = boot.site || {}, page = boot.page || {}, theme = boot.theme || {};
    function syncFavicons() {
      var href = theme.faviconUrl;
      if (!href) return;
      var links = Array.prototype.slice.call(document.querySelectorAll('link[rel~="icon"]'));
      if (!links.length) {
        var link = document.createElement('link');
        link.rel = 'icon';
        link.href = href;
        document.head.appendChild(link);
        return;
      }
      links.forEach(function (link, index) {
        if (index === 0) {
          link.setAttribute('href', href);
          link.removeAttribute('type');
        } else {
          link.parentNode.removeChild(link);
        }
      });
    }
    var brand = theme.seoSiteName || site.name || 'lill';
    var title = page.title || site.name || '';
    document.title = (page.type === 'index' || !title) ? brand : (title + ' - ' + brand);
    var md = document.querySelector('meta[name="description"]');
    var description = theme.seoSiteDesc || site.description;
    if (md && description) md.setAttribute('content', description);
    var keywords = theme.seoSiteKeywords || site.keywords || (boot.options || {}).site_keywords || (boot.options || {}).keywords;
    var mk = document.querySelector('meta[name="keywords"]');
    if (mk && keywords) mk.setAttribute('content', keywords);
    if (theme.custom_css) {
      var st = document.createElement('style');
      st.id = 'lill-theme-custom-css';
      st.textContent = theme.custom_css;
      document.head.appendChild(st);
    }
    function injectHeadMarkup(html) {
      if (!html) return;
      var tmp = document.createElement('div');
      tmp.innerHTML = html;
      Array.prototype.slice.call(tmp.childNodes).forEach(function (n) { appendHeadUnique(n); });
      syncFavicons();
    }
    // head.html 支持：主题可在 head.html 中输出自定义 <head> 内容
    if (boot.head_html) injectHeadMarkup(boot.head_html);
    syncFavicons();
    // 服务端已在 bootstrap 中预渲染 head.html 时直接注入，避免再次取模板和解析。
    if (typeof boot.renderedHead === 'string') {
      injectHeadMarkup(boot.renderedHead);
      return Promise.resolve();
    }
    var assets = boot.themeAssets || {};
    if (!assets.head) return Promise.resolve();
    var headVersion = assets.version || (boot.themeMeta || {}).version || '1';
    return fetchText(assetUrl(boot.themeId, 'head.html') + '?v=' + encodeURIComponent(headVersion)).then(function (headSrc) {
      if (!headSrc) return;
      var html = Engine.render(headSrc, {}, { site: site, theme: theme, page: page, options: boot.options || {}, nav: boot.nav || [] });
      injectHeadMarkup(html);
    });
  }

  function enhance() {
    // 评论表单：主题写 <form class="lill-comment-form" data-post-id="…">，运行时负责提交
    Array.prototype.slice.call(app.querySelectorAll('form.lill-comment-form')).forEach(function (form) {
      if (form.getAttribute('data-lill-enhanced') === '1') return;
      form.setAttribute('data-lill-enhanced', '1');
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var msg = form.querySelector('.lill-comment-msg');
        var btn = form.querySelector('[type=submit]');
        var g = function (n) { var el = form.querySelector('[name=' + n + ']'); return el ? el.value : ''; };
        var body = { postId: form.getAttribute('data-post-id'), parentId: g('parentId') || null, content: g('content'), authorName: g('authorName'), authorEmail: g('authorEmail'), authorUrl: g('authorUrl'), pageurl: location.href };
        if (!body.content.trim()) { if (msg) { msg.className = 'lill-comment-msg is-error'; msg.textContent = '请填写评论内容'; } return; }
        if (btn) btn.disabled = true;
        API.post('/comments', body).then(function (result) {
          if (msg) {
            msg.className = 'lill-comment-msg is-ok';
            msg.textContent = result && result.status === 'approved' ? '评论已发表' : '评论已提交，审核通过后显示';
          }
          form.reset();
          form.dispatchEvent(new CustomEvent('lill:comment:submitted', { detail: result }));
        }).catch(function (err) {
          if (msg) { msg.className = 'lill-comment-msg is-error'; msg.textContent = err.message || '提交失败'; }
        }).then(function () { if (btn) btn.disabled = false; });
      });
    });
    // 深色模式开关：<button data-lill-toggle="dark">
    Array.prototype.slice.call(app.querySelectorAll('[data-lill-toggle="dark"]')).forEach(function (b) {
      if (b.getAttribute('data-lill-enhanced') === '1') return;
      b.setAttribute('data-lill-enhanced', '1');
      b.addEventListener('click', function (ev) {
        ev.preventDefault();
        var on = document.documentElement.classList.toggle('lill-dark');
        try { localStorage.setItem('lill_dark', on ? '1' : '0'); } catch (e) {}
      });
    });
  }

  function loadThemeScript(themeId, assets, version) {
    if (assets && assets.script === false) return Promise.resolve();
    return new Promise(function (resolve) {
      var s = document.createElement('script');
      // 用版本号做缓存键：theme.js 约 67KB，之前每次带时间戳导致每次整页加载都重新下载
      s.src = themeScriptHref(themeId, version);
      s.onload = resolve; s.onerror = resolve;
      document.body.appendChild(s);
    });
  }

  // 兼容旧版「shell.html + theme.js 适配器」主题
  function legacyRender(themeId, boot) {
    return fetchText(assetUrl(themeId, 'shell.html')).then(function (shell) {
      if (shell === null) return false;
      var site = boot.site || {};
      var html = shell
        .replace(/\{\{\s*site_name\s*\}\}/g, esc(site.name))
        .replace(/\{\{\s*site_description\s*\}\}/g, esc(site.description))
        .replace(/\{\{\s*content\s*\}\}/g, '<div class="lill-legacy-slot"></div>');
      app.innerHTML = html;
      if (!window.lillTheme) {
        var cfg = boot.theme || {};
        window.lillTheme = {
          esc: esc, fmtDate: fmtDate, cfg: cfg, opts: boot.options || {}, ready: Promise.resolve(),
          val: function (k, d) { var v = cfg[k]; return (v === undefined || v === null || v === '') ? (d === undefined ? '' : d) : v; },
          on: function (k, d) { var v = cfg[k]; if (v === undefined || v === null || v === '') v = d; return v === true || v === 'true'; },
          postCard: function () { return ''; }, renderNav: function () {}, renderSidebar: function () {}, applyConfig: function () {}
        };
      }
      var css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = assetUrl(themeId, 'theme.css');
      document.head.appendChild(css);
      var s = document.createElement('script');
      s.src = assetUrl(themeId, 'theme.js') + '?_=' + Date.now();
      document.body.appendChild(s);
      return true;
    });
  }

  function applyThemeBody(scope) {
    var t = scope.theme || {};
    if (t.layout) document.body.classList.add('layout-' + t.layout);
    if (t.content_width) document.body.classList.add('width-' + t.content_width);
    if (t.color) document.documentElement.style.setProperty('--primary', t.color);
  }

  // 密码文章未解锁：不套用任何主题模板，渲染与主题无关的内联样式解锁表单。
  function renderPasswordGate(post) {
    var title = (post && post.title) || '密码保护';
    var slugPath = encodeURIComponent((post && post.slug) || '');
    app.innerHTML = ''
      + '<div style="min-height:60vh;display:flex;align-items:center;justify-content:center;padding:40px 20px;font-family:system-ui,-apple-system,\'Segoe UI\',sans-serif;">'
      + '<form id="lill-unlock-form" style="width:100%;max-width:380px;background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:28px 24px;">'
      + '<h1 style="font-size:20px;line-height:1.4;margin:0 0 8px;color:#111827;">' + esc(title) + '</h1>'
      + '<p style="font-size:14px;line-height:1.6;color:#6b7280;margin:0 0 18px;">该文章受密码保护，请输入访问密码后继续阅读。</p>'
      + '<input id="lill-unlock-password" type="password" autocomplete="current-password" placeholder="访问密码" style="width:100%;box-sizing:border-box;padding:10px 12px;font-size:14px;border:1px solid #d1d5db;border-radius:8px;outline:none;">'
      + '<button type="submit" style="width:100%;margin-top:14px;padding:10px 12px;font-size:14px;font-weight:600;color:#fff;background:#111827;border:0;border-radius:8px;cursor:pointer;">解锁阅读</button>'
      + '<p id="lill-unlock-error" style="display:none;color:#dc2626;font-size:13px;margin:12px 0 0;"></p>'
      + '</form></div>';
    var form = document.getElementById('lill-unlock-form');
    var input = document.getElementById('lill-unlock-password');
    var errBox = document.getElementById('lill-unlock-error');
    var btn = form.querySelector('button');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var pwd = input.value;
      if (!pwd) { errBox.textContent = '请输入访问密码'; errBox.style.display = 'block'; return; }
      btn.disabled = true;
      errBox.style.display = 'none';
      API.post('/posts/' + slugPath + '/unlock', { password: pwd }).then(function () {
        location.reload();
      }).catch(function (err) {
        btn.disabled = false;
        errBox.textContent = err && err.message ? err.message : '密码错误';
        errBox.style.display = 'block';
      });
    });
    try { input.focus(); } catch (e) {}
  }

  function themeStyleHref(themeId, version) {
    return assetUrl(themeId, 'style.css') + '?v=' + encodeURIComponent(version || '1');
  }
  function themeScriptHref(themeId, version) {
    return assetUrl(themeId, 'theme.js') + '?v=' + encodeURIComponent(version || '1');
  }
  function rememberThemeAssets(themeId, boot, version) {
    try {
      var preload = {};
      if (!boot.themeAssets || boot.themeAssets.style !== false) preload.css = themeStyleHref(themeId, version);
      if (!boot.themeAssets || boot.themeAssets.script !== false) preload.js = themeScriptHref(themeId, version);
      localStorage.setItem('lill_theme_preload', JSON.stringify(preload));
    } catch (e) {}
  }
  function ensureThemeStyle(themeId, boot, version) {
    if (boot.themeAssets && boot.themeAssets.style === false) return;
    var href = themeStyleHref(themeId, version);
    // 首屏内联预加载的 <link> 与本页主题一致时直接复用；主题/版本变化则替换旧预加载。
    var preloaded = document.getElementById('lill-theme-css-preload');
    if (preloaded) {
      if (preloaded.getAttribute('href') === href) preloaded.removeAttribute('id');
      else preloaded.remove();
    }
    var css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = href;
    appendHeadUnique(css);
  }

  function render(boot) {
    pageType = boot.page?.type || pageType;
    var themeId = boot.themeId || 'default';
    var assetsVersion = (boot.themeAssets || {}).version || (boot.themeMeta || {}).version || '1';
    var scope = {
      site: boot.site || {}, theme: boot.theme || {}, page: boot.page || {},
      nav: boot.nav || [], sidebar: boot.sidebar || {}, options: boot.options || {},
      themeMeta: boot.themeMeta || {}, data: boot.data || {}
    };
    // data.* 平铺到顶层，模板里直接写 {$posts} / {$post} / {$comments}
    Object.keys(boot.data || {}).forEach(function (k) { scope[k] = boot.data[k]; });
    window.__LILL_SCOPE__ = scope;

    // 密码文章未解锁：只渲染解锁表单，既不加载主题模板也不加载主题 JS。
    if (boot.data && boot.data.post && boot.data.post.passwordRequired) {
      return renderPasswordGate(boot.data.post);
    }

    rememberThemeAssets(themeId, boot, assetsVersion);

    // 服务端预渲染结果优先：直接注入 HTML，省去浏览器逐个拉模板 + parse/compile。
    if (boot.rendered && typeof boot.rendered.html === 'string') {
      ensureThemeStyle(themeId, boot, assetsVersion);
      var scriptPreload = document.getElementById('lill-theme-js-preload');
      if (scriptPreload && scriptPreload.getAttribute('href') !== themeScriptHref(themeId, assetsVersion)) scriptPreload.remove();
      app.innerHTML = boot.rendered.html;
      applyThemeBody(scope);
      enhance();
      return loadThemeScript(themeId, boot.themeAssets, assetsVersion);
    }

    // 老式「shell.html + theme.js 适配器」主题：没有任何页面模板，
    // 直接走兼容渲染，避免对 index.html 之类的无意义 404 探测
    var tplList = (boot.themeAssets || {}).templates || [];
    var PAGE_TPL = ['index', 'post', 'page', 'archive', 'category', 'tag', 'search', '404'];
    var hasPageTpl = PAGE_TPL.some(function (n) { return tplList.indexOf(n) !== -1; });
    if (tplList.length > 0 && !hasPageTpl) {
      return legacyRender(themeId, boot).then(function (done) {
        if (!done) throw new Error('主题「' + themeId + '」缺少可识别的模板（既无 index.html，也无 shell.html）');
      });
    }

    // 独立页面自定义模板：后台为页面选了 page-xxx 模板时优先使用
    var tplName = pageType;
    if (pageType === 'page' && boot.data && boot.data.pageTemplate) tplName = boot.data.pageTemplate;

    ensureThemeStyle(themeId, boot, assetsVersion);
    return loadPageTemplate(themeId, tplName, tplName !== 'page' ? ['page'] : null, assetsVersion).then(function (tpl) {
      if (!tpl) {
        return legacyRender(themeId, boot).then(function (done) {
          if (!done) throw new Error('主题「' + themeId + '」缺少 ' + tplName + '.html 模板');
        });
      }

      var html;
      try { html = Engine.render(tpl.src, tpl.partials, scope); }
      catch (err) { throw new Error('主题模板渲染失败：' + err.message); }

      app.innerHTML = html;
      applyThemeBody(scope);
      enhance();
      return loadThemeScript(themeId, boot.themeAssets, assetsVersion);
    });
  }

  setLoading();
  try { if (localStorage.getItem('lill_dark') === '1') document.documentElement.classList.add('lill-dark'); } catch (e) {}

  API.get('/site/bootstrap?type=' + encodeURIComponent(pageType) +
    '&slug=' + encodeURIComponent(slug) +
    '&page=' + pageNum +
    '&commentPage=' + (parseInt(qs.get('commentPage')) || 1) +
    '&commentSort=' + encodeURIComponent(qs.get('commentSort') || '') +
    '&path=' + encodeURIComponent(bootstrapPath || '/') +
    '&q=' + encodeURIComponent(keyword) +
    '&month=' + encodeURIComponent(month) +
    '&album=' + encodeURIComponent(qs.get('album') || '') +
    '&layout=' + encodeURIComponent(qs.get('layout') || ''))
    .then(function (boot) {
      return Promise.all([applyHead(boot), render(boot)]);
    })
    .catch(function (err) { fail(err && err.message ? err.message : '未知错误'); });
})();
