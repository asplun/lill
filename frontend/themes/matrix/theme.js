/* ==========================================================================
   Matrix · LED 点阵画布与有机像素消散引擎 v1.0.0
   - 5×7 精密点阵字库 + 中文自动像素量化，保证中英文站点名皆呈现真实圆角方格 LED
   - 指针交互涟漪：鼠标掠过首屏点阵画布时点亮邻近像素并柔和余晖衰减
   - 卡片有机像素消散：按文章 slug / 分类确定性生成图 1 同款右侧渐散圆角点阵
   - 明暗点阵主题切换、快捷搜索胶囊与链接复制
   ========================================================================== */
(function () {
  'use strict';

  var FONT_5X7 = {
    'A': ['01110','10001','10001','11111','10001','10001','10001'],
    'B': ['11110','10001','10001','11110','10001','10001','11110'],
    'C': ['01110','10001','10000','10000','10000','10001','01110'],
    'D': ['11100','10010','10001','10001','10001','10010','11100'],
    'E': ['11111','10000','10000','11110','10000','10000','11111'],
    'F': ['11111','10000','10000','11110','10000','10000','10000'],
    'G': ['01110','10001','10000','10111','10001','10001','01110'],
    'H': ['10001','10001','10001','11111','10001','10001','10001'],
    'I': ['01110','00100','00100','00100','00100','00100','01110'],
    'J': ['00111','00010','00010','00010','10010','10010','01100'],
    'K': ['10001','10010','10100','11000','10100','10010','10001'],
    'L': ['10000','10000','10000','10000','10000','10000','11111'],
    'M': ['10001','11011','10101','10101','10001','10001','10001'],
    'N': ['10001','11001','10101','10011','10001','10001','10001'],
    'O': ['01110','10001','10001','10001','10001','10001','01110'],
    'P': ['11110','10001','10001','11110','10000','10000','10000'],
    'Q': ['01110','10001','10001','10001','10101','10010','01101'],
    'R': ['11110','10001','10001','11110','10100','10010','10001'],
    'S': ['01111','10000','10000','01110','00001','00001','11110'],
    'T': ['11111','00100','00100','00100','00100','00100','00100'],
    'U': ['10001','10001','10001','10001','10001','10001','01110'],
    'V': ['10001','10001','10001','10001','10001','01010','00100'],
    'W': ['10001','10001','10001','10101','10101','11011','10001'],
    'X': ['10001','10001','01010','00100','01010','10001','10001'],
    'Y': ['10001','10001','01010','00100','00100','00100','00100'],
    'Z': ['11111','00001','00010','00100','01000','10000','11111'],
    '0': ['01110','10001','10011','10101','11001','10001','01110'],
    '1': ['00100','01100','00100','00100','00100','00100','01110'],
    '2': ['01110','10001','00001','00110','01000','10000','11111'],
    '3': ['11110','00001','00001','01110','00001','00001','11110'],
    '4': ['00010','00110','01010','10010','11111','00010','00010'],
    '5': ['11111','10000','11110','00001','00001','10001','01110'],
    '6': ['01110','10000','11110','10001','10001','10001','01110'],
    '7': ['11111','00001','00010','00100','01000','01000','01000'],
    '8': ['01110','10001','10001','01110','10001','10001','01110'],
    '9': ['01110','10001','10001','01111','00001','00010','01100'],
    '-': ['00000','00000','00000','11111','00000','00000','00000'],
    '.': ['00000','00000','00000','00000','00000','01100','01100'],
    '/': ['00001','00010','00010','00100','01000','01000','10000'],
    ':': ['00000','00100','00100','00000','00100','00100','00000'],
    '!': ['00100','00100','00100','00100','00100','00000','00100'],
    ' ': ['000','000','000','000','000','000','000']
  };

  /* 语义色板（对标图 1 丰富而不刺眼的暗底点阵发光色：薰衣草、冷青、翡翠、琥珀、粉玫、靛蓝） */
  var HUE_PALETTE = [
    [167, 139, 250], /* violet */
    [56, 189, 248],  /* cyan */
    [52, 211, 153],  /* emerald */
    [245, 158, 11],  /* amber */
    [244, 114, 182], /* rose */
    [129, 140, 248]  /* indigo */
  ];

  function hashStr(str) {
    var h = 2166136261;
    var s = String(str || 'matrix');
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function cssVar(name, fallback) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name);
    return (v && v.trim()) || fallback;
  }

  function roundRect(ctx, x, y, w, h, r) {
    if (ctx.roundRect) {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      return;
    }
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* 将文字转为二进制点阵：ASCII 用 5×7 精密字库，含中文时自动离屏量化为点阵 */
  function textToBitmap(text, maxCols, maxRows) {
    var raw = String(text || 'MATRIX').trim();
    if (!raw) raw = 'MATRIX';
    var upper = raw.toUpperCase();
    var allAscii = true;
    for (var i = 0; i < upper.length; i++) {
      if (!FONT_5X7[upper.charAt(i)]) { allAscii = false; break; }
    }

    if (allAscii) {
      var rows = 7;
      var grid = [];
      for (var r = 0; r < rows; r++) grid.push([]);
      for (var c = 0; c < upper.length; c++) {
        var glyph = FONT_5X7[upper.charAt(c)];
        for (var rr = 0; rr < rows; rr++) {
          for (var cc = 0; cc < glyph[rr].length; cc++) {
            grid[rr].push(glyph[rr].charAt(cc) === '1' ? 1 : 0);
          }
          if (c < upper.length - 1) grid[rr].push(0);
        }
      }
      return { cols: grid[0].length, rows: rows, grid: grid };
    }

    /* 中文/混合文字：离屏采样量化为真实 LED 点阵 */
    var targetH = Math.min(maxRows, 11);
    var targetW = Math.min(maxCols, Math.max(12, raw.length * targetH));
    var off = document.createElement('canvas');
    off.width = targetW;
    off.height = targetH;
    var octx = off.getContext('2d');
    octx.clearRect(0, 0, targetW, targetH);
    octx.fillStyle = '#ffffff';
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    octx.font = '700 ' + Math.round(targetH * 0.92) + 'px -apple-system, "PingFang SC", sans-serif';
    octx.fillText(raw, targetW / 2, targetH / 2 + 0.5, targetW - 1);
    var img = octx.getImageData(0, 0, targetW, targetH).data;
    var cgrid = [];
    for (var y = 0; y < targetH; y++) {
      var line = [];
      for (var x = 0; x < targetW; x++) {
        var alpha = img[(y * targetW + x) * 4 + 3];
        line.push(alpha > 95 ? 1 : 0);
      }
      cgrid.push(line);
    }
    return { cols: targetW, rows: targetH, grid: cgrid };
  }

  /* 1. 主画布与内页横幅 LED 点阵渲染器 */
  var ledInstances = [];
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function initLedCanvas(canvas) {
    var text = canvas.getAttribute('data-mx-led') || 'MATRIX';
    var mode = canvas.getAttribute('data-mx-led-mode') || 'hero';
    var stageParent = canvas.parentElement;
    var hudCoords = stageParent ? stageParent.querySelector('[data-mx-coords]') : null;
    var state = {
      canvas: canvas,
      stageParent: stageParent,
      cols: 0,
      rows: 0,
      pitch: 14,
      cell: 10,
      ox: 0,
      oy: 0,
      litMap: null,
      heat: null,
      pointer: { active: false, cx: -99, cy: -99 },
      raf: 0,
      music: {
        active: false,
        playing: false,
        title: '',
        artist: '',
        lyric: '',
        getSpectrum: null,
        peaks: null,
        peakHold: null,
        onToggle: null,
        onPrev: null,
        onNext: null
      }
    };

    function syncMusicHud() {
      var m = state.music;
      var livePlay = !!(m.active && m.playing);
      if (stageParent) {
        stageParent.classList.toggle('is-music-stage', !!m.active);
        stageParent.classList.toggle('is-music-live', livePlay);
      }
      if (hudCoords && state.cols) {
        hudCoords.textContent = livePlay ? 'AUDIO · LIVE' : ('LED · ' + state.cols + '×' + state.rows);
      }
      var dockCtrl = document.querySelector('[data-mx-dock-music]');
      if (dockCtrl) {
        dockCtrl.hidden = !livePlay;
        if (livePlay) {
          dockCtrl.textContent = '暂停音乐';
          dockCtrl.title = (m.title || '') + (m.artist ? ' · ' + m.artist : '');
          dockCtrl.onclick = function () { if (m.onToggle) m.onToggle(); };
        }
      }
    }

    function layout() {
      var rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      var ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      var padX = mode === 'hero' ? 18 : 14;
      var padY = mode === 'hero' ? 16 : 10;
      var availW = Math.max(80, rect.width - padX * 2);
      var availH = Math.max(40, rect.height - padY * 2);

      var bmp = textToBitmap(text, 58, mode === 'hero' ? 11 : 7);
      var desiredCols = Math.max(bmp.cols + 4, mode === 'hero' ? 40 : 32);
      var desiredRows = Math.max(bmp.rows + (mode === 'hero' ? 5 : 2), mode === 'hero' ? 12 : 9);

      var pitchX = Math.floor(availW / desiredCols);
      var pitchY = Math.floor(availH / desiredRows);
      var pitch = Math.max(mode === 'hero' ? 8 : 7, Math.min(mode === 'hero' ? 22 : 11, Math.min(pitchX, pitchY)));
      var cols = Math.floor(availW / pitch);
      var rows = Math.floor(availH / pitch);
      if (cols < bmp.cols) {
        pitch = Math.max(5, Math.floor(availW / (bmp.cols + 2)));
        cols = Math.floor(availW / pitch);
        rows = Math.floor(availH / pitch);
      }

      var gap = pitch >= 14 ? 3.5 : (pitch >= 10 ? 2.6 : 2);
      state.cols = cols;
      state.rows = rows;
      state.pitch = pitch;
      state.cell = Math.max(3, pitch - gap);
      state.ox = Math.floor((rect.width - cols * pitch + gap) / 2);
      state.oy = Math.floor((rect.height - rows * pitch + gap) / 2);

      var total = cols * rows;
      state.litMap = new Uint8Array(total);
      state.heat = new Float32Array(total);
      state.music.peaks = new Float32Array(cols);
      state.music.peakHold = new Float32Array(cols);

      var startC = Math.floor((cols - bmp.cols) / 2);
      var startR = Math.floor((rows - bmp.rows) / 2);
      for (var r = 0; r < bmp.rows; r++) {
        for (var c = 0; c < bmp.cols; c++) {
          var tc = startC + c;
          var tr = startR + r;
          if (tc >= 0 && tc < cols && tr >= 0 && tr < rows && bmp.grid[r][c]) {
            state.litMap[tr * cols + tc] = 1;
          }
        }
      }

      if (hudCoords) {
        hudCoords.textContent = 'LED · ' + cols + '×' + rows;
      }
      draw(0);
    }

    function draw(time) {
      state.raf = 0;
      var rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height || !state.litMap) return;
      var ctx = canvas.getContext('2d');
      var bg = cssVar('--mx-bg', '#09090b');
      var offCol = cssVar('--mx-cell-off', '#1c1c21');
      var accentRgb = cssVar('--mx-accent-rgb', '167, 139, 250');
      var isLight = document.documentElement.getAttribute('data-mx-theme') === 'light';

      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, rect.width, rect.height);

      var cols = state.cols;
      var rows = state.rows;
      var pitch = state.pitch;
      var cell = state.cell;
      var rad = Math.max(1.5, Math.min(3.2, cell * 0.28));
      var anyHot = false;
      var m = state.music;
      var musicPlaying = !!(m.active && m.playing);
      var levels = null;
      if (musicPlaying) {
        levels = typeof m.getSpectrum === 'function' ? m.getSpectrum(cols, time) : null;
        if (!state.music.peaks || state.music.peaks.length !== cols) {
          state.music.peaks = new Float32Array(cols);
          state.music.peakHold = new Float32Array(cols);
        }
        for (var sc = 0; sc < cols; sc++) {
          var lv = levels && levels[sc] != null ? levels[sc] : 0;
          lv = Math.max(0, Math.min(0.95, lv));
          var rowVal = lv * (rows * 0.88);
          if (rowVal >= state.music.peaks[sc]) {
            state.music.peaks[sc] = rowVal;
            state.music.peakHold[sc] = 16;
          } else if (state.music.peakHold[sc] > 0) {
            state.music.peakHold[sc] -= 1;
          } else {
            state.music.peaks[sc] = Math.max(0, state.music.peaks[sc] - 0.16);
          }
        }
      }

      for (var r = 0; r < rows; r++) {
        var py = state.oy + r * pitch;
        var fromBottom = rows - 1 - r;
        for (var c = 0; c < cols; c++) {
          var idx = r * cols + c;
          var px = state.ox + c * pitch;
          /* 音乐可视化播放时隐藏文字，全画布呈现纯净 OLED 音频点阵 */
          var lit = !musicPlaying && (state.litMap[idx] === 1);

          /* 指针交互涟漪能量衰减 */
          if (state.pointer.active) {
            var dx = c - state.pointer.cx;
            var dy = r - state.pointer.cy;
            var d = Math.sqrt(dx * dx + dy * dy);
            if (d < 3.4) {
              var boost = 1 - d / 3.4;
              if (boost > state.heat[idx]) state.heat[idx] = boost;
            }
          }
          if (state.heat[idx] > 0.01) {
            state.heat[idx] *= 0.9;
            if (state.heat[idx] > 0.02) anyHot = true;
            else state.heat[idx] = 0;
          }

          /* 纯净 LED 音频频谱柱与坠落峰值灯珠 */
          var specBar = false;
          var specPeak = false;
          var specAlpha = 0;
          if (musicPlaying && levels) {
            var barH = levels[c] * (rows * 0.86);
            var peakRow = Math.round(state.music.peaks[c]);
            if (fromBottom < barH) {
              specBar = true;
              specAlpha = 0.24 + (fromBottom / Math.max(1, rows)) * 0.72;
            } else if (peakRow > 1 && fromBottom === peakRow) {
              specPeak = true;
            }
          }

          if (lit) {
            var alpha = Math.min(1, (isLight ? 0.90 : 0.88) + state.heat[idx] * 0.2);
            ctx.fillStyle = 'rgba(' + accentRgb + ', ' + alpha.toFixed(3) + ')';
            roundRect(ctx, px, py, cell, cell, rad);
            ctx.fill();
            if (cell >= 7) {
              ctx.fillStyle = isLight ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.22)';
              roundRect(ctx, px + 1.2, py + 1.2, cell - 2.4, Math.max(1.5, cell * 0.35), Math.max(1, rad - 1));
              ctx.fill();
            }
          } else if (specPeak) {
            ctx.fillStyle = isLight ? ('rgba(' + accentRgb + ', 0.96)') : 'rgba(244, 244, 250, 0.92)';
            roundRect(ctx, px, py, cell, cell, rad);
            ctx.fill();
          } else if (specBar) {
            ctx.fillStyle = offCol;
            roundRect(ctx, px, py, cell, cell, rad);
            ctx.fill();
            ctx.fillStyle = 'rgba(' + accentRgb + ', ' + Math.min(0.95, specAlpha + state.heat[idx] * 0.3).toFixed(3) + ')';
            roundRect(ctx, px, py, cell, cell, rad);
            ctx.fill();
          } else if (state.heat[idx] > 0.02) {
            ctx.fillStyle = offCol;
            roundRect(ctx, px, py, cell, cell, rad);
            ctx.fill();
            ctx.fillStyle = 'rgba(' + accentRgb + ', ' + (state.heat[idx] * 0.55).toFixed(3) + ')';
            roundRect(ctx, px, py, cell, cell, rad);
            ctx.fill();
          } else {
            ctx.fillStyle = offCol;
            roundRect(ctx, px, py, cell, cell, rad);
            ctx.fill();
          }
        }
      }

      /* 静态点阵：仅在指针涟漪衰减或真实音乐播放（FFT）时继续逐帧，空闲不循环、不闪烁 */
      if (!reduceMotion && document.visibilityState === 'visible' && (anyHot || state.pointer.active || musicPlaying)) {
        state.raf = requestAnimationFrame(draw);
      } else {
        state.raf = 0;
      }
    }

    function ensureLoop() {
      if (!state.raf && !reduceMotion) {
        state.raf = requestAnimationFrame(draw);
      }
    }

    if (mode === 'hero') {
      canvas.addEventListener('pointermove', function (e) {
        var r = canvas.getBoundingClientRect();
        state.pointer.active = true;
        state.pointer.cx = (e.clientX - r.left - state.ox) / state.pitch;
        state.pointer.cy = (e.clientY - r.top - state.oy) / state.pitch;
        if (hudCoords) {
          var gx = Math.max(0, Math.min(state.cols - 1, Math.floor(state.pointer.cx)));
          var gy = Math.max(0, Math.min(state.rows - 1, Math.floor(state.pointer.cy)));
          hudCoords.textContent = 'POS · ' + (gx < 10 ? '0' : '') + gx + ',' + (gy < 10 ? '0' : '') + gy;
        }
        ensureLoop();
      });
      canvas.addEventListener('pointerleave', function () {
        state.pointer.active = false;
        if (hudCoords) hudCoords.textContent = 'LED · ' + state.cols + '×' + state.rows;
      });
    }

    layout();
    var ctrl = {
      mode: mode,
      layout: layout,
      draw: function () { draw(performance.now()); },
      setMusicState: function (patch) {
        if (!patch || typeof patch !== 'object') return;
        var wasActive = !!state.music.active;
        Object.keys(patch).forEach(function (k) { state.music[k] = patch[k]; });
        if (state.music.active && !wasActive) layout();
        syncMusicHud();
        if (state.music.active) ensureLoop();
        else draw(performance.now());
      }
    };
    ledInstances.push(ctrl);
    if (mode === 'hero' || !window.MXStageLed) window.MXStageLed = ctrl;
  }

  /* 2. 左下与顶栏方形 Logo 点阵渲染 */
  function drawLogoCanvas(canvas) {
    var text = (canvas.getAttribute('data-mx-logo') || 'M').trim().slice(0, 2);
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var size = canvas.clientWidth || Number(canvas.getAttribute('width')) || 40;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    var bmp = textToBitmap(text, 7, 7);
    var gridN = Math.max(7, bmp.cols, bmp.rows);
    var pitch = size / gridN;
    var gap = Math.max(1, Math.floor(pitch * 0.26));
    var cell = Math.max(2, pitch - gap);
    var offCol = cssVar('--mx-cell-off', '#1c1c21');
    var accentRgb = cssVar('--mx-accent-rgb', '167, 139, 250');

    var startC = Math.floor((gridN - bmp.cols) / 2);
    var startR = Math.floor((gridN - bmp.rows) / 2);

    for (var r = 0; r < gridN; r++) {
      for (var c = 0; c < gridN; c++) {
        var bc = c - startC;
        var br = r - startR;
        var lit = bc >= 0 && bc < bmp.cols && br >= 0 && br < bmp.rows && bmp.grid[br][bc];
        ctx.fillStyle = lit ? ('rgb(' + accentRgb + ')') : offCol;
        roundRect(ctx, c * pitch + gap * 0.5, r * pitch + gap * 0.5, cell, cell, Math.max(1, cell * 0.28));
        ctx.fill();
      }
    }
  }

  /* 2b. 信息栏 LED 点阵面板：真实圆角方格 LED 阵底，图片/文字正常叠放其上；播放态由真实音频 FFT 点亮 */
  var matrixPanels = [];
  var matrixRaf = 0;
  var matrixLast = 0;

  function matrixHash01(c, r) {
    var h = Math.imul(c * 374761393 + r * 668265263, 1274126177) >>> 0;
    h ^= h >>> 13;
    return ((Math.imul(h, 1274126177) >>> 0) % 10000) / 10000;
  }

  function drawMatrixPanel(canvas) {
    if (!canvas || !canvas.isConnected) return;
    var rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var bw = Math.round(rect.width * dpr);
    var bh = Math.round(rect.height * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var w = rect.width;
    var h = rect.height;
    var bg = cssVar('--mx-bg', '#09090b');
    var offCol = cssVar('--mx-cell-off', '#1c1c21');
    var accentRgb = cssVar('--mx-accent-rgb', '167, 139, 250');
    var isLight = document.documentElement.getAttribute('data-mx-theme') === 'light';
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    var pitch = w < 520 ? 9 : 10.5;
    var gap = pitch >= 10 ? 3.4 : 3;
    var cell = pitch - gap;
    var rad = Math.max(1.6, cell * 0.3);
    var cols = Math.max(4, Math.floor((w - 12) / pitch));
    var rows = Math.max(2, Math.floor((h - 10) / pitch));
    var ox = (w - cols * pitch + gap) / 2;
    var oy = (h - rows * pitch + gap) / 2;

    /* 全站唯一 LED 点阵面板：首页主图下方的头像信息栏；播放态由真实音频 FFT 点亮 */
    var eng = window.__MXMusicEngine;
    var audio = eng && eng.audio;
    var playing = !!(audio && !audio.paused && !audio.ended && typeof eng.getSpectrum === 'function');
    var levels = playing ? eng.getSpectrum(cols) : null;
    var peaks = canvas._mxPeaks;
    var holds = canvas._mxHolds;
    if (!peaks || peaks.length !== cols) {
      peaks = canvas._mxPeaks = new Float32Array(cols);
      holds = canvas._mxHolds = new Uint16Array(cols);
    }
    if (levels) {
      for (var pc = 0; pc < cols; pc++) {
        var lv = Math.max(0, Math.min(0.95, levels[pc] || 0));
        var rv = lv * (rows * 0.9);
        if (rv >= peaks[pc]) {
          peaks[pc] = rv;
          holds[pc] = 14;
        } else if (holds[pc] > 0) {
          holds[pc] -= 1;
        } else {
          peaks[pc] = Math.max(0, peaks[pc] - 0.14);
        }
      }
    }

    var accentArr = accentRgb.split(',').map(function (n) { return parseInt(n, 10) || 0; });
    var isCyan = accentArr[2] > 220 && accentArr[0] < 100;
    var comp = isCyan ? [244, 114, 182] : [56, 189, 248];

    for (var r = 0; r < rows; r++) {
      var py = oy + r * pitch;
      var fromBottom = rows - 1 - r;
      for (var c = 0; c < cols; c++) {
        var px = ox + c * pitch;
        ctx.fillStyle = offCol;
        roundRect(ctx, px, py, cell, cell, rad);
        ctx.fill();

        var n = matrixHash01(c, r);
        var x = cols > 1 ? c / (cols - 1) : 0;
        var lit = false;
        var alpha = 0;
        var rgb = accentRgb;
        if (levels) {
          var barH = (levels[c] || 0) * rows * 0.9;
          var peakRow = Math.round(peaks[c]);
          if (fromBottom < barH) {
            lit = true;
            alpha = 0.28 + (fromBottom / Math.max(1, rows)) * 0.5;
          } else if (peakRow > 0 && fromBottom === peakRow) {
            lit = true;
            alpha = 0.9;
            rgb = isLight ? accentRgb : '244, 244, 250';
          } else if (n < 0.03) {
            lit = true;
            alpha = 0.13;
          }
        } else {
          /* 待机静态点阵：固定图样，不随时间波动/扫光，避免一闪一闪 */
          var wave = 0.5 + 0.5 * Math.sin(c * 0.34 - r * 0.62);
          var density = 0.035 + 0.38 * Math.pow(x, 2.6) * (0.55 + 0.45 * wave);
          if (n < density) {
            lit = true;
            var edge = Math.min(1, (density - n) / Math.max(0.001, density));
            alpha = 0.2 + edge * 0.32 + (fromBottom / Math.max(1, rows)) * 0.06;
            if (x > 0.55 && n > 0.16) {
              var mixT = Math.min(1, (x - 0.55) * 1.4) * 0.55;
              rgb = Math.round(accentArr[0] * (1 - mixT) + comp[0] * mixT) + ',' +
                    Math.round(accentArr[1] * (1 - mixT) + comp[1] * mixT) + ',' +
                    Math.round(accentArr[2] * (1 - mixT) + comp[2] * mixT);
            }
          }
        }
        if (lit) {
          if (isLight) alpha *= 1.18;
          alpha = Math.min(isLight ? 0.92 : 0.95, alpha);
          ctx.fillStyle = 'rgba(' + rgb + ', ' + alpha.toFixed(3) + ')';
          roundRect(ctx, px, py, cell, cell, rad);
          ctx.fill();
          if (cell >= 6.5) {
            ctx.fillStyle = isLight ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.16)';
            roundRect(ctx, px + 1.1, py + 1.1, cell - 2.2, Math.max(1.2, cell * 0.3), Math.max(1, rad - 1));
            ctx.fill();
          }
        }
      }
    }
  }

  function matrixPanelPlaying() {
    var eng = window.__MXMusicEngine;
    var audio = eng && eng.audio;
    return !!(audio && !audio.paused && !audio.ended && typeof eng.getSpectrum === 'function');
  }

  function tickMatrixPanels(now) {
    matrixRaf = 0;
    var live = false;
    for (var i = 0; i < matrixPanels.length; i++) {
      if (matrixPanels[i] && matrixPanels[i].isConnected) { live = true; break; }
    }
    if (!live) return;
    if (!matrixPanelPlaying()) {
      matrixPanels.forEach(function (cv) { drawMatrixPanel(cv); });
      return;
    }
    if (!document.hidden && (!matrixLast || now - matrixLast >= 33)) {
      matrixLast = now;
      matrixPanels.forEach(function (cv) { drawMatrixPanel(cv); });
    }
    var reduced = false;
    try { reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) {}
    if (!reduced) matrixRaf = requestAnimationFrame(tickMatrixPanels);
  }

  window.MXRefreshMatrixPanels = function () {
    matrixPanels = Array.prototype.slice.call(document.querySelectorAll('[data-mx-dock-matrix]'));
    matrixPanels.forEach(function (cv) { drawMatrixPanel(cv); });
    var reduced = false;
    try { reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) {}
    if (!matrixRaf && matrixPanels.length && !reduced && matrixPanelPlaying()) matrixRaf = requestAnimationFrame(tickMatrixPanels);
  };

  function initMatrixPanels() {
    window.MXRefreshMatrixPanels();
  }

  /* 3. 无封面卡片右侧点阵分类字标 */
  function drawGlyphBadges() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-mx-glyph]'), function (host) {
      var ch = (host.getAttribute('data-mx-glyph') || 'M').trim().slice(0, 1);
      var canvas = host.querySelector('canvas');
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.width = 44;
        canvas.height = 44;
        host.appendChild(canvas);
      }
      var card = host.closest('[data-mx-dither-card]');
      var hue = (card && card.style.getPropertyValue('--mx-card-hue')) || cssVar('--mx-accent-rgb', '167, 139, 250');
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var size = 44;
      canvas.width = size * dpr;
      canvas.height = size * dpr;
      var ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      var bmp = textToBitmap(ch, 7, 7);
      var n = Math.max(7, bmp.cols, bmp.rows);
      var pitch = size / n;
      var gap = 1.4;
      var cell = Math.max(2, pitch - gap);
      var offCol = cssVar('--mx-cell-off', '#1c1c21');
      var sc = Math.floor((n - bmp.cols) / 2);
      var sr = Math.floor((n - bmp.rows) / 2);

      for (var r = 0; r < n; r++) {
        for (var c = 0; c < n; c++) {
          var bc = c - sc;
          var br = r - sr;
          var lit = bc >= 0 && bc < bmp.cols && br >= 0 && br < bmp.rows && bmp.grid[br][bc];
          ctx.fillStyle = lit ? ('rgb(' + hue + ')') : offCol;
          roundRect(ctx, c * pitch + gap * 0.5, r * pitch + gap * 0.5, cell, cell, 1.4);
          ctx.fill();
        }
      }
    });
  }

  /* 4. 卡片右侧有机离散像素消散阵（精准对标图 1 React / Vite / Notion / GitHub 右半部像素群） */
  function buildDitherCards() {
    var isLight = document.documentElement.getAttribute('data-mx-theme') === 'light';
    Array.prototype.forEach.call(document.querySelectorAll('[data-mx-dither-card]'), function (card, cardIdx) {
      var catKey = card.getAttribute('data-mx-cat') || 'default';
      var seedStr = card.getAttribute('data-mx-seed') || catKey;
      /* 按文章 seed 混色，使相邻卡片呈现图 1 般克制丰富的冷青/薰衣草/翡翠/琥珀点阵色群 */
      var hue = HUE_PALETTE[(hashStr(seedStr) + cardIdx) % HUE_PALETTE.length];
      var hueStr = hue[0] + ', ' + hue[1] + ', ' + hue[2];
      card.style.setProperty('--mx-card-hue', hueStr);

      var host = card.querySelector('.mx-card-dither');
      if (!host) return;
      var rand = mulberry32(hashStr(seedStr + ':' + catKey));
      var cols = 28;
      var rows = card.classList.contains('mx-pill-row') ? 5 : 12;
      var pitch = 8.5;
      var cell = 6.4;
      var w = cols * pitch;
      var h = rows * pitch;
      var rects = [];

      for (var r = 0; r < rows; r++) {
        for (var c = 0; c < cols; c++) {
          var t = c / (cols - 1); /* 0=左边界(最稀疏), 1=右边界(最密实) */
          var edgeBias = Math.pow(t, 1.8);
          var noise = rand();
          /* 右侧呈密集群落，越往左逐渐碎裂成离散单颗像素 */
          if (noise < edgeBias * 0.94 + (t > 0.74 ? 0.14 : 0)) {
            var baseAlpha = (0.09 + edgeBias * (isLight ? 0.36 : 0.46)) * (0.45 + rand() * 0.75);
            if (t > 0.78 && rand() > 0.62) baseAlpha = Math.min(isLight ? 0.5 : 0.66, baseAlpha * 1.32);
            var x = (c * pitch + 0.8).toFixed(1);
            var y = (r * pitch + 0.8).toFixed(1);
            rects.push('<rect x="' + x + '" y="' + y + '" width="' + cell + '" height="' + cell + '" rx="1.6" fill="rgba(' + hueStr + ',' + baseAlpha.toFixed(3) + ')"/>');
          } else if (t > 0.56 && rand() < 0.4) {
            /* 休眠暗格底纹点缀 */
            var dx = (c * pitch + 0.8).toFixed(1);
            var dy = (r * pitch + 0.8).toFixed(1);
            var dAlpha = isLight ? 0.065 : 0.095;
            rects.push('<rect x="' + dx + '" y="' + dy + '" width="' + cell + '" height="' + cell + '" rx="1.6" fill="rgba(160,160,175,' + dAlpha + ')"/>');
          }
        }
      }

      host.innerHTML = '<svg viewBox="0 0 ' + w.toFixed(1) + ' ' + h.toFixed(1) + '" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">' + rects.join('') + '</svg>';
    });
  }

  /* 5. TriM3 同款首页列表菜单（默认态 ↔ 分类态无刷新局部切换 + 横向拖拽滚动） */
  var postsCachePromise = null;
  var momentsCachePromise = null;

  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtShortDate(raw) {
    var s = String(raw || '').slice(0, 10);
    return s ? s.replace(/-/g, '.') : '';
  }

  function fetchAllPosts() {
    if (!postsCachePromise) {
      postsCachePromise = fetch('/api/v1/posts?pageSize=200', { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          var d = j && j.data;
          return Array.isArray(d) ? d : ((d && d.items) || []);
        })
        .catch(function () { postsCachePromise = null; return []; });
    }
    return postsCachePromise;
  }

  function fetchMoments() {
    if (!momentsCachePromise) {
      momentsCachePromise = fetch('/api/v1/moments?pageSize=30', { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          var d = j && j.data;
          return Array.isArray(d) ? d : ((d && d.items) || []);
        })
        .catch(function () { momentsCachePromise = null; return []; });
    }
    return momentsCachePromise;
  }

  function renderPostCardHtml(p) {
    var url = p.url || p.permalink || p.route || ('/post/' + encodeURIComponent(p.slug || p.id || ''));
    var slug = p.slug || p.id || 'post';
    var catSlug = p.category_slug || 'default';
    var catName = p.category_name || '';
    var excerpt = String(p.excerpt || '').replace(/\s+/g, ' ').trim();
    if (excerpt.length > 140) excerpt = excerpt.slice(0, 140) + '…';
    var cover = p.cover_image || '';
    var rightHtml = cover
      ? '<a class="mx-card-thumb" href="' + escHtml(url) + '" tabindex="-1" aria-hidden="true"><img src="' + escHtml(cover) + '" alt="' + escHtml(p.title || '') + '" loading="lazy" decoding="async"></a>'
      : '<a class="mx-card-badge" href="' + escHtml(url) + '" tabindex="-1" aria-hidden="true" data-mx-glyph="' + escHtml(catName || '文') + '"></a>';
    return '<article class="mx-card' + (cover ? ' has-cover' : '') + '" data-mx-dither-card data-mx-seed="' + escHtml(slug) + '" data-mx-cat="' + escHtml(catSlug) + '">' +
      '<div class="mx-card-dither" aria-hidden="true"></div>' +
      '<div class="mx-card-body">' +
        '<div class="mx-card-meta">' +
          '<time class="mx-mono">' + escHtml(fmtShortDate(p.published_at || p.created_at || p.date)) + '</time>' +
          (catName ? '<a class="mx-cat-chip" href="/category/' + escHtml(catSlug) + '">' + escHtml(catName) + '</a>' : '') +
          (p.sticky ? '<span class="mx-pin-chip">置顶</span>' : '') +
          (p.view_count ? '<span class="mx-mono mx-muted">' + Number(p.view_count) + ' 阅读</span>' : '') +
        '</div>' +
        '<h2 class="mx-card-title"><a href="' + escHtml(url) + '">' + escHtml(p.title || '') + '</a></h2>' +
        (excerpt ? '<p class="mx-card-excerpt">' + escHtml(excerpt) + '</p>' : '') +
      '</div>' +
      rightHtml +
    '</article>';
  }

  function renderMomentCardHtml(m) {
    var imgs = Array.isArray(m.images) && m.images.length
      ? '<div class="mx-moment-imgs">' + m.images.map(function (src) {
          return '<a href="' + escHtml(src) + '" target="_blank" rel="noopener"><img src="' + escHtml(src) + '" alt="" loading="lazy" decoding="async"></a>';
        }).join('') + '</div>'
      : '';
    var body = escHtml(m.content || '').replace(/\n/g, '<br>');
    return '<article class="mx-moment-card" data-moment-id="' + escHtml(m.id || '') + '" data-mx-dither-card data-mx-seed="m-' + escHtml(m.id || '') + '" data-mx-cat="moments">' +
      '<div class="mx-card-dither" aria-hidden="true"></div>' +
      '<header class="mx-moment-head">' +
        '<strong>' + escHtml(m.author || '薄荷') + '</strong>' +
        '<time class="mx-mono mx-muted">' + escHtml(String(m.created_at || '').slice(0, 16).replace(/-/g, '.')) + '</time>' +
        (m.location ? '<span class="mx-cat-chip">' + escHtml(m.location) + '</span>' : '') +
        (m.mood ? '<span class="mx-cat-chip">' + escHtml(m.mood) + '</span>' : '') +
      '</header>' +
      '<div class="mx-moment-body">' + body + '</div>' +
      imgs +
      '<footer class="mx-moment-foot">' +
        '<span class="mx-action-pill">♥ ' + Number(m.likes || 0) + '</span>' +
        '<span class="mx-mono mx-muted">' + Number(m.comment_count || 0) + ' 条评论</span>' +
      '</footer>' +
    '</article>';
  }

  function bindListMenu() {
    var nav = document.querySelector('[data-mx-list-menu]');
    if (!nav) return;

    /* 横向拖拽 + 滚轮横向滚动（完整对齐 TriM3 main.js:208-247） */
    Array.prototype.forEach.call(nav.querySelectorAll('.mx-list-menu-inner'), function (el) {
      var drag = { down: false, moved: false, startX: 0, startLeft: 0 };
      el.addEventListener('mousedown', function (e) {
        if (e.button !== 0 || (e.target && e.target.closest && e.target.closest('a'))) return;
        drag.down = true;
        drag.moved = false;
        drag.startX = e.pageX;
        drag.startLeft = el.scrollLeft;
      });
      window.addEventListener('mousemove', function (e) {
        if (!drag.down) return;
        var dx = e.pageX - drag.startX;
        if (Math.abs(dx) > 4) {
          drag.moved = true;
          el.classList.add('is-dragging');
        }
        el.scrollLeft = drag.startLeft - dx;
      });
      window.addEventListener('mouseup', function () {
        if (!drag.down) return;
        drag.down = false;
        setTimeout(function () { el.classList.remove('is-dragging'); }, 30);
      });
      el.addEventListener('wheel', function (e) {
        if (el.scrollWidth <= el.clientWidth) return;
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault();
          el.scrollLeft += e.deltaY;
        }
      }, { passive: false });
    });

    /* 首页支持 TriM3 特色：局部无刷新切换（Hero 与列表菜单不动，仅下方内容区直接加载对应模板页） */
    var homeList = document.querySelector('[data-mx-home-list]');
    if (!homeList) return;
    var initialHomeHtml = homeList.innerHTML;
    var initialTitle = document.title;
    var menuDef = nav.querySelector('[data-mx-menu-default]');
    var menuPosts = nav.querySelector('[data-mx-menu-posts]');
    var menuMoments = nav.querySelector('[data-menu-moments]');
    var reqSeq = 0;
    var tplCache = {};
    var pagesScriptPromise = null;

    function ensurePagesScript() {
      if (typeof window.MXBootPages === 'function') return Promise.resolve();
      if (pagesScriptPromise) return pagesScriptPromise;
      pagesScriptPromise = new Promise(function (resolve) {
        var s = document.createElement('script');
        s.src = '/themes/matrix/assets/pages.js?v=1.10.4';
        s.async = false;
        s.onload = function () { resolve(); };
        s.onerror = function () { resolve(); };
        document.body.appendChild(s);
      });
      return pagesScriptPromise;
    }

    function cleanupInline() {
      if (typeof window.MXCleanupPages === 'function') {
        try { window.MXCleanupPages(); } catch (_) {}
      }
    }

    function triggerInlineEnter() {
      homeList.classList.remove('is-inline-enter');
      void homeList.offsetWidth;
      homeList.classList.add('is-inline-enter');
    }

    function setActiveIn(container, matchFn) {
      if (!container) return;
      Array.prototype.forEach.call(container.querySelectorAll('.mx-menu-item'), function (a) {
        var on = !!matchFn(a);
        a.classList.toggle('is-active', on);
        if (on) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      });
    }

    function showMode(mode) {
      if (mode === 'posts' && menuPosts) {
        if (menuDef) menuDef.hidden = true;
        if (menuMoments) menuMoments.hidden = true;
        menuPosts.hidden = false;
      } else if (mode === 'moments' && menuMoments) {
        if (menuDef) menuDef.hidden = true;
        if (menuPosts) menuPosts.hidden = true;
        menuMoments.hidden = false;
      } else {
        if (menuPosts) menuPosts.hidden = true;
        if (menuMoments) menuMoments.hidden = true;
        if (menuDef) menuDef.hidden = false;
      }
    }

    function normMenuPath(href) {
      try {
        return new URL(href, location.origin).pathname.replace(/\/+$/, '') || '/';
      } catch (_) {
        return '';
      }
    }

    function momentsPath() {
      var all = menuMoments && menuMoments.querySelector('[data-mx-moments-all]');
      return normMenuPath(all ? (all.getAttribute('href') || '') : '/moments');
    }

    function isMomentsHref(href) {
      return normMenuPath(href) === momentsPath();
    }

    function momentsCatOf(href) {
      try {
        return new URL(href, location.origin).searchParams.get('cat') || '';
      } catch (_) {
        return '';
      }
    }

    function restoreHome(pushHistory) {
      reqSeq++;
      cleanupInline();
      showMode('default');
      setActiveIn(menuDef, function (a) { return a.getAttribute('data-mx-mode') === 'home' || a.getAttribute('data-mx-tab') === 'home'; });
      homeList.innerHTML = initialHomeHtml;
      document.title = initialTitle;
      if (pushHistory && location.pathname !== '/') {
        try { history.pushState({ mxInline: 'home' }, '', '/'); } catch (_) {}
      }
      triggerInlineEnter();
      buildDitherCards();
      drawGlyphBadges();
    }

    function openPostsMode(catSlug, pushHistory) {
      var mySeq = ++reqSeq;
      cleanupInline();
      showMode('posts');
      if (catSlug) {
        setActiveIn(menuPosts, function (a) { return a.getAttribute('data-mx-cat-tab') === catSlug; });
      } else {
        setActiveIn(menuPosts, function (a) { return a.getAttribute('data-mx-tab') === 'posts'; });
      }
      fetchAllPosts().then(function (items) {
        if (mySeq !== reqSeq) return;
        var list = catSlug ? items.filter(function (p) { return (p.category_slug || '') === catSlug; }) : items.slice(0, 30);
        if (!list.length) {
          homeList.innerHTML = '<div class="mx-empty"><p>' + (catSlug ? '该分类下暂无文章。' : '还没有发布的文章。') + '</p></div>';
          return;
        }
        homeList.innerHTML = '<section class="mx-feed" aria-label="' + (catSlug ? '分类文章' : '全部文章') + '">' + list.map(renderPostCardHtml).join('') + '</section>';
        triggerInlineEnter();
        buildDitherCards();
        drawGlyphBadges();
        if (pushHistory) {
          var targetUrl = catSlug ? ('/category/' + encodeURIComponent(catSlug)) : '/';
          try { history.pushState({ mxInline: 'posts', cat: catSlug || '' }, '', targetUrl); } catch (_) {}
        }
      });
    }

    function extractTemplateFragment(html, href, fallbackLabel) {
      var doc = new DOMParser().parseFromString(html, 'text/html');
      var title = (doc.querySelector('title') && doc.querySelector('title').textContent) || fallbackLabel || document.title;
      var main = doc.querySelector('main.mx-main') || doc.querySelector('main');
      if (!main) return null;
      var bannerBar = main.querySelector('.mx-banner-bar');
      var countNode = bannerBar && bannerBar.querySelector('[data-mx-articles-count],[data-mx-gallery-count],[data-mx-media-count],[data-mx-friends-count],[data-mx-moments-count],[data-mx-music-status],[data-mx-videos-count],[data-mx-archive-count]');
      var headingText = (bannerBar && bannerBar.querySelector('.mx-banner-title') && bannerBar.querySelector('.mx-banner-title').textContent.trim()) || fallbackLabel || '';
      var clone = main.cloneNode(true);
      var dupBanner = clone.querySelector('.mx-banner');
      if (dupBanner) dupBanner.remove();
      var dupInnerMenu = clone.querySelector('.mx-menu-bar--inner');
      if (dupInnerMenu) dupInnerMenu.remove();
      var barHtml = '<div class="mx-inline-head">' +
        '<div class="mx-inline-head__l"><span class="mx-inline-dot" aria-hidden="true"></span><strong>' + escHtml(headingText) + '</strong>' +
        (countNode ? countNode.outerHTML : '') + '</div>' +
        '<a class="mx-inline-ext mx-mono" href="' + escHtml(href) + '" data-mx-hard-nav="1">独立页 ↗</a>' +
      '</div>';
      return {
        title: title,
        html: '<div class="mx-inline-tpl">' + barHtml + clone.innerHTML + '</div>',
        hasTplScript: !!clone.querySelector('[data-mx-page]')
      };
    }

    function loadInlineTemplate(href, label, pushHistory) {
      var mySeq = ++reqSeq;
      cleanupInline();
      var isMoments = isMomentsHref(href);
      var mCat = isMoments ? momentsCatOf(href) : '';
      if (isMoments) {
        showMode('moments');
        setActiveIn(menuMoments, function (a) {
          if (a.hasAttribute('data-mx-moments-all')) return !mCat;
          return !!mCat && a.getAttribute('data-mx-moments-cat') === mCat;
        });
      } else {
        showMode('default');
        setActiveIn(menuDef, function (a) {
          return (a.getAttribute('href') || '').replace(/\/+$/, '') === href.replace(/\/+$/, '');
        });
      }
      homeList.innerHTML = '<div class="mx-inline-loading"><span class="mx-inline-dot"></span><span class="mx-mono">正在加载「' + escHtml(label || '模板') + '」…</span></div>';

      var loader = tplCache[href]
        ? Promise.resolve(tplCache[href])
        : fetch(href, { credentials: 'same-origin' }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.text();
          }).then(function (html) {
            tplCache[href] = html;
            return html;
          });

      loader.then(function (html) {
        if (mySeq !== reqSeq) return;
        var frag = extractTemplateFragment(html, href, label);
        if (!frag) { location.href = href; return; }
        homeList.innerHTML = frag.html;
        document.title = frag.title;
        if (pushHistory && location.pathname !== href) {
          try { history.pushState({ mxInline: 'template', href: href, label: label }, '', href); } catch (_) {}
        }
        triggerInlineEnter();
        buildDitherCards();
        drawGlyphBadges();
        window.MXRefreshMatrixPanels();
        if (frag.hasTplScript) {
          ensurePagesScript().then(function () {
            if (mySeq !== reqSeq) return;
            if (typeof window.MXBootPages === 'function') window.MXBootPages(homeList);
          });
        }
      }).catch(function () {
        if (mySeq !== reqSeq) return;
        location.href = href;
      });
    }

    window.addEventListener('popstate', function (ev) {
      var st = ev.state;
      if (!st || !st.mxInline || st.mxInline === 'home') {
        restoreHome(false);
      } else if (st.mxInline === 'posts') {
        openPostsMode(st.cat || '', false);
      } else if (st.mxInline === 'template' && st.href) {
        loadInlineTemplate(st.href, st.label || '', false);
      }
    });

    nav.addEventListener('click', function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      var link = e.target && e.target.closest ? e.target.closest('.mx-menu-item') : null;
      if (!link) return;
      var href = String(link.getAttribute('href') || '').trim();
      var tab = link.getAttribute('data-mx-tab');
      var mode = link.getAttribute('data-mx-mode') || '';
      var catSlug = link.getAttribute('data-mx-cat-tab');
      var label = (link.textContent || '').trim();

      if (mode === 'link' || /^https?:\/\//i.test(href)) return;

      /* 首页：切回默认菜单与原始首页文章流 */
      if (mode === 'home' || tab === 'home') {
        e.preventDefault();
        restoreHome(true);
        return;
      }

      /* 文章：切入 TriM3 分类态（首页 + 文章[高亮] + 分类计数列表），原地展示全部文章 */
      if (mode === 'posts' || tab === 'posts') {
        e.preventDefault();
        openPostsMode('', true);
        return;
      }

      /* 分类项：保持分类态菜单，高亮该分类并原地筛选出该分类文章 */
      if (catSlug) {
        e.preventDefault();
        openPostsMode(catSlug, true);
        return;
      }

      /* 说说与说说分类：切入 TriM3 说说分类态（首页 + 说说[高亮] + 说说分类计数列表），原地加载对应说说列表 */
      if (href && href.charAt(0) === '/' && isMomentsHref(href)) {
        e.preventDefault();
        loadInlineTemplate(href, label || '说说', true);
        return;
      }

      /* 其余站内模板页（相册 / 视频 / 音乐 / 豆瓣 / 番剧 / 友链 / 说说 / 归档 / 关于 等）：首页原地无刷新加载模板内容 */
      if (href && href.charAt(0) === '/') {
        e.preventDefault();
        loadInlineTemplate(href, label, true);
      }
    });
  }

  /* 6. 明暗切换、快捷搜索、复制链接与评论回复 */
  function bindInteractions() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-mx-theme-toggle]'), function (btn) {
      btn.addEventListener('click', function () {
        var cur = document.documentElement.getAttribute('data-mx-theme') === 'light' ? 'light' : 'dark';
        var next = cur === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-mx-theme', next);
        try { localStorage.setItem('matrix-theme', next); } catch (_) {}
        var meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', next === 'dark' ? '#09090b' : '#f3f3f6');
        /* 立刻重绘所有点阵画布与卡片像素阵 */
        ledInstances.forEach(function (inst) { inst.draw(); });
        Array.prototype.forEach.call(document.querySelectorAll('[data-mx-logo]'), drawLogoCanvas);
        window.MXRefreshMatrixPanels();
        buildDitherCards();
        drawGlyphBadges();
      });
    });

    var searchOpen = document.querySelector('[data-mx-search-open]');
    var searchDrawer = document.querySelector('[data-mx-search-drawer]');
    var searchModal = document.querySelector('[data-mx-search-modal]');

    function openSearchModal() {
      if (!searchModal) return;
      searchModal.hidden = false;
      var inp = searchModal.querySelector('input[type="search"]');
      if (inp) { inp.focus(); inp.select(); }
    }
    function closeSearchModal() {
      if (!searchModal) return;
      searchModal.hidden = true;
    }

    Array.prototype.forEach.call(document.querySelectorAll('[data-mx-search-modal-open]'), function (btn) {
      btn.addEventListener('click', openSearchModal);
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-mx-search-modal-close]'), function (btn) {
      btn.addEventListener('click', closeSearchModal);
    });

    if (searchOpen && searchDrawer) {
      searchOpen.addEventListener('click', function () {
        var willOpen = searchDrawer.hidden;
        searchDrawer.hidden = !willOpen;
        searchOpen.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        if (willOpen) {
          var inp = searchDrawer.querySelector('input[type="search"]');
          if (inp) inp.focus();
        }
      });
    }

    document.addEventListener('keydown', function (e) {
      var tag = (document.activeElement && document.activeElement.tagName) || '';
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(tag)) {
        e.preventDefault();
        if (searchDrawer && window.scrollY < 260) {
          searchDrawer.hidden = false;
          if (searchOpen) searchOpen.setAttribute('aria-expanded', 'true');
          var inp = searchDrawer.querySelector('input[type="search"]');
          if (inp) inp.focus();
        } else if (searchModal) {
          openSearchModal();
        }
      } else if (e.key === 'Escape') {
        if (searchModal && !searchModal.hidden) closeSearchModal();
        if (searchDrawer && !searchDrawer.hidden) {
          searchDrawer.hidden = true;
          if (searchOpen) searchOpen.setAttribute('aria-expanded', 'false');
        }
      }
    });

    /* 悬浮左侧点阵主菜单导轨：首页一向下滚动即刻显现（回顶隐退），内页因无顶部导航直接常驻显示 */
    var floatRail = document.querySelector('[data-mx-float-rail]');
    if (floatRail) {
      var heroCard = document.querySelector('.mx-hero-card');
      var scrollTick = 0;
      var syncFloatRail = function () {
        scrollTick = 0;
        var y = window.scrollY || window.pageYOffset || 0;
        var show = heroCard ? (y > 12) : true;
        floatRail.classList.toggle('is-visible', show);
        floatRail.setAttribute('aria-hidden', show ? 'false' : 'true');
      };
      window.addEventListener('scroll', function () {
        if (!scrollTick) scrollTick = requestAnimationFrame(syncFloatRail);
      }, { passive: true });
      window.addEventListener('resize', function () {
        if (!scrollTick) scrollTick = requestAnimationFrame(syncFloatRail);
      }, { passive: true });
      syncFloatRail();
    }

    Array.prototype.forEach.call(document.querySelectorAll('[data-mx-back-top]'), function (btn) {
      btn.addEventListener('click', function () {
        window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll('[data-mx-copy]'), function (btn) {
      btn.addEventListener('click', function () {
        var url = btn.getAttribute('data-mx-copy') || location.href;
        try { url = new URL(url, location.origin).href; } catch (_) {}
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(function () {
            var old = btn.textContent;
            btn.textContent = '已复制';
            setTimeout(function () { btn.textContent = old; }, 1600);
          }).catch(function () {});
        }
      });
    });

    /* 评论回复绑定 */
    var form = document.querySelector('.lill-comment-form');
    if (form) {
      var parentInput = form.querySelector('input[name="parentId"]');
      var replyBar = form.querySelector('.comment-reply-target');
      var replySpan = replyBar ? replyBar.querySelector('span') : null;
      var cancelBtn = form.querySelector('.comment-cancel-reply');
      Array.prototype.forEach.call(document.querySelectorAll('.comment-reply-btn'), function (b) {
        b.addEventListener('click', function () {
          if (parentInput) parentInput.value = b.getAttribute('data-comment-id') || '';
          if (replySpan) replySpan.textContent = '回复 @' + (b.getAttribute('data-comment-author') || '');
          if (replyBar) replyBar.hidden = false;
          var ta = form.querySelector('textarea');
          if (ta) ta.focus();
        });
      });
      if (cancelBtn) {
        cancelBtn.addEventListener('click', function () {
          if (parentInput) parentInput.value = '';
          if (replyBar) replyBar.hidden = true;
        });
      }
    }
  }

  function hydrateCustomNav() {
    var rail = document.querySelector('[data-mx-float-rail]');
    var listMenu = document.querySelector('[data-mx-list-menu]');
    var curPath = (location.pathname || '/').replace(/\/+$/, '') || '/';
    function normPath(u) { return String(u || '').trim().replace(/\/+$/, '') || '/'; }
    function isCurrent(href) {
      if (!href || href.indexOf('http') === 0) return false;
      return normPath(href) === curPath;
    }

    // 1) 文章列表上方菜单（独立配置 listMenuItems，支持首页原地无刷新加载模板）
    var listRaw = String((listMenu && listMenu.getAttribute('data-mx-list-menu-raw')) || '').trim();
    var defWrap = listMenu && listMenu.querySelector('[data-mx-menu-default]');
    if (defWrap && listRaw && listRaw.charAt(0) === '[') {
      var lItems = null;
      try { lItems = JSON.parse(listRaw); } catch (_) { lItems = null; }
      if (Array.isArray(lItems) && lItems.length) {
        defWrap.innerHTML = lItems.map(function (it) {
          var label = String(it.label || '').trim() || '未命名';
          var href = String(it.href || '').trim() || '/';
          var mode = String(it.mode || 'template').trim();
          var tabAttr = mode === 'home' ? ' data-mx-tab="home"' : mode === 'posts' ? ' data-mx-tab="posts"' : '';
          var active = isCurrent(href);
          var ext = (mode === 'link' && /^https?:\/\//i.test(href)) ? ' target="_blank" rel="noopener noreferrer"' : '';
          return '<a class="mx-menu-item' + (mode === 'posts' ? ' is-posts' : '') + (active ? ' is-active' : '') + '" href="' + escHtml(href) + '"' + tabAttr + ' data-mx-mode="' + escHtml(mode) + '"' + ext + '>' + escHtml(label) + '</a>';
        }).join('');
      }
    }

    // 2) 左侧悬浮主菜单（独立配置 navMenuItems，支持二级子菜单）
    var railRaw = String((rail && rail.getAttribute('data-mx-nav-raw')) || '').trim();
    var railNav = rail && rail.querySelector('[data-mx-rail-nav]');
    if (railNav && railRaw && railRaw.charAt(0) === '[') {
      var rItems = null;
      try { rItems = JSON.parse(railRaw); } catch (_) { rItems = null; }
      if (Array.isArray(rItems) && rItems.length) {
        var railIcons = {
          '/': '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 9.2 10 3.8l6.5 5.4"/><path d="M5.5 8.5v7.2a.8.8 0 0 0 .8.8h7.4a.8.8 0 0 0 .8-.8V8.5"/></svg>',
          '/moments': '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h9A1.5 1.5 0 0 1 16 5.5v6A1.5 1.5 0 0 1 14.5 13H9l-3.5 3v-3H5.5A1.5 1.5 0 0 1 4 11.5z"/></svg>',
          '/archive': '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4" width="13" height="12" rx="2"/><path d="M3.5 8h13M7.5 11.5h5"/></svg>'
        };
        railNav.innerHTML = rItems.slice(0, 7).map(function (it) {
          var label = String(it.label || '').trim() || '项';
          var href = String(it.href || '').trim();
          var kids = Array.isArray(it.children) ? it.children.filter(function (c) { return c && (c.label || c.href); }) : [];
          var active = isCurrent(href) || kids.some(function (c) { return isCurrent(c.href); });
          var icon = railIcons[normPath(href)] || ('<span class="mx-rail-char">' + escHtml(label.charAt(0)) + '</span>');
          if (!kids.length) {
            return '<a class="mx-rail-btn' + (active ? ' is-active' : '') + '" href="' + escHtml(href || '#') + '" aria-label="' + escHtml(label) + '" data-mx-tip="' + escHtml(label) + '">' + icon + '</a>';
          }
          var subHtml = kids.map(function (c) {
            return '<a class="mx-sub-item' + (isCurrent(c.href) ? ' is-active' : '') + '" href="' + escHtml(c.href || '#') + '">' + escHtml(c.label || '子菜单') + '</a>';
          }).join('');
          return '<span class="mx-rail-parent">' +
            '<a class="mx-rail-btn' + (active ? ' is-active' : '') + '" href="' + escHtml(href || 'javascript:void(0)') + '" aria-label="' + escHtml(label) + '" data-mx-tip="' + escHtml(label) + '">' + icon + '</a>' +
            '<span class="mx-rail-flyout">' + subHtml + '</span></span>';
        }).join('');
      }
    }
  }

  function boot() {
    hydrateCustomNav();
    Array.prototype.forEach.call(document.querySelectorAll('[data-mx-led]'), initLedCanvas);
    Array.prototype.forEach.call(document.querySelectorAll('[data-mx-logo]'), drawLogoCanvas);
    initMatrixPanels();
    buildDitherCards();
    drawGlyphBadges();
    bindListMenu();
    bindInteractions();

    var resizeTimer = 0;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        ledInstances.forEach(function (inst) { inst.layout(); });
        Array.prototype.forEach.call(document.querySelectorAll('[data-mx-logo]'), drawLogoCanvas);
        matrixPanels.forEach(function (cv) { drawMatrixPanel(cv); });
      }, 120);
    }, { passive: true });
  }

  window.MXRefreshDither = function () {
    buildDitherCards();
    drawGlyphBadges();
    window.MXRefreshMatrixPanels();
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
