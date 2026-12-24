/* blackH · 全站日夜模式切换
   - 有 WebGL2 时由 theme-toggle-gl.js 渲染玻璃光弧开关（折射玻璃 + 绕行灯带 + 像素弹簧变形 + 拖拽）
   - 无 WebGL2 时退回 CSS 滑块与 SVG 像素图标 */
(function () {
  'use strict';
  var KEY = 'bohe-theme';

  // Fallback pixel icons (11x11) for environments without WebGL2.
  var SUN_CELLS = [];
  var MOON_CELLS = [];
  (function () {
    var x, y, i;
    for (y = 3; y <= 7; y++) {
      for (x = 3; x <= 7; x++) SUN_CELLS.push([x, y, 1]);
    }
    var rays = [
      [5, 0], [5, 1], [5, 9], [5, 10],
      [0, 5], [1, 5], [9, 5], [10, 5],
      [1, 1], [2, 2], [9, 1], [8, 2],
      [1, 9], [2, 8], [9, 9], [8, 8]
    ];
    for (i = 0; i < rays.length; i++) SUN_CELLS.push([rays[i][0], rays[i][1], 1]);
    var rows = [
      '           ',
      '           ',
      '  S d d    ',
      ' SSd d d   ',
      ' SS d d d  ',
      'SSSd d d   ',
      'SSS d d d  ',
      'SSSS d d   ',
      ' SSSS d d  ',
      '  SSSSSS   ',
      '   SSS     '
    ];
    for (y = 0; y < rows.length; y++) {
      for (x = 0; x < rows[y].length; x++) {
        var ch = rows[y].charAt(x);
        if (ch === 'S') MOON_CELLS.push([x, y, 1]);
        else if (ch === 'd') MOON_CELLS.push([x, y, 0.34]);
      }
    }
    var star = [
      [9, 1, 1], [8, 2, 1], [9, 2, 1], [10, 2, 1], [9, 3, 1],
      [8, 1, 0.32], [10, 1, 0.32], [8, 3, 0.32], [10, 3, 0.32]
    ];
    for (i = 0; i < star.length; i++) MOON_CELLS.push(star[i]);
  })();

  var SVG_NS = 'http://www.w3.org/2000/svg';

  function current() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  function buildIcon(host, cells) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 11 11');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    for (var i = 0; i < cells.length; i++) {
      var cell = cells[i];
      var rect = document.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('x', (cell[0] + 0.08).toFixed(2));
      rect.setAttribute('y', (cell[1] + 0.08).toFixed(2));
      rect.setAttribute('width', '0.84');
      rect.setAttribute('height', '0.84');
      rect.setAttribute('rx', '0.1');
      if (cell[2] < 1) rect.style.opacity = String(cell[2]);
      svg.appendChild(rect);
    }
    host.textContent = '';
    host.appendChild(svg);
  }

  function hydrateSwitch(sw) {
    if (!sw || sw.getAttribute('data-ts-ready') === '1') return;
    sw.setAttribute('data-ts-ready', '1');
    var knob = sw.querySelector('.theme-switch__knob');
    if (knob && !sw.querySelector('.theme-switch__aura')) {
      var aura = document.createElement('span');
      aura.className = 'theme-switch__aura';
      aura.setAttribute('aria-hidden', 'true');
      sw.insertBefore(aura, knob);
    }
    var sun = sw.querySelector('.theme-switch__icon--sun');
    var moon = sw.querySelector('.theme-switch__icon--moon');
    if (sun) buildIcon(sun, SUN_CELLS);
    if (moon) buildIcon(moon, MOON_CELLS);
  }

  function previewTheme(theme) {
    theme = theme === 'dark' ? 'dark' : 'light';
    if (document.documentElement.getAttribute('data-theme') === theme) return;
    document.documentElement.setAttribute('data-theme', theme);
    syncControls(theme);
    try {
      document.dispatchEvent(new CustomEvent('bohe:themechange', { detail: { theme: theme } }));
    } catch (e) {}
  }

  function ensureController(sw, theme) {
    if (!sw) return null;
    hydrateSwitch(sw);
    if (sw._glCtrl) return sw._glCtrl;
    if (!window.BHGlassToggle) return null;
    var capsule = sw.closest('.nav-capsule');
    if (capsule && capsule.getAttribute('data-open') !== 'true') {
      /* 首页滚动胶囊收起时先不创建 GL 上下文，等 data-open=true 再初始化，减少首屏 WebGL 开销 */
      return null;
    }
    var trackWidth = parseFloat(getComputedStyle(sw).getPropertyValue('--ts-w'));
    if (!(trackWidth > 0)) {
      /* 样式表尚未生效时不要创建 GL 画布：否则会按未布局的 0/auto 尺寸初始化并撑坏开关 */
      var tries = sw._glStyleWait || 0;
      if (tries < 90) {
        sw._glStyleWait = tries + 1;
        if (!sw._glStyleWaitRaf) {
          sw._glStyleWaitRaf = requestAnimationFrame(function () {
            sw._glStyleWaitRaf = 0;
            if (sw.isConnected) ensureController(sw, current());
          });
        }
      }
      return null;
    }
    sw._glStyleWait = 0;
    var ctrl = window.BHGlassToggle.create(sw, {
      onCommit: function (nextTheme) { apply(nextTheme, true, { animate: true, el: sw }); },
      onPreview: previewTheme
    });
    if (ctrl) {
      sw._glCtrl = ctrl;
      ctrl.setTheme(theme, true);
    }
    return ctrl;
  }

  function syncControls(theme) {
    var label = theme === 'dark' ? '切换到浅色模式' : '切换到夜间模式';
    var buttons = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
      buttons[i].setAttribute('aria-label', label);
      buttons[i].setAttribute('title', label);
      var text = buttons[i].querySelector('.theme-toggle-label');
      if (text) text.textContent = label;
      ensureController(buttons[i].querySelector('.theme-switch'), theme);
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#18181b' : '#f9f9fa');
  }

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function resolveOrigin(opts) {
    if (opts && typeof opts.x === 'number' && typeof opts.y === 'number') {
      return { x: opts.x, y: opts.y };
    }
    var el = opts && opts.el && opts.el.isConnected ? opts.el : null;
    if (!el) {
      var cells = document.querySelectorAll('.theme-switch');
      for (var i = 0; i < cells.length; i++) {
        var r = cells[i].getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight) {
          el = cells[i];
          break;
        }
      }
    }
    if (el) {
      var er = el.getBoundingClientRect();
      return { x: er.left + er.width * 0.5, y: er.top + er.height * 0.5 };
    }
    return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  }

  var themeTransition = null;

  function applyNow(theme, persist, opts) {
    theme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', theme);
    if (persist) {
      try { localStorage.setItem(KEY, theme); } catch (e) {}
    }
    syncControls(theme);
    var switches = document.querySelectorAll('.theme-switch');
    var snap = !!(opts && opts.initial);
    for (var i = 0; i < switches.length; i++) {
      if (switches[i]._glCtrl) switches[i]._glCtrl.setTheme(theme, snap);
    }
    try {
      document.dispatchEvent(new CustomEvent('bohe:themechange', { detail: { theme: theme } }));
    } catch (e) {}
  }

  /* 月相式圆形揭示（参考山月记 moon-phase transition）：从切换钮位置向外铺开新主题 */
  function circularReveal(theme, persist, opts) {
    var root = document.documentElement;
    var origin = resolveOrigin(opts);
    var x = Math.max(0, Math.min(window.innerWidth, origin.x));
    var y = Math.max(0, Math.min(window.innerHeight, origin.y));
    var radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    root.setAttribute('data-theme-transition', 'new');
    var vt;
    try {
      vt = document.startViewTransition(function () { applyNow(theme, persist, opts); });
    } catch (e) {
      root.removeAttribute('data-theme-transition');
      applyNow(theme, persist, opts);
      return;
    }
    if (!vt || !vt.ready) {
      root.removeAttribute('data-theme-transition');
      applyNow(theme, persist, opts);
      return;
    }
    var done = false;
    var anim = null;
    var cleanup = function () {
      if (done) return;
      done = true;
      if (anim) { try { anim.cancel(); } catch (e) {} anim = null; }
      if (themeTransition === vt) themeTransition = null;
      root.removeAttribute('data-theme-transition');
    };
    themeTransition = vt;
    vt.ready.then(function () {
      if (themeTransition !== vt) return;
      try {
        anim = root.animate(
          { clipPath: ['circle(0px at ' + x + 'px ' + y + 'px)', 'circle(' + radius + 'px at ' + x + 'px ' + y + 'px)'] },
          { duration: 320, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'both', pseudoElement: '::view-transition-new(root)' }
        );
      } catch (e) {
        try { vt.skipTransition(); } catch (err) {}
        cleanup();
      }
    }).catch(function () { cleanup(); });
    if (vt.finished && typeof vt.finished.then === 'function') {
      vt.finished.then(cleanup, cleanup);
    } else {
      setTimeout(cleanup, 420);
    }
  }

  function apply(theme, persist, opts) {
    theme = theme === 'dark' ? 'dark' : 'light';
    var prev = current();
    if (theme === prev) {
      applyNow(theme, persist, opts);
      return;
    }
    if (themeTransition) {
      var prevVt = themeTransition;
      themeTransition = null;
      try { if (prevVt.skipTransition) prevVt.skipTransition(); } catch (e) {}
      document.documentElement.removeAttribute('data-theme-transition');
      applyNow(theme, persist, opts);
      return;
    }
    if (opts && opts.animate && document.startViewTransition && !reducedMotion()) {
      circularReveal(theme, persist, opts);
      return;
    }
    applyNow(theme, persist, opts);
  }

  function cleanupControls(root) {
    var scope = root || document;
    Array.prototype.forEach.call(scope.querySelectorAll('.theme-switch'), function (sw) {
      if (sw._glCtrl && typeof sw._glCtrl.destroy === 'function') {
        try { sw._glCtrl.destroy(); } catch (e) {}
      }
      sw._glCtrl = null;
    });
  }

  window.BHTheme = {
    get: current,
    set: apply,
    toggle: function (x, y) {
      var opts = { animate: true };
      if (typeof x === 'number' && typeof y === 'number') { opts.x = x; opts.y = y; }
      apply(current() === 'dark' ? 'light' : 'dark', true, opts);
    },
    refresh: function () { syncControls(current()); },
    cleanup: cleanupControls
  };

  document.addEventListener('click', function (event) {
    var btn = event.target && event.target.closest ? event.target.closest('[data-theme-toggle]') : null;
    if (!btn) return;
    event.preventDefault();
    window.BHTheme.toggle(event.clientX, event.clientY);
  });

  window.addEventListener('storage', function (event) {
    if (event.key === KEY) apply(event.newValue === 'dark' ? 'dark' : 'light', false);
  });

  // Follow OS appearance while the visitor has not chosen an explicit theme.
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    var onSystem = function (event) {
      var stored = null;
      try { stored = localStorage.getItem(KEY); } catch (e) {}
      if (!stored) apply(event.matches ? 'dark' : 'light', false);
    };
    if (mq.addEventListener) mq.addEventListener('change', onSystem);
    else if (mq.addListener) mq.addListener(onSystem);
  }

  // Controls mounted later (React homepage, mobile popover) pick up live theme and glass renderer.
  if (typeof MutationObserver !== 'undefined') {
    var observer = new MutationObserver(function (mutations) {
      var needs = false;
      for (var i = 0; i < mutations.length; i++) {
        if (mutations[i].type === 'attributes') {
          if (mutations[i].target && mutations[i].target.classList && mutations[i].target.classList.contains('nav-capsule')) needs = true;
          continue;
        }
        var added = mutations[i].addedNodes;
        for (var j = 0; j < added.length; j++) {
          var node = added[j];
          if (node.nodeType !== 1) continue;
          if ((node.matches && (node.matches('[data-theme-toggle]') || node.matches('.theme-switch'))) ||
              (node.querySelector && (node.querySelector('[data-theme-toggle]') || node.querySelector('.theme-switch')))) {
            needs = true;
          }
        }
      }
      if (needs) syncControls(current());
    });
    observer.observe(document.body || document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-open'] });
  }

  apply(current(), false, { initial: true });
})();
